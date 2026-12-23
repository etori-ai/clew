import {
  ASSISTANT_ACTOR,
  dayRhythm,
  sameSubject,
  STANDING_TOPIC,
  stockholmClock,
  stockholmDate,
  stockholmInstant,
  type AssistantActivity,
  type AssistantActivityKind,
  type ItemEvent,
  type MessageMeta,
  type RecordDraft,
  type RhythmPoint,
  type Subject,
  type Thread,
  type ThreadAction,
  type Recurrence,
  type ThreadItem,
} from '@clew/contracts';
import { Temporal } from 'temporal-polyfill';
import { timeZone } from '@clew/calendar/dates';
import type {
  AssistantTaskRow,
  AuditEntry,
  AuditRow,
  ConversationCursor,
  JobInput,
  RecordDraftSent,
  SubjectErasure,
  TimerIntent,
  WorkflowStart,
} from './model';

/** How many conversations one page of Alla samtal holds (WD-L1). */
export const CONVERSATION_PAGE = 50;
/** A cursor's time as the store writes it: UTC, to the microsecond at most. */
const CURSOR_AT = /^(\d{4})-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.(\d{1,6}))?Z$/;
/** A cursor's id: the characters a conversation's id is made of (`ids()` draws a UUID), as long as an id may be. */
const CURSOR_ID = /^[A-Za-z0-9-]{1,80}$/;
/** A page's end as the browser carries it (`ConversationPage.next`): the latest activity, a tilde, the id. */
export const cursorText = (cursor: ConversationCursor) => `${cursor.at}~${cursor.id}`;
/**
 * The cursor a page's `after` names; undefined for one this server did not write. The time must be an instant that
 * exists, from year 1 on: V8 reads 30 February or hour 24 as the day after and year 0 as a year, where the database
 * refuses all three, so the time is read and written back and must come out the same, to the millisecond Date keeps.
 * The id is held to the characters an id is made of, so nothing the database cannot take (a NUL) reaches it.
 */
export function cursorOf(text: string): ConversationCursor | undefined {
  const cut = text.indexOf('~');
  if (cut < 0) return undefined;
  const at = text.slice(0, cut),
    id = text.slice(cut + 1);
  const time = CURSOR_AT.exec(at);
  if (!time || Number(time[1]) < 1 || !CURSOR_ID.test(id)) return undefined;
  const instant = new Date(at);
  if (Number.isNaN(instant.getTime())) return undefined;
  const ms = (time[2] ?? '').padEnd(3, '0').slice(0, 3);
  return instant.toISOString() === `${at.slice(0, 19)}.${ms}Z` ? { at, id } : undefined;
}

/** The audit subjects a work item's own history is written under: the item, and the person's two timers on it. */
export const historySubjects = (threadId: string) => [
  'thread:' + threadId,
  `timer:reminder:${threadId}`,
  `timer:snooze:${threadId}`,
];
/** At most this many of an item's newest audit rows make its "Händelser". */
export const HISTORY_LIMIT = 100;
const isInstant = (v: unknown): v is string => typeof v === 'string' && !Number.isNaN(Date.parse(v));
const outcomes = ['succeeded', 'partial', 'failed', 'unknown'] as const;
type Outcome = (typeof outcomes)[number];
/**
 * A work item's "Händelser" (D112 item 4) from its audit rows: what the person did (`principal`, their own id as the
 * audit writes it) and what Clew did on its own (a `system:` or `assistant:` actor) or for them (an item the assistant
 * started at their request, `by: 'assistant'` on its row), newest first. A row anyone else wrote is left out, so no
 * other person is named, and so is a row that is not about the item's course (an index write, a lease, a check). A
 * decision is named by the item's action for its capability, as the item names it now; the audit keeps no titles or
 * names of its own (schema: metadata only), so nothing else is read from it.
 */
