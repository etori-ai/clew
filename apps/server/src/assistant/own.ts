import {
  ACTS_MAX,
  OWN_NOTE_TEXT_MAX,
  OWN_REMINDER_DAYS_MAX,
  OWN_REMINDER_TEXT_MAX,
  OWN_TASK_TEXT_MAX,
  type AssistantAct,
  type AssistantOwn,
  type AuthenticatedContext,
  type Recurrence,
  type StandingTask,
  type TurnEvent,
  type TurnStep,
} from '@clew/contracts';
import { CLEW_SOURCE } from '@clew/connectors';
import { dayLabel, displayDate, timeLabel, timeZone } from '@clew/calendar/dates';
import { Temporal } from 'temporal-polyfill';
import { InputError } from '../context';
import type { ThreadTx } from '../threads/model';
import { ownPreview, type OwnEdit } from '../threads/own-edits';
import type { ClewTool, OwnPromptContext } from './model';
import type { OwnTurnWriter, OwnPort } from './ports';
import { bounded, MATERIAL_READ_MS } from './workingset';

/**
 * The assistant's own model tools (D176 item 9): a reminder it sets for the person (`clew.remind`), a standing task it
 * gives itself for them (`clew.task`), a note it keeps because the person asked it to remember something (`clew.note`),
 * and any of them taken away again (`clew.cancel`). They write in the person's own data in Clew through `OwnPort`,
 * which checks the limits and writes the audit rows; the turn keeps what each did as an act on its answer
 * (`MessageMeta.acts`), counts them in its own audit row and shows each as a step. What the person has kept is read once
 * at the turn's start and told to the model by short handles (`p1`, `u1`, `m1`), never by an id. A standing task's own
 * turn, which nobody watches, writes nothing: it is offered none of these tools and is told the person's notes alone.
 */
export const REMIND_TOOL = 'clew.remind';
export const NOTE_TOOL = 'clew.note';
export const TASK_TOOL = 'clew.task';
export const CANCEL_TOOL = 'clew.cancel';
export const OWN_DATA_TOOLS: readonly string[] = [REMIND_TOOL, NOTE_TOOL, TASK_TOOL, CANCEL_TOOL];
/**
 * How many characters of the person's own data the prompt carries, its three headings (reminders, standing tasks and
 * notes) together: the most the two headings before standing tasks could carry, so the prompt is no longer for them.
 * Each heading is given an equal share, and what one heading does not need goes to the others (`toldShares`); under
 * each, the first lines that fit, and the rest counted.
 */
export const OWN_TOLD_CHARS = 4_000;
/** What the model is told when the answer keeps no more acts (`ACTS_MAX`). */
export const ACTS_FULL = `Du har redan gjort ${ACTS_MAX} saker i det här svaret, och fler får inte plats. Inget mer är gjort: be personen fråga igen.`;
/** What the model is told when the time it gave cannot be read. */
export const AT_UNREADABLE =
  'Tiden går inte att läsa. Skriv den som YYYY-MM-DDTHH:mm i svensk tid, till exempel 2026-12-15T09:00. Inget är satt.';
export const AT_PAST = 'Tiden har redan varit. Inget är satt: fråga personen efter en tid som inte har varit.';
export const AT_FAR = `En påminnelse kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram. Inget är satt.`;
/** A standing task's time lies too far ahead: the same bound as a reminder's, in the task's words. */
export const TASK_AT_FAR = `Ett uppdrag kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram. Inget är satt.`;
/** A standing task is set off by a time or by a system, never both and never neither. */
export const TASK_AT_OR_WHEN =
  'Ange antingen at (en tid) eller when (ett system som sätter igång uppdraget), inte båda och inte ingen av dem. Inget är satt.';
/** A standing task a system sets off comes again with every new thing from there; `every` belongs to a time. */
export const TASK_EVERY_WITHOUT_AT =
  'every hör bara till at. Ett uppdrag som ett system sätter igång görs varje gång något nytt kommer därifrån. Inget är satt.';
