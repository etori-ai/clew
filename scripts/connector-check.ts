/**
 * Conformance check for a Clew connector service (D21, D23, D44). Uses the installation signing authority and
 * exercises the connector as a manager and an employee, handed to the registry with the whole context, provisioned
 * groups included, as the refresh and a connector's callback hand a person (a request hands the published actor with
 * the groups). Either way only the published actor reaches the service, as in production. The same check runs behind
 * "Testa anslutning" on the admin page (`packages/connectors/src/check.ts`).
 *
 *   bun scripts/connector-check.ts http://127.0.0.1:4010 --secret <shared secret> [--id hello] [--keys anna,erik,maria]
 *   bun scripts/connector-check.ts <registered url> --secret <shared secret> --id <registered connector> --keys <keys> --as <user name>
 *
 * A read about an entity (D97) is asked with keys: `--keys` are the user names (or unit ids) to ask in one batch. Without
 * `--as` the batch is signed as the check's own manager on a unit no installation has, for whom every real key is out of
 * scope, and the check vouches for no key, so nothing real is sent; without `--keys` the rows are not checked, while an
 * unknown key and another unit, sent past the rule and without a relation, still are. A read the manifest declares for
 * the installation (D119) is read as Clew reads it, its first two pages at most, and a person's assertion on its route
 * must be refused.
 *
 * A connector that declares settings (D167) answers nothing before it has them: `--settings <file>` names a JSON file of
 * their values by key (`{ "pob.url": "…", "pob.key": "…" }`), which the check hands over as Clew does, signed as the
 * installation. A file, so that a credential is in no command line; keep it outside the repository and remove it
 * afterwards. Without it, or while a required one has no value, such a connector is checked no further than its manifest.
 *
 * Every assertion is signed for the id the served manifest names (with `--id`, that id). When this installation has a
 * connector registered under it, the address checked must be the one it is registered at, and one of Clew's own is
 * never signed for: the script refuses with exit code 2 before it signs anything, so a service cannot have the check
 * sign for a registered connector by naming its id (`audienceProblem` in `scripts/connector-check-as.ts`).
 *
 * `--as <user name>` signs the batch, and the unknown key asked after it, as that person of this installation, someone
 * who may see the keys: Clew's installation key signs their identity as Clew signs it (id, name, unit, role and user name
 * from their current grant), valid for two minutes, on every read about an entity the check makes, and, when the
 * manifest declares `uses`, a callback grant for the connector `--id` names. The service and the system behind it
 * cannot tell these reads from the person's own and record them as that person's, in whatever access log they keep. Use
 * a test installation or a test account, never a real colleague. `--as` requires `--id`, a remote connector registered in
 * this installation at the address checked, never one of Clew's own, so the service cannot choose the audience or the
 * connector a callback is for. The batch passes this installation's rule of who may be asked about (D117): a key that
 * person may not ask about is left out, as Clew leaves it out. Before the first signed request the script writes one
 * audit row: `connector.checked_as`, actor `operator:cli`, about `person:<their id>`, with the connector's id and counts
 * only (`scripts/connector-check-as.ts`).
 */
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { SignJWT } from 'jose';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { sql } from 'drizzle-orm';
import type { AuthenticatedContext } from '@clew/contracts';
import { closeDatabase, database, schema } from '@clew/db';
import { readConnector } from '@clew/db/connectors';
import { writeAudit } from '@clew/db/threads';
import { signingAuthority } from '../apps/server/src/connectors/signing';
import { systemContext } from '../apps/server/src/system-context';
import { relations } from '../apps/server/src/composition/relations';
import type { Actor } from '../packages/connectors/src/index';
import { checkConnector } from '../packages/connectors/src/check';
import { asProblem, audienceProblem, checkAs, type CheckAsDeps } from './connector-check-as';

const args = process.argv.slice(2);
try {
  process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
} catch {
  /* operator environment */
}
const option = (name: string) => {
  const i = args.indexOf('--' + name);
  return i >= 0 ? args[i + 1] : undefined;
};
const VALUED = ['secret', 'id', 'keys', 'as', 'settings'];
const url = args
  .find((a, i) => !a.startsWith('--') && !VALUED.includes(args[i - 1]?.slice(2) ?? ''))
  ?.replace(/\/+$/, '');
const secret = option('secret') ?? process.env.CLEW_CONNECTOR_SECRET;
if (!url || !secret) {
  console.error(
    'Usage: bun scripts/connector-check.ts <url> --secret <shared secret> [--id <connector id>] [--keys a,b,c] [--as <user name> with --id] [--settings <file.json>]',
  );
  process.exit(2);
}
const id = option('id');
const keys = (option('keys') ?? '')
  .split(',')
  .map(k => k.trim())
  .filter(Boolean);
