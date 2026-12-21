import { describe, expect, test } from 'bun:test';
import type { ExecutionSummary, OpenThing, Subject, Thread } from '../packages/contracts/src/index';
import type {
  AssistantNoteRow,
  AssistantTaskRow,
  AuditEntry,
  ConversationCursor,
  NewThread,
  RecordDraftSent,
  ThreadStore,
  TimerIntent,
  WorkflowStart,
} from '../apps/server/src/threads/model';
import { cursorOf, reminderStart, reminderWorkflowId } from '../apps/server/src/threads/domain';

/**
 * The store contract (D25): one suite, two adapters. `tests/unit/memory-store.test.ts` runs it against the memory
 * adapter, `tests/db/postgres-store.test.ts` against Postgres. Whatever the unit tests learn from the memory store
 * must therefore hold in production, and this file is the only slow test the stream has.
 */
export interface StoreHarness {
  store: ThreadStore;
  /** Two people who both exist for the adapter (the Postgres one needs rows for them). */
  people: [string, string];
  auditFor(subject: string): Promise<AuditEntry[]>;
  hasJob(id: string): Promise<boolean>;
  /** The workflow starts committed under ids with this prefix (D86): the memory adapter's list, the engine's queue rows in Postgres. */
  enqueued(prefix: string): Promise<WorkflowStart[]>;
  /** The workflow ids whose wait a committed transaction ended, in order. */
  cancelled(): Promise<string[]>;
  /** The deliveries admitted for a person (D47), in any order. */
  admitted(personId: string): Promise<Array<{ id: string; threadId: string; kind: string; dueAt: string }>>;
  /** The person's attention day at `at`: how many automatic cards it has taken, and until when the next wait. */
  day(personId: string, at: string): Promise<{ used: number; bundledUntil: string | null }>;
}
const T0 = '2026-11-04T06:00:00.000Z';
/** What a task holds of its runs before any: a reminder's always, a standing task's until it is set off. */
const UNSET = {
  pendingSince: null,
  waitingSince: null,
  seenAt: null,
  lastAt: null,
  lastOutcome: null,
  lastConversationId: null,
} as const;
const plus = (iso: string, ms: number) => new Date(Date.parse(iso) + ms).toISOString();
const unique = () => Math.random().toString(36).slice(2, 10);
export const draft = (personId: string, overrides: Partial<NewThread> = {}): NewThread => {
  const id = overrides.id ?? `t-${unique()}`;
  return {
    id,
    personId,
    kind: 'pushed',
    topic: `topic-${unique()}`,
    title: 'Attestera 3 fakturor',
    state: 'open',
    week: null,
    connector: 'finance',
    sourceAuthorization: 'v1',
    area: 'budget',
    summary: 'Tre fakturor väntar.',
    items: [{ ref: 'finance:inv:1', label: 'Skolgrossisten', detail: '6451', selectable: true, selected: true }],
    actions: [
      {
        id: 'approve',
        label: 'Attestera valda',
        capability: 'finance.approve',
        kind: 'execute',
        role: 'primary',
        usesItems: true,
      },
    ],
    waitingOn: null,
    deadline: '2026-11-05',
    trigger: { reason: 'Den första förfaller 5 nov', source: 'Ekonomisystemet', at: T0 },
    createdAt: T0,
    updatedAt: T0,
    ...overrides,
  };
};

