import { Registry, openGovernance } from '../../packages/connectors/src';
import { threadAccess } from '../../apps/server/src/threads/access';
import { itemEvents } from '../../apps/server/src/threads/domain';
import { draft as storedDraft } from '../store-contract';
import { expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { checkContract, type AuthenticatedContext, type ThreadItem } from '../../packages/contracts/src';
import { ScanResponseSchema } from '../../packages/connectors/src/protocol';
import type { ScanObservation, ThreadDraft } from '../../packages/connectors/src';
import { memoryRefreshStore } from '../../apps/server/src/threads/adapters/refresh-memory';
import { refreshUsecases } from '../../apps/server/src/threads/usecases/refresh';
import { reminderUsecases } from '../../apps/server/src/threads/usecases/reminders';
import type { PersonKeys } from '../../apps/server/src/threads/model';
import type { UserRecord } from '../../apps/server/src/modules/people/domain';
import { memoryPersonKeys } from '../person-keys';

const actor = {
  id: 'a',
  role: 'manager',
  unitId: 'unit',
  authorizationVersion: 'v1',
  async authorize() {},
} as unknown as AuthenticatedContext;
const draft = (revision = '1', period = '2026'): ThreadDraft => ({
  topic: 'cases',
  area: 'work',
  title: 'Uppgift',
  summary: 'Gör klart',
  reason: 'Aktuell',
  actions: [],
  occurrences: [{ key: 'case:1', revision, period }],
});
/** `people`: whose a source's key is (D122); without it a row names nobody. */
function world(people?: PersonKeys) {
  let now = Date.parse('2026-11-05T12:00:00.000Z'),
    n = 0,
    allowed = true;
  let observation: ScanObservation = { drafts: [draft()] };
  const store = memoryRefreshStore(),
    clock = () => new Date(now),
    key = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex');
  const deps = {
    store,
    clock,
    key,
    ids: () => `thread${++n}`,
    current: async () => (allowed ? actor : undefined),
    sources: async () => ['source'],
    system: (id: string) => (id === 'source' ? 'Ärendesystemet' : id),
    scan: async () => observation,
    ...(people ? { people } : {}),
  };
  const uc = refreshUsecases(deps);
  return {
    store,
    uc,
    deps,
    clock,
    /** `observedAt`: the instant the source says it read, as it writes it; the clock's, in UTC, by default. */
    set: (
      drafts: ThreadDraft[],
      completeness: 'complete' | 'partial' | 'delta' = 'complete',
      observedAt = clock().toISOString(),
    ) => {
      observation = {
        drafts,
        observation: {
          scope: 'unit:manager',
          observedAt,
          version: String(now),
          completeness,
          exhausted: true,
        },
      };
    },
    advance: () => {
      now += 60_001;
    },
    revoke: () => {
      allowed = false;
    },
  };
}
test("a scanned card's trigger names the system in words, the id stays on the thread and in the audit row", async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const thread = w.store.threads.dump()[0]!.thread;
  expect(thread).toMatchObject({ connector: 'source', trigger: { reason: 'Aktuell', source: 'Ärendesystemet' } });
  const before = new Date(w.clock().getTime() - 1).toISOString();
  expect(await w.store.threads.newestPushed(actor.id, 'source', before)).toBe(thread.trigger.at);
  expect(w.store.threads.audit.find(a => a.action === 'thread.pushed')).toMatchObject({
    subject: `thread:${thread.id}`,
    details: { connector: 'source' },
  });
  w.advance();
  w.set([draft('2')]);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread.trigger.source).toBe('Ärendesystemet');
  expect(await w.store.threads.newestPushed(actor.id, 'source', thread.trigger.at)).toBe(w.clock().toISOString());
});
test('an observation is ordered by its instant, whatever offset the source writes it with (DE-L7)', async () => {
  const w = world();
  const request = () => w.store.requests()[0]!;
  // 12:00 UTC, written in Swedish winter time: stored as an instant, in UTC with milliseconds as PostgreSQL reads it.
  w.set([draft('1')], 'complete', '2026-11-05T13:00:00+01:00');
  await w.uc.request(actor);
  await w.uc.tick();
  expect(request()).toMatchObject({ state: 'complete', observedAt: '2026-11-05T12:00:00.000Z' });
  // Half an hour older, though as text it sorts after what is stored: refused as stale, and nothing of it is kept.
  w.advance();
  w.set([draft('2')], 'complete', '2026-11-05T12:30:00+01:00');
  await w.uc.tick();
  expect(request()).toMatchObject({
    state: 'failed',
    error: 'stale-observation',
    observedAt: '2026-11-05T12:00:00.000Z',
  });
  expect(w.store.dump()[0]?.revision).toBe('1');
  expect(w.store.threads.audit.filter(a => a.action === 'refresh.failed').at(-1)).toMatchObject({
    details: { reason: 'stale-observation' },
  });
  // A minute newer, though as text it sorts before what is stored: taken.
  w.advance();
  w.set([draft('3')], 'complete', '2026-11-05T08:01:00-04:00');
  await w.uc.tick();
  expect(request()).toMatchObject({ state: 'complete', error: null, observedAt: '2026-11-05T12:01:00.000Z' });
  expect(w.store.dump()[0]).toMatchObject({ revision: '3', observedAt: '2026-11-05T12:01:00.000Z' });
});
test('the units a scanned card says it is about are kept on the card, and a card that says none has none (D135)', async () => {
  const w = world();
  w.set([
    { ...draft(), subjects: [{ entity: 'unit', key: 'unit-hr' }] },
    { ...draft(), topic: 'other', occurrences: [{ key: 'case:2', revision: '1', period: '2026' }] },
  ]);
  await w.uc.request(actor);
  await w.uc.tick();
  const byTopic = Object.fromEntries(
    w.store.threads.dump().map(r => [r.thread.topic.split(':')[0], r.thread.subjects]),
  );
  expect(byTopic).toEqual({ cases: [{ entity: 'unit', key: 'unit-hr' }], other: undefined });
});
/** A person of the memory directory, as SCIM provisioned them. */
const user = (id: string, userName: string | null, organisationId = 'org'): UserRecord => ({
  id,
  organisationId,
  externalId: null,
  userName,
  name: id,
  email: null,
  title: null,
  enabled: true,
  createdAt: '2026-11-01T00:00:00.000Z',
  updatedAt: '2026-11-01T00:00:00.000Z',
  photos: [],
  phoneNumbers: [],
  employments: [],
});
const row = (ref: string, key: string, entity: 'person' | 'unit' = 'person') => ({
  ref,
  label: ref,
  detail: '',
  selectable: false,
  selected: false,
  subject: { entity, key },
});
test("a scanned row that names a person by user name is kept by the id of whoever of the reader's organisation holds it (D122)", async () => {
  const users = new Map(
    [
      user('a', 'chef'),
      user('p-erik', 'erik.sandstrom'),
      // Enabled or not, a holder is the holder: the card says who the source meant.
      { ...user('p-leaver', 'asa.oberg'), enabled: false },
      // The same user name in another organisation is somebody else's.
      user('p-outside', 'ute.person', 'other-org'),
    ].map(u => [u.id, u] as const),
  );
  const w = world(memoryPersonKeys({ users }));
  w.set([
    {
      ...draft(),
      items: [
        // The source's own spelling: compared without regard to case.
        row('erik', 'Erik.Sandstrom'),
        row('leaver', 'asa.oberg'),
        row('nobody', 'okand.person'),
        row('outside', 'ute.person'),
        row('unit', 'unit-1', 'unit'),
      ],
    },
  ]);
  await w.uc.request(actor);
  await w.uc.tick();
  const thread = w.store.threads.dump()[0]!.thread;
  expect(thread.items.map(i => [i.ref, i.subject])).toEqual([
    ['erik', { entity: 'person', key: 'p-erik' }],
    ['leaver', { entity: 'person', key: 'p-leaver' }],
    // A user name nobody of the reader's organisation holds names nobody: the row keeps its text and no subject.
    ['nobody', undefined],
    ['outside', undefined],
    ['unit', { entity: 'unit', key: 'unit-1' }],
  ]);
  // The index from entity to cards keeps the id, never the source's key.
  const naming = (key: string) => w.store.threads.threadsNaming('a', [{ entity: 'person', key }]);
  expect((await naming('p-erik')).map(r => r.thread.id)).toEqual([thread.id]);
  expect(await naming('Erik.Sandstrom')).toEqual([]);
  expect(await naming('erik.sandstrom')).toEqual([]);
  expect(await naming('p-outside')).toEqual([]);
});
test('without whose a key is, a scanned row names nobody (D122)', async () => {
  const w = world();
  w.set([{ ...draft(), items: [row('erik', 'erik.sandstrom'), row('unit', 'unit-1', 'unit')] }]);
  await w.uc.request(actor);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread.items.map(i => i.subject)).toEqual([
    undefined,
    { entity: 'unit', key: 'unit-1' },
  ]);
});
/** A draft without occurrences of its own, which Clew revises by a digest of what the source wrote. */
const legacy = (topic: string, ...items: ThreadItem[]): ThreadDraft => {
  const { occurrences: _, ...rest } = draft();
  return { ...rest, topic, items };
};
test("a person renamed in Clew's directory alone is no change of the work: the rows are rewritten, and nothing reopens, wakes or is delivered again (D122)", async () => {
  const users = new Map([user('a', 'chef'), user('p-erik', 'erik.sandstrom')].map(u => [u.id, u] as const));
  const w = world(memoryPersonKeys({ users }));
  const drafts = ['open', 'snoozed', 'dismissed', 'receipted'].map(topic => legacy(topic, row('r1', 'erik.sandstrom')));
  w.set(drafts);
  await w.uc.request(actor);
  await w.uc.tick();
  const card = (topic: string) => w.store.threads.dump().find(x => x.thread.topic.startsWith(topic + ':'))!.thread;
  const until = '2026-11-07T07:00:00.000Z',
    snoozed = card('snoozed').id;
  await w.store.threads.transaction(async tx => {
    await tx.updateThread(snoozed, { snoozedUntil: until });
    await tx.scheduleTimer({
      id: `snooze:${snoozed}`,
      personId: 'a',
      threadId: snoozed,
      kind: 'snooze',
      unitId: 'unit',
      authorizationVersion: 'v1',
      dueAt: until,
      requestedAt: w.clock().toISOString(),
    });
    await tx.updateThread(card('dismissed').id, { state: 'dismissed' });
    await tx.updateThread(card('receipted').id, {
      state: 'handled',
      receipt: { at: w.clock().toISOString(), headline: 'Klart', rows: [], undoUntil: null, undoCapability: null },
    });
  });
  const revisions = w.store.dump().map(o => o.revision);
  // Erik is renamed in the directory; the source still names him by the name it knows, which now names nobody.
  users.get('p-erik')!.userName = 'erik.sand';
  w.advance();
  w.set(drafts);
  await w.uc.tick();
  expect(w.store.dump().map(o => o.revision)).toEqual(revisions);
  expect(card('open')).toMatchObject({ state: 'open', trigger: { reason: 'Aktuell' } });
  expect(card('snoozed')).toMatchObject({ state: 'open', snoozedUntil: until });
  expect([card('open'), card('snoozed')].map(t => t.items.map(i => i.subject))).toEqual([[undefined], [undefined]]);
  expect(await w.store.threads.readTimer(`snooze:${snoozed}`)).toMatchObject({ state: 'active' });
  expect(w.store.threads.cancelled).toEqual([]);
  expect(card('dismissed').state).toBe('dismissed');
  expect(w.store.threads.dump().filter(x => x.thread.topic.startsWith('receipted:'))).toHaveLength(1);
  expect(w.store.threads.audit.filter(a => a.action === 'thread.refreshed').map(a => [a.subject, a.details])).toEqual([
    [`thread:${card('open').id}`, { materialChange: false, connector: 'source' }],
    [`thread:${snoozed}`, { materialChange: false, connector: 'source' }],
  ]);
  // One word per card when it was pushed, and none since.
  expect(w.store.threads.deliveries).toHaveLength(4);
});
test('a source that names another person in a row has changed the work, and the card comes back (D122)', async () => {
  const users = new Map(
    [user('a', 'chef'), user('p-erik', 'erik.sandstrom'), user('p-anna', 'anna')].map(u => [u.id, u] as const),
  );
  const w = world(memoryPersonKeys({ users }));
  w.set([legacy('leave', row('r1', 'erik.sandstrom'))]);
  await w.uc.request(actor);
  await w.uc.tick();
  const id = w.store.threads.dump()[0]!.thread.id;
  await w.store.threads.transaction(tx => tx.updateThread(id, { state: 'dismissed' }));
  w.advance();
  w.set([legacy('leave', row('r1', 'anna'))]);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({
    state: 'open',
    items: [{ ref: 'r1', subject: { entity: 'person', key: 'p-anna' } }],
    trigger: { reason: 'Källan har ändrat uppgiften. Aktuell' },
  });
  expect(w.store.threads.audit.filter(a => a.action === 'thread.refreshed').map(a => a.details)).toEqual([
    { materialChange: true, connector: 'source' },
  ]);
  expect(w.store.threads.deliveries).toHaveLength(2);
});
test('an unchanged card is not rewritten when its stored copy has another key order or lacks an absent property', async () => {
  const w = world();
  const action = { id: 'open', label: 'Öppna', capability: 'source.open', kind: 'read' };
  w.set([{ ...draft(), actions: [action] } as ThreadDraft]);
  await w.uc.request(actor);
  await w.uc.tick();
  // What a JSON column hands back: the same action, keys in its own order; the draft now also names an absent property.
  w.advance();
  w.set([
    {
      ...draft(),
      actions: [{ kind: 'read', capability: 'source.open', label: 'Öppna', id: 'open', input: undefined }],
    } as ThreadDraft,
  ]);
  await w.uc.tick();
  expect(w.store.threads.audit.filter(a => a.action === 'thread.refreshed')).toEqual([]);
  // A real difference is still written.
  w.advance();
  w.set([{ ...draft(), actions: [{ ...action, label: 'Visa' }] } as ThreadDraft]);
  await w.uc.tick();
  expect(w.store.threads.audit.filter(a => a.action === 'thread.refreshed')).toHaveLength(1);
});
test('dismissal suppresses unchanged work, a changed revision explains its return, and a new period is distinct', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const first = w.store.threads.dump()[0]!.thread;
  await w.store.threads.transaction(tx => tx.updateThread(first.id, { state: 'dismissed' }));
  w.advance();
  w.set([draft()]);
  await w.uc.tick();
  expect(w.store.threads.dump()).toHaveLength(1);
  expect(w.store.dump()[0]).toMatchObject({ disposition: 'dismissed', sourceState: 'open' });
  w.advance();
  w.set([draft('2')]);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({
    state: 'open',
    trigger: { reason: 'Källan har ändrat uppgiften. Aktuell' },
  });
  w.advance();
  w.set([draft('1', '2027')]);
  await w.uc.tick();
  expect(w.store.dump()).toHaveLength(2);
  expect(w.store.threads.dump()).toHaveLength(2);
  expect(w.store.dump().find(o => o.period === '2026')?.sourceState).toBe('resolved');
});
test('a card the person handed on keeps waiting across unchanged scans, comes back on a changed revision, and ends with its source (D139)', async () => {
  const w = world();
  const handOn = { label: 'Jag har bett min chef', waitingOn: 'din chef' };
  const offered = (revision = '1'): ThreadDraft => ({ ...draft(revision), handOn });
  const card = () => w.store.threads.dump()[0]!.thread;
  const refreshed = () => w.store.threads.audit.filter(a => a.action === 'thread.refreshed').length;
  w.set([offered()]);
  await w.uc.request(actor);
  await w.uc.tick();
  expect(card().handOn).toEqual(handOn);
  const handedOn = { to: 'din chef', at: w.clock().toISOString() };
  await w.store.threads.transaction(tx => tx.updateThread(card().id, { waitingOn: 'din chef', handedOn }));
  // The same occurrence, raised again: the draft names nobody, and the card still waits on whom the person said.
  w.advance();
  w.set([offered()]);
  await w.uc.tick();
  expect(card()).toMatchObject({ state: 'open', waitingOn: 'din chef', handedOn });
  expect(refreshed()).toBe(0);
  // New words on the same revision are followed, and the hand-over stands.
  w.advance();
  w.set([{ ...offered(), summary: 'Gör klart i dag' }]);
  await w.uc.tick();
  expect(card()).toMatchObject({ summary: 'Gör klart i dag', waitingOn: 'din chef', handedOn });
  expect(refreshed()).toBe(1);
  // A changed revision is the person's again, as it breaks a snooze.
  w.advance();
  w.set([offered('2')]);
  await w.uc.tick();
  expect(card()).toMatchObject({ state: 'open', waitingOn: null, handOn });
  expect('handedOn' in card()).toBe(false);
  // Handed on again, then the source stops raising it: handled, waiting on nobody, with nothing handed on.
  await w.store.threads.transaction(tx => tx.updateThread(card().id, { waitingOn: 'din chef', handedOn }));
  w.advance();
  w.set([]);
  await w.uc.tick();
  expect(card()).toMatchObject({ state: 'handled', waitingOn: null });
  expect('handedOn' in card()).toBe(false);
  expect(w.store.threads.audit.some(a => a.action === 'thread.source_resolved')).toBe(true);
});
test('a scan answer is accepted with and without the offer, and refused when the offer is not whole (D139)', () => {
  const answer = (handOn?: unknown) => ({ drafts: [{ ...draft(), ...(handOn === undefined ? {} : { handOn }) }] });
  expect(checkContract(ScanResponseSchema, answer())).toBe(true);
  expect(checkContract(ScanResponseSchema, answer({ label: 'Jag har bett min chef', waitingOn: 'din chef' }))).toBe(
    true,
  );
  for (const broken of [{ label: 'Jag har bett min chef' }, { label: '', waitingOn: 'din chef' }, 'din chef', null])
    expect(checkContract(ScanResponseSchema, answer(broken))).toBe(false);
  expect(checkContract(ScanResponseSchema, answer({ label: 'x'.repeat(61), waitingOn: 'din chef' }))).toBe(false);
});
test('a source that says itself whom the card waits on is believed over the person, and an offer taken away leaves the card (D139)', async () => {
  const w = world();
  const handOn = { label: 'Jag har bett min chef', waitingOn: 'din chef' };
  const card = () => w.store.threads.dump()[0]!.thread;
  w.set([{ ...draft(), handOn }]);
  await w.uc.request(actor);
  await w.uc.tick();
  const handedOn = { to: 'din chef', at: w.clock().toISOString() };
  await w.store.threads.transaction(tx => tx.updateThread(card().id, { waitingOn: 'din chef', handedOn }));
  w.advance();
  w.set([{ ...draft(), waitingOn: 'lönekontoret' }]);
  await w.uc.tick();
  expect(card().waitingOn).toBe('lönekontoret');
  expect('handedOn' in card() || 'handOn' in card()).toBe(false);
});
test("a card the source changed is rewritten from it, the person's own selection of the rows that remain kept", async () => {
  const w = world();
  const item = (ref: string): ThreadItem => ({ ref, label: ref, detail: '', selectable: true, selected: true });
  w.set([{ ...draft(), items: [item('r1'), item('r2')] }]);
  await w.uc.request(actor);
  await w.uc.tick();
  const card = w.store.threads.dump()[0]!.thread;
  await w.store.threads.transaction(tx =>
    tx.updateThread(card.id, { items: card.items.map(i => (i.ref === 'r1' ? { ...i, selected: false } : i)) }),
  );
  // r2 was done outside Clew and r3 came in: the card follows its source, and r1 stays as the person left it.
  w.advance();
  w.set([{ ...draft('2'), title: 'Uppgift, ändrad', items: [item('r1'), item('r3')] }]);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({
    id: card.id,
    title: 'Uppgift, ändrad',
    items: [
      { ref: 'r1', selected: false },
      { ref: 'r3', selected: true },
    ],
  });
  expect(w.store.threads.audit.filter(a => a.subject === `thread:${card.id}`).map(a => a.action)).toEqual([
    'thread.pushed',
    'thread.refreshed',
  ]);
});
test('a source that changes the work of a snoozed card brings it back: the snooze and its timer end, and the person is told again (D28)', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const id = w.store.threads.dump()[0]!.thread.id,
    until = '2026-11-07T07:00:00.000Z';
  await w.store.threads.transaction(async tx => {
    await tx.updateThread(id, { snoozedUntil: until });
    await tx.scheduleTimer({
      id: `snooze:${id}`,
      personId: 'a',
      threadId: id,
      kind: 'snooze',
      unitId: 'unit',
      authorizationVersion: 'v1',
      dueAt: until,
      requestedAt: w.clock().toISOString(),
    });
  });
  w.advance();
  w.set([draft('2')]);
  await w.uc.tick();
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({
    state: 'open',
    snoozedUntil: null,
    trigger: { reason: 'Källan har ändrat uppgiften. Aktuell' },
  });
  expect(await w.store.threads.readTimer(`snooze:${id}`)).toMatchObject({ state: 'cancelled' });
  expect(w.store.threads.cancelled).toEqual([`snooze:${id}:v2:1`]);
  expect(w.store.threads.audit.filter(a => a.action === 'thread.refreshed').map(a => a.details)).toEqual([
    { materialChange: true, connector: 'source' },
  ]);
  // The snooze ended because the source changed the work, in the scan's own transaction, after what it read in.
  const rows = w.store.threads.audit.filter(a => a.subject === `thread:${id}`);
  expect(rows.map(a => [a.actor, a.action])).toEqual([
    ['assistant:scan', 'thread.pushed'],
    ['assistant:scan', 'thread.refreshed'],
    ['assistant:scan', 'thread.woken'],
  ]);
  expect(rows.at(-1)!.details).toEqual({ reason: 'changed', snoozedUntil: until });
  // So the card's history can say it: "tog upp ärendet igen när … ändrade det".
  expect(itemEvents(rows, { actions: [] }, 'person:a')[0]).toMatchObject({
    by: 'clew',
    kind: 'woken',
    reason: 'changed',
  });
  // One word when it was pushed and one now it is back.
  expect(w.store.threads.deliveries).toHaveLength(2);
});
test('a change the source makes to a card that is not snoozed says nothing of waking', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  w.advance();
  w.set([draft('2')]);
  await w.uc.tick();
  expect(w.store.threads.audit.map(a => a.action)).not.toContain('thread.woken');
});
async function parkCard(store: ReturnType<typeof memoryRefreshStore>, threadId: string, at: Date) {
  const dueAt = new Date(at.getTime() + 180_000).toISOString();
  await store.threads.transaction(async tx => {
    await tx.updateThread(threadId, { snoozedUntil: dueAt });
    for (const kind of ['reminder', 'snooze'] as const) {
      await tx.scheduleTimer({
        id: kind + ':' + threadId,
        threadId,
        personId: actor.id,
        kind,
        unitId: actor.unitId,
        authorizationVersion: actor.authorizationVersion,
        requestedAt: at.toISOString(),
        dueAt,
      });
    }
  });
}
test('a late personal timer cannot reopen a card resolved at the source', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const id = w.store.threads.dump()[0]!.thread.id;
  await parkCard(w.store, id, w.clock());
  w.advance();
  w.set([], 'partial');
  await w.uc.tick();
  const timers = ['snooze:' + id, 'reminder:' + id];
  for (const timer of timers) expect((await w.store.threads.readTimer(timer))?.state).toBe('active');
  w.advance();
  w.set([], 'complete');
  await w.uc.tick();
  w.advance();
  const reminders = reminderUsecases({ store: w.store.threads, clock: w.clock, authorized: async () => true });
  for (const timer of timers) {
    expect(await reminders.fire(timer, 1)).toBe('skipped');
    expect((await w.store.threads.readTimer(timer))?.state).toBe('cancelled');
  }
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({ state: 'handled', snoozedUntil: null });
  expect(w.store.threads.audit.filter(e => e.action === 'thread.source_resolved')).toHaveLength(1);
});
test('only an exhausted complete snapshot or an explicit tombstone resolves missing work', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  w.advance();
  w.set([], 'partial');
  await w.uc.tick();
  expect(w.store.dump()[0]?.sourceState).toBe('open');
  w.advance();
  w.set([], 'complete');
  await w.uc.tick();
  expect(w.store.dump()[0]?.sourceState).toBe('resolved');
  expect(w.store.threads.dump()[0]?.thread.state).toBe('handled');
  expect(w.store.threads.audit.some(a => a.action === 'work.resolved')).toBe(true);
});
test('a scan cannot overwrite an action accepted after its baseline was captured', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  w.advance();
  const job = (await w.store.claim(w.clock().toISOString(), w.clock().toISOString()))!,
    baseline = await w.store.baseline(job);
  const t = w.store.threads.dump()[0]!.thread;
  await w.store.threads.transaction(tx =>
    tx.updateThread(t.id, {
      state: 'handled',
      receipt: { at: w.clock().toISOString(), headline: 'Klart', rows: [], undoUntil: null, undoCapability: null },
    }),
  );
  await w.uc.finish(job, baseline, { drafts: [draft('2')] });
  expect(w.store.threads.dump()[0]!.thread).toMatchObject({ state: 'handled', receipt: { headline: 'Klart' } });
  expect(w.store.dump()[0]?.revision).toBe('1');
});
test('concurrent requests coalesce across worker instances; old leases and revoked assignments cannot commit', async () => {
  const w = world();
  await Promise.all([w.uc.request(actor), w.uc.request(actor)]);
  const jobs = await Promise.all([
    w.store.claim(w.clock().toISOString(), new Date(w.clock().getTime() + 1000).toISOString()),
    w.store.claim(w.clock().toISOString(), new Date(w.clock().getTime() + 1000).toISOString()),
  ]);
  expect(jobs.filter(Boolean)).toHaveLength(1);
  w.advance();
  const current = (await w.store.claim(w.clock().toISOString(), w.clock().toISOString()))!;
  await w.uc.finish(jobs.find(Boolean)!, {}, { drafts: [draft()] });
  expect(w.store.dump()).toEqual([]);
  await w.uc.finish(current, {}, undefined, 'authorization-required');
  expect(w.store.dump()).toEqual([]);
  expect((await w.store.statuses(actor.id))[0]?.state).toBe('blocked');
});
test('source reads are independent of requesting refresh and a revoked actor never scans', async () => {
  const w = world();
  let scanned = 0;
  const uc = refreshUsecases({
    ...w.deps,
    scan: async () => {
      scanned++;
      return new Promise<never>(() => {});
    },
  });
  await uc.request(actor);
  expect(scanned).toBe(0);
  w.revoke();
  await uc.tick();
  expect(scanned).toBe(0);
  expect((await w.store.statuses(actor.id))[0]?.error).toBe('authorization-required');
});

