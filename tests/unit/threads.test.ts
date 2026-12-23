import { draft } from '../store-contract';
import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import {
  executionPending,
  unresolvedExecution,
  type ExecutionSummary,
  type AuthenticatedContext,
  type Thread,
} from '../../packages/contracts/src/index';
import { audiencedActorOf, type Connector } from '../../packages/connectors/src/index';
import { fixtureConnectors } from '../fixture-connectors';
import { refreshScan } from '../refresh-scan';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { ATTENTION_BUDGET, threadUsecases, type ThreadDeps } from '../../apps/server/src/threads/usecases/cards';
import { cancelPersonalTimers, reminderUsecases } from '../../apps/server/src/threads/usecases/reminders';
import { searchConnector } from '../../apps/server/src/modules/search/connector';
import { searchUsecases } from '../../apps/server/src/modules/search/usecases';

test('a pending decision blocks replacement while known failures stay visible for recovery', () => {
  const outcomes: Record<ExecutionSummary['state'], [boolean, boolean]> = {
    pending: [true, true],
    running: [true, true],
    unknown: [true, true],
    failed: [false, true],
    partial: [false, true],
    succeeded: [false, false],
  };
  for (const state of Object.keys(outcomes) as ExecutionSummary['state'][]) {
    const execution = {
      id: 'id',
      decisionId: 'decision',
      operation: 'test.act',
      state,
      reason: null,
      compensates: null,
    };
    expect([executionPending(state), unresolvedExecution({ execution })]).toEqual(outcomes[state]);
  }
  expect(executionPending(undefined)).toBe(false);
  expect(unresolvedExecution({})).toBe(false);
});

/**
 * The stream end to end without a server, a database or a timer service (D25): the fixture connectors over the
 * protocol behind the real registry, the memory store, a clock the test owns. What a person does on a card, what the store ends up holding,
 * and what the audit log says about it.
 */
const persona = (id: string, role: 'manager' | 'employee'): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role,
  organisationId: 'sundsvall',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  async authorize() {
    return { version: 'v1' };
  },
});
const hillevi = persona('hillevi', 'manager'),
  hassan = persona('hassan', 'employee');
const T0 = '2026-11-04T07:00:00.000Z';
const MINUTE = 60_000;
function fakeClock(start = T0) {
  let now = Date.parse(start);
  const clock = () => new Date(now);
  return Object.assign(clock, {
    advance(ms: number) {
      now += ms;
    },
    set(iso: string) {
      now = Date.parse(iso);
    },
  });
}
function world(doneOnCards: ThreadDeps['doneOnCards'] = async () => new Map()) {
  const registry = new Registry();
  registry.register({ id: 'calendar', kind: 'core', source: 'Kalendern', areas: [], capabilities: [] });
  const store = memoryThreadStore(),
    clock = fakeClock();
  for (const m of [
    ...fixtureConnectors({ only: ['hr', 'finance', 'incidents'], clock }).connectors,
    searchConnector(searchUsecases({ sources: a => registry.searchSources(a), clock })),
  ])
    registry.register(m);
  let n = 0;
  const calendar = {
    calls: [] as string[],
    today: [] as Array<{ title: string; end: string }>,
    async replan(_p: AuthenticatedContext, threadId: string) {
      calendar.calls.push('replan');
      return (await store.readThreadById(threadId))!;
    },
    async dismiss(_p: AuthenticatedContext, threadId: string) {
      calendar.calls.push('dismiss');
      return (await store.readThreadById(threadId))!;
    },
    async inviteePhotos() {
      return [{ proposalId: 'accepted', personId: 'participant' }];
    },
    async todayEvents() {
      return calendar.today;
    },
  };
  const deps: ThreadDeps = {
    doneOnCards,
    store,
    registry,
    run: (p, name, input) => registry.run(audiencedActorOf(p), name, input),
    calendar,
    clock,
    ids: () => `thread-${++n}`,
  };
  const threads = threadUsecases(deps);
  const reminders = reminderUsecases({ store, clock, authorized: async () => true });
  // The person's scan as the server runs it: the refresh path over this store (D47).
  const scan = refreshScan({ store, registry, clock });
  return { registry, store, clock, calendar, deps, threads, reminders, scan };
}
test('a calendar plan without its original authority is withheld while an ordinary core calendar card stays visible', async () => {
  const w = world();
  const ordinary = draft(hillevi.id, { connector: 'calendar' });
  const plan = draft(hillevi.id, { connector: 'calendar', topic: 'utvecklingssamtal' });
  delete ordinary.sourceAuthorization;
  delete plan.sourceAuthorization;
  await w.store.transaction(async tx => {
    await tx.insertThread(ordinary);
    await tx.insertThread(plan);
  });
  expect(await w.threads.threadFor(hillevi, ordinary.id)).toMatchObject({ id: ordinary.id });
  expect(await w.threads.threadFor(hillevi, plan.id)).toBeUndefined();
  expect(await w.threads.inviteePhotos(hillevi, plan.id)).toBeUndefined();
});

test('an invitation portrait roster is withheld when its calendar card is outside the current authority', async () => {
  const w = world();
  const card = draft(hillevi.id, { connector: 'calendar', sourceAuthorization: hillevi.authorizationVersion });
  await w.store.transaction(tx => tx.insertThread(card));
  expect(await w.threads.inviteePhotos(hillevi, card.id)).toEqual([
    { proposalId: 'accepted', personId: 'participant' },
  ]);
  expect(await w.threads.inviteePhotos({ ...hillevi, authorizationVersion: 'changed' }, card.id)).toBeUndefined();
  expect(await w.threads.inviteePhotos(hassan, card.id)).toBeUndefined();
});

const actions = (store: ReturnType<typeof memoryThreadStore>, id: string) =>
  store.audit.filter(e => e.subject === 'thread:' + id).map(e => e.action);

