// Serves connector.mjs over HTTP. Environment: PORT (4054), CLEW_CONNECTOR_SECRET, CLEW_URL, and the source
// (config.mjs, README.md): the fixture with its SQLite store by default (FIXTURE_DB, FIXTURE_TODAY, FIXTURE_RESEED,
// FIXTURE_FAULT, FIXTURE_KEY), or POB with SERVICEDESK_SOURCE=pob: what a person and a unit pay for, and with
// POB_CASE_TYPES the errands a person handles and what they reported.
import { createServer } from 'node:http';
import { readConfig } from './config.mjs';
import { createConnector } from './connector.mjs';
import { pobDesk } from './desk.mjs';
import { listener } from './http.mjs';
import { createPobServices } from './pob.mjs';
import { memoryState, sqliteState } from './state.mjs';
import { keysAddress } from './verification.mjs';

const env = process.env;
const { source, identity, audience, accountClaim, pob, cases, caseCheck, places, unitAccounts, unitOrganisations } =
  readConfig(env);
let desk;
if (pob) {
  // CLEW_URL is where Clew's public keys are fetched on the first call. With a real desk behind the connector, one
  // they cannot be fetched from is refused here and not found as a 401 on every call.
  if (!keysAddress(env.CLEW_URL))
    throw new Error(
      "CLEW_URL must be Clew's base URL, where its public keys are fetched: https, or plain http only on a host of " +
        'the development stack.',
    );
  const api = createPobServices({
    ...pob,
    log: message => console.warn(`${new Date().toISOString()} servicedesk connector: ${message}`),
  });
  // POB is asked once when the connector starts, before anyone opens a page: a wrong address or a refused key is
  // found here, in the log. The connector does not wait for the answer before it listens: a call may take as long as
  // `POB_TIMEOUT_MS`, and a POB that is slow to answer would keep the connector from answering Clew at all.
  api
    .check()
    .catch(() => console.warn('servicedesk connector: POB did not answer the start check, or refused the credential.'));
  // Where cases are read, POB is asked what fields a case has before anyone opens a list: a field name that is wrong
  // for this installation is found here. `strict` refuses to start on it; `warn`, the default while the reads of cases
  // have met no POB, says so.
  if (cases && caseCheck !== 'off') {
    const checked = api.cases.missingFields().then(
      missing => (missing.length ? `POB has no such case fields; set them in POB_FIELDS: ${missing.join(', ')}.` : ''),
      () => 'POB could not be asked for the fields of a case: it did not answer, or it refused the credential.',
    );
    if (caseCheck === 'strict') {
      const problem = await checked;
      if (problem) throw new Error(problem);
    } else checked.then(problem => problem && console.warn('servicedesk connector: ' + problem));
  }
  desk = pobDesk({
    api,
    unitAccounts,
    unitOrganisations,
    orders: pob.orders,
    ...(cases ? { cases } : {}),
    ...(places ? { places } : {}),
  });
}
// The fixture keeps its records in SQLite; a real desk keeps its own, and nothing of it is stored here.
const state = pob ? memoryState() : await sqliteState(env.FIXTURE_DB ?? './servicedesk.sqlite');
const connector = createConnector({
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
});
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
