// Where BillingPreprocessor is and the client credentials it is called with, when the deployment leaves any of them
// for an administrator to give on Clew's page (D167). The four are the gateway's: the API's address, the address a
// token is fetched from, and the client id and secret of the connector's own application there. Each one the
// environment states is the deployment's and is not declared; the rest are settings, handed over by Clew and kept in
// this process's memory alone. settings.mjs serves the route; this file says what the values mean.
import { NoToken, createBillingPreprocessor, gatewayAddress } from './billingpreprocessor.mjs';
import { SourceUnavailable } from './records.mjs';

const URL_KEY = 'billing.url';
const TOKEN_URL_KEY = 'billing.tokenUrl';
const CLIENT_ID_KEY = 'billing.clientId';
const CLIENT_SECRET_KEY = 'billing.clientSecret';
/** A client id as it goes in the Basic credentials of the token call: no blank and no colon. */
const CLIENT_ID_PATTERN = /^[^\s:]{1,200}$/;
/** Stand-ins for what is not given yet, so that everything else is checked when the connector starts. Never called. */
const NOT_GIVEN = { url: 'https://settings.invalid/api', tokenUrl: 'https://settings.invalid/token', text: 'none' };

/**
 * What is left for an administrator to fill in: each of the four that `given` (the environment's values) lacks. A
 * deployment that states all four declares nothing, and works as it did before there were settings.
 */
export function gatewaySettings(given = {}) {
  return [
    ...(given.url
      ? []
      : [
          {
            key: URL_KEY,
            kind: 'url',
            label: 'BillingPreprocessors adress',
            description:
              'Adressen till BillingPreprocessor i API-gatewayen, med version, till exempel https://api.example.se/billingpreprocessor/4.5.',
            required: true,
          },
        ]),
    ...(given.tokenUrl
      ? []
      : [
          {
            key: TOKEN_URL_KEY,
            kind: 'url',
            label: 'Gatewayens tokenadress',
            description: 'Adressen där API-gatewayen lämnar ut en token, till exempel https://api.example.se/token.',
            required: true,
          },
        ]),
    ...(given.clientId
      ? []
      : [
          {
            key: CLIENT_ID_KEY,
            kind: 'text',
            label: 'Klient-id (Consumer Key)',
            description:
              'Från anslutningens egen applikation i API-gatewayen, som bara prenumererar på BillingPreprocessor. Dela inte applikation med ett annat system.',
            required: true,
          },
        ]),
    ...(given.clientSecret
      ? []
      : [
          {
            key: CLIENT_SECRET_KEY,
            kind: 'secret',
            label: 'Klienthemlighet (Consumer Secret)',
            description: 'Hemligheten som hör till klient-id:t.',
            required: true,
            // Sent to the token address and nowhere else: at another host Clew forgets it and asks again.
            ...(given.tokenUrl ? {} : { belongsTo: TOKEN_URL_KEY }),
          },
        ]),
  ];
}

/** `promise`, or `fallback` when it has not settled within `ms`. */
function within(promise, ms, fallback) {
  let timer;
  const late = new Promise(resolve => {
    timer = setTimeout(() => resolve(fallback), ms);
  });
  return Promise.race([promise, late]).finally(() => clearTimeout(timer));
}

/**
 * The billing record source over the gateway, with what an administrator may still have to give.
 *
 * given: `{ url, tokenUrl, clientId, clientSecret }` as the environment states them, each possibly undefined.
 * municipalityId, category: the deployment's alone (they say whose records are read, so they are never settings).
 * Throws, naming the variable, on anything the environment states wrongly.
 *
 * Answers `declared` (the manifest's `settings`, empty when the deployment states everything), `source` (the port the
 * connector reads through: it answers from the adapter applied last, so the connector and the operations it remembers
 * live through a change of settings) and `apply(values)`, which resolves to `{ applied: true, problems }` with what
 * could not be checked, or `{ problems }` with why the values are refused. A message is Swedish, for the
 * administrator, and never carries a value.
 *
 * The secret and the token it buys are kept to one host. The secret goes to the token address and the token to the
 * API's address, so the two must share a host whenever either is a setting: moving them means moving the token
 * address, at which Clew forgets the secret (`belongsTo`). And a secret the deployment states is sent only to a token
 * address the deployment states. A gateway with the two on different hosts has both stated in the deployment.
 */