test('a failed retry keeps rows confirmed in earlier decisions out of the list and detail selection', async () => {
  const done = new Map<string, Set<string>>();
  const w = world(async () => done);
  await w.scan(hillevi);
  const card = (await w.threads.listThreadsFor(hillevi)).find(t => t.connector === 'finance')!;
  const [first, remaining] = card.items;
  done.set(card.id, new Set([first!.ref]));
  await w.store.transaction(tx =>
    tx.updateThread(card.id, {
      execution: {
        id: 'second',
        decisionId: 'again',
        operation: 'finance.approve',
        state: 'failed',
        reason: null,
        compensates: null,
      },
      receipt: {
        at: T0,
        headline: 'Misslyckades',
        undoUntil: null,
        undoCapability: null,
        rows: [{ ref: remaining!.ref, label: remaining!.label, outcome: 'failed', detail: 'Avvisad.' }],
      },
    }),
  );
  for (const shown of [
    await w.threads.threadFor(hillevi, card.id),
    (await w.threads.listThreadsFor(hillevi)).find(t => t.id === card.id),
  ]) {
    expect(shown?.items[0]).toMatchObject({ ref: first!.ref, selected: false, selectable: false });
    expect(shown?.items[1]).toEqual(remaining!);
  }
  // When a confirmed row has been undone, the original source selection is available again.
  done.clear();
  expect((await w.threads.threadFor(hillevi, card.id))?.items).toEqual(card.items);
});

test('rejected-row recovery is scoped, audited once, and never repeats a completed retry or an uncertain write', async () => {
  const w = world();
  await w.scan(hillevi);
  const card = (await w.threads.listThreadsFor(hillevi)).find(t => t.connector === 'finance')!;
  const original = {
    ...card,
    id: 'rejected-card',
    topic: 'rejected-card',
    execution: {
      id: 'rejected-execution',
      decisionId: 'decision',
      operation: 'finance.approve',
      state: 'partial' as const,
      reason: null,
      compensates: null,
    },
  };
  const receipt = {
    at: T0,
    headline: 'Två klara, en avvisad.',
    undoUntil: null,
    undoCapability: null,
    rows: card.items.map((i, n) => ({
      ref: i.ref,
      label: i.label,
      outcome: n === 2 ? ('failed' as const) : ('done' as const),
      detail: n === 2 ? 'Beställning saknas' : 'Klart',
    })),
  };
  await w.store.transaction(async tx => {
    await tx.insertThread({ ...original, personId: hillevi.id });
    await tx.updateThread(original.id, { receipt });
  });
  const [first, same] = await Promise.all([
    w.threads.retryRejected(hillevi, original.id),
    w.threads.retryRejected(hillevi, original.id),
  ]);
  expect(first.id).toBe(same.id);
  expect(first.items.map(i => i.ref)).toEqual([card.items[2]!.ref]);
  expect(first.items[0]!.revision).toBeUndefined();
  expect(first.receipt).toBeNull();
  expect((await w.threads.threadFor(hillevi, original.id))!.receipt).toEqual(receipt);
  expect(w.store.audit.filter(e => e.action === 'thread.retry_created')).toHaveLength(1);
  expect(w.store.audit.at(-1)).toMatchObject({
    actor: hillevi.principal.id,
    details: { originalExecutionId: original.execution.id, refs: [card.items[2]!.ref] },
  });
  await w.store.transaction(tx => tx.updateThread(first.id, { state: 'handled', handledAt: T0 }));
  expect((await w.threads.retryRejected(hillevi, original.id)).id).toBe(first.id);
  await expect(w.threads.retryRejected(hassan, original.id)).rejects.toThrow(/finns inte/);
  const uncertain = {
    ...original,
    id: 'uncertain',
    topic: 'uncertain',
    execution: { ...original.execution, state: 'unknown' as const },
  };
  await w.store.transaction(async tx => {
    await tx.insertThread({ ...uncertain, personId: hillevi.id });
    await tx.updateThread(uncertain.id, { receipt });
  });
  await expect(w.threads.retryRejected(hillevi, uncertain.id)).rejects.toThrow(/Kontrollera/);
});
async function invoices(w: ReturnType<typeof world>) {
  await w.scan(hillevi);
  return (await w.threads.listThreadsFor(hillevi)).find(t => t.topic.startsWith('finance:invoices:'))!;
}

