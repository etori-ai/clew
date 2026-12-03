import { asc, eq, sql } from 'drizzle-orm';
import type { ConnectorAudience } from '@clew/contracts';
import type { EntranceItemKind } from '@clew/contracts/entrances';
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
            revision: table.publishedRevision,
          })
          .from(table)
          .orderBy(asc(table.slug))
      ).map(row => ({
        id: row.id,
        slug: row.slug,
        published:
          row.name !== null && row.audience !== null && row.revision !== null
            ? {
                name: row.name,
                ...(row.line !== null ? { line: row.line } : {}),
                audience: row.audience,
                revision: row.revision,
              }
            : null,
      })),
    // The published document alone: a reader never needs the draft, which may weigh as much.
    published: async slug => {
      const [row] = await database()
        .select({
          id: table.id,
          slug: table.slug,
          revision: table.publishedRevision,
          document: table.published,
          publishedAt: table.publishedAt,
        })
        .from(table)
        .where(eq(table.slug, slug));
      return row?.document && row.revision !== null
        ? {
            id: row.id,
            slug: row.slug,
            revision: row.revision,
            document: row.document,
            publishedAt: row.publishedAt?.toISOString() ?? null,
          }
        : undefined;
    },
    // Of the draft only what the list draws, picked out of the JSON in the database.
    summaries: async () =>
      (
        await database()
          .select({
            id: table.id,
            slug: table.slug,
            editors: table.editors,
            publishKept: table.publishKept,
            draftRevision: table.draftRevision,
            publishedRevision: table.publishedRevision,
            updatedAt: table.updatedAt,
            publishedAt: table.publishedAt,
            name: sql<string>`${table.draft}->>'name'`,
            line: sql<string | null>`${table.draft}->>'line'`,
            audience: sql<ConnectorAudience>`${table.draft}->'audience'`,
            names: sql<string[]>`jsonb_path_query_array(${table.draft}, '$.views[*].name')`,
            opens: sql<ConnectorAudience[]>`jsonb_path_query_array(${table.draft}, '$.views[*].opensFirstFor')`,
            kinds: sql<
              EntranceItemKind[]
            >`jsonb_path_query_array(${table.draft}, '$.views[*].sections[*].items[*].kind')`,
          })
          .from(table)
          .orderBy(asc(table.slug))
      ).map(({ names, opens, line, updatedAt, publishedAt, ...row }) => ({
        ...row,
        ...(line !== null ? { line } : {}),
        updatedAt: updatedAt.toISOString(),
        publishedAt: publishedAt?.toISOString() ?? null,
        views: names.map((name, i) => ({ name, opensFirstFor: opens[i]! })),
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
