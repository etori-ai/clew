import {
  ACTS_MAX,
  OWN_NOTE_TEXT_MAX,
  OWN_REMINDER_DAYS_MAX,
  OWN_REMINDER_TEXT_MAX,
  type AssistantAct,
  type AssistantOwn,
  type AuthenticatedContext,
  type Recurrence,
  type TurnEvent,
  type TurnStep,
} from '@clew/contracts';
import { CLEW_SOURCE } from '@clew/connectors';
import { dayLabel, displayDate, timeLabel, timeZone } from '@clew/calendar/dates';
import { Temporal } from 'temporal-polyfill';
import { InputError } from '../context';
import type { ClewTool } from './model';
import type { OwnBy, OwnPort } from './ports';
import { bounded, MATERIAL_READ_MS } from './workingset';

/**
 * The assistant's own model tools (D176 item 9): a reminder it sets for the person (`clew.remind`), a note it keeps
 * because the person asked it to remember something (`clew.note`), and either taken away again (`clew.cancel`). They
 * write in the person's own data in Clew through `OwnPort`, which checks the limits and writes the audit rows; the turn
 * keeps what each did as an act on its answer (`MessageMeta.acts`), counts them in its own audit row and shows each as a
 * step. What the person has kept is read once at the turn's start and told to the model by short handles (`p1`, `m1`),
 * never by an id.
 */
export const REMIND_TOOL = 'clew.remind';
export const NOTE_TOOL = 'clew.note';
export const CANCEL_TOOL = 'clew.cancel';
export const OWN_DATA_TOOLS: readonly string[] = [REMIND_TOOL, NOTE_TOOL, CANCEL_TOOL];
/** How many characters of the person's own data the prompt carries under each heading; the rest is counted. */
export const OWN_TOLD_CHARS = 2_000;
/** What the model is told when the answer keeps no more acts (`ACTS_MAX`). */
export const ACTS_FULL = `Du har redan gjort ${ACTS_MAX} saker i det här svaret, och fler får inte plats. Inget mer är gjort: be personen fråga igen.`;
/** What the model is told when the time it gave cannot be read. */
export const AT_UNREADABLE =
  'Tiden går inte att läsa. Skriv den som YYYY-MM-DDTHH:mm i svensk tid, till exempel 2026-12-15T09:00. Inget är satt.';
export const AT_PAST = 'Tiden har redan varit. Inget är satt: fråga personen efter en tid som inte har varit.';
export const AT_FAR = `En påminnelse kan sättas högst ${OWN_REMINDER_DAYS_MAX} dagar fram. Inget är satt.`;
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

/**
 * What one turn carried out alone (D176 item 8), in order: the reminders and notes it wrote or took away, and an action
 * the server decided under an administrator's rule. One answer keeps `ACTS_MAX` of them; a place is held before the
 * write starts, so two calls in one step never keep more.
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

/** What the prompt carries of the person's own data: one line per item, by its handle, and how many more there are. */
export interface OwnPrompt {
  reminders: string[];
  notes: string[];
  moreReminders?: number;
  moreNotes?: number;
}
/** What the turn's audit row counts of what the assistant did in the person's own data; never a text or a time. */
export type OwnAudit = { reminders?: number; notes?: number; removed?: number };

export interface OwnTurn {
  persona: AuthenticatedContext;
  port: OwnPort;
  acts: TurnActs;
  now: () => Date;
  emit: (event: TurnEvent) => void;
  step: () => string;
  /**
   * The conversation the turn writes in, stored before the first write that names it (`OwnBy.conversation`): a write
   * never names a conversation that is not there.
   */
  conversation: () => Promise<string>;
  /** The model the turn was sent to, which the audit rows name. */
  model?: string;
  signal?: AbortSignal;
  /** How long the read at the turn's start may take (`MATERIAL_READ_MS`). */
  readMs?: number;
  log: (message: string, ...details: unknown[]) => void;
}
export interface OwnSession {
  tools: ClewTool[];
  /** What the prompt carries; undefined when the person has kept nothing, or it could not be read. */
  prompt(): OwnPrompt | undefined;
  /** The counts for the turn's audit row; undefined when the turn did nothing of it. */
  audit(): OwnAudit | undefined;
}

type Held = { of: 'reminder' | 'note'; id: string; text: string };

/** Lines under one heading, bounded in characters: the first that fit, and how many did not. */
function bound(lines: string[]): { told: string[]; more: number } {
  const told: string[] = [];
  let chars = 0;
  for (const line of lines) {
    if (chars + line.length > OWN_TOLD_CHARS) break;
    told.push(line);
    chars += line.length;
  }
  return { told, more: lines.length - told.length };
}

/**
 * The turn's own tools over the person's own data, opened at the turn's start: what the person has kept, read once and
 * bounded in time. A read that fails is logged and told as nothing, and the tools still work.
 */
