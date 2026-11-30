import type { createPobServices } from './pob.mjs';

/** The desk over POB's API (pob.mjs): what a person holds, and nothing else yet. Passed as `createConnector({ desk })`. */
export declare function pobDesk(options: {
  api: ReturnType<typeof createPobServices>;
  /** A unit's id to the responsibility numbers of its cost centres: the installation's to state (D151 item 5). */
  unitAccounts?: Record<string, readonly string[]>;
  /** A unit's id to the numbers of the organisations POB has its people in: the installation's to state. */
  unitOrganisations?: Record<string, readonly string[]>;
  /** Whether a manager may order the desk to end or move services: not at all, walked without sending, or sent. */
  orders?: 'off' | 'dry' | 'send';
  now?: () => number;
}): object;