/** What the model is told with a standing task set, in one line, so that it tells the person what will happen. */
export const TASK_PRESENT =
  'Uppdraget görs när det sätts igång och personen är inne i Clew. Sätts det igång när personen är borta, väntar det tills personen är tillbaka. Svaret kommer till Att göra.';
/** No connection of the person's can set a standing task off. */
export const TASK_NO_SYSTEMS =
  'Inget av personens system kan sätta igång ett uppdrag. Sätt en tid med at i stället, eller säg det till personen. Inget är satt.';
/** The connections a standing task may be set on could not be read. */
export const TASK_SYSTEMS_UNREAD =
  'Det gick inte att se vilka system som kan sätta igång ett uppdrag just nu. Inget är satt.';
/** How many system names an unknown name is answered with. */
const SYSTEMS_TOLD_MAX = 20;
const STOPPED = 'Frågan är stoppad. Inget är gjort.';
const LOCAL_TIME = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const DAY_MS = 86_400_000;
const RECURRENCES: readonly Recurrence[] = ['day', 'weekday', 'week', 'month'];
/** How each recurrence is said to the model and in the prompt. */
export const EVERY_WORDS: Record<Recurrence, string> = {
  day: 'varje dag',
  weekday: 'varje vardag',
  week: 'varje vecka',
  month: 'varje månad',
};
const either = new Intl.ListFormat('sv', { type: 'disjunction' });

/**
 * What one turn carried out alone (D176 item 8), in order: the reminders, standing tasks and notes it wrote or took
 * away, and an action the server decided under an administrator's rule. One answer keeps `ACTS_MAX` of them; a place is
 * held before the write starts, so two calls in one step never keep more.
 */
export interface TurnActs {
  readonly list: AssistantAct[];
  /** Holds a place for one more act; false when the answer keeps no more. */
  reserve(): boolean;
  /** Fills a place held with what was done, or gives it back when nothing was. */
  settle(act?: AssistantAct): void;
}
export function turnActs(): TurnActs {
  const list: AssistantAct[] = [];
  let held = 0;
  return {
    list,
    reserve: () => {
      if (list.length + held >= ACTS_MAX) return false;
      held++;
      return true;
    },
    settle: act => {
      held = Math.max(0, held - 1);
      if (act) list.push(act);
    },
  };
}

/**
 * A local wall time in the installation's zone (`YYYY-MM-DDTHH:mm`) as the instant a reminder is due, or what is wrong
 * with it in the model's words: one that cannot be read, has been, or lies more than `OWN_REMINDER_DAYS_MAX` days ahead.
 * A time the clock skips in spring is moved forward and one it passes twice in autumn is the first, as a calendar does.
 */
export function reminderInstant(at: string, now: Date): { dueAt: string } | { problem: string } {
  const local = at.trim();
  if (!LOCAL_TIME.test(local)) return { problem: AT_UNREADABLE };
  let ms: number;
  try {
    ms = Temporal.PlainDateTime.from(local, { overflow: 'reject' })
      .toZonedDateTime(timeZone, { disambiguation: 'compatible' })
      .toInstant().epochMilliseconds;
  } catch {
    return { problem: AT_UNREADABLE };
  }
  if (ms <= now.getTime()) return { problem: AT_PAST };
  if (ms > now.getTime() + OWN_REMINDER_DAYS_MAX * DAY_MS) return { problem: AT_FAR };
  return { dueAt: new Date(ms).toISOString() };
}

/** When a reminder comes, in words: the day and the time, with the year when it is not this one. */
export function whenWords(dueAt: string, now: Date): string {
  const day = displayDate(dueAt);
  const year = day.slice(0, 4) === displayDate(now.toISOString()).slice(0, 4) ? '' : ` ${day.slice(0, 4)}`;
  return `${dayLabel(day)}${year} kl. ${timeLabel(dueAt)}`;
}

