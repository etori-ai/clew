import { useSyncExternalStore } from 'react';
import { NEUTRAL_BRANDING, readBranding, type Branding } from '@clew/ui/branding';

/**
 * The appearance in the browser (D98, D169): the installation's, with the theme and the logo of the signed-in person's
 * company where it has its own. It is read from `GET /api/appearance/mine`, which answers the installation's when nobody
 * is signed in, because the sign-in page is drawn with it. Copies are kept so that the next visit is drawn in the right
 * colours from its first frame; a copy is colours, a name and the logo's address, and it is read back through
 * `readBranding`, which drops anything that is not a known colour token or a same-origin logo.
 *
 * Two copies, because a company's look says where the last person works. The installation's is kept in the browser
 * (`localStorage`) and may be drawn for anyone. A company's is kept in the tab it was read in (`sessionStorage`), which
 * goes when the tab or the browser is closed, and is forgotten when the session ends (`forgetBranding`) and by the
 * sign-in page's own read; the sign-in page never starts from it. So that a new tab, or the page after a sign-in, of a
 * person in such a company is not drawn in the installation's colours first, the browser also remembers that the last
 * person's look it drew was a company's (a mark, no colours): while it does, a tab with no copy of its own waits for
 * the answer as a first visit does. The mark goes when a signed-in person is answered the installation's look.
 *
 * A first visit has no copy and waits a moment for the answer rather than drawing Neutral and then changing colour;
 * if the answer does not come the page is Neutral (D46) and corrects itself when it does.
 */
const KEY = 'clew:appearance';
const OWN_KEY = 'clew:appearance:own';
const OWN_SEEN = 'clew:appearance:own-seen';
const FIRST_VISIT_WAIT_MS = 1500;
/** How long after a read that failed it is asked again, so a save is drawn although one answer was lost. */
const RETRY_MS = [1000, 4000];
const listeners = new Set<() => void>();
let current: Branding = NEUTRAL_BRANDING;

/** A browser that keeps nothing, or refuses storage, asks again on the next visit. */
function storage(of: () => Storage, use: (held: Storage) => void) {
  try {
    use(of());
  } catch {
    /* Nothing is kept. */
  }
}
function kept(of: () => Storage, key: string): Branding | null {
  try {
    const text = of().getItem(key);
    return text ? readBranding(JSON.parse(text)) : null;
  } catch {
    return null;
  }
}
const browser = () => localStorage;
const tab = () => sessionStorage;
function ownSeen(): boolean {
  try {
    return localStorage.getItem(OWN_SEEN) !== null;
  } catch {
    return false;
  }
}
/** The appearance to draw from now on: what the server answered, kept where its kind is kept. */
function setBranding(value: unknown) {
  const next = readBranding(value);
  const text = JSON.stringify(next);
  // True for a company's look, false for a signed-in person with the installation's, absent when nobody is signed in.
  const personal = typeof value === 'object' && value !== null && 'personal' in value ? value.personal : undefined;
  if (personal === true) {
    storage(tab, held => held.setItem(OWN_KEY, text));
    storage(browser, held => held.setItem(OWN_SEEN, '1'));
  } else {
    storage(browser, held => {
      held.setItem(KEY, text);
      // The sign-in page's answer says nothing of who signs in next, so the mark stays until a person's answer does.
      if (personal === false) held.removeItem(OWN_SEEN);
    });
    storage(tab, held => held.removeItem(OWN_KEY));
  }
  if (text === JSON.stringify(current)) return;
  current = next;
  for (const listener of listeners) listener();
}
/** The newest read: an older one that answers after it says nothing, so a save or a sign-out is never drawn over. */
let latest = 0;
/** True when the server answered, whether or not the answer was still the newest. */
async function refresh(signal?: AbortSignal): Promise<boolean> {
  const read = ++latest;
  const response = await fetch('/api/appearance/mine', { cache: 'no-store', ...(signal ? { signal } : {}) });
  if (!response.ok) return false;
  const value: unknown = await response.json();
  if (read === latest) setBranding(value);
  return true;
}
/**
 * Reads the appearance again and draws it: after an administrator's save, which may or may not be what their own pages
 * are drawn with, when the person's access changed, since they may be in another company, and when nobody is signed in.
 * A read that fails is asked again twice, a little later; after that what is drawn stays and the next visit asks.
 */
export async function refreshBranding(): Promise<void> {
  for (const wait of [0, ...RETRY_MS]) {
    if (wait) await new Promise(resolve => setTimeout(resolve, wait));
    if (await refresh().catch(() => false)) return;
  }
}
/** The session ended: the company's copy goes with it. What is drawn stays until the page leaves. */
export function forgetBranding() {
  latest++;
  storage(tab, held => held.removeItem(OWN_KEY));
}
/** Before the first render: a kept copy at once with a fresh read behind it, else the read itself, briefly. */
export async function loadBranding(): Promise<void> {
  // The sign-in page is the installation's. Elsewhere the tab's own copy goes first, and the installation's is drawn
  // only while the browser has not last drawn a company's look.
  const signIn = window.location.pathname === '/login';
  const copy = (signIn ? null : kept(tab, OWN_KEY)) ?? (signIn || !ownSeen() ? kept(browser, KEY) : null);
  if (copy) {
    current = copy;
    void refreshBranding();
    return;
  }
  await refresh(AbortSignal.timeout(FIRST_VISIT_WAIT_MS)).catch(() => {
    void refreshBranding();
  });
}
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
export const useBranding = () => useSyncExternalStore(subscribe, () => current);
