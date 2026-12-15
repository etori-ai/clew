import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  CapabilityError,
  deniedGovernance,
  openGovernance,
  standaloneProblem,
  standsAlone,
  type Actor,
  type Capability,
  type Connector,
  type StandingCapability,
} from '../../packages/connectors/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { startedCards } from '../../apps/server/src/threads/usecases/started';
import { cardDecisions } from '../../apps/server/src/threads/usecases/decisions';
import { threadAccess } from '../../apps/server/src/threads/access';
import { STARTED_ACTION } from '../../apps/server/src/threads/domain';
import { entityActionUsecases } from '../../apps/server/src/modules/entities/actions';
import { actionRoutes } from '../../apps/server/src/routes/actions';
import { InputError } from '../../apps/server/src/context';
import { fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * An action that stands by itself, about nobody (the system design for entrances, section 3): a propose or an execute
 * that is about nothing and whose required input its asks fill entirely, which an entrance places as a card. The rule is
 * a check on the declaration (`standsAlone`); the registry lists those a person may use as it lists the views
 * (`standaloneActions`); the entities module's action use cases start, decide and preview one with no subject, through
 * the stream's started card and the human decision, as they do an action about a person; the route answers anything
 * else as an unknown address. The development stack's deviation system gives the first one: "Rapportera avvikelse".
 */
const T = '2026-12-02T08:00:00.000Z';
const persona = (id: string, role: Actor['role'], groups: string[] = []): AuthenticatedContext => ({
  id,
  name: id === 'hillevi' ? 'Hillevi Berg' : 'Anna Lindqvist',
  unitId: 'unit-skola',
  unitLabel: 'Bergsåkers skola',
  role,
  userName: id,
  organisationId: 'poc',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  groups,
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const hillevi = persona('hillevi', 'manager');
const anna = persona('anna', 'employee');
const anything = { type: 'object' } as never;
const object = (properties: Record<string, unknown>, required: string[]) =>
  ({ type: 'object', properties, required, additionalProperties: false }) as never;

/** A staffing system with a cover order about nobody, as a propose and as an execute, and three that are about something. */
function staffing() {
  const asked = { prepare: [] as unknown[], order: [] as unknown[], effect: [] as unknown[] };
  const day = { type: 'string', format: 'date' };
  const prepare: Capability = {
    name: 'staffing.prepareCover',
    kind: 'propose',
    title: 'Förbered vikariebeställning',
    description: 'Förbereder en beställning av vikarie som du beslutar om.',
    model: false,
    input: object({ day, note: { type: 'string', maxLength: 40 } }, ['day']),
    output: anything,
    scope: { roles: ['manager'] },
    asks: [
      { kind: 'date', property: 'day', label: 'Dag', required: true },
      { kind: 'text', property: 'note', label: 'Meddelande', required: false },
    ],
    run: async (_actor, raw) => {
      const input = raw as { day: string; note?: string };
      asked.prepare.push(input);
      return {
        topic: `staffing:cover:${input.day}`,
        area: 'staffing',
        title: 'Vikarie att beställa',
        summary: `En vikarie ${input.day}.`,
        reason: 'Källans egen förklaring',
        actions: [
          {
            id: 'order',
            label: 'Beställ vikarie',
            capability: 'staffing.orderCover',
            kind: 'execute',
            role: 'primary',
            input: { day: input.day },
          },
        ],
      };
    },
  };
  const order: Capability = {
    name: 'staffing.orderCover',
    kind: 'execute',
    title: 'Beställ vikarie',
    description: 'Beställer en vikarie i bemanningssystemet.',
    model: false,
    input: object({ day }, ['day']),
    output: anything,
    scope: { roles: ['manager'] },
    asks: [{ kind: 'date', property: 'day', label: 'Dag', required: true }],
    effect: 'staffing.orderCoverEffect',
    run: async (_actor, input) => {
      asked.order.push(input);
      return { headline: 'Beställt.', rows: [] };
    },
  };
  const effect: Capability = {
    name: 'staffing.orderCoverEffect',
    kind: 'read',
    title: 'Det här händer när vikarien beställs',
    description: 'Vad beställningen gör, utan att något skrivs.',
    model: false,
    input: object({ day }, ['day']),
    output: anything,
    scope: { roles: ['manager'] },
    run: async (_actor, raw) => {
      asked.effect.push(raw);
      return { rows: [{ label: `En vikarie beställs ${(raw as { day: string }).day}` }] };
    },
  };
  /** Needs the rows of a work item. */
  const cancel: Capability = {
    ...order,
    name: 'staffing.cancel',
    title: 'Avboka',
    input: object({ refs: { type: 'array', items: { type: 'string' } } }, ['refs']),
    asks: undefined,
    effect: undefined,
  };
  /** About a unit: offered on the unit's page, never by itself. */
  const plan: Capability = {
    ...prepare,
    name: 'staffing.plan',
    title: 'Planera bemanning',
    about: { entity: 'unit', param: 'unit' },
    input: object({ unit: { type: 'string' }, day }, ['unit', 'day']),
    asks: [{ kind: 'date', property: 'day', label: 'Dag', required: true }],
  };
  const area = { id: 'staffing', title: 'Bemanning', roles: ['manager' as const], standing: [], schedules: [] };
  const connector: Connector = {
    id: 'staffing',
    kind: 'passthrough',
    source: 'Bemanningen',
    areas: [area],
    capabilities: [prepare, order, effect, cancel, plan],
  };
  return { asked, connector };
}

describe('the rule: an action that stands by itself', () => {
  const propose = (extra: Partial<StandingCapability> = {}): StandingCapability => ({
    kind: 'propose',
    input: { type: 'object', properties: { day: { type: 'string' } }, required: ['day'] },
    asks: [{ kind: 'date', property: 'day', label: 'Dag', required: true }],
    ...extra,
  });
  test('a propose or an execute about nothing whose asks fill everything it requires stands by itself', () => {
    expect(standaloneProblem(propose())).toBeUndefined();
    expect(standsAlone(propose({ kind: 'execute' }))).toBe(true);
    // Nothing required, nothing asked: the dialog says what it does and its last button starts it.
    expect(standsAlone({ kind: 'propose', input: { type: 'object', properties: {} } })).toBe(true);
    expect(standsAlone({ kind: 'execute', input: { type: 'object' } })).toBe(true);
  });
  test('each way of failing it', () => {
    for (const [capability, problem] of [
      [propose({ kind: 'read' }), 'only a propose or an execute is started'],
      [
        propose({ about: { entity: 'person', param: 'person' } }),
        'it is about a person, a unit or a record, which fills its input',
      ],
      [
        propose({ about: { record: 'desk.request', params: { ref: 'ref' } } }),
        'it is about a person, a unit or a record, which fills its input',
      ],
      [propose({ person: { param: 'person' } }), 'it names a person in "person"'],
      [propose({ follows: ['hr:absence'] }), 'it answers a fact'],
      [propose({ kind: 'execute', review: 'finance.record' }), 'it reviews the rows of a work item'],
      [propose({ asks: undefined }), 'it requires "day", which it does not ask'],
      [
        propose({
          input: { type: 'object', properties: { day: {}, refs: {} }, required: ['day', 'refs'] },
        }),
        'it requires "refs", which it does not ask',
      ],
    ] as const) {
      expect(standaloneProblem(capability)).toBe(problem);
      expect(standsAlone(capability)).toBe(false);
    }
    // A `person` that names no input property (only whom a read admits) names nobody.
    expect(standsAlone(propose({ person: {} }))).toBe(true);
    expect(standsAlone(propose({ follows: [] }))).toBe(true);
  });
  test("the development stack's declarations: the deviation report stands by itself, and each kind of action about something does not", () => {
    const fixtures = fixtureConnectors({ only: ['hr', 'finance', 'incidents', 'servicedesk'] });
    const declared = new Map(fixtures.connectors.flatMap(c => c.capabilities.map(x => [x.name, x] as const)));
    const problem = (name: string) => standaloneProblem(declared.get(name)!);
    expect(problem('incidents.report')).toBeUndefined();
    expect(problem('incidents.deviations')).toBe('only a propose or an execute is started');
    expect(problem('hr.prepareAbsence')).toBe('it is about a person, a unit or a record, which fills its input');
    expect(problem('servicedesk.order')).toBe('it is about a person, a unit or a record, which fills its input');
    expect(problem('servicedesk.comment')).toBe('it is about a person, a unit or a record, which fills its input');
    expect(problem('hr.proposeAbsence')).toBe('it answers a fact');
    expect(problem('finance.approve')).toBe('it reviews the rows of a work item');
    expect(problem('hr.bookTalk')).toBe('it requires "refs", which it does not ask');
    expect(problem('hr.reportAbsence')).toBe('it requires "person", which it does not ask');
    // Of everything these four systems declare, three stand by themselves: the deviation report, and since the service
    // desk took fault reports (D162) both halves of one: the write, whose asks fill what it requires, and the propose
    // the assistant calls, which requires nothing. Whether the propose belongs on an entrance beside the write is an
    // open question (docs/maintainers/open-questions.md).
    expect([...declared.values()].filter(standsAlone).map(c => c.name)).toEqual([
      'incidents.report',
      'servicedesk.reportFault',
      'servicedesk.createCase',
    ]);
  });
});

describe('the registry lists them for a person who may use them', () => {
  function registry() {
    const fixtures = fixtureConnectors({ only: ['incidents'], clock: () => new Date(T) });
    const r = new Registry();
    r.register(staffing().connector);
    r.register(fixtures.connectors[0]!);
    return r;
  }
  test('each with what a card and the dialog draw, by connector and name', () => {
    expect(registry().standaloneActions(audiencedActorOf(hillevi))).toEqual([
      {
        capability: 'incidents.report',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
        title: 'Rapportera avvikelse',
        description: 'Skapar en avvikelserapport i avvikelsesystemet.',
        kind: 'execute',
        path: {
          asks: [
            { kind: 'text', property: 'title', label: 'Rubrik', required: true },
            { kind: 'long-text', property: 'text', label: 'Vad hände', required: true },
          ],
          effect: false,
          description: 'Skapar en avvikelserapport i avvikelsesystemet.',
        },
      },
      {
        capability: 'staffing.orderCover',
        connector: 'staffing',
        source: 'Bemanningen',
        title: 'Beställ vikarie',
        description: 'Beställer en vikarie i bemanningssystemet.',
        kind: 'execute',
        path: {
          asks: [{ kind: 'date', property: 'day', label: 'Dag', required: true }],
          effect: true,
          description: 'Beställer en vikarie i bemanningssystemet.',
        },
      },
      {
        capability: 'staffing.prepareCover',
        connector: 'staffing',
        source: 'Bemanningen',
        title: 'Förbered vikariebeställning',
        description: 'Förbereder en beställning av vikarie som du beslutar om.',
        kind: 'propose',
        path: {
          asks: [
            { kind: 'date', property: 'day', label: 'Dag', required: true },
            { kind: 'text', property: 'note', label: 'Meddelande', required: false },
          ],
          effect: false,
          description: 'Förbereder en beställning av vikarie som du beslutar om.',
        },
      },
    ]);
  });
  test('narrowed as the views are: scope, a capability switched off, a connector switched off or outside its audience', () => {
    const r = registry();
    const names = (p: AuthenticatedContext) => r.standaloneActions(audiencedActorOf(p)).map(a => a.capability);
    // The staffing actions are a manager's; the report is everyone's.
    expect(names(anna)).toEqual(['incidents.report']);
    r.govern('staffing', { ...openGovernance(), capabilities: { 'staffing.orderCover': { enabled: false } } });
    expect(names(hillevi)).toEqual(['incidents.report', 'staffing.prepareCover']);
    r.govern('staffing', deniedGovernance());
    expect(names(hillevi)).toEqual(['incidents.report']);
    r.govern('incidents', { ...openGovernance(), audience: { mode: 'selected', groups: ['skyddsombud'] } });
    expect(names(hillevi)).toEqual([]);
    expect(names(persona('hillevi', 'manager', ['skyddsombud']))).toEqual(['incidents.report']);
  });
});

/**
 * The world as the composition wires it (`composition/entities.ts`): the registry with the staffing system and the
 * deviation system over the protocol, the stream's started card on the memory thread store, its human decision captured
 * where the execution ledger would take it, and the entities module's action use cases between them, here with no
 * entity to open. With `auditDown`, a store whose audit cannot be written.
 */
function world(options: { auditDown?: boolean } = {}) {
  const { asked, connector } = staffing();
  const fixtures = fixtureConnectors({ only: ['incidents'], clock: () => new Date(T) });
  const registry = new Registry();
  registry.register(connector);
  registry.register(fixtures.connectors[0]!);
  const store = memoryThreadStore();
  const writes: typeof store = options.auditDown
    ? Object.assign(Object.create(store) as typeof store, {
        transaction: (fn =>
          store.transaction(tx =>
            fn({
              ...tx,
              writeAudit: async () => {
                throw new Error('audit unavailable');
              },
            }),
          )) as typeof store.transaction,
      })
    : store;
  const run = async (p: AuthenticatedContext, name: string, input: unknown) => {
    try {
      return await registry.run(audiencedActorOf(p), name, input);
    } catch (error) {
      throw error instanceof CapabilityError ? new InputError(error.message) : error;
    }
  };
  let n = 0;
  const started = startedCards({
    store: writes,
    registry,
    run,
    digest: value => JSON.stringify(value),
    clock: () => new Date(T),
    ids: () => `card-${++n}`,
  });
  const access = threadAccess(store, registry);
  const approvals: unknown[] = [];
  const decisions = cardDecisions({
    read: (p, id) => access.read(p, id),
    registry,
    run,
    approve: async (_p, input) => {
      approvals.push(input);
    },
    clock: () => new Date(T),
  });
  const actions = entityActionUsecases({
    // Nothing here is about an entity.
    open: async () => undefined,
    standalone: async p => registry.standaloneActions(audiencedActorOf(p)),
    start: started.startCard,
    decide: (p, threadId, answers) => decisions.act(p, threadId, STARTED_ACTION, undefined, undefined, answers),
    effect: decisions.effectFor,
    clock: () => new Date(T),
  });
  const reports = () => fixtures.states.incidents!.get('reports', []);
  const nothingWritten = () => {
    expect(store.dump()).toEqual([]);
    expect(store.audit).toEqual([]);
    expect(approvals).toEqual([]);
    expect(asked.order).toEqual([]);
    expect(reports()).toEqual([]);
  };
  return { registry, store, actions, access, approvals, asked, reports, nothingWritten };
}

describe('started with no subject, through the use cases of an action about an entity', () => {
  test('the dialog is drawn from the list: what the person may start, each with what it asks', async () => {
    const w = world();
    expect((await w.actions.standalone(anna)).actions.map(a => [a.capability, a.kind])).toEqual([
      ['incidents.report', 'execute'],
    ]);
    expect((await w.actions.standalone(hillevi)).actions).toHaveLength(3);
    w.nothingWritten();
  });

  test("a propose with its answers becomes its draft's card: the person's choice as the reason, the audit row names nothing it is about", async () => {
    const w = world();
    const { threadId } = (await w.actions.startAlone(hillevi, 'staffing.prepareCover', {
      day: '2026-12-07',
      note: ' Förskolan ',
    }))!;
    // The source was asked with the answers alone, a text trimmed: nothing names a person, a unit or a record.
    expect(w.asked.prepare).toEqual([{ day: '2026-12-07', note: 'Förskolan' }]);
    const card = (await w.access.read(hillevi, threadId))!;
    expect(card).toMatchObject({
      kind: 'pushed',
      state: 'open',
      connector: 'staffing',
      area: 'staffing',
      title: 'Vikarie att beställa',
      summary: 'En vikarie 2026-12-07.',
      waitingOn: null,
      trigger: { reason: 'Du valde Förbered vikariebeställning', source: 'Bemanningen', at: T },
      items: [],
      actions: [{ id: 'order', capability: 'staffing.orderCover', kind: 'execute', input: { day: '2026-12-07' } }],
    });
    expect(w.store.dump().map(r => r.personId)).toEqual(['hillevi']);
    expect(w.store.audit).toEqual([
      {
        actor: 'person:hillevi',
        action: 'thread.started',
        subject: 'thread:' + threadId,
        at: T,
        details: {
          connector: 'staffing',
          capability: 'staffing.prepareCover',
          kind: 'propose',
          topic: card.topic,
          owner: 'hillevi',
          asked: { day: '2026-12-07', note: 'Förskolan' },
        },
      },
    ]);
    // The same request while the card is open is the same card.
    expect(
      await w.actions.startAlone(hillevi, 'staffing.prepareCover', { day: '2026-12-07', note: 'Förskolan' }),
    ).toEqual({ threadId });
    expect(w.store.dump()).toHaveLength(1);
    expect(w.asked.order).toEqual([]);
  });

  test('"Rapportera avvikelse": the last button makes the work item and decides it with the answers, and nothing reaches the source before the ledger', async () => {
    const w = world();
    const { threadId } = (await w.actions.decideAlone(anna, 'incidents.report', {
      title: 'Trasig dörrstängare',
      text: 'Dörren till förrådet går inte att stänga.',
    }))!;
    const card = (await w.access.read(anna, threadId))!;
    // An execute about nobody has no row; its one button is the decision, and the card keeps nothing of the answers.
    expect(card).toMatchObject({
      connector: 'incidents',
      title: 'Rapportera avvikelse',
      summary: 'Skapar en avvikelserapport i avvikelsesystemet.',
      trigger: { reason: 'Du valde Rapportera avvikelse', source: 'Avvikelsesystemet' },
      items: [],
      actions: [
        {
          id: STARTED_ACTION,
          label: 'Rapportera avvikelse',
          capability: 'incidents.report',
          kind: 'execute',
          role: 'primary',
          input: {},
        },
      ],
    });
    expect(card.subjects ?? []).toEqual([]);
    const { topic: _topic, ...kept } = card;
    expect(JSON.stringify(kept)).not.toContain('dörrstängare');
    expect(w.store.audit).toEqual([
      {
        actor: 'person:anna',
        action: 'thread.started',
        subject: 'thread:' + threadId,
        at: T,
        details: {
          connector: 'incidents',
          capability: 'incidents.report',
          kind: 'execute',
          topic: card.topic,
          owner: 'anna',
        },
      },
    ]);
    // The human decision hands the approved intent with the answers to the ledger (D45), and names nobody it is about.
    expect(w.approvals).toEqual([
      {
        decisionId: expect.stringMatching(new RegExp(`^card:${threadId}:${STARTED_ACTION}:`)),
        operation: 'incidents.report',
        payload: { title: 'Trasig dörrstängare', text: 'Dörren till förrådet går inte att stänga.' },
        presentation: expect.objectContaining({ threadId, actionId: STARTED_ACTION }),
        asked: { title: 'Trasig dörrstängare', text: 'Dörren till förrådet går inte att stänga.' },
      },
    ]);
    expect(w.reports()).toEqual([]);
    // The same report sent twice is the one card and the one decision; another report is another card.
    const again = (await w.actions.decideAlone(anna, 'incidents.report', {
      title: 'Trasig dörrstängare',
      text: 'Dörren till förrådet går inte att stänga.',
    }))!;
    expect(again.threadId).toBe(threadId);
    expect(new Set((w.approvals as Array<{ decisionId: string }>).map(a => a.decisionId)).size).toBe(1);
    const other = (await w.actions.decideAlone(anna, 'incidents.report', {
      title: 'Lampa',
      text: 'Lampan är trasig.',
    }))!;
    expect(other.threadId).not.toBe(threadId);
    expect(w.store.dump()).toHaveLength(2);
  });

  test('"Det här händer" before anything exists: the effect read with the answers alone, and cancelling leaves nothing', async () => {
    const w = world();
    expect(await w.actions.effectAlone(hillevi, 'staffing.orderCover', { day: '2026-12-07' })).toEqual({
      rows: [{ label: 'En vikarie beställs 2026-12-07' }],
      source: 'Bemanningen',
    });
    expect(w.asked.effect).toEqual([{ day: '2026-12-07' }]);
    // An execute without an effect read says so in Swedish; the dialog then shows the description instead.
    await expect(
      w.actions.effectAlone(anna, 'incidents.report', { title: 'Lampa', text: 'Lampan är trasig.' }),
    ).rejects.toThrow('Åtgärden säger inte i förväg vad den gör.');
    w.nothingWritten();
  });

  test('an execute started without its answers waits for the decision on its card; with answers it is refused', async () => {
    const w = world();
    const { threadId } = (await w.actions.startAlone(hillevi, 'staffing.orderCover'))!;
    expect((await w.access.read(hillevi, threadId))!.actions).toEqual([
      expect.objectContaining({ id: STARTED_ACTION, capability: 'staffing.orderCover', input: {} }),
    ]);
    await expect(w.actions.startAlone(hillevi, 'staffing.orderCover', { day: '2026-12-07' })).rejects.toThrow(
      'Svaren ges när du beslutar på ärendet.',
    );
    expect(w.approvals).toEqual([]);
    expect(w.asked.order).toEqual([]);
  });

  test('what does not stand by itself, or that the person may not use, is undefined, as an unknown capability is, and writes nothing', async () => {
    const w = world();
    for (const capability of [
      'staffing.nothing',
      // A read, an action about a unit, and one that needs the rows of a work item.
      'staffing.orderCoverEffect',
      'staffing.plan',
      'staffing.cancel',
    ]) {
      expect([capability, await w.actions.startAlone(hillevi, capability, {})]).toEqual([capability, undefined]);
      expect([capability, await w.actions.decideAlone(hillevi, capability, {})]).toEqual([capability, undefined]);
      expect([capability, await w.actions.effectAlone(hillevi, capability, {})]).toEqual([capability, undefined]);
    }
    // A manager's action asked by an employee, and one the administrator switched off.
    expect(await w.actions.startAlone(anna, 'staffing.prepareCover', { day: '2026-12-07' })).toBeUndefined();
    w.registry.govern('incidents', { ...openGovernance(), capabilities: { 'incidents.report': { enabled: false } } });
    expect(await w.actions.decideAlone(anna, 'incidents.report', { title: 'Lampa', text: 'Lampan.' })).toBeUndefined();
    expect(w.asked.prepare).toEqual([]);
    w.nothingWritten();
  });

  test('an answer that does not fit is refused before anything is made; a propose is not decided here', async () => {
    const w = world();
    for (const [values, problem] of [
      [{}, 'Rubrik behöver fyllas i.'],
      [{ title: 'Lampa' }, 'Vad hände behöver fyllas i.'],
      [{ title: 'Lampa', text: 'Trasig.', person: 'anna' }, 'Åtgärden frågar inte efter det värdet.'],
      // Checked with the input against the capability's schema before the card is made.
      [{ title: 'L', text: 'Trasig.' }, undefined],
    ] as const) {
      const refused = w.actions.decideAlone(anna, 'incidents.report', values);
      await expect(refused).rejects.toBeInstanceOf(InputError);
      if (problem) await expect(refused).rejects.toThrow(problem);
    }
    await expect(w.actions.startAlone(hillevi, 'staffing.prepareCover', { day: 'i morgon' })).rejects.toThrow(
      'Dag: välj ett datum.',
    );
    await expect(w.actions.decideAlone(hillevi, 'staffing.prepareCover', { day: '2026-12-07' })).rejects.toThrow(
      'Åtgärden kan inte beslutas härifrån.',
    );
    expect(w.asked.prepare).toEqual([]);
    w.nothingWritten();
  });

  test('the card and its audit row are one transaction: an audit that cannot be written leaves no card and decides nothing', async () => {
    const w = world({ auditDown: true });
    await expect(
      w.actions.decideAlone(anna, 'incidents.report', { title: 'Lampa', text: 'Lampan är trasig.' }),
    ).rejects.toThrow('audit unavailable');
    w.nothingWritten();
  });

  test("without the registry's list nothing is started about nobody", async () => {
    const w = world();
    const bare = entityActionUsecases({
      open: async () => undefined,
      start: async () => {
        throw new Error('never started');
      },
      effect: async () => {
        throw new Error('never read');
      },
      clock: () => new Date(T),
    });
    expect(await bare.standalone(anna)).toEqual({ actions: [] });
    expect(await bare.startAlone(anna, 'incidents.report')).toBeUndefined();
    expect(await bare.decideAlone(anna, 'incidents.report', { title: 'Lampa', text: 'Trasig.' })).toBeUndefined();
    w.nothingWritten();
  });
});

describe('the route', () => {
  function stack(who: AuthenticatedContext = hillevi) {
    const w = world();
    const routes = actionRoutes({
      actions: w.actions,
      guard: async (c, next) => {
        c.set('session', { context: who } as never);
        await next();
      },
    });
    const post = (path: string, body: string) =>
      routes.request('http://clew.test' + path, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body,
      });
    return { ...w, post, get: (path: string) => routes.request('http://clew.test' + path) };
  }
  test('lists what the person may start, each with what it asks', async () => {
    const w = stack(anna);
    const listed = await w.get('/');
    expect(listed.status).toBe(200);
    expect(
      ((await listed.json()) as { actions: Array<{ capability: string }> }).actions.map(a => a.capability),
    ).toEqual(['incidents.report']);
  });
  test('starts a propose and answers the card to open; what does not stand by itself is the one 404', async () => {
    const w = stack();
    const ok = await w.post(
      '/',
      JSON.stringify({ capability: 'staffing.prepareCover', values: { day: '2026-12-07' } }),
    );
    expect(ok.status).toBe(200);
    const { threadId } = (await ok.json()) as { threadId: string };
    expect(w.store.dump().map(r => r.thread.id)).toEqual([threadId]);
    for (const capability of ['staffing.nothing', 'staffing.plan', 'staffing.cancel', 'staffing.orderCoverEffect']) {
      const answer = await w.post('/', JSON.stringify({ capability, values: {} }));
      expect([capability, answer.status, await answer.json()]).toEqual([capability, 404, { error: 'Okänd adress.' }]);
    }
    expect(w.store.dump()).toHaveLength(1);
  });
  test('an execute is sent to /decide after /effect: the card and its decision, the one 404, or the answer refused', async () => {
    const w = stack();
    const effect = await w.post(
      '/effect',
      JSON.stringify({ capability: 'staffing.orderCover', values: { day: '2026-12-07' } }),
    );
    expect([effect.status, await effect.json()]).toEqual([
      200,
      { rows: [{ label: 'En vikarie beställs 2026-12-07' }], source: 'Bemanningen' },
    ]);
    expect(w.store.dump()).toEqual([]);
    const sent = await w.post(
      '/decide',
      JSON.stringify({ capability: 'staffing.orderCover', values: { day: '2026-12-07' } }),
    );
    expect(sent.status).toBe(200);
    const { threadId } = (await sent.json()) as { threadId: string };
    expect(w.store.dump().map(r => r.thread.id)).toEqual([threadId]);
    expect(w.approvals).toHaveLength(1);
    const missing = await w.post('/decide', JSON.stringify({ capability: 'staffing.plan', values: {} }));
    expect([missing.status, await missing.json()]).toEqual([404, { error: 'Okänd adress.' }]);
    const unseen = await w.post('/effect', JSON.stringify({ capability: 'staffing.cancel', values: {} }));
    expect([unseen.status, await unseen.json()]).toEqual([404, { error: 'Okänd adress.' }]);
    const refused = await w.post('/decide', JSON.stringify({ capability: 'staffing.orderCover', values: {} }));
    expect([refused.status, await refused.json()]).toEqual([400, { error: 'Dag behöver fyllas i.' }]);
    const propose = await w.post(
      '/decide',
      JSON.stringify({ capability: 'staffing.prepareCover', values: { day: '2026-12-07' } }),
    );
    expect([propose.status, await propose.json()]).toEqual([400, { error: 'Åtgärden kan inte beslutas härifrån.' }]);
    expect(w.store.dump()).toHaveLength(1);
    expect(w.asked.order).toEqual([]);
  });
  test('a body that is not { capability, values } is a bad request', async () => {
    const w = stack();
    for (const body of [
      '',
      'nej',
      '[]',
      '{}',
      '{"capability":"Staffing x"}',
      '{"capability":"staffing.prepareCover","person":"anna"}',
      '{"capability":"staffing.prepareCover","values":{"day":7}}',
    ])
      expect([body, (await w.post('/', body)).status]).toEqual([body, 400]);
    w.nothingWritten();
  });
});
