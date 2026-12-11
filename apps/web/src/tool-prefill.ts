import type { ConversationResponse, ThreadMessage, ToolStartRef } from '@clew/contracts';
import type { ToolValues } from '@clew/contracts/tools';

/**
 * What the assistant filled in for a tool's start, on its way from the answer to the tool's page (D176 item 3, step 2).
 * The values reach the browser in the turn's own answer and are kept nowhere (D166 item 9): not in Clew's database, not
 * in an address, not in the browser's storage and not in the history's state. They are handed over here, in this
 * module's memory, under a token made for the one press that opens the tool; the link carries only that token, in the
 * router's state, and the tool's page takes the values once. A reload, a new tab or Back to a page whose values were
 * taken finds no values under the token, and the page opens with an empty form. Pure: no React, no request.
 */

/** A token's values, and the tool they were filled in for: the page of any other tool finds none under it. */
interface Handed {
  connector: string;
  tool: string;
  values: ToolValues;
}
/**
 * How many hand-overs are held at once. A press opens the tool's page at once, which takes its values; one that is never
 * taken (a navigation that did not happen) is let go of when newer ones come, so memory holds no more than a few.
 */
export const HANDED_MAX = 4;
const held = new Map<string, Handed>();

/** Holds a prepared start's values for the tool's page and answers the token the link carries. */
export function handOver(start: Handed, token: string = crypto.randomUUID()): string {
  held.delete(token);
  held.set(token, { connector: start.connector, tool: start.tool, values: start.values });
  while (held.size > HANDED_MAX) held.delete(held.keys().next().value!);
  return token;
}

/**
 * The values held under a token for this tool, without taking them: a page reads them while it draws, which React may
 * do twice (StrictMode's initialisers, a render that is not committed), and lets go of them once drawn (`letGoOf`).
 * None for a token not held (a reload, a token already taken) or held for another tool.
 */
export function peekHanded(token: string | null, connector: string, tool: string): ToolValues | undefined {
  const handed = token ? held.get(token) : undefined;
  return handed && handed.connector === connector && handed.tool === tool ? handed.values : undefined;
}

/** The values under a token are taken: nothing finds them again. Safe to repeat. */
export function letGoOf(token: string | null): void {
  if (token) held.delete(token);
}

/** The name the token goes under in the router's state: a token, never a value. */
const STATE_KEY = 'toolPrefill';
/** The router's state of the press that opens the tool's page with what was filled in. */
export const handedState = (token: string) => ({ [STATE_KEY]: token });
/** The token the router's state of the page carries, or null: a state of any other shape carries none. */
export function handedToken(state: unknown): string | null {
  const token = state && typeof state === 'object' ? (state as Record<string, unknown>)[STATE_KEY] : undefined;
  return typeof token === 'string' && token ? token : null;
}

/**
 * A tool start an answer prepared (D176 item 3), as the answer's row draws it: the tool as the message keeps it
 * (`MessageMeta.toolStart`), and the values only from the turn's own answer as it arrived (`ConversationResponse
 * .toolStart`), when that response belongs to this message (the last answer of the thread it came with, as
 * `shownLatest` reads it) and names the same tool. A message read again, after a reload or from the conversation's list,
 * has the tool and no values. Null when the answer prepared no tool start.
 */
export function preparedToolOf(
  message: Pick<ThreadMessage, 'id' | 'meta'>,
  latest: Pick<ConversationResponse, 'thread' | 'toolStart'> | null | undefined,
): { start: ToolStartRef; values?: ToolValues } | null {
  const answered = latest ? [...latest.thread.messages].reverse().find(m => m.role === 'assistant')?.id : undefined;
  const fresh = answered === message.id ? latest?.toolStart : undefined;
  const kept = message.meta?.toolStart;
  const start: ToolStartRef | undefined =
    kept ??
    (fresh ? { connector: fresh.connector, tool: fresh.tool, name: fresh.name, source: fresh.source } : undefined);
  if (!start) return null;
  return fresh && fresh.connector === start.connector && fresh.tool === start.tool
    ? { start, values: fresh.values }
    : { start };
}