describe('avfärda, inte nu and ångra', () => {
  test('a dismissed card comes back within ten minutes, a snoozed one any time', async () => {
    const w = world();
    const card = await invoices(w);
    expect(await w.threads.dismissAny(hillevi, card.id)).toMatchObject({ state: 'dismissed', handledAt: T0 });
    w.clock.advance(10 * MINUTE);
    expect(await w.threads.reopenThread(hillevi, card.id)).toMatchObject({ state: 'open', handledAt: null });
    expect(await w.threads.snoozeThread(hillevi, card.id)).toMatchObject({
      state: 'open',
      waitingOn: null,
      snoozedUntil: '2026-11-05T05:00:00.000Z',
    });
    w.clock.advance(5 * 24 * 60 * MINUTE);
    expect(await w.threads.reopenThread(hillevi, card.id)).toMatchObject({ state: 'open', snoozedUntil: null });
    expect(actions(w.store, card.id)).toEqual([
      'thread.pushed',
      'thread.dismissed',
      'thread.reopened',
      'thread.snoozed',
      'thread.reopened',
    ]);
    expect(w.store.audit.filter(e => e.action === 'thread.reopened').map(e => e.details)).toEqual([
      { from: 'dismissed' },
      { from: 'snoozed' },
    ]);
    expect(w.calendar.calls).toEqual([]);
  });
  test('ångra on a card whose topic a card made since holds is refused, and nothing is written (DE-L9)', async () => {
    const w = world();
    const card = await invoices(w);
    await w.threads.dismissAny(hillevi, card.id);
    const { id: _, ...rest } = (await w.store.readThread(hillevi.id, card.id))!;
    void _;
    await w.store.transaction(tx =>
      tx.insertThread({ ...rest, id: 'made-again', personId: hillevi.id, state: 'open', items: [], actions: [] }),
    );
    await expect(w.threads.reopenThread(hillevi, card.id)).rejects.toThrow(
      'Det finns redan ett öppet ärende om samma sak. Fortsätt i det.',
    );
    expect(await w.threads.threadFor(hillevi, card.id)).toMatchObject({ state: 'dismissed', handledAt: T0 });
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'thread.dismissed']);
  });
  test('a snoozed card wakes when its time passes, with an audit row saying so', async () => {
    const w = world();
    const card = await invoices(w);
    const snoozed = await w.threads.snoozeThread(hillevi, card.id);
    expect(snoozed.snoozedUntil).toBe('2026-11-05T05:00:00.000Z');
    expect(snoozed.messages.at(-1)!.body).toBe('Inte nu · i morgon 06:00');
    expect(await w.store.readTimer(`snooze:${card.id}`)).toMatchObject({
      generation: 1,
      state: 'active',
      dueAt: '2026-11-05T05:00:00.000Z',
      requestedAt: T0,
      deliveredGeneration: null,
    });
    w.clock.advance(60 * MINUTE);
    expect((await w.threads.listThreadsFor(hillevi)).find(t => t.id === card.id)?.snoozedUntil).toBe(
      '2026-11-05T05:00:00.000Z',
    );
    w.clock.set('2026-11-05T05:00:00.000Z');
    await w.reminders.fire(`snooze:${card.id}`, 1);
    expect((await w.threads.listThreadsFor(hillevi)).find(t => t.id === card.id)?.snoozedUntil).toBeNull();
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'thread.snoozed', 'thread.woken']);
    expect(w.store.audit.at(-1)?.details).toMatchObject({ reason: 'time', snoozedUntil: '2026-11-05T05:00:00.000Z' });
  });
  test('a snoozed card whose timer will not come is woken by the sweep once its time has passed (DE-L11)', async () => {
    const w = world();
    const card = await invoices(w);
    await w.threads.snoozeThread(hillevi, card.id);
    // The timer was blocked before the card was unparked (an older release did not unpark it): no timer will come.
    await w.store.transaction(async tx => {
      const timer = (await tx.readTimer(`snooze:${card.id}`))!;
      await tx.updateTimer({ ...timer, state: 'blocked', reason: 'authority-revoked', leaseUntil: null });
    });
    w.clock.set('2026-11-05T05:00:01.000Z');
    expect((await w.threads.listThreadsFor(hillevi)).find(t => t.id === card.id)?.snoozedUntil).toBeNull();
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'thread.snoozed', 'thread.woken']);
  });
  test('the picker (D29): a preset, free text or an instant sets the time; the rows carry their resolved times', async () => {
    const w = world();
    w.calendar.today = [
      { title: 'Ledningsgrupp', end: '2026-11-04T10:30:00.000Z' },
      { title: 'Lunch', end: '2026-11-04T11:30:00.000Z' },
    ];
    const card = await invoices(w);
    const presets = await w.threads.snoozeOptions(hillevi);
    expect(presets.map(p => [p.id, p.at, p.detail])).toEqual([
      ['hour', '2026-11-04T08:00:00.000Z', '09:00'],
      ['lunch', '2026-11-04T12:00:00.000Z', '13:00'],
      ['tomorrow', '2026-11-05T05:00:00.000Z', '06:00 · i genomgången'],
      ['week', '2026-11-09T05:00:00.000Z', 'mån 9 nov 06:00'],
      ['meeting', '2026-11-04T10:30:00.000Z', '11:30 · från kalendern'],
    ]);
    expect(presets[4]!.label).toBe('När jag är tillbaka från Ledningsgrupp');
    expect((await w.threads.snoozeThread(hillevi, card.id, { preset: 'lunch' })).snoozedUntil).toBe(
      '2026-11-04T12:00:00.000Z',
    );
    expect((await w.threads.snoozeThread(hillevi, card.id, { text: 'fredag kl 9' })).snoozedUntil).toBe(
      '2026-11-06T08:00:00.000Z',
    );
    expect(
      (await w.threads.snoozeThread(hillevi, card.id, { until: '2026-11-04T15:00:00.000Z' })).messages.at(-1)!.body,
    ).toBe('Inte nu · kl 16:00');
    await expect(w.threads.snoozeThread(hillevi, card.id, { text: 'när grisarna flyger' })).rejects.toThrow(
      'Jag förstod inte tiden.',
    );
    await expect(w.threads.snoozeThread(hillevi, card.id, { preset: 'aldrig' })).rejects.toThrow('Okänt förval.');
    await expect(w.threads.snoozeThread(hillevi, card.id, { until: '2026-11-04T06:00:00.000Z' })).rejects.toThrow(
      'Tiden har redan passerat.',
    );
    await expect(w.threads.snoozeThread(hillevi, card.id, { until: '2026-12-20T06:00:00.000Z' })).rejects.toThrow(
      'Högst 30 dagar framåt.',
    );
    expect(w.store.audit.filter(e => e.action === 'thread.snoozed').map(e => e.details)).toEqual([
      expect.objectContaining({ preset: 'lunch', delivery: 'committed', generation: 1 }),
      expect.objectContaining({ text: 'fredag kl 9' }),
      expect.objectContaining({ until: '2026-11-04T15:00:00.000Z' }),
    ]);
  });
  test('a snooze comes back the way a reminder does (D49); one that was woken earlier or re-snoozed does nothing', async () => {
    const w = world();
    const card = await invoices(w);
    await w.threads.snoozeThread(hillevi, card.id, { until: '2026-11-04T09:00:00.000Z' });
    const fired = {
      personId: 'hillevi',
      threadId: card.id,
      title: card.title,
      area: card.area,
      seconds: 2 * 3600,
      requestedAt: T0,
      silent: true,
    };
    w.clock.set('2026-11-04T09:00:00.000Z');
    expect(await w.reminders.fire(`snooze:${card.id}`, 1)).toBe('surfaced');
    const back = (await w.threads.threadFor(hillevi, card.id))!;
    expect(back).toMatchObject({ state: 'open', snoozedUntil: null, remindedAt: '2026-11-04T09:00:00.000Z' });
    expect(back.trigger.reason).toBe(`Du bad 08:00 om en påminnelse · ${card.trigger.reason}`);
    expect(back.messages.at(-1)!.body).toBe('Påminnelse: du bad 08:00 om att få det här ärendet igen.');
    // Besides the word each scanned card brought (`work:`).
    expect(w.store.deliveries.filter(id => !id.startsWith('work:'))).toEqual([`reminded:${card.id}:1`]);
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'assistant:reminder',
      action: 'thread.woken',
      subject: 'thread:' + card.id,
      details: { reason: 'time', snoozedUntil: '2026-11-04T09:00:00.000Z', owner: 'hillevi' },
    });
    expect(await w.reminders.surface(fired)).toBe('skipped');
    await w.threads.snoozeThread(hillevi, card.id, { until: '2026-11-04T12:00:00.000Z' });
    expect(await w.reminders.surface(fired)).toBe('skipped');
    expect((await w.threads.threadFor(hillevi, card.id))!.snoozedUntil).toBe('2026-11-04T12:00:00.000Z');
  });
  test('a snooze commits its workflow start with the card (D86)', async () => {
    const w = world();
    const card = await invoices(w);
    expect((await w.threads.snoozeThread(hillevi, card.id)).snoozedUntil).toBe('2026-11-05T05:00:00.000Z');
    expect(w.store.audit.at(-1)?.details).toMatchObject({ delivery: 'committed' });
    expect(w.store.enqueued).toEqual([
      {
        workflow: 'durableReminder',
        id: `snooze:${card.id}:v2:1`,
        input: { id: `snooze:${card.id}`, generation: 1, dueAt: '2026-11-05T05:00:00.000Z' },
      },
    ]);
  });
  test('a card dismissed more than ten minutes ago stays dismissed, an open card cannot be reopened', async () => {
    const w = world();
    const card = await invoices(w);
    await expect(w.threads.reopenThread(hillevi, card.id)).rejects.toThrow('Ärendet går inte att återöppna.');
    await w.threads.dismissThread(hillevi, card.id, 'fel kostnadsställe');
    expect((await w.threads.threadFor(hillevi, card.id))!.messages.at(-1)!.body).toBe('Avfärdad · fel kostnadsställe');
    w.clock.advance(10 * MINUTE + 1);
    await expect(w.threads.reopenThread(hillevi, card.id)).rejects.toThrow('Ångerfönstret har gått ut.');
    await expect(w.threads.snoozeThread(hillevi, card.id)).rejects.toThrow('Ärendet är redan hanterat.');
  });
});

