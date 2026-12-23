import { describe, expect, test } from 'bun:test';
import {
  AssistantOwnSchema,
  MessageMetaSchema,
  checkContract,
  OWN_REMINDER_DAYS_MAX,
  OWN_TASK_TEXT_MAX,
  OWN_TASKS_MAX,
  type AuthenticatedContext,
  type MessageMeta,
  type Thread,
} from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { answerCopy, historySources, startedTopic } from '../../apps/server/src/threads/domain';
import { ownUsecases, TASK_FAILED_LINE, type TaskAnswer } from '../../apps/server/src/threads/usecases/own';
import { reminderUsecases } from '../../apps/server/src/threads/usecases/reminders';
import { OWN_CONNECTOR, ownConnector } from '../../apps/server/src/threads/own-connector';
import { threadAccess, visibleThread, withholding } from '../../apps/server/src/threads/access';
import { PRESENCE_MS } from '../../apps/server/src/threads/refresh-model';
import { memoryJobTable } from '../../apps/server/src/scheduler/adapters/memory';
import { createScheduler } from '../../apps/server/src/scheduler/usecases';
import { draft } from '../store-contract';
import { fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * The assistant's standing tasks ("uppdrag", D176 item 9) on the memory store: set by a time or by a connection with the
 * limits that refuse one in Swedish; set off by their time or by a new work item of the connection; carried out as the
 * person only while they are present, and until then nothing asked of the model or of any connector; the answer, or the
 * line that says it failed, brought as one open work item a task; blocked for a person Clew no longer reaches; harmless
 * once taken away. The person's switch that stops new notes beside them. Every write is asserted by its audit row, and
 * no audit row holds a task's or a note's text.
 */
const T0 = '2026-12-12T08:00:00.000Z'; // Saturday 12 December, 09:00 in Stockholm.
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-skola',
  unitLabel: 'Skola',
  role: id === 'hillevi' ? 'manager' : 'employee',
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
const MINUTE = 60_000,
  HOUR = 60 * MINUTE,
  DAY = 24 * HOUR;
/** What the assistant's stored answer was saved with: whom it is about and what it read (D150). */
const META: MessageMeta = {
  access: { connectors: ['finance'], capabilities: ['finance.invoices'], authorizationVersion: 'v1' },
  reads: [{ capability: 'finance.invoices' }],
  basis: { connectors: ['finance'] },
};
const ANSWER = 'Två nya fakturor väntar på din attest.';

async function world(presentPerson = persona) {
  let now = Date.parse(T0),
    n = 0;
  const store = memoryThreadStore();
  const registry = new Registry().register(ownConnector());
  const reached = new Set(['hillevi', 'hassan']);
  // When each person was last active in a session of theirs; absent, they have none.
  const here = new Map<string, string>();
  const asked: Array<{ persona: string; task: string; text: string; key: string }> = [];
  const logged: unknown[][] = [];
  let answering: (signal: AbortSignal) => Promise<TaskAnswer> = async () => ({
    conversation: 'conversation-1',
    body: ANSWER,
    meta: META,
  });
  let timesOut = false;
  const own = ownUsecases({
    store,
    registry,
    clock: () => new Date(now),
    ids: () => `id-${++n}`,
    reaches: async id => reached.has(id),
    standing: async () => 'inactive',
    sources: async p => (p.id === 'hillevi' ? ['finance', 'hr', OWN_CONNECTOR] : ['hr']),
    system: connector => ({ finance: 'Ekonomisystemet', hr: 'HR-systemet' })[connector] ?? connector,
    presence: async id => (here.has(id) ? { lastActiveAt: here.get(id)!, persona: presentPerson(id) } : undefined),
    answer: async (p, input, signal) => {
      asked.push({ persona: p.id, ...input });
      return answering(signal);
    },
    // The answer's deadline passes at once when the test says so, and never otherwise.
    wait: async () => (timesOut ? undefined : new Promise<void>(() => undefined)),
    log: (...args) => void logged.push(args),
  });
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
  return {
    store,
    registry,
    own,
    by: { conversation: conversation.id, model: 'model-a' },
    reached,
    here,
    asked,
    logged,
    answer: (next: typeof answering) => {
      answering = next;
    },
    timeOut: () => {
      timesOut = true;
    },
    at: (iso: string) => {
      now = Date.parse(iso);
    },
    now: () => new Date(now).toISOString(),
    audit: (action: string) => store.audit.filter(a => a.action === action),
    items: (personId = 'hillevi') =>
      store
        .dump()
        .filter(r => r.personId === personId && r.thread.connector === OWN_CONNECTOR)
        .map(r => r.thread),
    /** A work item of a connection come for the person, made and raised by its source at `at`. */
    pushed: (connector: string, at: string, personId = 'hillevi') =>
      store.transaction(tx =>
        tx.insertThread(
          draft(personId, {
            connector,
            createdAt: at,
            updatedAt: at,
            trigger: { reason: 'Två fakturor väntar', source: 'Ekonomisystemet', at, sourceRaisedAt: at },
          }),
        ),
      ),
    /** No audit row holds a text of the person's own data. */
    noText: (...texts: string[]) => {
      const written = JSON.stringify(store.audit);
      for (const text of texts) expect(written).not.toContain(text);
    },
  };
}

describe('the assistant’s standing tasks (D176 item 9)', () => {
  test('set by a time or by a connection: the row, the time’s job and the audit row, never the text', async () => {
    const w = await world();
    const dueAt = '2026-12-14T07:00:00.000Z';
    const timed = await w.own.task(
      hillevi,
      { text: '  Sammanfatta veckans fakturor  ', dueAt, every: 'weekday' },
      w.by,
    );
    expect(timed).toEqual({
      id: 'id-1',
      kind: 'task',
      text: 'Sammanfatta veckans fakturor',
      dueAt,
      every: 'weekday',
      state: 'active',
      createdAt: T0,
      conversation: 'conversation-1',
    });
    const signalled = await w.own.task(hillevi, { text: 'Säg till om nya fakturor', on: 'finance' }, w.by);
    expect(signalled).toEqual({
      id: 'id-2',
      kind: 'task',
      text: 'Säg till om nya fakturor',
      on: { connector: 'finance', system: 'Ekonomisystemet' },
      state: 'active',
      createdAt: T0,
      conversation: 'conversation-1',
    });
    // Only the time has a job: a connection sets the task off when it brings something.
    expect(w.store.jobs).toEqual([
      {
        id: 'assistant-task:id-1:1',
        kind: 'assistant-task',
        runAt: dueAt,
        payload: { taskId: 'id-1', generation: 1 },
      },
    ]);
    const writer = { owner: 'hillevi', by: 'assistant', conversation: 'conversation-1', model: 'model-a' };
    expect(w.audit('assistant.task.set')).toEqual([
      {
        actor: 'assistant:turn',
        action: 'assistant.task.set',
        subject: 'assistant-task:id-1',
        at: T0,
        details: { dueAt, every: 'weekday', generation: 1, ...writer },
      },
      {
        actor: 'assistant:turn',
        action: 'assistant.task.set',
        subject: 'assistant-task:id-2',
        at: T0,
        details: { on: 'finance', generation: 1, ...writer },
      },
    ]);
    const listed = await w.own.list(hillevi);
    expect(checkContract(AssistantOwnSchema, listed)).toBe(true);
    // The soonest first, a task with no time last; reminders apart.
    expect(listed.tasks.map(t => t.id)).toEqual(['id-1', 'id-2']);
    expect(listed.reminders).toEqual([]);
    expect(await w.own.list(hassan)).toMatchObject({ tasks: [] });
    w.noText('Sammanfatta veckans fakturor', 'Säg till om nya fakturor');
  });

  test('the connections a task may be set on are the person’s sources by name, never the assistant’s own', async () => {
    const w = await world();
    expect(await w.own.systems(hillevi)).toEqual([
      { connector: 'finance', system: 'Ekonomisystemet' },
      { connector: 'hr', system: 'HR-systemet' },
    ]);
    expect(await w.own.systems(hassan)).toEqual([{ connector: 'hr', system: 'HR-systemet' }]);
  });

  test('refused in Swedish, writing nothing: no text, too long, both or neither, a recurrence without a time, a time past or too far, a connection not theirs, past the limit', async () => {
    const w = await world();
    const dueAt = plus(T0, DAY);
    const refusals: Array<[Parameters<typeof w.own.task>[1], string]> = [
      [{ text: '   ', dueAt }, 'Uppdraget behöver en text.'],
      [{ text: 'x'.repeat(OWN_TASK_TEXT_MAX + 1), dueAt }, `Ett uppdrag får vara högst ${OWN_TASK_TEXT_MAX} tecken.`],
      [
        { text: 'Båda', dueAt, on: 'finance' },
        'Ett uppdrag sätts i gång antingen vid en tid eller av ett system, inte av båda.',
      ],
      [{ text: 'Inget' }, 'Säg när uppdraget ska göras: vid en tid eller när något nytt kommer från ett system.'],
      [{ text: 'Åter', on: 'finance', every: 'day' }, 'Bara ett uppdrag som görs vid en tid kan komma tillbaka.'],
      [
        { text: 'År', dueAt, every: 'year' as never },
        'Uppdraget kan komma tillbaka varje dag, varje vardag, varje vecka eller varje månad.',
      ],
      [{ text: 'Förr', dueAt: plus(T0, -1) }, 'Tiden för uppdraget har redan varit. Välj en tid framåt.'],
      [{ text: 'Oläst', dueAt: 'i morgon' }, 'Tiden för uppdraget går inte att läsa.'],
      [
        { text: 'Långt', dueAt: plus(T0, (OWN_REMINDER_DAYS_MAX + 1) * DAY) },
        `Ett uppdrag kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram.`,
      ],
      [
        { text: 'Telefonlistan', on: 'phonebook' },
        'Ett uppdrag kan bara sättas i gång av ett system som du får ärenden från.',
      ],
      [
        { text: 'Sig själv', on: OWN_CONNECTOR },
        'Ett uppdrag kan bara sättas i gång av ett system som du får ärenden från.',
      ],
    ];
    for (const [input, message] of refusals) await expect(w.own.task(hillevi, input, w.by)).rejects.toThrow(message);
    expect(w.store.audit).toEqual([]);
    expect(w.store.jobs).toEqual([]);
    // The limit counts standing tasks, not reminders.
    await w.own.remind(hillevi, { text: 'Ring Bo', dueAt });
    for (let i = 0; i < OWN_TASKS_MAX; i++) await w.own.task(hillevi, { text: `Uppdrag ${i}`, on: 'hr' });
    await expect(w.own.task(hillevi, { text: 'Ett till', on: 'hr' })).rejects.toThrow(
      `Du har redan ${OWN_TASKS_MAX} uppdrag. Ta bort något först.`,
    );
    expect(w.audit('assistant.task.set')).toHaveLength(OWN_TASKS_MAX);
    // One taken away makes room again.
    const [first] = (await w.own.list(hillevi)).tasks;
    await w.own.removeTask(hillevi, first!.id);
    await w.own.task(hillevi, { text: 'Ett till', on: 'hr' });
  });

  test('its time comes while the person is away: nothing is asked of the model or any connector, it waits and says so once', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt }, w.by);
    w.at(dueAt);
    expect(await w.own.due(task.id, 1)).toBe('waiting');
    expect(w.asked).toEqual([]);
    expect(w.items()).toEqual([]);
    const owner = { owner: 'hillevi' };
    expect(w.audit('assistant.task.due')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.due',
        subject: 'assistant-task:' + task.id,
        at: dueAt,
        details: { ...owner, generation: 1, reason: 'time' },
      },
    ]);
    expect(w.audit('assistant.task.waiting')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.waiting',
        subject: 'assistant-task:' + task.id,
        at: dueAt,
        details: { ...owner, reason: 'absent' },
      },
    ]);
    // The same job run twice: its generation has moved on. The run again: still waiting, said once.
    w.at(plus(dueAt, MINUTE));
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(await w.own.run(task.id)).toBe('waiting');
    // A session last active longer ago than presence allows is no presence.
    w.here.set('hillevi', plus(dueAt, -PRESENCE_MS - MINUTE));
    expect(await w.own.run(task.id)).toBe('waiting');
    expect(w.asked).toEqual([]);
    expect(w.audit('assistant.task.waiting')).toHaveLength(1);
    expect(w.audit('assistant.task.due')).toHaveLength(1);
    expect((await w.own.list(hillevi)).tasks).toEqual([
      {
        id: task.id,
        kind: 'task',
        text: 'Sammanfatta veckan',
        dueAt,
        state: 'active',
        pendingSince: dueAt,
        waiting: true,
        createdAt: T0,
        conversation: 'conversation-1',
      },
    ]);
  });

  test('the person back: their ask schedules the run at once, and it brings the answer as a work item from Fråga AI under Uppdrag', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt }, w.by);
    w.at(dueAt);
    await w.own.due(task.id, 1);
    const back = plus(dueAt, 2 * HOUR);
    w.at(back);
    w.here.set('hillevi', back);
    await w.own.present(hillevi);
    const pendingMs = Date.parse(dueAt);
    const runJob = {
      id: `assistant-task-run:${task.id}:${pendingMs}:${Math.floor(Date.parse(back) / (5 * MINUTE))}`,
      kind: 'assistant-task-run',
      runAt: back,
      payload: { taskId: task.id },
    };
    expect(w.store.jobs.filter(j => j.kind === 'assistant-task-run')).toEqual([runJob]);
    // Asked again within the five minutes: the same run, scheduled once.
    w.at(plus(back, MINUTE));
    await w.own.present(hillevi);
    expect(w.store.jobs.filter(j => j.kind === 'assistant-task-run')).toEqual([runJob]);
    expect(w.asked).toEqual([]);
    // The job runs: asked once as the person, under the run's own key.
    expect(await w.own.run(task.id)).toBe('ran');
    const ran = plus(back, MINUTE);
    expect(w.asked).toEqual([
      { persona: 'hillevi', task: task.id, text: 'Sammanfatta veckan', key: `task-${task.id}-${pendingMs}` },
    ]);
    const [item] = w.items();
    expect(item).toMatchObject({
      kind: 'pushed',
      topic: 'assistant:task:' + task.id,
      title: 'Sammanfatta veckan',
      // What the item leads with is the answer itself.
      summary: ANSWER,
      state: 'open',
      connector: 'assistant',
      area: 'uppdrag',
      actions: [],
      items: [],
      trigger: { reason: 'Du bad Fråga AI göra det här lör 12 dec 09:00', source: 'Fråga AI', at: ran },
    });
    expect(item!.messages.map(m => [m.role, m.body, m.meta])).toEqual([
      [
        'assistant',
        ANSWER,
        {
          access: META.access,
          basis: { connectors: ['finance'], capabilities: ['finance.invoices'] },
        },
      ],
    ]);
    // An ordinary delivery, inside the day's attention budget.
    expect(w.store.admitted('hillevi')).toMatchObject([
      { id: `assistant-task:${task.id}:${pendingMs}`, threadId: item!.id, kind: 'automatic' },
    ]);
    // A core connector's item with no source authority; its copy of the answer is read as the answer is (D150), so it
    // is closed to a person who does not read what the answer was read from (here no finance connector at all).
    const registry = new Registry();
    registry.register(ownConnector());
    expect(visibleThread(registry, hillevi, { ...item!, messages: [] })).toBe(true);
    expect(visibleThread(registry, hillevi, item!)).toBe(false);
    // An answer about more people than Clew could record is withheld from the item as from its conversation, and the
    // item's summary, which repeats it, goes with it; shown, both stand.
    const stands = { stands: async (_actor: unknown, subjects: readonly unknown[]) => subjects.map(() => true) };
    const read = item! as unknown as Thread;
    expect((await withholding(stands as never, hillevi as never, [read]))[0]!.summary).toBe(ANSWER);
    const about = {
      ...read,
      messages: read.messages.map(m => ({
        ...m,
        meta: { ...m.meta, access: { ...META.access!, aboutMore: true as const } },
      })),
    };
    const [held] = await withholding(stands as never, hillevi as never, [about]);
    expect(held!.summary).toBe('');
    expect(held!.messages.map(m => [m.body, m.meta?.withheld])).toEqual([['', 'about']]);
    expect(w.audit('assistant.task.ran')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.ran',
        subject: 'assistant-task:' + task.id,
        at: ran,
        details: { owner: 'hillevi', thread: item!.id, conversation: 'conversation-1', present: true },
      },
    ]);
    expect(await w.store.history(['thread:' + item!.id], 10)).toEqual([
      {
        actor: 'assistant:task',
        action: 'thread.pushed',
        subject: 'thread:' + item!.id,
        at: ran,
        details: { task: task.id, owner: 'hillevi' },
      },
    ]);
    // One time and no recurrence: done, and neither its job nor its run does anything again.
    expect((await w.store.readTask(task.id))!).toMatchObject({
      state: 'done',
      pendingSince: null,
      waitingSince: null,
      lastAt: ran,
      lastOutcome: 'answered',
      itemId: item!.id,
      lastConversationId: 'conversation-1',
    });
    expect((await w.own.list(hillevi)).tasks).toEqual([]);
    expect(await w.own.run(task.id)).toBe('skipped');
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(w.items()).toHaveLength(1);
    expect(w.asked).toHaveLength(1);
    w.noText('Sammanfatta veckan', ANSWER);
  });

  test('present at its time, again every working day: the next generation’s job, and the open item of the last time brought forward', async () => {
    const w = await world();
    w.registry.register(fixtureConnectors({ only: ['finance'] }).connectors[0]!);
    const friday = '2026-12-18T08:00:00.000Z'; // Friday 18 December, 09:00 in Stockholm.
    const monday = '2026-12-21T08:00:00.000Z';
    const task = await w.own.task(hillevi, { text: 'Läs dagens inkorg', dueAt: friday, every: 'weekday' });
    w.at(friday);
    w.here.set('hillevi', friday);
    expect(await w.own.due(task.id, 1)).toBe('ran');
    expect(w.audit('assistant.task.due')[0]!.details).toEqual({
      owner: 'hillevi',
      generation: 1,
      reason: 'time',
      next: monday,
    });
    expect(w.store.jobs.map(j => [j.id, j.runAt])).toEqual([
      [`assistant-task:${task.id}:1`, friday],
      [`assistant-task:${task.id}:2`, monday],
    ]);
    const [item] = w.items();
    expect(item!.trigger.reason).toBe('Du bad Fråga AI göra det här lör 12 dec 09:00 · varje vardag');
    expect(await w.store.readTask(task.id)).toMatchObject({ state: 'active', generation: 2, dueAt: monday });
    // Monday: the item is still open, so it is brought forward with the new answer, no second item made.
    w.at(monday);
    w.here.set('hillevi', monday);
    w.answer(async () => ({ conversation: 'conversation-1', body: 'Inget nytt i dag.' }));
    expect(await w.own.due(task.id, 2)).toBe('ran');
    expect(w.items()).toHaveLength(1);
    expect(w.items()[0]!.messages.map(m => m.body)).toEqual([ANSWER, 'Inget nytt i dag.']);
    expect(w.items()[0]!.summary).toBe('Inget nytt i dag.');
    // An answer with no record of whom it is about is copied as about nobody known.
    expect(w.items()[0]!.messages[1]!.meta).toEqual({ access: undefined });
    expect(w.audit('thread.refreshed')).toEqual([
      {
        actor: 'assistant:task',
        action: 'thread.refreshed',
        subject: 'thread:' + item!.id,
        at: monday,
        details: { reason: 'assistant-task', task: task.id, owner: 'hillevi' },
      },
    ]);
    expect(w.audit('assistant.task.ran')).toHaveLength(2);
    expect(w.asked.map(a => a.key)).toEqual([
      `task-${task.id}-${Date.parse(friday)}`,
      `task-${task.id}-${Date.parse(monday)}`,
    ]);
  });

  for (const change of ['authority', 'capability'] as const) {
    test(
      'a change of ' + change + ' between runs leaves the old answer closed and the latest one readable',
      async () => {
        let reader = hillevi;
        const w = await world(() => reader);
        w.registry.register(fixtureConnectors({ only: ['finance'] }).connectors[0]!);
        const access = threadAccess(w.store, w.registry);
        const first = plus(T0, DAY),
          second = plus(first, DAY);
        const task = await w.own.task(reader, { text: 'Läs dagens inkorg', dueAt: first, every: 'day' });
        w.at(first);
        w.here.set(reader.id, first);
        expect(await w.own.due(task.id, 1)).toBe('ran');
        const old = w.items()[0]!;
        expect((await access.read(reader, old.id))?.summary).toBe(ANSWER);

        if (change === 'authority') {
          reader = { ...reader, authorizationVersion: 'v2', authorize: async () => ({ version: 'v2' }) };
        } else {
          w.registry.govern('finance', {
            ...w.registry.governance('finance'),
            capabilities: { 'finance.invoices': { enabled: false } },
          });
        }
        expect(await access.read(reader, old.id)).toBeUndefined();
        w.at(second);
        w.here.set(reader.id, second);
        const body = 'Inget nytt i dag.';
        w.answer(async () => ({
          conversation: 'conversation-1',
          body,
          meta: { access: { connectors: [], capabilities: [], authorizationVersion: reader.authorizationVersion } },
        }));
        expect(await w.own.due(task.id, 2)).toBe('ran');
        const latest = (await w.own.list(reader)).tasks[0]!.last!;
        expect(latest.thread).not.toBe(old.id);
        const card = await access.read(reader, latest.thread!);
        expect(card?.summary).toBe(body);
        expect(card?.messages.map(m => m.body)).toEqual([body]);
        expect(
          w
            .items()
            .filter(item => item.state === 'open')
            .map(item => item.id),
        ).toEqual([card!.id]);
        expect(await w.store.readThread(reader.id, old.id)).toMatchObject({
          state: 'handled',
          handledAt: second,
          summary: ANSWER,
        });
        expect(await access.read(reader, old.id)).toBeUndefined();
        expect(w.audit('thread.superseded')).toMatchObject([{ subject: 'thread:' + old.id }]);
      },
    );
  }

  test('a locally prepared action does not start a task or delay the next source signal', async () => {
    const w = await world();
    const task = await w.own.task(hillevi, { text: 'Meddela nya ärenden', on: 'finance' }, w.by);
    const at = plus(T0, MINUTE);
    await w.store.transaction(tx =>
      tx.insertThread(
        draft(hillevi.id, {
          topic: startedTopic('finance.report', 'draft'),
          trigger: { reason: 'Du förberedde ett utkast', source: 'Ekonomisystemet', at },
          createdAt: at,
          updatedAt: at,
        }),
      ),
    );
    w.at(plus(T0, 2 * MINUTE));
    w.here.set(hillevi.id, w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toEqual([]);
    expect(w.store.jobs).toEqual([]);
    expect(await w.store.readTask(task.id)).toMatchObject({ seenAt: T0, pendingSince: null });
    w.at(plus(T0, 3 * MINUTE));
    await w.pushed('finance', w.now());
    await w.own.present(hillevi);
    expect(await w.store.readTask(task.id)).toMatchObject({ seenAt: w.now(), pendingSince: w.now() });
  });

  test('a copied answer keeps the restriction from local inputs, steps and receipts without copying their contents', () => {
    const inputs: MessageMeta[] = [
      { basis: { notes: ['note1'] } },
      { basis: { material: ['table1'] } },
      { materialSteps: [{ kind: 'query', items: ['table1'] }] },
      { acts: [{ kind: 'note', id: 'note1', text: 'Möten efter lunch' }] },
      { acts: [{ kind: 'removed', of: 'note', id: 'note1', text: 'Möten efter lunch' }] },
    ];
    for (const input of inputs) {
      const copy = answerCopy({ ...input, access: META.access });
      expect(checkContract(MessageMetaSchema, copy)).toBe(true);
      expect(copy.basis).toEqual({ local: true });
      expect(copy).not.toHaveProperty('acts');
      expect(copy).not.toHaveProperty('materialSteps');
      expect(historySources(['table1'], ['note1']).available(copy)).toBe(false);
      expect(historySources().available(answerCopy(copy))).toBe(false);
    }
    expect(historySources().available(answerCopy(META))).toBe(true);
  });

  test('asking about a standing task card after deleting a note keeps the copied answer out of the model prompt', async () => {
    const w = await world();
    const note = await w.own.note(hillevi, { text: 'Jag föredrar möten efter lunch.' });
    const dueAt = plus(T0, MINUTE);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta mina önskemål', dueAt });
    const body = 'Boka möten efter lunch.';
    w.answer(async () => ({
      conversation: 'conversation-1',
      body,
      meta: {
        access: { connectors: [], capabilities: [], authorizationVersion: 'v1' },
        basis: { notes: [note.id] },
      },
    }));
    w.at(dueAt);
    w.here.set(hillevi.id, dueAt);
    expect(await w.own.due(task.id, 1)).toBe('ran');
    await w.own.removeNote(hillevi, note.id);
    expect((await w.own.list(hillevi)).notes).toEqual([]);
    const card = w.items()[0]!;
    expect(card.summary).toBe(body);
    expect(card.messages.at(-1)?.body).toBe(body);
    const calendar = async () => {
      throw new Error('Unexpected calendar read');
    };
    const prompts: string[] = [];
    const assistant = assistantUsecases({
      store: w.store,
      registry: w.registry,
      ...assistantFunctions({ registry: w.registry }),
      own: w.own,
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
            prompts.push(req.system);
            return { text: 'Klar.', toolCalls: [] };
          },
        }),
        health: { available: () => true, mark: () => undefined },
      },
      clock: () => new Date(dueAt),
      ids: () => crypto.randomUUID(),
      log: () => undefined,
    });
    await assistant.converse(hillevi, {
      text: 'Vad vet du om detta?',
      chips: [{ kind: 'thread', ref: 'thread:' + card.id, label: card.title }],
    });
    expect(prompts.join(' ')).toContain('som du inte får läsa');
    expect(prompts.join(' ')).not.toContain('efter lunch');
  });

  test('set off by a connection: a new work item of it, not an old one, not another connection’s, and not again within the hour', async () => {
    const w = await world();
    await w.pushed('finance', plus(T0, -HOUR));
    const task = await w.own.task(hillevi, { text: 'Säg till om nya fakturor', on: 'finance' }, w.by);
    w.here.set('hillevi', T0);
    // The old item and another connection's new one set nothing off.
    await w.pushed('hr', plus(T0, 5 * MINUTE));
    w.at(plus(T0, 6 * MINUTE));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toEqual([]);
    expect(w.store.jobs).toEqual([]);
    // A new one of the connection does.
    const arrived = plus(T0, 10 * MINUTE);
    await w.pushed('finance', arrived);
    const asked = plus(T0, 11 * MINUTE);
    w.at(asked);
    w.here.set('hillevi', asked);
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.due',
        subject: 'assistant-task:' + task.id,
        at: asked,
        details: { owner: 'hillevi', reason: 'signal', connector: 'finance' },
      },
    ]);
    expect(await w.store.readTask(task.id)).toMatchObject({ pendingSince: asked, seenAt: arrived });
    expect(w.store.jobs.map(j => j.kind)).toEqual(['assistant-task-run']);
    expect(await w.own.run(task.id)).toBe('ran');
    const [item] = w.items();
    expect(item!.trigger.reason).toBe(
      'Du bad Fråga AI göra det här lör 12 dec 09:00 · när något nytt kommer från Ekonomisystemet',
    );
    // Still active: a connection's task is never done by running.
    expect(await w.store.readTask(task.id)).toMatchObject({ state: 'active', pendingSince: null });
    // Another new item within the hour since it ran: not set off yet.
    await w.pushed('finance', plus(T0, 20 * MINUTE));
    w.at(plus(T0, 21 * MINUTE));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toHaveLength(1);
    // Past the hour: it is, by the item it had not seen.
    w.at(plus(asked, HOUR + MINUTE));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toHaveLength(2);
    expect(await w.store.readTask(task.id)).toMatchObject({ pendingSince: w.now(), seenAt: plus(T0, 20 * MINUTE) });
    // Asked again: no item newer than the one it saw, nothing set off twice.
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toHaveLength(2);
    w.noText('Säg till om nya fakturor');
  });

  test('a reminder before the next visit preserves an unseen source signal without setting the task off twice', async () => {
    const w = await world();
    const task = await w.own.task(hillevi, { text: 'Säg till om nya fakturor', on: 'finance' }, w.by);
    const raised = plus(T0, MINUTE);
    w.at(raised);
    await w.pushed('finance', raised);
    const card = w.store.dump().find(r => r.thread.connector === 'finance')!.thread;
    const reminders = reminderUsecases({
      store: w.store,
      clock: () => new Date(w.now()),
      authorized: async () => true,
    });
    const { fireAt } = await reminders.remind(hillevi, card.id, 60);
    w.at(fireAt);
    expect(await reminders.fire('reminder:' + card.id, 1)).toBe('surfaced');

    w.here.set(hillevi.id, w.now());
    await w.own.present(hillevi);
    expect(await w.store.readTask(task.id)).toMatchObject({ pendingSince: fireAt, seenAt: raised });
    expect(await w.own.run(task.id)).toBe('ran');
    // Past the one-hour limit, a second signal would set it off again.
    w.at(plus(fireAt, HOUR + MINUTE));
    w.here.set(hillevi.id, w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toHaveLength(1);
  });

  test('set off by a connection: an item made before the task was set, which its source raises again, sets it off once', async () => {
    const w = await world();
    // An item of the connection the person had, and had put away, before the task was set.
    const made = plus(T0, -DAY);
    const item = draft('hillevi', {
      connector: 'finance',
      state: 'handled',
      createdAt: made,
      updatedAt: made,
      trigger: { reason: 'Två fakturor väntar', source: 'Ekonomisystemet', at: made, sourceRaisedAt: made },
    });
    await w.store.transaction(tx => tx.insertThread(item));
    const text = 'När det kommer något nytt från Ekonomisystemet: sammanfatta det åt mig';
    const task = await w.own.task(hillevi, { text, on: 'finance' }, w.by);
    w.at(plus(T0, 5 * MINUTE));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toEqual([]);
    // The source changes the item, written as the refresh writes a material change: open again, its trigger moved to
    // the change. It was made a day before the task, and it is raised after it.
    const raised = plus(T0, 10 * MINUTE);
    await w.store.transaction(tx =>
      tx.updateThread(item.id, {
        state: 'open',
        handledAt: null,
        snoozedUntil: null,
        summary: 'Tre fakturor väntar.',
        trigger: {
          reason: 'Källan har ändrat uppgiften. Tre fakturor väntar',
          source: 'Ekonomisystemet',
          at: raised,
          sourceRaisedAt: raised,
        },
        updatedAt: raised,
      }),
    );
    const asked = plus(T0, 11 * MINUTE);
    w.at(asked);
    w.here.set('hillevi', asked);
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.due',
        subject: 'assistant-task:' + task.id,
        at: asked,
        details: { owner: 'hillevi', reason: 'signal', connector: 'finance' },
      },
    ]);
    expect(await w.store.readTask(task.id)).toMatchObject({ pendingSince: asked, seenAt: raised });
    expect(w.store.jobs.map(j => j.kind)).toEqual(['assistant-task-run']);
    // Asked again while it waits, carried out, and asked past the hour: the one raising set it off once.
    await w.own.present(hillevi);
    expect(await w.own.run(task.id)).toBe('ran');
    expect(w.audit('assistant.task.ran')).toHaveLength(1);
    w.at(plus(asked, HOUR + MINUTE));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(w.audit('assistant.task.due')).toHaveLength(1);
    expect(await w.store.readTask(task.id)).toMatchObject({ pendingSince: null, seenAt: raised });
    w.noText(text);
  });

  test('a person with no standing task is looked at with one read, and nothing is written', async () => {
    const w = await world();
    let reads = 0;
    const activeTasks = w.store.activeTasks.bind(w.store);
    w.store.activeTasks = async (...args) => {
      reads++;
      return activeTasks(...args);
    };
    await w.own.present(hassan);
    expect(reads).toBe(1);
    expect(w.store.audit).toEqual([]);
    expect(w.store.jobs).toEqual([]);
  });

  test('an answer that fails or does not come in time brings the line that says so, and the run is not tried again', async () => {
    const w = await world();
    w.here.set('hillevi', T0);
    w.answer(async () => {
      throw new Error('model down');
    });
    const failing = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt: plus(T0, HOUR) });
    w.at(plus(T0, HOUR));
    w.here.set('hillevi', w.now());
    expect(await w.own.due(failing.id, 1)).toBe('failed');
    const [item] = w.items();
    expect(item!.messages.map(m => [m.body, m.meta])).toEqual([[TASK_FAILED_LINE, undefined]]);
    expect(TASK_FAILED_LINE).toBe('Fråga AI kunde inte göra uppdraget den här gången.');
    expect(w.audit('assistant.task.failed')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.failed',
        subject: 'assistant-task:' + failing.id,
        at: w.now(),
        details: { owner: 'hillevi', reason: 'error', thread: item!.id },
      },
    ]);
    expect(await w.store.readTask(failing.id)).toMatchObject({
      state: 'done',
      lastOutcome: 'failed',
      lastConversationId: null,
      pendingSince: null,
    });
    expect(await w.own.run(failing.id)).toBe('skipped');
    // An answer that does not come before its deadline: failed, by timeout.
    w.answer(() => new Promise<TaskAnswer>(() => undefined));
    w.timeOut();
    const slow = await w.own.task(hillevi, { text: 'Läs inkorgen', on: 'finance' });
    await w.pushed('finance', plus(w.now(), 1000));
    w.at(plus(w.now(), 2000));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(await w.own.run(slow.id)).toBe('failed');
    expect(w.audit('assistant.task.failed')[1]!.details).toMatchObject({ owner: 'hillevi', reason: 'timeout' });
    expect(await w.store.readTask(slow.id)).toMatchObject({ state: 'active', lastOutcome: 'failed' });
  });

  test('a deadline stops the turn and a late answer cannot replace the failure', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Läs inkorgen', dueAt });
    w.at(dueAt);
    w.here.set('hillevi', dueAt);
    let finish!: (answer: TaskAnswer) => void;
    const late = new Promise<TaskAnswer>(resolve => {
      finish = resolve;
    });
    let stopped = false;
    w.answer(signal => {
      signal.addEventListener('abort', () => {
        stopped = true;
      });
      return late;
    });
    w.timeOut();
    expect(await w.own.due(task.id, 1)).toBe('failed');
    expect(stopped).toBe(true);
    finish({ conversation: 'conversation-1', body: ANSWER, meta: META });
    await late;
    expect(await w.own.run(task.id)).toBe('skipped');
    expect(w.items().flatMap(item => item.messages.map(m => m.body))).toEqual([TASK_FAILED_LINE]);
    expect(w.audit('assistant.task.failed').map(row => row.details?.reason)).toEqual(['timeout']);
    expect(w.audit('assistant.task.ran')).toEqual([]);
    expect(await w.store.readTask(task.id)).toMatchObject({ lastOutcome: 'failed', lastConversationId: null });
  });

  test('loss of presence while answering defers delivery until the person returns under the same run key', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt });
    w.at(dueAt);
    w.here.set(hillevi.id, dueAt);
    w.answer(async () => {
      w.here.delete(hillevi.id);
      return { conversation: 'conversation-1', body: ANSWER, meta: META };
    });
    expect(await w.own.due(task.id, 1)).toBe('waiting');
    expect(w.items()).toEqual([]);
    w.here.set(hillevi.id, 'invalid');
    expect(await w.own.run(task.id)).toBe('waiting');
    expect(w.asked).toHaveLength(1);
    expect(w.audit('assistant.task.waiting')).toHaveLength(1);
    w.here.set(hillevi.id, dueAt);
    w.answer(async () => ({ conversation: 'conversation-1', body: ANSWER, meta: META }));
    expect(await w.own.run(task.id)).toBe('ran');
    expect(w.asked.map(a => a.key)).toEqual([w.asked[0]!.key, w.asked[0]!.key]);
    expect(w.items()).toHaveLength(1);
  });

  test('revocation while answering blocks the run without publishing the result', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt });
    w.at(dueAt);
    w.here.set(hillevi.id, dueAt);
    w.answer(async () => {
      w.reached.delete(hillevi.id);
      return { conversation: 'conversation-1', body: ANSWER, meta: META };
    });
    expect(await w.own.due(task.id, 1)).toBe('blocked');
    expect(w.items()).toEqual([]);
    expect(w.audit('assistant.task.ran')).toHaveLength(0);
    expect(await w.own.run(task.id)).toBe('skipped');
  });

  test('nothing answers: the task fails as unavailable', async () => {
    let n = 0;
    const store = memoryThreadStore();
    const own = ownUsecases({
      store,
      clock: () => new Date(plus(T0, HOUR)),
      ids: () => `id-${++n}`,
      reaches: async () => true,
      presence: async id => ({ lastActiveAt: plus(T0, HOUR), persona: persona(id) }),
    });
    const now = { at: T0 };
    const early = ownUsecases({ store, clock: () => new Date(now.at), ids: () => `early-${++n}` });
    const task = await early.task(hillevi, { text: 'Sammanfatta', dueAt: plus(T0, HOUR) });
    expect(await own.due(task.id, 1)).toBe('failed');
    expect(store.audit.find(a => a.action === 'assistant.task.failed')!.details).toMatchObject({
      reason: 'unavailable',
    });
  });

  test('a person Clew no longer reaches gets nothing: the task is blocked and says why, and nothing is asked', async () => {
    const w = await world();
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt: plus(T0, HOUR), every: 'week' });
    w.reached.delete('hillevi');
    w.here.set('hillevi', plus(T0, HOUR));
    w.at(plus(T0, HOUR));
    expect(await w.own.due(task.id, 1)).toBe('blocked');
    expect(w.asked).toEqual([]);
    expect(w.items()).toEqual([]);
    expect(w.audit('assistant.task.blocked')).toEqual([
      {
        actor: 'assistant:task',
        action: 'assistant.task.blocked',
        subject: 'assistant-task:' + task.id,
        at: plus(T0, HOUR),
        details: { owner: 'hillevi', reason: 'authority-revoked' },
      },
    ]);
    expect(await w.store.readTask(task.id)).toMatchObject({ state: 'blocked', pendingSince: null });
    expect((await w.own.list(hillevi)).tasks).toEqual([]);
    // Its next generation's job finds it blocked and does nothing.
    w.at(plus(T0, 8 * DAY));
    expect(await w.own.due(task.id, 2)).toBe('skipped');
  });

  test('taken away, its job and its run do nothing; a reminder and a standing task are each taken away only as what they are', async () => {
    const w = await world();
    const dueAt = plus(T0, HOUR);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt }, w.by);
    const reminder = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt }, w.by);
    expect(await w.own.removeReminder(hillevi, task.id)).toBeUndefined();
    expect(await w.own.removeTask(hillevi, reminder.id)).toBeUndefined();
    expect(await w.own.removeTask(hassan, task.id)).toBeUndefined();
    expect(await w.own.removeTask(hillevi, task.id, w.by)).toMatchObject({ id: task.id, state: 'cancelled' });
    expect(w.audit('assistant.task.removed')).toEqual([
      {
        actor: 'assistant:turn',
        action: 'assistant.task.removed',
        subject: 'assistant-task:' + task.id,
        at: T0,
        details: { owner: 'hillevi', by: 'assistant', conversation: 'conversation-1', model: 'model-a' },
      },
    ]);
    expect(await w.own.removeTask(hillevi, task.id)).toBeUndefined();
    w.at(dueAt);
    w.here.set('hillevi', dueAt);
    expect(await w.own.due(task.id, 1)).toBe('skipped');
    expect(await w.own.run(task.id)).toBe('skipped');
    expect(w.asked).toEqual([]);
    // A pending run taken away before its job: the job finds nothing to run.
    const signalled = await w.own.task(hillevi, { text: 'Säg till om fakturor', on: 'finance' });
    await w.pushed('finance', plus(dueAt, 1000));
    w.at(plus(dueAt, 2000));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    expect(await w.store.readTask(signalled.id)).toMatchObject({ pendingSince: w.now() });
    await w.own.removeTask(hillevi, signalled.id);
    expect(await w.own.run(signalled.id)).toBe('skipped');
    expect(w.asked).toEqual([]);
    expect(w.items()).toEqual([]);
  });

  test('the scheduler runs a standing task’s run job, and a due job of either kind reaches its own use case', async () => {
    const w = await world();
    const task = await w.own.task(hillevi, { text: 'Läs inkorgen', on: 'finance' });
    await w.pushed('finance', plus(T0, 1000));
    w.at(plus(T0, 2000));
    w.here.set('hillevi', w.now());
    await w.own.present(hillevi);
    const scheduler = createScheduler({
      jobs: Object.assign(memoryJobTable(), { takeOver: async () => [] }) as never,
      clock: () => new Date(w.now()),
      signIns: { removeExpired: async () => undefined },
      log: () => undefined,
      people: { granted: async () => [], personaFor: async () => undefined },
      threads: { ensureThreads: async () => undefined, closeReceiptWindow: async () => undefined },
      calendar: { closeUndoWindow: async () => undefined },
      own: w.own,
    });
    const [job] = w.store.jobs;
    await scheduler.run({ id: job!.id, kind: job!.kind, payload: job!.payload ?? {} });
    expect(w.audit('assistant.task.ran')).toHaveLength(1);
    expect(w.items()).toHaveLength(1);
    // A run job without its task's id changes nothing.
    await scheduler.run({ id: 'assistant-task-run:x', kind: 'assistant-task-run', payload: {} });
    expect(w.audit('assistant.task.ran')).toHaveLength(1);
    expect(task.id).toBe('id-1');
  });
});

