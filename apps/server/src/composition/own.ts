import { personStanding, postgresThreadStore } from '../threads/adapters/postgres';
import { ownUsecases } from '../threads/usecases/own';
import { clock, ids } from './ambient';
import { ledger } from './durable';

/**
 * The assistant's own data as the operator's erasure runs it (`scripts/assistant-erase.ts`, D176 item 9): the same use
 * cases and tables over a store that cancels no workflow, since a script never launches the durable engine. A removed
 * reminder's scheduled job wakes at its time, finds no task and ends without a write: its task fences it.
 */
export const ownForScripts = ownUsecases({
  store: postgresThreadStore({ durable: ledger }),
  clock,
  ids,
  standing: personStanding,
});