test('a change of assignments closes the open card made under the old authority as the new one is made, and back again (D135)', async () => {
  const store = memoryRefreshStore();
  let current = { ...actor },
    time = Date.parse('2026-11-07T12:00:00Z'),
    n = 0;
  const uc = refreshUsecases({
    store,
    clock: () => new Date(time),
    ids: () => `superseded-${++n}`,
    key: value => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    current: async () => current,
    sources: async () => ['source'],
    system: () => 'Source',
    // The same work under the same primary unit and role: only the set of assignments, and so the authority, moves.
    scan: async p => ({
      drafts: [draft()],
      observation: {
        scope: p.unitId + ':' + p.role,
        observedAt: new Date(time).toISOString(),
        version: String(time),
        completeness: 'complete',
        exhausted: true,
      },
    }),
  });
  const scanAs = async (version: string) => {
    current = { ...current, authorizationVersion: version };
    time += 60_001;
    await uc.request(current);
    // Every due request is claimed in turn: the old authority's is refused, the new one's scans.
    while (await uc.tick());
  };
  const cards = () => store.threads.dump().map(r => [r.thread.sourceAuthorization, r.thread.state]);
  await scanAs('v1');
  expect(cards()).toEqual([['v1', 'open']]);
  const old = store.threads.dump()[0]!.thread.id;
  await parkCard(store, old, new Date(time));
  await scanAs('v2');
  for (const kind of ['snooze', 'reminder'])
    expect((await store.threads.readTimer(kind + ':' + old))?.state).toBe('cancelled');
  expect(cards()).toEqual([
    ['v1', 'handled'],
    ['v2', 'open'],
  ]);
  await scanAs('v1');
  expect(cards()).toEqual([
    ['v1', 'handled'],
    ['v2', 'handled'],
    ['v1', 'open'],
  ]);
  expect(store.threads.audit.filter(a => a.action === 'thread.superseded').map(a => a.subject)).toEqual([
    'thread:superseded-1',
    'thread:superseded-2',
  ]);
});
test('source snapshots keep their original authority across transfers, role changes and history reads', async () => {
  const store = memoryRefreshStore();
  const registry = new Registry()
    .register({ id: 'source', kind: 'passthrough', source: 'Source', areas: [], capabilities: [] })
    .govern('source', openGovernance());
  let current = { ...actor },
    time = Date.parse('2026-11-07T12:00:00Z'),
    n = 0,
    empty = false;
  const uc = refreshUsecases({
    store,
    clock: () => new Date(time),
    ids: () => `authority-${++n}`,
    key: value => createHash('sha256').update(JSON.stringify(value)).digest('hex'),
    current: async () => current,
    sources: async () => ['source'],
    system: () => 'Source',
    scan: async p => ({
      drafts: empty
        ? []
        : [{ ...draft(), title: `Work for ${p.unitId}`, summary: `Content for ${p.authorizationVersion}` }],
      observation: {
        scope: p.unitId + ':' + p.role,
        observedAt: new Date(time).toISOString(),
        version: String(time),
        completeness: 'complete',
        exhausted: true,
      },
    }),
  });
  const access = threadAccess(store.threads, registry);
  await uc.request(current);
  await uc.tick();
  const original = (await access.list(current, new Date(time).toISOString()))[0]!;
  expect(original.sourceAuthorization).toBe('v1');
  current = { ...current, unitId: 'other-unit', authorizationVersion: 'v2' };
  empty = true;
  time++;
  await uc.request(current);
  await uc.tick();
  expect(await access.list(current, new Date(time).toISOString())).toEqual([]);
  expect(await access.read(current, original.id)).toBeUndefined();
  // A new positive observation creates new history; it never adopts the old projection.
  empty = false;
  time += 60_001;
  await uc.request(current);
  await uc.tick();
  await uc.tick();
  const transferred = (await access.list(current, new Date(time).toISOString()))[0]!;
  expect(transferred.id).not.toBe(original.id);
  expect(transferred.sourceAuthorization).toBe('v2');
  expect(JSON.stringify(transferred)).not.toContain('Content for v1');
  // Same assignment with a new grant version is also a new authorization boundary.
  current = { ...current, authorizationVersion: 'v3' };
  time++;
  expect(await access.read(current, transferred.id)).toBeUndefined();
  await uc.request(current);
  await uc.tick();
  const renewed = (await access.list(current, new Date(time).toISOString()))[0]!;
  expect(renewed.id).not.toBe(transferred.id);
  expect(renewed.sourceAuthorization).toBe('v3');
  await store.threads.transaction(tx => tx.updateThread(renewed.id, { state: 'handled' }));
  current = { ...current, role: 'employee', authorizationVersion: 'v4' };
  expect(await access.list(current, new Date(time).toISOString())).toEqual([]);
  expect(await access.read(current, renewed.id)).toBeUndefined();
  expect(await store.threads.readThread(current.id, original.id)).toBeDefined();
});