/** What sets a standing task off, in words: its time and recurrence, or the system whose new things do. */
export function taskWhenWords(task: Pick<StandingTask, 'dueAt' | 'every' | 'on'>, now: Date): string {
  if (task.on) return `när något nytt kommer från ${task.on.system}`;
  if (!task.dueAt) return '';
  return `${whenWords(task.dueAt, now)}${task.every ? `, ${EVERY_WORDS[task.every]}` : ''}`;
}

/** A system's name as it is compared: without case, accents or extra spaces. */
const plainName = (name: string) =>
  name.normalize('NFD').replace(/\p{M}/gu, '').toLocaleLowerCase('sv').replace(/\s+/g, ' ').trim();

/**
 * The connection a standing task named by `name` is set on: the one of the person's systems whose name is the same
 * without case and accents, or what is wrong in the model's words: no system, none by that name (with the names it may
 * choose from), or more than one by it.
 */
export function systemNamed(
  name: string,
  systems: ReadonlyArray<{ connector: string; system: string }>,
): { connector: string; system: string } | { problem: string } {
  if (!systems.length) return { problem: TASK_NO_SYSTEMS };
  const wanted = plainName(name);
  const found = systems.filter(s => plainName(s.system) === wanted);
  if (found.length === 1) return found[0]!;
  const names = [...new Set(systems.map(s => s.system))].slice(0, SYSTEMS_TOLD_MAX);
  return {
    problem: found.length
      ? `Flera system heter så, och uppdraget kan inte sättas på något av dem. Sätt en tid med at i stället. Inget är satt.`
      : `Det finns inget system som heter så och som kan sätta igång ett uppdrag. Välj ett av dem som finns: ${either.format(names)}. Inget är satt.`,
  };
}

/** What the prompt carries of the person's own data: one line per item, by its handle, and how many more there are. */
export type OwnPrompt = OwnPromptContext;
/** What the turn's audit row counts of what the assistant did in the person's own data; never a text or a time. */
export type OwnAudit = { reminders?: number; tasks?: number; notes?: number; removed?: number };

export interface OwnTurn {
  persona: AuthenticatedContext;
  port: OwnPort;
  acts: TurnActs;
  now: () => Date;
  emit: (event: TurnEvent) => void;
  step: () => string;
  /** The conversation id to persist with the prepared changes. */
  conversation: () => string;
  /** The model the turn was sent to, which the audit rows name. */
  model?: string;
  signal?: AbortSignal;
  /** How long the read at the turn's start may take (`MATERIAL_READ_MS`). */
  readMs?: number;
  /**
   * Whether the turn may write in the person's own data; false on a standing task's own turn, which nobody watches:
   * it is offered no tool here and is told the person's notes alone, without handles. True when absent.
   */
  writes?: boolean;
  log: (message: string, ...details: unknown[]) => void;
}
export interface OwnSession {
  unavailable: boolean;
  /** Ids of just the notes in the bounded prompt. */
  noteIds: string[];
  tools: ClewTool[];
  /** What the prompt carries, empty headings included when the person has kept nothing or it could not be read. */
  prompt(): OwnPrompt;
  /** The counts for the turn's audit row; undefined when the turn did nothing of it. */
  audit(): OwnAudit | undefined;
  /** Hold model text once a write starts. The saved answer replaces it. */
  readonly writing: boolean;
  /** Close the turn to late tool completions before reading its receipts. */
  seal(): void;
  apply(tx: ThreadTx): Promise<void>;
  committed(): void;
}

type Held = { of: 'reminder' | 'task' | 'note'; id: string; text: string };

/**
 * How the characters the prompt carries of the person's own data are shared among its headings, given how many each
 * would need: an equal part each, and what a heading does not need is shared again among the ones that need more.
 */
export function toldShares(needs: readonly number[], total: number): number[] {
  const given = needs.map(() => 0);
  let left = total;
  let open = needs.flatMap((need, i) => (need > 0 ? [i] : []));
  while (open.length && left > 0) {
    const part = Math.floor(left / open.length);
    const met = open.filter(i => needs[i]! - given[i]! <= part);
    if (!met.length) {
      for (const i of open) given[i] = given[i]! + part;
      break;
    }
    for (const i of met) {
      left -= needs[i]! - given[i]!;
      given[i] = needs[i]!;
    }
    open = open.filter(i => !met.includes(i));
  }
  return given;
}

