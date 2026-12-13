import { describe, expect, test } from 'bun:test';
import {
  CommitmentsResultSchema,
  TalksResultSchema,
  checkContract,
  type AuthenticatedContext,
  type CommitmentsResult,
  type StaffOverview,
  type StaffPerson,
  type TalksResult,
} from '../../packages/contracts/src/index';
import { SEARCH_CONNECTOR, audiencedActorOf, type Actor } from '../../packages/connectors/src/index';
import { checkConnector } from '../../packages/connectors/src/check';
import { fetchManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import type { ConnectorManifest } from '../../packages/connectors/src/protocol';
import { createConnector } from '../../connectors/appraisals/connector.mjs';
import { memoryCalendar } from '../../packages/calendar/src/memory';
import { memoryConnectorStore } from '../../apps/server/src/connectors/adapters/memory';
import { connectorUsecases, type AdminDeps } from '../../apps/server/src/connectors/usecases/admin';
import { syncBundledRows, type ReconcileDeps } from '../../apps/server/src/connectors/reconcile';
import { memoryTalkStore } from '../../apps/server/src/modules/talks/adapters/memory';
import { talkInvitations, talkUsecases } from '../../apps/server/src/modules/talks/usecases';
import { talksConnector } from '../../apps/server/src/modules/talks/capabilities';
import { talkSeamCapabilities } from '../../apps/server/src/modules/talk-seam/capabilities';
import { talkSeamUsecases } from '../../apps/server/src/modules/talk-seam/usecases';
import type { Directory, Holders, Takeovers } from '../../apps/server/src/modules/talk-seam/model';
import { memoryObligations, memoryProposalStore } from '../../apps/server/src/modules/calendar/adapters/memory';
import type { UnitMember } from '../../apps/server/src/modules/calendar/model';
import { talksRound } from '../../apps/server/src/modules/calendar/adapters/talks-round';
import { calendarUsecases } from '../../apps/server/src/modules/calendar/usecases/samtal';
import { assertionFor, testJwks } from '../connector-authority';
import { Registry } from '../registry';

/**
 * The talks wiring as `apps/server/src/connectors/registry.ts` assembles it (D96 items 7 to 9), on memory adapters: the
 * built-in talks module is a bundled connector with an administrable row, the talks seam's two reads are part of Clew's
 * core connector, and the seam asks whichever system answers the profile now. A real planner (over a calendar in memory)
 * reads its round through `clew.talks`, as composition binds it, and its proposal store tells the talks module of an
 * invitation (D132): when a talk is booked is the talks module's record, and the planner follows it. The appraisals
 * fixture runs in process behind a fetch, as its own test runs it.
 */
const ORG = 'org-test';
const SECRET = 'test-secret-test-secret';
const T0 = '2026-11-10T09:00:00.000Z';
const persona = (
  id: string,
  name: string,
  role: 'manager' | 'employee',
  capabilities: string[] = [],
): AuthenticatedContext => ({
  id,
  name,
  unitId: 'unit-skola',
  unitLabel: 'Bergsåkers skola',
  role,
  organisationId: ORG,
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities,
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
// The fixture knows each person by the user name Clew signs into the assertion (D97).
const hillevi = { ...persona('hillevi', 'Hillevi Berg', 'manager'), userName: 'hillevi' };
const anna = { ...persona('p-anna', 'Anna Lindqvist', 'employee'), userName: 'anna' };
const mikael = persona('mikael', 'Mikael Lund', 'employee', ['admin.connectors']);
/** The manager a person moves to in the Q12 test; manages nobody until then. */
const gustav = { ...persona('gustav', 'Gustav Ek', 'manager'), userName: 'gustav' };
const staffPerson = (id: string, name: string, userName: string): StaffPerson => ({
  id,
  name,
  userName,
  email: userName + '@clew.test',
  role: 'employee',
  enabled: true,
});
// The user names of the development directory (`scripts/provisioner/directory.ts`), which the appraisals fixture uses.
const STAFF = [
  staffPerson('p-anna', 'Anna Lindqvist', 'anna'),
  staffPerson('p-erik', 'Erik Sandström', 'erik'),
  staffPerson('p-maria', 'Maria Källström', 'maria'),
  staffPerson('p-johan', 'Johan Byström', 'johan'),
  staffPerson('p-karin', 'Karin Lindqvist', 'karin'),
];
const overviews = new Map<string, StaffOverview>([
  ['hillevi', { units: [{ unitId: 'unit-skola', unitLabel: 'Bergsåkers skola', people: STAFF }] }],
]);
const personas = new Map([hillevi, anna, mikael, gustav].map(p => [p.id, p]));
const userNames = new Map<string, string>([
  ['hillevi', 'hillevi'],
  ['gustav', 'gustav'],
  ...STAFF.map(p => [p.id, p.userName!] as const),
]);

function world() {
  let now = Date.parse(T0);
  const clock = () => new Date(now);
  let n = 0;
  const ids = () => 'id-' + ++n;
  // Who manages whom in this world; a test may move a manager.
  const managers = new Map(overviews);
  const store = memoryTalkStore({
    persons: [...STAFF, { id: 'hillevi', name: 'Hillevi Berg', userName: 'hillevi' }].map(p => ({
      id: p.id,
      organisationId: ORG,
      name: p.name,
      userName: p.userName,
      enabled: true,
    })),
  });
  const registry = new Registry();
  // The planner, over a calendar in memory. Its round is `clew.talks` read as the person through the registry, and its
  // proposal store tells the talks module of an invitation, each in a talks transaction: as composition binds them.
  const account = { ref: 'memory:account:hillevi', email: 'hillevi@clew.test', name: 'Hillevi Berg' };
  const calendar = memoryCalendar(account);
  const team = async (p: AuthenticatedContext): Promise<UnitMember[]> =>
    (managers.get(p.id)?.units ?? []).flatMap(u =>
      u.people.map(m => ({ personId: m.id, ref: 'memory:account:' + m.id, email: m.email!, name: m.name })),
    );
  const proposals = memoryProposalStore({
    invitations: {
      established: i => store.transaction(tx => talkInvitations(tx, { ids }).established(i)),
      observed: o => store.transaction(tx => talkInvitations(tx, { ids }).observed(o)),
      moved: m => store.transaction(tx => talkInvitations(tx, { ids }).moved(m)),
      ended: e => store.transaction(tx => talkInvitations(tx, { ids }).ended(e)),
    },
  });
  const planner = calendarUsecases({
    store: proposals,
    bind: () => ({ provider: calendar }),
    team,
    round: talksRound({
      answers: p => !!registry.allowed(audiencedActorOf(p), 'clew.talks'),
      read: p => registry.run<TalksResult>(audiencedActorOf(p), 'clew.talks', {}),
      failed: () => undefined,
    }),
    clock,
    ids,
    people: { personaFor: async id => personas.get(id) },
    notify: async () => undefined,
    obligations: memoryObligations(),
  });
  const talks = talkUsecases({
    store,
    staff: async p => managers.get(p.id) ?? { units: [] },
    reports: async managerId =>
      new Set(
        (managers.get(managerId)?.units ?? []).flatMap(u => u.people.map(p => p.id)).filter(id => id !== managerId),
      ),
    siteName: async () => 'Medarbetarwebben',
    clock,
    ids,
  });
  // As composition/talks.ts builds the directory: the reader's user name and the people they manage now.
  const directory: Directory = async actor => ({
    self: { id: actor.id, userName: userNames.get(actor.id) ?? null },
    staff: (managers.get(actor.id)?.units ?? []).flatMap(u => u.people.map(p => ({ id: p.id, userName: p.userName }))),
  });
  // As composition/talks.ts asks the people module (D122): who holds these user names, active or not.
  const holders: Holders = async (_actor, names) =>
    new Map(
      names.flatMap(name => {
        const id = [...userNames].find(([, u]) => u === name.normalize('NFC').toLowerCase())?.[0];
        return id ? [[name, id] as const] : [];
      }),
    );
  // As composition/talks.ts asks the talks module (Q12): which points the reader may take over, as their grant is now.
  const takeovers: Takeovers = async (actor, ids) => {
    const p = personas.get(actor.id);
    return p ? talks.takeovers(p, ids) : new Set();
  };
  // As connectors/registry.ts assembles them: the seam's reads joined into Clew's core connector, the built-in bundled.
  const seam = talkSeamUsecases({ source: actor => registry.talkSource(actor), directory, holders, takeovers });
  registry.register({
    id: SEARCH_CONNECTOR,
    kind: 'core',
    source: 'Clew',
    areas: [],
    ...talkSeamCapabilities(seam, actor => !!registry.talkSource(actor)),
  });
  registry.register(
    talksConnector(talks, async actor => {
      const p = personas.get(actor.id);
      if (!p) throw new Error('unknown person');
      return p;
    }),
  );
  // The appraisal system as a remote connector an administrator adds; its records are dated from the test's today.
  const service = createConnector({ jwks: testJwks, secret: SECRET, today: () => '2026-11-10' });
  const serviceFetch: FetchLike = (input, init) => service.handle(new Request(input, init));
  const live = {
    register(source: { id: string; url: string; secret: string }, manifest: ConnectorManifest) {
      registry.replace(
        remoteConnector(manifest, {
          url: source.url,
          key: source.secret,
          assert: assertionFor(source.id, SECRET),
          fetch: serviceFetch,
        }),
      );
    },
    unregister: (id: string) => void registry.unregister(id),
  };
  const connectors = memoryConnectorStore();
  const secrets = {
    seal: (v: string, id: string) => `sealed(${id}):${v}`,
    open: (s: string, id: string) => s.replace(`sealed(${id}):`, ''),
    sealSetting: (v: string, id: string, key: string) => `sealed(${id}:${key}):${v}`,
    openSetting: (s: string, id: string, key: string) => s.replace(`sealed(${id}:${key}):`, ''),
  };
  const deps: AdminDeps = {
    internal: [],
    store: connectors,
    registry,
    clock,
    live,
    units: { list: async () => [] },
    groups: { list: async () => [] },
    secrets,
    transport: {
      fetchManifest: (url, id) => fetchManifest(url, id, serviceFetch),
      check: ({ url, id, secret }) =>
        checkConnector({
          url,
          id,
          key: secret,
          assert: assertionFor(id, SECRET),
          assertForeign: assertionFor(id, 'another-secret-another'),
          fetch: serviceFetch,
        }),
      handOver: async () => ({ state: 'unreachable' }),
    },
  };
  const reconcile: ReconcileDeps = {
    registry,
    store: connectors,
    secrets,
    live,
    bundled: [SEARCH_CONNECTOR, 'talks'],
    internal: [],
    clock,
    log: () => undefined,
  };
  return {
    registry,
    talks,
    store,
    calendar,
    planner,
    proposals,
    managers,
    connectors,
    admin: connectorUsecases(deps),
    reconcile,
    advance: (ms: number) => void (now += ms),
  };
}
const read = <T>(registry: Registry, p: AuthenticatedContext, name: string, input: unknown = {}) =>
  registry.run<T>(audiencedActorOf(p), name, input);
/**
 * The reads of the talks profile that never reach the model (D96 item 6): the composites, every system's action points
 * and another system's round. The built-in module's round, `talks.talks`, is opened (D122 item 3, D141 rule 4).
 */
const PROFILE = ['clew.talks', 'clew.commitments', 'talks.commitments'];
const noProfileTool = (registry: Registry, actor: Actor) =>
  expect(registry.tools(actor).filter(t => PROFILE.includes(t.name) || t.name.startsWith('appraisals.'))).toEqual([]);

describe('the talks wiring (D96 items 7 to 9)', () => {
  test('with the built-in module: clew.talks is writable, booked is the talk’s own record, and the talks area has the figure', async () => {
    const w = world();
    await syncBundledRows(w.reconcile);
    // A bundled row, enabled for everyone until an administrator says otherwise.
    expect((await w.connectors.read('talks'))!).toMatchObject({ bundled: true, state: 'enabled' });
    await w.talks.openRound('operator:cli', {
      organisationId: ORG,
      label: 'Utvecklingssamtal 2026',
      opensOn: '2026-09-01',
      dueOn: '2026-11-28',
    });
    // A meeting in the calendar whose title reads as a talk books nothing (D132): Maria stays missing.
    await w.calendar.create('samtal-maria', {
      title: 'Utvecklingssamtal · Maria Källström',
      start: '2026-11-19T08:00:00.000Z',
      end: '2026-11-19T09:00:00.000Z',
      participants: ['maria@clew.test'],
    });
    await w.talks.book(hillevi, 'p-erik', { start: '2026-11-20T08:00:00.000Z', end: '2026-11-20T09:00:00.000Z' });
    await w.talks.markHeld(hillevi, 'p-anna', { heldOn: '2026-11-03' });
    const pointId = await w.talks.addCommitment(hillevi, 'p-anna', {
      owner: 'employee',
      text: 'Gå kursen i arbetsrätt',
      dueOn: '2026-12-15',
    });

    expect(w.registry.talkSource(audiencedActorOf(hillevi))).toMatchObject({ builtIn: true, connectorId: 'talks' });
    const round = await read<TalksResult>(w.registry, hillevi, 'clew.talks');
    expect(checkContract(TalksResultSchema, round)).toBe(true);
    expect(round).toMatchObject({
      round: { label: 'Utvecklingssamtal 2026', opensOn: '2026-09-01', dueOn: '2026-11-28' },
      writable: true,
      source: 'Utvecklingssamtal',
    });
    const state = Object.fromEntries(round.rows.map(r => [r.personId, r.state]));
    expect(state).toEqual({
      'p-anna': 'held',
      'p-erik': 'booked',
      'p-maria': 'missing',
      'p-johan': 'missing',
      'p-karin': 'missing',
    });
    expect(round.bookedUnknown).toBeUndefined();
    expect(round.rows.find(r => r.personId === 'p-erik')).toMatchObject({
      at: '2026-11-20T08:00:00.000Z',
      until: '2026-11-20T09:00:00.000Z',
      invited: false,
    });

    const own = await read<CommitmentsResult>(w.registry, anna, 'clew.commitments');
    expect(checkContract(CommitmentsResultSchema, own)).toBe(true);
    expect(own).toMatchObject({ writable: true, source: 'Utvecklingssamtal' });
    expect(own.rows.map(r => [r.id, r.personId, r.owner, r.mine])).toEqual([[pointId, 'p-anna', 'employee', true]]);

    const area = (await w.registry.areas(audiencedActorOf(hillevi))).find(a => a.id === 'talks')!;
    expect(area.title).toBe('Utvecklingssamtal');
    expect(area.figure).toMatchObject({ label: 'Utvecklingssamtal hållna', value: '1 av 5' });
    noProfileTool(w.registry, audiencedActorOf(hillevi));
    noProfileTool(w.registry, audiencedActorOf(anna));
    // The built-in round is the manager's to have read for them, and the browser is told so; never an employee's.
    const tools = (p: AuthenticatedContext) => w.registry.tools(audiencedActorOf(p)).map(t => t.name);
    expect(tools(hillevi)).toContain('talks.talks');
    expect(tools(anna)).not.toContain('talks.talks');
    expect(w.registry.views(audiencedActorOf(hillevi)).find(v => v.capability === 'talks.talks')?.assistant).toBe(true);
  });

  test('switched off by an administrator, the enabled appraisal system answers read-only with its links; with neither, the composites are not offered', async () => {
    const w = world();
    await syncBundledRows(w.reconcile);
    await w.admin.add(mikael, { id: 'appraisals', url: 'http://appraisals', secret: SECRET });
    await w.admin.update(mikael, 'appraisals', { state: 'enabled' });
    // Both answer the profile: the built-in module does, while it is enabled.
    expect(w.registry.talkSource(audiencedActorOf(hillevi))).toMatchObject({ builtIn: true, connectorId: 'talks' });

    w.advance(60_000);
    await w.admin.update(mikael, 'talks', { state: 'disabled' });
    expect(w.connectors.audit.filter(a => a.subject === 'connector:talks')).toEqual([
      {
        actor: 'person:mikael',
        action: 'connector.disabled',
        subject: 'connector:talks',
        at: '2026-11-10T09:01:00.000Z',
        details: { from: 'enabled' },
      },
    ]);
    expect(w.registry.talkSource(audiencedActorOf(hillevi))).toMatchObject({
      builtIn: false,
      connectorId: 'appraisals',
    });
    const round = await read<TalksResult>(w.registry, hillevi, 'clew.talks');
    expect(checkContract(TalksResultSchema, round)).toBe(true);
    expect(round).toMatchObject({ writable: false, source: 'Samtalssystemet' });
    expect(round.rows.map(r => [r.personId, r.state])).toEqual([
      ['p-maria', 'missing'],
      ['p-erik', 'booked'],
      ['p-johan', 'booked'],
      ['p-anna', 'held'],
      ['p-karin', 'held'],
    ]);
    expect(round.rows.every(r => r.link?.startsWith('https://appraisals.example/'))).toBe(true);
    const hers = await read<CommitmentsResult>(w.registry, anna, 'clew.commitments');
    expect(checkContract(CommitmentsResultSchema, hers)).toBe(true);
    expect(hers.writable).toBe(false);
    expect(hers.rows.length).toBeGreaterThan(0);
    // Read-only: no row carries the built-in module's id, which only its write routes take.
    expect(hers.rows.every(r => r.id === undefined && r.personId === 'p-anna' && !!r.link)).toBe(true);
    // The built-in module's area is gone with it.
    expect((await w.registry.areas(audiencedActorOf(hillevi))).find(a => a.id === 'talks')).toBeUndefined();
    noProfileTool(w.registry, audiencedActorOf(hillevi));

    await w.admin.update(mikael, 'appraisals', { state: 'disabled' });
    expect(w.registry.talkSource(audiencedActorOf(hillevi))).toBeUndefined();
    for (const p of [hillevi, anna]) {
      expect(w.registry.allowed(audiencedActorOf(p), 'clew.talks')).toBeUndefined();
      expect(w.registry.allowed(audiencedActorOf(p), 'clew.commitments')).toBeUndefined();
      await expect(read(w.registry, p, 'clew.talks')).rejects.toThrow();
    }
    noProfileTool(w.registry, audiencedActorOf(hillevi));
  });

  test('a former manager keeps the action points they own about someone they no longer manage on their own list until done (M2)', async () => {
    const w = world();
    await w.talks.openRound('operator:cli', {
      organisationId: ORG,
      label: 'Utvecklingssamtal 2026',
      opensOn: '2026-09-01',
      dueOn: '2026-11-28',
    });
    const mentor = await w.talks.addCommitment(hillevi, 'p-anna', {
      owner: 'manager',
      text: 'Ordna en mentor',
      dueOn: '2026-12-15',
    });
    const course = await w.talks.addCommitment(hillevi, 'p-anna', {
      owner: 'employee',
      text: 'Gå kursen i arbetsrätt',
      dueOn: '2026-12-15',
    });
    // Anna moves to a unit Hillevi does not manage.
    w.managers.set('hillevi', {
      units: [{ unitId: 'unit-skola', unitLabel: 'Bergsåkers skola', people: STAFF.filter(p => p.id !== 'p-anna') }],
    });
    const own = await read<CommitmentsResult>(w.registry, hillevi, 'clew.commitments');
    expect(checkContract(CommitmentsResultSchema, own)).toBe(true);
    expect(own.rows.map(r => [r.id, r.personId, r.mine, r.done])).toEqual([[mentor, 'p-anna', true, false]]);
    // She reads nothing else about Anna, and ticks off her own point; it stays on her list, done, for the round.
    await expect(read(w.registry, hillevi, 'clew.commitments', { person: 'anna' })).rejects.toThrow();
    await expect(w.talks.completeCommitment(hillevi, course)).rejects.toThrow();
    await w.talks.completeCommitment(hillevi, mentor);
    expect(
      (await read<CommitmentsResult>(w.registry, hillevi, 'clew.commitments')).rows.map(r => [r.id, r.done]),
    ).toEqual([[mentor, true]]);
  });

  test('the person’s new manager reads the former manager’s open point with its id and ticks it off; the employee’s own has none (Q12)', async () => {
    const w = world();
    await w.talks.openRound('operator:cli', {
      organisationId: ORG,
      label: 'Utvecklingssamtal 2026',
      opensOn: '2026-09-01',
      dueOn: '2026-11-28',
    });
    const mentor = await w.talks.addCommitment(hillevi, 'p-anna', {
      owner: 'manager',
      text: 'Ordna en mentor',
      dueOn: '2026-12-15',
    });
    const course = await w.talks.addCommitment(hillevi, 'p-anna', {
      owner: 'employee',
      text: 'Gå kursen i arbetsrätt',
      dueOn: '2026-12-15',
    });
    const anna = STAFF.filter(p => p.id === 'p-anna');
    // While Hillevi manages Anna too, her point is hers: Gustav reads it without the id the write routes take.
    w.managers.set('gustav', { units: [{ unitId: 'unit-fritids', unitLabel: 'Fritidshemmet', people: anna }] });
    const ids = async () =>
      (await read<CommitmentsResult>(w.registry, gustav, 'clew.commitments', { person: 'anna' })).rows
        .map(r => [r.ref, r.id ?? null])
        .sort();
    expect(await ids()).toEqual(
      [
        ['commitment:talks:' + course, null],
        ['commitment:talks:' + mentor, null],
      ].sort(),
    );
    // Anna leaves Hillevi's unit: the point nobody who manages her owns is Gustav's to tick off, so it carries its id.
    w.managers.set('hillevi', {
      units: [{ unitId: 'unit-skola', unitLabel: 'Bergsåkers skola', people: STAFF.filter(p => p.id !== 'p-anna') }],
    });
    const read1 = await read<CommitmentsResult>(w.registry, gustav, 'clew.commitments', { person: 'anna' });
    expect(checkContract(CommitmentsResultSchema, read1)).toBe(true);
    expect(await ids()).toEqual(
      [
        ['commitment:talks:' + course, null],
        ['commitment:talks:' + mentor, mentor],
      ].sort(),
    );
    await w.talks.completeCommitment(gustav, mentor);
    expect(w.store.state.commitments.get(mentor)).toMatchObject({ doneBy: 'gustav' });
    await expect(w.talks.completeCommitment(gustav, course)).rejects.toThrow();
  });

  test('the planner follows the talks module’s record: a time set by hand, a talk held and its own invitation, which the proposal store tells of (D132)', async () => {
    const w = world();
    await syncBundledRows(w.reconcile);
    await w.talks.openRound('operator:cli', {
      organisationId: ORG,
      label: 'Utvecklingssamtal 2026',
      opensOn: '2026-09-01',
      dueOn: '2026-11-28',
    });
    await w.talks.book(hillevi, 'p-erik', { start: '2026-11-20T08:00:00.000Z', end: '2026-11-20T09:00:00.000Z' });
    await w.talks.markHeld(hillevi, 'p-anna', { heldOn: '2026-11-03' });
    // The nightly draw plans the three whose talk the round neither records as booked nor as held.
    const card = (await w.planner.ensureProposalThread(hillevi))!;
    expect(card.proposals.map(p => p.participant.name).sort()).toEqual([
      'Johan Byström',
      'Karin Lindqvist',
      'Maria Källström',
    ]);
    expect(card.trigger.reason).toBe('3 samtal saknar tid före 28 november');
    expect(await w.planner.samtalStatus(hillevi)).toMatchObject({ held: 1, booked: 1, members: 5 });
    // Maria's invitation is sent and read back: the execution's projection tells the talks module, as here.
    const marias = (await w.proposals.readThread('hillevi', card.id))!.proposals.find(
      p => p.participant.personId === 'p-maria',
    )!;
    await w.proposals.transaction(async tx => {
      await tx.updateProposals([marias.id], { status: 'confirmed' });
      await tx.invitations.established({
        actor: 'system:execution',
        invitationId: marias.id,
        managerId: 'hillevi',
        employeeId: 'p-maria',
        start: marias.start,
        end: marias.end,
        at: T0,
      });
    });
    const rowOf = async (id: string) =>
      (await read<TalksResult>(w.registry, hillevi, 'clew.talks')).rows.find(r => r.personId === id)!;
    // The talks module writes the instant in its stored form.
    expect(await rowOf('p-maria')).toMatchObject({
      state: 'booked',
      at: new Date(marias.start).toISOString(),
      invited: true,
    });
    expect(await w.planner.samtalStatus(hillevi)).toMatchObject({ held: 1, booked: 2, members: 5 });
    // She says no: the reply check ends the invitation in the transaction that records the answer, and the talk
    // lacks a time again.
    await w.proposals.transaction(async tx => {
      await tx.updateProposals([marias.id], { status: 'declined-by-invitee' });
      await tx.invitations.ended({ actor: 'assistant:obligation', invitationId: marias.id, why: 'declined', at: T0 });
    });
    expect((await rowOf('p-maria')).state).toBe('missing');
    expect(await w.planner.samtalStatus(hillevi)).toMatchObject({ held: 1, booked: 1, members: 5 });
    expect(
      w.store
        .audit()
        .filter(a => a.action.startsWith('talks.book'))
        .map(a => [a.actor, a.action]),
    ).toEqual([
      ['person:hillevi', 'talks.booked'],
      ['system:execution', 'talks.booked'],
      ['assistant:obligation', 'talks.booking_removed'],
    ]);
  });
});