test('legacy source cards fail closed and a fresh scan cannot adopt their old messages', async () => {
  const w = world();
  const old = storedDraft(actor.id, {
    id: 'legacy',
    connector: 'source',
    topic: 'cases',
    sourceAuthorization: undefined,
  });
  await w.store.threads.transaction(async tx => {
    await tx.insertThread(old);
    await tx.addMessage(old.id, {
      role: 'assistant',
      body: 'Unverified old source content',
      at: w.clock().toISOString(),
    });
  });
  const registry = new Registry()
    .register({ id: 'source', kind: 'passthrough', source: 'Source', areas: [], capabilities: [] })
    .govern('source', openGovernance());
  const access = threadAccess(w.store.threads, registry);
  expect(await access.read(actor, old.id)).toBeUndefined();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const visible = await access.list(actor, w.clock().toISOString());
  expect(visible).toHaveLength(1);
  expect(visible[0]!.id).not.toBe(old.id);
  expect(JSON.stringify(visible)).not.toContain('Unverified old source content');
});

test('a changed authority cannot create another approval for an occurrence with an unknown execution', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const old = w.store.threads.dump()[0]!.thread;
  await w.store.threads.transaction(tx =>
    tx.updateThread(old.id, { execution: { id: 'uncertain', state: 'unknown' } } as never),
  );
  const renewed = { ...actor, authorizationVersion: 'v2' };
  const uc = refreshUsecases({ ...w.deps, current: async () => renewed });
  await uc.request(renewed);
  await uc.tick();
  expect(w.store.threads.dump()).toHaveLength(1);
  expect(w.store.threads.dump()[0]!.thread.execution?.id).toBe('uncertain');
});