export async function openOwn(turn: OwnTurn): Promise<OwnSession> {
  const { persona, port } = turn;
  let kept: AssistantOwn = { reminders: [], notes: [] };
  try {
    kept = await bounded(turn.readMs ?? MATERIAL_READ_MS, () => port.list(persona));
  } catch (error) {
    turn.log('assistant: the person’s own data was not read:', error instanceof Error ? error.name : typeof error);
  }
  const handles = new Map<string, Held>();
  const removed = new Set<string>();
  const now = turn.now();
  const reminderLines = kept.reminders
    .filter(r => r.state === 'active')
    .map((r, i) => {
      const handle = `p${i + 1}`;
      handles.set(handle, { of: 'reminder', id: r.id, text: r.text });
      return `${handle}: ${r.text} (${whenWords(r.dueAt, now)}${r.every ? `, ${EVERY_WORDS[r.every]}` : ''})`;
    });
  const noteLines = kept.notes.map((n, i) => {
    const handle = `m${i + 1}`;
    handles.set(handle, { of: 'note', id: n.id, text: n.text });
    return `${handle}: ${n.text}`;
  });
  const reminders = bound(reminderLines);
  const notes = bound(noteLines);
  // A handle given in this turn continues after those the prompt could carry, so none is ever two things.
  let nextReminder = reminderLines.length;
  let nextNote = noteLines.length;
  const counts = { reminders: 0, notes: 0, removed: 0 };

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
  /** Who wrote: the assistant, in this conversation, with this model. */
  const by = async (): Promise<OwnBy> => ({
    conversation: await turn.conversation(),
    ...(turn.model ? { model: turn.model } : {}),
  });
  /**
   * One write in the person's own data: a place held among the answer's acts first, then the write, which a limit may
   * refuse in Swedish (`InputError`, told to the model as it is). Anything else is logged and told in Clew's words.
   */
  async function write(
    words: { running: string; done: string; failed: string; unanswered: string },
    capability: string,
    run: (by: OwnBy) => Promise<{ act?: AssistantAct; told: Record<string, unknown> | { error: string } }>,
  ): Promise<unknown> {
    if (turn.signal?.aborted) return { error: STOPPED };
    if (!turn.acts.reserve()) return { error: ACTS_FULL };
    const step = shown(capability, words);
    try {
      const { act, told } = await run(await by());
      turn.acts.settle(act);
      if (act) step.done();
      else step.failed();
      return told;
    } catch (error) {
      turn.acts.settle();
      step.failed();
      if (error instanceof InputError) return { error: error.message };
      turn.log(
        'assistant: a write in the person’s own data failed:',
        error instanceof Error ? error.name : typeof error,
      );
      return { error: words.unanswered };
    }
  }

  const text = (max: number, description: string) => ({ type: 'string', minLength: 1, maxLength: max, description });
  const tools: ClewTool[] = [
    {
      name: REMIND_TOOL,
      description:
        'Sätt en påminnelse åt personen. Vid tiden kommer texten till personen som ett ärende i Att göra. Använd bara när personen ber dig påminna om något, och fråga efter tiden om personen inte har sagt den.',
      input: {
        type: 'object',
        properties: {
          text: text(OWN_REMINDER_TEXT_MAX, 'Vad påminnelsen säger, kort och med personens egna ord.'),
          at: {
            type: 'string',
            maxLength: 16,
            description: 'När, i svensk tid, som YYYY-MM-DDTHH:mm. Till exempel 2026-12-15T09:00.',
          },
          every: {
            type: 'string',
            enum: [...RECURRENCES],
            description:
              'Bara om påminnelsen ska komma igen: day (varje dag), weekday (varje vardag), week (varje vecka) eller month (varje månad).',
          },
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
            counts.reminders++;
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
    },
    {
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
            counts.notes++;
            return { act: { kind: 'note', id: note.id, text: note.text }, told: { saved: true, ref: handle } };
          },
        );
      },
    },
    {
      name: CANCEL_TOOL,
      description:
        'Ta bort en av personens påminnelser eller anteckningar, när personen ber om det. Ange dess ref (till exempel p1 eller m1) så som den står i instruktionerna eller som verktyget svarade när du satte den.',
      input: {
        type: 'object',
        properties: { ref: { type: 'string', maxLength: 12, description: 'Till exempel p1 eller m1.' } },
        required: ['ref'],
        additionalProperties: false,
      },
      execute: async input => {
        const ref = typeof input.ref === 'string' ? input.ref.trim().toLowerCase() : '';
        const held = handles.get(ref);
        if (!held)
          return {
            error:
              'Det finns ingen påminnelse eller anteckning med den ref:en. Använd en ref som står i instruktionerna eller som verktyget gav dig.',
          };
        if (removed.has(ref)) return { error: 'Den är redan borttagen.' };
        const reminder = held.of === 'reminder';
        return write(
          {
            running: reminder ? 'Tar bort en påminnelse' : 'Tar bort en anteckning',
            done: reminder ? 'Tog bort en påminnelse' : 'Tog bort en anteckning',
            failed: reminder ? 'Kunde inte ta bort påminnelsen' : 'Kunde inte ta bort anteckningen',
            unanswered: 'Det gick inte att ta bort den just nu. Inget är borttaget.',
          },
          CANCEL_TOOL,
          async by => {
            const gone = reminder
              ? await port.removeReminder(persona, held.id, by)
              : await port.removeNote(persona, held.id, by);
            if (!gone) return { told: { error: 'Den finns inte längre. Inget är borttaget.' } };
            removed.add(ref);
            counts.removed++;
            return {
              act: { kind: 'removed', of: held.of, id: held.id, text: held.text.slice(0, OWN_REMINDER_TEXT_MAX) },
              told: { removed: true, ref },
            };
          },
        );
      },
    },
  ];

  return {
    tools,
    prompt: () =>
      reminders.told.length || notes.told.length || reminders.more || notes.more
        ? {
            reminders: reminders.told,
            notes: notes.told,
            ...(reminders.more ? { moreReminders: reminders.more } : {}),
            ...(notes.more ? { moreNotes: notes.more } : {}),
          }
        : undefined,
    audit: () =>
      counts.reminders || counts.notes || counts.removed
        ? {
            ...(counts.reminders ? { reminders: counts.reminders } : {}),
            ...(counts.notes ? { notes: counts.notes } : {}),
            ...(counts.removed ? { removed: counts.removed } : {}),
          }
        : undefined,
  };
}
