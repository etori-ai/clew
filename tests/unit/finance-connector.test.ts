import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import type { Metric } from '../../packages/contracts/src/index';
import { modelReading, receipt, type Actor } from '../../packages/connectors/src/index';
import { checkConnector } from '../../packages/connectors/src/check';
import { manifestProblems, parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { createConnector, manifest as financeManifest } from '../../connectors/finance/connector.mjs';
import { memoryState } from '../../connectors/finance/state.mjs';
import { assertionFor, testJwks } from '../connector-authority';
import { invoiceInput } from '../document-fixtures';

/** The finance fixture connector over the protocol: the invoice card, attest row by row with one unknown, undo, read-back. */
const secret = 'test-secret-test-secret';
const T0 = new Date('2026-11-04T08:00:00+01:00');
const hillevi: Actor = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
};
const hassan: Actor = {
  id: 'hassan',
  name: 'Hassan Ali',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'employee',
};
const stranger: Actor = {
  id: 'karin',
  name: 'Karin Holm',
  unitId: 'enhet-17',
  unitLabel: 'Hemtjänst Norr',
  role: 'manager',
};
type Result = {
  rows: Array<{ ref: string; outcome: string }>;
  undoCapability?: string;
  undoMinutes?: number;
  headline: string;
};

function stack(options: Parameters<typeof createConnector>[0] = {}) {
  const state = memoryState();
  const service = createConnector({ jwks: testJwks, secret, state, clock: () => T0, ...options });
  const connectorFetch: FetchLike = (input, init) => service.handle(new Request(input, init));
  const registry = new Registry();
  registry.register(
    remoteConnector(parseManifest(financeManifest, 'finance'), {
      url: 'http://finance',
      key: secret,
      assert: assertionFor('finance', secret),
      fetch: connectorFetch,
    }),
  );
  return { registry, connectorFetch, state };
}

