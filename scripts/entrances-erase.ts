/**
 * Erase one person's stars on things of entrances, "Mina verktyg" on their Start (D165): every star they hold, in every
 * entrance. The entrances and what they place stay. Runs inside the app container with the server's local settings
 * (DATABASE_URL); no route and no `package.json` entry. Audited (`entrances.person_erased`, the count alone, never a
 * reference or an address) with the actor `operator:cli`. It cannot be undone, so it needs `--confirm`.
 *
 *   bun scripts/entrances-erase.ts --person <person id> --confirm
 *
 * A person is named by their id, never by a user name. Refused, writing nothing and no audit row, for an id the people
 * table does not hold and for a person who is still active: the source deactivates a person first (D68 item 1). An
 * option given twice, or any other argument, is refused too, before the database is asked. A person with no star is
 * still audited, with a zero count, and the script says so. It runs before `person-erase.ts`, as the other modules'
 * erasures do.
 */
import { resolve } from 'node:path';
import { parsePersonErasureArgs } from './person-erasure-args';
import { closeDatabase } from '@clew/db';
import { entrances } from '../apps/server/src/composition/entrances';

/** The actor an operator's script writes, as `scripts/person-erase.ts` names it. */
const OPERATOR = 'operator:cli';
const USAGE = 'Usage: bun scripts/entrances-erase.ts --person <person id> --confirm';

try {
  process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
} catch {
  /* settings may come from the environment */
}
const args = parsePersonErasureArgs(process.argv.slice(2));
if (!args) {
  console.error(USAGE);
  process.exit(2);
}
const { personId, confirmed } = args;
if (!confirmed) {
  console.error(
    `Erasing person "${personId}" from the entrances removes every star they hold on things of entrances, and cannot be undone. Run again with --confirm to erase.`,
  );
  console.error(USAGE);
  process.exit(2);
}
try {
  const erased = await entrances.erasePerson(OPERATOR, personId);
  if ('refused' in erased) {
    console.error(
      erased.refused === 'unknown'
        ? `No person has the id "${personId}": nothing was erased and nothing was audited. A person is named by their id, never by a user name.`
        : `Person "${personId}" is still active: only a person the source has deactivated is erased (D68 item 1). Nothing was erased and nothing was audited.`,
    );
    process.exitCode = 1;
  } else if (!erased.stars)
    console.log(`Person "${personId}" has no star on an entrance: nothing was changed. Audited as person:${personId}.`);
  else
    console.log(
      `Erased person "${personId}" from the entrances: ${erased.stars} stars removed. Audited as person:${personId}.`,
    );
} catch (error) {
  // The transaction wrote nothing. A query's own error is its cause; the wrapper's message repeats the statement.
  const cause = (error as { cause?: unknown }).cause;
  console.error(
    `Could not erase: ${(cause instanceof Error ? cause : (error as Error)).message}. Nothing was written.`,
  );
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