test('legacy cards with an uncertain action are retained without creating a second approval', async () => {
  const w = world();
  const old = storedDraft(actor.id, {
    id: 'legacy-uncertain',
    connector: 'source',
    topic: 'cases',
    sourceAuthorization: undefined,
  });
  await w.store.threads.transaction(async tx => {
    await tx.insertThread(old);
    await tx.updateThread(old.id, { execution: { id: 'uncertain', state: 'unknown' } } as never);
  });
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  expect(w.store.threads.dump()).toHaveLength(1);
  expect(w.store.threads.dump()[0]!.thread.execution?.id).toBe('uncertain');
});

test('renewed authority preserves dismissal of an unchanged source occurrence', async () => {
  const w = world();
  w.set([draft()]);
  await w.uc.request(actor);
  await w.uc.tick();
  const old = w.store.threads.dump()[0]!.thread;
  await w.store.threads.transaction(tx => tx.updateThread(old.id, { state: 'dismissed' }));
  const renewed = { ...actor, authorizationVersion: 'v2' };
  const uc = refreshUsecases({ ...w.deps, current: async () => renewed });
  await uc.request(renewed);
  await uc.tick();
  expect(w.store.threads.dump()).toHaveLength(1);
  expect(w.store.threads.dump()[0]!.thread.state).toBe('dismissed');
});