export function itemEvents(
  rows: readonly AuditEntry[],
  thread: Pick<Thread, 'actions'>,
  principal: string,
): ItemEvent[] {
  const events: ItemEvent[] = [];
  for (const row of rows) {
    const by = row.actor === principal ? 'you' : /^(system|assistant):/.test(row.actor) ? 'clew' : null;
    if (!by) continue;
    const d = row.details ?? {};
    const at = row.at;
    const execution = typeof d.executionId === 'string' && d.executionId ? { execution: d.executionId } : {};
    switch (row.action) {
      // An item the assistant started at the person's request is Clew's doing, in their name (`StartContext.by`).
      case 'thread.started':
        events.push({ at, by: d.by === 'assistant' ? 'clew' : by, kind: 'created' });
        break;
      case 'thread.pushed':
      case 'thread.fromAnswer':
      case 'thread.retry_created':
        events.push({ at, by, kind: 'created' });
        break;
      case 'thread.refreshed':
        events.push({ at, by, kind: 'updated' });
        break;
      case 'thread.snoozed':
        events.push({ at, by, kind: 'snoozed', ...(isInstant(d.until) ? { until: d.until } : {}) });
        break;
      case 'thread.woken':
        events.push({
          at,
          by,
          kind: 'woken',
          ...(d.reason === 'time' || d.reason === 'changed' ? { reason: d.reason } : {}),
        });
        break;
      case 'reminder.set':
        events.push({ at, by, kind: 'reminder-set', ...(isInstant(d.fireAt) ? { until: d.fireAt } : {}) });
        break;
      case 'reminder.cancelled':
        events.push({ at, by, kind: 'reminder-cancelled' });
        break;
      case 'thread.reminded':
        events.push({ at, by, kind: 'reminded' });
        break;
      case 'timer.blocked':
        events.push({ at, by, kind: 'reminder-stopped' });
        break;
      case 'thread.dismissed':
        events.push({ at, by, kind: 'dismissed' });
        break;
      case 'thread.reopened':
        events.push({ at, by, kind: 'reopened' });
        break;
      case 'thread.handed_on':
      case 'thread.handed_back':
        events.push({
          at,
          by,
          kind: row.action === 'thread.handed_on' ? 'handed-on' : 'handed-back',
          ...(typeof d.to === 'string' && d.to ? { to: d.to.slice(0, 80) } : {}),
        });
        break;
      case 'thread.decision_approved': {
        if (d.compensates) {
          events.push({ at, by, kind: 'undo-decided', ...execution });
          break;
        }
        const label = thread.actions.find(a => a.capability === d.operation)?.label;
        events.push({ at, by, kind: 'decided', ...(label ? { action: label } : {}), ...execution });
        break;
      }
      case 'thread.receipt_final':
        events.push({ at, by, kind: 'undo-closed' });
        break;
      case 'thread.source_resolved':
        events.push({ at, by, kind: 'resolved' });
        break;
      default: {
        const state = /^thread\.execution_(.+)$/.exec(row.action)?.[1];
        if (state && (outcomes as readonly string[]).includes(state))
          events.push({ at, by, kind: 'answered', outcome: state as Outcome, ...execution });
      }
    }
  }
  return events.reverse();
}

/**
 * What a thread is indexed under (D97 item 6): every entity its rows or the thread itself name, once each, by Clew's key
 * (D122: a person's id, a unit's id). The thread store writes these rows with the thread's items.
 */
export function namedSubjects(thread: Pick<Thread, 'items' | 'subjects'>): Subject[] {
  const out = new Map<string, Subject>();
  for (const s of [...thread.items.flatMap(i => (i.subject ? [i.subject] : [])), ...(thread.subjects ?? [])])
    out.set(`${s.entity}\u0000${s.key}`, { entity: s.entity, key: s.key });
  return [...out.values()];
}
/**
 * The user names a source's rows name people by (D122), each once: what is resolved to Clew's key when the rows arrive.
 */
export const personNames = (items: readonly ThreadItem[]): string[] => [
  ...new Set(items.flatMap(i => (i.subject?.entity === 'person' ? [i.subject.key] : []))),
];
/**
 * A source's rows as Clew keeps them (D122): a row that names a person by the source's key, their user name, names them by
 * Clew's key, their id, from `held` (the name as asked, to the id of whoever holds it now). A row whose name nobody holds
 * names nobody, the rest of it kept as the source wrote it. A unit's id is both keys.
 */
export function keyedItems(items: readonly ThreadItem[], held: ReadonlyMap<string, string>): ThreadItem[] {
  return items.map(item => {
    if (item.subject?.entity !== 'person') return item;
    const id = held.get(item.subject.key);
    if (id) return { ...item, subject: { entity: 'person', key: id } };
    const { subject: _, ...rest } = item;
    return rest;
  });
}
/** The one action of a card started from an execute (D97): the human decision itself. */
export const STARTED_ACTION = 'decide';
/**
 * The topic of a card the person started with this capability (D97, D8): `started:<capability>:<digest>`. A started
 * execute about a person ends in `:person:<param>` (D122): the input property that names the person by Clew's key, so the
 * card itself says where its person is, whatever the capability declares by the time the person decides.
 */
