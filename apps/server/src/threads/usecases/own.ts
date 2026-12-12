import {
  ASSISTANT_ACTOR,
  OWN_NOTES_MAX,
  OWN_NOTE_TEXT_MAX,
  OWN_REMINDERS_MAX,
  OWN_REMINDER_DAYS_MAX,
  OWN_REMINDER_TEXT_MAX,
  stockholmDayClock,
  type AssistantNote,
  type AssistantOwn,
  type AssistantTask,
  type AuthenticatedContext,
  type Recurrence,
} from '@clew/contracts';
import { InputError } from '../../context';
import type { AssistantNoteRow, AssistantTaskRow, ThreadStore, ThreadTx } from '../model';
import {
  RECURRENCE_WORDS,
  assistantTaskJob,
  nextOccurrence,
  noteSubject,
  reminderTopic,
  taskFires,
  taskSubject,
} from '../domain';
import { OWN_CONNECTOR, OWN_SOURCE, REMINDER_AREA } from '../own-connector';

/**
 * The assistant's own data in Clew, which is the person's (D176 item 9): the reminders it sets for them and the notes
 * it writes because they asked it to remember something. The assistant writes through `remind` and `note` in a turn
 * (`by` says which conversation and model), and it or the person takes either away; every write checks the limits,
 * commits the row with its audit row, and a reminder's scheduled job with it (D86). With `by` the audit row's actor is
 * the assistant (`ASSISTANT_ACTOR`) and `owner` names the person; without it the actor is the person's principal.
 *
 * A reminder waits with no work item. When it is due its scheduled job reaches `due`: the person gets a work item in
 * Att göra with the reminder's text as its title, from "Fråga AI", told at once (a delivery of kind `reminder`). With a
 * recurrence it is set again for the next time in the same transaction, and while the item of an earlier time is still
 * open that item is brought forward instead of a second being made, so a reminder has one open item at most.
 */
export interface OwnDeps {
  store: ThreadStore;
  clock: () => Date;
  ids: () => string;
  /**
   * Whether Clew may still bring a reminder to the person: they are enabled, hold a grant, and can see the assistant's
   * own work items. Composition binds it to the person's current grant and the registry. Without it nothing is brought
   * and a due reminder is blocked, as a reminder on a card fails closed without its authority reader.
   */
  reaches?: (personId: string) => Promise<boolean>;
  /** An operator's erasure: whether the installation holds the person, and whether they are still active. */
  standing?: (personId: string) => Promise<'unknown' | 'active' | 'inactive'>;
}
/** Who wrote in the person's own data when it was not the person: the assistant, in a turn of this conversation (`OwnBy`). */
export interface OwnWriter {
  conversation: string;
  model?: string;
}
/** The actor of what a reminder does when it comes, as the person's reminder on a card writes it. */
const REMINDER_ACTOR = 'assistant:reminder';
const RECURRENCES: readonly Recurrence[] = ['day', 'weekday', 'week', 'month'];
const DAY_MS = 86_400_000;
/** Characters as the contract's `maxLength` counts them: code points, not UTF-16 units. */
const length = (text: string) => [...text].length;

const toTask = (row: AssistantTaskRow): AssistantTask => ({
  id: row.id,
  kind: row.kind,
  text: row.text,
  dueAt: row.dueAt,
  ...(row.every ? { every: row.every } : {}),
  state: row.state,
  createdAt: row.createdAt,
  ...(row.conversationId ? { conversation: row.conversationId } : {}),
});
const toNote = (row: AssistantNoteRow): AssistantNote => ({
  id: row.id,
  text: row.text,
  createdAt: row.createdAt,
  ...(row.conversationId ? { conversation: row.conversationId } : {}),
});

