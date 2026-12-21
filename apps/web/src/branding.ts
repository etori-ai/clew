import { useSyncExternalStore } from 'react';
import type { SessionVersion } from '@clew/contracts';
import type { SessionAnswer } from '@clew/ui';
import { NEUTRAL_BRANDING, readBranding, type Branding } from '@clew/ui/branding';

/**
 * The installation's appearance (D98) is safe for any visitor. A company's (D169) says where someone works.
 * Keep it only in the tab and use it only after /auth/session confirms both the session and its access version.
 * The browser-wide mark carries no colours. It lets a new tab wait briefly for its own answer on first paint.
 */
const KEY = 'clew:appearance';
const OWN_KEY = 'clew:appearance:own';
const OWN_SEEN = 'clew:appearance:own-seen';
const FIRST_VISIT_WAIT_MS = 1500;
const REQUEST_TIMEOUT_MS = 10_000;
const RETRY_MS = [1000, 4000];
const listeners = new Set<() => void>();
let current: Branding = NEUTRAL_BRANDING;
let reader: SessionVersion | null = null;
let latest = 0;

const browser = () => localStorage;
const tab = () => sessionStorage;
/** Storage can be blocked even when reading the property on window. */
function storage<T>(of: () => Storage, use: (held: Storage) => T): T | undefined {
  try {
    return use(of());
  } catch {
    return undefined;
  }
}
function installation(): Branding | null {
  const value: unknown = storage(browser, held => JSON.parse(held.getItem(KEY) ?? 'null'));
  return value ? readBranding(value) : null;
}
function belongsToReader(value: unknown): boolean {
  return (
    reader !== null &&
    typeof value === 'object' &&
    value !== null &&
    'sessionKey' in value &&
    value.sessionKey === reader.sessionKey &&
    'policyVersion' in value &&
    value.policyVersion === reader.policyVersion
  );
}
function draw(next: Branding) {
  if (JSON.stringify(next) === JSON.stringify(current)) return;
  current = next;
  for (const listener of listeners) listener();
}
/** The only information retained about a session is its two public identifiers. */
function selectReader({ sessionKey, policyVersion }: SessionVersion) {
  reader = { sessionKey, policyVersion };
  const copy: unknown = storage(tab, held => JSON.parse(held.getItem(OWN_KEY) ?? 'null'));
  if (belongsToReader(copy)) {
    draw(readBranding(copy));
    return true;
  }
  storage(tab, held => held.removeItem(OWN_KEY));
  return false;
}
function accept(value: unknown): boolean {
  if (!value || typeof value !== 'object') return false;
  const personal = 'personal' in value ? value.personal : undefined;
  const next = readBranding(value);
  if (personal === true) {
    if (!belongsToReader(value)) return false;
    storage(tab, held => held.setItem(OWN_KEY, JSON.stringify({ ...next, ...reader })));
    storage(browser, held => held.setItem(OWN_SEEN, '1'));
  } else {
    storage(browser, held => {
      held.setItem(KEY, JSON.stringify(next));
      if (personal === false) held.removeItem(OWN_SEEN);
    });
    storage(tab, held => held.removeItem(OWN_KEY));
  }
  draw(next);
  return true;
}

const wait = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
async function read(personal: boolean): Promise<unknown> {
  try {
    const response = await fetch(personal ? '/api/appearance/mine' : '/api/appearance', {
      cache: 'no-store',
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    });
    return response.ok ? await response.json() : null;
  } catch {
    return null;
  }
}
/** A save, a change of access or an end supersedes the whole read, including retries still waiting to start. */
async function refresh(first: Promise<unknown>): Promise<void> {
  const id = ++latest;
  for (const delay of [0, ...RETRY_MS]) {
    if (delay) await wait(delay);
    if (id !== latest) return;
    const answer = await (delay ? read(reader !== null) : first);
    if (id !== latest || accept(answer)) return;
  }
}
export function refreshBranding() {
  return refresh(read(reader !== null));
}
export function forgetBranding() {
  latest++;
  reader = null;
  storage(tab, held => held.removeItem(OWN_KEY));
  draw(installation() ?? { ...NEUTRAL_BRANDING, name: current.name });
}
/** A new session or access version, recovery after an outage, or a confirmed end. */
export function confirmBranding(session: SessionVersion | null) {
  if (session ? belongsToReader(session) : reader === null) return;
  forgetBranding();
  if (session) reader = { sessionKey: session.sessionKey, policyVersion: session.policyVersion };
  void refreshBranding();
}

/**
 * The first reads leave together. Wait only briefly for the first frame, even when the session is slow.
 * A direct visit to /login passes null and always asks the public route, even with a live cookie.
 */
export async function loadBranding(session: Promise<SessionAnswer<SessionVersion>> | null): Promise<void> {
  const copy = !session || !storage(browser, held => held.getItem(OWN_SEEN)) ? installation() : null;
  if (copy) draw(copy);
  const first = read(session !== null);
  const start = async () => {
    const id = latest;
    const answer = await session;
    if (id !== latest) return;
    const cached = answer?.state === 'signed-in' ? selectReader(answer.session) : false;
    if (answer?.state !== 'signed-in') forgetBranding();
    const refreshing = refresh(first);
    if (!cached) await refreshing;
  };
  const ready = start();
  if (!copy) await Promise.race([ready, wait(FIRST_VISIT_WAIT_MS)]);
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useBranding = () => useSyncExternalStore(subscribe, () => current);