describe('the finance fixture connector', () => {
  test('a rejected invoice can be corrected with revision checks, reviewed afresh and approved without replaying successful rows', async () => {
    const { registry, state } = stack({ fault: 'rejected' });
    const refs = ['finance:inv:55120', 'finance:inv:55121', 'finance:inv:55140'];
    const initial = await invoiceInput(registry, hillevi, refs);
    const result = await registry.run<Result>(hillevi, 'finance.approve', initial, { operationId: 'initial' });
    expect(result.rows.map(r => r.outcome)).toEqual(['done', 'done', 'failed']);
    const ref = refs[2]!;
    const record = await registry.run<{
      document: { revision: string };
      recovery: { correction: { capability: string } };
    }>(hillevi, 'finance.record', { ref });
    expect(record.recovery.correction.capability).toBe('finance.correct');
    const payload = { ref, revision: record.document.revision, changes: { order: 'PO-2026-222' } };
    const correction = await registry.run<Result>(hillevi, 'finance.correct', payload, { operationId: 'correction' });
    expect(correction.rows[0]!.outcome).toBe('done');
    expect(await registry.run(hillevi, 'finance.correct', payload, { operationId: 'correction' })).toEqual(correction);
    expect(
      (await registry.run<Result>(hillevi, 'finance.correct', { ...payload, changes: { order: 'stale' } })).rows[0]!
        .outcome,
    ).toBe('failed');
    const stale = await registry.run<Result>(hillevi, 'finance.approve', {
      refs: [ref],
      reviews: initial.reviews.filter(r => r.ref === ref),
    });
    expect(stale.rows[0]!.outcome).toBe('failed');
    const refreshed = await invoiceInput(registry, hillevi, [ref]);
    expect(
      (await registry.run<Result>(hillevi, 'finance.approve', refreshed, { operationId: 'retry' })).rows[0]!.outcome,
    ).toBe('done');
    expect(Object.keys(state.get<Record<string, string>>('approved'))).toEqual(refs);
    expect(
      (await registry.run<Result>(hillevi, 'finance.approve', refreshed, { operationId: 'duplicate-new-decision' }))
        .rows[0]!.outcome,
    ).toBe('failed');
    expect(
      (await registry.run<Result>(hillevi, 'finance.approve', refreshed, { operationId: 'retry' })).rows[0]!.outcome,
    ).toBe('done');
    await expect(registry.run(stranger, 'finance.correct', payload)).rejects.toThrow();
    await expect(registry.run(hassan, 'finance.correct', payload)).rejects.toThrow();
  });
  test('the manifest is valid and passes the conformance check', async () => {
    expect(manifestProblems(financeManifest, 'finance')).toEqual([]);
    const { connectorFetch } = stack();
    const sign = (key: string) => assertionFor('finance', key);
    const report = await checkConnector({
      key: secret,
      url: 'http://finance',
      id: 'finance',
      assert: sign(secret),
      assertForeign: sign('another-secret-entirely'),
      fetch: connectorFetch,
    });
    expect(report.findings.filter(f => f.level === 'fail')).toEqual([]);
    expect(report.ok).toBe(true);
  });
  test('the scan gives the manager one card with the invoices as items, the ones matching an order preselected', async () => {
    const { registry } = stack();
    const [draft] = await registry.scan(hillevi);
    expect(draft!.topic).toBe('finance:invoices');
    expect(draft!.title).toMatch(/^Attestera 3 fakturor, 37\s050\skr$/);
    expect(draft!.deadline).toBe('2026-11-05');
    expect(draft!.items!.map(i => i.selected)).toEqual([true, true, false]);
    expect(draft!.actions.map(a => [a.capability, a.role])).toEqual([
      ['finance.approve', 'primary'],
      ['finance.open', 'secondary'],
    ]);
    expect(await registry.scan(hassan)).toEqual([]);
    expect(await registry.scan(stranger)).toEqual([]);
    await expect(registry.run(hassan, 'finance.invoices', {})).rejects.toThrow(/behörighet/);
    expect(await registry.run(stranger, 'finance.invoices', {})).toEqual({ rows: [] });
  });
  test('a manager attests for the cost centres of the units they lead, never for the unit they are only employed on (D149)', async () => {
    const { registry } = stack();
    const refs = ['finance:inv:55120', 'finance:inv:55121', 'finance:inv:55140'];
    // `role` says that a person is a manager and `unitId` where they are employed, and neither says what they lead.
    // Employed at the school, whose cost centre is its own manager's, and leading a unit the system has none for.
    const employedThere: Actor = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-ekonomi', unitLabel: 'Ekonomiavdelningen', role: 'manager' },
        { unitId: 'unit-skola', unitLabel: 'Skönsmons skola', role: 'employee' },
      ],
    };
    // A manager because people report to her, who leads no unit.
    const reportedTo: Actor = {
      ...hillevi,
      assignments: [{ unitId: 'unit-skola', unitLabel: 'Skönsmons skola', role: 'employee' }],
    };
    for (const [n, actor] of [employedThere, reportedTo].entries()) {
      expect(await registry.scan(actor)).toEqual([]);
      expect(await registry.run(actor, 'finance.invoices', {})).toEqual({ rows: [] });
      expect((await registry.areas(actor)).find(a => a.id === 'budget')?.figure ?? null).toBeNull();
      await expect(registry.run(actor, 'finance.preview', { ref: refs[0] })).rejects.toThrow(/finns inte/);
      const attested = await registry.run<Result>(
        actor,
        'finance.approve',
        { refs, reviews: refs.map(ref => ({ ref, documentRevision: 'any' })) },
        { operationId: 'not-hers-' + n },
      );
      expect(attested.rows.map(r => r.outcome)).toEqual(['failed', 'failed', 'failed']);
    }
    // Leading the school from an employment elsewhere, she attests for the school's cost centre as its manager does.
    const leadsTheSchool: Actor = {
      ...hillevi,
      unitId: 'unit-ekonomi',
      unitLabel: 'Ekonomiavdelningen',
      assignments: [
        { unitId: 'unit-ekonomi', unitLabel: 'Ekonomiavdelningen', role: 'employee' },
        { unitId: 'unit-skola', unitLabel: 'Skönsmons skola', role: 'manager' },
      ],
    };
    expect((await registry.scan(leadsTheSchool)).map(d => [d.topic, d.items?.length])).toEqual([
      ['finance:invoices', 3],
    ]);
    expect(await registry.run(leadsTheSchool, 'finance.budget', {})).toMatchObject({
      label: 'Kostnadsställe KS-4410, helår 2026',
    });
    // The figure is one unit's, the unit Clew says Läget of: the one she is employed on when she leads it. Leading the
    // department too, it is the department's, for which the system holds no budget; the school's invoices are still
    // hers to attest.
    const leadsBoth: Actor = {
      ...leadsTheSchool,
      assignments: leadsTheSchool.assignments!.map(a => ({ ...a, role: 'manager' as const })),
    };
    expect((await registry.areas(leadsBoth)).find(a => a.id === 'budget')?.figure ?? null).toBeNull();
    expect((await registry.scan(leadsBoth)).map(d => [d.topic, d.items?.length])).toEqual([['finance:invoices', 3]]);
  });
  test('the figure and the budget detail say where the cost centre stands', async () => {
    const { registry } = stack();
    const [budget] = await registry.areas(hillevi);
    // The figure (D54): the share of the period's frame spent, a bar towards it, and the budget view it opens.
    expect(budget!.figure).toEqual({
      label: 'Förbrukat av ramen',
      value: '98 %',
      comparison: 'av periodens ram',
      progress: { value: 98, max: 100 },
      tone: 'ok',
      opens: { capability: 'finance.budget', title: 'Budget mot prognos' },
    });
    expect(await registry.run(hillevi, 'finance.budget', {})).toMatchObject({
      label: 'Kostnadsställe KS-4410, helår 2026',
      deviationPct: -1.9,
      driver: 'vikarier, 710 tkr',
    });
    expect((await registry.areas(stranger))[0]!.figure).toBeNull();
  });
  test('the budget in figures is one group of three about one cost centre and year, with the side of the budget in words', async () => {
    const { registry, state } = stack();
    type Metrics = { metrics: Metric[] };
    const about = {
      unit: 'kr',
      period: 'Kostnadsställe KS-4410, helår 2026',
      dataAt: '2026-11-04T00:00:00.000Z',
    };
    const answer = await registry.run<Metrics>(hillevi, 'finance.metrics', {});
    expect(answer.metrics).toEqual([
      { id: 'budget', label: 'Budget', value: 37_400_000, tone: 'none', ...about },
      { id: 'forecast', label: 'Prognos', value: 38_110_000, tone: 'none', ...about },
      {
        id: 'deviation',
        label: 'Avvikelse',
        value: 710_000,
        tone: 'warn',
        comparison: 'över budget (1,9 %), största orsak: vikarier, 710 tkr',
        ...about,
      },
    ]);
    // The two budget reads are about the same cost centre, year and amounts.
    const detail = await registry.run<{ label: string; budget: number; forecast: number }>(
      hillevi,
      'finance.budget',
      {},
    );
    expect([detail.label, detail.budget, detail.forecast]).toEqual([
      about.period,
      answer.metrics[0]!.value!,
      answer.metrics[1]!.value!,
    ]);
    // The model reads the figures, amounts of a cost centre and no personal data, with what they are about in words.
    const { capability } = registry.find('finance.metrics')!;
    expect(capability.view).toEqual({ kind: 'metrics', body: 'metrics' });
    expect(modelReading(capability.view, capability.title, answer)).toMatchObject({
      metrics: [
        { label: 'Budget', value: 37_400_000, unit: 'kr', period: about.period },
        { label: 'Prognos', value: 38_110_000 },
        { label: 'Avvikelse', value: 710_000, comparison: 'över budget (1,9 %), största orsak: vikarier, 710 tkr' },
      ],
    });
    // Under the budget and level with it, the words follow and the number keeps no sign.
    const records = state.get<{ budgets: Array<Record<string, unknown>> }>('records');
    const deviationAt = async (forecast: number) => {
      state.set('records', { ...records, budgets: [{ ...records.budgets[0], forecast, driver: '' }] });
      const { value, tone, comparison } = (await registry.run<Metrics>(hillevi, 'finance.metrics', {})).metrics[2]!;
      return [value, tone, comparison];
    };
    expect(await deviationAt(37_026_000)).toEqual([374_000, 'ok', 'under budget (1 %)']);
    expect(await deviationAt(37_400_000)).toEqual([0, 'ok', 'i nivå med budget']);
    // A unit without a cost centre has no figures, never zeros.
    expect(await registry.run<Metrics>(stranger, 'finance.metrics', {})).toEqual({ metrics: [] });
    await expect(registry.run(hassan, 'finance.metrics', {})).rejects.toThrow(/behörighet/);
  });
  test('the driver is said without the sign it was stored with, so no minus stands beside "över budget"', async () => {
    const { registry, state } = stack();
    const records = state.get<{ budgets: Array<Record<string, unknown>> }>('records');
    const over = 'över budget (1,9 %)';
    const cause = (driver: string) => `${over}, största orsak: ${driver}`;
    // As stored, then the deviation's words in `finance.metrics` and "Orsak" in `finance.budget`.
    for (const [stored, comparison, driver] of [
      // A record stored before the seed's text changed, and the seed's text as it is.
      ['vikarier −710 tkr', cause('vikarier, 710 tkr'), 'vikarier, 710 tkr'],
      ['vikarier, 710 tkr', cause('vikarier, 710 tkr'), 'vikarier, 710 tkr'],
      ['vikarier: -710 tkr', cause('vikarier: 710 tkr'), 'vikarier: 710 tkr'],
      ['vikarier (+710 tkr)', cause('vikarier (710 tkr)'), 'vikarier (710 tkr)'],
      ['konto 4010 −710 tkr', cause('konto 4010, 710 tkr'), 'konto 4010, 710 tkr'],
      ['−710 tkr, vikarier', cause('710 tkr, vikarier'), '710 tkr, vikarier'],
      // No amount, and dashes that are no sign.
      ['vikarier', cause('vikarier'), 'vikarier'],
      ['vikarier i KS-4410, åk 4 – 6', cause('vikarier i KS-4410, åk 4 – 6'), 'vikarier i KS-4410, åk 4 – 6'],
      // Amounts on opposite sides are told apart by their signs alone: left out of the sentence, whole as the cause.
      ['vikarier −900 tkr, el +190 tkr', over, 'vikarier −900 tkr, el +190 tkr'],
      ['', over, ''],
    ] as const) {
      state.set('records', { ...records, budgets: [{ ...records.budgets[0], driver: stored }] });
      const { metrics } = await registry.run<{ metrics: Metric[] }>(hillevi, 'finance.metrics', {});
      expect(metrics[2]!.comparison, stored).toBe(comparison);
      expect((await registry.run<{ driver: string }>(hillevi, 'finance.budget', {})).driver, stored).toBe(driver);
      // Reading rewrites nothing the source holds.
      expect(state.get<typeof records>('records').budgets[0]!.driver).toBe(stored);
    }
  });
  test('attest answers row by row with one unknown, once per operation id, undoable and read back', async () => {
    const { registry, state } = stack();
    const refs = ['finance:inv:55120', 'finance:inv:55121', 'finance:inv:55140'];
    const input = await invoiceInput(registry, hillevi, refs);
    const result = await registry.run<Result>(hillevi, 'finance.approve', input, { operationId: 'op-1' });
    expect(result.rows.map(r => r.outcome)).toEqual(['done', 'done', 'unknown']);
    expect(result.headline).toBe('2 fakturor attesterade, 1 väntar på svar.');
    expect(receipt(result as never).undoUntil).not.toBeNull();
    expect(await registry.run<Result>(hillevi, 'finance.approve', input, { operationId: 'op-1' })).toEqual(result);
    const checked = await registry.run<{ found: boolean; result: Result }>(hillevi, 'finance.lookup', {
      operationId: 'op-1',
    });
    expect(checked.result.rows.map(r => r.outcome)).toEqual(['done', 'done', 'failed']);
    expect(await registry.run(hillevi, 'finance.approve', input, { operationId: 'op-1' })).toEqual(checked.result);
    expect(Object.keys(state.get<Record<string, string>>('approved'))).toEqual([
      'finance:inv:55120',
      'finance:inv:55121',
    ]);
    expect((await registry.scan(hillevi))[0]!.items).toHaveLength(1);
    // Another cost centre's manager cannot take the attest back: each invoice is a failed row and stays attested (CS-M2).
    const foreign = await registry.run<{ headline: string; rows: Array<{ outcome: string; detail: string }> }>(
      stranger,
      'finance.unapprove',
      { refs },
    );
    expect(foreign.headline).toBe('Attesten kunde inte återtas.');
    expect(foreign.rows.map(r => [r.outcome, r.detail])).toEqual(
      refs.map(() => ['failed', 'finns inte i ekonomisystemet']),
    );
    expect(Object.keys(state.get<Record<string, string>>('approved'))).toHaveLength(2);
    await registry.run(hillevi, 'finance.unapprove', { refs });
    expect((await registry.scan(hillevi))[0]!.items).toHaveLength(3);
  });
  test('the card asks for a review one invoice at a time, and the preview draws the invoice for its own cost centre only (D70)', async () => {
    const { registry } = stack();
    const [draft] = await registry.scan(hillevi);
    expect(draft!.actions[0]).toMatchObject({ id: 'approve', review: 'each', preview: 'finance.record' });
    const out = await registry.run<{ title: string; mediaType: string; data: string }>(hillevi, 'finance.preview', {
      ref: 'finance:inv:55120',
    });
    expect(out.title).toBe('Faktura 55120 · Skolgrossisten');
    expect(out.mediaType).toBe('image/svg+xml');
    const svg = Buffer.from(out.data, 'base64').toString();
    expect(svg.startsWith('<svg')).toBe(true);
    expect(svg).toContain('Läromedel matematik åk 4–6, 24 ex');
    expect(svg).toMatch(/Att betala.*11\s200\skr/s);
    expect(svg).not.toContain('<script');
    await expect(registry.run(stranger, 'finance.preview', { ref: 'finance:inv:55120' })).rejects.toThrow(/finns inte/);
    await expect(registry.run(hassan, 'finance.preview', { ref: 'finance:inv:55120' })).rejects.toThrow(/behörighet/);
  });
  test('the fault switches: conflict writes nothing, a crash after the commit is found by the lookup', async () => {
    const conflict = await stack({ fault: 'conflict' }).registry.run<Result>(hillevi, 'finance.approve', {
      refs: ['finance:inv:55120'],
      reviews: [],
    });
    expect(conflict.rows[0]!.outcome).toBe('failed');
    const crashing = stack({ fault: 'crash-after-commit' });
    await expect(
      crashing.registry.run(
        hillevi,
        'finance.approve',
        await invoiceInput(crashing.registry, hillevi, ['finance:inv:55120']),
        { operationId: 'op-9' },
      ),
    ).rejects.toThrow(/svarar inte/);
    expect(await crashing.registry.run(hillevi, 'finance.lookup', { operationId: 'op-9' })).toMatchObject({
      found: true,
    });
    await expect(stack({ fault: 'unavailable' }).registry.scan(hillevi)).rejects.toThrow(/svarar inte/);
  });
});
