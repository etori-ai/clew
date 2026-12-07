import { createHash } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, sql, type SQL } from 'drizzle-orm';
import type { ConnectorAudience } from '@clew/contracts';
import type { EntranceItemKind, EntranceView } from '@clew/contracts/entrances';
import { database, schema, type Database, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import type { EntranceRecord, EntranceStarRead, EntranceStore, PublishedOutline } from '../ports';

/**
 * The entrance store the server runs (D25, D165): one row per entrance over Drizzle, its documents as JSON, and one row
 * per star a person keeps on a thing of one. Held to the memory adapter by `tests/entrance-store-contract.ts`. A
 * transaction reads an entrance with its row locked, so two changes of one entrance run one after the other and a
 * revision is never reused; a new one is inserted unless its address name is taken, which the unique index decides. A
 * person's stars are read under a lock on the person, so two changes of them run one after the other.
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
const starTable = schema.entranceStars;
/** A person's stars held for the rest of the transaction, on the person's id, since they may have no row yet. */
const holdStars = (tx: Transaction, person: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'clew.entrance-star:' + person}, 0))`);
/** What a star's reference is compared by: its SHA-256 in hex, which an index entry holds whatever the reference's length. */
const refHash = (ref: string) => createHash('sha256').update(ref, 'utf8').digest('hex');
/** A person's stars in the order starred, each with its entrance's address name, at most `limit` when one is given. */
const starsOf = async (db: Database | Transaction, person: string, limit?: number): Promise<EntranceStarRead[]> => {
  const query = db
    .select({
      person: starTable.personId,
      entrance: starTable.entranceId,
      ref: starTable.ref,
      starredAt: starTable.starredAt,
      slug: table.slug,
    })
    .from(starTable)
    .innerJoin(table, eq(table.id, starTable.entranceId))
    .where(eq(starTable.personId, person))
    .orderBy(asc(starTable.id));
  const rows = limit === undefined ? await query : await query.limit(Math.max(0, limit));
  return rows.map(row => ({ ...row, starredAt: row.starredAt.toISOString() }));
};
/**
 * The published outline of each entrance `where` picks that is published: of its document only the audience, the
 * views and each guidance page's key, address name and title, picked out in the database, never the pages' blocks.
 */
const outlinesWhere = async (db: Database | Transaction, where: SQL | undefined): Promise<PublishedOutline[]> =>
  (
    await db
      .select({
        id: table.id,
        slug: table.slug,
        revision: table.publishedRevision,
        name: sql<string>`${table.published}->>'name'`,
        audience: sql<ConnectorAudience>`${table.published}->'audience'`,
        editors: table.editors,
        views: sql<EntranceView[]>`${table.published}->'views'`,
        pages: sql<
          PublishedOutline['pages']
        >`coalesce((select jsonb_agg(jsonb_build_object('key', p->'key', 'slug', p->'slug', 'title', p->'title') order by o) from jsonb_array_elements(coalesce(${table.published}->'pages', '[]'::jsonb)) with ordinality as e(p, o)), '[]'::jsonb)`,
      })
      .from(table)
      .where(and(where, isNotNull(table.published), isNotNull(table.publishedRevision)))
  ).map(row => ({ ...row, revision: row.revision! }));

export function postgresEntranceStore(): EntranceStore {
  return {
    list: async () => (await database().select().from(table).orderBy(asc(table.slug))).map(recordOf),
    editors: () =>
      database()
        .select({ id: table.id, slug: table.slug, editors: table.editors })
        .from(table)
        .orderBy(asc(table.slug)),
    // The three fields of the published document a reader's list and the overview need, and who keeps it, read in the
    // database, not the document whole.
    listing: async () =>
      (
        await database()
          .select({
            id: table.id,
            slug: table.slug,
            editors: table.editors,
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
        editors: row.editors,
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
    // The published document and who keeps it alone: a reader never needs the draft, which may weigh as much.
    published: async slug => {
      const [row] = await database()
        .select({
          id: table.id,
          slug: table.slug,
          revision: table.publishedRevision,
          document: table.published,
          editors: table.editors,
        })
        .from(table)
        .where(eq(table.slug, slug));
      return row?.document && row.revision !== null
        ? { id: row.id, slug: row.slug, revision: row.revision, document: row.document, editors: row.editors }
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
    stars: (person, limit) => starsOf(database(), person, limit),
    outlines: async ids => (ids.length ? outlinesWhere(database(), inArray(table.id, [...ids])) : []),
    outline: async slug => (await outlinesWhere(database(), eq(table.slug, slug)))[0],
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
          // The entrance's stars go with it, by the foreign key.
          async remove(id) {
            await tx.delete(table).where(eq(table.id, id));
          },
          // The person's stars may have no row yet, so the lock is on the person's id, not on a row: two first stars
          // still run in turn, and the most a person keeps is counted under it.
          async stars(person) {
            await holdStars(tx, person);
            return starsOf(tx, person);
          },
          outlines: async ids => (ids.length ? outlinesWhere(tx, inArray(table.id, [...ids])) : []),
          // A key share on the row, as a foreign key's check takes: the entrance's removal waits for this transaction,
          // and one that committed first leaves no row to hold.
          async hold(entrance) {
            const [row] = await tx.select({ id: table.id }).from(table).where(eq(table.id, entrance)).for('key share');
            return row !== undefined;
          },
          async star(star) {
            const made = await tx
              .insert(starTable)
              .values({
                personId: star.person,
                entranceId: star.entrance,
                ref: star.ref,
                refHash: refHash(star.ref),
                starredAt: new Date(star.starredAt),
              })
              .onConflictDoNothing()
              .returning({ id: starTable.id });
            return made.length > 0;
          },
          async unstar(person, entrance, ref) {
            const gone = await tx
              .delete(starTable)
              .where(
                and(
                  eq(starTable.personId, person),
                  eq(starTable.entranceId, entrance),
                  eq(starTable.refHash, refHash(ref)),
                  eq(starTable.ref, ref),
                ),
              )
              .returning({ id: starTable.id });
            return gone.length > 0;
          },
          // As every module's erasure holds the person (`dialogue`, `boarding`): a share lock until the erasure commits.
          async lockPersonForErasure(person) {
            const [row] = await tx
              .select({ enabled: schema.people.enabled })
              .from(schema.people)
              .where(eq(schema.people.id, person))
              .for('share');
            return row?.enabled;
          },
          // Under the lock a change of the person's stars takes, so a star added at the same time is erased too or after.
          async eraseStars(person) {
            await holdStars(tx, person);
            const gone = await tx
              .delete(starTable)
              .where(eq(starTable.personId, person))
              .returning({ id: starTable.id });
            return gone.length;
          },
          audit: entry => writeAudit(tx, entry),
        }),
      ),
  };
}
