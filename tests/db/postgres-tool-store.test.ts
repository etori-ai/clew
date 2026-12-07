import { afterAll } from 'bun:test';
import { asc, eq, like } from 'drizzle-orm';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import { postgresToolStore } from '../../apps/server/src/modules/tools/adapters/postgres';
import { toolStoreContract } from '../tool-store-contract';

/**
 * The tools store contract against Postgres (D25, D166). `bun run test:db` inside the devcontainer. Each case writes its
 * rows under a subject of its own (`tool:test-…:letter`), and they are removed after.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
const prefix = `tool:test-${Math.random().toString(36).slice(2, 8)}-`;
afterAll(async () => {
  await database()
    .delete(schema.audit)
    .where(like(schema.audit.subject, `${prefix}%`));
  await closeDatabase();
});
let n = 0;
toolStoreContract('postgres', async () => {
  const subject = `${prefix}${++n}:letter`;
  return {
    store: postgresToolStore(),
    subject,
    rows: async () =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(eq(schema.audit.subject, subject))
          .orderBy(asc(schema.audit.id))
      ).map(a => ({ actor: a.actor, action: a.action, subject: a.subject, details: a.details })),
  };
});
