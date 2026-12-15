import { and, asc, eq, like, sql } from 'drizzle-orm';
import { database, schema, type Database, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import type { EntryRecord, UnitNode, YearPlanDirectory, YearPlanStore } from '../model';

/**
 * The year plan's store the server runs (D25, D168): one table over Drizzle. Held to the memory adapter by
 * `tests/year-plan-store-contract.ts`.
 */
const table = schema.yearPlanEntries;
const { groups } = schema;
const UNIT_KEY = 'unit:';
const recordOf = (row: typeof table.$inferSelect): EntryRecord => ({
  id: row.id,
  organisationId: row.organisationId,
  revision: row.revision,
  title: row.title,
  text: row.body,
  link: row.link,
  time: row.time,
  showDaysBefore: row.showDaysBefore,
  unitId: row.unitId,
  focus: row.focus,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
const entries = async (db: Database | Transaction, organisationId: string) =>
  (
    await db
      .select()
      .from(table)
      .where(eq(table.organisationId, organisationId))
      .orderBy(asc(table.createdAt), asc(table.id))
  ).map(recordOf);
const said = (entry: EntryRecord) => ({
  revision: entry.revision,
  title: entry.title,
  body: entry.text,
  link: entry.link,
  time: entry.time,
  showDaysBefore: entry.showDaysBefore,
  unitId: entry.unitId,
  focus: entry.focus,
  updatedAt: new Date(entry.updatedAt),
});

export function postgresYearPlanStore(): YearPlanStore {
  return {
    entries: organisationId => entries(database(), organisationId),
    transaction: fn =>
      database().transaction(tx =>
        fn({
          // An organisation may have no entry yet, so the lock is on its name, not on a row: two first writes run in turn.
          async lock(organisationId) {
            await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'year-plan:' + organisationId}, 0))`);
          },
          entries: organisationId => entries(tx, organisationId),
          async entry(organisationId, id) {
            const [row] = await tx
              .select()
              .from(table)
              .where(and(eq(table.organisationId, organisationId), eq(table.id, id)));
            return row && recordOf(row);
          },
          async insert(entry) {
            await tx.insert(table).values({
              id: entry.id,
              organisationId: entry.organisationId,
              createdAt: new Date(entry.createdAt),
              ...said(entry),
            });
          },
          async update(entry) {
            await tx
              .update(table)
              .set(said(entry))
              .where(and(eq(table.organisationId, entry.organisationId), eq(table.id, entry.id)));
          },
          async remove(organisationId, id) {
            await tx.delete(table).where(and(eq(table.organisationId, organisationId), eq(table.id, id)));
          },
          audit: entry => writeAudit(tx, entry),
        }),
      ),
  };
}
/** The organisation's units as provisioned (D68): its `unit:` groups, each with its name and the unit above it. */
export function postgresYearPlanDirectory(): YearPlanDirectory {
  return {
    async units(organisationId): Promise<UnitNode[]> {
      const rows = await database()
        .select({ externalId: groups.externalId, label: groups.label, parentId: groups.parentUnitId })
        .from(groups)
        .where(and(eq(groups.organisationId, organisationId), like(groups.externalId, UNIT_KEY + '%')));
      return rows.map(r => ({ id: r.externalId!.slice(UNIT_KEY.length), label: r.label, parentId: r.parentId }));
    },
  };
}
