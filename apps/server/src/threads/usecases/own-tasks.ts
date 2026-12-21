import {
  OWN_REMINDER_DAYS_MAX,
  OWN_TASKS_MAX,
  OWN_TASK_TEXT_MAX,
  stockholmDayClock,
  type AuthenticatedContext,
  type MessageMeta,
  type Recurrence,
  type StandingTask,
} from '@clew/contracts';
import { InputError } from '../../context';
import { visibleThread } from '../access';
import { closeSourceCard } from './refresh';
import type { AssistantTaskRow, ThreadTx } from '../model';
import { PRESENCE_MS } from '../refresh-model';
import {
  RECURRENCE_WORDS,
  TASK_ACTOR,
  TASK_ANSWER_MS,
  TASK_SIGNAL_GAP_MS,
  answerCopy,
  assistantTaskJob,
  nextOccurrence,
  pendingTask,
  standingTopic,
  taskFires,
  taskRunJob,
  taskSubject,
  taskTurnKey,
} from '../domain';
import { OWN_CONNECTOR, OWN_SOURCE, TASK_AREA } from '../own-connector';
import {
  RECURRENCES,
  futureTime,
  ownWriter,
  textOf,
  toStanding,
  type OwnDeps,
  type OwnWriter,
  type TaskAnswer,
} from './own-shared';

/** What a standing task's work item says when the assistant could not answer it this time. */
export const TASK_FAILED_LINE = 'Fråga AI kunde inte göra uppdraget den här gången.';
const TIMED_OUT = Symbol('timed out');
type Failed = { failed: 'timeout' | 'error' | 'unavailable' };
export type RunOutcome = 'ran' | 'failed' | 'waiting' | 'blocked' | 'skipped';

/**
 * The assistant's standing tasks ("uppdrag") for a person (D176 item 9), a part of `ownUsecases`. A standing task is
 * what the person asked to have done, set off either by a time (`dueAt`, again with `every`, as a reminder's) or by a
 * connection (`on`): a work item that connection raises for the person, new or raised again.
 *
 * Set off, it is pending: at most one run waits at a time. It is carried out as the person only while they are present
 * (D103 item 4): their most recently active session saw them within `PRESENCE_MS`. Until then nothing is asked, neither
 * the model nor any connector; the task waits and says so once (`assistant.task.waiting`), and the next time the person
 * is here (`present`) its run is scheduled. Carried out, the assistant's answer, asked as the person in a conversation
 * of theirs, comes as a work item in Att göra from "Fråga AI" under "Uppdrag", one open item a task, with the answer's
 * record of whom it is about (D150). An answer that fails or does not come in time brings one line that says so; a task
 * tries once each time it is set off.
 */
