/**
 * Erase one person's own data of the assistant's (D176 item 9): every reminder and standing task it kept for them,
 * whatever its state, every note it wrote because they asked it to remember something, and their switch that stops new
 * notes, as well as their personal mandates. Work items from reminders and tasks stay with the person's threads.
 * Runs in the app container with the server's local settings (DATABASE_URL). Audited
 * (`assistant.person_erased`, the counts alone, never a text) with the actor `operator:cli`. It cannot be undone, so it
 * needs `--confirm`.
 *
 *   bun scripts/assistant-erase.ts --person <person id> --confirm
 *
 * A person is named by their id, never by a user name. Refused, writing nothing and no audit row, for an id the people
 * table does not hold and for a person who is still active: the source deactivates a person first (D68 item 1). An
 * option given twice, or any other argument, is refused too, before the database is asked. A person with nothing of the
 * assistant's is still audited, with zero counts, and the script says so. It runs before `person-erase.ts`, as the
 * other modules' erasures do: `person-erase.ts` keeps the person's row, so the rows' `ON DELETE CASCADE` alone would
 * never take them.
 */
import { resolve } from 'node:path';
import { parsePersonErasureArgs } from './person-erasure-args';
import { closeDatabase } from '@clew/db';
import { ownForScripts } from '../apps/server/src/composition/own';

/** The actor an operator's script writes, as `scripts/person-erase.ts` names it. */
const OPERATOR = 'operator:cli';
const USAGE = 'Usage: bun scripts/assistant-erase.ts --person <person id> --confirm';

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
    `Erasing person "${personId}" from the assistant's own data removes all reminders, standing tasks, notes, personal mandates and the memory switch. This cannot be undone. Run again with --confirm to erase.`,
  );
  console.error(USAGE);
  process.exit(2);
}
try {
  const erased = await ownForScripts.erasePerson(OPERATOR, personId);
  if ('refused' in erased) {
    console.error(
      erased.refused === 'unknown'
        ? `No person has the id "${personId}": nothing was erased and nothing was audited. A person is named by their id, never by a user name.`
        : `Person "${personId}" is still active: only a person the source has deactivated is erased (D68 item 1). Nothing was erased and nothing was audited.`,
    );
    process.exitCode = 1;
  } else if (!erased.tasks && !erased.notes && !erased.memory && !erased.mandates)
    console.log(
      `Person "${personId}" has no reminder, standing task, note or memory switch of the assistant's: nothing was changed. Audited as person:${personId}.`,
    );
  else
    console.log(
      `Erased person "${personId}" from the assistant's own data: ${erased.tasks} reminders and standing tasks, ${erased.notes} notes and ${erased.memory} memory switch removed.${erased.mandates ? ` Removed ${erased.mandates} personal mandate${erased.mandates === 1 ? '' : 's'}.` : ''} Audited as person:${personId}.`,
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
