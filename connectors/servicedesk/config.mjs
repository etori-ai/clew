// Reads and checks the connector's configuration. Every error names its variable, so a wrong setting is found when the
// connector starts and not when a person opens a page. README.md has the full table.
import { readFileSync } from 'node:fs';
import { DEFAULT_AUDIENCE } from './manifest.mjs';
import { fieldMap } from './pob.mjs';

const SOURCES = ['fixture', 'pob'];

function address(env, name) {
  try {
    return new URL(env[name]).toString();
  } catch {
    throw new Error(`${name} must be an address.`);
  }
}
const hosts = text =>
  (text || 'localhost,127.0.0.1')
    .split(',')
    .map(host => host.trim())
    .filter(Boolean);
const plainHttpAllowed = (url, insecureHosts) => {
  const at = new URL(url);
  return at.protocol === 'https:' || (at.protocol === 'http:' && insecureHosts.includes(at.hostname));
};

/**
 * `{ source, identity?, audience, accountClaim, pob? }`. The check of the person's own token (`identity`) is required
 * with a source that takes one credential (D151 item 3) and may be turned on for the fixture, so the development stack
 * can run the path a real desk uses.
 */
export function readConfig(env = process.env) {
  const source = env.SERVICEDESK_SOURCE || 'fixture';
  if (!SOURCES.includes(source))
    throw new Error(`Unknown SERVICEDESK_SOURCE "${source}". Known: ${SOURCES.join(', ')}.`);
  const insecureHosts = hosts(env.SERVICEDESK_INSECURE_HTTP_HOSTS);

  const audience = env.SERVICEDESK_AUDIENCE || DEFAULT_AUDIENCE;
  if (!/^[A-Za-z0-9][A-Za-z0-9._:/-]{0,199}$/.test(audience))
    throw new Error('SERVICEDESK_AUDIENCE is not a valid audience.');
  const accountClaim = env.SERVICEDESK_ACCOUNT_CLAIM || 'preferred_username';
  if (!/^[A-Za-z0-9_.:-]{1,80}$/.test(accountClaim)) throw new Error('SERVICEDESK_ACCOUNT_CLAIM is not a claim name.');

  let identity;
  if (env.SERVICEDESK_IDP_ISSUER || env.SERVICEDESK_IDP_JWKS_URL || source !== 'fixture') {
    if (!env.SERVICEDESK_IDP_ISSUER)
      throw new Error(
        `SERVICEDESK_IDP_ISSUER is required${source === 'fixture' ? ' with SERVICEDESK_IDP_JWKS_URL' : ` with the ${source} source`}.`,
      );
    if (!env.SERVICEDESK_IDP_JWKS_URL)
      throw new Error('SERVICEDESK_IDP_JWKS_URL is required with SERVICEDESK_IDP_ISSUER.');
    const jwksUrl = address(env, 'SERVICEDESK_IDP_JWKS_URL');
    if (!plainHttpAllowed(jwksUrl, insecureHosts))
      throw new Error(
        'SERVICEDESK_IDP_JWKS_URL must be https, or its host listed in SERVICEDESK_INSECURE_HTTP_HOSTS for development.',
      );
    identity = { issuer: env.SERVICEDESK_IDP_ISSUER, jwksUrl, insecureHosts };
  }

  return {
    source,
    identity,
    audience,
    accountClaim,
    ...(source === 'pob'
      ? {
          pob: readPob(env, insecureHosts),
          unitAccounts: readUnitAccounts(env),
          unitOrganisations: readUnitOrganisations(env),
        }
      : {}),
  };
}

/**
 * A unit's id to the responsibility numbers of its cost centres, from `SERVICEDESK_UNIT_ACCOUNTS` (JSON) or the file
 * `SERVICEDESK_UNIT_ACCOUNTS_FILE`. The installation's to state (D151 item 5): without it no unit's costs are read.
 */
