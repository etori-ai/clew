// Serves connector.mjs over HTTP. Environment: PORT (4054), CLEW_CONNECTOR_SECRET, CLEW_URL, and the source
// (config.mjs, README.md): the fixture with its SQLite store by default (FIXTURE_DB, FIXTURE_TODAY, FIXTURE_RESEED,
// FIXTURE_FAULT, FIXTURE_KEY), or POB with SERVICEDESK_SOURCE=pob.
import { createServer } from 'node:http';
import { readConfig } from './config.mjs';
import { createConnector } from './connector.mjs';
import { pobDesk } from './desk.mjs';
import { createPobServices } from './pob.mjs';
import { memoryState, sqliteState } from './state.mjs';

const env = process.env;
const { source, identity, audience, accountClaim, pob, unitAccounts, unitOrganisations } = readConfig(env);
let desk;
if (pob) {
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
  desk = pobDesk({ api, unitAccounts, unitOrganisations, orders: pob.orders });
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
const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > 65536) {
        res.writeHead(413);
        res.end();
        return;
      }
      chunks.push(chunk);
    }
    const response = await connector.handle(
      new Request('http://servicedesk' + req.url, {
        method: req.method,
        headers: req.headers,
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error('servicedesk connector failure:', error?.name);
    res.destroy();
  }
});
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