describe('the person’s memory switch (D176 item 9)', () => {
  test('switched off, the assistant keeps no new note and says where to switch it on; the notes kept stay', async () => {
    const w = await world();
    const kept = await w.own.note(hillevi, { text: 'Gillar te' }, w.by);
    expect(await w.own.setMemory(hillevi, false)).toEqual({ on: false });
    expect(w.audit('assistant.memory.set')).toEqual([
      {
        actor: 'person:hillevi',
        action: 'assistant.memory.set',
        subject: 'person:hillevi',
        at: T0,
        details: { on: false },
      },
    ]);
    await expect(w.own.note(hillevi, { text: 'Föredrar morgnar' }, w.by)).rejects.toThrow(
      'Minnet är avstängt. Slå på det under Min AI › Minne för att spara nya anteckningar.',
    );
    const listed = await w.own.list(hillevi);
    expect(listed.memory).toEqual({ on: false });
    expect(listed.notes.map(n => n.id)).toEqual([kept.id]);
    // Another person's is theirs: on.
    expect((await w.own.list(hassan)).memory).toEqual({ on: true });
    await w.own.note(hassan, { text: 'Gillar kaffe' });
    // The same choice again writes nothing.
    await w.own.setMemory(hillevi, false);
    expect(w.audit('assistant.memory.set')).toHaveLength(1);
    expect(await w.own.setMemory(hillevi, true)).toEqual({ on: true });
    await w.own.note(hillevi, { text: 'Föredrar morgnar' }, w.by);
    expect(w.audit('assistant.memory.set').map(a => a.details)).toEqual([{ on: false }, { on: true }]);
    expect(w.audit('assistant.note.added')).toHaveLength(3);
  });

  test('an erasure takes the person’s standing tasks and memory switch with their reminders and notes', async () => {
    const w = await world();
    await w.own.task(hillevi, { text: 'Läs inkorgen', on: 'finance' });
    await w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR) });
    await w.own.setMemory(hillevi, false);
    expect(await w.own.erasePerson('operator:cli', 'hillevi')).toEqual({ tasks: 2, notes: 0, memory: 1 });
    expect(w.audit('assistant.person_erased')).toEqual([
      {
        actor: 'operator:cli',
        action: 'assistant.person_erased',
        subject: 'person:hillevi',
        at: T0,
        details: { tasks: 2, notes: 0, memory: 1 },
      },
    ]);
    expect(await w.own.list(hillevi)).toEqual({ reminders: [], tasks: [], notes: [], memory: { on: true } });
  });
});