function readUnitAccounts(env) {
  let text = env.SERVICEDESK_UNIT_ACCOUNTS;
  if (!text && env.SERVICEDESK_UNIT_ACCOUNTS_FILE) {
    try {
      text = readFileSync(env.SERVICEDESK_UNIT_ACCOUNTS_FILE, 'utf8');
    } catch {
      throw new Error('SERVICEDESK_UNIT_ACCOUNTS_FILE could not be read.');
    }
  }
  if (!text) return {};
  let table;
  try {
    table = JSON.parse(text);
  } catch {
    throw new Error('SERVICEDESK_UNIT_ACCOUNTS must be valid JSON.');
  }
  if (!table || typeof table !== 'object' || Array.isArray(table))
    throw new Error('SERVICEDESK_UNIT_ACCOUNTS must be a JSON object of unit ids, each with a list of cost centres.');
  for (const [unit, accounts] of Object.entries(table))
    if (!Array.isArray(accounts) || !accounts.every(a => typeof a === 'string' && /^[0-9]{1,20}$/.test(a)))
      throw new Error(`SERVICEDESK_UNIT_ACCOUNTS: "${unit}" must have a list of cost centres, digits only.`);
  return table;
}

const ORDER_MODES = ['off', 'dry', 'send'];
const CASE_FIELD = /^[A-Za-z0-9_.]{1,80}$/;
/**
 * Whether a manager may order the desk to end services or move them to another cost centre (D151 item 7), and how the
 * order is written as a case in POB. `POB_ORDERS` is `off` (the default: nothing is offered), `dry` (the whole way is
 * walked and nothing is sent to POB; the receipt says so) or `send`. To send, the installation states the case fields:
 * the one that holds Clew's reference and, for each kind of order, the fields that make it that kind of case.
 */
function readOrders(env) {
  const mode = env.POB_ORDERS || 'off';
  if (!ORDER_MODES.includes(mode)) throw new Error(`POB_ORDERS must be one of ${ORDER_MODES.join(', ')}.`);
  if (mode !== 'send') return { orders: mode };
  const field = (name, fallback) => {
    const value = env[name] || fallback;
    if (value !== undefined && !CASE_FIELD.test(value)) throw new Error(`${name} must be a field name.`);
    return value;
  };
  const caseFields = name => {
    let table;
    try {
      table = JSON.parse(env[name] ?? '');
    } catch {
      throw new Error(`${name} is required with POB_ORDERS=send: a JSON object of case fields and their values.`);
    }
    const entries = table && typeof table === 'object' && !Array.isArray(table) ? Object.entries(table) : [];
    if (!entries.length || !entries.every(([key, value]) => CASE_FIELD.test(key) && typeof value === 'string' && value))
      throw new Error(`${name} must be a JSON object of case fields, each with a text value.`);
    return table;
  };
  const referenceField = field('POB_ORDER_REFERENCE_FIELD');
  if (!referenceField) throw new Error('POB_ORDER_REFERENCE_FIELD is required with POB_ORDERS=send.');
  const contactField = field('POB_ORDER_CONTACT_FIELD');
  const memoType = field('POB_ORDER_MEMO_TYPE');
  return {
    orders: mode,
    order: {
      referenceField,
      descriptionField: field('POB_ORDER_DESCRIPTION_FIELD', 'Description'),
      ...(contactField ? { contactField } : {}),
      ...(memoType ? { memoType } : {}),
      end: caseFields('POB_ORDER_END'),
      move: caseFields('POB_ORDER_MOVE'),
    },
  };
}

/**
 * A unit's id to the numbers of the organisations POB has its people in, from `SERVICEDESK_UNIT_ORGANISATIONS` (JSON)
 * or the file `SERVICEDESK_UNIT_ORGANISATIONS_FILE`. With it the connector can tell a person who belongs to another
 * unit and whose services the unit still pays for (D151 item 7); without it nobody is marked.
 */