export const startedTopic = (capability: string, digest: string, personParam?: string) =>
  `started:${capability}:${digest}${personParam ? `:person:${personParam}` : ''}`;
/** A started execute's person, as its topic ends (`startedTopic`); an input property is a letter and letters or digits. */
const STARTED_PERSON = /:person:([A-Za-z][A-Za-z0-9]*)$/;
/**
 * The decision on a card the person started from an entity's menu with an execute (D97, D122): undefined for every other
 * card and action, a started propose's included, whose actions are the source's own. Otherwise `person`, when the card is
 * about a person: the input property its topic names and the id the card keeps there, which is resolved to the user name
 * when the person decides. A card about a unit keeps the unit's id, which is both keys.
 */
export function startedDecision(
  topic: string,
  action: Pick<ThreadAction, 'id' | 'kind' | 'capability' | 'input'>,
): { person?: { param: string; personId: string } } | undefined {
  if (action.id !== STARTED_ACTION || action.kind !== 'execute') return undefined;
  if (!topic.startsWith(startedTopic(action.capability, ''))) return undefined;
  const param = STARTED_PERSON.exec(topic)?.[1];
  if (!param) return {};
  const id = action.input?.[param];
  return { person: { param, personId: typeof id === 'string' ? id : '' } };
}
/**
 * Whether the capability, as declared when the person decides, still takes a started card's person where the card keeps
 * them (D122). One that no longer names a person, or names them in another property, would send the card's id as if it
 * were a user name; one that names a person where the card keeps a unit would send the unit's id as one.
 */
export const takesStarted = (
  started: { person?: { param: string } },
  about: { entity?: string; param?: string | undefined; record?: string } | undefined,
) => (about?.entity === 'person' ? about.param : undefined) === started.person?.param;
/** The entities among `asked` that a thread's index rows name, each once. */
export function namedAmong(named: readonly Subject[], asked: readonly Subject[]): Subject[] {
  const out: Subject[] = [];
  for (const a of asked) if (named.some(n => sameSubject(n, a)) && !out.some(o => sameSubject(o, a))) out.push(a);
  return out;
}
/**
 * A thread's items and own subjects without one entity (D97: erasure): each row that names it loses its `subject`, the
 * row's text left as it is; undefined when the thread does not name it.
 */
export function withoutSubject(
  thread: Pick<Thread, 'items' | 'subjects'>,
  subject: Subject,
): (Pick<Thread, 'items'> & { subjects: Subject[]; erased: Omit<SubjectErasure, 'cards'> }) | undefined {
  let rows = 0;
  const items = thread.items.map(item => {
    if (!item.subject || !sameSubject(item.subject, subject)) return item;
    rows++;
    const { subject: _, ...rest } = item;
    return rest;
  });
  const subjects = (thread.subjects ?? []).filter(s => !sameSubject(s, subject));
  const cardSubjects = (thread.subjects ?? []).length - subjects.length;
  return rows || cardSubjects ? { items, subjects, erased: { rows, cardSubjects } } : undefined;
}

/** A JSON value written one way: its objects' keys in order, so two values alike compare alike, as `jsonb` compares. */
const canonical = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(canonical)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.keys(value as Record<string, unknown>)
            .sort()
            .map(k => [k, canonical((value as Record<string, unknown>)[k])]),
        )
      : value;
/**
 * Whether a message's draft about a record (D137) is the one a sent work item came from and is still unmarked: the same
 * action about the same record, its read and its input as a JSON value with the keys in any order. The values are not
 * compared: the person may have changed them in the dialog before sending. What the memory store marks by; the Postgres
 * store asks the same of `jsonb`.
 */
export const marksRecordDraft = (
  draft: RecordDraft | undefined,
  mark: Pick<RecordDraftSent, 'capability' | 'record'>,
): boolean =>
  !!draft &&
  !draft.sent &&
  draft.capability === mark.capability &&
  draft.record.capability === mark.record.capability &&
  JSON.stringify(canonical(draft.record.input)) === JSON.stringify(canonical(mark.record.input));

/** The `durableReminder` workflow of a timer generation (D47, D86): the id every start and cancel of it uses. */
export const reminderWorkflowId = (timer: Pick<TimerIntent, 'id' | 'generation'>) =>
  `${timer.id}:v2:${timer.generation}`;
