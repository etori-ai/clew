// Serves connector.mjs over HTTP. Environment: PORT (4054), CLEW_CONNECTOR_SECRET, CLEW_URL, and the source
// (config.mjs, README.md): the fixture with its SQLite store by default (FIXTURE_DB, FIXTURE_TODAY, FIXTURE_RESEED,
// FIXTURE_FAULT, FIXTURE_KEY), or POB with SERVICEDESK_SOURCE=pob: what a person and a unit pay for, and with
// POB_CASE_TYPES the errands a person handles and what they reported. POB's address and credential may be left out of
// the environment: the connector then declares them as settings and waits for Clew to hand them over (D167).
import { createServer } from 'node:http';
import { pobAddress, readConfig } from './config.mjs';
import { createConnector } from './connector.mjs';
import { pobDesk } from './desk.mjs';
import { listener } from './http.mjs';
import { CONNECTOR } from './manifest.mjs';
import { CredentialRefused, createPobServices } from './pob.mjs';
import { withSettings } from './settings.mjs';
import { memoryState, sqliteState } from './state.mjs';
import { createVerifier, keysAddress } from './verification.mjs';

const env = process.env;
const { source, identity, audience, accountClaim, pob, cases, caseCheck, places, unitAccounts, unitOrganisations } =
  readConfig(env);
const warn = message => console.warn(`${new Date().toISOString()} servicedesk connector: ${message}`);
// CLEW_URL is where Clew's public keys are fetched on the first call. With a real desk behind the connector, one
// they cannot be fetched from is refused here and not found as a 401 on every call.
if (pob && !keysAddress(env.CLEW_URL))
  throw new Error(
    "CLEW_URL must be Clew's base URL, where its public keys are fetched: https, or plain http only on a host of " +
      'the development stack.',
  );
/** The connector over a desk: the fixture's, with its records in `state`, when none is given. */
const connectorOver = (state, desk, more = {}) =>
  createConnector({
    secret: env.CLEW_CONNECTOR_SECRET,
    clewUrl: env.CLEW_URL,
    state,
    clock: env.FIXTURE_TODAY ? () => new Date(env.FIXTURE_TODAY + 'T08:00:00+01:00') : () => new Date(),
    fault: env.FIXTURE_FAULT ?? '',
    fixtureKey: env.FIXTURE_KEY ?? '',
    fresh: env.FIXTURE_RESEED === 'true',
    ...(desk ? { desk } : {}),
    ...(identity ? { identity, audience, accountClaim } : {}),
    // With a real desk behind it, the connector says what it was asked and how it went: the desk's own log shows only
    // the one account.
    ...(pob ? { log: line => console.log(JSON.stringify(line)) } : {}),
    ...more,
  });
/** POB's API at one address with one credential, and the desk that reads it. Nothing is asked of POB here. */
function pobAt(url, authorization) {
  const api = createPobServices({ ...pob, url, authorization, log: warn });
  const desk = pobDesk({
    api,
    unitAccounts,
    unitOrganisations,
    orders: pob.orders,
    ...(cases ? { cases } : {}),
    ...(places ? { places } : {}),
  });
  return { api, desk };
}
/**
 * Where cases are read, POB is asked what fields a case has before anyone opens a list: a field name that is wrong for
 * this installation is found here. Resolves to what is wrong, in English for the log, or to nothing.
 */
const caseFieldsProblem = api =>
  api.cases.missingFields().then(
    missing =>
      missing.length
        ? `POB has no such case fields; set them in POB_FIELDS, or in the fault and order settings that name them: ${missing.join(', ')}.`
        : '',
    () => 'POB could not be asked for the fields of a case: it did not answer, or it refused the credential.',
  );

