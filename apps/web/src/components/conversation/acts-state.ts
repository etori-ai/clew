import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import type { AssistantAct, AssistantOwn, Recurrence, Thread } from '@clew/contracts';
import { dayLabel, displayDate, timeLabel, today } from '@clew/calendar/dates';
import { api } from '../../api';
import { ApiError } from '../../api-error';
import { executionStatus } from '../../execution-status';
import { keys } from '../../query-keys';
import { errorMessage } from '../../query-policy';

/**
 * What the assistant carried out alone in a turn (D176 item 8), as the answer's receipt says it: the words of each act,
 * whether a reminder or a note it wrote still stands, read from the person's own data (`GET /api/assistant/own`), and
 * where an action it was let carry out stands, read from its work item. Pure but for the small store of what the person
 * took away here, so the receipt and the tests say it alike.
 */

export type ReminderAct = Extract<AssistantAct, { kind: 'reminder' }>;
export type NoteAct = Extract<AssistantAct, { kind: 'note' }>;
export type RemovedAct = Extract<AssistantAct, { kind: 'removed' }>;
export type ActionAct = Extract<AssistantAct, { kind: 'action' }>;
/** A reminder or a note the assistant wrote: the person's own, which the receipt offers to take away. */
export type OwnAct = ReminderAct | NoteAct;

/**
 * The assistant's own tools (D176 item 8). The server words their steps whole for each status ("Sätter en påminnelse",
 * "Satte en påminnelse"), as it does the working material's, so a step of theirs is never said as a read.
 */
export const OWN_STEPS: ReadonlySet<string> = new Set(['clew.remind', 'clew.note', 'clew.cancel']);

/** The name of the list under an answer that holds what the assistant carried out alone. */
export const ACTS_LABEL = 'Gjort åt dig';
export const NOTE_LEAD = 'Sparat i minnet:';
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
 * When a reminder comes, in Swedish time as a person reads it: "Påminnelse satt: fredag 18 december kl. 09:00", with
 * the year when it is not this year's, and ", sedan varje vecka" when it comes back. A date, never "i morgon": the
 * receipt is read again later, when such a word would no longer be what the assistant set.
 */
export function reminderWords(act: Pick<ReminderAct, 'dueAt' | 'every'>, now = today()): string {
  const date = displayDate(act.dueAt);
  const year = date.slice(0, 4) === now.slice(0, 4) ? '' : ` ${date.slice(0, 4)}`;
  const again = act.every ? `, sedan ${everyWords(act.every)}` : '';
  return `Påminnelse satt: ${dayLabel(date)}${year} kl. ${timeLabel(act.dueAt)}${again}`;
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
      : own.notes.some(n => n.id === act.id);
  return there ? 'waiting' : act.kind === 'note' ? 'removed' : 'over';
}
/** What the receipt says under a reminder or a note that no longer stands; nothing while it does or is not known. */
export function ownStateWords(kind: OwnAct['kind'], state: OwnState): string | null {
  if (state === 'waiting' || state === 'unknown') return null;
  if (kind === 'note') return 'Anteckningen är borttagen.';
  return state === 'removed' ? 'Påminnelsen är borttagen.' : 'Påminnelsen väntar inte längre.';
}
/** The person's own data could not be read: said in the button's place, which cannot be offered meanwhile. */
export const ownUnreadable = (kind: OwnAct['kind']) =>
  kind === 'reminder'
    ? 'Det går inte att se just nu om påminnelsen väntar.'
    : 'Det går inte att se just nu om anteckningen finns kvar.';
/** The button that takes a reminder or a note away: its visible word. */
export const undoLabel = (kind: OwnAct['kind']) => (kind === 'reminder' ? 'Ångra' : 'Ta bort');
/** Its name for a screen reader: the visible word first, then what it takes away (2.5.3). */
export const undoName = (act: OwnAct) =>
  act.kind === 'reminder' ? `Ångra påminnelsen: ${act.text}` : `Ta bort anteckningen: ${act.text}`;
/** What the toast says once it is taken away. */
export const removedWords = (kind: OwnAct['kind']) =>
  kind === 'reminder' ? 'Påminnelsen är borttagen.' : 'Anteckningen är borttagen.';
/** What the toast says when it could not be, where the server gave no sentence of its own. */
export const notRemovedWords = (kind: OwnAct['kind']) =>
  kind === 'reminder'
    ? 'Påminnelsen kunde inte tas bort. Försök igen.'
    : 'Anteckningen kunde inte tas bort. Försök igen.';
/** The person's own data without one reminder or note: what the receipt draws at once while it is read again. */
export function withoutOwn(own: AssistantOwn, act: OwnAct): AssistantOwn {
  return act.kind === 'reminder'
    ? { ...own, reminders: own.reminders.filter(r => r.id !== act.id) }
    : { ...own, notes: own.notes.filter(n => n.id !== act.id) };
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
 * The reminders and notes the person took away here, from a receipt, for this visit: only they are said to be removed
 * by the person; one that is simply no longer there is said so in other words.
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

/**
 * The person takes a reminder or a note the assistant wrote away, from its receipt (`DELETE /api/assistant/reminders/:id`
 * or `/notes/:id`). Resolves null once it is gone, else the sentence that says why not: the server's, or ours. Gone, it
 * is marked as taken away here and drawn so at once, and the person's own data is read again. One that the server says
 * is not there any more (404) is read again too, so the receipt says what stands; anything else leaves it as it was.
 */
export function useOwnRemove(): (act: OwnAct) => Promise<string | null> {
  const client = useQueryClient();
  return useCallback(
    async (act: OwnAct) => {
      try {
        await (act.kind === 'reminder' ? api.assistantOwn.removeReminder(act.id) : api.assistantOwn.removeNote(act.id));
      } catch (e) {
        if (e instanceof ApiError && e.status === 404) await client.invalidateQueries({ queryKey: keys.assistantOwn });
        return errorMessage(e, notRemovedWords(act.kind));
      }
      markRemoved(act.id);
      client.setQueryData<AssistantOwn>(keys.assistantOwn, own => (own ? withoutOwn(own, act) : own));
      void client.invalidateQueries({ queryKey: keys.assistantOwn });
      return null;
    },
    [client],
  );
}