export function overGateway({ given = {}, municipalityId, category, fetch, now, timeoutMs, checkMs = 6000 } = {}) {
  if (given.clientSecret && !given.tokenUrl)
    throw new Error(
      'BILLING_CLIENT_SECRET is set without BILLING_TOKEN_URL: a secret the deployment states is sent only to a token address it states.',
    );
  const declared = gatewaySettings(given);
  const adapter = ({ url, tokenUrl, clientId, clientSecret }) =>
    createBillingPreprocessor({
      url,
      tokenUrl,
      clientId,
      clientSecret,
      municipalityId,
      category,
      ...(fetch ? { fetch } : {}),
      ...(now ? { now } : {}),
      ...(timeoutMs ? { timeoutMs } : {}),
    });
  // Everything the environment states is checked here, when the connector starts, whether or not the rest is given.
  const first = adapter({
    url: given.url ?? NOT_GIVEN.url,
    tokenUrl: given.tokenUrl ?? NOT_GIVEN.tokenUrl,
    clientId: given.clientId ?? NOT_GIVEN.text,
    clientSecret: given.clientSecret ?? NOT_GIVEN.text,
  });
  const sameHost = (a, b) => new URL(a).host === new URL(b).host;

  let current = declared.length ? undefined : first;
  const held = () => {
    if (!current)
      throw Object.assign(new SourceUnavailable('The gateway settings have not been applied.'), { sent: false });
    return current;
  };
  const source = {
    list: async userName => held().list(userName),
    get: async (userName, id) => held().get(userName, id),
    put: async (userName, record) => held().put(userName, record),
  };

  async function apply(values) {
    const problems = [];
    const addressOf = (stated, key) => {
      if (stated) return stated;
      if (gatewayAddress(values[key] ?? '')) return values[key];
      problems.push({
        key,
        message: 'Ange en fullständig adress som börjar med https://, utan användarnamn och utan frågetecken.',
      });
      return undefined;
    };
    const url = addressOf(given.url, URL_KEY);
    const tokenUrl = addressOf(given.tokenUrl, TOKEN_URL_KEY);
    const clientId = given.clientId ?? values[CLIENT_ID_KEY] ?? '';
    if (!given.clientId && !CLIENT_ID_PATTERN.test(clientId))
      problems.push({ key: CLIENT_ID_KEY, message: 'Klient-id:t får inte innehålla blanksteg eller kolon.' });
    if (problems.length) return { problems };
    if ((!given.url || !given.tokenUrl) && !sameHost(url, tokenUrl))
      return {
        problems: [
          {
            key: given.url ? TOKEN_URL_KEY : URL_KEY,
            message:
              'Adressen till BillingPreprocessor och tokenadressen ska ha samma värdnamn. Har gatewayen dem på olika värdnamn anges båda i anslutningens driftsättning.',
          },
        ],
      };
    const next = adapter({ url, tokenUrl, clientId, clientSecret: given.clientSecret ?? values[CLIENT_SECRET_KEY] });
    // The gateway is asked for a token once. What it says about the values is a reason to refuse them: credentials it
    // does not take, an application that may not fetch a token this way, an address that answers without a token. A
    // gateway that does not answer, or answers with an error of its own, is not, since the values may be right and
    // the gateway down: they are applied, and the administrator is told. BillingPreprocessor's own address is first
    // tried when a person's records are read.
    const outcome = await within(
      next.check().then(
        () => ({ reason: 'answered' }),
        error => (error instanceof NoToken ? { reason: error.reason, status: error.status } : { reason: 'silent' }),
      ),
      checkMs,
      { reason: 'silent' },
    );
    const at = (stated, key) => (stated ? {} : { key });
    if (outcome.reason === 'credentials') {
      const key = !given.clientSecret ? CLIENT_SECRET_KEY : !given.clientId ? CLIENT_ID_KEY : undefined;
      return {
        problems: [
          key
            ? { key, message: 'Gatewayen godtar inte klient-id:t och hemligheten.' }
            : { message: 'Gatewayen godtar inte klientuppgifterna som anslutningen är driftsatt med.' },
        ],
      };
    }
    if (outcome.reason === 'grant')
      return {
        problems: [
          {
            ...at(given.clientId, CLIENT_ID_KEY),
            message:
              'Gatewayen låter inte applikationen hämta en token med klientuppgifter. Slå på Client Credentials för applikationen i gatewayen.',
          },
        ],
      };
    if (outcome.reason === 'no-token')
      return {
        problems: [
          {
            ...at(given.tokenUrl, TOKEN_URL_KEY),
            message: given.tokenUrl
              ? 'Tokenadressen som anslutningen är driftsatt med svarar, men inte med en token.'
              : 'Adressen svarar, men inte med en token. Kontrollera att det är gatewayens tokenadress.',
          },
        ],
      };
    if (outcome.reason !== 'answered')
      problems.push({
        ...at(given.tokenUrl, TOKEN_URL_KEY),
        message:
          outcome.reason === 'silent'
            ? 'Gatewayen svarade inte på tokenadressen just nu. Inställningarna gäller; kontrollera adressen om det håller i sig.'
            : `Gatewayen svarade med status ${outcome.status} på tokenadressen. Inställningarna gäller; kontrollera adressen.`,
      });
    current = next;
    return { applied: true, problems };
  }

  return { declared, source, apply };
}