const asUser = args.includes('--as') ? (option('as') ?? '') : undefined;
/** The values of the connector's settings (D167), from the file `--settings` names: a JSON object of strings by key. */
let settingValues: Record<string, string> | undefined;
if (option('settings')) {
  try {
    const read: unknown = JSON.parse(readFileSync(option('settings')!, 'utf8'));
    if (
      !read ||
      typeof read !== 'object' ||
      Array.isArray(read) ||
      !Object.values(read).every(v => typeof v === 'string')
    )
      throw new Error('not an object of strings');
    settingValues = read as Record<string, string>;
  } catch {
    console.error('--settings must name a JSON file with one object: the value of each setting, a string, by its key.');
    process.exit(2);
  }
}
// Refused before anything is fetched or signed: `--as` signs a real person, so it is bound to a registered connector.
const problem = asProblem({ as: asUser, id });
if (problem) {
  console.error(problem);
  process.exit(2);
}
const ajv = addFormats(new Ajv({ strict: false }));

// The audience must be the manifest's id; without --id it is learnt from the manifest, so the signer is built after a first fetch.
const { failureCode, fetchManifest } = await import('../packages/connectors/src/remote');
const manifest = await fetchManifest(url, id).catch(error => {
  // The cause's code says which failure "fetch failed" was: a refused connection, a name, a certificate.
  const said = (error as Error).message,
    code = failureCode(error);
  console.log('FAIL manifest: ' + (code && !said.includes(code) ? `${said} (${code})` : said));
  process.exit(1);
});
const audience = manifest.id;
const signer = (key: string) => (actor: Actor) =>
  new SignJWT({ actor })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setIssuer('clew')
    .setAudience(audience)
    .setSubject(actor.id)
    .setIssuedAt()
    .setExpirationTime('2m')
    .sign(new TextEncoder().encode(key));
// Clew's own connectors, named by the registry alone; read here, after the options were checked and the manifest read.
const { bundledIds, internalIds } = await import('../apps/server/src/connectors/registry');
/** This installation's side of `--as`: Clew's own connectors, the registered connector, the person, the audit row. */
const liveCheckAs: CheckAsDeps = {
  own: [...internalIds, ...bundledIds],
  async registration(id) {
    const row = await readConnector(id);
    return row && { bundled: row.bundled, url: row.url };
  },
  async person(userName) {
    // Compared as a sign-in compares a user name: NFC-normalised, then lower-cased under the ICU root collation.
    const found = await database()
      .select({ id: schema.people.id })
      .from(schema.people)
      .where(
        sql`lower(${schema.people.userName} COLLATE "und-x-icu") = lower(${userName.normalize('NFC')}::text COLLATE "und-x-icu")`,
      );
    return found.length === 1 ? systemContext(found[0]!.id, 'operator:connector-check') : undefined;
  },
  audit: entry => database().transaction(tx => writeAudit(tx, entry)),
};
// The person `--as` names, with their whole context, as the refresh and a connector's callback hand a person to the
// registry. The audit row is written here, before the check signs its first request.
let as: AuthenticatedContext | undefined;
try {
  as = asUser
    ? await checkAs(
        {
          id: audience,
          url,
          userName: asUser,
          keys: keys.length,
          reads: manifest.capabilities.filter(c => c.kind === 'read' && c.about).length,
        },
        liveCheckAs,
      )
    : undefined;
} catch (error) {
  console.error((error as Error).message);
  await closeDatabase();
  process.exit(2);
}
// Whatever the service names itself, nothing is signed for a connector registered here at another address, or for one
// of Clew's own, with a row or without one (CB-13); `--as` has refused both already.
const refused = await audienceProblem({ id: audience, url }, liveCheckAs);
if (refused) {
  console.error(refused);
  await closeDatabase();
  process.exit(2);
}
const authority = await signingAuthority();
// With `--as` the batch passes this installation's own rule of who may be asked about (D117), as every call does, and the
// request body tells the connector how that person stands to each key sent; without `--as` the check vouches for nobody,
// so no real key is sent. Every assertion is bound to its request's route, body and capability, as Clew binds it.
const report = await checkConnector({
  url,
  id: audience,
  key: secret,
  assert: (actor, chain, binding) => authority.assert(audience, actor, manifest.uses, chain, binding),
  assertForeign: signer('wrong-secret-wrong-secret'),
  // The reads the manifest declares for the installation (D119): their first pages, read as Clew reads them.
  assertInstallation: binding => authority.installation(audience, binding),
  // The settings the manifest declares (D167), handed over as Clew hands them, under a revision of the check's own.
  ...(manifest.settings?.length && settingValues
    ? {
        settings: {
          revision: 'clew-check.' + Date.now(),
          complete: manifest.settings.every(s => !s.required || !!settingValues[s.key]),
          values: () =>
            Object.fromEntries(
              manifest.settings!.filter(s => settingValues[s.key]).map(s => [s.key, settingValues[s.key]!]),
            ),
        },
      }
    : {}),
  acceptsEmptyInput: schema => !!ajv.compile(schema)({}),
  about: { keys, ...(as ? { as, relations: relations.relate } : {}) },
});
console.log(`Connector "${manifest.id}" (${manifest.source}), protocol ${manifest.protocol}`);
for (const f of report.findings)
  console.log(`  ${f.level === 'ok' ? 'ok  ' : f.level === 'warn' ? 'warn' : 'FAIL'} ${f.text}`);
const failures = report.findings.filter(f => f.level === 'fail').length;
console.log(failures ? `\n${failures} failure(s).` : '\nAll checks passed.');
await closeDatabase();
process.exit(failures ? 1 : 0);
