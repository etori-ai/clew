/**
 * Seed the year plan of the development organisation (D168): the entries in `year-plan-development.ts`, written as an
 * administrator would write them. Runs inside the app container with the server's local settings (DATABASE_URL), after
 * the provisioner has pushed the directory, since an entry for a unit is refused until the unit is there. Idempotent:
 * an entry the organisation already has by title is left as it is, whatever an administrator has made of it since. The
 * entries are audited with the actor `bootstrap:yearplan`.
 *
 *   bun scripts/year-plan-seed.ts [--organisation poc]
 *
 * Synthetic data only.
 */
import { resolve } from 'node:path';
import { closeDatabase } from '@clew/db';
import { yearPlan } from '../apps/server/src/composition/year-plan';
import { DEVELOPMENT_ORGANISATION, DEVELOPMENT_YEAR_PLAN } from './year-plan-development';

export { DEVELOPMENT_ORGANISATION };
/** Adds the development entries the organisation lacks by title. An entry whose unit is not provisioned yet is skipped. */
export async function seedYearPlan(organisationId: string) {
  const held = new Set((await yearPlan.exportOrganisation(organisationId)).entries.map(e => e.title));
  const result = { added: 0, kept: 0, skipped: 0 };
  for (const entry of DEVELOPMENT_YEAR_PLAN) {
    if (held.has(entry.title)) {
      result.kept++;
      continue;
    }
    try {
      await yearPlan.operator(organisationId).create(entry);
      result.added++;
    } catch (error) {
      if ((error as Error).name !== 'InputError') throw error;
      result.skipped++;
    }
  }
  return result;
}

if (import.meta.main) {
  try {
    process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
  } catch {
    /* settings may come from the environment */
  }
  const args = process.argv.slice(2);
  const at = args.indexOf('--organisation');
  const organisationId = at >= 0 ? args[at + 1] : DEVELOPMENT_ORGANISATION;
  if (!organisationId || organisationId.startsWith('--')) {
    console.error('Usage: bun scripts/year-plan-seed.ts [--organisation <id>]');
    process.exit(2);
  }
  try {
    const { added, kept, skipped } = await seedYearPlan(organisationId);
    console.log(
      `Seeded the year plan of organisation "${organisationId}": ${added} entries added, ${kept} kept, ` +
        `${skipped} skipped (a unit that is not provisioned yet).`,
    );
  } catch (error) {
    console.error(`Could not seed: ${(error as Error).message}`);
    process.exitCode = 1;
  } finally {
    await closeDatabase();
  }
}
