import { and, asc, eq, isNotNull, or, sql, type AnyColumn } from 'drizzle-orm';
import { database, schema, type Database, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import {
  EMPTY_APPEARANCE,
  type AppearanceRecord,
  type AppearanceStore,
  type CompanyAppearances,
  type LogoImage,
} from '../ports';

/** The appearance store the server runs (D25, D98): one row over Drizzle, and a row for each company with something of its own. Held to the memory adapter by `tests/appearance-store-contract.ts`. */
const table = schema.installationAppearance;
/** The one row the server reads and writes. A test passes another name and removes its row afterwards. */
export const INSTALLATION_ROW = 'installation';
const image = (type: LogoImage['mediaType'] | null, data: string | null): LogoImage | null =>
  type && data ? { mediaType: type, bytes: new Uint8Array(Buffer.from(data, 'base64')) } : null;
const base64 = (value: LogoImage | null | undefined) => (value ? Buffer.from(value.bytes).toString('base64') : null);
function recordOf(row: typeof table.$inferSelect | undefined): AppearanceRecord {
  if (!row) return EMPTY_APPEARANCE;
  const light = image(row.logoLightType, row.logoLight);
  return {
    revision: row.revision,
    name: row.name,
    theme: row.theme,
    logo: light && row.logoAlt ? { alt: row.logoAlt, light, dark: image(row.logoDarkType, row.logoDark) } : null,
    updatedAt: row.updatedAt.toISOString(),
    updatedBy: row.updatedBy,
  };
}
const read = async (db: Database | Transaction, row: string) =>
  recordOf((await db.select().from(table).where(eq(table.id, row)))[0]);

export function postgresAppearanceStore(row = INSTALLATION_ROW): AppearanceStore {
  return {
    read: () => read(database(), row),
    // Everything but the images, which are base64 text of up to 256 kB each: an image counts as `read` counts it.
    async look() {
      const held = (data: AnyColumn, type: AnyColumn) =>
        sql<boolean>`coalesce(${data}, '') <> '' AND ${type} IS NOT NULL`;
      const [found] = await database()
        .select({
          revision: table.revision,
          name: table.name,
          theme: table.theme,
          logoAlt: table.logoAlt,
          light: held(table.logoLight, table.logoLightType),
          dark: held(table.logoDark, table.logoDarkType),
          updatedAt: table.updatedAt,
          updatedBy: table.updatedBy,
        })
        .from(table)
        .where(eq(table.id, row));
      if (!found) return { ...EMPTY_APPEARANCE, logo: null };
      return {
        revision: found.revision,
        name: found.name,
        theme: found.theme,
        logo: found.light && found.logoAlt ? { alt: found.logoAlt, dark: found.dark } : null,
        updatedAt: found.updatedAt.toISOString(),
        updatedBy: found.updatedBy,
      };
    },
    // The name's column only: the logos are base64 text in the same row, and the header reads the name on every read.
    readName: async () =>
      (await database().select({ name: table.name }).from(table).where(eq(table.id, row)))[0]?.name ?? null,
    transaction: fn =>
      database().transaction(async tx => {
        // The row may not exist yet, so the lock is on the installation's name, not on the row: two first saves still run in turn.
        await tx.execute(sql`SELECT pg_advisory_xact_lock(hashtext(${'installation_appearance:' + row}))`);
        return fn({
          read: () => read(tx, row),
          async write(record) {
            const values = {
              revision: record.revision,
              name: record.name,
              theme: record.theme,
              logoAlt: record.logo?.alt ?? null,
              logoLightType: record.logo?.light.mediaType ?? null,
              logoLight: base64(record.logo?.light),
              logoDarkType: record.logo?.dark?.mediaType ?? null,
              logoDark: base64(record.logo?.dark),
              updatedBy: record.updatedBy ?? '',
              updatedAt: new Date(record.updatedAt ?? 0),
            };
            await tx
              .insert(table)
              .values({ id: row, ...values })
              .onConflictDoUpdate({ target: table.id, set: values });
          },
          audit: entry => writeAudit(tx, entry),
        });
      }),
  };
}
/**
 * The companies' records: rows of the same table, each named by the company's unit id after `prefix`, so no unit's id
 * can be the installation's row. A test passes a prefix of its own and removes its rows afterwards.
 */
export const COMPANY_ROWS = 'unit:';
export function postgresCompanyAppearances(prefix = COMPANY_ROWS): CompanyAppearances {
  return {
    of: unitId => postgresAppearanceStore(prefix + unitId),
    async saved() {
      const rows = await database()
        .select({
          id: table.id,
          theme: sql<boolean>`${table.theme} IS NOT NULL`,
          logo: sql<boolean>`${table.logoLight} IS NOT NULL`,
        })
        .from(table)
        .where(and(sql`starts_with(${table.id}, ${prefix})`, or(isNotNull(table.theme), isNotNull(table.logoLight))))
        .orderBy(asc(table.id));
      return rows.map(({ id, ...own }) => ({ unitId: id.slice(prefix.length), ...own }));
    },
  };
}
