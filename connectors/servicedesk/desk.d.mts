import type { createPobServices } from './pob.mjs';

/** The desk over POB's API (pob.mjs): what a person holds, and nothing else yet. Passed as `createConnector({ desk })`. */
export declare function pobDesk(options: {
  api: ReturnType<typeof createPobServices>;
  /** A unit's id to the responsibility numbers of its cost centres: the installation's to state (D151 item 5). */
  unitAccounts?: Record<string, readonly string[]>;
  now?: () => number;
}): object;
