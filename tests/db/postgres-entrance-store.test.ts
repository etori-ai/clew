import { afterAll } from 'bun:test';
import { asc, eq, like } from 'drizzle-orm';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import { postgresEntranceStore } from '../../apps/server/src/modules/entrances/adapters/postgres';
import { entranceStoreContract } from '../entrance-store-contract';

/**
 * The entrance store contract against Postgres (D25, D165). `bun run test:db` inside the devcontainer. Every id and
 * address name this run writes carries a prefix of its own, so an entrance a developer has made is never touched.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
const prefix = `test-${Math.random().toString(36).slice(2, 8)}-`;
afterAll(async () => {
  await database()
    .delete(schema.audit)
    .where(like(schema.audit.subject, `entrance:${prefix}%`));
  await database()
    .delete(schema.entrances)
    .where(like(schema.entrances.id, `${prefix}%`));
  await closeDatabase();
});
let n = 0;
entranceStoreContract('postgres', async () => {
  const run = `${prefix}${++n}-`;
  return {
    store: postgresEntranceStore(),
    own: name => run + name,
    audit: async subject =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(eq(schema.audit.subject, subject))
          .orderBy(asc(schema.audit.id))
      ).map(a => ({ actor: a.actor, action: a.action, subject: a.subject, details: a.details })),
  };
});