describe('the person says the next step is someone else’s and taken (D139)', () => {
  const OFFER = { label: 'Jag har bett min chef', waitingOn: 'din chef' };
  const offered = async (w: ReturnType<typeof world>) => {
    const card = await invoices(w);
    await w.store.transaction(tx => tx.updateThread(card.id, { handOn: OFFER }));
    return card;
  };
  test('the card waits on whom its source named, with an audit row; taking it back writes another', async () => {
    const w = world();
    const card = await offered(w);
    w.clock.advance(MINUTE);
    const at = w.clock().toISOString();
    const handed = await w.threads.handOnThread(hillevi, card.id);
    expect(handed).toMatchObject({ state: 'open', waitingOn: 'din chef', handedOn: { to: 'din chef', at } });
    expect(handed.messages.at(-1)).toMatchObject({ role: 'user', body: 'Jag har bett min chef' });
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'person:hillevi',
      action: 'thread.handed_on',
      subject: 'thread:' + card.id,
      at,
      details: { to: 'din chef' },
    });
    // Said twice it is refused: it already waits.
    await expect(w.threads.handOnThread(hillevi, card.id)).rejects.toThrow('Ärendet har ändrats. Läs om sidan.');
    // Påminn mig is its one time action now (D49), and keeps whom it waits on.
    const reminder = await w.reminders.remind(hillevi, card.id, 3600);
    expect(reminder.thread).toMatchObject({ waitingOn: 'din chef', handedOn: { to: 'din chef' } });
    w.clock.advance(MINUTE);
    const back = await w.threads.handBackThread(hillevi, card.id);
    expect(back.waitingOn).toBeNull();
    expect('handedOn' in back).toBe(false);
    expect(back.handOn).toEqual(OFFER);
    expect(back.messages.at(-1)!.body).toBe('Det blev inte gjort');
    expect(w.store.audit.at(-1)).toEqual({
      actor: 'person:hillevi',
      action: 'thread.handed_back',
      subject: 'thread:' + card.id,
      at: w.clock().toISOString(),
      details: { to: 'din chef' },
    });
    // Nothing is left to wait for, so the reminder that was to bring it back is ended.
    expect(await w.store.readTimer(`reminder:${card.id}`)).toMatchObject({ state: 'cancelled' });
    expect(actions(w.store, card.id)).toEqual([
      'thread.pushed',
      'thread.handed_on',
      'reminder.set',
      'thread.handed_back',
    ]);
    await expect(w.threads.handBackThread(hillevi, card.id)).rejects.toThrow('Ärendet har ändrats. Läs om sidan.');
  });
  test('only where the source offers it, on an open card of the person’s own that waits on nobody', async () => {
    const w = world();
    const plain = await invoices(w);
    const before = w.store.audit.length;
    await expect(w.threads.handOnThread(hillevi, plain.id)).rejects.toThrow('Ärendet har ändrats. Läs om sidan.');
    const card = await offered(w);
    // Another person cannot tell the card exists.
    await expect(w.threads.handOnThread(hassan, card.id)).rejects.toThrow('Ärendet är redan hanterat.');
    await expect(w.threads.handBackThread(hassan, card.id)).rejects.toThrow('Ärendet är redan hanterat.');
    await w.store.transaction(tx => tx.updateThread(card.id, { waitingOn: 'skyddsombudet' }));
    await expect(w.threads.handOnThread(hillevi, card.id)).rejects.toThrow('Ärendet har ändrats. Läs om sidan.');
    await w.store.transaction(tx => tx.updateThread(card.id, { waitingOn: null }));
    await w.threads.dismissThread(hillevi, card.id);
    await expect(w.threads.handOnThread(hillevi, card.id)).rejects.toThrow('Ärendet är redan hanterat.');
    expect(w.store.audit.slice(before).map(e => e.action)).toEqual(['thread.dismissed']);
  });
  test('a card set aside is taken up by it: the snooze ends, since it waits on someone now', async () => {
    const w = world();
    const card = await offered(w);
    await w.threads.snoozeThread(hillevi, card.id);
    expect(await w.threads.handOnThread(hillevi, card.id)).toMatchObject({ waitingOn: 'din chef', snoozedUntil: null });
    expect(await w.store.readTimer(`snooze:${card.id}`)).toMatchObject({ state: 'cancelled' });
  });
  test('the person’s reminder brings it back as theirs: what they handed on no longer stands', async () => {
    const w = world();
    const card = await offered(w);
    await w.threads.handOnThread(hillevi, card.id);
    await w.reminders.remind(hillevi, card.id, 600);
    w.clock.advance(10 * MINUTE);
    expect(await w.reminders.fire(`reminder:${card.id}`, 1)).toBe('surfaced');
    const back = (await w.threads.threadFor(hillevi, card.id))!;
    expect(back).toMatchObject({
      waitingOn: null,
      trigger: { reason: `Du bad 08:00 om en påminnelse · Väntade på din chef · ${card.trigger.reason}` },
    });
    expect('handedOn' in back).toBe(false);
    // It can be said again.
    expect((await w.threads.handOnThread(hillevi, card.id)).waitingOn).toBe('din chef');
  });
  test('a dismissal taken back gives a card that waits on nobody', async () => {
    const w = world();
    const card = await offered(w);
    await w.threads.handOnThread(hillevi, card.id);
    await w.threads.dismissThread(hillevi, card.id);
    const back = await w.threads.reopenThread(hillevi, card.id);
    expect(back.waitingOn).toBeNull();
    expect('handedOn' in back).toBe(false);
  });
  test('Händelser say both, in the source’s words for whom', async () => {
    const w = world();
    const card = await offered(w);
    w.clock.advance(MINUTE);
    await w.threads.handOnThread(hillevi, card.id);
    w.clock.advance(MINUTE);
    await w.threads.handBackThread(hillevi, card.id);
    const { events } = await w.threads.itemHistory(hillevi, card.id);
    expect(events.slice(0, 2).map(e => [e.by, e.kind, e.to])).toEqual([
      ['you', 'handed-back', 'din chef'],
      ['you', 'handed-on', 'din chef'],
    ]);
  });
  test('the scan’s card carries the offer, and follows the source when it changes, without waking anything', async () => {
    const w = world();
    const offer = { ...OFFER };
    w.registry.register({
      id: 'intyg',
      kind: 'core',
      source: 'Intygsregistret',
      areas: [{ id: 'intyg', title: 'Intyg', roles: ['manager', 'employee'], standing: [] }],
      capabilities: [],
      scan: async () => [
        {
          topic: 'intyg:1',
          occurrences: [{ key: 'intyg:1', revision: '1', period: '2026' }],
          area: 'intyg',
          title: 'Intyget gick ut',
          summary: 'Prata med din chef.',
          reason: 'Har gått ut',
          actions: [],
          handOn: offer,
        },
      ],
    } as unknown as Connector);
    await w.scan(hillevi);
    const card = (await w.threads.listThreadsFor(hillevi)).find(t => t.connector === 'intyg')!;
    expect(card.handOn).toEqual(OFFER);
    offer.label = 'Jag har pratat med min chef';
    w.clock.advance(MINUTE + 1);
    await w.scan(hillevi);
    expect((await w.threads.threadFor(hillevi, card.id))!.handOn).toEqual({ ...OFFER, label: offer.label });
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'thread.refreshed']);
  });
});

