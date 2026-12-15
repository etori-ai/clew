import { isDeepStrictEqual } from 'node:util';
import { stockholmDate, unresolvedExecution, type Thread } from '@clew/contracts';
import type {
  AssistantNoteRow,
  AssistantTaskRow,
  AuditEntry,
  JobInput,
  ThreadStore,
  ThreadTx,
  TimerIntent,
  WorkflowStart,
} from '../model';
import { admitAttention, type AttentionDay } from '../attention-domain';
import {
  ACTIVITY_KINDS,
  ASSISTANT_ACTORS,
  marksRecordDraft,
  namedAmong,
  namedSubjects,
  reminderWorkflowId,
  withoutSubject,
} from '../domain';

/**
 * The store in memory: the unit tests' adapter (D25). Same contract as Postgres, held to it by `tests/store-contract.ts`.
 * A transaction is a snapshot: when the callback throws, every write since the snapshot is gone, the audit row and the
 * workflow starts included. `audit`, `jobs`, `enqueued` and `cancelled` are exposed so a test can assert what a mutation
 * recorded and which workflows it started or ended (D86).
 */
export interface MemoryThreadStore extends ThreadStore {
  audit: AuditEntry[];
  /** What the person is due to be told, by delivery id. */
  deliveries: string[];
  /** The deliveries admitted for a person and when each is due (D47): Postgres's `attention_delivery`. */
  admitted(personId: string): Array<{ id: string; threadId: string; kind: 'automatic' | 'reminder'; dueAt: string }>;
  /** The person's attention day at `at`, as `postgresAttention().day` reads it. */
  day(personId: string, at: string): { used: number; bundledUntil: string | null };
  jobs: JobInput[];
  /** Every workflow start committed through `enqueue`, in order. */
  enqueued: WorkflowStart[];
  /** Every workflow id whose wait a committed transaction ended: a cancelled timer or a replaced generation. */
  cancelled: string[];
  /** Every thread with its owner, for assertions that need to see across people. */
  dump(): Array<{ personId: string; thread: Thread }>;
}
export function memoryThreadStore(): MemoryThreadStore {
  let threads = new Map<string, { personId: string; thread: Thread }>();
  let audit: AuditEntry[] = [];
  let jobs: JobInput[] = [];
  let enqueued: WorkflowStart[] = [];
  const cancelled: string[] = [];
  let ended: string[] = [];
  let timerRows = new Map<string, TimerIntent>();
  let days = new Map<string, AttentionDay>(),
    deliveries = new Map<
      string,
      { id: string; personId: string; threadId: string; kind: 'automatic' | 'reminder'; dueAt: string }
    >();
  // The assistant's own data (D176 item 9). A thread's removal leaves a reference to it null, as Postgres's `set null`.
  let taskRows = new Map<string, AssistantTaskRow>();
  let noteRows = new Map<string, AssistantNoteRow>();
  let memoryRows = new Map<string, { on: boolean; updatedAt: string }>();
  const forget = (threadId: string) => {
    for (const task of taskRows.values()) {
      if (task.conversationId === threadId) task.conversationId = null;
      if (task.itemId === threadId) task.itemId = null;
      if (task.lastConversationId === threadId) task.lastConversationId = null;
    }
    for (const note of noteRows.values()) if (note.conversationId === threadId) note.conversationId = null;
  };
  /** An instant compared as Postgres compares it, with a missing one after every other (`NULLS LAST`). */
  const soonest = (a: string | null, b: string | null) =>
    a === b ? 0 : a === null ? 1 : b === null ? -1 : Date.parse(a) - Date.parse(b);
  let messageSequence = 0;
  let transactions = Promise.resolve();
  const handoverTurns = new Set<string>();
  const copy = <T>(value: T): T => structuredClone(value);
  // Same decision fields as the PostgreSQL trigger. A message alone leaves the content revision alone.
  const revised = (old: Thread, next: Thread): Thread => {
    const fields = [
      'title',
      'summary',
      'actions',
      'items',
      'subjects',
      'deadline',
      'waitingOn',
      'handOn',
      'handedOn',
      'state',
    ] as const;
    return fields.some(key => !isDeepStrictEqual(old[key], next[key]))
      ? { ...next, decisionRevision: (old.decisionRevision ?? 0) + 1 }
      : next;
  };
  const withTimers = (thread: Thread): Thread => {
    const timers = [...timerRows.values()]
      // Only the person's own timers are theirs to see and cancel; `obligation` and `due` are the system's (D30, D96).
      .filter(
        (t): t is TimerIntent & { kind: 'reminder' | 'snooze' } =>
          t.threadId === thread.id &&
          (t.kind === 'reminder' || t.kind === 'snooze') &&
          ['active', 'blocked'].includes(t.state),
      )
      .map(t => ({
        kind: t.kind,
        dueAt: t.dueAt,
        // The start commits with the row (D86), so an active timer is scheduled; `queued` is the retired outbox's state.
        state: (t.state === 'blocked' ? 'blocked' : 'scheduled') as 'blocked' | 'scheduled' | 'queued',
      }));
    return copy({ ...thread, ...(timers.length ? { timers } : {}) });
  };
  const own = (personId: string, id: string) => {
    const row = threads.get(id);
    return row && row.personId === personId ? row : undefined;
  };
  /** One open pushed thread a person and topic (`thread_open_topic`): the one other than `except` that holds it. */
  const holderOf = (personId: string, topic: string, except?: string) =>
    [...threads.values()].find(
      r =>
        r.personId === personId &&
        r.thread.id !== except &&
        r.thread.topic === topic &&
        r.thread.state === 'open' &&
        r.thread.kind === 'pushed',
    )?.thread.id;
  const topicHeld = (personId: string, topic: string, except?: string) =>
    holderOf(personId, topic, except) !== undefined;
  /** Whether opening this row would make it a second open pushed thread on its topic. */
  const reopensHeldTopic = (row: { personId: string; thread: Thread }, state: Thread['state'] | undefined) =>
    state === 'open' &&
    row.thread.state !== 'open' &&
    row.thread.kind === 'pushed' &&
    topicHeld(row.personId, row.thread.topic, row.thread.id);
  const tx: ThreadTx = {
    async admitDelivery(input) {
      if (deliveries.has(input.id)) return;
      let dueAt = input.at;
      if (input.kind === 'automatic') {
        const next = admitAttention(days.get(input.personId), input.personId, input.at);
        days.set(input.personId, next);
        dueAt = next.dueAt;
      }
      const { id, personId, threadId, kind } = input;
      deliveries.set(id, { id, personId, threadId, kind, dueAt });
    },
    async readTimer(id) {
      return copy(timerRows.get(id));
    },
    async scheduleTimer(input) {
      const timer: TimerIntent = {
        ...copy(input),
        generation: (timerRows.get(input.id)?.generation ?? 0) + 1,
        state: 'active',
        reason: null,
        deliveredGeneration: null,
        deliveredState: null,
        attempt: 0,
        nextAt: input.requestedAt,
        leaseUntil: null,
      };
      timerRows.set(timer.id, timer);
      if (timer.generation > 1) ended.push(reminderWorkflowId({ id: timer.id, generation: timer.generation - 1 }));
      return copy(timer);
    },
    async cancelTimer(id, at, generation) {
      const t = timerRows.get(id);
      if (!t || !['active', 'blocked'].includes(t.state) || (generation !== undefined && t.generation !== generation))
        return false;
      timerRows.set(id, { ...t, state: 'cancelled', reason: null, nextAt: at, leaseUntil: null, attempt: 0 });
      ended.push(reminderWorkflowId(t));
      return true;
    },
    async enqueue(start) {
      if (!enqueued.some(s => s.id === start.id)) enqueued.push(copy(start));
    },
    async updateTimer(t) {
      if (timerRows.get(t.id)?.generation === t.generation) timerRows.set(t.id, copy(t));
    },
    async lockThreadById(id) {
      const row = threads.get(id);
      return row ? withTimers(row.thread) : undefined;
    },
    async lockThread(personId, id) {
      const row = own(personId, id);
      return row ? withTimers(row.thread) : undefined;
    },
    async insertThread(thread) {
      // A thread names no entity of its own unless it says so, as Postgres reads an empty column back (D97).
      const { personId, subjects, ...rest } = thread;
      if (rest.kind === 'pushed' && rest.state === 'open' && topicHeld(personId, rest.topic)) return false;
      // An id already taken is no new thread, as the primary key refuses it on PostgreSQL: the first stays as it was.
      if (threads.has(rest.id)) return false;
      threads.set(rest.id, {
        personId,
        thread: {
          ...copy(rest),
          ...(subjects?.length ? { subjects: copy(subjects) } : {}),
          receipt: null,
          handledAt: null,
          remindedAt: null,
          snoozedUntil: null,
          messages: [],
          proposals: [],
        },
      });
      return true;
    },
    async updateThread(id, patch) {
      const row = threads.get(id);
      if (!row) return;
      // As the unique index `thread_open_topic` refuses it in Postgres (DE-L9).
      if (reopensHeldTopic(row, patch.state))
        throw Object.assign(new Error('duplicate key value violates unique constraint "thread_open_topic"'), {
          code: '23505',
          constraint_name: 'thread_open_topic',
        });
      // An offer or a hand-over taken off the card is absent on the thread, as Postgres reads a null column back (D139).
      const { handOn, handedOn, ...rest } = copy(patch);
      const next = { ...row.thread, ...rest };
      if (handOn !== undefined) {
        if (handOn) next.handOn = handOn;
        else delete next.handOn;
      }
      if (handedOn !== undefined) {
        if (handedOn) next.handedOn = handedOn;
        else delete next.handedOn;
      }
      row.thread = revised(row.thread, next);
    },
    async reopenThread(id, patch) {
      const row = threads.get(id);
      if (!row || reopensHeldTopic(row, 'open')) return false;
      await tx.updateThread(id, { ...patch, state: 'open' });
      return true;
    },
    async topicHolder(id) {
      const row = threads.get(id);
      return row?.thread.kind === 'pushed' ? holderOf(row.personId, row.thread.topic, id) : undefined;
    },
    async addMessage(threadId, message) {
      const row = threads.get(threadId);
      if (!row) throw new Error(`Thread ${threadId} does not exist.`);
      // A question's turn key is written once, as Postgres's unique index holds it (WD-L3).
      const turn = message.role === 'user' ? message.meta?.turn : undefined;
      if (
        turn !== undefined &&
        [...threads.values()].some(r => r.thread.messages.some(m => m.role === 'user' && m.meta?.turn === turn))
      )
        throw new Error(`A question with turn key ${turn} is already written.`);
      row.thread.messages.push({
        id: `message-${++messageSequence}`,
        role: message.role,
        body: message.body,
        createdAt: message.at,
        ...(message.meta ? { meta: message.meta } : {}),
      });
      row.thread.updatedAt = message.at;
    },
    async markRecordDraftSent(mark) {
      const row = threads.get(mark.conversationId);
      if (!row || row.personId !== mark.personId || row.thread.kind !== 'question') return false;
      const message = row.thread.messages.find(m => m.id === mark.messageId);
      const drafted = message?.meta?.recordDraft;
      if (!message?.meta || !drafted || !marksRecordDraft(drafted, mark)) return false;
      message.meta = { ...message.meta, recordDraft: { ...drafted, sent: { threadId: mark.threadId } } };
      return true;
    },
    async writeAudit(entry) {
      audit.push(copy(entry));
    },
    async scheduleJob(job) {
      if (!jobs.some(j => j.id === job.id)) jobs.push(copy(job));
    },
    // The index from entity to cards is the threads' own rows here, read as Postgres reads its index (D97).
    async eraseSubject(subject) {
      const erased = { cards: 0, rows: 0, cardSubjects: 0 };
      for (const row of threads.values()) {
        const left = withoutSubject(row.thread, subject);
        if (!left) continue;
        const { subjects, erased: counts, items } = left;
        const { subjects: _, ...thread } = row.thread;
        row.thread = revised(row.thread, { ...thread, items, ...(subjects.length ? { subjects } : {}) });
        erased.cards++;
        erased.rows += counts.rows;
        erased.cardSubjects += counts.cardSubjects;
      }
      return erased;
    },
    async eraseConversationsBeside(personId) {
      const erased = { conversations: 0, messages: 0 };
      for (const [id, { thread }] of threads) {
        const open = thread.askedBeside?.thing;
        if (thread.kind !== 'question' || open?.kind !== 'person' || open.id !== personId) continue;
        threads.delete(id);
        forget(id);
        erased.conversations++;
        erased.messages += thread.messages.length;
      }
      return erased;
    },
    // Transactions run one after the other here, so the counts alone hold the limit.
    async lockOwn(personId) {
      const active = (kind: AssistantTaskRow['kind']) =>
        [...taskRows.values()].filter(t => t.personId === personId && t.state === 'active' && t.kind === kind).length;
      return {
        reminders: active('reminder'),
        tasks: active('task'),
        notes: [...noteRows.values()].filter(n => n.personId === personId).length,
        memory: memoryRows.get(personId)?.on ?? true,
      };
    },
    async setMemory(personId, on, at) {
      memoryRows.set(personId, { on, updatedAt: at });
    },
    async insertTask(task) {
      if (taskRows.has(task.id)) throw new Error(`The task ${task.id} already exists.`);
      taskRows.set(task.id, copy(task));
    },
    async lockTask(id) {
      return copy(taskRows.get(id));
    },
    async updateTask(id, patch) {
      const task = taskRows.get(id);
      if (task) taskRows.set(id, { ...task, ...copy(patch) });
    },
    async insertNote(note) {
      if (noteRows.has(note.id)) throw new Error(`The note ${note.id} already exists.`);
      noteRows.set(note.id, copy(note));
    },
    async deleteNote(personId, id) {
      const note = noteRows.get(id);
      if (!note || note.personId !== personId) return undefined;
      noteRows.delete(id);
      return copy(note);
    },
    async eraseOwn(personId) {
      const erased = { tasks: 0, notes: 0, memory: memoryRows.delete(personId) ? 1 : 0 };
      for (const [id, task] of taskRows)
        if (task.personId === personId) {
          taskRows.delete(id);
          erased.tasks++;
        }
      for (const [id, note] of noteRows)
        if (note.personId === personId) {
          noteRows.delete(id);
          erased.notes++;
        }
      return erased;
    },
  };
  const store: MemoryThreadStore = {
    readTimer: tx.readTimer,
    get audit() {
      return audit;
    },
    get deliveries() {
      return [...deliveries.keys()];
    },
    admitted: personId =>
      [...deliveries.values()]
        .filter(d => d.personId === personId)
        .map(({ id, threadId, kind, dueAt }) => ({ id, threadId, kind, dueAt })),
    day(personId, at) {
      const d = days.get(personId);
      return d?.id === personId + ':' + stockholmDate(at)
        ? { used: d.used, bundledUntil: d.dueAt > at ? d.dueAt : null }
        : { used: 0, bundledUntil: null };
    },
    get jobs() {
      return jobs;
    },
    get enqueued() {
      return enqueued;
    },
    get cancelled() {
      return cancelled;
    },
    dump: () => [...threads.values()].map(copy),
    async listThreads(personId, now) {
      const since = Date.parse(now) - 7 * 86400_000;
      const mine = [...threads.values()].filter(
        r =>
          r.personId === personId &&
          (r.thread.state === 'open' || unresolvedExecution(r.thread) || Date.parse(r.thread.updatedAt) >= since),
      );
      const work = (r: { thread: Thread }) =>
        r.thread.kind === 'pushed' && (r.thread.state === 'open' || unresolvedExecution(r.thread));
      // The history is the 50 with the latest activity, then the greatest id, as Postgres picks them; the list is newest
      // first by creation.
      const history = mine
        .filter(r => !work(r))
        .sort(
          (a, b) =>
            Date.parse(b.thread.updatedAt) - Date.parse(a.thread.updatedAt) ||
            (a.thread.id < b.thread.id ? 1 : a.thread.id > b.thread.id ? -1 : 0),
        )
        .slice(0, 50);
      return [...mine.filter(work), ...history]
        .sort((a, b) => Date.parse(b.thread.createdAt) - Date.parse(a.thread.createdAt))
        .map(r => withTimers(r.thread));
    },
    async listConversations(personId, { after, limit }) {
      const newest = (a: Thread, b: Thread) =>
        Date.parse(b.updatedAt) - Date.parse(a.updatedAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
      const all = [...threads.values()]
        .filter(r => r.personId === personId && r.thread.kind === 'question')
        .map(r => r.thread)
        .sort(newest)
        .filter(t => !after || newest(t, { ...t, id: after.id, updatedAt: after.at }) > 0);
      const page = all.slice(0, limit);
      const last = page.at(-1);
      return {
        threads: page.map(withTimers),
        next: all.length > limit && last ? { at: last.updatedAt, id: last.id } : null,
      };
    },
    async claimHandover(turn) {
      if (handoverTurns.has(turn)) return false;
      handoverTurns.add(turn);
      return true;
    },
    async turnWritten(turn) {
      const row = [...threads.values()].find(r =>
        r.thread.messages.some(m => m.role === 'user' && m.meta?.turn === turn),
      );
      return row ? { personId: row.personId, threadId: row.thread.id } : undefined;
    },
    async readThread(personId, id) {
      const row = own(personId, id);
      return row ? withTimers(row.thread) : undefined;
    },
    async readThreadById(id) {
      const row = threads.get(id);
      return row ? withTimers(row.thread) : undefined;
    },
    async openThread(personId, topic) {
      const row = [...threads.values()].find(
        r => r.personId === personId && r.thread.topic === topic && r.thread.state === 'open',
      );
      return row ? withTimers(row.thread) : undefined;
    },
    async threadsNaming(personId, subjects) {
      return [...threads.values()]
        .filter(
          r =>
            r.personId === personId &&
            r.thread.kind === 'pushed' &&
            (r.thread.state === 'open' || unresolvedExecution(r.thread)),
        )
        .map(r => ({ thread: r.thread, subjects: namedAmong(namedSubjects(r.thread), subjects) }))
        .filter(r => r.subjects.length)
        .sort((a, b) => Date.parse(b.thread.createdAt) - Date.parse(a.thread.createdAt))
        .map(r => ({ thread: withTimers(r.thread), subjects: r.subjects }));
    },
    async history(subjects, limit) {
      // Oldest first by time, then in the order written, as Postgres orders by its timestamp and serial id.
      const rows = audit
        .map((entry, at) => ({ entry, at }))
        .filter(r => subjects.includes(r.entry.subject))
        .sort((a, b) => Date.parse(a.entry.at) - Date.parse(b.entry.at) || a.at - b.at)
        .map(r => copy(r.entry));
      return rows.slice(Math.max(0, rows.length - limit));
    },
    async readTask(id) {
      return copy(taskRows.get(id));
    },
    async activeTasks(personId, kind) {
      return [...taskRows.values()]
        .filter(t => t.personId === personId && t.state === 'active' && (!kind || t.kind === kind))
        .sort((a, b) => soonest(a.dueAt, b.dueAt) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
        .map(copy);
    },
    async notes(personId) {
      return [...noteRows.values()]
        .filter(n => n.personId === personId)
        .sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt) || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
        .map(copy);
    },
    async memoryOn(personId) {
      return memoryRows.get(personId)?.on ?? true;
    },
    async newestPushed(personId, connector, after) {
      // When the source last raised an item is the instant in its trigger: its making, or the source's last change.
      // The person's own reminder on an item moves the trigger too, to the instant it marks the item reminded at, and
      // that is no raising by the source.
      const raised = [...threads.values()]
        .filter(
          r =>
            r.personId === personId &&
            r.thread.kind === 'pushed' &&
            r.thread.state === 'open' &&
            r.thread.connector === connector &&
            Date.parse(r.thread.trigger.at) > Date.parse(after) &&
            !(r.thread.remindedAt && Date.parse(r.thread.remindedAt) === Date.parse(r.thread.trigger.at)),
        )
        .map(r => Date.parse(r.thread.trigger.at));
      return raised.length ? new Date(Math.max(...raised)).toISOString() : undefined;
    },
    async assistantActivity(personId, { after, limit }) {
      // An audit row's id is its place in the log, counted from 1, as Postgres's serial counts.
      const newest = (a: { at: string; id: number }, b: { at: string; id: number }) =>
        Date.parse(b.at) - Date.parse(a.at) || b.id - a.id;
      const actors: readonly string[] = ASSISTANT_ACTORS;
      const rows = audit
        .map((entry, index) => ({ entry, at: entry.at, id: index + 1 }))
        .filter(
          r =>
            actors.includes(r.entry.actor) &&
            r.entry.action in ACTIVITY_KINDS &&
            r.entry.details?.owner === personId &&
            (!after || newest(r, { at: after.at, id: Number(after.id) }) > 0),
        )
        .sort(newest);
      const page = rows.slice(0, limit);
      const last = page.at(-1);
      return {
        rows: page.map(r => ({ ...copy(r.entry), id: String(r.id) })),
        next: rows.length > limit && last ? { at: last.at, id: String(last.id) } : null,
      };
    },
    async ownRows(personId, ids) {
      return {
        tasks: ids.tasks
          .map(id => taskRows.get(id))
          .filter((t): t is AssistantTaskRow => t?.personId === personId)
          .map(copy),
        notes: ids.notes
          .map(id => noteRows.get(id))
          .filter((n): n is AssistantNoteRow => n?.personId === personId)
          .map(copy),
      };
    },
    async conversationsHeld(personId, ids) {
      return [...new Set(ids)].filter(id => {
        const row = threads.get(id);
        return row?.personId === personId && row.thread.kind === 'question';
      });
    },
    async transaction(fn) {
      const previous = transactions;
      let release!: () => void;
      transactions = new Promise<void>(resolve => {
        release = resolve;
      });
      await previous;
      const snapshot = {
        threads: copy(threads),
        audit: copy(audit),
        jobs: copy(jobs),
        enqueued: copy(enqueued),
        timerRows: copy(timerRows),
        days: copy(days),
        deliveries: copy(deliveries),
        tasks: copy(taskRows),
        notes: copy(noteRows),
        memory: copy(memoryRows),
      };
      ended = [];
      try {
        const result = await fn(tx);
        // Committed: the waits this transaction ended are cancelled afterwards, as the Postgres store does.
        cancelled.push(...ended);
        return result;
      } catch (error) {
        threads = snapshot.threads;
        audit = snapshot.audit;
        jobs = snapshot.jobs;
        enqueued = snapshot.enqueued;
        timerRows = snapshot.timerRows;
        days = snapshot.days;
        deliveries = snapshot.deliveries;
        taskRows = snapshot.tasks;
        noteRows = snapshot.notes;
        memoryRows = snapshot.memory;
        throw error;
      } finally {
        release();
      }
    },
  };
  return store;
}
