import { describe, expect, test } from 'bun:test';
import {
  AssistantOwnSchema,
  checkContract,
  OWN_NOTES_MAX,
  OWN_REMINDERS_MAX,
  type AuthenticatedContext,
} from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { OWN_CONNECTOR, ownConnector } from '../../apps/server/src/threads/own-connector';
import { visibleThread } from '../../apps/server/src/threads/access';
import { draft } from '../store-contract';
import { Registry } from '../registry';

/**
 * The assistant's own data in Clew, which is the person's (D176 item 9), on the memory store: a reminder set and a note
 * written by the assistant in a turn, the limits that refuse one in Swedish, either taken away by the person, and a
 * reminder's scheduled job when it comes: once, again with a recurrence, harmless for an old generation, blocked for a
 * person Clew no longer reaches, and never a second work item while the first is open. Every write is asserted by its
 * audit row.
 */
const T0 = '2026-12-12T08:00:00.000Z'; // Saturday 12 December, 09:00 in Stockholm.
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-skola',
  unitLabel: 'Skola',
  role: 'employee',
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const hillevi = persona('hillevi'),
  hassan = persona('hassan');
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
const HOUR = 3_600_000,
  DAY = 24 * HOUR;

async function world() {
  let now = Date.parse(T0),
    n = 0;
  const store = memoryThreadStore();
  const reached = new Set(['hillevi', 'hassan']);
  const standing: Record<string, 'active' | 'inactive'> = { hillevi: 'active', hassan: 'active' };
  const own = ownUsecases({
    store,
    clock: () => new Date(now),
    ids: () => `id-${++n}`,
    reaches: async id => reached.has(id),
    standing: async id => standing[id] ?? 'unknown',
  });
  // The conversation the assistant writes in.
  const conversation = draft('hillevi', {
    id: 'conversation-1',
    kind: 'question',
    connector: 'clew',
    area: 'fragor',
    actions: [],
    items: [],
    sourceAuthorization: undefined,
  });
  await store.transaction(tx => tx.insertThread(conversation));
  const by = { conversation: conversation.id, model: 'model-a' };
  return {
    store,
    own,
    by,
    reached,
    standing,
    at: (iso: string) => {
      now = Date.parse(iso);
    },
    audit: (action: string) => store.audit.filter(a => a.action === action),
    items: (personId = 'hillevi') =>
      store
        .dump()
        .filter(r => r.personId === personId && r.thread.connector === OWN_CONNECTOR)
        .map(r => r.thread),
  };
}

