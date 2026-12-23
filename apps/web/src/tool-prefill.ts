import type { ThreadMessage, ToolStart, ToolStartRef } from '@clew/contracts';
import type { ToolValues } from '@clew/contracts/tools';

/**
 * What the assistant filled in for a tool's start, on its way from the answer to the tool's page (D176 item 3, step 2).
 * The values are kept with the answer that prepared them (`MessageMeta.toolStart`) and come with the conversation from
 * the server, live and read again alike; in the browser they are never written to an address, the browser's storage or
 * the history's state. They are handed over here, in this module's memory, under a token made for the one press that
 * opens the tool; the link carries only that token, in the router's state, and the tool's page takes the values once.
 * A reload of the tool's page, a new tab or Back to a page whose values were taken finds no values under the token, and
 * the page opens with an empty form; a press on the answer's card again hands them over again. Pure: no React, no
 * request.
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
 * A tool start an answer prepared (D176 item 3), as the answer's card draws it: the start the message keeps
 * (`MessageMeta.toolStart`), the same in the turn's own answer and in the conversation read again. Null when the answer
 * prepared no tool start. A message written before the values were kept holds the tool alone (`ToolStartRef`), which
 * `isFilledIn` tells apart.
 */
export function preparedToolOf(message: Pick<ThreadMessage, 'meta'>): ToolStart | ToolStartRef | null {
  return message.meta?.toolStart ?? null;
}

/** Whether a prepared start holds what the assistant filled in, and not only the tool (a message from before). */
export function isFilledIn(start: ToolStart | ToolStartRef): start is ToolStart {
  const own = start as Partial<ToolStart>;
  return !!own.values && typeof own.values === 'object' && Array.isArray(own.filled);
}

/**
 * How many filled-in fields the card shows before "Visa alla": the rest stand behind it, so a form of 30 fields is no
 * wall under the answer. A disclosure that would hide one field saves nothing, so up to one more is shown whole.
 */
export const FILLED_SHOWN = 6;
/** The filled-in fields the card shows at once, and those behind its disclosure (`FILLED_SHOWN`). */
export function filledShown<T>(filled: readonly T[]): { first: T[]; rest: T[] } {
  return filled.length > FILLED_SHOWN + 1
    ? { first: filled.slice(0, FILLED_SHOWN), rest: filled.slice(FILLED_SHOWN) }
    : { first: [...filled], rest: [] };
}