// D70 item 2: after a decision on some of a card's rows, the rows still waiting in the source come back at the next scan
// as a card of their own; the decided card stays as history, and a row whose answer is not known is never offered again.
const invoice = (ref: string): ThreadItem => ({ ref, label: ref, detail: '', selectable: true, selected: false });
const invoices = (...refs: string[]): ThreadDraft => ({
  topic: 'invoices',
  area: 'work',
  title: `Attestera ${refs.length} fakturor`,
  summary: 'Väntar på attest',
  reason: 'Aktuell',
  items: refs.map(invoice),
  actions: [
    {
      id: 'approve',
      label: 'Attestera valda',
      kind: 'execute',
      role: 'primary',
      capability: 'source.approve',
      usesItems: true,
    },
  ],
  occurrences: refs.map(key => ({ key, revision: '1', period: 'once' })),
});
const decided = (
  outcomes: Record<string, 'done' | 'failed' | 'unknown' | 'skipped'>,
  state: 'succeeded' | 'partial' | 'failed',
  open = false,
) => ({
  ...(open ? {} : { state: 'handled' as const }),
  execution: { id: 'exec1', decisionId: 'card:1', operation: 'source.approve', state, reason: null, compensates: null },
  receipt: {
    at: '2026-11-05T12:00:30.000Z',
    headline: 'Beslut',
    rows: Object.entries(outcomes).map(([ref, outcome]) => ({ ref, label: ref, detail: '', outcome })),
    undoUntil: null,
    undoCapability: null,
  },
});
const open = (w: ReturnType<typeof world>) =>
  w.store.threads
    .dump()
    .map(x => x.thread)
    .filter(t => t.state === 'open');