/** The workflow start a reminder, snooze, obligation or action point (`due`, D96) timer commits with its row: wait until the absolute due time, then let the ledger decide by generation. */
export const reminderStart = (timer: Pick<TimerIntent, 'id' | 'generation' | 'dueAt'>): WorkflowStart => ({
  workflow: 'durableReminder',
  id: reminderWorkflowId(timer),
  input: { id: timer.id, generation: timer.generation, dueAt: timer.dueAt },
});

/** The scheduled job of a generation of the assistant's task (D176 item 9): one per generation, written with it (D86). */
export const assistantTaskJob = (task: { id: string; generation: number; dueAt: string }): JobInput => ({
  id: `assistant-task:${task.id}:${task.generation}`,
  kind: ASSISTANT_TASK_JOB,
  runAt: task.dueAt,
  payload: { taskId: task.id, generation: task.generation },
});
export const ASSISTANT_TASK_JOB = 'assistant-task';
/**
 * The job that carries out a standing task that has been set off (D176 item 9), scheduled at once when the person is
 * next here (`present`), which asks often: the same pending run is scheduled once in each `TASK_RUN_EVERY_MS`, so its
 * id names the run (`pendingSince`) and the span of time it was asked in.
 */
export const ASSISTANT_TASK_RUN_JOB = 'assistant-task-run';
export const TASK_RUN_EVERY_MS = 5 * 60_000;
export const taskRunJob = (task: { id: string; pendingSince: string }, now: string): JobInput => ({
  id: `assistant-task-run:${task.id}:${Date.parse(task.pendingSince)}:${Math.floor(Date.parse(now) / TASK_RUN_EVERY_MS)}`,
  kind: ASSISTANT_TASK_RUN_JOB,
  runAt: now,
  payload: { taskId: task.id },
});
/**
 * How long after a standing task was last carried out a new work item of its connection may set it off again (D176
 * item 9): items that come in a burst are answered together, not one run each.
 */
export const TASK_SIGNAL_GAP_MS = 60 * 60_000;
/** How long a standing task's run waits for the assistant's answer before it counts as failed. */
export const TASK_ANSWER_MS = 3 * 60_000;
/**
 * The question key a run of a standing task asks the assistant with (`ConversationInput.turn`, WD-L3): the same for one
 * pending run, so a run tried twice asks once, and of the characters a turn key may hold.
 */
export const taskTurnKey = (task: { id: string; pendingSince: string }) =>
  `task-${task.id}-${Date.parse(task.pendingSince)}`;
/** The audit subject of a task of the assistant's and of a note of its (D176 item 9). */
export const taskSubject = (id: string) => 'assistant-task:' + id;
export const noteSubject = (id: string) => 'assistant-note:' + id;
/** The topic of a reminder's work items: one open item a reminder, however often it comes back (DE-L9). */
export const reminderTopic = (taskId: string) => 'assistant:reminder:' + taskId;
/**
 * The topic of a standing task's work items: one open item a task, however often it is carried out. Its prefix is the
 * contracts' `STANDING_TOPIC`, by which `isStandingItem` knows the item on both sides.
 */
export const standingTopic = (taskId: string) => STANDING_TOPIC + taskId;
/** Whether a task's scheduled job fires now: the task is active, still has the job's generation, and is due. */
export const taskFires = (
  task: Pick<AssistantTaskRow, 'state' | 'generation' | 'dueAt'> | undefined,
  generation: number,
  now: string,
): task is AssistantTaskRow & { dueAt: string } =>
  !!task &&
  task.state === 'active' &&
  task.generation === generation &&
  task.dueAt !== null &&
  Date.parse(task.dueAt) <= Date.parse(now);
/** A standing task that has been set off and waits to be carried out. */
export const pendingTask = (task: AssistantTaskRow | undefined): task is AssistantTaskRow & { pendingSince: string } =>
  !!task && task.kind === 'task' && task.state === 'active' && task.pendingSince !== null;
/**
 * The order of a person's standing tasks as they read them: the ones set off and not yet carried out first, the
 * longest waiting first; then the soonest time, a task a connection sets off after every one with a time; then the
 * oldest.
 */
