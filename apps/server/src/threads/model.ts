import type { MessageMeta, Recurrence, Subject, Thread } from '@clew/contracts';

/**
 * The ports of the stream (D25): what a use case may read, and what it may write inside one transaction. The
 * Postgres adapter (`adapters/postgres.ts`) is what the server runs; the memory adapter (`adapters/memory.ts`) is
 * what the unit tests run against, and the store contract test (`tests/store-contract.ts`) holds both to the same
 * behaviour. Every instant is an ISO string handed in by the use case, never read from a clock in here, so a test
 * decides what time it is.
 */

/** A thread as a use case creates it. The store adds nothing: timestamps and ids come from the caller. */
export interface NewThread extends Omit<
  Thread,
  'messages' | 'proposals' | 'receipt' | 'handledAt' | 'remindedAt' | 'snoozedUntil'
> {
  personId: string;
}
export type ThreadPatch = Partial<
  Pick<
    Thread,
    | 'state'
    | 'title'
    | 'summary'
    | 'items'
    | 'actions'
    | 'deadline'
    | 'waitingOn'
    | 'receipt'
    | 'handledAt'
    | 'updatedAt'
    | 'trigger'
    | 'remindedAt'
    | 'snoozedUntil'
    | 'handover'
    | 'askedBeside'
    | 'execution'
  >
> & {
  /** The source's offer to hand the card on (D139), or null to take it off the card. */
  handOn?: Thread['handOn'] | null;
  /** The person's having handed the card on (D139), or null once that no longer stands. */
  handedOn?: Thread['handedOn'] | null;
};
export interface NewMessage {
  role: 'assistant' | 'user';
  body: string;
  at: string;
  meta?: MessageMeta;
}
/**
 * An assistant's draft about a record (D137) that the person sent as a work item: the conversation's message that keeps
 * it, whose conversation it must be, the action and the record it must be a draft of, and the work item it became.
 */
export interface RecordDraftSent {
  personId: string;
  conversationId: string;
  messageId: string;
  /** The action, as `RecordDraft.capability`. */
  capability: string;
  /** The record by its read and the input it was made with, as `RecordDraft.record`. */
  record: { capability: string; input: Record<string, unknown> };
  threadId: string;
}
export interface AuditEntry {
  actor: string;
  action: string;
  subject: string;
  at: string;
  details?: Record<string, unknown>;
}
export interface JobInput {
  id: string;
  kind: string;
  runAt: string;
  payload?: Record<string, unknown>;
}

/**
 * What a timer is for. `reminder` and `snooze` are the person's own (D17, D29): the only kinds a thread lists in
 * `Thread.timers`, the only kinds the reminder path fires, and the person may cancel them. `obligation` keeps a calendar
 * follow-up's time (D30), `due` brings an action point's card back the morning after its due date (D96 item 5) and
 * `dialogue-due` does the same for a dated activity of the follow-up dialogue (D118), and `boarding` for an item of an
 * introduction or leaving plan (D124); they are the system's, never shown as the person's timers, and each is fired by
 * its own module.
 */
export type TimerKind = 'reminder' | 'snooze' | 'obligation' | 'due' | 'dialogue-due' | 'boarding';
/** One current desired timer per purpose and thread. Generation fences every old workflow. The delivery columns (`deliveredGeneration`, `deliveredState`, `attempt`, `nextAt`, `leaseUntil`) are the retired outbox's and stay as evidence (D86). */
export interface TimerIntent {
  id: string;
  personId: string;
  threadId: string;
  kind: TimerKind;
  generation: number;
  unitId: string;
  authorizationVersion: string;
  dueAt: string;
  requestedAt: string;
  state: 'active' | 'cancelled' | 'fired' | 'blocked';
  reason: string | null;
  deliveredGeneration: number | null;
  deliveredState: string | null;
  attempt: number;
  nextAt: string;
  leaseUntil: string | null;
}
export type NewTimerIntent = Pick<
  TimerIntent,
  'id' | 'personId' | 'threadId' | 'kind' | 'unitId' | 'authorizationVersion' | 'dueAt' | 'requestedAt'