test('the rows a decision left behind come back as a card of their own, and the decided card stays as history (D70)', async () => {
  const w = world();
  w.set([invoices('a', 'b', 'c')]);
  await w.uc.request(actor);
  await w.uc.tick();
  const first = open(w)[0]!;
  await w.store.threads.transaction(tx => tx.updateThread(first.id, decided({ a: 'done' }, 'succeeded')));
  // The attested invoice has left the source; the two others wait, unchanged.
  w.advance();
  w.set([invoices('b', 'c')]);
  await w.uc.request(actor);
  await w.uc.tick();
  const next = open(w);
  expect(next.map(t => [t.title, t.items.map(i => i.ref)])).toEqual([['Attestera 2 fakturor', ['b', 'c']]]);
  expect(next[0]!.id).not.toBe(first.id);
  expect(w.store.threads.dump().find(x => x.thread.id === first.id)!.thread).toMatchObject({
    state: 'handled',
    receipt: { rows: [{ ref: 'a', outcome: 'done' }] },
  });
  expect(w.store.threads.audit.filter(a => a.action === 'thread.pushed').map(a => a.subject)).toEqual([
    `thread:${first.id}`,
    `thread:${next[0]!.id}`,
  ]);
  // The next scan keeps the new card; nothing is made twice.
  w.advance();
  await w.uc.request(actor);
  await w.uc.tick();
  expect(open(w).map(t => t.id)).toEqual([next[0]!.id]);
});