export function standingOrder(a: AssistantTaskRow, b: AssistantTaskRow): number {
  const by = (x: string | null, y: string | null) =>
    x === y ? 0 : x === null ? 1 : y === null ? -1 : Date.parse(x) - Date.parse(y);
  return (
    (a.pendingSince === null ? 1 : 0) - (b.pendingSince === null ? 1 : 0) ||
    by(a.pendingSince, b.pendingSince) ||
    by(a.dueAt, b.dueAt) ||
    by(a.createdAt, b.createdAt) ||
    (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}
/**
 * An answer may repeat anything in the prompt, including a table name or a note the model never explicitly
 * quoted. Require those same inputs on the next turn. This also covers a follow-up that paraphrases an answer:
 * its own prompt must include every source of the earlier text. A failed lookup supplies no ids.
 */
export function historySources(material: string[] = [], notes: string[] = []) {
  const basis = {
    ...(material.length ? { material } : {}),
    ...(notes.length ? { notes } : {}),
  };
  const available = (meta: MessageMeta | undefined): boolean =>
    !meta?.basis?.local &&
    (meta?.basis?.material ?? []).every(ref => material.includes(ref)) &&
    (meta?.basis?.notes ?? []).every(id => notes.includes(id)) &&
    // Receipts and steps can predate the basis fields or record something created during the turn.
    (meta?.materialSteps ?? []).every(step => step.items.every(ref => material.includes(ref))) &&
    (meta?.acts ?? []).every(act => {
      if (act.kind === 'note') return notes.includes(act.id);
      return act.kind !== 'removed' || act.of !== 'note';
    });
  return { basis, available };
}
const noLocalSources = historySources();

/**
 * What a copy of an answer keeps of it (D150, D122 item 4): whom it is about, and the reads, the systems and the items
 * it was read from, so the copy is closed to a model and to a reader when the answer would be. A work item made from an
 * answer (`cardFromAnswer`) and a standing task's work item keep their message's `meta` this way.
 */
export function answerCopy(meta: MessageMeta | undefined): Pick<MessageMeta, 'access' | 'basis'> {
  const read = [
    ...(meta?.reads ?? []).map(r => r.capability),
    ...(meta?.toolCalls ?? []).map(c => c.capability),
    ...(meta?.view ? [meta.view.capability] : []),
    ...(meta?.basis?.capabilities ?? []),
  ];
  const basis = {
    // A card travels outside the original conversation. Keep the restriction, never the notes or receipts themselves.
    ...(!noLocalSources.available(meta) ? { local: true as const } : {}),
    ...(meta?.basis?.items?.length ? { items: meta.basis.items } : {}),
    ...(meta?.basis?.connectors?.length ? { connectors: meta.basis.connectors } : {}),
    ...(read.length ? { capabilities: [...new Set(read)].slice(-100) } : {}),
  };
  return { access: meta?.access, ...(Object.keys(basis).length ? { basis } : {}) };
}

/** The actor of what a reminder does when it comes, as the person's reminder on a card writes it. */
export const REMINDER_ACTOR = 'assistant:reminder';
/** The actor of what a standing task does when it is set off and carried out (D176 item 9). */
export const TASK_ACTOR = 'assistant:task';
/**
 * Every actor that writes what the assistant did for a person without their press (D176 items 8 and 9): a turn, a
 * reminder that came, a standing task. `audit_assistant_owner` is a partial index over these three and no other.
 */
export const ASSISTANT_ACTORS = [ASSISTANT_ACTOR, REMINDER_ACTOR, TASK_ACTOR] as const;
/**
 * The audit actions a row of the assistant's activity is read from, and the kind each becomes. A row that only repeats
 * another (a reminder's `thread.pushed`, a task's `assistant.task.due`) is none of them, and what the person did
 * themselves is written with their own principal as the actor, so it is not read at all.
 */
export const ACTIVITY_KINDS: Readonly<Record<string, AssistantActivityKind>> = {
  'assistant.reminder.set': 'reminder-set',
  'assistant.reminder.removed': 'reminder-removed',
  'assistant.reminder.fired': 'reminder-came',
  'assistant.reminder.blocked': 'reminder-blocked',
  'assistant.note.added': 'note-added',
  'assistant.note.removed': 'note-removed',
  'assistant.task.set': 'task-set',
  'assistant.task.removed': 'task-removed',
  'assistant.task.ran': 'task-ran',
  'assistant.task.waiting': 'task-waiting',
  'assistant.task.failed': 'task-failed',
  'assistant.task.blocked': 'task-blocked',
  'execution.approved': 'action',
};
/** A page's end as the browser carries it (`AssistantActivityPage.next`), only as the store writes one: an audit row's id is a number. */
export const activityCursorOf = (text: string): ConversationCursor | undefined => {
  const cursor = cursorOf(text);
  return cursor && /^\d{1,18}$/.test(cursor.id) ? cursor : undefined;
};
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined);
/**
 * What an activity row refers to, read from its audit row: the task or note it is about (its subject), the work item it
 * brought or was carried out on, the conversation it happened in or left its answer in, and for an action the rule's
 * connector and capability and the execution whose item it was. Ids alone; the audit holds no text (schema: metadata
 * only), and nothing else is read from it.
 */
export function activityRefs(row: AuditRow) {
  const d = row.details ?? {};
  const by = (d.by && typeof d.by === 'object' ? d.by : {}) as Record<string, unknown>;
  const action = row.action === 'execution.approved';
  return {
    task: row.subject.startsWith('assistant-task:') ? row.subject.slice('assistant-task:'.length) : undefined,
    note: row.subject.startsWith('assistant-note:') ? row.subject.slice('assistant-note:'.length) : undefined,
    thread: action ? undefined : text(d.thread),
    conversation: text(action ? by.conversation : d.conversation),
    execution: action && row.subject.startsWith('execution:') ? row.subject.slice('execution:'.length) : undefined,
    rule:
      action && text(d.connector) && text(d.operation)
        ? { connector: d.connector as string, capability: d.operation as string }
        : undefined,
  };
}
/**
 * One row of the assistant's activity (D176 items 8 and 9) from its audit row and what was joined to it, as the person
 * may read it now: `texts` by the task's or the note's id while that row still exists, `threads` the work items the
 * person may read, by id, `conversations` the person's conversations that exist, `items` the work item of each
 * execution and `rules` the rule's names by `<connector>/<capability>`. Undefined for a row that is no activity.
 */
export function activityItem(
  row: AuditRow,
  joined: {
    texts: ReadonlyMap<string, string>;
    threads: ReadonlyMap<string, { id: string; title: string }>;
    conversations: ReadonlySet<string>;
    items: ReadonlyMap<string, string>;
    rules: ReadonlyMap<string, { system: string; action: string }>;
  },
): AssistantActivity | undefined {
  const kind = ACTIVITY_KINDS[row.action];
  if (!kind || !(ASSISTANT_ACTORS as readonly string[]).includes(row.actor)) return undefined;
  const refs = activityRefs(row);
  const own = refs.task ?? refs.note;
  const textOf = own === undefined ? undefined : joined.texts.get((refs.task ? 'task:' : 'note:') + own);
  const threadId = refs.execution ? joined.items.get(refs.execution) : refs.thread;
  const thread = threadId ? joined.threads.get(threadId) : undefined;
  const rule = refs.rule ? joined.rules.get(`${refs.rule.connector}/${refs.rule.capability}`) : undefined;
  return {
    id: row.id,
    at: row.at,
    kind,
    ...(textOf ? { text: textOf } : {}),
    ...(thread ? { thread } : {}),
    ...(kind === 'action' && rule ? { rule } : {}),
    ...(refs.conversation && joined.conversations.has(refs.conversation) ? { conversation: refs.conversation } : {}),
  };
}
/** A recurrence as the person reads it beside a reminder: "varje vardag". */
export const RECURRENCE_WORDS: Readonly<Record<Recurrence, string>> = {
  day: 'varje dag',
  weekday: 'varje vardag',
  week: 'varje vecka',
  month: 'varje månad',
};
/**
 * The next time a recurring reminder is due after `after` (D176 item 9): the first occurrence of the series that began at
 * `first` that lies strictly after it. Every occurrence is at the local wall time of `first` in the installation's time
 * zone, so it keeps its hour across a change of daylight saving time (a time the change skips is moved on by its gap, as
 * `Temporal` does). `day` is every day, `weekday` every Monday to Friday, `week` the same day of the week, `month` the
 * same day of the month, the month's last day when it is shorter (31 January, then 28 February, then 31 March). One
 * fired late is not made up for: the answer is after `after` however many occurrences lie between.
 */
export function nextOccurrence(first: string, every: Recurrence, after: string): string {
  const start = Temporal.Instant.from(first).toZonedDateTimeISO(timeZone);
  const day = start.toPlainDate(),
    time = start.toPlainTime(),
    limit = Temporal.Instant.from(after);
  const at = (date: Temporal.PlainDate) => date.toZonedDateTime({ timeZone, plainTime: time }).toInstant();
  const later = (date: Temporal.PlainDate) => Temporal.Instant.compare(at(date), limit) > 0;
  const iso = (instant: Temporal.Instant) => new Date(instant.epochMilliseconds).toISOString();
  const from = limit.toZonedDateTimeISO(timeZone).toPlainDate();
  if (every === 'month') {
    // From the month `after` falls in, never before the first: `add` keeps the day of the month, or the month's last.
    let months = Math.max(0, (from.year - day.year) * 12 + (from.month - day.month));
    while (!later(day.add({ months }))) months++;
    return iso(at(day.add({ months })));
  }
  if (every === 'week') {
    let weeks = Math.max(0, Math.floor(day.until(from, { largestUnit: 'days' }).days / 7));
    while (!later(day.add({ weeks }))) weeks++;
    return iso(at(day.add({ weeks })));
  }
  let date = Temporal.PlainDate.compare(from, day) > 0 ? from : day;
  while (!later(date) || (every === 'weekday' && date.dayOfWeek > 5)) date = date.add({ days: 1 });
  return iso(at(date));
}

/**
 * The day as one track (D28): pure functions over instants, no clock in here. The review at 06:00, the bundles and the
 * quiet hours, each marked done, next or later against `now`, with every card pushed today folded onto the track. A scan
 * pushes its cards in one go, so cards are folded into moments: a card pushed within `dayRhythm.graceMinutes` after the
 * review or a bundle belongs to that point, and the rest form interruptions, one per run of cards closer together than
 * the grace. The Stepper that draws the track holds seven steps, which is the four fixed points and the budget of three.
 */
export function rhythmFor(now: string, interruptions: Array<{ at: string; title: string }>): RhythmPoint[] {
  const today = stockholmDate(now);
  const grace = dayRhythm.graceMinutes * 60_000;
  const fixed = [
    { kind: 'review' as const, at: dayRhythm.review },
    ...dayRhythm.bundles.map(at => ({ kind: 'bundle' as const, at })),
    { kind: 'quiet' as const, at: dayRhythm.quiet },
  ].map(p => ({
    ...p,
    instant: Date.parse(stockholmInstant(today, p.at)),
    count: 0,
    title: undefined as string | undefined,
  }));
  const pushed = [...interruptions]
    .map(i => ({ ...i, instant: Date.parse(i.at) }))
    .sort((a, b) => a.instant - b.instant);
  const moments: Array<{
    kind: 'interruption';
    at: string;
    instant: number;
    count: number;
    title: string | undefined;
    last: number;
  }> = [];
  for (const card of pushed) {
    const scheduled = fixed.find(
      p => p.kind !== 'quiet' && card.instant >= p.instant && card.instant < p.instant + grace,
    );
    if (scheduled) {
      scheduled.count += 1;
      continue;
    }
    const open = moments.at(-1);
    if (open && card.instant - open.last < grace) {
      open.count += 1;
      open.last = card.instant;
      continue;
    }
    moments.push({
      kind: 'interruption',
      at: stockholmClock(card.at),
      instant: card.instant,
      count: 1,
      title: card.title,
      last: card.instant,
    });
  }
  const points = [...fixed, ...moments.map(({ last: _, ...m }) => m)].sort((a, b) => a.instant - b.instant);
  let nextSeen = false;
  return points.map(({ instant, count, title, ...p }) => {
    const done = instant <= Date.parse(now);
    const state = done ? 'done' : nextSeen ? 'later' : 'next';
    if (!done) nextSeen = true;
    return { ...p, state, ...(title ? { title } : {}), ...(count ? { count } : {}) };
  });
}

/**
 * A value in one order whatever wrote it: object keys sorted and absent properties left out. The stored card comes back
 * from a JSON column, which keeps neither the connector's key order nor an `undefined`, so comparing it with a fresh
 * draft as written would call every unchanged card changed and rewrite it on every scan.
 */
export const inOneOrder = (value: unknown): unknown =>
  Array.isArray(value)
    ? value.map(inOneOrder)
    : value && typeof value === 'object'
      ? Object.fromEntries(
          Object.entries(value)
            .filter(([, v]) => v !== undefined)
            .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
            .map(([k, v]) => [k, inOneOrder(v)]),
        )
      : value;