export function standingTaskUsecases(deps: OwnDeps) {
  const { store } = deps;
  const writer = ownWriter(store);
  const name = (connector: string) => (deps.system?.(connector) || connector).slice(0, 120);
  const log = deps.log ?? (() => {});

  /** The connections a standing task may be set on: those whose work items the person may get, never the assistant's own. */
  async function connections(persona: AuthenticatedContext) {
    if (!deps.sources) return [];
    const ids = [...new Set(await deps.sources(persona))].filter(id => id !== OWN_CONNECTOR);
    return ids.map(connector => ({ connector, system: name(connector) }));
  }
  async function systems(persona: AuthenticatedContext): Promise<Array<{ connector: string; system: string }>> {
    await persona.authorize();
    return connections(persona);
  }

  /**
   * Set a standing task: at `dueAt`, an instant in the future within `OWN_REMINDER_DAYS_MAX` days, again `every` time;
   * or whenever the connection `on` raises a work item for the person, new or again. Exactly one of the two.
   */
  async function task(
    persona: AuthenticatedContext,
    input: { text: string; dueAt?: string; every?: Recurrence; on?: string },
    by?: OwnWriter,
  ): Promise<StandingTask> {
    await persona.authorize();
    const text = textOf(
      input.text,
      'Uppdraget behöver en text.',
      OWN_TASK_TEXT_MAX,
      `Ett uppdrag får vara högst ${OWN_TASK_TEXT_MAX} tecken.`,
    );
    const timed = input.dueAt != null,
      signalled = input.on != null;
    if (timed && signalled)
      throw new InputError('Ett uppdrag sätts i gång antingen vid en tid eller av ett system, inte av båda.');
    if (!timed && !signalled)
      throw new InputError('Säg när uppdraget ska göras: vid en tid eller när något nytt kommer från ett system.');
    if (input.every != null && !timed) throw new InputError('Bara ett uppdrag som görs vid en tid kan komma tillbaka.');
    if (input.every != null && !RECURRENCES.includes(input.every))
      throw new InputError('Uppdraget kan komma tillbaka varje dag, varje vardag, varje vecka eller varje månad.');
    const now = deps.clock(),
      at = now.toISOString();
    const dueAt = timed
      ? futureTime(input.dueAt, now, {
          unread: 'Tiden för uppdraget går inte att läsa.',
          passed: 'Tiden för uppdraget har redan varit. Välj en tid framåt.',
          far: `Ett uppdrag kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram.`,
        })
      : null;
    const on = signalled ? input.on! : null;
    if (on !== null && (typeof on !== 'string' || !(await connections(persona)).some(s => s.connector === on)))
      throw new InputError('Ett uppdrag kan bara sättas i gång av ett system som du får ärenden från.');
    const { actor, details, conversationId, insert } = await writer(persona, by);
    const row: AssistantTaskRow = {
      id: deps.ids(),
      personId: persona.id,
      kind: 'task',
      text,
      dueAt,
      firstDueAt: dueAt,
      every: input.every ?? null,
      on,
      state: 'active',
      generation: 1,
      conversationId,
      itemId: null,
      pendingSince: null,
      waitingSince: null,
      // Only a work item created after the task sets it off.
      seenAt: on ? at : null,
      lastAt: null,
      lastOutcome: null,
      lastConversationId: null,
      createdAt: at,
      updatedAt: at,
    };
    return insert(
      'tasks',
      toStanding(row, name),
      held => {
        if (held.tasks >= OWN_TASKS_MAX)
          throw new InputError(`Du har redan ${OWN_TASKS_MAX} uppdrag. Ta bort något först.`);
      },
      async tx => {
        await tx.insertTask(row);
        if (dueAt) await tx.scheduleJob(assistantTaskJob({ id: row.id, generation: row.generation, dueAt }));
        await tx.writeAudit({
          actor,
          action: 'assistant.task.set',
          subject: taskSubject(row.id),
          at,
          details: {
            ...(dueAt ? { dueAt } : {}),
            ...(row.every ? { every: row.every } : {}),
            ...(on ? { on } : {}),
            generation: row.generation,
            ...details,
          },
        });
      },
    );
  }

  /**
   * Take one of the person's active standing tasks away: it is `cancelled`, and its scheduled job or run finds it so and
   * does nothing. Undefined, writing nothing, when the person has no active standing task by that id.
   */
  async function removeTask(
    persona: AuthenticatedContext,
    id: string,
    by?: OwnWriter,
  ): Promise<StandingTask | undefined> {
    await persona.authorize();
    const at = deps.clock().toISOString();
    const { actor, details, remove } = await writer(persona, by);
    return remove('tasks', id, async tx => {
      const task = await tx.lockTask(id);
      if (!task || task.personId !== persona.id || task.kind !== 'task' || task.state !== 'active') return undefined;
      await tx.updateTask(id, { state: 'cancelled', runUntil: null, updatedAt: at });
      await tx.writeAudit({ actor, action: 'assistant.task.removed', subject: taskSubject(id), at, details });
      return toStanding({ ...task, state: 'cancelled', updatedAt: at }, name);
    });
  }

  /**
   * A standing task's time has come (its scheduled job, fenced by the generation as a reminder's is): in one
   * transaction it is set off, unless a run of it already waits, its next generation and that generation's job are
   * written when it recurs, and the generation is raised when it does not, so the job run again finds nothing to do.
   * Then it is carried out (`run`).
   */
  async function due(seen: AssistantTaskRow, generation: number): Promise<RunOutcome> {
    const at = deps.clock().toISOString();
    if (!taskFires(seen, generation, at)) return 'skipped';
    const fired = await store.transaction(async tx => {
      const task = await tx.lockTask(seen.id);
      if (!taskFires(task, generation, at) || task.kind !== 'task') return false;
      const next = task.every && task.firstDueAt ? nextOccurrence(task.firstDueAt, task.every, at) : undefined;
      const raised = task.generation + 1;
      await tx.updateTask(task.id, {
        generation: raised,
        ...(next ? { dueAt: next } : {}),
        ...(task.pendingSince ? {} : { pendingSince: at }),
        updatedAt: at,
      });
      if (next) await tx.scheduleJob(assistantTaskJob({ id: task.id, generation: raised, dueAt: next }));
      await tx.writeAudit({
        actor: TASK_ACTOR,
        action: 'assistant.task.due',
        subject: taskSubject(task.id),
        at,
        details: { owner: task.personId, generation, reason: 'time', ...(next ? { next } : {}) },
      });
      return true;
    });
    return fired ? run(seen.id) : 'skipped';
  }

  /** The assistant's answer, or why there is none: it failed, did not come within `answerMs`, or nothing answers. */
  async function ask(
    persona: AuthenticatedContext,
    task: AssistantTaskRow & { pendingSince: string },
  ): Promise<TaskAnswer | Failed> {
    if (!deps.answer) return { failed: 'unavailable' };
    try {
      const controller = new AbortController();
      const work = deps.answer(persona, { task: task.id, text: task.text, key: taskTurnKey(task) }, controller.signal);
      const answer = deps.wait
        ? await Promise.race([work, deps.wait(deps.answerMs ?? TASK_ANSWER_MS).then((): typeof TIMED_OUT => TIMED_OUT)])
        : await work;
      if (answer === TIMED_OUT) {
        // Stop the turn only when the deadline won. A late reply cannot replace this run's failure.
        controller.abort();
        return { failed: 'timeout' };
      }
      return typeof answer?.body === 'string' && answer.body && typeof answer.conversation === 'string'
        ? answer
        : { failed: 'error' };
    } catch {
      return { failed: 'error' };
    }
  }

  /**
   * What the task's run brings to the person: the work item of an earlier run brought forward while open and readable,
   * with the new message added, or a new one. Either way it is admitted as an ordinary delivery, inside the day's
   * attention budget (D47), and the item's own history says how it came. The id of the item.
   */
  async function bring(
    tx: ThreadTx,
    persona: AuthenticatedContext,
    task: AssistantTaskRow & { pendingSince: string },
    at: string,
    message: { body: string; meta?: MessageMeta },
  ): Promise<string> {
    const set = task.every
      ? ' · ' + RECURRENCE_WORDS[task.every]
      : task.on
        ? ' · när något nytt kommer från ' + name(task.on)
        : '';
    const trigger = {
      reason: `Du bad Fråga AI göra det här ${stockholmDayClock(task.createdAt)}${set}`,
      source: OWN_SOURCE,
      at,
    };
    const owner = task.personId,
      topic = standingTopic(task.id);
    const delivery = {
      id: `assistant-task:${task.id}:${Date.parse(task.pendingSince)}`,
      personId: owner,
      kind: 'automatic' as const,
    };
    const said = {
      role: 'assistant' as const,
      body: message.body,
      at,
      ...(message.meta ? { meta: message.meta } : {}),
    };
    const previous = task.itemId ? await tx.lockThread(owner, task.itemId) : undefined;
    const earlier = previous?.state === 'open' && previous.topic === topic ? previous : undefined;
    if (earlier && deps.registry && visibleThread(deps.registry, persona, earlier)) {
      // One open item a task: the earlier one comes back to the top of the queue with the new answer, set aside or not.
      if (earlier.snoozedUntil) await tx.cancelTimer(`snooze:${earlier.id}`, at);
      await tx.updateThread(earlier.id, {
        waitingOn: null,
        snoozedUntil: null,
        summary: message.body,
        updatedAt: at,
        trigger,
      });
      await tx.addMessage(earlier.id, said);
      await tx.admitDelivery({ ...delivery, threadId: earlier.id, at });
      await tx.writeAudit({
        actor: TASK_ACTOR,
        action: 'thread.refreshed',
        subject: 'thread:' + earlier.id,
        at,
        details: { reason: 'assistant-task', task: task.id, owner },
      });
      return earlier.id;
    }
    if (earlier) {
      // One inaccessible answer hides the entire card. Keep its history under its original authority and free
      // the topic for this run, atomically with the new card and the task's pointer to it.
      await closeSourceCard(tx, earlier.id, at);
      await tx.writeAudit({
        actor: TASK_ACTOR,
        action: 'thread.superseded',
        subject: 'thread:' + earlier.id,
        at,
        details: { connector: OWN_CONNECTOR, task: task.id, owner },
      });
    }
    const id = deps.ids();
    const inserted = await tx.insertThread({
      id,
      personId: owner,
      kind: 'pushed',
      topic,
      title: task.text,
      state: 'open',
      week: null,
      connector: OWN_CONNECTOR,
      area: TASK_AREA,
      // What the item leads with is the answer itself, as a card made from an answer does (`cardFromAnswer`); it is
      // sent only while that answer is shown (`withholding`, D150).
      summary: message.body,
      items: [],
      actions: [],
      waitingOn: null,
      deadline: null,
      trigger,
      createdAt: at,
      updatedAt: at,
    });
    // The task names the open item of its topic whenever it has one, so another holder is a broken invariant: the
    // transaction is undone and the run tried again, rather than a second item made beside the first.
    if (!inserted) throw new Error(`The standing task ${task.id} has an open work item it does not name.`);
    await tx.addMessage(id, said);
    await tx.admitDelivery({ ...delivery, threadId: id, at });
    await tx.writeAudit({
      actor: TASK_ACTOR,
      action: 'thread.pushed',
      subject: 'thread:' + id,
      at,
      details: { task: task.id, owner },
    });
    return id;
  }

  /**
   * Claim a pending run in a short transaction. No database lock spans the call to the assistant. A crashed
   * worker's successor uses the same turn key (pendingSince), but a strictly later deadline (runUntil), so
   * the old worker cannot deliver a late reply. The next presence poll schedules recovery of pending tasks.
   */
  async function run(taskId: string): Promise<RunOutcome> {
    const seen = await store.transaction(async tx => {
      const task = await tx.lockTask(taskId);
      const now = deps.clock();
      if (!pendingTask(task) || (task.runUntil && Date.parse(task.runUntil) > now.getTime())) return;
      // Leave half a minute for the presence checks and for recording a timeout.
      const runUntil = new Date(now.getTime() + (deps.answerMs ?? TASK_ANSWER_MS) + 30_000).toISOString();
      await tx.updateTask(taskId, { runUntil, updatedAt: now.toISOString() });
      return { ...task, runUntil };
    });
    if (!seen) return 'skipped';
    const { pendingSince, personId: owner, runUntil } = seen;
    const subject = taskSubject(taskId);
    const fenced = (write: (tx: ThreadTx, task: AssistantTaskRow & { pendingSince: string }) => Promise<RunOutcome>) =>
      store.transaction(async tx => {
        const task = await tx.lockTask(taskId);
        if (
          !pendingTask(task) ||
          task.pendingSince !== pendingSince ||
          task.runUntil !== runUntil ||
          runUntil <= deps.clock().toISOString()
        )
          return 'skipped' as const;
        return write(tx, task);
      });

    // Re-read both authority and presence before asking and before delivery. A session is never persisted.
    async function access(original?: AuthenticatedContext): Promise<AuthenticatedContext | RunOutcome> {
      const reached = await deps.reaches?.(owner);
      const here = reached ? await deps.presence?.(owner) : undefined;
      const now = deps.clock();
      const at = now.toISOString();
      if (
        !reached ||
        (original && here?.persona.id === owner && original.authorizationVersion !== here.persona.authorizationVersion)
      ) {
        return fenced(async tx => {
          await tx.updateTask(taskId, {
            state: 'blocked',
            pendingSince: null,
            waitingSince: null,
            runUntil: null,
            updatedAt: at,
          });
          await tx.writeAudit({
            actor: TASK_ACTOR,
            action: 'assistant.task.blocked',
            subject,
            at,
            details: { owner, reason: 'authority-revoked' },
          });
          return 'blocked';
        });
      }
      if (here?.persona.id === owner && Date.parse(here.lastActiveAt) >= now.getTime() - PRESENCE_MS)
        return here.persona;
      return fenced(async (tx, task) => {
        await tx.updateTask(taskId, { waitingSince: task.waitingSince ?? at, runUntil: null, updatedAt: at });
        if (!task.waitingSince)
          await tx.writeAudit({
            actor: TASK_ACTOR,
            action: 'assistant.task.waiting',
            subject,
            at,
            details: { owner, reason: 'absent' },
          });
        return 'waiting';
      });
    }
    const here = await access();
    if (typeof here === 'string') return here;
    if (runUntil <= deps.clock().toISOString()) return 'skipped';
    const answered = await ask(here, seen);
    const ok = 'body' in answered;
    // The conversation its answer stands in is kept while it is one of the person's own.
    const conversation =
      ok && (await store.readThread(owner, answered.conversation))?.kind === 'question' ? answered.conversation : null;
    const current = await access(here);
    if (typeof current === 'string') return current;
    const at = deps.clock().toISOString();
    return fenced(async (tx, task) => {
      const thread = await bring(
        tx,
        current,
        task,
        at,
        ok ? { body: answered.body, meta: answerCopy(answered.meta) } : { body: TASK_FAILED_LINE },
      );
      // A task with one time and no recurrence has been carried out, or tried, once: it is done.
      const once = task.dueAt !== null && !task.every;
      await tx.updateTask(taskId, {
        pendingSince: null,
        waitingSince: null,
        runUntil: null,
        lastAt: at,
        lastOutcome: ok ? 'answered' : 'failed',
        lastConversationId: conversation,
        itemId: thread,
        ...(once ? { state: 'done' as const } : {}),
        updatedAt: at,
      });
      await tx.writeAudit(
        ok
          ? {
              actor: TASK_ACTOR,
              action: 'assistant.task.ran',
              subject,
              at,
              details: { owner, thread, ...(conversation ? { conversation } : {}), present: true },
            }
          : {
              actor: TASK_ACTOR,
              action: 'assistant.task.failed',
              subject,
              at,
              details: { owner, reason: answered.failed, thread },
            },
      );
      return ok ? ('ran' as const) : ('failed' as const);
    });
  }

  /**
   * The person is here, on their own ask (their list of work items): every standing task of theirs that a connection
   * sets off, and whose connection has raised an open work item for them since the task last saw one, is set off,
   * unless a run of it already waits or it was carried out within `TASK_SIGNAL_GAP_MS`. An item the source raises again
   * (it changed the item, which reopens it) is as new as one it makes: `newestPushed` goes by when the source last
   * raised each item, never by when the item was made. Then the run of every task of theirs that waits is scheduled at
   * once (`taskRunJob`, at most once in five minutes for the same run). One indexed read when the person has no
   * standing task. Never throws for a task's sake: a failure is said in the log, and the next ask tries again.
   */
  async function present(persona: AuthenticatedContext): Promise<void> {
    const tasks = await store.activeTasks(persona.id, 'task');
    if (!tasks.length) return;
    await persona.authorize();
    const now = deps.clock(),
      at = now.toISOString();
    let named: Promise<Set<string>> | undefined;
    const pending = new Map<string, string>();
    for (const task of tasks) {
      if (task.pendingSince) {
        if (!task.runUntil || task.runUntil <= at) pending.set(task.id, task.pendingSince);
        continue;
      }
      if (!task.on || (task.lastAt && now.getTime() - Date.parse(task.lastAt) < TASK_SIGNAL_GAP_MS)) continue;
      const on = task.on;
      try {
        const newest = await store.newestPushed(persona.id, on, task.seenAt ?? task.createdAt);
        if (!newest) continue;
        named ??= connections(persona).then(list => new Set(list.map(s => s.connector)));
        if (!(await named).has(on)) continue;
        const set = await store.transaction(async tx => {
          const locked = await tx.lockTask(task.id);
          if (
            !locked ||
            locked.kind !== 'task' ||
            locked.state !== 'active' ||
            locked.pendingSince !== null ||
            locked.seenAt !== task.seenAt
          )
            return false;
          await tx.updateTask(task.id, { pendingSince: at, seenAt: newest, updatedAt: at });
          await tx.writeAudit({
            actor: TASK_ACTOR,
            action: 'assistant.task.due',
            subject: taskSubject(task.id),
            at,
            details: { owner: persona.id, reason: 'signal', connector: on },
          });
          return true;
        });
        if (set) pending.set(task.id, at);
      } catch (error) {
        log('assistant: a standing task could not be set off', task.id, error);
      }
    }
    if (!pending.size) return;
    try {
      await store.transaction(async tx => {
        for (const [id, since] of pending) await tx.scheduleJob(taskRunJob({ id, pendingSince: since }, at));
      });
    } catch (error) {
      log('assistant: the run of a standing task could not be scheduled', error);
    }
  }

  return { systems, task, removeTask, due, run, present, name };
}
