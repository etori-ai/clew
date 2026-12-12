import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type {
  AssistantAct,
  AssistantActivity,
  AssistantOwn,
  AssistantTask,
  Recurrence,
  StandingTask,
  Thread,
} from '@clew/contracts';
import { dayLabel, displayDate, timeLabel, today } from '@clew/calendar/dates';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { executionStatus } from '../../execution-status';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';
import { whenWord } from '../../when-word';

/**
 * What the assistant carried out alone in a turn (D176 item 8), as the answer's receipt says it: the words of each act,
 * whether a reminder, a standing task or a note it wrote still stands, read from the person's own data
 * (`GET /api/assistant/own`), and where an action it was let carry out stands, read from its work item. Min AI's pages
 * (D176 items 9 and 10) say the person's own data and the assistant's activity in the same words. Pure but for the
 * small store of what the person took away here and the removal, so the receipt, the pages and the tests say it alike.
 */

export type ReminderAct = Extract<AssistantAct, { kind: 'reminder' }>;
export type NoteAct = Extract<AssistantAct, { kind: 'note' }>;
export type TaskAct = Extract<AssistantAct, { kind: 'task' }>;
export type RemovedAct = Extract<AssistantAct, { kind: 'removed' }>;
export type ActionAct = Extract<AssistantAct, { kind: 'action' }>;
/** A reminder, a standing task or a note the assistant wrote: the person's own, which the receipt may take away. */
export type OwnAct = ReminderAct | TaskAct | NoteAct;
/** What of the person's own data they may take away, wherever it is listed: its kind and its id. */
export type OwnKind = OwnAct['kind'];
export interface OwnRef {
  kind: OwnKind;
  id: string;
}

/**
 * The assistant's own tools (D176 item 8). The server words their steps whole for each status ("Sätter en påminnelse",
 * "Satte en påminnelse"), as it does the working material's, so a step of theirs is never said as a read.
 */
export const OWN_STEPS: ReadonlySet<string> = new Set(['clew.remind', 'clew.task', 'clew.note', 'clew.cancel']);

/** The name of the list under an answer that holds what the assistant carried out alone. */
export const ACTS_LABEL = 'Gjort åt dig';
export const NOTE_LEAD = 'Sparat i minnet:';
export const TASK_LEAD = 'Uppdrag:';
export const REMOVED_LEAD = 'Borttaget:';
export const ACTION_LEAD = 'Fråga AI gjorde det här åt dig:';
/** An action's work item whose source has not answered the decision yet. */
export const NOT_ANSWERED = 'Källan har inte svarat än.';
/** An action's work item that cannot be read any more: removed, or no longer the person's to see. */
export const ITEM_GONE = 'Fråga AI gjorde något åt dig i ett ärende som inte finns kvar.';
/** An action's work item that could not be read now. */
export const ITEM_UNREADABLE = 'Fråga AI gjorde något åt dig i ett ärende som inte går att läsa just nu.';
export const UNDONE = 'Ångrat.';
export const UNDO_FAILED = 'Det gick inte att ångra. Försök igen.';

const EVERY: Record<Recurrence, string> = {
  day: 'varje dag',
  weekday: 'varje vardag',
  week: 'varje vecka',
  month: 'varje månad',
};
/** How often a reminder comes back, as a person says it: "varje vecka". */
export const everyWords = (every: Recurrence): string => EVERY[every];

/**
 * When a time the assistant keeps comes, in Swedish time as a person reads it: "fredag 18 december kl. 09:00", with the
 * year when it is not this year's, and ", sedan varje vecka" when it comes back. A date, never "i morgon": a receipt is
 * read again later, when such a word would no longer be what the assistant set.
 */
export function timeWords(at: Pick<ReminderAct, 'dueAt' | 'every'>, now = today()): string {
  const date = displayDate(at.dueAt);
  const year = date.slice(0, 4) === now.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  const again = at.every ? `, sedan ${everyWords(at.every)}` : '';
  return `${dayLabel(date)}${year} kl. ${timeLabel(at.dueAt)}${again}`;
}
/** A reminder the assistant set, as its receipt says it: "Påminnelse satt: fredag 18 december kl. 09:00". */
export const reminderWords = (act: Pick<ReminderAct, 'dueAt' | 'every'>, now = today()): string =>
  `Påminnelse satt: ${timeWords(act, now)}`;
/** When a reminder comes, as Uppdrag lists it: "Kommer fredag 18 december kl. 09:00, sedan varje vecka". */
export const comesWords = (reminder: Pick<AssistantTask, 'dueAt' | 'every'>, now = today()): string =>
  `Kommer ${timeWords(reminder, now)}`;
/**
 * When a standing task is set off (D176 item 9), as its receipt and Uppdrag say it: by its time, "Görs fredag 18
 * december kl. 09:00, sedan varje vecka", or by a connected system, "Görs när något nytt kommer från Ekonomisystemet";
 * null when it says neither.
 */
