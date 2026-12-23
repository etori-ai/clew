import { describe, expect, test } from 'bun:test';
import {
  ASSISTANT_ACTIVITY_PAGE,
  AssistantActivityPageSchema,
  checkContract,
  type AuthenticatedContext,
} from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { activityItem } from '../../apps/server/src/threads/domain';
import { draft } from '../store-contract';

/**
 * What the assistant did for a person (D176 items 8 and 9), read back from the audit on the memory store: the rows of its
 * three actors that name the person as `owner`, the newest first, a page at a time; never what the person did by their
 * own hand, never another person's, never a step that only repeats another. An audit row holds no text, so a row's
 * text is the task's or the note's while the person still has it; a work item is named only while the person may read
 * it now, a conversation only while it is theirs, and an action by the rule it was carried out under.
 */
const T0 = '2026-12-12T08:00:00.000Z';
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
const HOUR = 3_600_000;

async function world() {
  let now = Date.parse(T0),
    n = 0;
  const store = memoryThreadStore();
  // The work items the person may read now; one taken out of here is one they no longer may.
  const readable = new Set<string>();
  const executions = new Map<string, { personId: string; threadId: string }>();
  const own = ownUsecases({
    store,
    clock: () => new Date(now),
    ids: () => `id-${++n}`,
    reaches: async () => true,
    presence: async id => ({ lastActiveAt: new Date(now).toISOString(), persona: persona(id) }),
    answer: async () => ({ conversation: 'conversation-1', body: 'Klart.' }),
    sources: async () => ['finance'],
    system: c => (c === 'finance' ? 'Ekonomisystemet' : c),
    item: async (p, id) => {
      const thread = readable.has(id) ? await store.readThread(p.id, id) : undefined;
      return thread ? { id: thread.id, title: thread.title } : undefined;
    },
    actionItem: async (personId, id) => {
      const e = executions.get(id);
      return e?.personId === personId ? e.threadId : undefined;
    },
    rule: (connector, capability) =>
      connector === 'finance' && capability === 'finance.approve'
        ? { system: 'Ekonomisystemet', action: 'Attestera' }
        : undefined,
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
  const invoices = draft('hillevi', { id: 'invoices-1', title: 'Attestera 3 fakturor' });
  await store.transaction(async tx => {
    await tx.insertThread(conversation);
    await tx.insertThread(invoices);
  });
  readable.add(invoices.id);
  return {
    store,
    own,
    readable,
    executions,
    by: { conversation: conversation.id, model: 'model-a' },
    at: (iso: string) => {
      now = Date.parse(iso);
    },
    now: () => new Date(now).toISOString(),
    /** The row the execution ledger writes for a decision the server made under a rule (`execution.approved`). */
    approved: (execution: string, owner = 'hillevi', conversationId = 'conversation-1') =>
      store.transaction(tx =>
        tx.writeAudit({
          actor: 'assistant:turn',
          action: 'execution.approved',
          subject: 'execution:' + execution,
          at: new Date(now).toISOString(),
          details: {
            connector: 'finance',
            operation: 'finance.approve',
            digest: 'd',
            compensates: null,
            by: { assistant: true, rule: 'finance/finance.approve', conversation: conversationId },
            owner,
          },
        }),
      ),
  };
}

describe('what the assistant did for the person (D176 items 8 and 9)', () => {
  test('each kind, with its text, its work item, its conversation and its rule, the newest first', async () => {
    const w = await world();
    const step = (minutes: number) => w.at(plus(T0, minutes * 60_000));
    const reminder = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR) }, w.by);
    step(1);
    const note = await w.own.note(hillevi, { text: 'Gillar te' }, w.by);
    step(2);
    const task = await w.own.task(hillevi, { text: 'Sammanfatta veckan', dueAt: plus(T0, 2 * HOUR) }, w.by);
    step(3);
    w.executions.set('e-1', { personId: 'hillevi', threadId: 'invoices-1' });
    await w.approved('e-1');
    step(4);
    const gone = await w.own.note(hillevi, { text: 'Föredrar morgnar' }, w.by);
    await w.own.removeNote(hillevi, gone.id, w.by);
    // The reminder comes; the task is carried out; what each brought is the person's to read.
    w.at(plus(T0, HOUR));
    await w.own.due(reminder.id, 1);
    w.at(plus(T0, 2 * HOUR));
    await w.own.due(task.id, 1);
    const [reminded, ran] = w.store
      .dump()
      .filter(r => r.thread.connector === 'assistant')
      .map(r => r.thread);
    w.readable.add(reminded!.id);
    w.readable.add(ran!.id);
    const page = await w.own.activity(hillevi);
    expect(checkContract(AssistantActivityPageSchema, page)).toBe(true);
    const ids = page.items.map(i => i.id);
    expect(page.items.map(({ id: _id, ...rest }) => rest)).toEqual([
      {
        at: plus(T0, 2 * HOUR),
        kind: 'task-ran',
        text: 'Sammanfatta veckan',
        thread: { id: ran!.id, title: 'Sammanfatta veckan' },
        conversation: 'conversation-1',
      },
      { at: plus(T0, HOUR), kind: 'reminder-came', text: 'Ring Bo', thread: { id: reminded!.id, title: 'Ring Bo' } },
      // A note taken away keeps no text anywhere: its rows say only that it was.
      { at: plus(T0, 4 * 60_000), kind: 'note-removed', conversation: 'conversation-1' },
      { at: plus(T0, 4 * 60_000), kind: 'note-added', conversation: 'conversation-1' },
      {
        at: plus(T0, 3 * 60_000),
        kind: 'action',
        thread: { id: 'invoices-1', title: 'Attestera 3 fakturor' },
        rule: { system: 'Ekonomisystemet', action: 'Attestera' },
        conversation: 'conversation-1',
      },
      { at: plus(T0, 2 * 60_000), kind: 'task-set', text: 'Sammanfatta veckan', conversation: 'conversation-1' },
      { at: plus(T0, 60_000), kind: 'note-added', text: 'Gillar te', conversation: 'conversation-1' },
      { at: T0, kind: 'reminder-set', text: 'Ring Bo', conversation: 'conversation-1' },
    ]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(page.next).toBeUndefined();
    // The steps that only repeat another are left out: the item the reminder and the task brought, the task set off.
    const actions = w.store.audit.map(a => a.action);
    expect(actions).toEqual(expect.arrayContaining(['thread.pushed', 'assistant.task.due']));
    expect(note.id).toBe('id-2');
  });

  test('a work item the person no longer may read, a conversation no longer theirs and an action of another’s are not named', async () => {
    const w = await world();
    w.executions.set('e-1', { personId: 'hassan', threadId: 'invoices-1' });
    await w.approved('e-1');
    // A conversation that is not the person's, and a rule the registry no longer holds.
    await w.store.transaction(tx =>
      tx.writeAudit({
        actor: 'assistant:turn',
        action: 'execution.approved',
        subject: 'execution:e-2',
        at: plus(T0, 1000),
        details: {
          connector: 'finance',
          operation: 'finance.gone',
          by: { assistant: true, conversation: 'conversation-of-hassan' },
          owner: 'hillevi',
        },
      }),
    );
    w.executions.set('e-2', { personId: 'hillevi', threadId: 'invoices-1' });
    w.readable.delete('invoices-1');
    const page = await w.own.activity(hillevi);
    expect(page.items.map(({ id: _id, ...rest }) => rest)).toEqual([
      { at: plus(T0, 1000), kind: 'action' },
      {
        at: T0,
        kind: 'action',
        rule: { system: 'Ekonomisystemet', action: 'Attestera' },
        conversation: 'conversation-1',
      },
    ]);
  });

  test('only the assistant’s rows about the person: not the person’s own hand, not another person’s', async () => {
    const w = await world();
    const reminder = await w.own.remind(hillevi, { text: 'Ring Bo', dueAt: plus(T0, HOUR) });
    await w.own.removeReminder(hillevi, reminder.id);
    await w.own.setMemory(hillevi, false);
    await w.own.note(hassan, { text: 'Gillar kaffe' }, { conversation: 'nowhere' });
    expect((await w.own.activity(hillevi)).items).toEqual([]);
    expect((await w.own.activity(hassan)).items.map(i => [i.kind, i.text])).toEqual([['note-added', 'Gillar kaffe']]);
  });

  test('a page at a time by an opaque cursor that reaches every row once; a cursor the server did not write is refused', async () => {
    const w = await world();
    const total = ASSISTANT_ACTIVITY_PAGE + 5;
    // Rows of the same instant and of later ones: the order is by time, then by the row's place in the log.
    for (let i = 0; i < total; i++) {
      w.at(plus(T0, Math.floor(i / 2) * 1000));
      await w.store.transaction(tx =>
        tx.writeAudit({
          actor: 'assistant:turn',
          action: 'assistant.note.added',
          subject: `assistant-note:n-${i}`,
          at: w.now(),
          details: { owner: 'hillevi', by: 'assistant' },
        }),
      );
    }
    const first = await w.own.activity(hillevi);
    expect(first.items).toHaveLength(ASSISTANT_ACTIVITY_PAGE);
    expect(first.next).toEqual(expect.any(String));
    const second = await w.own.activity(hillevi, first.next);
    expect(second.items).toHaveLength(5);
    expect(second.next).toBeUndefined();
    const ids = [...first.items, ...second.items].map(i => Number(i.id));
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(new Set(ids).size).toBe(total);
    for (const after of ['garbage', `${T0}~abc`, `${T0}~1.5`, '2026-02-30T00:00:00.000Z~1', ''])
      await expect(w.own.activity(hillevi, after)).rejects.toThrow('Ogiltig förfrågan.');
  });

  test('the mapping is pure: an actor not the assistant’s or an action that is no activity is no row', () => {
    const joined = {
      texts: new Map([['task:t', 'Sammanfatta']]),
      threads: new Map(),
      conversations: new Set<string>(),
      items: new Map(),
      rules: new Map(),
    };
    const row = (actor: string, action: string) => ({
      id: '1',
      actor,
      action,
      subject: 'assistant-task:t',
      at: T0,
      details: { owner: 'hillevi' },
    });
    expect(activityItem(row('assistant:task', 'assistant.task.waiting'), joined)).toEqual({
      id: '1',
      at: T0,
      kind: 'task-waiting',
      text: 'Sammanfatta',
    });
    expect(activityItem(row('assistant:task', 'assistant.task.blocked'), joined)?.kind).toBe('task-blocked');
    expect(activityItem(row('assistant:task', 'assistant.task.failed'), joined)?.kind).toBe('task-failed');
    expect(activityItem(row('assistant:reminder', 'assistant.reminder.blocked'), joined)?.kind).toBe(
      'reminder-blocked',
    );
    expect(activityItem(row('assistant:turn', 'assistant.task.removed'), joined)?.kind).toBe('task-removed');
    expect(activityItem(row('assistant:turn', 'assistant.reminder.removed'), joined)?.kind).toBe('reminder-removed');
    expect(activityItem(row('person:hillevi', 'assistant.task.set'), joined)).toBeUndefined();
    expect(activityItem(row('assistant:task', 'assistant.task.due'), joined)).toBeUndefined();
    expect(activityItem(row('assistant:reminder', 'thread.pushed'), joined)).toBeUndefined();
    expect(activityItem(row('assistant:reminder', 'thread.reminded'), joined)).toBeUndefined();
  });
});