type PromptItem = { line: string; handle?: string; held: Held };
/** Register only the handles the model is told. A guessed handle past the prompt limit cannot remove anything. */
function bound(lines: PromptItem[], chars: number, handles: Map<string, Held>): { told: string[]; more: number } {
  const told: string[] = [];
  let used = 0;
  for (const { line, handle, held } of lines) {
    if (used + line.length > chars) break;
    if (handle) handles.set(handle, held);
    told.push(line);
    used += line.length;
  }
  return { told, more: lines.length - told.length };
}
const length = (lines: PromptItem[]) => lines.reduce((sum, item) => sum + item.line.length, 0);

const CANCEL_WORDS: Record<Held['of'], { running: string; done: string; failed: string }> = {
  reminder: {
    running: 'Tar bort en påminnelse',
    done: 'Tog bort en påminnelse',
    failed: 'Kunde inte ta bort påminnelsen',
  },
  task: { running: 'Tar bort ett uppdrag', done: 'Tog bort ett uppdrag', failed: 'Kunde inte ta bort uppdraget' },
  note: {
    running: 'Tar bort en anteckning',
    done: 'Tog bort en anteckning',
    failed: 'Kunde inte ta bort anteckningen',
  },
};

/**
 * The turn's own tools over the person's own data, opened at the turn's start: what the person has kept, read once and
 * bounded in time. A read that fails is logged and told as nothing, and the tools still work. While the person has
 * switched off new notes (`memory.on` false) `clew.note` is not offered and the prompt says so; the notes already kept
 * are still told, and `clew.cancel` still takes one away.
 */
