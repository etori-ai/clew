// Serves connector.mjs over HTTP. Environment (README.md has the full table):
//   PORT (default 4056), CLEW_CONNECTOR_SECRET (shared with Clew), CLEW_URL (where Clew's keys are fetched)
//   BILLING_ADAPTER          "api" (BillingPreprocessor) or "fixture" (made-up records for development)
//   BILLING_SOURCE_LABEL     the system's name as a person reads it (default "Lön och pension")
//   BILLING_CATEGORY         the billing records shown and changed (default "SALARY_AND_PENSION")
//   BILLING_ERRAND_LINK      optional: an https address with {errandNumber} in it, the errand a record comes from
//   BILLING_CUSTOMERS        optional: JSON, customer number to name per type (customers.mjs); the fixture has its own
// For api:
//   BILLING_MUNICIPALITY_ID  the municipality id
//   BILLING_URL              BillingPreprocessor at the gateway, with its version
//   BILLING_TOKEN_URL, BILLING_CLIENT_ID, BILLING_CLIENT_SECRET   the gateway's client credentials
// Any of the last four may be left out: the connector then declares it as a setting and waits for Clew to hand it
// over, given by an administrator on Clew's page (D167, gateway.mjs).
// For fixture:
//   BILLING_FIXTURE_FAULT    "" or "unavailable"
import { createServer } from 'node:http';
import { FIXTURE_CUSTOMERS, createFixtureRecords } from './records.mjs';
import { customersFrom } from './customers.mjs';
import { overGateway } from './gateway.mjs';
import { listener } from './http.mjs';
import { createService } from './service.mjs';
import { keysAddress } from './verification.mjs';

// CLEW_URL is where Clew's public keys are fetched on the first call: one they cannot be fetched from is refused here.
if (!keysAddress(process.env.CLEW_URL))
  throw new Error(
    "CLEW_URL must be Clew's base URL, where its public keys are fetched: https, or plain http only on a host of the " +
      'development stack.',
  );

const env = process.env;
const adapter = (env.BILLING_ADAPTER || '').trim();
if (!adapter) throw new Error('Set BILLING_ADAPTER to "api" for BillingPreprocessor or "fixture" for development.');
if (adapter !== 'fixture' && adapter !== 'api')
  throw new Error(`Unknown BILLING_ADAPTER "${adapter}". Known: fixture, api.`);
if (adapter === 'fixture') {
  const apiSettings = [
    'BILLING_URL',
    'BILLING_TOKEN_URL',
    'BILLING_CLIENT_ID',
    'BILLING_CLIENT_SECRET',
    'BILLING_MUNICIPALITY_ID',
  ];
  const configured = apiSettings.filter(name => env[name]?.trim());
  if (configured.length)
    throw new Error('BILLING_ADAPTER is "fixture" but API settings are present: ' + configured.join(', '));
}
if (adapter === 'api' && env.BILLING_FIXTURE_FAULT)
  throw new Error('BILLING_FIXTURE_FAULT is only available with BILLING_ADAPTER=fixture.');
const category = env.BILLING_CATEGORY || 'SALARY_AND_PENSION';
const fault = env.BILLING_FIXTURE_FAULT || '';
if (!['', 'unavailable'].includes(fault)) throw new Error('BILLING_FIXTURE_FAULT must be empty or "unavailable".');

const stated = name => env[name]?.trim() || undefined;
// The gateway's address and client credentials: what the environment states, and the rest left for an administrator.
const gateway =
  adapter === 'api'
    ? overGateway({
        given: {
          url: stated('BILLING_URL'),
          tokenUrl: stated('BILLING_TOKEN_URL'),
          clientId: stated('BILLING_CLIENT_ID'),
          clientSecret: stated('BILLING_CLIENT_SECRET'),
        },
        municipalityId: env.BILLING_MUNICIPALITY_ID,
        category,
      })
    : undefined;
const source =
  gateway?.source ?? createFixtureRecords({ category, today: () => new Date().toISOString().slice(0, 10), fault });
const waits = !!gateway?.declared.length;

// One line per decision and per scan that failed: what happened, never a record's text or a person's name.
const log = entry => console.log(JSON.stringify({ connector: 'billing', ...entry }));

// With settings left to give, the connector listens and answers 428 until Clew has handed them over (service.mjs).
const { handle } = createService({
  secret: env.CLEW_CONNECTOR_SECRET,
  clewUrl: env.CLEW_URL,
  source,
  sourceLabel: env.BILLING_SOURCE_LABEL || undefined,
  errandLink: env.BILLING_ERRAND_LINK || undefined,
  customers: env.BILLING_CUSTOMERS || adapter === 'api' ? customersFrom(env.BILLING_CUSTOMERS) : FIXTURE_CUSTOMERS,
  log,
  ...(gateway ? { settings: gateway } : {}),
});

/**
 * For trying the fixture by hand, and nowhere else: `POST /fixture/reset` puts the made-up records back as they were,
 * and `POST /fixture/transfer` sends the attested ones on, as the monthly transfer to the economy system does.
 */
async function serve(request) {
  const { pathname } = new URL(request.url);
  if (adapter !== 'fixture' || request.method !== 'POST' || !pathname.startsWith('/fixture/')) return handle(request);
  if (pathname === '/fixture/reset') source.reset();
  else if (pathname === '/fixture/transfer') source.transfer();
  else return new Response('Unknown fixture action.\n', { status: 404 });
  return new Response('Done.\n');
}

const port = Number(env.PORT ?? 4056);
createServer(listener(serve)).listen(port, () => {
  console.log(`billing connector listening on :${port} (${adapter} adapter, ${category})`);
  // Said as a warning: a deployment that meant to state everything, and lost a variable, starts and waits like this
  // where it once refused to start.
  if (waits)
    console.warn(
      `billing connector: ${gateway.declared.map(s => s.key).join(', ')} not stated in the environment; ` +
        'answering nobody until an administrator has given them in Clew.',
    );
});
