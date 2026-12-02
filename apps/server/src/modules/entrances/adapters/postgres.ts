import { asc, eq, sql } from 'drizzle-orm';
import type { ConnectorAudience } from '@clew/contracts';
import { database, schema, type Database, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import type { EntranceRecord, EntranceStore } from '../ports';

/**
 * The entrance store the server runs (D25, D165): one row per entrance over Drizzle, its documents as JSON. Held to the
 * memory adapter by `tests/entrance-store-contract.ts`. A transaction reads an entrance with its row locked, so two
 * changes of one entrance run one after the other and a revision is never reused; a new one is inserted unless its
 * address name is taken, which the unique index decides.
 */
const table = schema.entrances;
const recordOf = (row: typeof table.$inferSelect): EntranceRecord => ({
  id: row.id,
  slug: row.slug,
  draft: row.draft,
  draftRevision: row.draftRevision,
  published: row.published ?? null,
  publishedRevision: row.publishedRevision ?? null,
  editors: row.editors,
  publishKept: row.publishKept,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
  publishedAt: row.publishedAt?.toISOString() ?? null,
});
const valuesOf = (record: EntranceRecord) => ({
  slug: record.slug,
  draft: record.draft,
  draftRevision: record.draftRevision,
  published: record.published,
  publishedRevision: record.publishedRevision,
  editors: record.editors,
  publishKept: record.publishKept,
  createdAt: new Date(record.createdAt),
  updatedAt: new Date(record.updatedAt),
  publishedAt: record.publishedAt ? new Date(record.publishedAt) : null,
});
const read = async (db: Database | Transaction, slug: string, lock = false) => {
  const query = db.select().from(table).where(eq(table.slug, slug));
  const [row] = lock ? await query.for('update') : await query;
  return row && recordOf(row);
};

export function postgresEntranceStore(): EntranceStore {
  return {
    list: async () => (await database().select().from(table).orderBy(asc(table.slug))).map(recordOf),
    editors: () =>
      database()
        .select({ id: table.id, slug: table.slug, editors: table.editors })
        .from(table)
        .orderBy(asc(table.slug)),
    // The three fields of the published document a reader's list needs, read in the database, not the document whole.
    listing: async () =>
      (
        await database()
          .select({
            id: table.id,
            slug: table.slug,
            name: sql<string | null>`${table.published}->>'name'`,
            line: sql<string | null>`${table.published}->>'line'`,
            audience: sql<ConnectorAudience | null>`${table.published}->'audience'`,
          })
          .from(table)
          .orderBy(asc(table.slug))
      ).map(row => ({
        id: row.id,
        slug: row.slug,
        published:
          row.name !== null && row.audience !== null
            ? { name: row.name, ...(row.line !== null ? { line: row.line } : {}), audience: row.audience }
            : null,
      })),
    read: slug => read(database(), slug),
    transaction: fn =>
      database().transaction(async tx =>
        fn({
          read: slug => read(tx, slug, true),
          async insert(record) {
            const made = await tx
              .insert(table)
              .values({ id: record.id, ...valuesOf(record) })
              .onConflictDoNothing()
              .returning({ id: table.id });
            return made.length > 0;
          },
          async write(record) {
            await tx.update(table).set(valuesOf(record)).where(eq(table.id, record.id));
          },
          async remove(id) {
            await tx.delete(table).where(eq(table.id, id));
          },
          audit: entry => writeAudit(tx, entry),
        }),
      ),
  };
}
