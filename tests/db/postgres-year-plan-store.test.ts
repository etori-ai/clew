import { afterAll } from 'bun:test';
import { asc, eq, like } from 'drizzle-orm';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import { postgresYearPlanStore } from '../../apps/server/src/modules/yearplan/adapters/postgres';
import { yearPlanStoreContract } from '../year-plan-store-contract';

/**
 * The year plan's store contract against Postgres (D25, D168). `bun run test:db` inside the devcontainer. Each case
 * writes for two organisations of its own, so the entries a developer has saved are never touched.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
const prefix = `test-${Math.random().toString(36).slice(2, 8)}-`;
afterAll(async () => {
  await database()
    .delete(schema.audit)
    .where(like(schema.audit.subject, `yearplan:entry:${prefix}%`));
  await database()
    .delete(schema.yearPlanEntries)
    .where(like(schema.yearPlanEntries.organisationId, `${prefix}%`));
  await closeDatabase();
});
let n = 0;
yearPlanStoreContract('postgres', async () => {
  const run = `${prefix}${++n}`;
  return {
    store: postgresYearPlanStore(),
    organisations: [`${run}-a`, `${run}-b`],
    audit: async subject =>
      (
        await database()
          .select()
          .from(schema.audit)
          .where(eq(schema.audit.subject, subject))
          .orderBy(asc(schema.audit.id))
      ).map(a => ({ actor: a.actor, action: a.action, details: a.details })),
  };
});
