import {
  ASSISTANT_ACTOR,
  OWN_REMINDER_DAYS_MAX,
  type AuthenticatedContext,
  type MessageMeta,
  type Recurrence,
  type StandingTask,
} from '@clew/contracts';
import { InputError } from '../../context';
import { ownEdits, type OwnBy, type OwnEdit } from '../own-edits';
import type { AuthorityRegistry } from '../access';
import type { AssistantTaskRow, ThreadStore } from '../model';

/**
 * What the use cases of the assistant's own data are built over (D176 items 8 and 9, D25): the thread store, the clock
 * and the ids, and the readers composition binds. Every reader is optional, and without one the use case fails closed:
 * nothing is brought, asked or named that it would have answered.
 */
export interface OwnDeps {
  store: ThreadStore;
  clock: () => Date;
  ids: () => string;
  /**
   * Whether Clew may still bring a reminder or a standing task's answer to the person: they are enabled, hold a grant,
   * and can see the assistant's own work items. Composition binds it to the person's current grant and the registry.
   * Without it nothing is brought and a due reminder or task is blocked, as a reminder on a card fails closed without
   * its authority reader.
   */
  reaches?: (personId: string) => Promise<boolean>;
  /** Current read policy for an earlier task card. Without it no earlier answer is reused. */
  registry?: AuthorityRegistry;
  /** An operator's erasure: whether the installation holds the person, and whether they are still active. */
  standing?: (personId: string) => Promise<'unknown' | 'active' | 'inactive'>;
  /**
   * The connections whose work items the person may get (what the refresh scans for them), by connector id: what a
   * standing task may be set on. Without it none.
   */
  sources?: (persona: AuthenticatedContext) => Promise<string[]>;
  /** A connection's name as the person knows it ("Ekonomisystemet"); its id without it. */
  system?: (connector: string) => string;
  /**
   * The person's most recently active signed-in session (D103 item 4): when they were last active in it, and the
   * person as Clew acts for them behind it, their current grant with that session's delegate. Undefined when no session
   * of theirs is active. Nothing of the session is kept with a task. Without it the person is never present, and a
   * standing task waits.
   */
  presence?: (personId: string) => Promise<{ lastActiveAt: string; persona: AuthenticatedContext } | undefined>;
  /**
   * The assistant's answer to a standing task's text, asked as the person (`converse` with `key` as the question's
   * turn key, so the same pending run asks once): the conversation it stands in, its body and the stored answer's
   * `meta`. Pass `signal` to the turn so it can stop when the run times out. Throws when it could not answer.
   * Without it a task that is carried out fails.
   */
  answer?: (
    persona: AuthenticatedContext,
    input: { task: string; text: string; key: string },
    signal: AbortSignal,
  ) => Promise<TaskAnswer>;
  /** Waits `ms`: how long a run waits for the answer (`answerMs`, `TASK_ANSWER_MS` by default). Without it, as long as it takes. */
  wait?: (ms: number) => Promise<void>;
  answerMs?: number;
  /** The activity's joins: a work item as the person may read it now, by its id. Without it no item is named. */
  item?: (persona: AuthenticatedContext, id: string) => Promise<{ id: string; title: string } | undefined>;
  /** The work item an execution of the person's was decided on (its presentation). Without it none. */
  actionItem?: (personId: string, executionId: string) => Promise<string | undefined>;
  /** An administrator's rule named as the person reads it: the system's name and the action's title. */
  rule?: (connector: string, capability: string) => { system: string; action: string } | undefined;
  /** Where a failure no request waits for is said (`present`); composition binds a log port. */
  log?: (message: string, ...details: unknown[]) => void;
}
/** What the assistant answered a standing task with. */
export interface TaskAnswer {
  conversation: string;
  body: string;
  meta?: MessageMeta;
}
/** Who wrote in the person's own data when it was not the person: the assistant, in a turn of this conversation (`OwnBy`). */
export type OwnWriter = OwnBy & { edit?: OwnEdit };
export const RECURRENCES: readonly Recurrence[] = ['day', 'weekday', 'week', 'month'];
const DAY_MS = 86_400_000;
/** Characters as the contract's `maxLength` counts them: code points, not UTF-16 units. */
const length = (text: string) => [...text].length;
/** A text of the person's own data, trimmed: refused in Swedish when it is empty or longer than `max`. */
export function textOf(input: string, empty: string, max: number, long: string) {
  const text = typeof input === 'string' ? input.trim() : '';
  if (!text) throw new InputError(empty);
  if (length(text) > max) throw new InputError(long);
  return text;
}
/**
 * A time the person's own data is set for, as an instant: refused in Swedish when it cannot be read, has passed, or
 * lies more than `OWN_REMINDER_DAYS_MAX` days ahead. `words` name what is set ("påminnelsen", "uppdraget").
 */
export function futureTime(input: unknown, now: Date, words: { unread: string; passed: string; far: string }): string {
  const due = typeof input === 'string' ? Date.parse(input) : NaN;
  if (Number.isNaN(due)) throw new InputError(words.unread);
  if (due <= now.getTime()) throw new InputError(words.passed);
  if (due > now.getTime() + OWN_REMINDER_DAYS_MAX * DAY_MS) throw new InputError(words.far);
  return new Date(due).toISOString();
}
/**
 * Who wrote, for the audit row: the assistant in a turn, or the person. The conversation it was written in is named (and
 * kept on the row) only while it is one of the person's own conversations.
 */
export const ownWriter = (store: ThreadStore) =>
  async function writer(persona: AuthenticatedContext, by: OwnWriter | undefined) {
    // A prepared edit and its conversation are inserted together. Other writers can name only a stored question.
    const thread = by && !by.edit ? await store.readThread(persona.id, by.conversation) : undefined;
    const conversationId = by?.edit ? by.conversation : thread?.kind === 'question' ? thread.id : null;
    return {
      ...ownEdits(store, persona.id, by?.edit),
      actor: by ? ASSISTANT_ACTOR : persona.principal.id,
      conversationId,
      details: {
        owner: persona.id,
        by: by ? ('assistant' as const) : ('person' as const),
        ...(conversationId ? { conversation: conversationId } : {}),
        ...(by?.model ? { model: by.model } : {}),
      },
    };
  };
/** A standing task as the person reads it; `name` names its connection. */
export const toStanding = (row: AssistantTaskRow, name: (connector: string) => string): StandingTask => ({
  id: row.id,
  kind: 'task',
  text: row.text,
  ...(row.dueAt ? { dueAt: row.dueAt } : {}),
  ...(row.every ? { every: row.every } : {}),
  ...(row.on ? { on: { connector: row.on, system: name(row.on) } } : {}),
  state: row.state,
  ...(row.pendingSince ? { pendingSince: row.pendingSince } : {}),
  ...(row.pendingSince && row.waitingSince ? { waiting: true as const } : {}),
  ...(row.lastAt && row.lastOutcome
    ? {
        last: {
          at: row.lastAt,
          outcome: row.lastOutcome,
          ...(row.itemId ? { thread: row.itemId } : {}),
          ...(row.lastConversationId ? { conversation: row.lastConversationId } : {}),
        },
      }
    : {}),
  createdAt: row.createdAt,
  ...(row.conversationId ? { conversation: row.conversationId } : {}),
});
