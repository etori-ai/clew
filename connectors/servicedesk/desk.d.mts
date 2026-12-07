import type { CaseSettings } from './cases.mjs';
import type { createPobServices } from './pob.mjs';

/**
 * The desk over POB's API (pob.mjs): what a person holds and a unit pays for, and with `cases` the errands a person
 * handles and what they reported. Passed as `createConnector({ desk })`.
 */
export declare function pobDesk(options: {
  api: ReturnType<typeof createPobServices>;
  /** A unit's id to the responsibility numbers of its cost centres: the installation's to state (D151 item 5). */
  unitAccounts?: Record<string, readonly string[]>;
  /** A unit's id to the numbers of the organisations POB has its people in: the installation's to state. */
  unitOrganisations?: Record<string, readonly string[]>;
  /** Whether a manager may order the desk to end or move services: not at all, walked without sending, or sent. */
  orders?: 'off' | 'dry' | 'send';
  /** How the installation's cases are read (cases.mjs): with it the desk answers errands and requests. */
  cases?: CaseSettings;
  /** Whether the place of a fault report is searched among the desk's places (`POB_PLACES`, D163). */
  places?: boolean;
  now?: () => number;
}): object;

/** How many characters of a case's history a read carries: the newest entries stay whole, the oldest is clipped. */
export declare const HISTORY_MAX: number;

/** One case with its free text, for the person who made it: its history, comments in it, under `description`. */
export declare function requestDetail(serviceCase: {
  Type?: string;
  Data: Record<string, unknown>;
  Memo?: string;
}): Record<string, unknown>;