>;
/**
 * A durable workflow start, committed with the intent it serves (D86): the registered workflow's name, its stable id
 * (`<timer id>:v2:<generation>` for a reminder) and one JSON input. The Postgres adapter enqueues it on the
 * transaction's own connection; the memory adapter records it for the unit tests.
 */
export interface WorkflowStart {
  workflow: string;
  id: string;
  input: unknown;
}

/**
 * A task of the assistant's for a person (D176 item 9), as the store keeps it: a reminder, or a standing task
 * ("uppdrag"). It waits with no thread; each generation that has a time has one scheduled job
 * (`assistant-task:<id>:<generation>`), written with the generation, which does nothing unless the row is `active`,
 * has that generation and is due. A reminder always has a time. A standing task has either a time (`dueAt`, again with
 * `every`) or a connection that sets it off (`on`), never both (`assistant_task_set_off`). Every instant is an ISO
 * string.
 */
export interface AssistantTaskRow {
  id: string;
  personId: string;
  kind: 'reminder' | 'task';
  text: string;
  /** When its time next comes; null on a standing task a connection sets off. */
  dueAt: string | null;
  /** The first time it was due: what a recurrence keeps its local time and its day of the month from. */
  firstDueAt: string | null;
  every: Recurrence | null;
  /** A standing task set off by a connection: that connector's id. */
  on: string | null;
  state: 'active' | 'done' | 'cancelled' | 'blocked';
  generation: number;
  /** The conversation it was set in, while that conversation exists. */
  conversationId: string | null;
  /** The work item its latest occurrence became, while that item exists. */
  itemId: string | null;
  /** A standing task: since when it has been set off and not yet carried out (at most one such run). */
  pendingSince: string | null;
  /** Exclusive worker lease for the pending run. A successor must claim a strictly later deadline. */
  runUntil?: string | null;
  /** A standing task: since when that run has waited for the person to be present (D103 item 4). */
  waitingSince: string | null;
  /**
   * A standing task a connection sets off: the creation of the newest work item of that connection that has set it
   * off, or the task's own creation; only an item created after it sets the task off again.
   */
  seenAt: string | null;
  /** A standing task: when it was last carried out, how it went, and the conversation its answer stands in. */
  lastAt: string | null;
  lastOutcome: 'answered' | 'failed' | null;
  lastConversationId: string | null;
  createdAt: string;
  updatedAt: string;
}
export type AssistantTaskPatch = Partial<
  Pick<
    AssistantTaskRow,
    | 'state'
    | 'generation'
    | 'dueAt'
    | 'itemId'
    | 'pendingSince'
    | 'runUntil'
    | 'waitingSince'
    | 'seenAt'
    | 'lastAt'
    | 'lastOutcome'
    | 'lastConversationId'
  >
> & {
  updatedAt: string;
};
/** An audit row as the assistant's activity reads it (D176 items 8 and 9): its own id, which a page's cursor names. */
export interface AuditRow extends AuditEntry {
  id: string;
}
/** A note the assistant keeps about a person because they asked it to remember something (D176 item 9). */
export interface AssistantNoteRow {
  id: string;
  personId: string;
  text: string;
  /** The conversation it was written in, while that conversation exists. */
  conversationId: string | null;
  createdAt: string;
}
/**
 * How much of the assistant's own data a person holds: their active reminders, their active standing tasks and their
 * notes, and whether the assistant may keep new notes (their switch, on unless they turned it off).
 */
export interface OwnCounts {
  reminders: number;
  tasks: number;
  notes: number;
  memory: boolean;
}

/** What a reminder timer carries back when it fires (D17). Declared here so the workflow, the activity and the use case share one shape. */
export interface ReminderInput {
  personId: string;
  threadId: string;
  title: string;
  area: string;
  seconds: number;
  requestedAt: string;
  /** This timer belongs to a snooze (D29). The name stays for the workflows already running; since D49 it no longer means a quiet return. */ silent?: boolean;
}

