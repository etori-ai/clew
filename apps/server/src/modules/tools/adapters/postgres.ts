import { and, eq, sql } from 'drizzle-orm';
import { database, schema, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import type { ToolEndedEntry, ToolSentEntry, ToolStore } from '../ports';

/**
 * The tools module's store the server runs (D25, D166): a start's two audit rows in Clew's audit table, each in a
 * transaction of its own, the one thing Clew keeps of a run (D166 item 9). Held to the memory adapter by
 * `tests/tool-store-contract.ts`. Each transaction holds an advisory lock of the person, the tool and the operation id
 * while it looks for the row it would write and writes it, so repeats of one press sent at once write it once; the
 * look-up is by subject, which the audit table's index leads with. No table and no migration of its own.
 */
const { audit } = schema;
const held = (tx: Transaction, entry: ToolSentEntry | ToolEndedEntry) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${'clew.tool-start:' + JSON.stringify([entry.actor, entry.subject, entry.details.operation])}, 0))`,
  );
const ofStart = (entry: ToolSentEntry | ToolEndedEntry) =>
  and(
    eq(audit.subject, entry.subject),
    eq(audit.action, entry.action),
    eq(audit.actor, entry.actor),
    sql`${audit.details}->>'operation' = ${entry.details.operation}`,
  );
export function postgresToolStore(): ToolStore {
  return {
    sent: entry =>
      database().transaction(async tx => {
        await held(tx, entry);
        const [found] = await tx.select({ id: audit.id }).from(audit).where(ofStart(entry)).limit(1);
        if (found) return false;
        await writeAudit(tx, entry);
        return true;
      }),
    ended: entry =>
      database().transaction(async tx => {
        await held(tx, entry);
        const [found] = await tx
          .select({ id: audit.id })
          .from(audit)
          .where(
            and(
              ofStart(entry),
              sql`${audit.details}->>'outcome' = ${entry.details.outcome}`,
              sql`coalesce(${audit.details}->>'run', '') = ${entry.details.run ?? ''}`,
              sql`coalesce(${audit.details}->>'code', '') = ${entry.details.code ?? ''}`,
            ),
          )
          .limit(1);
        if (found) return false;
        await writeAudit(tx, entry);
        return true;
      }),
  };
}
