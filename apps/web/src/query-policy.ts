import { ApiError } from './api-error';

/**
 * Retry only what can pass on a second try (D33): a 5xx, once. A 4xx is an answer, not a hiccup. Anything that is not an
 * ApiError is the session ending (an AbortError from the shared controller, "Session unavailable" before a boundary).
 */
export function retryPolicy(failureCount: number, error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  return error.status >= 500 && failureCount < 1;
}
/** How long a read waits before it asks again (D33). */
export const RETRY_DELAY_MS = 1_000;

/**
 * The sentences the server answers with when a capability the person may know of is not theirs to read: the registry's
 * own for one outside the person's scope (`@clew/connectors`), and the talks seam's when no system answers the talks
 * profile (D96 item 9). The route answers both as a 400 with no code, so the text is the signal. A hidden or unknown
 * capability is the route's 404 (D23).
 */
const REFUSALS = new Set([
  'Du saknar behörighet för åtgärden.',
  'Inget system för utvecklingssamtal är anslutet just nu.',
]);
/**
 * Whether a capability read was refused rather than failed: the capability is not offered to the person (a 403, a
 * 404, or a 400 with one of the refusal sentences). A source that did not answer is a failure, never a refusal.
 */
export function refused(error: unknown): boolean {
  if (!(error instanceof ApiError)) return false;
  // A session or origin check failed before the capability was consulted.
  if (error.status === 403 && error.code === 'invalid') return false;
  if (error.status === 403 || error.status === 404) return true;
  return error.status === 400 && REFUSALS.has(error.message);
}
/**
 * Why a calendar read failed when the person has no calendar, or null when it simply does not answer: `hidden`, the
 * calendar is not the person's to see (the route's 404, D23), or `unbound`, their account has none bound (the calendar's
 * own 400 sentence, which carries no code, so the text is the signal as for `refused`). The day and the page then say
 * so without a warning.
 */
export function noCalendar(error: unknown): 'hidden' | 'unbound' | null {
  if (!(error instanceof ApiError)) return null;
  if (error.status === 404) return 'hidden';
  return error.status === 400 && error.message === 'Ditt konto har ingen kalender kopplad.' ? 'unbound' : null;
}
/**
 * A read that its system would not answer because it needs the account the person links there (D153): the capability
 * route's 400 with this code. The page then offers the link where the read's content would be.
 */
export const needsAccount = (error: unknown): boolean =>
  error instanceof ApiError && error.code === 'authorization-required';
/** A capability read whose refusal means "nothing to show" (D96: a person with no talks system): `null` instead of an error. */
export const unlessRefused = <T>(read: Promise<T>): Promise<T | null> =>
  read.catch((error: unknown) => {
    if (refused(error)) return null;
    throw error;
  });

/** The message a person reads: the server's Swedish one when there is one, the caller's fallback otherwise. */
export function errorMessage(error: unknown, fallback: string): string {
  if (!(error instanceof ApiError)) return fallback;
  if (error.status === 403 && error.code === 'invalid')
    return 'Begäran kunde inte verifieras. Ladda om Clew från installationens ordinarie adress och försök igen.';
  return error.message;
}