/** Writes inside one transaction. The audit row of a mutation is written through the same `tx`, so it commits or rolls back with the rest. */
export interface ThreadTx {
  admitDelivery(input: {
    id: string;
    personId: string;
    threadId: string;
    kind: 'automatic' | 'reminder';
    at: string;
  }): Promise<void>;
  /** The person's thread, held against concurrent writers until the transaction ends (a row lock in Postgres). */
  lockThreadById(id: string): Promise<Thread | undefined>;
  lockThread(personId: string, id: string): Promise<Thread | undefined>;
  /**
   * False when an open pushed thread with the same topic already exists for the person (the scan is idempotent), or
   * when a thread already has the id; the existing thread is left as it was.
   */
  insertThread(thread: NewThread): Promise<boolean>;
  /**
   * The patch, as it is. A patch that opens a pushed thread again while another open pushed thread of the person holds
   * its topic is refused, as a second insert is (one open card a topic, the unique index `thread_open_topic`): a
   * reopen goes through `reopenThread`, which says so instead of throwing.
   */
  updateThread(id: string, patch: ThreadPatch): Promise<void>;
  /**
   * Open the thread again with the patch (an undo of Avfärda, a reminder that brings it back); false, and nothing
   * written, when another open pushed thread of the person holds its topic, as an insert is refused (DE-L9).
   */
  reopenThread(id: string, patch: Omit<ThreadPatch, 'state' | 'items'>): Promise<boolean>;
  /**
   * The id of the other open pushed thread of this thread's person on its topic, which a reopen of it is refused for
   * (DE-L9); undefined when none holds it.
   */
  topicHolder(id: string): Promise<string | undefined>;
  addMessage(threadId: string, message: NewMessage): Promise<void>;
  /**
   * Mark an assistant's draft about a record as sent (D137): the message's `recordDraft` gets `sent: { threadId }` and
   * nothing else moves, not even the conversation's `updatedAt`. Only when the conversation is a `question` of
   * `personId`'s, the message is in it, and its draft is of the same action about the same record (the read, and the
   * input as a JSON value, its keys in any order) and not marked yet; anything else writes nothing. True when it marked:
   * of two marks of one draft, one does.
   */
  markRecordDraftSent(mark: RecordDraftSent): Promise<boolean>;
  writeAudit(entry: AuditEntry): Promise<void>;
  /** Idempotent by job id. */
  scheduleJob(job: JobInput): Promise<void>;
  readTimer(id: string): Promise<TimerIntent | undefined>;
  /** The caller holds the thread lock. Replacing increments generation; the previous generation's workflow is cancelled after commit, best effort, and the fence covers a cancel that does not arrive. */
  scheduleTimer(input: NewTimerIntent): Promise<TimerIntent>;
  /** Optional generation makes an old toast harmless after replacement. A cancelled timer's workflow is cancelled after commit the same way. */
  cancelTimer(id: string, at: string, generation?: number): Promise<boolean>;
  updateTimer(timer: TimerIntent): Promise<void>;
  /** Start a durable workflow with this commit (D86): rolled back with it, dequeued by the engine once committed. Idempotent by workflow id. */
  enqueue(start: WorkflowStart): Promise<void>;
  /**
   * Remove one entity from every thread of every person (D97): the `subject` of each row that names it and the thread's
   * own subject, with the index rows, the rows' text left as the source wrote it. A person is named by Clew's key, their
   * id, compared exactly (D122). Neither `updatedAt` nor anything the person decided on moves.
   */
  eraseSubject(subject: Subject): Promise<SubjectErasure>;
  /**
   * Delete whole every conversation asked beside this person's page (D136 item 8): each thread of kind `question` whose
   * `askedBeside.thing` is the person, by Clew's key, their id, compared exactly (D122), whoever asked it, with its
   * messages. A conversation beside a unit or a record is left, whatever its input names.
   */
  eraseConversationsBeside(personId: string): Promise<ConversationErasure>;
  /**
   * The assistant's own data of the person's (D176 item 9) held against every other writer of it until the transaction
   * ends (an advisory lock in Postgres), and how much of it they hold: their active reminders, their active standing
   * tasks, their notes, and whether new notes may be kept. What a limit and the switch are checked against, so two
   * writes at once cannot both pass it.
   */
  lockOwn(personId: string): Promise<OwnCounts>;
  /** Whether the assistant may keep new notes about the person (`assistant_memory`), as of `at`. */
  setMemory(personId: string, on: boolean, at: string): Promise<void>;
  /** A new task, as it is. */
  insertTask(task: AssistantTaskRow): Promise<void>;
  /** A task by its id, whoever's it is, held against concurrent writers until the transaction ends. */
  lockTask(id: string): Promise<AssistantTaskRow | undefined>;
  /** The patch, as it is. */
  updateTask(id: string, patch: AssistantTaskPatch): Promise<void>;
  /** A new note, as it is. */
  insertNote(note: AssistantNoteRow): Promise<void>;
  /** Remove one of the person's notes: the note removed, or undefined when the person has none by that id. */
  deleteNote(personId: string, id: string): Promise<AssistantNoteRow | undefined>;
  /**
   * Remove this person's tasks, notes, personal mandates and memory switch on operator erasure.
   * Counts only. The optional mandate count is returned when any were erased.
   */
  eraseOwn(personId: string): Promise<{ tasks: number; notes: number; memory: number; mandates?: number }>;
}
/**
 * Whose a source's key is (D122, composition: the people module's user reads). A row or an action arrives naming a person
 * by the source's key, their user name (D96 talks item 8), and Clew keeps the person's id; a started action's id is
 * resolved back to the user name when the person decides.
 */