export async function openOwn(turn: OwnTurn): Promise<OwnSession> {
  const { persona, port } = turn;
  const writes = turn.writes !== false;
  let unavailable = false;
  let kept: AssistantOwn = { reminders: [], tasks: [], notes: [], memory: { on: true } };
  try {
    kept = await bounded(turn.readMs ?? MATERIAL_READ_MS, () => port.list(persona));
  } catch (error) {
    unavailable = true;
    turn.log('assistant: the person’s own data was not read:', error instanceof Error ? error.name : typeof error);
  }
  const memoryOn = kept.memory.on;
  const handles = new Map<string, Held>();
  const removed = new Set<string>();
  const now = turn.now();
  // A standing task's turn is told only the notes, as what the assistant remembers of the person: the reminders and
  // tasks are there for the tools that write, which it does not have.
  const reminderLines: PromptItem[] = writes
    ? kept.reminders
        .filter(r => r.state === 'active')
        .map((r, i) => {
          const handle = `p${i + 1}`;
          return {
            handle,
            held: { of: 'reminder', id: r.id, text: r.text },
            line: `${handle}: ${r.text} (${whenWords(r.dueAt, now)}${r.every ? `, ${EVERY_WORDS[r.every]}` : ''})`,
          };
        })
    : [];
  const taskLines: PromptItem[] = writes
    ? kept.tasks
        .filter(t => t.state === 'active')
        .map((t, i) => {
          const handle = `u${i + 1}`;
          const when = [taskWhenWords(t, now), ...(t.waiting ? ['väntar på dig'] : [])].filter(Boolean).join(', ');
          return {
            handle,
            held: { of: 'task', id: t.id, text: t.text },
            line: `${handle}: ${t.text}${when ? ` (${when})` : ''}`,
          };
        })
    : [];
  const noteLines: PromptItem[] = kept.notes.map((n, i) => {
    const handle = writes ? `m${i + 1}` : undefined;
    return { handle, held: { of: 'note', id: n.id, text: n.text }, line: handle ? `${handle}: ${n.text}` : n.text };
  });
  const [reminderChars, taskChars, noteChars] = toldShares(
    [length(reminderLines), length(taskLines), length(noteLines)],
    OWN_TOLD_CHARS,
  );
  const reminders = bound(reminderLines, reminderChars!, handles);
  const tasks = bound(taskLines, taskChars!, handles);
  const notes = bound(noteLines, noteChars!, handles);
  // A handle given in this turn continues after those the prompt could carry, so none is ever two things.
  let nextReminder = reminderLines.length;
  let nextTask = taskLines.length;
  let nextNote = noteLines.length;
  const preview = ownPreview(kept);
  const accepted: Array<{ apply: (tx: ThreadTx) => Promise<void>; done: () => void }> = [];
  let sealed = false;
  let writing = false;
  const counts = { reminders: 0, tasks: 0, notes: 0, removed: 0 };

  /** One step the person sees, running and then done or failed. */
  const shown = (capability: string, words: { running: string; done: string; failed: string }) => {
    const step: Omit<TurnStep, 'status' | 'title'> = { id: turn.step(), capability, source: CLEW_SOURCE };
    const started = turn.now().getTime();
    const ms = () => Math.max(0, turn.now().getTime() - started);
    turn.emit({ type: 'step', step: { ...step, title: words.running, status: 'running' } });
    return {
      done: () => turn.emit({ type: 'step', step: { ...step, title: words.done, status: 'complete', ms: ms() } }),
      failed: () => turn.emit({ type: 'step', step: { ...step, title: words.failed, status: 'error', ms: ms() } }),
    };
  };
  /** Until the turn is saved only the model sees the prepared result. Accept an edit and its receipt together. */
  async function write(
    words: { running: string; done: string; failed: string; unanswered: string },
    capability: string,
    run: (by: OwnTurnWriter) => Promise<{ act?: AssistantAct; told: Record<string, unknown> | { error: string } }>,
  ): Promise<unknown> {
    if (sealed || turn.signal?.aborted) return { error: STOPPED };
    if (!turn.acts.reserve()) return { error: ACTS_FULL };
    writing = true;
    const step = shown(capability, words);
    const edit: OwnEdit = { preview };
    try {
      const { act, told } = await run({
        conversation: turn.conversation(),
        ...(turn.model ? { model: turn.model } : {}),
        edit,
      });
      if (sealed || turn.signal?.aborted) {
        turn.acts.settle();
        return { error: STOPPED };
      }
      if (act) {
        if (!edit.apply) throw new Error('An own tool returned a receipt without a prepared write.');
        accepted.push({ apply: edit.apply, done: step.done });
        if (act.kind === 'reminder') counts.reminders++;
        if (act.kind === 'task') counts.tasks++;
        if (act.kind === 'note') counts.notes++;
        if (act.kind === 'removed') counts.removed++;
      } else step.failed();
      turn.acts.settle(act);
      return told;
    } catch (error) {
      turn.acts.settle();
      if (!sealed) step.failed();
      if (error instanceof InputError) return { error: error.message };
      turn.log(
        'assistant: a write in the person’s own data failed:',
        error instanceof Error ? error.name : typeof error,
      );
      return { error: words.unanswered };
    }
  }
  /** The connections a standing task may be set on, read once in the turn when the model first names a system. */
  let systems: Promise<Array<{ connector: string; system: string }>> | undefined;
  const systemsNow = () => (systems ??= bounded(turn.readMs ?? MATERIAL_READ_MS, () => port.systems(persona)));

  const text = (max: number, description: string) => ({ type: 'string', minLength: 1, maxLength: max, description });
  const every = (description: string) => ({ type: 'string', enum: [...RECURRENCES], description });
  const remindTool: ClewTool = {
    name: REMIND_TOOL,
    description:
      'Sätt en påminnelse åt personen. Vid tiden kommer texten till personen som ett ärende i Att göra. Använd bara när personen ber dig påminna om något, och fråga efter tiden om personen inte har sagt den. Ska du själv göra något vid tiden, till exempel läsa eller sammanställa något, är det ett uppdrag: använd clew__task i stället.',
    input: {
      type: 'object',
      properties: {
        text: text(OWN_REMINDER_TEXT_MAX, 'Vad påminnelsen säger, kort och med personens egna ord.'),
        at: {
          type: 'string',
          maxLength: 16,
          description: 'När, i svensk tid, som YYYY-MM-DDTHH:mm. Till exempel 2026-12-15T09:00.',
        },
        every: every(
          'Bara om påminnelsen ska komma igen: day (varje dag), weekday (varje vardag), week (varje vecka) eller month (varje månad).',
        ),
      },
      required: ['text', 'at'],
      additionalProperties: false,
    },
    execute: async input => {
      const said = typeof input.text === 'string' ? input.text.trim() : '';
      if (!said || said.length > OWN_REMINDER_TEXT_MAX)
        return { error: `Skriv vad påminnelsen ska säga, högst ${OWN_REMINDER_TEXT_MAX} tecken. Inget är satt.` };
      const due = reminderInstant(typeof input.at === 'string' ? input.at : '', turn.now());
      if ('problem' in due) return { error: due.problem };
      const every = RECURRENCES.find(r => r === input.every);
      if (input.every !== undefined && !every)
        return { error: 'every är day, weekday, week eller month. Inget är satt.' };
      return write(
        {
          running: 'Sätter en påminnelse',
          done: 'Satte en påminnelse',
          failed: 'Kunde inte sätta påminnelsen',
          unanswered: 'Det gick inte att sätta påminnelsen just nu. Inget är satt.',
        },
        REMIND_TOOL,
        async by => {
          const task = await port.remind(persona, { text: said, dueAt: due.dueAt, ...(every ? { every } : {}) }, by);
          const handle = `p${++nextReminder}`;
          handles.set(handle, { of: 'reminder', id: task.id, text: task.text });
          return {
            act: {
              kind: 'reminder',
              id: task.id,
              text: task.text,
              dueAt: task.dueAt,
              ...(task.every ? { every: task.every } : {}),
            },
            told: {
              set: true,
              ref: handle,
              when: whenWords(task.dueAt, turn.now()),
              ...(task.every ? { every: EVERY_WORDS[task.every] } : {}),
            },
          };
        },
      );
    },
  };
  const taskTool: ClewTool = {
    name: TASK_TOOL,
    description:
      'Ge dig själv ett uppdrag åt personen: något du ska göra senare eller igen, när personen ber om det. Till exempel "sammanställ mina öppna ärenden varje måndag klockan åtta" eller "säg till när något nytt kommer från ekonomisystemet". Ett uppdrag sätts igång antingen av en tid (at, och every om det ska göras igen) eller av att något nytt kommer till personen från ett system (when), aldrig av båda. När det sätts igång och personen är inne i Clew gör du uppdraget: du läser det som behövs och kan förbereda, men skickar aldrig något, och svaret kommer till personen som ett ärende i Att göra. Sätts det igång när personen är borta, väntar det tills personen är tillbaka. Ska personen bara få en text vid en tid, utan att du gör något, är det en påminnelse: använd clew__remind.',
    input: {
      type: 'object',
      properties: {
        text: text(
          OWN_TASK_TEXT_MAX,
          'Uppdraget med personens ord, som en uppmaning på en rad, till exempel "Sammanställ mina öppna ärenden". Det är vad du får som fråga när uppdraget görs.',
        ),
        at: {
          type: 'string',
          maxLength: 16,
          description:
            'När uppdraget sätts igång, i svensk tid, som YYYY-MM-DDTHH:mm. Till exempel 2026-12-14T08:00. Ange at eller when, inte båda.',
        },
        every: every(
          'Bara med at, om uppdraget ska göras igen: day (varje dag), weekday (varje vardag), week (varje vecka) eller month (varje månad).',
        ),
        when: {
          type: 'string',
          minLength: 1,
          maxLength: 120,
          description:
            'Namnet på systemet vars nya ärenden till personen sätter igång uppdraget, så som systemet heter som källa vid dina verktyg, till exempel Ekonomisystemet. Ange when eller at, inte båda.',
        },
      },
      required: ['text'],
      additionalProperties: false,
    },
    execute: async input => {
      const said = typeof input.text === 'string' ? input.text.replace(/\s+/g, ' ').trim() : '';
      if (!said || said.length > OWN_TASK_TEXT_MAX)
        return { error: `Skriv vad uppdraget är, högst ${OWN_TASK_TEXT_MAX} tecken. Inget är satt.` };
      const at = typeof input.at === 'string' && input.at.trim() ? input.at : undefined;
      const named = typeof input.when === 'string' && input.when.trim() ? input.when : undefined;
      if (!at === !named) return { error: TASK_AT_OR_WHEN };
      const every = RECURRENCES.find(r => r === input.every);
      if (input.every !== undefined && !every)
        return { error: 'every är day, weekday, week eller month. Inget är satt.' };
      if (every && !at) return { error: TASK_EVERY_WITHOUT_AT };
      let set: { dueAt: string; every?: Recurrence } | { on: { connector: string; system: string } };
      if (at) {
        const due = reminderInstant(at, turn.now());
        if ('problem' in due) return { error: due.problem === AT_FAR ? TASK_AT_FAR : due.problem };
        set = { dueAt: due.dueAt, ...(every ? { every } : {}) };
      } else {
        let known: Array<{ connector: string; system: string }>;
        try {
          known = await systemsNow();
        } catch (error) {
          // Read again at the next call: one that did not answer in time is not the answer for the turn.
          systems = undefined;
          turn.log(
            'assistant: the systems a standing task may be set on were not read:',
            error instanceof Error ? error.name : typeof error,
          );
          return { error: TASK_SYSTEMS_UNREAD };
        }
        const system = systemNamed(named!, known);
        if ('problem' in system) return { error: system.problem };
        set = { on: system };
      }
      return write(
        {
          running: 'Sätter ett uppdrag',
          done: 'Satte ett uppdrag',
          failed: 'Kunde inte sätta uppdraget',
          unanswered: 'Det gick inte att sätta uppdraget just nu. Inget är satt.',
        },
        TASK_TOOL,
        async by => {
          const task = await port.task(
            persona,
            {
              text: said,
              ...('on' in set
                ? { on: set.on.connector }
                : { dueAt: set.dueAt, ...(set.every ? { every: set.every } : {}) }),
            },
            by,
          );
          const handle = `u${++nextTask}`;
          handles.set(handle, { of: 'task', id: task.id, text: task.text });
          // The system as the person knows it: the task's own word for it, else the name the model was matched to.
          const system = task.on?.system ?? ('on' in set ? set.on.system : undefined);
          return {
            act: {
              kind: 'task',
              id: task.id,
              text: task.text,
              ...(task.dueAt ? { dueAt: task.dueAt } : {}),
              ...(task.every ? { every: task.every } : {}),
              ...(system ? { system } : {}),
            },
            told: {
              set: true,
              ref: handle,
              ...(system
                ? { when: `när något nytt kommer från ${system}` }
                : task.dueAt
                  ? { when: whenWords(task.dueAt, turn.now()) }
                  : {}),
              ...(task.every ? { every: EVERY_WORDS[task.every] } : {}),
              note: TASK_PRESENT,
            },
          };
        },
      );
    },
  };
  const noteTool: ClewTool = {
    name: NOTE_TOOL,
    description:
      'Spara något som personen ber dig komma ihåg, med personens egna ord. Använd bara när personen ber dig komma ihåg något, aldrig på eget initiativ, och spara aldrig något hemligt som ett lösenord eller ett personnummer.',
    input: {
      type: 'object',
      properties: { text: text(OWN_NOTE_TEXT_MAX, 'Det personen vill att du kommer ihåg.') },
      required: ['text'],
      additionalProperties: false,
    },
    execute: async input => {
      const said = typeof input.text === 'string' ? input.text.trim() : '';
      if (!said || said.length > OWN_NOTE_TEXT_MAX)
        return { error: `Skriv det som ska sparas, högst ${OWN_NOTE_TEXT_MAX} tecken. Inget är sparat.` };
      return write(
        {
          running: 'Sparar en anteckning',
          done: 'Sparade en anteckning',
          failed: 'Kunde inte spara anteckningen',
          unanswered: 'Det gick inte att spara anteckningen just nu. Inget är sparat.',
        },
        NOTE_TOOL,
        async by => {
          const note = await port.note(persona, { text: said }, by);
          const handle = `m${++nextNote}`;
          handles.set(handle, { of: 'note', id: note.id, text: note.text });
          return { act: { kind: 'note', id: note.id, text: note.text }, told: { saved: true, ref: handle } };
        },
      );
    },
  };
  const cancelTool: ClewTool = {
    name: CANCEL_TOOL,
    description:
      'Ta bort en av personens påminnelser, uppdrag eller anteckningar, när personen ber om det. Ange dess ref (till exempel p1, u1 eller m1) så som den står i instruktionerna eller som verktyget svarade när du satte den.',
    input: {
      type: 'object',
      properties: { ref: { type: 'string', maxLength: 12, description: 'Till exempel p1, u1 eller m1.' } },
      required: ['ref'],
      additionalProperties: false,
    },
    execute: async input => {
      const ref = typeof input.ref === 'string' ? input.ref.trim().toLowerCase() : '';
      const held = handles.get(ref);
      if (!held)
        return {
          error:
            'Det finns ingen påminnelse, inget uppdrag och ingen anteckning med den ref:en. Använd en ref som står i instruktionerna eller som verktyget gav dig.',
        };
      if (removed.has(ref)) return { error: 'Den är redan borttagen.' };
      return write(
        { ...CANCEL_WORDS[held.of], unanswered: 'Det gick inte att ta bort den just nu. Inget är borttaget.' },
        CANCEL_TOOL,
        async by => {
          const gone =
            held.of === 'reminder'
              ? await port.removeReminder(persona, held.id, by)
              : held.of === 'task'
                ? await port.removeTask(persona, held.id, by)
                : await port.removeNote(persona, held.id, by);
          if (!gone) return { told: { error: 'Den finns inte längre. Inget är borttaget.' } };
          removed.add(ref);
          return {
            act: { kind: 'removed', of: held.of, id: held.id, text: held.text.slice(0, OWN_REMINDER_TEXT_MAX) },
            told: { removed: true, ref },
          };
        },
      );
    },
  };
  // A standing task's turn writes nothing (`writes`); with the person's memory off, no new note is kept.
  const tools: ClewTool[] = writes ? [remindTool, taskTool, ...(memoryOn ? [noteTool] : []), cancelTool] : [];

  return {
    tools,
    unavailable,
    get writing() {
      return writing;
    },
    seal() {
      sealed = true;
    },
    async apply(tx) {
      for (const { apply } of accepted) await apply(tx);
    },
    committed() {
      for (const { done } of accepted) done();
    },
    noteIds: kept.notes.slice(0, notes.told.length).map(n => n.id),
    prompt: () => ({
      reminders: reminders.told,
      tasks: tasks.told,
      notes: notes.told,
      ...(reminders.more ? { moreReminders: reminders.more } : {}),
      ...(tasks.more ? { moreTasks: tasks.more } : {}),
      ...(notes.more ? { moreNotes: notes.more } : {}),
      writes,
      ...(writes && !memoryOn ? { notesOff: true as const } : {}),
    }),
    audit: () =>
      counts.reminders || counts.tasks || counts.notes || counts.removed
        ? {
            ...(counts.reminders ? { reminders: counts.reminders } : {}),
            ...(counts.tasks ? { tasks: counts.tasks } : {}),
            ...(counts.notes ? { notes: counts.notes } : {}),
            ...(counts.removed ? { removed: counts.removed } : {}),
          }
        : undefined,
  };
}