let connector;
if (!pob) {
  // The fixture keeps its records in SQLite; a real desk keeps its own, and nothing of it is stored here.
  connector = connectorOver(await sqliteState(env.FIXTURE_DB ?? './servicedesk.sqlite'));
} else if (!pob.settings.length) {
  // The deployment states POB's address and credential itself: the connector answers from its first call.
  const { api, desk } = pobAt(pob.url, pob.authorization);
  // POB is asked once when the connector starts, before anyone opens a page: a wrong address or a refused key is
  // found here, in the log. The connector does not wait for the answer before it listens: a call may take as long as
  // `POB_TIMEOUT_MS`, and a POB that is slow to answer would keep the connector from answering Clew at all.
  api.check().catch(() => warn('POB did not answer the start check, or refused the credential.'));
  // `strict` refuses to start on a case field POB does not have; `warn`, the default while the reads of cases have
  // met no POB, says so.
  if (cases && caseCheck !== 'off') {
    const checked = caseFieldsProblem(api);
    if (caseCheck === 'strict') {
      const problem = await checked;
      if (problem) throw new Error(problem);
    } else checked.then(problem => problem && warn(problem));
  }
  connector = connectorOver(memoryState(), desk);
} else {
  // POB's address, its credential or both are left for an administrator to give on Clew's page (D167). The connector
  // listens and waits: Clew hands the values over, and they are kept in this process's memory alone. What the
  // connector declares depends on neither value, so its manifest is read off a desk that is never asked anything.
  const verifier = createVerifier({ secret: env.CLEW_CONNECTOR_SECRET, clewUrl: env.CLEW_URL }, CONNECTOR);
  const sketch = connectorOver(memoryState(), pobAt('https://settings.invalid', 'none').desk, { verifier });
  const { manifest } = sketch;
  sketch.close();
  /** How long POB may take to answer the check made while Clew waits for the settings to be applied. */
  const CHECK_MS = 6000;
  connector = withSettings({
    secret: env.CLEW_CONNECTOR_SECRET,
    verify: verifier,
    declared: pob.settings,
    manifest,
    source: 'IT-servicedesken',
    log: warn,
    async apply(values) {
      const url = pob.url ?? pobAddress(values['pob.url'] ?? '', pob.insecureHosts);
      if (!url)
        return {
          problems: [
            { key: 'pob.url', message: 'Ange en fullständig adress som börjar med https://, utan användarnamn.' },
          ],
        };
      const { api, desk } = pobAt(url, pob.authorization ?? 'POBApi ' + values['pob.key']);
      // POB is asked once, as at a start with the values in the environment. A key it refuses is a reason to refuse the
      // settings; a POB that does not answer is not, since the values may be right and POB down: they are applied, and
      // the administrator is told. The names of the settings are the only thing said about them.
      const problems = [];
      const asked = api.check().then(
        () => 'answered',
        error =>
          error instanceof CredentialRefused
            ? 'refused'
            : (/^POB answered (\d+)\./.exec(error?.message)?.[1] ?? 'silent'),
      );
      const outcome = await Promise.race([
        asked,
        new Promise(resolve => setTimeout(() => resolve('silent'), CHECK_MS)),
      ]);
      if (outcome === 'refused')
        return {
          problems: [
            pob.authorization
              ? { message: 'POB godtar inte nyckeln som anslutningen är driftsatt med.' }
              : { key: 'pob.key', message: 'POB godtar inte nyckeln.' },
          ],
        };
      if (outcome !== 'answered')
        problems.push({
          ...(pob.url ? {} : { key: 'pob.url' }),
          message:
            outcome === 'silent'
              ? 'POB svarade inte på adressen just nu. Inställningarna gäller; kontrollera adressen om det håller i sig.'
              : `POB svarade med fel ${outcome} på adressen. Inställningarna gäller; kontrollera sökvägen och versionen i adressen.`,
        });
      else if (cases && caseCheck !== 'off') {
        const problem = await Promise.race([
          caseFieldsProblem(api),
          new Promise(resolve => setTimeout(() => resolve(''), CHECK_MS)),
        ]);
        if (problem) {
          warn(problem);
          // `strict` refuses a POB whose cases lack a configured field, as it refuses to start on one.
          if (caseCheck === 'strict')
            return {
              problems: [{ message: 'POB saknar fält som anslutningen är inställd på. Se anslutningens logg.' }],
            };
        }
      }
      return { connector: connectorOver(memoryState(), desk, { verifier }), problems };
    },
  });
  warn(`waiting for settings from Clew: ${pob.settings.map(s => s.key).join(', ')}.`);
}
// http.mjs stands between the port and the connector: a request that cannot be read, or is too large, is answered
// there and never reaches `handle`.
const server = createServer(listener(connector.handle));
server.listen(Number(env.PORT ?? 4054), '0.0.0.0', () =>
  console.log(
    `servicedesk connector listening on :${server.address().port} (${source} source${identity ? ", the person's token checked" : ''})${env.FIXTURE_FAULT ? ` (fault: ${env.FIXTURE_FAULT})` : ''}`,
  ),
);
process.on('SIGTERM', () =>
  server.close(() => {
    connector.close();
    process.exit(0);
  }),
);