export function storeContract(name: string, make: () => Promise<StoreHarness>) {
  describe(`${name} store`, () => {
    test('only one caller reserves a handover key, across people and retries', async () => {
      const {
        store,
        people: [first, second],
      } = await make();
      const key = 'handover-' + unique();
      const claims = await Promise.all([store.claimHandover(key, first), store.claimHandover(key, second)]);
      expect(claims.sort()).toEqual([false, true]);
      expect(await store.claimHandover(key, first)).toBe(false);
      expect(await store.turnWritten(key)).toBeUndefined();
    });
    test('a changed action advances the decision revision even at the same clock instant', async () => {
      const {
        store,
        people: [person],
      } = await make();
      const t = draft(person);
      await store.transaction(tx => tx.insertThread(t));
      const actions = t.actions.map(a => ({ ...a, input: { amount: 300 } }));
      await store.transaction(tx => tx.updateThread(t.id, { actions, updatedAt: t.updatedAt }));
      await store.transaction(tx => tx.updateThread(t.id, { actions, updatedAt: t.updatedAt }));
      expect(await store.readThread(person, t.id)).toMatchObject({ decisionRevision: 1, updatedAt: t.updatedAt });
    });
    test('the hand-over offer and who holds it are part of the decision shown', async () => {
      const {
        store,
        people: [person],
      } = await make();
      const t = draft(person);
      await store.transaction(tx => tx.insertThread(t));
      const offer = { label: 'Jag har bett min chef', waitingOn: 'din chef' };
      await store.transaction(tx => tx.updateThread(t.id, { handOn: offer }));
      await store.transaction(tx => tx.updateThread(t.id, { handOn: offer }));
      expect((await store.readThread(person, t.id))?.decisionRevision).toBe(1);
      await store.transaction(tx => tx.updateThread(t.id, { handedOn: { to: 'din chef', at: T0 } }));
      await store.transaction(tx => tx.updateThread(t.id, { handedOn: null }));
      expect((await store.readThread(person, t.id))?.decisionRevision).toBe(3);
    });
    test('timer generations, cancellation and audit share the thread transaction', async () => {
      const {
        store,
        people: [a],
        auditFor,
      } = await make();
      const t = draft(a),
        id = `reminder:${t.id}`;
      await store.transaction(tx => tx.insertThread(t));
      const input = {
        id,
        personId: a,
        threadId: t.id,
        kind: 'reminder' as const,
        unitId: 'unit',
        authorizationVersion: 'v1',
        dueAt: plus(T0, 60_000),
        requestedAt: T0,
      };
      await expect(
        store.transaction(async tx => {
          await tx.lockThread(a, t.id);
          await tx.scheduleTimer(input);
          await tx.writeAudit({ actor: a, action: 'timer.set', subject: `thread:${t.id}`, at: T0 });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await store.readTimer(id)).toBeUndefined();
      expect(await auditFor(`thread:${t.id}`)).toEqual([]);
      await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        expect((await tx.scheduleTimer(input)).generation).toBe(1);
        expect((await tx.scheduleTimer({ ...input, dueAt: plus(T0, 120_000) })).generation).toBe(2);
        expect(await tx.cancelTimer(id, T0, 1)).toBe(false);
      });
      expect(await store.readTimer(id)).toMatchObject({ state: 'active', generation: 2, dueAt: plus(T0, 120_000) });
      await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        expect(await tx.cancelTimer(id, T0, 2)).toBe(true);
      });
      expect(await store.readTimer(id)).toMatchObject({ state: 'cancelled', generation: 2 });
    });
    test('a workflow start commits with its timer and rolls back with it; an ended wait is cancelled after the commit', async () => {
      const {
        store,
        people: [a],
        enqueued,
        cancelled,
      } = await make();
      const t = draft(a),
        id = `reminder:${t.id}`;
      await store.transaction(tx => tx.insertThread(t));
      const input = {
        id,
        personId: a,
        threadId: t.id,
        kind: 'reminder' as const,
        unitId: 'unit',
        authorizationVersion: 'v1',
        dueAt: plus(T0, 60_000),
        requestedAt: T0,
      };
      await expect(
        store.transaction(async tx => {
          await tx.lockThread(a, t.id);
          const timer = await tx.scheduleTimer(input);
          await tx.enqueue(reminderStart(timer));
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await enqueued(id)).toEqual([]);
      expect(await cancelled()).toEqual([]);
      const first = await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        const timer = await tx.scheduleTimer(input);
        await tx.enqueue(reminderStart(timer));
        await tx.enqueue(reminderStart(timer));
        return timer;
      });
      expect(await enqueued(id)).toEqual([
        { workflow: 'durableReminder', id: `${id}:v2:1`, input: { id, generation: 1, dueAt: input.dueAt } },
      ]);
      // The start commits with the row, so the timer is scheduled as soon as it exists.
      expect((await store.readThread(a, t.id))?.timers).toEqual([
        { kind: 'reminder', dueAt: input.dueAt, state: 'scheduled' },
      ]);
      // Replacing cancels the previous generation after the commit; cancelling ends the current one; a rolled-back cancel ends nothing.
      const second = await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        const timer = await tx.scheduleTimer({ ...input, dueAt: plus(T0, 120_000) });
        await tx.enqueue(reminderStart(timer));
        return timer;
      });
      expect(await cancelled()).toEqual([reminderWorkflowId(first)]);
      await expect(
        store.transaction(async tx => {
          await tx.lockThread(a, t.id);
          await tx.cancelTimer(id, plus(T0, 1000));
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await cancelled()).toEqual([reminderWorkflowId(first)]);
      await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        expect(await tx.cancelTimer(id, plus(T0, 1000))).toBe(true);
      });
      expect(await cancelled()).toEqual([reminderWorkflowId(first), reminderWorkflowId(second)]);
      expect((await enqueued(id)).map(s => s.id)).toEqual([`${id}:v2:1`, `${id}:v2:2`]);
    });
    test("a system timer (`obligation`, `due`) is stored and fenced like any timer, but only the person's own are listed on the thread (D96)", async () => {
      const {
        store,
        people: [a],
        enqueued,
        cancelled,
      } = await make();
      const t = draft(a);
      await store.transaction(tx => tx.insertThread(t));
      const timer = (kind: 'reminder' | 'obligation' | 'due', dueAt: string) => ({
        id: `${kind}:${t.id}`,
        personId: a,
        threadId: t.id,
        kind,
        unitId: 'unit',
        authorizationVersion: 'v1',
        dueAt,
        requestedAt: T0,
      });
      const due = await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        const scheduled = await tx.scheduleTimer(timer('due', plus(T0, 86400_000)));
        await tx.enqueue(reminderStart(scheduled));
        await tx.scheduleTimer(timer('obligation', plus(T0, 3600_000)));
        return scheduled;
      });
      expect(await store.readTimer(`due:${t.id}`)).toMatchObject({ kind: 'due', state: 'active', generation: 1 });
      expect(await enqueued(`due:${t.id}`)).toEqual([reminderStart(due)]);
      expect((await store.readThread(a, t.id))?.timers).toBeUndefined();
      expect((await store.listThreads(a, T0)).find(row => row.id === t.id)?.timers).toBeUndefined();
      await store.transaction(async tx => {
        await tx.lockThread(a, t.id);
        await tx.scheduleTimer(timer('reminder', plus(T0, 60_000)));
        // A new generation of the same slot replaces the old one's wait.
        expect((await tx.scheduleTimer(timer('due', plus(T0, 2 * 86400_000)))).generation).toBe(2);
      });
      expect((await store.readThread(a, t.id))?.timers).toEqual([
        { kind: 'reminder', dueAt: plus(T0, 60_000), state: 'scheduled' },
      ]);
      expect(await cancelled()).toEqual([reminderWorkflowId(due)]);
    });
    test('a thread and its source authority are read back as stored, only by its owner', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const t = draft(a);
      expect(await store.transaction(tx => tx.insertThread(t))).toBe(true);
      const read = await store.readThread(a, t.id);
      const { personId: _owner, ...expected } = t;
      expect(read).toEqual({
        ...expected,
        receipt: null,
        handledAt: null,
        remindedAt: null,
        snoozedUntil: null,
        messages: [],
        proposals: [],
      } satisfies Thread);
      expect(await store.readThread(b, t.id)).toBeUndefined();
      expect(await store.readThreadById(t.id)).toEqual(read);
    });
    test('the assistant a conversation was handed to is kept with it, patched whole, and absent on every other thread', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const handover = { assistant: 'kunskap:hr', name: 'HR-assistenten', source: 'Kunskapsbanken' };
      const plain = draft(a);
      const handed = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor', handover });
      await store.transaction(async tx => {
        await tx.insertThread(plain);
        await tx.insertThread(handed);
      });
      expect((await store.readThread(a, plain.id))!.handover).toBeUndefined();
      expect('handover' in (await store.readThread(a, plain.id))!).toBe(false);
      expect((await store.readThread(a, handed.id))!.handover).toEqual(handover);
      // The source's key for the conversation and where it continues arrive with the first answer.
      const continued = { ...handover, session: 's-1', link: 'https://kunskap.example/samtal/1' };
      await store.transaction(tx => tx.updateThread(handed.id, { handover: continued, updatedAt: plus(T0, 1000) }));
      expect((await store.readThread(a, handed.id))!.handover).toEqual(continued);
      expect((await store.readThreadById(handed.id))!.handover).toEqual(continued);
      // A patch that does not name it leaves it.
      await store.transaction(tx => tx.updateThread(handed.id, { summary: 'Svar', updatedAt: plus(T0, 2000) }));
      expect((await store.readThread(a, handed.id))!.handover).toEqual(continued);
    });
    test('a card’s offer to hand it on and the person’s having done so are kept, patched and taken off again (D139)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const handOn = { label: 'Jag har bett min chef', waitingOn: 'din chef' };
      const plain = draft(a);
      const offered = draft(a, { topic: 'offered', handOn });
      await store.transaction(async tx => {
        await tx.insertThread(plain);
        await tx.insertThread(offered);
      });
      const bare = (await store.readThread(a, plain.id))!;
      expect('handOn' in bare || 'handedOn' in bare).toBe(false);
      expect((await store.readThread(a, offered.id))!.handOn).toEqual(handOn);
      expect('handedOn' in (await store.readThread(a, offered.id))!).toBe(false);
      // The person says so: whom the card waits on since, and when, read back as written inside and outside the lock.
      const handedOn = { to: 'din chef', at: plus(T0, 1000) };
      await store.transaction(async tx => {
        await tx.updateThread(offered.id, { waitingOn: 'din chef', handedOn, updatedAt: plus(T0, 1000) });
        expect((await tx.lockThread(a, offered.id))!.handedOn).toEqual(handedOn);
      });
      expect(await store.readThread(a, offered.id)).toMatchObject({ waitingOn: 'din chef', handOn, handedOn });
      // A patch that names neither leaves both.
      await store.transaction(tx => tx.updateThread(offered.id, { summary: 'Ny', updatedAt: plus(T0, 2000) }));
      expect(await store.readThread(a, offered.id)).toMatchObject({ handOn, handedOn });
      // Null takes each off the card, and the thread reads as one that never had it.
      await store.transaction(tx =>
        tx.updateThread(offered.id, { waitingOn: null, handedOn: null, handOn: null, updatedAt: plus(T0, 3000) }),
      );
      const cleared = (await store.readThread(a, offered.id))!;
      expect('handOn' in cleared || 'handedOn' in cleared).toBe(false);
      // The source's offer can change and come back.
      const other = { label: 'Jag har skickat in det', waitingOn: 'lönekontoret' };
      await store.transaction(tx => tx.updateThread(offered.id, { handOn: other, updatedAt: plus(T0, 4000) }));
      expect((await store.readThread(a, offered.id))!.handOn).toEqual(other);
    });
    test('the page a conversation was asked beside is kept with it, patched to opened, and absent on every other thread (D141)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const askedBeside = { subject: 'tool:clew.requests', label: 'Mina beställningar', openedAt: null };
      const plain = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const beside = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor', askedBeside });
      await store.transaction(async tx => {
        await tx.insertThread(plain);
        await tx.insertThread(beside);
      });
      expect('askedBeside' in (await store.readThread(a, plain.id))!).toBe(false);
      expect((await store.readThread(a, beside.id))!.askedBeside).toEqual(askedBeside);
      expect((await store.listThreads(a, T0)).find(t => t.id === beside.id)!.askedBeside).toEqual(askedBeside);
      expect((await store.listThreads(a, T0)).find(t => t.id === plain.id)!.askedBeside).toBeUndefined();
      const opened = { ...askedBeside, openedAt: plus(T0, 1000) };
      await store.transaction(tx => tx.updateThread(beside.id, { askedBeside: opened }));
      expect((await store.readThread(a, beside.id))!.askedBeside).toEqual(opened);
      expect((await store.readThreadById(beside.id))!.askedBeside).toEqual(opened);
      expect((await store.transaction(tx => tx.lockThread(a, beside.id)))!.askedBeside).toEqual(opened);
      // A patch of it alone moves nothing else, and a patch that does not name it leaves it.
      expect((await store.readThread(a, beside.id))!.updatedAt).toBe(T0);
      await store.transaction(tx => tx.updateThread(beside.id, { summary: 'Svar', updatedAt: plus(T0, 2000) }));
      expect((await store.readThread(a, beside.id))!.askedBeside).toEqual(opened);
    });
    test("an assistant's draft about a record is marked as sent once, on the person's own conversation only (D137)", async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const record = { capability: 'servicedesk.request', input: { ref: 'request:servicedesk:SD-1', desk: 'it' } };
      const recordDraft = { capability: 'servicedesk.comment', record, values: { text: 'Felkoden är E07.' } };
      const meta = { refs: ['request:servicedesk:SD-1'], recordDraft };
      const conversation = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const work = draft(a);
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        await tx.insertThread(work);
        await tx.addMessage(conversation.id, { role: 'user', body: 'Skriv att felkoden är E07', at: plus(T0, 1000) });
        await tx.addMessage(conversation.id, { role: 'assistant', body: 'Ifyllt.', at: plus(T0, 1000), meta });
        await tx.addMessage(work.id, { role: 'assistant', body: 'Ifyllt.', at: plus(T0, 1000), meta });
      });
      const [question, answer] = (await store.readThread(a, conversation.id))!.messages;
      const [onWork] = (await store.readThread(a, work.id))!.messages;
      // The record as the request names it: the same input, its keys in another order.
      const mark: RecordDraftSent = {
        personId: a,
        conversationId: conversation.id,
        messageId: answer!.id,
        capability: 'servicedesk.comment',
        record: { capability: 'servicedesk.request', input: { desk: 'it', ref: 'request:servicedesk:SD-1' } },
        threadId: 'work-1',
      };
      const wrong: Array<[string, RecordDraftSent]> = [
        ["another person's conversation", { ...mark, personId: b }],
        ['a message without a draft', { ...mark, messageId: question!.id }],
        ['another action', { ...mark, capability: 'servicedesk.close' }],
        ['another read', { ...mark, record: { ...mark.record, capability: 'servicedesk.requests' } }],
        [
          'another record',
          { ...mark, record: { ...mark.record, input: { desk: 'it', ref: 'request:servicedesk:SD-2' } } },
        ],
        ['less of the input', { ...mark, record: { ...mark.record, input: { ref: 'request:servicedesk:SD-1' } } }],
        ['the message named under another thread', { ...mark, conversationId: work.id }],
        [
          "a work item's message, which is no conversation",
          { ...mark, conversationId: work.id, messageId: onWork!.id },
        ],
      ];
      for (const [what, other] of wrong)
        expect([what, await store.transaction(tx => tx.markRecordDraftSent(other))]).toEqual([what, false]);
      const before = (await store.readThread(a, conversation.id))!;
      expect(before.messages[1]!.meta).toEqual(meta);
      // A mark rolls back with its transaction.
      await expect(
        store.transaction(async tx => {
          expect(await tx.markRecordDraftSent(mark)).toBe(true);
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect((await store.readThread(a, conversation.id))!.messages[1]!.meta).toEqual(meta);
      // Marked with the work item it became; nothing else of the message or the conversation moves.
      expect(await store.transaction(tx => tx.markRecordDraftSent(mark))).toBe(true);
      const after = (await store.readThread(a, conversation.id))!;
      const sent = { ...meta, recordDraft: { ...recordDraft, sent: { threadId: 'work-1' } } };
      expect(after.messages.map(m => [m.id, m.role, m.body, m.meta])).toEqual([
        [question!.id, 'user', 'Skriv att felkoden är E07', undefined],
        [answer!.id, 'assistant', 'Ifyllt.', sent],
      ]);
      expect(after.updatedAt).toBe(before.updatedAt);
      // Once: a second mark, for another work item, writes nothing, and the first stays.
      expect(await store.transaction(tx => tx.markRecordDraftSent({ ...mark, threadId: 'work-2' }))).toBe(false);
      expect((await store.readThread(a, conversation.id))!.messages[1]!.meta).toEqual(sent);
      // The work item's own message, which carried the same draft, was never touched.
      expect((await store.readThread(a, work.id))!.messages[0]!.meta).toEqual(meta);
    });
    test("an action's read-receipt mark is kept with the action and read back as stored (D112)", async () => {
      const {
        store,
        people: [a],
      } = await make();
      const receipt = {
        id: 'ack',
        label: 'Jag har läst',
        capability: 'communication.acknowledge',
        kind: 'execute' as const,
        role: 'primary' as const,
        acknowledgement: { publishedAt: '2026-11-10T06:30:00+01:00' },
      };
      const t = draft(a, { connector: 'communication', area: 'communication', actions: [receipt] });
      await store.transaction(tx => tx.insertThread(t));
      expect((await store.readThread(a, t.id))!.actions).toEqual([receipt]);
      expect((await store.readThreadById(t.id))!.actions).toEqual([receipt]);
    });
    test('one open pushed thread per person and topic: a second insert is a no-op, a closed one frees the topic', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const first = draft(a);
      expect(await store.transaction(tx => tx.insertThread(first))).toBe(true);
      expect(await store.transaction(tx => tx.insertThread(draft(a, { topic: first.topic })))).toBe(false);
      expect(await store.transaction(tx => tx.insertThread(draft(b, { topic: first.topic })))).toBe(true);
      expect((await store.openThread(a, first.topic))?.id).toBe(first.id);
      await store.transaction(tx =>
        tx.updateThread(first.id, { state: 'dismissed', handledAt: plus(T0, 1000), updatedAt: plus(T0, 1000) }),
      );
      expect(await store.openThread(a, first.topic)).toBeUndefined();
      expect(await store.transaction(tx => tx.insertThread(draft(a, { topic: first.topic })))).toBe(true);
    });
    test('one open pushed thread per person and topic holds on a reopen too: refused while another holds the topic, which is named (DE-L9)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const first = draft(a),
        dismissedAt = plus(T0, 1000);
      await store.transaction(tx => tx.insertThread(first));
      await store.transaction(tx =>
        tx.updateThread(first.id, { state: 'dismissed', handledAt: dismissedAt, updatedAt: dismissedAt }),
      );
      // Made again on the same topic, and another person's card on it too.
      const again = draft(a, { topic: first.topic });
      expect(await store.transaction(tx => tx.insertThread(again))).toBe(true);
      expect(await store.transaction(tx => tx.insertThread(draft(b, { topic: first.topic })))).toBe(true);
      // A reopen of the first is refused, and nothing of its patch is written.
      expect(
        await store.transaction(tx => tx.reopenThread(first.id, { handledAt: null, updatedAt: plus(T0, 2000) })),
      ).toBe(false);
      expect(await store.readThread(a, first.id)).toMatchObject({ state: 'dismissed', handledAt: dismissedAt });
      // The card that holds the topic is the person's own, never the other person's on the same topic.
      expect(await store.transaction(tx => tx.topicHolder(first.id))).toBe(again.id);
      expect(await store.transaction(tx => tx.topicHolder(again.id))).toBeUndefined();
      // The same as a plain update is refused as the unique index refuses it, and the transaction with it.
      const refused = await store
        .transaction(tx => tx.updateThread(first.id, { state: 'open', handledAt: null, updatedAt: plus(T0, 2000) }))
        .then(
          () => undefined,
          (error: {
            code?: string;
            constraint_name?: string;
            cause?: { code?: string; constraint_name?: string };
          }) => ({
            code: error.code ?? error.cause?.code,
            constraint: error.constraint_name ?? error.cause?.constraint_name,
          }),
        );
      expect(refused).toEqual({ code: '23505', constraint: 'thread_open_topic' });
      expect((await store.openThread(a, first.topic))?.id).toBe(again.id);
      // Once the topic is free again, the reopen takes its patch, and a card already open takes it as it stands.
      await store.transaction(tx =>
        tx.updateThread(again.id, { state: 'handled', handledAt: plus(T0, 3000), updatedAt: plus(T0, 3000) }),
      );
      expect(await store.transaction(tx => tx.topicHolder(first.id))).toBeUndefined();
      expect(
        await store.transaction(tx => tx.reopenThread(first.id, { handledAt: null, updatedAt: plus(T0, 4000) })),
      ).toBe(true);
      expect(await store.readThread(a, first.id)).toMatchObject({
        state: 'open',
        handledAt: null,
        updatedAt: plus(T0, 4000),
      });
      expect(await store.transaction(tx => tx.reopenThread(first.id, { updatedAt: plus(T0, 5000) }))).toBe(true);
      expect((await store.openThread(a, first.topic))?.id).toBe(first.id);
    });
    test('a thread whose id is taken is no new thread: the insert answers false and the first stays as it was', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const first = draft(a);
      expect(await store.transaction(tx => tx.insertThread(first))).toBe(true);
      // Another person, another topic and a closed state: only the id is the same.
      expect(
        await store.transaction(tx =>
          tx.insertThread(draft(b, { id: first.id, title: 'Någon annans', state: 'handled' })),
        ),
      ).toBe(false);
      expect(await store.readThread(a, first.id)).toMatchObject({ title: first.title, state: 'open' });
      expect(await store.readThread(b, first.id)).toBeUndefined();
    });
    test('messages keep their order and move updatedAt; a patch changes only what it names', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const t = draft(a);
      await store.transaction(async tx => {
        await tx.insertThread(t);
        await tx.addMessage(t.id, { role: 'assistant', body: 'Tre fakturor väntar.', at: plus(T0, 1000) });
        await tx.addMessage(t.id, {
          role: 'user',
          body: 'Attestera valda',
          at: plus(T0, 2000),
          meta: { refs: ['finance:inv:1'] },
        });
      });
      const read = (await store.readThread(a, t.id))!;
      expect(read.messages.map(m => [m.role, m.body, m.createdAt, m.meta])).toEqual([
        ['assistant', 'Tre fakturor väntar.', plus(T0, 1000), undefined],
        ['user', 'Attestera valda', plus(T0, 2000), { refs: ['finance:inv:1'] }],
      ]);
      expect(read.updatedAt).toBe(plus(T0, 2000));
      // A conversation turn writes the question and the answer at the same instant (assistant/index.ts); they come back
      // in the order they were written, never the answer first. The answer's meta comes back whole, what it rests on
      // included: each read with its input, its count or that it failed.
      const answered = {
        reads: [
          { capability: 'finance.invoices', rows: 3 },
          { capability: 'finance.note', rows: 0 },
          { capability: 'finance.invoices', failed: true as const },
        ],
        evidence: [
          { capability: 'finance.invoices', input: { status: 'open', due: { before: '2026-11-30' } }, rows: 3 },
          { capability: 'finance.note', rows: 0 },
          { capability: 'finance.invoices', failed: true as const },
        ],
      };
      await store.transaction(async tx => {
        await tx.addMessage(t.id, { role: 'user', body: 'Vad är detta?', at: plus(T0, 2000) });
        await tx.addMessage(t.id, {
          role: 'assistant',
          body: 'Ett meddelande om en ny rutin.',
          at: plus(T0, 2000),
          meta: answered,
        });
      });
      expect((await store.readThread(a, t.id))!.messages.slice(1).map(m => [m.role, m.body, m.meta])).toEqual([
        ['user', 'Attestera valda', { refs: ['finance:inv:1'] }],
        ['user', 'Vad är detta?', undefined],
        ['assistant', 'Ett meddelande om en ny rutin.', answered],
      ]);
      const receipt = {
        at: plus(T0, 3000),
        headline: 'Klart.',
        rows: [],
        undoUntil: plus(T0, 600_000),
        undoCapability: 'finance.unapprove',
      };
      await store.transaction(tx => tx.updateThread(t.id, { state: 'handled', handledAt: plus(T0, 3000), receipt }));
      const handled = (await store.readThread(a, t.id))!;
      expect(handled).toMatchObject({
        state: 'handled',
        handledAt: plus(T0, 3000),
        receipt,
        title: t.title,
        updatedAt: plus(T0, 2000),
      });
      await store.transaction(tx =>
        tx.updateThread(t.id, {
          handledAt: null,
          receipt: null,
          waitingOn: 'skyddsombudet',
          snoozedUntil: plus(T0, 3600_000),
        }),
      );
      expect(await store.readThread(a, t.id)).toMatchObject({
        handledAt: null,
        receipt: null,
        waitingOn: 'skyddsombudet',
        snoozedUntil: plus(T0, 3600_000),
        state: 'handled',
      });
      await store.transaction(tx => tx.updateThread(t.id, { snoozedUntil: null }));
      expect(await store.readThread(a, t.id)).toMatchObject({ waitingOn: 'skyddsombudet', snoozedUntil: null });
    });
    test('the stream lists open threads and what was handled within seven days, newest first', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const now = plus(T0, 30 * 86400_000);
      const open = draft(a, { createdAt: T0, updatedAt: T0 });
      const recent = draft(a, { createdAt: plus(T0, 1000), updatedAt: plus(now, -6 * 86400_000) });
      const stale = draft(a, { createdAt: plus(T0, 2000), updatedAt: plus(now, -8 * 86400_000) });
      await store.transaction(async tx => {
        for (const t of [open, recent, stale]) await tx.insertThread(t);
      });
      await store.transaction(async tx => {
        for (const t of [recent, stale]) await tx.updateThread(t.id, { state: 'handled', handledAt: t.updatedAt });
      });
      expect((await store.listThreads(a, now)).map(t => t.id)).toEqual([recent.id, open.id]);
    });
    test('new conversations never displace older unresolved work from the stream or counts', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const work = Array.from({ length: 55 }, () => draft(a));
      await store.transaction(async tx => {
        for (const t of work) await tx.insertThread(t);
        for (let i = 0; i < 60; i++)
          await tx.insertThread(draft(a, { kind: 'question', createdAt: plus(T0, i + 1), updatedAt: plus(T0, i + 1) }));
      });
      const listed = await store.listThreads(a, plus(T0, 60));
      expect(
        listed
          .filter(t => t.kind === 'pushed')
          .map(t => t.id)
          .sort(),
      ).toEqual(work.map(t => t.id).sort());
      expect(listed.filter(t => t.kind === 'question')).toHaveLength(50);
    });
    test('the stream’s history is the latest activity: a conversation begun long ago and continued now is in it (WD-L1)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const now = plus(T0, 60_000);
      const old = draft(a, { kind: 'question', createdAt: T0, updatedAt: T0 });
      const newer = Array.from({ length: 50 }, (_, i) =>
        draft(a, { kind: 'question', createdAt: plus(T0, 1000 + i), updatedAt: plus(T0, 1000 + i) }),
      );
      await store.transaction(async tx => {
        for (const t of [old, ...newer]) await tx.insertThread(t);
      });
      await store.transaction(tx => tx.addMessage(old.id, { role: 'user', body: 'Och nu?', at: now }));
      const listed = (await store.listThreads(a, now)).filter(t => t.kind === 'question');
      expect(listed).toHaveLength(50);
      expect(listed.map(t => t.id)).toContain(old.id);
      expect(listed.map(t => t.id)).not.toContain(newer[0]!.id);
    });
    test('conversations page by their latest activity, then id, and the cursor reaches every one, the owner’s only (WD-L1)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      // Seven conversations of a's: two continued at the same instant (ordered by id), one begun first and continued last.
      const at = [10, 20, 30, 30, 40, 50, 5].map(s => plus(T0, s * 1000));
      const mine = at.map((updatedAt, i) =>
        draft(a, { id: `c-${run}-${i}`, kind: 'question', createdAt: plus(T0, i), updatedAt }),
      );
      const work = draft(a, { updatedAt: plus(T0, 99_000) });
      const theirs = draft(b, { kind: 'question', updatedAt: plus(T0, 99_000) });
      await store.transaction(async tx => {
        for (const t of [...mine, work, theirs]) await tx.insertThread(t);
      });
      await store.transaction(tx => tx.addMessage(mine[6]!.id, { role: 'user', body: 'Igen', at: plus(T0, 60_000) }));
      const expected = [6, 5, 4, 3, 2, 1, 0].map(i => mine[i]!.id);
      // Four to a page puts the two of the same instant on either side of the cursor: the next page goes on from the id,
      // neither repeating the one before the cursor nor passing over the one after it.
      const first = await store.listConversations(a, { limit: 4 });
      expect(first.threads.map(t => t.id)).toEqual(expected.slice(0, 4));
      expect(first.threads[0]!.messages.map(m => m.body)).toEqual(['Igen']);
      expect(first.next?.id).toBe(mine[3]!.id);
      const last = await store.listConversations(a, { after: first.next!, limit: 4 });
      expect(last.threads.map(t => t.id)).toEqual(expected.slice(4));
      expect(last.next).toBeNull();
      // Three to a page reaches every one too, the tie inside a page.
      const pages: string[][] = [];
      let after: ConversationCursor | undefined;
      do {
        const page = await store.listConversations(a, { ...(after ? { after } : {}), limit: 3 });
        pages.push(page.threads.map(t => t.id));
        after = page.next ?? undefined;
      } while (after);
      expect(pages).toEqual([expected.slice(0, 3), expected.slice(3, 6), expected.slice(6)]);
      // Exactly a page: nothing follows it.
      expect((await store.listConversations(a, { limit: 7 })).next).toBeNull();
      expect((await store.listConversations(b, { limit: 10 })).threads.map(t => t.id)).toEqual([theirs.id]);
    });
    test('every cursor the server accepts is one the store can read, at the edges of time and id; the rest are refused before it (WD-L1)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const run = unique();
      const conversation = draft(a, { id: `c-${run}`, kind: 'question', createdAt: T0, updatedAt: T0 });
      await store.transaction(tx => tx.insertThread(conversation));
      // The edges an `after` may carry: the first year, a microsecond after the conversation's own time with the longest
      // id, the end of a leap day, the last instant there is. Nothing comes before year 1; the conversation comes after
      // each of the others.
      for (const [text, found] of [
        ['0001-01-01T00:00:00Z~a', []],
        ['2026-11-04T06:00:00.000001Z~' + 'z'.repeat(80), [conversation.id]],
        ['2028-02-29T23:59:59.999999Z~Z-9', [conversation.id]],
        [`9999-12-31T23:59:59Z~c-${run}`, [conversation.id]],
      ] as const) {
        const cursor = cursorOf(text);
        expect(cursor).toBeDefined();
        const page = await store.listConversations(a, { after: cursor!, limit: 5 });
        expect(page.threads.map(t => t.id)).toEqual([...found]);
      }
      // What the database would refuse with an error never reaches it: a day that does not exist, hour 24, year 0, a
      // NUL or any other character no id is made of, an id longer than an id may be.
      for (const text of [
        '2026-02-30T00:00:00Z~x',
        '2026-04-31T12:00:00Z~x',
        '2026-01-01T24:00:00Z~x',
        '0000-01-01T00:00:00Z~x',
        '2026-11-04T06:00:00Z~a\u0000b',
        '2026-11-04T06:00:00Z~a b',
        '2026-11-04T06:00:00Z~' + 'z'.repeat(81),
        '2026-11-04T06:00:00Z~',
        '2026-11-04T06:00:00.1234567Z~x',
        '2026-11-04T06:00:00+01:00~x',
      ])
        expect(cursorOf(text)).toBeUndefined();
    });
    test('a question’s turn key is written once in the installation and found with whose it is, whoever asks (WD-L3)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const key = `turn-${unique()}-${unique()}`;
      const conversation = draft(a, { kind: 'question' }),
        other = draft(a, { kind: 'question' }),
        theirs = draft(b, { kind: 'question' });
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        await tx.insertThread(other);
        await tx.insertThread(theirs);
        await tx.addMessage(conversation.id, { role: 'user', body: 'Hur många?', at: T0, meta: { turn: key } });
        // An answer may say anything; only a question carries the key.
        await tx.addMessage(conversation.id, { role: 'assistant', body: 'Tre.', at: T0, meta: { turn: key } });
      });
      const held = { personId: a, threadId: conversation.id };
      expect(await store.turnWritten(key)).toEqual(held);
      expect(await store.turnWritten(`turn-${unique()}-${unique()}`)).toBeUndefined();
      // The same key on a second question is refused, the owner's or anyone else's, and the transaction writes nothing.
      for (const [person, thread] of [
        [a, other],
        [b, theirs],
      ] as const)
        await expect(
          store.transaction(async tx => {
            await tx.addMessage(thread.id, {
              role: 'user',
              body: 'Hur många?',
              at: plus(T0, 1000),
              meta: { turn: key },
            });
          }),
        ).rejects.toThrow();
      expect((await store.readThread(a, other.id))?.messages).toEqual([]);
      expect((await store.readThread(b, theirs.id))?.messages).toEqual([]);
      expect(await store.turnWritten(key)).toEqual(held);
    });
    test('the stream’s history of equal times is the greatest ids, as on every adapter (WD-L1)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const run = unique();
      // Fifty-two conversations continued at the same instant, begun one after the other and stored in that order: the
      // two with the least ids fall outside, not the two stored last.
      const same = Array.from({ length: 52 }, (_, i) =>
        draft(a, {
          id: `h-${run}-${String(i).padStart(2, '0')}`,
          kind: 'question',
          createdAt: plus(T0, i),
          updatedAt: plus(T0, 60_000),
        }),
      );
      await store.transaction(async tx => {
        for (const t of same) await tx.insertThread(t);
      });
      const listed = (await store.listThreads(a, plus(T0, 60_000))).filter(t => t.kind === 'question');
      expect(listed.map(t => t.id).sort()).toEqual(
        same
          .slice(2)
          .map(t => t.id)
          .sort(),
      );
    });
    test('a thread can be locked inside a transaction by its owner only, and reads the same as outside', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const t = draft(a);
      await store.transaction(async tx => {
        await tx.insertThread(t);
        await tx.addMessage(t.id, { role: 'assistant', body: 'Hej', at: plus(T0, 1000) });
      });
      const outside = await store.readThread(a, t.id);
      const inside = await store.transaction(async tx => ({
        mine: await tx.lockThread(a, t.id),
        theirs: await tx.lockThread(b, t.id),
      }));
      expect(inside.mine).toEqual(outside);
      expect(inside.theirs).toBeUndefined();
      await store.transaction(async tx => {
        const locked = (await tx.lockThread(a, t.id))!;
        await tx.updateThread(locked.id, {
          remindedAt: plus(T0, 2000),
          trigger: { ...locked.trigger, reason: 'igen' },
        });
      });
      expect(await store.readThread(a, t.id)).toMatchObject({
        remindedAt: plus(T0, 2000),
        trigger: { reason: 'igen', source: t.trigger.source },
      });
    });
    test('an old uncertain compensation keeps its original receipt beyond history limits', async () => {
      const {
          store,
          people: [a],
        } = await make(),
        now = plus(T0, 30 * 86400_000);
      const t = draft(a),
        receipt = {
          at: T0,
          headline: 'Bekräftat i källan.',
          rows: [{ ref: 'source:1', label: 'Original', outcome: 'done' as const, detail: 'Kontrollerat.' }],
          undoUntil: null,
          undoCapability: null,
        };
      await store.transaction(async tx => {
        await tx.insertThread({
          ...t,
          execution: {
            id: 'undo',
            decisionId: 'undo',
            operation: 'finance.unapprove',
            state: 'unknown',
            reason: 'source-unavailable',
            compensates: 'original',
          },
        });
        await tx.updateThread(t.id, { state: 'handled', handledAt: T0, receipt });
        for (let i = 0; i < 60; i++)
          await tx.insertThread(draft(a, { kind: 'question', createdAt: plus(now, -i), updatedAt: plus(now, -i) }));
      });
      const listed = await store.listThreads(a, now);
      expect(listed.find(row => row.id === t.id)).toMatchObject({
        receipt,
        execution: { state: 'unknown', compensates: 'original' },
      });
      expect(listed.filter(row => row.kind === 'question')).toHaveLength(50);
    });
    test('the index from entity to cards follows the rows it is written with: owner only, exact keys, open work only (D97, D122)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const anna = { entity: 'person' as const, key: `Anna.L-${run}` },
        erik = { entity: 'person' as const, key: `erik-${run}` },
        maria = { entity: 'person' as const, key: `maria-${run}` },
        skola = { entity: 'unit' as const, key: `unit-Skola-${run}` };
      const row = (ref: string, subject?: Subject) => ({
        ref,
        label: 'En rad',
        detail: 'som källan skrev den',
        selectable: false,
        selected: false,
        ...(subject ? { subject } : {}),
      });
      const rows = draft(a, { items: [row('r:1', anna), row('r:2', skola), row('r:3')], createdAt: plus(T0, 1000) });
      const own = draft(a, { items: [], subjects: [erik], createdAt: plus(T0, 2000) });
      const handled = draft(a, { items: [row('r:4', anna)], createdAt: plus(T0, 3000) });
      const theirs = draft(b, { items: [row('r:5', anna)] });
      await store.transaction(async tx => {
        for (const t of [rows, own, handled, theirs]) await tx.insertThread(t);
        await tx.updateThread(handled.id, { state: 'handled', handledAt: plus(T0, 3000) });
      });
      const ids = async (person: string, subjects: Subject[]) =>
        (await store.threadsNaming(person, subjects)).map(n => [n.thread.id, n.subjects]);
      // Clew's keys exactly (D122): a person's id, and a key in another case is another person; a unit's id; the thread's
      // own subject too.
      expect(await ids(a, [{ ...anna, key: anna.key.toLowerCase() }])).toEqual([]);
      expect(await ids(a, [anna])).toEqual([[rows.id, [anna]]]);
      expect(await ids(a, [anna, erik, { ...skola, key: skola.key.toLowerCase() }])).toEqual([
        [own.id, [erik]],
        [rows.id, [anna]],
      ]);
      expect(await ids(a, [skola, anna])).toEqual([[rows.id, [skola, anna]]]);
      expect(await ids(b, [anna])).toEqual([[theirs.id, [anna]]]);
      expect(await ids(a, [maria])).toEqual([]);
      expect(await store.threadsNaming(a, [])).toEqual([]);
      // Read back as written: the row's subject and the thread's own.
      expect((await store.readThread(a, rows.id))!.items.map(i => i.subject)).toEqual([anna, skola, undefined]);
      expect((await store.readThread(a, own.id))!.subjects).toEqual([erik]);
      // New rows, new index; a card open again is work again.
      await store.transaction(async tx => {
        await tx.updateThread(rows.id, { items: [row('r:1', maria)] });
        await tx.updateThread(handled.id, { state: 'open', handledAt: null });
      });
      expect(await ids(a, [anna])).toEqual([[handled.id, [anna]]]);
      expect(await ids(a, [maria, skola])).toEqual([[rows.id, [maria]]]);
      // A rolled-back write leaves the index as it was.
      await expect(
        store.transaction(async tx => {
          await tx.updateThread(rows.id, { items: [row('r:1', anna)] });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await ids(a, [maria])).toEqual([[rows.id, [maria]]]);
    });
    test('erasing an entity takes it off every row and thread of every person, leaves the text and rolls back with the transaction (D97)', async () => {
      const {
        store,
        people: [a, b],
        auditFor,
      } = await make();
      const run = unique();
      const gone = { entity: 'person' as const, key: `Erik.S-${run}` },
        kept = { entity: 'person' as const, key: `maria-${run}` };
      const row = (ref: string, subject: typeof gone) => ({
        ref,
        label: 'Erik Sund sjuk 10–11 nov',
        detail: '2 pass berörs',
        selectable: true,
        selected: true,
        subject,
      });
      // Another person whose id differs from the erased one's only in case (D122: ids are compared exactly).
      const other = { ...gone, key: gone.key.toLowerCase() };
      const mine = draft(a, { items: [row('r:1', gone), row('r:2', kept)], subjects: [gone, kept] });
      const theirs = draft(b, { items: [row('r:3', gone), row('r:4', other)] });
      await store.transaction(async tx => {
        await tx.insertThread(mine);
        await tx.insertThread(theirs);
      });
      const entry = { actor: 'operator:cli', action: 'thread.subject_erased', subject: 'thread:' + mine.id, at: T0 };
      await expect(
        store.transaction(async tx => {
          await tx.eraseSubject(gone);
          await tx.writeAudit(entry);
          throw new Error('after the audit row');
        }),
      ).rejects.toThrow('after the audit row');
      expect((await store.threadsNaming(a, [gone])).map(n => n.thread.id)).toEqual([mine.id]);
      expect((await store.readThread(b, theirs.id))!.items.map(i => i.subject)).toEqual([gone, other]);
      expect(await auditFor('thread:' + mine.id)).toEqual([]);
      // Another spelling of the id names nobody, and erases nothing.
      expect(await store.transaction(tx => tx.eraseSubject({ ...gone, key: gone.key.toUpperCase() }))).toEqual({
        cards: 0,
        rows: 0,
        cardSubjects: 0,
      });
      expect(await store.transaction(tx => tx.eraseSubject(gone))).toEqual({
        cards: 2,
        rows: 2,
        cardSubjects: 1,
      });
      expect(await store.threadsNaming(a, [gone])).toEqual([]);
      expect(await store.threadsNaming(b, [gone])).toEqual([]);
      expect((await store.threadsNaming(a, [kept])).map(n => n.thread.id)).toEqual([mine.id]);
      const read = (await store.readThread(a, mine.id))!;
      expect(read.items).toEqual([
        { ref: 'r:1', label: 'Erik Sund sjuk 10–11 nov', detail: '2 pass berörs', selectable: true, selected: true },
        row('r:2', kept),
      ]);
      expect(read.subjects).toEqual([kept]);
      // Nothing the person decided on moves.
      expect(read.updatedAt).toBe(mine.updatedAt);
      expect((await store.readThread(b, theirs.id))!.items.map(i => i.subject)).toEqual([undefined, other]);
      expect((await store.threadsNaming(b, [other])).map(n => n.thread.id)).toEqual([theirs.id]);
      expect(await store.transaction(tx => tx.eraseSubject(gone))).toEqual({ cards: 0, rows: 0, cardSubjects: 0 });
    });
    test('erasing a person deletes whole every conversation asked beside their page, whoever asked, and nothing else (D136 item 8)', async () => {
      const {
        store,
        people: [a, b],
        auditFor,
      } = await make();
      const run = unique();
      const gone = `Anna.L-${run}`,
        kept = `erik-${run}`;
      const beside = (thing?: OpenThing) => ({
        subject: `person:${gone}`,
        label: 'Anna Lindqvist',
        openedAt: null,
        ...(thing ? { thing } : {}),
      });
      const question = (personId: string, thing?: OpenThing) =>
        draft(personId, {
          kind: 'question',
          topic: 'question',
          connector: 'clew',
          area: 'fragor',
          title: 'Vad har Anna kvar att göra?',
          items: [],
          actions: [],
          deadline: null,
          ...(thing === undefined ? {} : { askedBeside: beside(thing) }),
        });
      const mine = question(a, { kind: 'person', id: gone }),
        theirs = question(b, { kind: 'person', id: gone });
      // Kept: another person whose id differs only in case (D122), another person, a unit and a record whose input names
      // the person (erasure does not look inside an input), a conversation asked beside nothing, and a work item.
      const keptThreads = [
        question(a, { kind: 'person', id: gone.toLowerCase() }),
        question(a, { kind: 'person', id: kept }),
        question(b, { kind: 'unit', id: gone }),
        question(a, { kind: 'record', capability: 'hr.person', input: { person: gone } }),
        question(b),
        draft(a, { askedBeside: beside({ kind: 'person', id: gone }) }),
      ];
      await store.transaction(async tx => {
        for (const t of [mine, theirs, ...keptThreads]) await tx.insertThread(t);
        for (const t of [mine, theirs, keptThreads[0]!]) {
          await tx.addMessage(t.id, { role: 'user', body: 'Vad har Anna kvar att göra?', at: plus(T0, 1000) });
          await tx.addMessage(t.id, { role: 'assistant', body: 'Hon har ett ärende kvar.', at: plus(T0, 1000) });
        }
      });
      // Read back as written: the thing is kept with the conversation's subject.
      expect((await store.readThread(a, mine.id))!.askedBeside).toEqual(beside({ kind: 'person', id: gone }));
      const entry = { actor: 'operator:cli', action: 'conversation.person_erased', subject: 'person:' + gone, at: T0 };
      await expect(
        store.transaction(async tx => {
          await tx.eraseConversationsBeside(gone);
          await tx.writeAudit(entry);
          throw new Error('after the audit row');
        }),
      ).rejects.toThrow('after the audit row');
      expect((await store.readThread(a, mine.id))!.messages).toHaveLength(2);
      expect((await store.readThread(b, theirs.id))!.messages).toHaveLength(2);
      expect(await auditFor('person:' + gone)).toEqual([]);
      expect(await store.transaction(tx => tx.eraseConversationsBeside(gone.toUpperCase()))).toEqual({
        conversations: 0,
        messages: 0,
      });
      expect(await store.transaction(tx => tx.eraseConversationsBeside(gone))).toEqual({
        conversations: 2,
        messages: 4,
      });
      expect(await store.readThread(a, mine.id)).toBeUndefined();
      expect(await store.readThread(b, theirs.id)).toBeUndefined();
      for (const t of keptThreads) expect((await store.readThread(t.personId, t.id))?.id).toBe(t.id);
      expect((await store.readThread(a, keptThreads[0]!.id))!.messages).toHaveLength(2);
      expect(await store.transaction(tx => tx.eraseConversationsBeside(gone))).toEqual({
        conversations: 0,
        messages: 0,
      });
    });
    test('an audit row and a job commit with the writes they belong to, and roll back with them', async () => {
      const {
        store,
        people: [a],
        auditFor,
        hasJob,
      } = await make();
      const t = draft(a);
      const entry = {
        actor: 'person:' + a,
        action: 'thread.acted',
        subject: 'thread:' + t.id,
        at: plus(T0, 1000),
        details: { refs: ['finance:inv:1'] },
      };
      await store.transaction(async tx => {
        await tx.insertThread(t);
        await tx.writeAudit(entry);
        await tx.scheduleJob({
          id: 'job:' + t.id,
          kind: 'receipt-final',
          runAt: plus(T0, 600_000),
          payload: { threadId: t.id },
        });
      });
      expect(
        (await auditFor('thread:' + t.id)).map(({ actor, action, subject, at, details }) => ({
          actor,
          action,
          subject,
          at,
          details,
        })),
      ).toEqual([entry]);
      expect(await hasJob('job:' + t.id)).toBe(true);
      await expect(
        store.transaction(async tx => {
          await tx.updateThread(t.id, { state: 'dismissed' });
          await tx.addMessage(t.id, { role: 'user', body: 'Avfärdad', at: plus(T0, 2000) });
          await tx.writeAudit({ ...entry, action: 'thread.dismissed', at: plus(T0, 2000) });
          await tx.scheduleJob({ id: 'job:lost:' + t.id, kind: 'receipt-final', runAt: plus(T0, 600_000) });
          throw new Error('after the audit row');
        }),
      ).rejects.toThrow('after the audit row');
      expect(await store.readThread(a, t.id)).toMatchObject({ state: 'open', messages: [] });
      expect((await auditFor('thread:' + t.id)).map(e => e.action)).toEqual(['thread.acted']);
      expect(await hasJob('job:lost:' + t.id)).toBe(false);
      await store.transaction(tx => tx.scheduleJob({ id: 'job:' + t.id, kind: 'receipt-final', runAt: plus(T0, 1) }));
      expect(await hasJob('job:' + t.id)).toBe(true);
    });
    test("an item's history is its subjects' committed audit rows, oldest first, the newest within the limit (D112)", async () => {
      const {
        store,
        people: [a],
      } = await make();
      const t = draft(a);
      const subject = 'thread:' + t.id,
        timer = `timer:reminder:${t.id}`;
      const row = (action: string, ms: number, on = subject) => ({
        actor: 'person:' + a,
        action,
        subject: on,
        at: plus(T0, ms),
        details: { n: ms },
      });
      await store.transaction(async tx => {
        await tx.insertThread(t);
        // Written out of order: the history is ordered by when, not by when it was written.
        await tx.writeAudit(row('thread.snoozed', 2000));
        await tx.writeAudit(row('thread.pushed', 1000));
        await tx.writeAudit(row('timer.blocked', 3000, timer));
        await tx.writeAudit(row('thread.dismissed', 4000, 'thread:another'));
      });
      await expect(
        store.transaction(async tx => {
          await tx.writeAudit(row('thread.reopened', 5000));
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
      const shape = (rows: Awaited<ReturnType<typeof store.history>>) =>
        rows.map(r => ({ action: r.action, subject: r.subject, at: r.at, details: r.details ?? {} }));
      expect(shape(await store.history([subject, timer], 10))).toEqual([
        { action: 'thread.pushed', subject, at: plus(T0, 1000), details: { n: 1000 } },
        { action: 'thread.snoozed', subject, at: plus(T0, 2000), details: { n: 2000 } },
        { action: 'timer.blocked', subject: timer, at: plus(T0, 3000), details: { n: 3000 } },
      ]);
      expect((await store.history([subject, timer], 2)).map(r => r.action)).toEqual([
        'thread.snoozed',
        'timer.blocked',
      ]);
      expect(await store.history(['thread:nothing'], 10)).toEqual([]);
    });
    test('a thread is locked by id whoever owns it, and the execution a patch names is read back whole (DE-M7)', async () => {
      const {
        store,
        people: [, b],
      } = await make();
      const t = draft(b);
      await store.transaction(tx => tx.insertThread(t));
      const execution: ExecutionSummary = {
        id: `e-${t.id}`,
        decisionId: `d-${t.id}`,
        operation: 'finance.approve',
        state: 'pending',
        reason: null,
        compensates: null,
      };
      const locked = await store.transaction(async tx => {
        expect(await tx.lockThreadById(`t-nothing-${t.id}`)).toBeUndefined();
        const found = await tx.lockThreadById(t.id);
        await tx.updateThread(t.id, { execution, updatedAt: plus(T0, 1000) });
        // What the transaction wrote is what the lock reads next, before the commit.
        expect((await tx.lockThreadById(t.id))?.execution).toEqual(execution);
        return found;
      });
      expect(locked).toEqual({ ...(await store.readThread(b, t.id))!, execution: undefined, updatedAt: T0 });
      expect((await store.readThread(b, t.id))?.execution).toEqual(execution);
      const settled = { ...execution, state: 'failed' as const, reason: 'Källan svarade inte.' };
      await store.transaction(tx => tx.updateThread(t.id, { execution: settled }));
      expect(await store.readThreadById(t.id)).toMatchObject({ execution: settled, updatedAt: plus(T0, 1000) });
    });
    test('a timer read inside a transaction sees what it scheduled; updateTimer writes only the generation it names (DE-M7)', async () => {
      const {
        store,
        people: [a],
      } = await make();
      const t = draft(a),
        id = `reminder:${t.id}`;
      await store.transaction(tx => tx.insertThread(t));
      const input = {
        id,
        personId: a,
        threadId: t.id,
        kind: 'reminder' as const,
        unitId: 'unit',
        authorizationVersion: 'v1',
        dueAt: plus(T0, 60_000),
        requestedAt: T0,
      };
      await expect(
        store.transaction(async tx => {
          const first = await tx.scheduleTimer(input);
          expect(await tx.readTimer(id)).toEqual(first);
          await tx.updateTimer({ ...first, state: 'blocked', reason: 'authority-revoked' });
          expect(await tx.readTimer(id)).toMatchObject({
            generation: 1,
            state: 'blocked',
            reason: 'authority-revoked',
          });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await store.readTimer(id)).toBeUndefined();
      const [old, current] = await store.transaction(async tx => [
        await tx.scheduleTimer(input),
        await tx.scheduleTimer({ ...input, dueAt: plus(T0, 120_000) }),
      ]);
      // A step of the replaced generation lands nowhere: the fence the reminder workflow relies on.
      await store.transaction(tx => tx.updateTimer({ ...old!, state: 'fired', reason: 'stale' }));
      expect(await store.readTimer(id)).toEqual(current);
      const delivered: TimerIntent = {
        ...current!,
        state: 'fired',
        deliveredGeneration: 2,
        deliveredState: 'delivered',
        attempt: 1,
        nextAt: plus(T0, 120_000),
        leaseUntil: plus(T0, 180_000),
      };
      await store.transaction(tx => tx.updateTimer(delivered));
      expect(await store.readTimer(id)).toEqual(delivered);
    });
    test("a delivery is admitted once by id, rolls back with its card, and an automatic one takes from the person's day (D47, DE-M7)", async () => {
      const {
        store,
        people: [a],
        admitted,
        day,
      } = await make();
      const t = draft(a),
        u = draft(a);
      await store.transaction(async tx => {
        await tx.insertThread(t);
        await tx.insertThread(u);
      });
      const minutes = (n: number) => plus(T0, n * 60_000);
      await expect(
        store.transaction(async tx => {
          await tx.admitDelivery({ id: `${t.id}:0`, personId: a, threadId: t.id, kind: 'automatic', at: T0 });
          throw new Error('rollback');
        }),
      ).rejects.toThrow('rollback');
      expect(await admitted(a)).toEqual([]);
      expect(await day(a, T0)).toEqual({ used: 0, bundledUntil: null });
      // 07:00 in Stockholm, outside the review's grace: three automatic cards come at once, the fourth waits for the
      // noon bundle. Each lands in its own five-minute bucket.
      for (const n of [1, 2, 3, 4])
        await store.transaction(tx =>
          tx.admitDelivery({
            id: `${t.id}:${n}`,
            personId: a,
            threadId: t.id,
            kind: 'automatic',
            at: minutes(5 * (n - 1)),
          }),
        );
      // The same identity again, later: nothing changes, neither the delivery nor the day.
      await store.transaction(tx =>
        tx.admitDelivery({ id: `${t.id}:1`, personId: a, threadId: t.id, kind: 'automatic', at: minutes(30) }),
      );
      // A reminder the person set is due when it fires and takes nothing from the day.
      await store.transaction(tx =>
        tx.admitDelivery({ id: `${u.id}:reminded`, personId: a, threadId: u.id, kind: 'reminder', at: minutes(16) }),
      );
      const noon = '2026-11-04T11:00:00.000Z';
      const byId = (x: { id: string }, y: { id: string }) => (x.id < y.id ? -1 : 1);
      expect((await admitted(a)).sort(byId)).toEqual(
        [
          { id: `${t.id}:1`, threadId: t.id, kind: 'automatic', dueAt: T0 },
          { id: `${t.id}:2`, threadId: t.id, kind: 'automatic', dueAt: minutes(5) },
          { id: `${t.id}:3`, threadId: t.id, kind: 'automatic', dueAt: minutes(10) },
          { id: `${t.id}:4`, threadId: t.id, kind: 'automatic', dueAt: noon },
          { id: `${u.id}:reminded`, threadId: u.id, kind: 'reminder', dueAt: minutes(16) },
        ].sort(byId),
      );
      expect(await day(a, minutes(16))).toEqual({ used: 3, bundledUntil: noon });
      expect(await day(a, '2026-11-05T06:00:00.000Z')).toEqual({ used: 0, bundledUntil: null });
    });
    test('the assistant’s reminders of a person (D176 item 9): written, locked, changed and counted, the soonest first, nobody else’s', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const task = (id: string, personId: string, dueAt: string, overrides: Partial<AssistantTaskRow> = {}) =>
        ({
          id: `${id}-${run}`,
          personId,
          kind: 'reminder',
          text: 'Ring Bo om budgeten',
          dueAt,
          firstDueAt: dueAt,
          every: null,
          on: null,
          state: 'active',
          generation: 1,
          conversationId: null,
          itemId: null,
          ...UNSET,
          createdAt: T0,
          updatedAt: T0,
          ...overrides,
        }) satisfies AssistantTaskRow;
      const conversation = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const later = task('later', a, plus(T0, 2 * 3600_000), { every: 'weekday', conversationId: conversation.id });
      const sooner = task('sooner', a, plus(T0, 3600_000));
      const same = task('same', a, plus(T0, 3600_000));
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        for (const t of [later, sooner, same, task('theirs', b, T0)]) await tx.insertTask(t);
      });
      expect(await store.readTask(later.id)).toEqual(later);
      expect(await store.readTask('nobody-' + run)).toBeUndefined();
      // The soonest first, one at the same time by id; only the person's.
      expect((await store.activeTasks(a)).map(t => t.id)).toEqual([...[sooner.id, same.id].sort(), later.id]);
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 3, tasks: 0, notes: 0, memory: true });
      // The same id twice is refused.
      await expect(store.transaction(tx => tx.insertTask(sooner))).rejects.toThrow();
      // Locked and changed: a generation raised and a work item named; another done; one in a rolled-back
      // transaction left as it was.
      const item = draft(a, { connector: 'assistant', area: 'paminnelser', actions: [], items: [] });
      const moved = plus(T0, 26 * 3600_000);
      await store.transaction(async tx => {
        await tx.insertThread(item);
        const locked = await tx.lockTask(later.id);
        expect(locked).toEqual(later);
        await tx.updateTask(later.id, { generation: 2, dueAt: moved, itemId: item.id, updatedAt: plus(T0, 1000) });
        await tx.updateTask(same.id, { state: 'done', itemId: item.id, updatedAt: plus(T0, 1000) });
      });
      await expect(
        store.transaction(async tx => {
          await tx.updateTask(sooner.id, { state: 'cancelled', updatedAt: plus(T0, 2000) });
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
      expect(await store.readTask(later.id)).toEqual({
        ...later,
        generation: 2,
        dueAt: moved,
        itemId: item.id,
        updatedAt: plus(T0, 1000),
      });
      expect(await store.readTask(same.id)).toMatchObject({ state: 'done', itemId: item.id });
      expect(await store.readTask(sooner.id)).toEqual(sooner);
      expect((await store.activeTasks(a)).map(t => t.id)).toEqual([sooner.id, later.id]);
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 2, tasks: 0, notes: 0, memory: true });
      expect(await store.transaction(tx => tx.lockTask('nobody-' + run))).toBeUndefined();
    });
    test('the assistant’s notes of a person (D176 item 9): the newest first, removed only by their person, and everything of theirs erased', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const note = (id: string, personId: string, createdAt: string, conversationId: string | null = null) =>
        ({
          id: `${id}-${run}`,
          personId,
          text: 'Föredrar möten före lunch.',
          conversationId,
          createdAt,
        }) satisfies AssistantNoteRow;
      const conversation = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const first = note('first', a, T0, conversation.id),
        second = note('second', a, plus(T0, 1000)),
        twin = note('twin', a, plus(T0, 1000)),
        theirs = note('theirs', b, plus(T0, 5000));
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        for (const n of [first, second, twin, theirs]) await tx.insertNote(n);
        await tx.insertTask({
          id: `task-${run}`,
          personId: a,
          kind: 'reminder',
          text: 'Ring Bo',
          dueAt: plus(T0, 3600_000),
          firstDueAt: plus(T0, 3600_000),
          every: null,
          on: null,
          state: 'cancelled',
          generation: 1,
          conversationId: conversation.id,
          itemId: null,
          ...UNSET,
          createdAt: T0,
          updatedAt: T0,
        });
      });
      await expect(store.transaction(tx => tx.insertNote(first))).rejects.toThrow();
      // The newest first; at the same time the later id first.
      expect(await store.notes(a)).toEqual([twin, second, first]);
      expect(await store.notes(b)).toEqual([theirs]);
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 0, tasks: 0, notes: 3, memory: true });
      // Removed only by its person, once.
      expect(await store.transaction(tx => tx.deleteNote(b, second.id))).toBeUndefined();
      expect(await store.transaction(tx => tx.deleteNote(a, second.id))).toEqual(second);
      expect(await store.transaction(tx => tx.deleteNote(a, second.id))).toBeUndefined();
      expect(await store.notes(a)).toEqual([twin, first]);
      // Erased whole, every state, in a transaction that can be undone; the other person's kept.
      await expect(
        store.transaction(async tx => {
          expect(await tx.eraseOwn(a)).toEqual({ tasks: 1, notes: 2, memory: 0 });
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
      expect(await store.notes(a)).toHaveLength(2);
      expect(await store.transaction(tx => tx.eraseOwn(a))).toEqual({ tasks: 1, notes: 2, memory: 0 });
      expect(await store.notes(a)).toEqual([]);
      expect(await store.readTask(`task-${run}`)).toBeUndefined();
      expect(await store.notes(b)).toEqual([theirs]);
      expect(await store.transaction(tx => tx.eraseOwn(a))).toEqual({ tasks: 0, notes: 0, memory: 0 });
    });
    test('a conversation erased takes itself off the reminders and notes written in it, and leaves them (D176 item 9)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const gone = `gone-${run}`;
      const conversation = draft(a, {
        kind: 'question',
        topic: 'question',
        connector: 'clew',
        area: 'fragor',
        askedBeside: { subject: `person:${gone}`, label: 'Anna', openedAt: null, thing: { kind: 'person', id: gone } },
      });
      const written: AssistantNoteRow = {
        id: `note-${run}`,
        personId: a,
        text: 'Anna slutar i januari.',
        conversationId: conversation.id,
        createdAt: T0,
      };
      const reminder: AssistantTaskRow = {
        id: `task-${run}`,
        personId: a,
        kind: 'reminder',
        text: 'Fråga Anna om överlämningen',
        dueAt: plus(T0, 3600_000),
        firstDueAt: plus(T0, 3600_000),
        every: 'month',
        on: null,
        state: 'active',
        generation: 1,
        conversationId: conversation.id,
        itemId: null,
        ...UNSET,
        createdAt: T0,
        updatedAt: T0,
      };
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        await tx.insertNote(written);
        await tx.insertTask(reminder);
      });
      expect(await store.transaction(tx => tx.eraseConversationsBeside(gone))).toEqual({
        conversations: 1,
        messages: 0,
      });
      expect(await store.notes(a)).toEqual([{ ...written, conversationId: null }]);
      expect(await store.readTask(reminder.id)).toEqual({ ...reminder, conversationId: null });
      expect(await store.notes(b)).toEqual([]);
    });
    test('the assistant’s standing tasks of a person (D176 item 9): by a time or a connection, counted apart from reminders, their runs written and cleared', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const row = (id: string, personId: string, overrides: Partial<AssistantTaskRow>): AssistantTaskRow => ({
        id: `${id}-${run}`,
        personId,
        kind: 'task',
        text: 'Sammanfatta nya fakturor',
        dueAt: null,
        firstDueAt: null,
        every: null,
        on: null,
        state: 'active',
        generation: 1,
        conversationId: null,
        itemId: null,
        ...UNSET,
        createdAt: T0,
        updatedAt: T0,
        ...overrides,
      });
      const timed = row('timed', a, { dueAt: plus(T0, 3600_000), firstDueAt: plus(T0, 3600_000), every: 'week' });
      const signalled = row('signalled', a, { on: 'finance', seenAt: T0 });
      const reminder = row('reminder', a, {
        kind: 'reminder',
        dueAt: plus(T0, 7200_000),
        firstDueAt: plus(T0, 7200_000),
      });
      const conversation = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const item = draft(a, { connector: 'assistant', area: 'uppdrag', actions: [], items: [] });
      await store.transaction(async tx => {
        await tx.insertThread(conversation);
        await tx.insertThread(item);
        for (const t of [signalled, timed, reminder, row('theirs', b, { on: 'finance' })]) await tx.insertTask(t);
      });
      expect(await store.readTask(signalled.id)).toEqual(signalled);
      expect(await store.readTask(timed.id)).toEqual(timed);
      // By kind, the soonest first and a task without a time last; without a kind every one of the person's.
      expect((await store.activeTasks(a, 'task')).map(t => t.id)).toEqual([timed.id, signalled.id]);
      expect((await store.activeTasks(a, 'reminder')).map(t => t.id)).toEqual([reminder.id]);
      expect((await store.activeTasks(a)).map(t => t.id)).toEqual([timed.id, reminder.id, signalled.id]);
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 1, tasks: 2, notes: 0, memory: true });
      // A run set off, waited, carried out, and cleared again; each instant written and read back as an instant.
      await store.transaction(async tx => {
        await tx.updateTask(signalled.id, {
          pendingSince: plus(T0, 1000),
          waitingSince: plus(T0, 2000),
          seenAt: plus(T0, 500),
          updatedAt: plus(T0, 2000),
        });
      });
      expect(await store.readTask(signalled.id)).toEqual({
        ...signalled,
        pendingSince: plus(T0, 1000),
        waitingSince: plus(T0, 2000),
        seenAt: plus(T0, 500),
        updatedAt: plus(T0, 2000),
      });
      await store.transaction(async tx => {
        const locked = await tx.lockTask(signalled.id);
        expect(locked?.pendingSince).toBe(plus(T0, 1000));
        await tx.updateTask(signalled.id, {
          pendingSince: null,
          waitingSince: null,
          lastAt: plus(T0, 3000),
          lastOutcome: 'answered',
          lastConversationId: conversation.id,
          itemId: item.id,
          updatedAt: plus(T0, 3000),
        });
      });
      const ran = {
        ...signalled,
        seenAt: plus(T0, 500),
        lastAt: plus(T0, 3000),
        lastOutcome: 'answered' as const,
        lastConversationId: conversation.id,
        itemId: item.id,
        updatedAt: plus(T0, 3000),
      };
      expect(await store.readTask(signalled.id)).toEqual(ran);
      await store.transaction(async tx => {
        await tx.updateTask(timed.id, { state: 'done', lastOutcome: 'failed', lastAt: plus(T0, 4000), updatedAt: T0 });
      });
      expect(await store.readTask(timed.id)).toMatchObject({ state: 'done', lastOutcome: 'failed' });
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 1, tasks: 1, notes: 0, memory: true });
      expect(await store.transaction(tx => tx.eraseOwn(a))).toEqual({ tasks: 3, notes: 0, memory: 0 });
      expect(await store.activeTasks(b, 'task')).toHaveLength(1);
    });
    test('the person’s memory switch (D176 item 9): on without a row, written and changed in a transaction, theirs alone, and erased', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      expect(await store.memoryOn(a)).toBe(true);
      await store.transaction(tx => tx.setMemory(a, false, T0));
      expect(await store.memoryOn(a)).toBe(false);
      expect(await store.memoryOn(b)).toBe(true);
      expect(await store.transaction(tx => tx.lockOwn(a))).toEqual({ reminders: 0, tasks: 0, notes: 0, memory: false });
      await expect(
        store.transaction(async tx => {
          await tx.setMemory(a, true, plus(T0, 1000));
          throw new Error('rolled back');
        }),
      ).rejects.toThrow('rolled back');
      expect(await store.memoryOn(a)).toBe(false);
      await store.transaction(tx => tx.setMemory(a, true, plus(T0, 2000)));
      expect(await store.memoryOn(a)).toBe(true);
      await store.transaction(tx => tx.setMemory(a, false, plus(T0, 3000)));
      expect(await store.transaction(tx => tx.eraseOwn(a))).toEqual({ tasks: 0, notes: 0, memory: 1 });
      expect(await store.memoryOn(a)).toBe(true);
      expect(await store.transaction(tx => tx.eraseOwn(a))).toEqual({ tasks: 0, notes: 0, memory: 0 });
    });
    test('the newest open pushed item of a connection for a person, raised by its source after an instant (D176 item 9)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const at = (s: number) => plus(T0, s * 1000);
      /** An item its source raised at `raised`, made at `made` (the same instant unless it was raised again since). */
      const item = (person: string, raised: number, overrides: Partial<NewThread> = {}, made = raised) =>
        draft(person, {
          connector: 'finance',
          createdAt: at(made),
          updatedAt: at(raised),
          trigger: { reason: 'Ny', source: 'Ekonomisystemet', at: at(raised), sourceRaisedAt: at(raised) },
          ...overrides,
        });
      await store.transaction(async tx => {
        for (const t of [
          item(a, 1),
          // Source topics are free text, even when they happen to start like local topics.
          item(a, 2, { topic: 'started:source:activity' }),
          // Handled, another connection's, a conversation, another person's: none of them sets a task off.
          item(a, 3, { state: 'handled' }),
          item(a, 4, { connector: 'hr' }),
          item(a, 5, { kind: 'question', topic: 'question' }),
          // A local draft or retry is also pushed, but the connection did not raise it.
          item(a, 6, {
            topic: 'started:finance.report:draft',
            trigger: { reason: 'Utkast', source: 'Ekonomisystemet', at: at(6) },
          }),
          item(a, 7, {
            topic: 'retry:attempt',
            trigger: { reason: 'Nytt försök', source: 'Ekonomisystemet', at: at(7) },
          }),
          item(b, 6),
          // Made long before and raised again by its source since: by when it was raised, never when it was made.
          item(b, 8, {}, -60),
        ])
          await tx.insertThread(t);
      });
      expect(await store.newestPushed(a, 'finance', T0)).toBe(at(2));
      expect(await store.newestPushed(a, 'finance', at(1))).toBe(at(2));
      // Strictly after: the item the task last saw does not set it off again.
      expect(await store.newestPushed(a, 'finance', at(2))).toBeUndefined();
      expect(await store.newestPushed(a, 'hr', T0)).toBe(at(4));
      expect(await store.newestPushed(a, 'phonebook', T0)).toBeUndefined();
      expect(await store.newestPushed(b, 'finance', at(5))).toBe(at(8));
      expect(await store.newestPushed(b, 'finance', at(7))).toBe(at(8));
      expect(await store.newestPushed(b, 'finance', at(8))).toBeUndefined();
      // An item the person put away before the instant, which its source then changes: the change reopens it and moves
      // its trigger (`refresh.ts`), and from then it is raised after the instant.
      const old = item(a, -120, { connector: 'incidents', state: 'handled' });
      await store.transaction(tx => tx.insertThread(old));
      expect(await store.newestPushed(a, 'incidents', T0)).toBeUndefined();
      await store.transaction(tx =>
        tx.updateThread(old.id, {
          state: 'open',
          handledAt: null,
          trigger: {
            reason: 'Källan har ändrat uppgiften. Ny',
            source: 'Avvikelsesystemet',
            at: at(10),
            sourceRaisedAt: at(10),
          },
          updatedAt: at(10),
        }),
      );
      expect(await store.newestPushed(a, 'incidents', T0)).toBe(at(10));
      expect(await store.newestPushed(a, 'incidents', at(10))).toBeUndefined();
      // A reminder neither hides a source change the task has yet to see nor repeats one it already saw.
      await store.transaction(tx =>
        tx.updateThread(old.id, {
          remindedAt: at(20),
          trigger: {
            reason: 'Du bad om en påminnelse · Ny',
            source: 'Avvikelsesystemet',
            at: at(20),
            sourceRaisedAt: at(10),
          },
          updatedAt: at(20),
        }),
      );
      expect(await store.newestPushed(a, 'incidents', T0)).toBe(at(10));
      expect(await store.newestPushed(a, 'incidents', at(10))).toBeUndefined();
      await store.transaction(tx =>
        tx.updateThread(old.id, {
          trigger: {
            reason: 'Källan har ändrat uppgiften. Nyare',
            source: 'Avvikelsesystemet',
            at: at(30),
            sourceRaisedAt: at(30),
          },
          updatedAt: at(30),
        }),
      );
      expect(await store.newestPushed(a, 'incidents', at(10))).toBe(at(30));
    });
    test('what the assistant did for a person (D176 items 8 and 9): its actors’ rows naming them, the newest first, paged by an opaque cursor', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const at = (s: number) => plus(T0, s * 1000);
      const entry = (actor: string, action: string, s: number, owner: string, subject = `assistant-task:x-${s}`) => ({
        actor,
        action,
        subject,
        at: at(s),
        details: { owner },
      });
      const written = [
        entry('assistant:turn', 'assistant.reminder.set', 1, a),
        entry('assistant:reminder', 'assistant.reminder.fired', 2, a),
        // Two at the same instant: the later written first.
        entry('assistant:task', 'assistant.task.ran', 3, a),
        entry('assistant:task', 'assistant.task.failed', 3, a, 'assistant-task:y-3'),
        entry('assistant:turn', 'execution.approved', 4, a, 'execution:e-4'),
        entry('assistant:turn', 'assistant.note.added', 5, a, 'assistant-note:n-5'),
        // Left out: another person's, the person's own hand, a step the person does not read, and a work item the
        // reminder brought, which the reminder's own row already says.
        entry('assistant:turn', 'assistant.reminder.set', 6, b),
        entry(`person:${a}`, 'assistant.reminder.set', 7, a),
        entry('assistant:task', 'assistant.task.due', 8, a),
        entry('assistant:reminder', 'thread.pushed', 9, a, 'thread:t-9'),
      ];
      await store.transaction(async tx => {
        for (const e of written) await tx.writeAudit(e);
      });
      const pages: Array<Awaited<ReturnType<typeof store.assistantActivity>>> = [];
      let after: ConversationCursor | undefined;
      do {
        const page = await store.assistantActivity(a, { ...(after ? { after } : {}), limit: 2 });
        pages.push(page);
        after = page.next ?? undefined;
      } while (after && pages.length < 10);
      expect(pages.map(p => p.rows.length)).toEqual([2, 2, 2]);
      expect(pages.at(-1)!.next).toBeNull();
      const rows = pages.flatMap(p => p.rows);
      expect(rows.map(r => [r.action, r.subject, r.at])).toEqual([
        ['assistant.note.added', 'assistant-note:n-5', at(5)],
        ['execution.approved', 'execution:e-4', at(4)],
        ['assistant.task.failed', 'assistant-task:y-3', at(3)],
        ['assistant.task.ran', 'assistant-task:x-3', at(3)],
        ['assistant.reminder.fired', 'assistant-task:x-2', at(2)],
        ['assistant.reminder.set', 'assistant-task:x-1', at(1)],
      ]);
      expect(rows.every(r => /^\d+$/.test(r.id) && r.details?.owner === a)).toBe(true);
      expect(new Set(rows.map(r => r.id)).size).toBe(6);
      expect(rows[0]).toMatchObject({ actor: 'assistant:turn', details: { owner: a } });
      // Exactly one page: no cursor for the page after it.
      expect((await store.assistantActivity(a, { limit: 6 })).next).toBeNull();
      expect((await store.assistantActivity(b, { limit: 10 })).rows.map(r => r.action)).toEqual([
        'assistant.reminder.set',
      ]);
    });
    test('the person’s own rows and conversations among ids, nobody else’s (D176 items 8 and 9)', async () => {
      const {
        store,
        people: [a, b],
      } = await make();
      const run = unique();
      const task = (id: string, personId: string): AssistantTaskRow => ({
        id: `${id}-${run}`,
        personId,
        kind: 'reminder',
        text: 'Ring Bo',
        dueAt: plus(T0, 3600_000),
        firstDueAt: plus(T0, 3600_000),
        every: null,
        on: null,
        state: 'cancelled',
        generation: 1,
        conversationId: null,
        itemId: null,
        ...UNSET,
        createdAt: T0,
        updatedAt: T0,
      });
      const note = (id: string, personId: string): AssistantNoteRow => ({
        id: `${id}-${run}`,
        personId,
        text: 'Gillar te.',
        conversationId: null,
        createdAt: T0,
      });
      const mine = task('mine', a),
        theirs = task('theirs', b),
        kept = note('kept', a),
        other = note('other', b);
      const conversation = draft(a, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      const card = draft(a);
      const elsewhere = draft(b, { kind: 'question', topic: 'question', connector: 'clew', area: 'fragor' });
      await store.transaction(async tx => {
        for (const t of [conversation, card, elsewhere]) await tx.insertThread(t);
        for (const t of [mine, theirs]) await tx.insertTask(t);
        for (const n of [kept, other]) await tx.insertNote(n);
      });
      expect(
        await store.ownRows(a, { tasks: [mine.id, theirs.id, 'nobody-' + run], notes: [kept.id, other.id] }),
      ).toEqual({ tasks: [mine], notes: [kept] });
      expect(await store.ownRows(a, { tasks: [], notes: [] })).toEqual({ tasks: [], notes: [] });
      expect(
        (await store.conversationsHeld(a, [conversation.id, card.id, elsewhere.id, 'nobody-' + run])).sort(),
      ).toEqual([conversation.id]);
      expect(await store.conversationsHeld(a, [])).toEqual([]);
    });
  });
}
