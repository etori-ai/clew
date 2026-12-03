import { database } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import type { ToolStore } from '../ports';

/**
 * The tools module's store the server runs (D25, D166): a start's audit row in Clew's audit table, in a transaction of
 * its own. It is the one thing Clew keeps of a run (D166 item 9).
 */
export function postgresToolStore(): ToolStore {
  return {
    audit: entry => database().transaction(tx => writeAudit(tx, entry)),
  };
}