export function ownUsecases(deps: OwnDeps) {
  const { store } = deps;
  /**
   * Who wrote, for the audit row: the assistant in a turn, or the person. The conversation it was written in is named
   * (and kept on the row) only while it is one of the person's own conversations.
   */
  async function writer(persona: AuthenticatedContext, by: OwnWriter | undefined) {
    const thread = by ? await store.readThread(persona.id, by.conversation) : undefined;
    const conversationId = thread?.kind === 'question' ? thread.id : null;
    return {
      actor: by ? ASSISTANT_ACTOR : persona.principal.id,
      conversationId,
      details: {
        owner: persona.id,
        by: by ? ('assistant' as const) : ('person' as const),
        ...(conversationId ? { conversation: conversationId } : {}),
        ...(by?.model ? { model: by.model } : {}),
      },
    };
  }
  function textOf(input: string, empty: string, max: number, long: string) {
    const text = typeof input === 'string' ? input.trim() : '';
    if (!text) throw new InputError(empty);
    if (length(text) > max) throw new InputError(long);
    return text;
  }

  /** The person's active reminders, the soonest first, and their notes, the newest first. */
  async function list(persona: AuthenticatedContext): Promise<AssistantOwn> {
    await persona.authorize();
    const [tasks, notes] = await Promise.all([store.activeTasks(persona.id), store.notes(persona.id)]);
    return {
      reminders: tasks.slice(0, OWN_REMINDERS_MAX).map(toTask),
      notes: notes.slice(0, OWN_NOTES_MAX).map(toNote),
    };
  }

  /** Set a reminder at `dueAt`, an instant in the future within `OWN_REMINDER_DAYS_MAX` days, again `every` time. */
  async function remind(
    persona: AuthenticatedContext,
    input: { text: string; dueAt: string; every?: Recurrence },
    by?: OwnWriter,
  ): Promise<AssistantTask> {
    await persona.authorize();
    const text = textOf(
      input.text,
      'Påminnelsen behöver en text.',
      OWN_REMINDER_TEXT_MAX,
      `En påminnelse får vara högst ${OWN_REMINDER_TEXT_MAX} tecken.`,
    );
    const now = deps.clock(),
      at = now.toISOString(),
      due = typeof input.dueAt === 'string' ? Date.parse(input.dueAt) : NaN;
    if (Number.isNaN(due)) throw new InputError('Tiden för påminnelsen går inte att läsa.');
    if (due <= now.getTime()) throw new InputError('Tiden för påminnelsen har redan varit. Välj en tid framåt.');
    if (due > now.getTime() + OWN_REMINDER_DAYS_MAX * DAY_MS)
      throw new InputError(`En påminnelse kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram.`);
    if (input.every !== undefined && !RECURRENCES.includes(input.every))
      throw new InputError('Påminnelsen kan komma tillbaka varje dag, varje vardag, varje vecka eller varje månad.');
    const dueAt = new Date(due).toISOString();
    const { actor, details, conversationId } = await writer(persona, by);
    const task: AssistantTaskRow = {
      id: deps.ids(),
      personId: persona.id,
      kind: 'reminder',
      text,
      dueAt,
      firstDueAt: dueAt,
      every: input.every ?? null,
      state: 'active',
      generation: 1,
      conversationId,
      itemId: null,
      createdAt: at,
      updatedAt: at,
    };
    await store.transaction(async tx => {
      if ((await tx.lockOwn(persona.id)).reminders >= OWN_REMINDERS_MAX)
        throw new InputError(`Du har redan ${OWN_REMINDERS_MAX} påminnelser. Ta bort någon först.`);
      await tx.insertTask(task);
      await tx.scheduleJob(assistantTaskJob(task));
      await tx.writeAudit({
        actor,
        action: 'assistant.reminder.set',
        subject: taskSubject(task.id),
        at,
        details: { dueAt, ...(task.every ? { every: task.every } : {}), generation: task.generation, ...details },
      });
    });
    return toTask(task);
  }

  /** Write a note the person asked to have remembered. */
  async function note(persona: AuthenticatedContext, input: { text: string }, by?: OwnWriter): Promise<AssistantNote> {
    await persona.authorize();
    const text = textOf(
      input.text,
      'Anteckningen behöver en text.',
      OWN_NOTE_TEXT_MAX,
      `En anteckning får vara högst ${OWN_NOTE_TEXT_MAX} tecken.`,
    );
    const at = deps.clock().toISOString();
    const { actor, details, conversationId } = await writer(persona, by);
    const row: AssistantNoteRow = { id: deps.ids(), personId: persona.id, text, conversationId, createdAt: at };
    await store.transaction(async tx => {
      if ((await tx.lockOwn(persona.id)).notes >= OWN_NOTES_MAX)
        throw new InputError(`Du har redan ${OWN_NOTES_MAX} anteckningar. Ta bort någon först.`);
      await tx.insertNote(row);
      await tx.writeAudit({ actor, action: 'assistant.note.added', subject: noteSubject(row.id), at, details });
    });
    return toNote(row);
  }

  /**
   * Take one of the person's active reminders away: it is `cancelled`, and its scheduled job finds it so and does
   * nothing. Undefined, writing nothing, when the person has no active reminder by that id.
   */
  async function removeReminder(
    persona: AuthenticatedContext,
    id: string,
    by?: OwnWriter,
  ): Promise<AssistantTask | undefined> {
    await persona.authorize();
    const at = deps.clock().toISOString();
    const { actor, details } = await writer(persona, by);
    return store.transaction(async tx => {
      await tx.lockOwn(persona.id);
      const task = await tx.lockTask(id);
      if (!task || task.personId !== persona.id || task.state !== 'active') return undefined;
      await tx.updateTask(id, { state: 'cancelled', updatedAt: at });
      await tx.writeAudit({ actor, action: 'assistant.reminder.removed', subject: taskSubject(id), at, details });
      return toTask({ ...task, state: 'cancelled', updatedAt: at });
    });
  }

  /** Remove one of the person's notes. Undefined, writing nothing, when the person has none by that id. */
  async function removeNote(
    persona: AuthenticatedContext,
    id: string,
    by?: OwnWriter,
  ): Promise<AssistantNote | undefined> {
    await persona.authorize();
    const at = deps.clock().toISOString();
    const { actor, details } = await writer(persona, by);
    return store.transaction(async tx => {
      await tx.lockOwn(persona.id);
      const removed = await tx.deleteNote(persona.id, id);
      if (!removed) return undefined;
      await tx.writeAudit({ actor, action: 'assistant.note.removed', subject: noteSubject(id), at, details });
      return toNote(removed);
    });
  }

  /**
   * The reminder's work item at this time: the item of an earlier time brought forward while it is still open, or a new
   * one. Either way the person is told at once (a delivery of kind `reminder`, outside the day's budget, D47), and the
   * item's own history says how it came. The id of the item.
   */
  async function bring(tx: ThreadTx, task: AssistantTaskRow, at: string): Promise<string> {
    const asked = stockholmDayClock(task.createdAt);
    const trigger = {
      reason: `Du bad Fråga AI påminna dig ${asked}${task.every ? ' · ' + RECURRENCE_WORDS[task.every] : ''}`,
      source: OWN_SOURCE,
      at,
    };
    const delivery = {
      id: `assistant-task:${task.id}:${task.generation}`,
      personId: task.personId,
      kind: 'reminder' as const,
    };
    const owner = task.personId;
    const earlier = task.itemId ? await tx.lockThread(task.personId, task.itemId) : undefined;
    if (earlier?.state === 'open') {
      // One open item a reminder: the earlier one comes back to the top of the queue, set aside or not.
      if (earlier.snoozedUntil) await tx.cancelTimer(`snooze:${earlier.id}`, at);
      await tx.updateThread(earlier.id, {
        waitingOn: null,
        snoozedUntil: null,
        remindedAt: at,
        updatedAt: at,
        trigger,
      });
      await tx.addMessage(earlier.id, { role: 'assistant', body: `Påminnelse: ${task.text}`, at });
      await tx.admitDelivery({ ...delivery, threadId: earlier.id, at });
      await tx.writeAudit({
        actor: REMINDER_ACTOR,
        action: 'thread.reminded',
        subject: 'thread:' + earlier.id,
        at,
        details: { reason: 'assistant-reminder', task: task.id, generation: task.generation, owner },
      });
      return earlier.id;
    }
    const id = deps.ids();
    const inserted = await tx.insertThread({
      id,
      personId: task.personId,
      kind: 'pushed',
      topic: reminderTopic(task.id),
      title: task.text,
      state: 'open',
      week: null,
      connector: OWN_CONNECTOR,
      area: REMINDER_AREA,
      summary: '',
      items: [],
      actions: [],
      waitingOn: null,
      deadline: null,
      trigger,
      createdAt: at,
      updatedAt: at,
    });
    // The reminder names the open item of its topic whenever it has one, so another holder is a broken invariant: the
    // transaction is undone and the job tried again, rather than a second item made beside the first.
    if (!inserted) throw new Error(`The reminder ${task.id} has an open work item it does not name.`);
    await tx.addMessage(id, { role: 'assistant', body: `Påminnelse: ${task.text}`, at });
    await tx.admitDelivery({ ...delivery, threadId: id, at });
    await tx.writeAudit({
      actor: REMINDER_ACTOR,
      action: 'thread.pushed',
      subject: 'thread:' + id,
      at,
      details: { task: task.id, generation: task.generation, owner },
    });
    return id;
  }

  /**
   * A task's scheduled job has come (D176 item 9), the generation it was written for. Nothing happens unless the task
   * is still active with that generation and is due: a reminder taken away, set again or already brought finds its old
   * job harmless. A person Clew may no longer bring it to (no longer enabled, no grant, or without the assistant's own
   * items) gets nothing: the task is `blocked` and says why. Otherwise the reminder comes as a work item (`bring`), and
   * one without a recurrence is `done`; one with a recurrence gets its next generation, due at the next time after now
   * (`nextOccurrence`), with that generation's job, in the same transaction. Idempotent: a job run twice finds the
   * generation moved on or the task done.
   */
  async function due(taskId: string, generation: number): Promise<'fired' | 'blocked' | 'skipped'> {
    const at = deps.clock().toISOString();
    const seen = await store.readTask(taskId);
    if (!taskFires(seen, generation, at)) return 'skipped';
    // Asked before the transaction, as a reminder on a card asks its authority: it reads the grant and the registry.
    const reaches = deps.reaches ? await deps.reaches(seen.personId) : false;
    return store.transaction(async tx => {
      const task = await tx.lockTask(taskId);
      if (!taskFires(task, generation, at)) return 'skipped';
      const owner = task.personId,
        subject = taskSubject(task.id);
      if (!reaches) {
        await tx.updateTask(task.id, { state: 'blocked', updatedAt: at });
        await tx.writeAudit({
          actor: REMINDER_ACTOR,
          action: 'assistant.reminder.blocked',
          subject,
          at,
          details: { owner, reason: 'authority-revoked' },
        });
        return 'blocked';
      }
      const thread = await bring(tx, task, at);
      const next = task.every ? nextOccurrence(task.firstDueAt, task.every, at) : undefined;
      if (next) {
        const raised = { generation: task.generation + 1, dueAt: next };
        await tx.updateTask(task.id, { ...raised, itemId: thread, updatedAt: at });
        await tx.scheduleJob(assistantTaskJob({ id: task.id, ...raised }));
      } else await tx.updateTask(task.id, { state: 'done', itemId: thread, updatedAt: at });
      await tx.writeAudit({
        actor: REMINDER_ACTOR,
        action: 'assistant.reminder.fired',
        subject,
        at,
        details: { owner, generation, thread, ...(next ? { next } : {}) },
      });
      return 'fired';
    });
  }

  /**
   * Every reminder and note of a person erased by an operator (`scripts/assistant-erase.ts`), one of the steps that
   * erase a leaver (D123): in one transaction, with one `assistant.person_erased` row about `person:<id>` that holds the
   * counts alone. Refused, writing nothing, for an id the installation does not hold and for a person who is still
   * active, as every module's erasure is. The work items reminders became are the person's threads and stay with them.
   */
  async function erasePerson(
    actor: string,
    personId: string,
  ): Promise<{ refused: 'unknown' | 'active' } | { tasks: number; notes: number }> {
    const standing = deps.standing ? await deps.standing(personId) : 'unknown';
    if (standing !== 'inactive') return { refused: standing };
    const at = deps.clock().toISOString();
    return store.transaction(async tx => {
      await tx.lockOwn(personId);
      const erased = await tx.eraseOwn(personId);
      await tx.writeAudit({
        actor,
        action: 'assistant.person_erased',
        subject: 'person:' + personId,
        at,
        details: { ...erased },
      });
      return erased;
    });
  }

  return { list, remind, note, removeReminder, removeNote, due, erasePerson };
}
export type OwnUsecases = ReturnType<typeof ownUsecases>;
