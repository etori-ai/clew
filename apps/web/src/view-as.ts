import { useSyncExternalStore } from 'react';
import type { SessionUser } from '@clew/contracts';
import { heldUnits, lageUnit } from './user-units';

/**
 * "Visa som" (D167 item 6): one choice in the person menu, of an assignment the person holds (D135), that steers which
 * view of an audience entrance opens and never what a list holds. Only a person with two assignments or more has it.
 *
 * The choice is a display preference and is kept where the appearance is (D39): in the browser, under one key, a unit
 * id and nothing else. The server never reads it. It answers an entrance with the view that opens first for each of the
 * session's own assignments (`opensFirstAs`), and the page picks the one for the choice; a kept unit that is no longer
 * one of the session's assignments is not a choice, and the default stands. The end of the session forgets it
 * (`forgetViewAs`). Pure but for the store at the end.
 */
export const VIEW_AS_KEY = 'clew:view-as';

/** A role in the words the person menu says it, under the unit's name. */
const ROLE_WORDS = { manager: 'Chef', employee: 'Medarbetare' } as const;

type Held = Pick<SessionUser, 'unitId' | 'unitLabel' | 'role' | 'assignments'>;
export interface ViewAsOption {
  value: string;
  label: string;
  description: string;
}

/** The assignments "Visa som" offers, the primary one first: none for a person with fewer than two. */
export function viewAsOptions(user: Held): ViewAsOption[] {
  return (heldUnits(user) ?? []).map(a => ({ value: a.unitId, label: a.unitLabel, description: ROLE_WORDS[a.role] }));
}

/**
 * The assignment that is shown as: the kept one while it is one of the session's, else the default, which is the one
 * Start's Läget is about (`lageUnit`: a unit the person leads, the one they are employed on when they lead it), else
 * the first. Null for a person with fewer than two, who has no choice.
 */
export function viewAsOf(user: Held, kept: string | null): string | null {
  const held = heldUnits(user);
  if (!held) return null;
  if (kept && held.some(a => a.unitId === kept)) return kept;
  const lage = lageUnit(user).unitId;
  return held.find(a => a.unitId === lage)?.unitId ?? held[0]!.unitId;
}

// The kept choice, shared by every part of the page that reads it (the person menu, an entrance) and by the window's
// other tabs. A browser that refuses storage keeps it while the page is open.
const listeners = new Set<() => void>();
let unkept: string | null = null;
function readKept(): string | null {
  try {
    return localStorage.getItem(VIEW_AS_KEY) ?? unkept;
  } catch {
    return unkept;
  }
}
function keep(value: string) {
  unkept = value;
  try {
    localStorage.setItem(VIEW_AS_KEY, value);
  } catch {
    // Kept only while the page is open.
  }
  tell();
}
const tell = () => {
  for (const listener of listeners) listener();
};
/**
 * The session ended: the choice is the person's, so it goes with the rest of what the browser held of them (the query
 * cache, review drafts, the conversations shown), and the next person to sign in here starts from their own default.
 */
export function forgetViewAs(): void {
  unkept = null;
  try {
    localStorage.removeItem(VIEW_AS_KEY);
  } catch {
    // Nothing was kept.
  }
  tell();
}
/** A choice made in another of the window's tabs: this one follows it. */
const fromOtherTab = (event: StorageEvent) => {
  if (event.key === VIEW_AS_KEY) tell();
};
const subscribe = (listener: () => void) => {
  if (!listeners.size) window.addEventListener('storage', fromOtherTab);
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (!listeners.size) window.removeEventListener('storage', fromOtherTab);
  };
};

/**
 * The person's "Visa som": the options, the one shown as (null without a choice) and the way to choose. A choice is
 * drawn at once wherever it is read, in this tab and in the person's other tabs, without a reload.
 */
export function useViewAs(user: Held): {
  options: ViewAsOption[];
  value: string | null;
  choose: (value: string) => void;
} {
  const kept = useSyncExternalStore(subscribe, readKept);
  const options = viewAsOptions(user);
  const choose = (value: string) => {
    if (options.some(o => o.value === value)) keep(value);
  };
  return { options, value: viewAsOf(user, kept), choose };
}
