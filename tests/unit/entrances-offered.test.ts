import { entranceEditorSettings } from '@clew/contracts/entrances';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import {
  EntranceAdminViewSchema,
  EntranceOffersSchema,
  type EntranceDocument,
  type EntranceItem,
} from '@clew/contracts/entrances';
import { checkContract } from '@clew/contracts';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { brokenPlacements } from '../../apps/server/src/modules/entrances/domain';
import type { EntranceCatalogue, EntranceReach, ReachTarget } from '../../apps/server/src/modules/entrances/ports';
import { entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';

/**
 * Who an entrance's things are offered to (D165 item 7) and what an editor is told (the system design for entrances,
 * section 4), on the memory store with a catalogue and a reach of the test's own: the reach answers sums, as the
 * server's does over the directory (`composition/entrance-reach.ts`, tested with the registry in
 * `tests/db/entrance-reach.test.ts`, where the people counted are real and the answers are searched for them). The
 * count goes on every view, figure and action an editor is offered, of the draft's audience; an assistant says that its
 * source decides; an item that resolves for the editor and is offered to nobody says so; counting writes nothing.
 */
const T = '2026-12-02T08:00:00.000Z';
const persona = (
  id: string,
  unitId: string,
  role: 'manager' | 'employee',
  capabilities: string[] = [],
): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: unitId,
  role,
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities,
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const mikael = persona('mikael', 'unit-it', 'employee', ['admin.entrances']);
const karin = persona('karin', 'unit-hr', 'manager');
const hassan = persona('hassan', 'unit-omsorg', 'employee');

/** Karin, a manager, is offered everything; Mikael only what is for everyone. */
const forManagers = (p: AuthenticatedContext) => p.role === 'manager';
function stack(
  reachOf?: (asked: { audience: ConnectorAudience; targets: readonly ReachTarget[] }) => number[],
  /** How many people the audience holds: 340 unless said. */
  people = 340,
) {
  const store = memoryEntranceStore();
  const logs: unknown[][] = [];
  const asked: Array<{ how: 'count' | 'anyone'; audience: ConnectorAudience; targets: readonly ReachTarget[] }> = [];
  const catalogue: EntranceCatalogue = {
    views: async p => [
      { capability: 'phonebook.directory', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
      ...(forManagers(p)
        ? [
            {
              capability: 'hr.leaveRequests',
              name: 'Ledighetsansökningar',
              connector: 'hr',
              source: 'Personalsystemet',
            },
          ]
        : []),
    ],
    figures: async p =>
      forManagers(p) ? [{ connector: 'qlik', area: 'sick-leave', name: 'Sjukfrånvaro', source: 'Qlik' }] : [],
    figure: async () => null,
    actions: async () => [
      {
        capability: 'incidents.report',
        name: 'Rapportera avvikelse',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
      },
    ],
    assistants: async () => ({
      assistants: [{ id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' }],
      complete: true,
    }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  /** `people` in the audience; each thing's sum is what `reachOf` says, else 312 for everything. */
  const reach: EntranceReach = {
    async count(audience, targets) {
      asked.push({ how: 'count', audience, targets });
      return { of: people, counts: reachOf?.({ audience, targets }) ?? targets.map(() => 312) };
    },
    async anyone(audience, targets) {
      asked.push({ how: 'anyone', audience, targets });
      return { of: people, anyone: (reachOf?.({ audience, targets }) ?? targets.map(() => 312)).map(n => n > 0) };
    },
  };
  let n = 0;
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    reach,
    clock: () => new Date(T),
    ids: () => `e${++n}`,
    log: (...line) => logs.push(line),
  });
  return { store, usecases, asked, logs };
}
const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
const document = (items: EntranceItem[]): EntranceDocument => ({
  name: 'Chef',
  audience: managers,
  views: [{ key: 'chef', name: 'Chef', opensFirstFor: managers, sections: [{ key: 's', heading: 'Verktyg', items }] }],
});
/** Made by Mikael, kept by the HR unit, so Karin edits it. */
async function made(s: ReturnType<typeof stack>) {
  const created = await s.usecases.create(mikael, { slug: 'chef', name: 'Chef' });
  await s.usecases.setEditors(mikael, 'chef', {
    expected: entranceEditorSettings(created),
    editors: { mode: 'selected', units: ['unit-hr'] },
    publishKept: false,
  });
}

describe('"Erbjuds": how many of the audience Clew would offer a thing', () => {
  test('every view, figure and action is counted of the draft’s audience; an assistant’s source decides', async () => {
    const s = stack();
    await made(s);
    await s.usecases.change(karin, 'chef', { id: 'e1', revision: 1, document: document([]) });
    const { offers } = await s.usecases.offers(karin, 'chef');
    expect(checkContract(EntranceOffersSchema, { offers })).toBe(true);
    expect(offers.map(o => [o.ref, o.offered])).toEqual([
      ['view:phonebook.directory', { count: 312, of: 340 }],
      ['view:hr.leaveRequests', { count: 312, of: 340 }],
      ['figure:qlik/sick-leave', { count: 312, of: 340 }],
      ['action:incidents.report', { count: 312, of: 340 }],
      ['assistant:eneo:hr', 'source-decides'],
    ]);
    // One count for all of them, of the draft's audience, asking nothing of the assistant.
    expect(s.asked).toEqual([
      {
        how: 'count',
        audience: managers,
        targets: [
          { kind: 'view', capability: 'phonebook.directory' },
          { kind: 'view', capability: 'hr.leaveRequests' },
          { kind: 'figure', connector: 'qlik', area: 'sick-leave' },
          { kind: 'action', capability: 'incidents.report' },
        ],
      },
    ]);
  });
  test('each thing has its own sum, and an editor offered less gets only theirs counted', async () => {
    const s = stack(({ targets }) =>
      targets.map(t => (t.kind === 'view' && t.capability === 'phonebook.directory' ? 340 : 0)),
    );
    await made(s);
    const offered = (await s.usecases.offers(mikael, 'chef')).offers.map(o => [o.ref, o.offered]);
    expect(offered).toEqual([
      ['view:phonebook.directory', { count: 340, of: 340 }],
      ['action:incidents.report', { count: 0, of: 340 }],
      ['assistant:eneo:hr', 'source-decides'],
    ]);
    // A new entrance's draft is for everyone until its audience is chosen.
    expect(s.asked[0]!.audience).toEqual({ mode: 'all' });
  });
  test('without a reach nothing is counted, and an assistant still says its source decides', async () => {
    const store = memoryEntranceStore();
    const usecases = entranceUsecases({
      checks: compiledChecks(),
      store,
      catalogue: {
        views: async () => [
          { capability: 'phonebook.directory', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
        ],
        figures: async () => [],
        figure: async () => undefined,
        actions: async () => [],
        assistants: async () => ({
          assistants: [{ id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' }],
          complete: true,
        }),
        inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
      },
      clock: () => new Date(T),
      ids: () => 'e1',
    });
    await usecases.create(mikael, { slug: 'chef', name: 'Chef' });
    expect((await usecases.offers(mikael, 'chef')).offers).toEqual([
      expect.not.objectContaining({ offered: expect.anything() }),
      expect.objectContaining({ offered: 'source-decides' }),
    ]);
  });
  test('counting writes nothing: no audit row and no log line', async () => {
    const s = stack();
    await made(s);
    await s.usecases.change(karin, 'chef', {
      id: 'e1',
      revision: 1,
      document: document([{ kind: 'view', key: 'ledighet', capability: 'hr.leaveRequests' }]),
    });
    const audited = s.store.audit.length;
    const counted = s.asked.length;
    await s.usecases.offers(karin, 'chef');
    await s.usecases.draft(karin, 'chef');
    // Both were counted, the offers and the draft's check for nobody: the test fails if nothing is counted.
    expect(s.asked.slice(counted).map(a => a.how)).toEqual(['count', 'anyone']);
    expect(s.store.audit).toHaveLength(audited);
    expect(s.logs).toEqual([]);
  });
  test('under five people in the audience nothing is counted: no "Erbjuds", nothing for nobody (the floor)', async () => {
    for (const [people, said] of [
      [4, false],
      [5, true],
    ] as const) {
      const s = stack(({ targets }) => targets.map(() => 0), people);
      await made(s);
      const view = await s.usecases.change(karin, 'chef', {
        id: 'e1',
        revision: 1,
        document: document([{ kind: 'view', key: 'ledighet', capability: 'hr.leaveRequests' }]),
      });
      expect(view.items.ledighet?.nobody).toBe(said ? true : undefined);
      const offers = (await s.usecases.offers(karin, 'chef')).offers;
      expect(offers.map(o => o.offered)).toEqual(
        said
          ? [{ count: 0, of: 5 }, { count: 0, of: 5 }, { count: 0, of: 5 }, { count: 0, of: 5 }, 'source-decides']
          : [undefined, undefined, undefined, undefined, 'source-decides'],
      );
    }
  });
  test('a change of an audience, the entrance’s or a view’s, puts it in the audit row: ids, never names', async () => {
    const s = stack();
    await made(s);
    const first = await s.usecases.change(karin, 'chef', { id: 'e1', revision: 1, document: document([]) });
    expect(s.store.audit.at(-1)!.details).toMatchObject({
      parts: ['audience', 'views', 'sections'],
      audience: managers,
      opensFirstFor: { chef: managers },
    });
    const probe = document([]);
    probe.audience = { mode: 'selected', groups: ['ad:en-person'], units: ['unit-x'] };
    const second = await s.usecases.change(karin, 'chef', { id: first.id, revision: first.revision, document: probe });
    expect(s.store.audit.at(-1)!.details).toEqual({
      revision: 3,
      kinds: [],
      added: [],
      removed: [],
      changed: [],
      parts: ['audience'],
      audience: { mode: 'selected', groups: ['ad:en-person'], units: ['unit-x'] },
    });
    // Published as it stands: the publish row says the audiences it puts before readers.
    await s.usecases.publish(karin, 'chef', { id: second.id, revision: second.revision });
    expect(s.store.audit.at(-1)).toMatchObject({
      action: 'entrance.publish',
      details: { audience: probe.audience, opensFirstFor: { chef: managers } },
    });
    // A change that leaves every audience as it was names none.
    const renamed = { ...probe, name: 'Chefer' };
    await s.usecases.change(karin, 'chef', { id: second.id, revision: second.revision, document: renamed });
    expect(s.store.audit.at(-1)!.details).not.toHaveProperty('audience');
    expect(s.store.audit.at(-1)!.details).not.toHaveProperty('opensFirstFor');
  });
});

describe('an item that resolves for nobody says so', () => {
  test('a view, figure or action the editor resolves and nobody in the audience is offered is marked nobody', async () => {
    // Nobody among the managers is offered the leave requests; everything else reaches somebody.
    const s = stack(({ targets }) =>
      targets.map(t => (t.kind === 'view' && t.capability === 'hr.leaveRequests' ? 0 : 5)),
    );
    await made(s);
    const items: EntranceItem[] = [
      { kind: 'view', key: 'ledighet', capability: 'hr.leaveRequests' },
      // The same thing twice is asked about once.
      { kind: 'view', key: 'ledighet-igen', capability: 'hr.leaveRequests' },
      { kind: 'view', key: 'telefonbok', capability: 'phonebook.directory' },
      { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sick-leave' },
      { kind: 'action', key: 'tillbud', capability: 'incidents.report' },
      { kind: 'assistant', key: 'hr', id: 'eneo:hr' },
      { kind: 'link', key: 'lank', address: 'https://example.org/chef', name: 'Ny som chef' },
    ];
    const view = await s.usecases.change(karin, 'chef', { id: 'e1', revision: 1, document: document(items) });
    expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
    expect(view.items).toEqual({
      ledighet: { resolves: true, name: 'Ledighetsansökningar', source: 'Personalsystemet', nobody: true },
      'ledighet-igen': { resolves: true, name: 'Ledighetsansökningar', source: 'Personalsystemet', nobody: true },
      telefonbok: { resolves: true, name: 'Telefonbok', source: 'Telefonboken' },
      sjuk: { resolves: true, name: 'Sjukfrånvaro', source: 'Qlik' },
      tillbud: { resolves: true, name: 'Rapportera avvikelse', source: 'Avvikelsesystemet' },
      hr: { resolves: true, name: 'HR-assistenten', source: 'Eneo' },
      lank: { resolves: true, name: 'Ny som chef' },
    });
    expect(s.asked.at(-1)).toEqual({
      how: 'anyone',
      audience: managers,
      targets: [
        { kind: 'view', capability: 'hr.leaveRequests' },
        { kind: 'view', capability: 'phonebook.directory' },
        { kind: 'figure', connector: 'qlik', area: 'sick-leave' },
        { kind: 'action', capability: 'incidents.report' },
      ],
    });
  });
  test('an item the editor may not use is not asked about: it says only that it does not resolve for them', async () => {
    const s = stack(({ targets }) => targets.map(() => 0));
    await made(s);
    await s.usecases.change(karin, 'chef', {
      id: 'e1',
      revision: 1,
      document: document([
        { kind: 'view', key: 'ledighet', capability: 'hr.leaveRequests' },
        { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sick-leave' },
      ]),
    });
    const before = s.asked.length;
    // Mikael keeps every entrance and is offered neither: the check says so, and whether anyone is offered them is not his to learn.
    const view = await s.usecases.draft(mikael, 'chef');
    expect(view.items).toEqual({ ledighet: { resolves: false }, sjuk: { resolves: false } });
    expect(s.asked.length).toBe(before);
  });
});

describe('who keeps an entrance', () => {
  test('admin.entrances and the editors of one keep one; anyone else keeps none', async () => {
    const s = stack();
    expect(await s.usecases.keeps(mikael)).toBe(true);
    expect(await s.usecases.keeps(karin)).toBe(false);
    await made(s);
    expect(await s.usecases.keeps(karin)).toBe(true);
    expect(await s.usecases.keeps(hassan)).toBe(false);
  });
});

describe('what a connector’s changed manifest would break', () => {
  const section = (key: string, items: EntranceItem[]) => ({ key, heading: key, items });
  const doc = (name: string, ...sections: ReturnType<typeof section>[]): EntranceDocument => ({
    name,
    audience: { mode: 'all' },
    views: [
      { key: 'a', name: 'A', opensFirstFor: { mode: 'all' }, sections: sections.slice(0, 1) },
      { key: 'b', name: 'B', opensFirstFor: { mode: 'all' }, sections: sections.slice(1) },
    ],
  });
  test('one per entrance and thing, with where it is placed and why; links and other connectors are never named', () => {
    const draft = doc(
      'Chef',
      section('s1', [
        { kind: 'view', key: 'v1', capability: 'hr.leaveRequests' },
        { kind: 'action', key: 'a1', capability: 'hr.report' },
        { kind: 'link', key: 'l1', address: 'https://hr.example.org', name: 'HR' },
      ]),
      section('s2', [
        { kind: 'view', key: 'v2', capability: 'hr.leaveRequests' },
        { kind: 'figure', key: 'f1', connector: 'hr', area: 'employees' },
        { kind: 'figure', key: 'f2', connector: 'qlik', area: 'employees' },
        { kind: 'assistant', key: 'x1', id: 'hr:guide' },
        { kind: 'assistant', key: 'x2', id: 'hrx:guide' },
      ]),
    );
    const published = doc('Chefer', section('s1', [{ kind: 'view', key: 'v1', capability: 'hr.leaveRequests' }]));
    const breaks = brokenPlacements(
      [
        { slug: 'chef', draft, published },
        {
          slug: 'annan',
          draft: doc('Annan', section('s', [{ kind: 'view', key: 'v', capability: 'hr.other' }])),
          published: null,
        },
      ],
      'hr',
      [
        { kind: 'view', capability: 'hr.leaveRequests', reason: 'not-a-view' },
        { kind: 'action', capability: 'hr.report', reason: 'removed' },
        { kind: 'figure', area: 'employees', reason: 'no-figure' },
        { kind: 'assistant', reason: 'removed' },
      ],
    );
    expect(breaks).toEqual([
      {
        entrance: { slug: 'chef', name: 'Chef' },
        placed: ['draft'],
        kind: 'action',
        ref: 'action:hr.report',
        reason: 'removed',
      },
      {
        entrance: { slug: 'chef', name: 'Chef' },
        placed: ['draft'],
        kind: 'assistant',
        ref: 'assistant:hr:guide',
        reason: 'removed',
      },
      {
        entrance: { slug: 'chef', name: 'Chef' },
        placed: ['draft'],
        kind: 'figure',
        ref: 'figure:hr/employees',
        reason: 'no-figure',
      },
      {
        entrance: { slug: 'chef', name: 'Chef' },
        placed: ['draft', 'published'],
        kind: 'view',
        ref: 'view:hr.leaveRequests',
        reason: 'not-a-view',
      },
    ]);
    expect(brokenPlacements([{ slug: 'chef', draft, published }], 'hr', [])).toEqual([]);
  });
});