describe('every mutation and its audit row', () => {
  test('name the person as actor and the thread as subject, once per mutation', async () => {
    const w = world();
    const card = await invoices(w);
    const steps: Array<[string, () => Promise<unknown>]> = [
      ['thread.snoozed', () => w.threads.snoozeThread(hillevi, card.id)],
      ['thread.reopened', () => w.threads.reopenThread(hillevi, card.id)],
      ['thread.dismissed', () => w.threads.dismissThread(hillevi, card.id)],
      [
        'reminder.set',
        async () => {
          await w.threads.reopenThread(hillevi, card.id);
          return w.reminders.remind(hillevi, card.id, 600);
        },
      ],
      ['reminder.cancelled', () => w.reminders.cancelReminder(hillevi, card.id, `reminder:${card.id}:v2:1`)],
    ];
    for (const [action, step] of steps) {
      const before = w.store.audit.length;
      await step();
      const added = w.store.audit
        .slice(before)
        .filter(e => e.action !== 'thread.reopened' || action === 'thread.reopened');
      expect(added.map(e => [e.action, e.actor, e.subject, e.at])).toEqual([
        [action, 'person:hillevi', 'thread:' + card.id, T0],
      ]);
    }
  });
});

describe('attention and areas', () => {
  test('a scan outside the review counts as one interruption against the budget, however many cards it brings', async () => {
    const w = world();
    expect(await w.threads.attentionFor(hillevi)).toMatchObject({
      used: 0,
      budget: ATTENTION_BUDGET,
      bundledUntil: null,
    });
    await w.scan(hillevi);
    expect((await w.threads.listThreadsFor(hillevi)).filter(t => t.kind === 'pushed').length).toBeGreaterThan(1);
    expect(await w.threads.attentionFor(hillevi)).toMatchObject({
      used: 1,
      budget: ATTENTION_BUDGET,
      bundledUntil: null,
    });
    w.clock.advance(24 * 60 * MINUTE);
    expect((await w.threads.attentionFor(hillevi)).used).toBe(0);
  });
  test('draws the day as one track with the cards a scan pushed folded into one moment', async () => {
    const w = world();
    await w.scan(hillevi);
    const pushed = (await w.threads.listThreadsFor(hillevi)).filter(t => t.kind === 'pushed');
    const { rhythm } = await w.threads.attentionFor(hillevi);
    expect(rhythm.map(p => p.kind)).toEqual<string[]>(['review', 'interruption', 'bundle', 'bundle', 'quiet']);
    expect(rhythm.map(p => p.state)).toEqual<string[]>(['done', 'done', 'next', 'later', 'later']);
    expect(rhythm[1]).toMatchObject({ at: '08:00', count: pushed.length });
    expect(pushed.map(t => t.title)).toContain(rhythm[1]!.title ?? '');
  });
  test('carries live counts and the worst attention level per area', async () => {
    const w = world();
    const card = await invoices(w);
    const budget = (await w.threads.listAreas(hillevi)).find(a => a.id === 'budget')!;
    expect(budget).toMatchObject({ needsYou: 1, waiting: 0, urgency: 'urgent' });
    // The figure comes with the time Clew read it, for the line's "Ekonomisystemet 06:00" (D54).
    expect(budget.figure).toMatchObject({
      label: 'Förbrukat av ramen',
      value: '98 %',
      observedAt: expect.stringMatching(/T/),
    });
    await w.threads.snoozeThread(hillevi, card.id);
    expect((await w.threads.listAreas(hillevi)).find(a => a.id === 'budget')).toMatchObject({
      needsYou: 0,
      waiting: 0,
      urgency: null,
    });
  });
});