export function setOffWords(task: Pick<TaskAct, 'dueAt' | 'every' | 'system'>, now = today()): string | null {
  if (task.dueAt) return `Görs ${timeWords({ dueAt: task.dueAt, ...(task.every ? { every: task.every } : {}) }, now)}`;
  if (task.system) return `Görs när något nytt kommer från ${task.system}`;
  return null;
}
/** A standing task as the act and the receipt name it: its system as the person knows it, from what the server keeps. */
export const taskSetOff = (task: StandingTask): Pick<TaskAct, 'dueAt' | 'every' | 'system'> => ({
  ...(task.dueAt ? { dueAt: task.dueAt } : {}),
  ...(task.every ? { every: task.every } : {}),
  ...(task.on ? { system: task.on.system } : {}),
});
/** A standing task set off and not carried out yet: it is carried out when the person is next in Clew (D103 item 4). */
export const TASK_WAITING = 'Väntar på att du är här';
export const isTaskWaiting = (task: Pick<StandingTask, 'waiting'>): boolean => !!task.waiting;
/** A standing task set off while the person is here: it is being carried out, and its answer is on its way. */
export const TASK_RUNNING = 'Görs nu';
export const isTaskRunning = (task: Pick<StandingTask, 'pendingSince' | 'waiting'>): boolean =>
  !!task.pendingSince && !task.waiting;
/** When a standing task was last carried out, and how: "Senast gjort i går 08:00", "Gick inte att göra i går 08:00". */
export function lastRunWords(last: NonNullable<StandingTask['last']>, now = today()): string {
  return `${last.outcome === 'failed' ? 'Gick inte att göra' : 'Senast gjort'} ${whenWord(last.at, now)}`;
}

/**
 * Where a reminder or a note the assistant wrote stands now: still there (`waiting`, and the receipt offers to take it
 * away), taken away by the person here (`removed`), gone for another reason (`over`: a reminder that has come, or one
 * taken away elsewhere; a note is only ever taken away), or not known while the person's own data is not read.
 */
export type OwnState = 'waiting' | 'removed' | 'over' | 'unknown';
export function ownState(act: OwnAct, own: AssistantOwn | undefined, removedHere: boolean): OwnState {
  if (removedHere) return 'removed';
  if (!own) return 'unknown';
  const there =
    act.kind === 'reminder'
      ? own.reminders.some(r => r.id === act.id && r.state === 'active')
      : act.kind === 'task'
        ? own.tasks.some(t => t.id === act.id && t.state === 'active')
        : own.notes.some(n => n.id === act.id);
  return there ? 'waiting' : act.kind === 'note' ? 'removed' : 'over';
}
/** Each kind as the words about it name it: "påminnelsen", "uppdraget", "anteckningen". */
const THE: Record<OwnKind, string> = { reminder: 'påminnelsen', task: 'uppdraget', note: 'anteckningen' };
/** "Påminnelsen är borttagen.", "Uppdraget är borttaget.", "Anteckningen är borttagen." */
const REMOVED: Record<OwnKind, string> = {
  reminder: 'Påminnelsen är borttagen.',
  task: 'Uppdraget är borttaget.',
  note: 'Anteckningen är borttagen.',
};
/** What the receipt says under what no longer stands; nothing while it does or is not known. */
export function ownStateWords(kind: OwnKind, state: OwnState): string | null {
  if (state === 'waiting' || state === 'unknown') return null;
  if (kind === 'note' || state === 'removed') return REMOVED[kind];
  return kind === 'task' ? 'Uppdraget väntar inte längre.' : 'Påminnelsen väntar inte längre.';
}
/** The person's own data could not be read: said in the button's place, which cannot be offered meanwhile. */
export const ownUnreadable = (kind: OwnKind) =>
  kind === 'note'
    ? 'Det går inte att se just nu om anteckningen finns kvar.'
    : `Det går inte att se just nu om ${THE[kind]} väntar.`;
/** The receipt's button that takes a reminder, a task or a note away: its visible word. */
export const undoLabel = (kind: OwnKind) => (kind === 'note' ? 'Ta bort' : 'Ångra');
/** Min AI's button that takes one away, for a screen reader: "Ta bort", then what it takes away (2.5.3). */
export const removeName = (kind: OwnKind, text: string) => `Ta bort ${THE[kind]}: ${text}`;
/** The receipt's button's name for a screen reader: the visible word first, then what it takes away (2.5.3). */
export const undoName = (act: OwnAct) =>
  act.kind === 'note' ? removeName('note', act.text) : `Ångra ${THE[act.kind]}: ${act.text}`;
/** What the toast says once it is taken away. */
export const removedWords = (kind: OwnKind) => REMOVED[kind];
/** What the toast says when it could not be, where the server gave no sentence of its own. */
export const notRemovedWords = (kind: OwnKind) =>
  `${kind === 'reminder' ? 'Påminnelsen' : kind === 'task' ? 'Uppdraget' : 'Anteckningen'} kunde inte tas bort. Försök igen.`;
