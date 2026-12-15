/**
 * Export the year plan of one organisation (D168) as one versioned document, `clew.yearplan/1`: every entry as an
 * administrator wrote it. Runs inside the app container with the server's local settings (DATABASE_URL); no
 * `package.json` entry. The document is template text and names nobody.
 *
 *   bun scripts/year-plan-export.ts --organisation <id> --out <file>
 *
 * Never written over an existing file.
 */
import { resolve } from 'node:path';
import { open, unlink } from 'node:fs/promises';
import { closeDatabase } from '@clew/db';
import { yearPlan } from '../apps/server/src/composition/year-plan';

try {
  process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
} catch {
  /* settings may come from the environment */
}
const args = process.argv.slice(2);
const option = (name: string) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const organisationId = option('organisation'),
  out = option('out');
if (!organisationId || !out) {
  console.error('Usage: bun scripts/year-plan-export.ts --organisation <id> --out <file>');
  process.exit(2);
}
let file: Awaited<ReturnType<typeof open>> | undefined;
try {
  file = await open(out, 'wx');
  const document = await yearPlan.exportOrganisation(organisationId);
  await file.writeFile(JSON.stringify(document, null, 2) + '\n');
  console.log(
    `Exported ${document.format} for organisation "${organisationId}" to ${out}: ${document.entries.length} entries.`,
  );
} catch (error) {
  console.error(`Could not export: ${(error as Error).message}`);
  // An empty or partial file this run created is not left behind.
  if (file) await unlink(out).catch(() => undefined);
  process.exitCode = 1;
} finally {
  await file?.close();
  await closeDatabase();
}