describe('påminn mig', () => {
  test('closing a work item retires both personal timers and leaves a domain timer to its owner', async () => {
    const w = world(),
      card = await invoices(w);
    const set = await w.reminders.remind(hillevi, card.id, 600);
    await w.threads.snoozeThread(hillevi, card.id);
    const at = w.clock().toISOString();
    await w.store.transaction(async tx => {
      await tx.scheduleTimer({
        id: 'due:' + card.id,
        kind: 'due',
        personId: hillevi.id,
        threadId: card.id,
        unitId: hillevi.unitId,
        authorizationVersion: hillevi.authorizationVersion,
        dueAt: set.fireAt,
        requestedAt: at,
      });
      await tx.updateThread(card.id, { state: 'handled', handledAt: at });
      await cancelPersonalTimers(tx, card.id, at);
    });
    w.clock.advance(24 * 60 * MINUTE);
    for (const kind of ['snooze', 'reminder']) {
      const id = kind + ':' + card.id;
      expect((await w.store.readTimer(id))?.state).toBe('cancelled');
      expect(await w.reminders.fire(id, 1)).toBe('skipped');
    }
    expect((await w.store.readTimer('due:' + card.id))?.state).toBe('active');
    expect(await w.threads.threadFor(hillevi, card.id)).toMatchObject({ state: 'handled' });
  });
  test('saves a timer intent, parks the card and audits; the public id identifies the generation', async () => {
    const w = world();
    const card = await invoices(w);
    const set = await w.reminders.remind(hillevi, card.id, 600);
    expect(set).toMatchObject({
      id: `reminder:${card.id}:v2:1`,
      fireAt: new Date(Date.parse(T0) + 10 * MINUTE).toISOString(),
      thread: { waitingOn: 'påminnelsen 08:10' },
    });
    expect(await w.store.readTimer(`reminder:${card.id}`)).toMatchObject({
      state: 'active',
      generation: 1,
      dueAt: set.fireAt,
      deliveredGeneration: null,
    });
    expect(set.thread.messages.at(-1)!.body).toBe('Påminn mig 08:10');
    const cancelled = await w.reminders.cancelReminder(hillevi, card.id, set.id);
    expect(cancelled.waitingOn).toBeNull();
    expect(await w.store.readTimer(`reminder:${card.id}`)).toMatchObject({ state: 'cancelled', generation: 1 });
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'reminder.set', 'reminder.cancelled']);
  });
  test('on a card that waits on someone, the reminder never replaces who it waits on (D49)', async () => {
    const w = world();
    const card = await invoices(w);
    await w.store.transaction(tx => tx.updateThread(card.id, { waitingOn: 'skyddsombudet' }));
    const set = await w.reminders.remind(hillevi, card.id, 600);
    expect(set.thread.waitingOn).toBe('skyddsombudet');
    expect((await w.reminders.cancelReminder(hillevi, card.id, set.id)).waitingOn).toBe('skyddsombudet');
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'reminder.set', 'reminder.cancelled']);
    await w.reminders.remind(hillevi, card.id, 600);
    w.clock.advance(10 * MINUTE);
    expect(await w.reminders.fire(`reminder:${card.id}`, 2)).toBe('surfaced');
    const back = (await w.threads.threadFor(hillevi, card.id))!;
    expect(back).toMatchObject({
      waitingOn: null,
      trigger: { reason: `Du bad 08:00 om en påminnelse · Väntade på skyddsombudet · ${card.trigger.reason}` },
    });
    expect(actions(w.store, card.id).at(-1)).toBe('thread.reminded');
    expect(w.store.deliveries.filter(id => !id.startsWith('work:'))).toEqual([`reminded:${card.id}:2`]);
  });
  test('a reminder on a card dismissed and made again leaves it dismissed, and its row says why (DE-L9)', async () => {
    const w = world();
    const card = await invoices(w);
    await w.reminders.remind(hillevi, card.id, 600);
    await w.threads.dismissThread(hillevi, card.id);
    const { id: _, ...rest } = (await w.store.readThread(hillevi.id, card.id))!;
    void _;
    await w.store.transaction(tx =>
      tx.insertThread({ ...rest, id: 'made-again', personId: hillevi.id, state: 'open', items: [], actions: [] }),
    );
    w.clock.advance(10 * MINUTE);
    expect(await w.reminders.fire(`reminder:${card.id}`, 1)).toBe('skipped');
    expect(await w.threads.threadFor(hillevi, card.id)).toMatchObject({ state: 'dismissed' });
    expect((await w.store.readTimer(`reminder:${card.id}`))?.state).toBe('fired');
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'assistant:reminder',
      action: 'thread.reminder_skipped',
      subject: 'thread:' + card.id,
      details: { reason: 'topic-open', requestedAt: T0, wasState: 'dismissed', owner: 'hillevi' },
    });
    expect(w.store.audit.filter(e => e.action === 'thread.reminded')).toEqual([]);
    expect(w.store.deliveries.filter(id => id.startsWith('reminded:'))).toEqual([]);
  });
  test('when the timer fires the card comes back once, reopened and marked, with the reason on its trigger', async () => {
    const w = world();
    const card = await invoices(w);
    const set = await w.reminders.remind(hillevi, card.id, 600);
    await w.threads.dismissThread(hillevi, card.id);
    w.clock.advance(10 * MINUTE);
    const fired = {
      personId: 'hillevi',
      threadId: card.id,
      title: card.title,
      area: card.area,
      seconds: 600,
      requestedAt: T0,
    };
    expect(await w.reminders.fire(`reminder:${card.id}`, 1)).toBe('surfaced');
    const back = (await w.threads.threadFor(hillevi, card.id))!;
    const at = new Date(Date.parse(T0) + 10 * MINUTE).toISOString();
    expect(back).toMatchObject({
      state: 'open',
      handledAt: null,
      waitingOn: null,
      remindedAt: at,
      trigger: { reason: `Du bad 08:00 om en påminnelse · ${card.trigger.reason}`, source: card.trigger.source, at },
    });
    expect(back.messages.at(-1)!.body).toBe('Påminnelse: du bad 08:00 om att få det här ärendet igen.');
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'assistant:reminder',
      action: 'thread.reminded',
      subject: 'thread:' + card.id,
      at,
      details: { requestedAt: T0, seconds: 600, wasState: 'dismissed', owner: 'hillevi' },
    });
    // A retried activity finds remindedAt at the fire time already and does nothing; a stranger's id never matches.
    expect(await w.reminders.surface(fired)).toBe('skipped');
    expect(await w.reminders.surface({ ...fired, personId: 'hassan' })).toBe('skipped');
    expect(w.store.audit.filter(e => e.action === 'thread.reminded')).toHaveLength(1);
    // A card handled with a receipt is left alone: the work is done.
    await w.store.transaction(tx =>
      tx.updateThread(card.id, {
        state: 'handled',
        receipt: { at, headline: 'Klart', rows: [], undoUntil: null, undoCapability: null },
      }),
    );
    expect(await w.reminders.surface({ ...fired, requestedAt: at })).toBe('skipped');
    expect((await w.threads.threadFor(hillevi, card.id))!.state).toBe('handled');
    void set;
  });
  test('commits the reminder with its workflow start, and refuses bad input', async () => {
    const w = world();
    const card = await invoices(w);
    const reminders = reminderUsecases({ store: w.store, clock: w.clock });
    await expect(reminders.remind(hillevi, card.id, 600)).resolves.toMatchObject({ id: `reminder:${card.id}:v2:1` });
    expect(w.store.enqueued.map(s => s.id)).toEqual([`reminder:${card.id}:v2:1`]);
    expect((await w.threads.threadFor(hillevi, card.id))!.waitingOn).toBe('påminnelsen 08:10');
    expect(actions(w.store, card.id)).toEqual(['thread.pushed', 'reminder.set']);
    await expect(w.reminders.remind(hillevi, card.id, 0)).rejects.toThrow('Ogiltig tid för påminnelsen.');
    await expect(w.reminders.remind(hillevi, card.id, 30 * 24 * 3600 + 1)).rejects.toThrow(
      'Ogiltig tid för påminnelsen.',
    );
    await expect(w.reminders.cancelReminder(hillevi, card.id, 'reminder:other:1')).rejects.toThrow('Okänd påminnelse.');
  });
});