test('a card where the decision failed is closed when the next scan carries what still waits, with its retry card', async () => {
  const w = world();
  w.set([invoices('a', 'b', 'c')]);
  await w.uc.request(actor);
  await w.uc.tick();
  const first = open(w)[0]!;
  await w.store.threads.transaction(async tx => {
    await tx.updateThread(first.id, decided({ a: 'failed', b: 'failed' }, 'failed', true));
    await tx.insertThread({
      ...first,
      id: 'retry:exec1',
      topic: 'retry:exec1',
      title: 'Granska 2 avvisade rader igen',
      items: first.items.filter(i => i.ref !== 'c'),
      personId: 'a',
    } as Parameters<typeof tx.insertThread>[0]);
  });
  w.advance();
  w.set([invoices('a', 'b', 'c')]);
  await w.uc.request(actor);
  await w.uc.tick();
  const next = open(w);
  expect(next.map(t => t.items.map(i => i.ref))).toEqual([['a', 'b', 'c']]);
  const byId = (id: string) => w.store.threads.dump().find(x => x.thread.id === id)!.thread;
  expect(byId(first.id)).toMatchObject({ state: 'handled', receipt: { headline: 'Beslut' } });
  expect(byId('retry:exec1').state).toBe('handled');
  expect(
    w.store.threads.audit
      .filter(a => a.action === 'thread.superseded')
      .map(a => a.subject)
      .sort(),
  ).toEqual([`thread:${first.id}`, 'thread:retry:exec1'].sort());
});

test('a row whose answer is not known, or that the source still lists after it was done, keeps the decided card as it is', async () => {
  for (const outcome of ['unknown', 'done'] as const) {
    const w = world();
    w.set([invoices('a', 'b')]);
    await w.uc.request(actor);
    await w.uc.tick();
    const first = open(w)[0]!;
    await w.store.threads.transaction(tx =>
      tx.updateThread(first.id, decided({ a: outcome }, outcome === 'done' ? 'succeeded' : 'partial')),
    );
    w.advance();
    w.set([invoices('a', 'b')]);
    await w.uc.request(actor);
    await w.uc.tick();
    expect(open(w)).toEqual([]);
    expect(w.store.threads.audit.filter(a => a.action === 'thread.pushed')).toHaveLength(1);
  }
});