/** The person's own data without one reminder, task or note: what is drawn at once while it is read again. */
export function withoutOwn(own: AssistantOwn, ref: OwnRef): AssistantOwn {
  if (ref.kind === 'reminder') return { ...own, reminders: own.reminders.filter(r => r.id !== ref.id) };
  if (ref.kind === 'task') return { ...own, tasks: own.tasks.filter(t => t.id !== ref.id) };
  return { ...own, notes: own.notes.filter(n => n.id !== ref.id) };
}

/**
 * Where an action the assistant carried out stands, from its work item as the item says it: an undo on its way or done
 * first, then the source's headline once it has answered, what holds the decision when the source answered without a
 * certain result or failed, and otherwise that the source has not answered yet.
 */
export function actionWords(thread: Pick<Thread, 'execution' | 'receipt'>): string {
  const execution = thread.execution;
  if (execution?.compensates)
    return execution.state === 'succeeded' ? UNDONE : (executionStatus(execution) ?? NOT_ANSWERED);
  if (thread.receipt) return thread.receipt.headline;
  if (execution && execution.state !== 'pending' && execution.state !== 'running')
    return executionStatus(execution) ?? NOT_ANSWERED;
  return NOT_ANSWERED;
}

/** One key per act of an answer, stable while the answer is: what each act names, and its place. */
export const actKey = (act: AssistantAct, at: number) =>
  `${act.kind}:${act.kind === 'action' ? act.thread : act.id}:${at}`;

/**
 * The reminders, tasks and notes the person took away here, from a receipt or a page of Min AI, for this visit: only
 * they are said to be removed by the person; one that is simply no longer there is said so in other words.
 */
const removedHere = new Set<string>();
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
export function markRemoved(id: string): void {
  removedHere.add(id);
  listeners.forEach(listener => listener());
}
export const wasRemovedHere = (id: string): boolean => removedHere.has(id);
/** Whether the person took this reminder or note away here, read again when they take one away. */
export function useRemovedHere(id: string): boolean {
  return useSyncExternalStore(
    subscribe,
    useCallback(() => removedHere.has(id), [id]),
  );
}

const REMOVE: Record<OwnKind, (id: string) => Promise<unknown>> = {
  reminder: id => api.assistantOwn.removeReminder(id),
  task: id => api.assistantOwn.removeTask(id),
  note: id => api.assistantOwn.removeNote(id),
};
/**
 * The person takes a reminder, a standing task or a note away, from its receipt or from Min AI's pages
 * (`DELETE /api/assistant/reminders/:id`, `/tasks/:id` or `/notes/:id`). Resolves null once it is gone, else the
 * sentence that says why not: the server's, or ours. Gone, it is marked as taken away here and drawn so at once, and
 * the person's own data is read again. One that the server says is not there any more (404) is read again too, so what
 * stands is drawn; anything else leaves it as it was.
 */
export function useOwnRemove(): (ref: OwnRef) => Promise<string | null> {
  const client = useQueryClient();
  return useCallback(
    async (ref: OwnRef) => {
      try {
        await REMOVE[ref.kind](ref.id);
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) await client.invalidateQueries({ queryKey: keys.assistantOwn });
        return errorMessage(e, notRemovedWords(ref.kind));
      }
      markRemoved(ref.id);
      client.setQueryData<AssistantOwn>(keys.assistantOwn, own => (own ? withoutOwn(own, ref) : own));
      void client.invalidateQueries({ queryKey: keys.assistantOwn });
      return null;
    },
    [client],
  );
}

/**
 * What the assistant did for the person without their press (D176 items 8 and 9), as Aktivitet lists it: one phrase
 * per kind, in the past tense where it is done. An action of a connected system names its action and its system as the
 * administrator's rule does ("Utförde Bevilja ledighet i Personalsystemet").
 */
const ACTIVITY: Record<Exclude<AssistantActivity['kind'], 'action'>, string> = {
  'reminder-set': 'Satte en påminnelse',
  'reminder-came': 'Påminnelsen kom',
  'reminder-blocked': 'Kunde inte lämna påminnelsen',
  'reminder-removed': 'Tog bort en påminnelse',
  'note-added': 'Sparade en anteckning',
  'note-removed': 'Tog bort en anteckning',
  'task-set': 'Tog emot ett uppdrag',
  'task-removed': 'Tog bort ett uppdrag',
  'task-ran': 'Gjorde uppdraget',
  'task-waiting': 'Uppdraget väntar på att du är här',
  'task-failed': 'Kunde inte göra uppdraget',
  'task-blocked': 'Uppdraget stoppades',
};
export function activityWords(item: Pick<AssistantActivity, 'kind' | 'rule'>): string {
  if (item.kind !== 'action') return ACTIVITY[item.kind];
  return item.rule ? `Utförde ${item.rule.action} i ${item.rule.system}` : 'Utförde en åtgärd';
}