describe('a cited answer becomes a card (D26)', () => {
  const sources = [
    {
      n: 1,
      ref: 'document:docs:fall-2',
      label: 'Rutin vid fall i ordinärt boende',
      source: 'Intranätet',
      stale: false,
      link: 'https://intra/fall',
      section: 'Vid fall',
      owner: 'MAS',
      reviewedAt: '2026-03-12T00:00:00.000Z',
    },
    {
      n: 2,
      ref: 'document:eneo:lathund',
      label: 'Lathund: avvikelser',
      source: 'Eneo',
      stale: true,
      reviewedAt: '2024-11-02T00:00:00.000Z',
    },
  ];
  async function conversation(w: ReturnType<typeof world>, withSources = true, read: object = {}) {
    const at = w.clock().toISOString();
    await w.store.transaction(async tx => {
      await tx.insertThread({
        id: 'q1',
        personId: 'hassan',
        kind: 'question',
        topic: 'question',
        title: 'Brukaren har ramlat, vad gör jag?',
        state: 'open',
        week: null,
        connector: 'clew',
        area: 'fragor',
        summary: 'svar',
        items: [],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Du ställde en fråga', source: 'Clew', at },
        createdAt: at,
        updatedAt: at,
      });
      await tx.addMessage('q1', { role: 'user', body: 'Brukaren har ramlat, vad gör jag?', at });
      await tx.addMessage('q1', {
        role: 'assistant',
        body: '1. Lyft inte själv [1].\n2. Skriv avvikelse [2].',
        at,
        meta: {
          shape: 'steg',
          access: { connectors: [], capabilities: [], authorizationVersion: hassan.authorizationVersion },
          ...(withSources ? { sources } : {}),
          ...read,
        },
      });
      await tx.writeAudit({ actor: 'person:hassan', action: 'conversation.asked', subject: 'thread:q1', at });
    });
    return (await w.store.readThread('hassan', 'q1'))!;
  }
  test('a router answer quoting a named card keeps a deleted note out of the next model turn', async () => {
    const w = world();
    const { store, clock, registry } = w;
    const ids = w.deps.ids;
    const own = ownUsecases({ store, clock, ids });
    const note = await own.note(hassan, { text: 'Lyft inte själv.' });
    const q = await conversation(w, true, { basis: { notes: [note.id] } });
    const { threadId } = await w.threads.cardFromAnswer(hassan, { conversationId: q.id, messageId: q.messages[1]!.id });
    await own.removeNote(hassan, note.id);
    const calendar = async () => {
      throw new Error('Unexpected calendar read');
    };
    const prompts: string[] = [];
    let available = false;
    const assistant = assistantUsecases({
      store,
      clock,
      ids,
      registry,
      own,
      ...assistantFunctions({ registry }),
      calendar: {
        listWeek: calendar,
        readToday: calendar,
        samtalStatus: calendar,
        ensureProposalThread: calendar,
        replan: calendar,
      },
      models: {
        resolve: async () => ({
          id: 'local',
          title: 'Test',
          providerId: 'test',
          tools: true,
          generate: async req => {
            prompts.push(req.system + JSON.stringify(req.messages));
            return { text: 'Klar.', toolCalls: [] };
          },
        }),
        health: { available: () => available, mark: () => undefined },
      },
      log: () => undefined,
    });
    // The person can still read the quoted text when the model is unavailable.
    const first = await assistant.converse(hassan, { text: q.title });
    expect(first.answer.body).toContain('Lyft inte själv');
    expect(first.thread.messages.at(-1)?.meta?.basis).toMatchObject({ local: true, items: [threadId] });
    expect(prompts).toEqual([]);
    available = true;
    await assistant.converse(hassan, { text: 'Vad sa du nyss?', conversationId: first.conversationId });
    expect(prompts.join(' ')).toContain('tidigare svar som inte lämnas');
    expect(prompts.join(' ')).not.toContain('Lyft inte själv');
  });

  test('the card carries the sources as rows and the first link as its button; a second click returns the same card', async () => {
    const w = world();
    const q = await conversation(w);
    const answerId = q.messages[1]!.id;
    const { threadId } = await w.threads.cardFromAnswer(hassan, { conversationId: 'q1', messageId: answerId });
    const card = (await w.threads.threadFor(hassan, threadId))!;
    expect(card).toMatchObject({
      kind: 'pushed',
      state: 'open',
      connector: 'clew',
      area: 'fragor',
      topic: 'answer:' + answerId,
      title: 'Följ upp: Brukaren har ramlat, vad gör jag?',
      summary: '1. Lyft inte själv [1].\n2. Skriv avvikelse [2].',
      trigger: { source: 'Clew', reason: 'Du frågade 08:00 och gjorde svaret till ett ärende' },
    });
    expect(card.items).toEqual([
      {
        ref: 'document:docs:fall-2',
        label: '[1] Rutin vid fall i ordinärt boende · Vid fall',
        detail: 'MAS · granskad 2026-03-12 · Intranätet',
        selectable: false,
        selected: false,
      },
      {
        ref: 'document:eneo:lathund',
        label: '[2] Lathund: avvikelser',
        detail: 'granskad 2024-11-02 · Eneo',
        selectable: false,
        selected: false,
      },
    ]);
    expect(card.actions).toEqual([
      {
        id: 'open',
        label: 'Öppna källan',
        capability: 'clew.openSource',
        kind: 'read',
        role: 'primary',
        target: 'link',
        input: { ref: 'docs:fall-2' },
      },
    ]);
    expect(actions(w.store, threadId)).toEqual(['thread.fromAnswer']);
    expect(w.store.audit.at(-1)).toMatchObject({
      actor: 'person:hassan',
      action: 'thread.fromAnswer',
      details: { conversation: 'q1', message: answerId, sources: ['document:docs:fall-2', 'document:eneo:lathund'] },
    });
    expect(JSON.stringify(w.store.audit)).not.toContain('Lyft inte själv');
    expect(await w.threads.cardFromAnswer(hassan, { conversationId: 'q1', messageId: answerId })).toEqual({ threadId });
    expect((await w.threads.listThreadsFor(hassan)).filter(t => t.topic === 'answer:' + answerId)).toHaveLength(1);
  });
  test('the card’s copy of the answer keeps what the answer read and was written from, so it is closed to a model when the answer would be (D122 item 4)', async () => {
    const w = world();
    const q = await conversation(w, true, {
      reads: [{ capability: 'docs.search', rows: 2 }],
      toolCalls: [
        { capability: 'clew.search', input: {} },
        { capability: 'docs.search', input: {} },
      ],
      view: { capability: 'hr.leave', title: 'Ledigheter', kind: 'table', input: {} },
      basis: { items: ['t-1'], connectors: ['docs', 'eneo'], capabilities: ['finance.invoices'] },
    });
    const { threadId } = await w.threads.cardFromAnswer(hassan, { conversationId: 'q1', messageId: q.messages[1]!.id });
    const copy = (await w.store.readThread('hassan', threadId))!.messages[0]!;
    expect(copy.meta).toEqual({
      access: q.messages[1]!.meta!.access,
      basis: {
        items: ['t-1'],
        connectors: ['docs', 'eneo'],
        capabilities: ['docs.search', 'clew.search', 'hr.leave', 'finance.invoices'],
      },
    });
  });
  test("refuses a conversation that is not the person's, a message without sources, and a card for a pushed thread", async () => {
    const w = world();
    const q = await conversation(w, false);
    await expect(
      w.threads.cardFromAnswer(hassan, { conversationId: 'q1', messageId: q.messages[1]!.id }),
    ).rejects.toThrow('Svaret har inga källor att göra ett ärende av.');
    await expect(
      w.threads.cardFromAnswer(hillevi, { conversationId: 'q1', messageId: q.messages[1]!.id }),
    ).rejects.toThrow('Samtalet finns inte.');
    await expect(w.threads.cardFromAnswer(hassan, { conversationId: 'q1', messageId: 'nope' })).rejects.toThrow(
      'Svaret har inga källor att göra ett ärende av.',
    );
  });
});