export interface PersonKeys {
  /** Who holds these user names now in the reader's organisation, by the name as asked; a name nobody holds is absent. */
  holders(readerId: string, userNames: readonly string[]): Promise<Map<string, string>>;
  /** The person's user name now; null for nobody, a person provisioned without one, or one an operator erased (D123). */
  userName(personId: string): Promise<string | null>;
}
/** What `eraseSubject` touched: the threads, the rows that named the entity and the threads' own subjects. Counts only. */
export interface SubjectErasure {
  cards: number;
  rows: number;
  cardSubjects: number;
}
/** What `eraseConversationsBeside` deleted: the conversations and the messages they held. Counts only. */
export interface ConversationErasure {
  conversations: number;
  messages: number;
}
/** A thread found by the entities it names (D97 item 6), with those it names among the ones asked. */
export interface NamingThread {
  thread: Thread;
  subjects: Subject[];
}
/**
 * Where a page of conversations ends (WD-L1): the last one's latest activity, as precise as the store keeps it, and its
 * id. The adapter's own; the caller hands it back unchanged.
 */
export interface ConversationCursor {
  at: string;
  id: string;
}
export interface ThreadStore {
  /**
   * Every unresolved pushed thread, plus at most 50 conversations and threads handled in the last seven days, those with
   * the latest activity (`updatedAt`); the whole list newest first by `createdAt`.
   */
  listThreads(personId: string, now: string): Promise<Thread[]>;
  /**
   * Alla samtal (WD-L1): the person's conversations, the latest activity first (`updatedAt`, then the id, both
   * descending), at most `limit` of them after `after`, and the cursor of the last one when more follow.
   */
  listConversations(
    personId: string,
    page: { after?: ConversationCursor; limit: number },
  ): Promise<{ threads: Thread[]; next: ConversationCursor | null }>;
  /**
   * Where a question sent with this turn key (`ConversationInput.turn`) was written (WD-L3): whose conversation it is
   * in and which. A key is written once in the whole installation (the store refuses it again, whoever sends it), so it
   * is looked up across it; the caller holds what it finds to the person and the request. Undefined when no question
   * carries it.
   */
  turnWritten(turn: string): Promise<{ personId: string; threadId: string } | undefined>;
  /** Reserve a keyed external question before the network call. A reservation survives an ambiguous outcome. */
  claimHandover(turn: string, personId: string): Promise<boolean>;
  /** One of the person's threads; undefined when it does not exist or is not theirs. */
  readThread(personId: string, id: string): Promise<Thread | undefined>;
  /** For timers that know only the thread. */
  readThreadById(id: string): Promise<Thread | undefined>;
  readTimer(id: string): Promise<TimerIntent | undefined>;
  /** The person's open pushed thread on a topic. */
  openThread(personId: string, topic: string): Promise<Thread | undefined>;
  /**
   * The index from entity to cards (D97 item 6): the person's unresolved work threads (a pushed card that is open, or
   * whose execution has not settled, as `listThreads` lists work) whose rows, or which themselves, name one of these
   * entities, newest first. A key is Clew's (D122: a person's id, a unit's id), compared exactly; one read for the whole
   * list.
   */
  threadsNaming(personId: string, subjects: readonly Subject[]): Promise<NamingThread[]>;
  /**
   * The audit rows written about these subjects, oldest first, at most `limit` of the newest: what a work item's
   * "Händelser" is read from (D112 item 4). The caller has checked that the person may see the item; this reads no owner.
   */
  history(subjects: readonly string[], limit: number): Promise<AuditEntry[]>;
  /** A task of the assistant's by its id, whoever's it is: for its scheduled job, which knows only the id. */
  readTask(id: string): Promise<AssistantTaskRow | undefined>;
  /**
   * The person's active tasks, of one kind when `kind` is given, the soonest first (`dueAt`, then the id; a task with
   * no time after every one that has one).
   */
  activeTasks(personId: string, kind?: AssistantTaskRow['kind']): Promise<AssistantTaskRow[]>;
  /** The person's notes, the newest first (`createdAt`, then the id, both descending). */
  notes(personId: string): Promise<AssistantNoteRow[]>;
  /** Whether the assistant may keep new notes about the person: true unless they switched it off. */
  memoryOn(personId: string): Promise<boolean>;
  /**
   * When the source last raised the newest of the person's open pushed work items of this connector, among those it
   * raised strictly after `after`; undefined when there is none. An item's raising is its `trigger.at`: the instant it
   * was made, moved when the source changes the item, which also reopens it (`refresh.ts`). An item the person's own
   * reminder brought back (`reminders.ts`, its trigger at its `remindedAt`) is not raised by that. What sets off a standing
   * task on that connection (D176 item 9), so an item the source raises again counts as new as one it makes.
   */
  newestPushed(personId: string, connector: string, after: string): Promise<string | undefined>;
  /**
   * One page of what the assistant did for the person (D176 items 8 and 9): the audit rows whose actor is one of the
   * assistant's (`ASSISTANT_ACTORS`), whose action is one an activity row is read from (`ACTIVITY_KINDS`) and whose
   * `details.owner` is the person, the newest first (the time, then the row's id, both descending), at most `limit`
   * after `after`, and the cursor of the last one when more follow. The cursor is the adapter's own.
   */
  assistantActivity(
    personId: string,
    page: { after?: ConversationCursor; limit: number },
  ): Promise<{ rows: AuditRow[]; next: ConversationCursor | null }>;
  /** The person's own tasks and notes among these ids, whatever their state; another person's are never answered. */
  ownRows(
    personId: string,
    ids: { tasks: readonly string[]; notes: readonly string[] },
  ): Promise<{ tasks: AssistantTaskRow[]; notes: AssistantNoteRow[] }>;
  /** Which of these threads exist as the person's own conversations (kind `question`). */
  conversationsHeld(personId: string, ids: readonly string[]): Promise<string[]>;
  transaction<T>(fn: (tx: ThreadTx) => Promise<T>): Promise<T>;
}