function readUnitOrganisations(env) {
  let text = env.SERVICEDESK_UNIT_ORGANISATIONS;
  if (!text && env.SERVICEDESK_UNIT_ORGANISATIONS_FILE) {
    try {
      text = readFileSync(env.SERVICEDESK_UNIT_ORGANISATIONS_FILE, 'utf8');
    } catch {
      throw new Error('SERVICEDESK_UNIT_ORGANISATIONS_FILE could not be read.');
    }
  }
  if (!text) return {};
  let table;
  try {
    table = JSON.parse(text);
  } catch {
    throw new Error('SERVICEDESK_UNIT_ORGANISATIONS must be valid JSON.');
  }
  if (!table || typeof table !== 'object' || Array.isArray(table))
    throw new Error(
      'SERVICEDESK_UNIT_ORGANISATIONS must be a JSON object of unit ids, each with a list of organisations.',
    );
  for (const [unit, organisations] of Object.entries(table))
    if (
      !Array.isArray(organisations) ||
      !organisations.every(o => typeof o === 'string' && /^[A-Za-z0-9._-]{1,60}$/.test(o))
    )
      throw new Error(`SERVICEDESK_UNIT_ORGANISATIONS: "${unit}" must have a list of organisation numbers.`);
  return table;
}

/** The settings of the POB source. The credential is read here and goes nowhere but the adapter. */
function readPob(env, insecureHosts) {
  if (!env.POB_URL) throw new Error('POB_URL is required with the pob source.');
  const url = address(env, 'POB_URL');
  if (!plainHttpAllowed(url, insecureHosts))
    throw new Error('POB_URL must be https, or its host listed in SERVICEDESK_INSECURE_HTTP_HOSTS for development.');

  // Either the whole header value, or the API key alone, which POB takes as `POBApi <key>`; the key may be in a file.
  let authorization = env.POB_AUTHORIZATION || undefined;
  if (!authorization) {
    let key = env.POB_API_KEY;
    if (!key && env.POB_API_KEY_FILE) {
      try {
        key = readFileSync(env.POB_API_KEY_FILE, 'utf8').trim();
      } catch {
        throw new Error('POB_API_KEY_FILE could not be read.');
      }
    }
    if (!key) throw new Error('A credential for POB is required: POB_AUTHORIZATION, POB_API_KEY or POB_API_KEY_FILE.');
    authorization = 'POBApi ' + key;
  }

  let fields;
  if (env.POB_FIELDS) {
    try {
      fields = JSON.parse(env.POB_FIELDS);
    } catch {
      throw new Error('POB_FIELDS must be valid JSON.');
    }
  }
  const unitListLimit = Number(env.POB_UNIT_LIST_LIMIT ?? 700);
  if (!Number.isInteger(unitListLimit) || unitListLimit < 1 || unitListLimit > 5000)
    throw new Error('POB_UNIT_LIST_LIMIT must be a whole number from 1 to 5000.');
  const listLimit = Number(env.POB_LIST_LIMIT ?? 200);
  if (!Number.isInteger(listLimit) || listLimit < 1 || listLimit > 5000)
    throw new Error('POB_LIST_LIMIT must be a whole number from 1 to 5000.');
  const timeoutMs = Number(env.POB_TIMEOUT_MS ?? 15_000);
  if (!Number.isInteger(timeoutMs) || timeoutMs < 1000 || timeoutMs > 120_000)
    throw new Error('POB_TIMEOUT_MS must be a whole number from 1000 to 120000.');

  const inFlight = Number(env.POB_IN_FLIGHT ?? 1);
  if (!Number.isInteger(inFlight) || inFlight < 1 || inFlight > 16)
    throw new Error('POB_IN_FLIGHT must be a whole number from 1 to 16.');

  return {
    url,
    authorization,
    ...readOrders(env),
    fields: fieldMap(fields ?? {}),
    ...(env.POB_ACCOUNT_DOMAIN ? { accountDomain: env.POB_ACCOUNT_DOMAIN } : {}),
    listLimit,
    unitListLimit,
    timeoutMs,
    inFlight,
    trace: env.POB_TRACE === 'true',
    insecureHosts,
  };
}