test('area reads check the person again after figures complete', async () => {
  const w = world();
  let checks = 0;
  const p = {
    ...hillevi,
    authorize: async () => {
      if (++checks === 2) throw new Error('person revoked');
      return { version: 'v1' };
    },
  };
  await expect(w.threads.listAreas(p)).rejects.toThrow('person revoked');
  expect(checks).toBe(2);
});

test('a connector for one provisioned group only gives its members cards, an area and the actions, and nobody else (D68)', async () => {
  const w = world();
  w.registry.govern('finance', {
    state: 'enabled',
    audience: { mode: 'selected', groups: ['S-1-5-21-ekonomi'] },
    scanEnabled: true,
    toolsEnabled: true,
    capabilities: {},
  });
  // Two managers of the same unit, one in the group and one outside it: the scan and the areas run with the groups.
  const member = { ...hillevi, groups: ['S-1-5-21-ekonomi'] },
    outsider = { ...persona('karin', 'manager'), groups: ['S-1-5-21-annan'] };
  await w.scan(member);
  await w.scan(outsider);
  expect((await w.threads.listThreadsFor(member)).some(t => t.connector === 'finance')).toBe(true);
  expect((await w.threads.listThreadsFor(outsider)).some(t => t.connector === 'finance')).toBe(false);
  expect((await w.threads.listAreas(member)).map(a => a.id)).toContain('budget');
  expect((await w.threads.listAreas(outsider)).map(a => a.id)).not.toContain('budget');
  // A card's action follows the group too: a rejected row is tried again for a member; outside the group the card of a
  // connector the person cannot see is not there at all.
  const card = (await w.threads.listThreadsFor(member)).find(t => t.connector === 'finance')!;
  const rejected = (personId: string, id: string) =>
    w.store.transaction(async tx => {
      await tx.insertThread({
        ...card,
        id,
        topic: id,
        personId,
        execution: {
          id: id + '-execution',
          decisionId: 'decision',
          operation: 'finance.approve',
          state: 'partial' as const,
          reason: null,
          compensates: null,
        },
      });
      await tx.updateThread(id, {
        receipt: {
          at: T0,
          headline: 'En avvisad.',
          undoUntil: null,
          undoCapability: null,
          rows: [{ ref: card.items[0]!.ref, label: card.items[0]!.label, outcome: 'failed' as const, detail: 'Nej' }],
        },
      });
    });
  await rejected(member.id, 'member-rejected');
  await rejected(outsider.id, 'outsider-rejected');
  expect((await w.threads.retryRejected(member, 'member-rejected')).items.map(i => i.ref)).toEqual([
    card.items[0]!.ref,
  ]);
  await expect(w.threads.retryRejected(outsider, 'outsider-rejected')).rejects.toThrow('Ärendet finns inte.');
});