describe('the assistant’s own data (D176 item 9)', () => {
  test('a reminder and a note set by the assistant in a turn: the rows, the scheduled job and the audit rows', async () => {
    const w = await world();
    const dueAt = '2026-12-14T13:00:00.000Z';
    const task = await w.own.remind(hillevi, { text: '  Ring Bo om budgeten  ', dueAt }, w.by);
    expect(task).toEqual({
      id: 'id-1',
      kind: 'reminder',
      text: 'Ring Bo om budgeten',
      dueAt,
      state: 'active',
      createdAt: T0,
      conversation: 'conversation-1',
    });
    // One job for the first generation, committed with the row (D86).
    expect(w.store.jobs).toEqual([
      {
        id: 'assistant-task:id-1:1',
        kind: 'assistant-task',
        runAt: dueAt,
        payload: { taskId: 'id-1', generation: 1 },
      },
    ]);
    expect(w.audit('assistant.reminder.set')).toEqual([
      {
        actor: 'assistant:turn',
        action: 'assistant.reminder.set',
        subject: 'assistant-task:id-1',
        at: T0,
        details: {
          dueAt,
          generation: 1,
          owner: 'hillevi',
          by: 'assistant',
          conversation: 'conversation-1',
          model: 'model-a',
        },
      },
    ]);
    const weekly = await w.own.remind(hillevi, { text: 'Veckorapporten', dueAt: plus(T0, HOUR), every: 'week' }, w.by);
    expect(weekly.every).toBe('week');
    expect(w.audit('assistant.reminder.set')[1]!.details).toMatchObject({ every: 'week', generation: 1 });
    const note = await w.own.note(hillevi, { text: 'Föredrar möten före lunch.' }, w.by);
    expect(note).toEqual({
      id: 'id-3',
      text: 'Föredrar möten före lunch.',
      createdAt: T0,
      conversation: 'conversation-1',
    });
    expect(w.audit('assistant.note.added')).toEqual([
      {
        actor: 'assistant:turn',
        action: 'assistant.note.added',
        subject: 'assistant-note:id-3',
        at: T0,
        details: { owner: 'hillevi', by: 'assistant', conversation: 'conversation-1', model: 'model-a' },
      },
    ]);
    // What the person reads: the soonest reminder first, the newest note first, in the contract's shape.
    w.at(plus(T0, 60_000));
    await w.own.note(hillevi, { text: 'Kallas Hillevi, inte Hilda.' });
    const listed = await w.own.list(hillevi);
    expect(checkContract(AssistantOwnSchema, listed)).toBe(true);
    expect(listed.reminders.map(r => r.text)).toEqual(['Veckorapporten', 'Ring Bo om budgeten']);
    expect(listed.notes.map(r => r.text)).toEqual(['Kallas Hillevi, inte Hilda.', 'Föredrar möten före lunch.']);
    // Written by the person, the row names the person as the actor and no conversation.
    expect(w.audit('assistant.note.added')[1]).toMatchObject({
      actor: 'person:hillevi',
      details: { owner: 'hillevi', by: 'person' },
    });
    expect(w.audit('assistant.note.added')[1]!.details).not.toHaveProperty('conversation');
    // Nobody else's.
    expect(await w.own.list(hassan)).toEqual({ reminders: [], tasks: [], notes: [], memory: { on: true } });
  });

  test('a conversation that is not the person’s own is not kept on what is written', async () => {
    const w = await world();
    const task = await w.own.remind(
      hassan,
      { text: 'Lämna nyckeln', dueAt: plus(T0, HOUR) },
      { conversation: 'conversation-1' },
    );
    expect(task).not.toHaveProperty('conversation');
    expect(w.audit('assistant.reminder.set')[0]!.details).not.toHaveProperty('conversation');
  });

  test('the limits refuse in Swedish and write nothing', async () => {
    const w = await world();
    const refused = async (write: Promise<unknown>, message: string) => {
      await expect(write).rejects.toThrow(message);
    };
    await refused(w.own.remind(hillevi, { text: '   ', dueAt: plus(T0, HOUR) }, w.by), 'Påminnelsen behöver en text.');
    await refused(
      w.own.remind(hillevi, { text: 'x'.repeat(301), dueAt: plus(T0, HOUR) }, w.by),
      'En påminnelse får vara högst 300 tecken.',
    );
    await refused(
      w.own.remind(hillevi, { text: 'Ring Bo', dueAt: T0 }, w.by),
      'Tiden för påminnelsen har redan varit. Välj en tid framåt.',
    );
    await refused(
      w.own.remind(hillevi, { text: 'Ring Bo', dueAt: 'i morgon' }, w.by),
      'Tiden för påminnelsen går inte att läsa.',
    );
    await refused(
      w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, 731 * DAY) }, w.by),
      'En påminnelse kan sättas högst 730 dagar fram.',
    );
    await refused(
      w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR), every: 'year' as never }, w.by),
      'Påminnelsen kan komma tillbaka varje dag, varje vardag, varje vecka eller varje månad.',
    );
    await refused(w.own.note(hillevi, { text: '' }, w.by), 'Anteckningen behöver en text.');
    await refused(w.own.note(hillevi, { text: 'å'.repeat(301) }, w.by), 'En anteckning får vara högst 300 tecken.');
    // Three hundred characters are allowed, counted as characters, not as UTF-16 units.
    await w.own.note(hillevi, { text: '😀'.repeat(300) }, w.by);
    expect(w.store.audit).toHaveLength(1);
    expect(w.store.jobs).toEqual([]);
    // The fiftieth reminder is the last; the next is refused until one is taken away.
    for (let i = 0; i < OWN_REMINDERS_MAX; i++)
      await w.own.remind(hillevi, { text: `Påminnelse ${i}`, dueAt: plus(T0, (i + 1) * HOUR) }, w.by);
    await refused(
      w.own.remind(hillevi, { text: 'En till', dueAt: plus(T0, HOUR) }, w.by),
      'Du har redan 50 påminnelser. Ta bort någon först.',
    );
    expect(w.audit('assistant.reminder.set')).toHaveLength(OWN_REMINDERS_MAX);
    expect(w.store.jobs).toHaveLength(OWN_REMINDERS_MAX);
    const [first] = (await w.own.list(hillevi)).reminders;
    await w.own.removeReminder(hillevi, first!.id);
    await w.own.remind(hillevi, { text: 'En till', dueAt: plus(T0, HOUR) }, w.by);
    // Notes have their own limit.
    for (let i = 1; i < OWN_NOTES_MAX; i++) await w.own.note(hillevi, { text: `Anteckning ${i}` }, w.by);
    await refused(w.own.note(hillevi, { text: 'En till' }, w.by), 'Du har redan 50 anteckningar. Ta bort någon först.');
    expect(w.audit('assistant.note.added')).toHaveLength(OWN_NOTES_MAX);
    // Another person's limits are their own.
    await w.own.note(hassan, { text: 'Hassans anteckning' });
  });

  test('the person takes a reminder and a note away: the rows say so, and the reminder’s job finds nothing to do', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt }, w.by);
    const note = await w.own.note(hillevi, { text: 'Gillar te' }, w.by);
    // Not theirs to take away, and an id nobody has.
    expect(await w.own.removeReminder(hassan, task.id)).toBeUndefined();
    expect(await w.own.removeNote(hassan, note.id)).toBeUndefined();
    expect(await w.own.removeReminder(hillevi, 'id-99')).toBeUndefined();
    const removed = await w.own.removeReminder(hillevi, task.id);
    expect(removed).toMatchObject({ id: task.id, state: 'cancelled' });
    expect(w.audit('assistant.reminder.removed')).toEqual([
      {
        actor: 'person:hillevi',
        action: 'assistant.reminder.removed',
        subject: 'assistant-task:' + task.id,
        at: T0,
        details: { owner: 'hillevi', by: 'person' },
      },
    ]);
    // Taken away once: a second time there is nothing to take away.
    expect(await w.own.removeReminder(hillevi, task.id)).toBeUndefined();
    expect(await w.own.removeNote(hillevi, note.id)).toEqual(note);
    expect(w.audit('assistant.note.removed')).toEqual([
      {
        actor: 'person:hillevi',
        action: 'assistant.note.removed',
        subject: 'assistant-note:' + note.id,
        at: T0,
        details: { owner: 'hillevi', by: 'person' },
      },
    ]);
    expect(await w.own.removeNote(hillevi, note.id)).toBeUndefined();
    expect(await w.own.list(hillevi)).toEqual({ reminders: [], tasks: [], notes: [], memory: { on: true } });
    // The assistant takes one away in a turn: its row names the assistant, the conversation and the model.
    const again = await w.own.remind(hillevi, { text: 'Ring Bo igen', dueAt }, w.by);
    await w.own.removeReminder(hillevi, again.id, w.by);
    expect(w.audit('assistant.reminder.removed')[1]).toMatchObject({
      actor: 'assistant:turn',
      details: { owner: 'hillevi', by: 'assistant', conversation: 'conversation-1', model: 'model-a' },
    });
    // The cancelled reminder's job comes and does nothing.
    w.at(dueAt);
    const before = w.store.audit.length;
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(w.items()).toEqual([]);
    expect(w.store.audit).toHaveLength(before);
  });

  test('a reminder comes once: a work item from Fråga AI, told at once, the reminder done, and its job harmless after', async () => {
    const w = await world();
    const dueAt = '2026-12-14T13:00:00.000Z';
    const task = await w.own.remind(hillevi, { text: 'Ring Bo om budgeten', dueAt }, w.by);
    // Not yet due: the job does nothing (the fence), and nothing is written.
    w.at(plus(dueAt, -1));
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    w.at(dueAt);
    expect(await w.own.due(task.id, 1)).toBe('fired');
    const [item] = w.items();
    expect(item).toMatchObject({
      kind: 'pushed',
      topic: 'assistant:reminder:' + task.id,
      title: 'Ring Bo om budgeten',
      state: 'open',
      connector: 'assistant',
      area: 'paminnelser',
      actions: [],
      items: [],
      trigger: { reason: 'Du bad Fråga AI påminna dig lör 12 dec 09:00', source: 'Fråga AI', at: dueAt },
    });
    expect(item!.messages.map(m => [m.role, m.body])).toEqual([['assistant', 'Påminnelse: Ring Bo om budgeten']]);
    expect(item!.sourceAuthorization).toBeUndefined();
    expect(w.store.admitted('hillevi')).toEqual([
      { id: `assistant-task:${task.id}:1`, threadId: item!.id, kind: 'reminder', dueAt },
    ]);
    expect(w.audit('assistant.reminder.fired')).toEqual([
      {
        actor: 'assistant:reminder',
        action: 'assistant.reminder.fired',
        subject: 'assistant-task:' + task.id,
        at: dueAt,
        details: { owner: 'hillevi', generation: 1, thread: item!.id },
      },
    ]);
    // The item's own history says how it came.
    expect(await w.store.history(['thread:' + item!.id], 10)).toEqual([
      {
        actor: 'assistant:reminder',
        action: 'thread.pushed',
        subject: 'thread:' + item!.id,
        at: dueAt,
        details: { task: task.id, generation: 1, owner: 'hillevi' },
      },
    ]);
    // Done: no longer listed, no next job, and the job run again makes no second item.
    expect((await w.own.list(hillevi)).reminders).toEqual([]);
    expect(w.store.jobs.map(j => j.id)).toEqual([`assistant-task:${task.id}:1`]);
    w.at(plus(dueAt, 60_000));
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(w.items()).toHaveLength(1);
    expect(w.audit('assistant.reminder.fired')).toHaveLength(1);
  });

  test('the reminder’s item is one the person sees: a core connector’s item with no source authority', async () => {
    const w = await world();
    const task = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR) }, w.by);
    w.at(plus(T0, HOUR));
    await w.own.due(task.id, 1);
    const registry = new Registry();
    registry.register(ownConnector());
    const [item] = w.items();
    expect(visibleThread(registry, hillevi, item!)).toBe(true);
    expect((await registry.areas(hillevi)).map(a => [a.id, a.title])).toEqual([
      ['paminnelser', 'Påminnelser'],
      ['uppdrag', 'Uppdrag'],
    ]);
  });

  test('a recurring reminder comes and is set again for the next working day, with that generation’s job', async () => {
    const w = await world();
    const friday = '2026-12-18T08:00:00.000Z'; // Friday 18 December, 09:00 in Stockholm.
    const task = await w.own.remind(hillevi, { text: 'Stäm av dagen', dueAt: friday, every: 'weekday' }, w.by);
    // The job runs a minute late.
    w.at(plus(friday, 60_000));
    expect(await w.own.due(task.id, 1)).toBe('fired');
    const monday = '2026-12-21T08:00:00.000Z';
    const [item] = w.items();
    expect(item!.trigger.reason).toBe('Du bad Fråga AI påminna dig lör 12 dec 09:00 · varje vardag');
    expect(w.audit('assistant.reminder.fired')[0]).toMatchObject({
      details: { owner: 'hillevi', generation: 1, thread: item!.id, next: monday },
    });
    expect(w.store.jobs.at(-1)).toEqual({
      id: `assistant-task:${task.id}:2`,
      kind: 'assistant-task',
      runAt: monday,
      payload: { taskId: task.id, generation: 2 },
    });
    expect((await w.own.list(hillevi)).reminders).toEqual([
      { ...task, dueAt: monday, every: 'weekday', state: 'active' },
    ]);
    // The first generation's job again, a stale one: nothing happens and nothing is written.
    const written = w.store.audit.length;
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(w.store.audit).toHaveLength(written);
    expect(w.items()).toHaveLength(1);
    // The second generation's job before Monday: not due.
    expect(await w.own.due(task.id, 2)).toBe('skipped');
  });

  test('a recurring reminder whose item is still open brings that item forward instead of making a second', async () => {
    const w = await world();
    const first = plus(T0, HOUR);
    const task = await w.own.remind(hillevi, { text: 'Vattna blommorna', dueAt: first, every: 'day' }, w.by);
    w.at(first);
    await w.own.due(task.id, 1);
    const [item] = w.items();
    // The person set it aside; the next day's reminder brings it back to the top, the same item.
    await w.store.transaction(tx => tx.updateThread(item!.id, { snoozedUntil: plus(first, 3 * DAY) }));
    w.at(plus(first, DAY));
    expect(await w.own.due(task.id, 2)).toBe('fired');
    const items = w.items();
    expect(items.map(i => i.id)).toEqual([item!.id]);
    expect(items[0]).toMatchObject({ state: 'open', snoozedUntil: null, remindedAt: plus(first, DAY) });
    expect(items[0]!.messages.map(m => m.body)).toEqual([
      'Påminnelse: Vattna blommorna',
      'Påminnelse: Vattna blommorna',
    ]);
    expect(w.store.admitted('hillevi').map(d => d.id)).toEqual([
      `assistant-task:${task.id}:1`,
      `assistant-task:${task.id}:2`,
    ]);
    expect(await w.store.history(['thread:' + item!.id], 10)).toMatchObject([
      { action: 'thread.pushed' },
      {
        actor: 'assistant:reminder',
        action: 'thread.reminded',
        details: { reason: 'assistant-reminder', task: task.id, generation: 2, owner: 'hillevi' },
      },
    ]);
    // Once the person has let the item go, the next time makes a new one.
    await w.store.transaction(tx => tx.updateThread(item!.id, { state: 'dismissed', handledAt: plus(first, DAY) }));
    w.at(plus(first, 2 * DAY));
    expect(await w.own.due(task.id, 3)).toBe('fired');
    const after = w.items();
    expect(after).toHaveLength(2);
    expect(after.filter(i => i.state === 'open').map(i => i.id)).not.toContain(item!.id);
    expect(w.audit('assistant.reminder.fired').map(a => a.details!.thread)).toEqual([
      item!.id,
      item!.id,
      after.find(i => i.state === 'open')!.id,
    ]);
  });

  test('a reminder for a person Clew no longer reaches is blocked, says why, and brings nothing', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt, every: 'day' }, w.by);
    w.reached.delete('hillevi');
    w.at(dueAt);
    expect(await w.own.due(task.id, 1)).toBe('blocked');
    expect(w.audit('assistant.reminder.blocked')).toEqual([
      {
        actor: 'assistant:reminder',
        action: 'assistant.reminder.blocked',
        subject: 'assistant-task:' + task.id,
        at: dueAt,
        details: { owner: 'hillevi', reason: 'authority-revoked' },
      },
    ]);
    expect(w.items()).toEqual([]);
    expect(w.store.admitted('hillevi')).toEqual([]);
    expect(w.store.jobs).toHaveLength(1);
    expect((await w.own.list(hillevi)).reminders).toEqual([]);
    // Without a reader of who Clew reaches, nothing is brought either.
    const blind = ownUsecases({ store: w.store, clock: () => new Date(dueAt), ids: () => 'x' });
    const other = await w.own.remind(hassan, { text: 'Lämna nyckeln', dueAt: plus(T0, 2 * HOUR) });
    w.at(plus(T0, 2 * HOUR));
    expect(await blind.due(other.id, 1)).toBe('skipped');
    expect(
      await ownUsecases({ store: w.store, clock: () => new Date(plus(T0, 2 * HOUR)), ids: () => 'x' }).due(other.id, 1),
    ).toBe('blocked');
  });

  test('an operator’s erasure removes every reminder and note of a deactivated person, and refuses an active or unknown one', async () => {
    const w = await world();
    const task = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR) }, w.by);
    await w.own.removeReminder(hillevi, task.id);
    await w.own.remind(hillevi, { text: 'Ring Bo igen', dueAt: plus(T0, HOUR) }, w.by);
    await w.own.note(hillevi, { text: 'Gillar te' }, w.by);
    await w.own.note(hassan, { text: 'Hassans' });
    expect(await w.own.erasePerson('operator:cli', 'hillevi')).toEqual({ refused: 'active' });
    expect(await w.own.erasePerson('operator:cli', 'nobody')).toEqual({ refused: 'unknown' });
    expect(w.audit('assistant.person_erased')).toEqual([]);
    w.standing.hillevi = 'inactive';
    expect(await w.own.erasePerson('operator:cli', 'hillevi')).toEqual({ tasks: 2, notes: 1, memory: 0 });
    expect(w.audit('assistant.person_erased')).toEqual([
      {
        actor: 'operator:cli',
        action: 'assistant.person_erased',
        subject: 'person:hillevi',
        at: T0,
        details: { tasks: 2, notes: 1, memory: 0 },
      },
    ]);
    expect(await w.store.readTask(task.id)).toBeUndefined();
    expect((await w.own.list(hassan)).notes).toHaveLength(1);
  });
});
