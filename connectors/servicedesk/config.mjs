// Reads and checks the connector's configuration. Every error names its variable, so a wrong setting is found when the
// connector starts and not when a person opens a page. README.md has the full table.
import { readFileSync } from 'node:fs';
import { STATUS_KINDS } from './cases.mjs';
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
 * `{ source, identity?, audience, accountClaim, pob?, cases?, caseCheck? }`. The check of the person's own token (`identity`) is required
 * with a source that takes one credential (D151 item 3) and may be turned on for the fixture, so the development stack
 * can run the path a real desk uses.
 */
export function readConfig(env = process.env) {
  const source = env.SERVICEDESK_SOURCE || 'fixture';
  if (!SOURCES.includes(source))
    throw new Error(`Unknown SERVICEDESK_SOURCE "${source}". Known: ${SOURCES.join(', ')}.`);
  // The made-up desk is the default source, so an address or a credential of POB's without the source named would
  // start it where an operator meant POB, and people would read made-up records as theirs.
  if (source === 'fixture')
    for (const name of ['POB_URL', 'POB_AUTHORIZATION', 'POB_API_KEY', 'POB_API_KEY_FILE'])
      if (env[name]) throw new Error(`${name} is set, but the source is the fixture: set SERVICEDESK_SOURCE=pob.`);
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
    ...(source === 'pob' ? readPobSource(env, insecureHosts) : {}),
  };
}

/** Everything the POB source is configured with. How a fault is written as a case is the adapter's (`pob.fault`). */
function readPobSource(env, insecureHosts) {
  const pob = readPob(env, insecureHosts);
  const { cases, caseCheck, faultCase, places } = readCases(env);
  // What a reported fault becomes reads as the installation's own word for the type, where it has one.
  if (cases?.fault && pob.typeLabels[cases.fault.caseType])
    cases.fault.typeLabel = pob.typeLabels[cases.fault.caseType];
  return {
    pob: { ...pob, ...(faultCase ? { fault: faultCase } : {}) },
    ...(cases ? { cases, caseCheck } : {}),
    ...(places ? { places } : {}),
    unitAccounts: readUnitAccounts(env),
    unitOrganisations: readUnitOrganisations(env),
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

const jsonOf = (env, name) => {
  if (!env[name]) return undefined;
  try {
    return JSON.parse(env[name]);
  } catch {
    throw new Error(`${name} must be valid JSON.`);
  }
};
/** What only says something about how cases are read: set without `POB_CASE_TYPES`, each is a mistake. */
const CASE_SETTINGS = [
  'POB_STATUS_KINDS',
  'POB_PROBLEM_MEMO',
  'POB_CASE_LINK',
  'POB_STATUS_LABELS',
  'POB_TYPE_LABELS',
  'POB_CASE_LIMIT',
  'POB_FAULT_TYPE',
  'POB_COMMENTS',
];
/** What only says how a reported fault is written as a case: set without `POB_FAULT_TYPE`, each is a mistake. */
const FAULT_SETTINGS = [
  'POB_FAULT_CATEGORY',
  'POB_FAULT_GROUP',
  'POB_FAULT_FIELDS',
  'POB_FAULT_REFERENCE_FIELD',
  'POB_FAULT_PLACE_FIELD',
  'POB_FAULT_COMPUTER_FIELD',
  'POB_PLACES',
];
const CASE_FIELD = /^[A-Za-z0-9_.]{1,80}$/;
/** A name of POB's as an installation writes it: a type, a category or a group, which may have spaces in it. */
const POB_NAME = /^[^\p{Cc}]{1,200}$/u;
/**
 * A fault report sent to POB as a case (D151 item 8): on when the installation says which type of case a reported
 * fault is (`POB_FAULT_TYPE`), since which type, category, group and priority it gets are the desk's to say and there
 * is nothing to default to. The type is one of the types Clew reads, so the person finds what they reported among
 * their requests. Answers `{ fault, faultCase, places? }`: what the rule files a fault as, the
 * adapter's part of it, and whether its place is searched among POB's places.
 */
function readFault(env, caseTypes) {
  const caseType = env.POB_FAULT_TYPE;
  if (!caseType) {
    for (const name of FAULT_SETTINGS) if (env[name]) throw new Error(`${name} is set without POB_FAULT_TYPE.`);
    return {};
  }
  if (!caseTypes.includes(caseType))
    throw new Error('POB_FAULT_TYPE must be one of POB_CASE_TYPES: a person reads what they reported there.');
  const named = name => {
    const value = env[name] || undefined;
    if (value !== undefined && !POB_NAME.test(value))
      throw new Error(`${name} must be a name of at most 200 characters.`);
    return value;
  };
  const category = named('POB_FAULT_CATEGORY');
  const groupId = named('POB_FAULT_GROUP');
  const fields = jsonOf(env, 'POB_FAULT_FIELDS') ?? {};
  if (
    !fields ||
    typeof fields !== 'object' ||
    Array.isArray(fields) ||
    !Object.entries(fields).every(([key, value]) => CASE_FIELD.test(key) && typeof value === 'string' && value)
  )
    throw new Error('POB_FAULT_FIELDS must be a JSON object of case fields, each with a text value.');
  const fieldOf = name => {
    const field = env[name] || undefined;
    if (field !== undefined && !CASE_FIELD.test(field)) throw new Error(`${name} must be a field name.`);
    return field;
  };
  const referenceField = fieldOf('POB_FAULT_REFERENCE_FIELD');
  // The case's own fields for the place and the computer, which are written only where the installation names them.
  const placeField = fieldOf('POB_FAULT_PLACE_FIELD');
  const computerField = fieldOf('POB_FAULT_COMPUTER_FIELD');
  // Whether the place is searched among POB's places (D163). Every place is then found by anyone who may report a fault.
  const places = env.POB_PLACES || 'off';
  if (!['on', 'off'].includes(places)) throw new Error('POB_PLACES must be on or off.');
  // A place is written by its id in POB, which is known only from the list of places.
  if (placeField && places !== 'on') throw new Error('POB_FAULT_PLACE_FIELD needs POB_PLACES=on.');
  return {
    ...(places === 'on' ? { places: true } : {}),
    fault: { caseType, ...(category ? { category } : {}), ...(groupId ? { groupId } : {}) },
    faultCase: {
      fields,
      ...(referenceField ? { referenceField } : {}),
      ...(placeField ? { placeField } : {}),
      ...(computerField ? { computerField } : {}),
    },
  };
}
/**
 * The errands a person handles and what a person reported, read from POB's cases (cases.mjs): on when the installation
 * says which case types Clew may read (`POB_CASE_TYPES`), since a POB holds other kinds of cases too and there is
 * nothing to default to. What each status means is the installation's own as well (`POB_STATUS_KINDS`), and required
 * with it. Answers `{ cases, caseCheck }` (and `faultCase`, the adapter's part of a fault report that is switched on),
 * or nothing when cases are not read.
 */
function readCases(env) {
  // The former connector's switch said nothing about what a fault becomes at the desk, which is what turns it on now.
  if ((env.POB_WRITES || '').trim())
    throw new Error('POB_WRITES is not read: a fault report is switched on with POB_FAULT_TYPE.');
  if (!env.POB_CASE_TYPES) {
    for (const name of [...CASE_SETTINGS, ...FAULT_SETTINGS])
      if (env[name]) throw new Error(`${name} is set without POB_CASE_TYPES.`);
    return {};
  }
  const caseTypes = jsonOf(env, 'POB_CASE_TYPES');
  if (!Array.isArray(caseTypes) || !caseTypes.length || !caseTypes.every(t => typeof t === 'string' && t))
    throw new Error('POB_CASE_TYPES must be a JSON array of case types, at least one.');
  const statusKinds = jsonOf(env, 'POB_STATUS_KINDS');
  if (!statusKinds)
    throw new Error('POB_STATUS_KINDS is required with POB_CASE_TYPES: what each status of a case means.');
  if (typeof statusKinds !== 'object' || Array.isArray(statusKinds))
    throw new Error('POB_STATUS_KINDS must be a JSON object.');
  for (const [status, kind] of Object.entries(statusKinds))
    if (!STATUS_KINDS.includes(kind))
      throw new Error(
        `POB_STATUS_KINDS: "${status}" has the unknown kind "${kind}". Known: ${STATUS_KINDS.join(', ')}.`,
      );
  const problemMemo = env.POB_PROBLEM_MEMO || 'Problem';
  if (!/^[A-Za-z0-9_.]{1,80}$/.test(problemMemo)) throw new Error('POB_PROBLEM_MEMO must be a memo type.');
  const caseLink = env.POB_CASE_LINK || undefined;
  if (caseLink && !/\{(id|number)\}/.test(caseLink)) throw new Error('POB_CASE_LINK must have {id} or {number} in it.');
  const caseCheck = env.POB_START_CHECK || 'warn';
  if (!['strict', 'warn', 'off'].includes(caseCheck)) throw new Error('POB_START_CHECK must be strict, warn or off.');
  const { fault, faultCase, places } = readFault(env, caseTypes);
  // A person's comment on a case they reported is written into the memo that holds their own text (D137).
  const comments = env.POB_COMMENTS || 'off';
  if (!['on', 'off'].includes(comments)) throw new Error('POB_COMMENTS must be on or off.');
  return {
    cases: {
      statusKinds,
      caseTypes,
      problemMemo,
      ...(caseLink ? { caseLink } : {}),
      ...(fault ? { fault } : {}),
      ...(comments === 'on' ? { comments: true } : {}),
    },
    caseCheck,
    ...(faultCase ? { faultCase } : {}),
    ...(places ? { places } : {}),
  };
}

const ORDER_MODES = ['off', 'dry', 'send'];
/**
 * Whether a manager may order the desk to end services or move them to another cost centre (D151 item 7), and how the
 * order is written as a case in POB. `POB_ORDERS` is `off` (the default: nothing is offered), `dry` (the whole way is
 * walked and nothing is sent to POB; the receipt says so) or `send`. To send, the installation states the case fields:
 * the one that holds Clew's reference and, for each kind of order, the fields that make it that kind of case. An order
 * is one case an agreement; where the installation names them, the case refers to the item the agreement is for
 * (`POB_ORDER_ITEM_FIELD`) and to the place the equipment is fetched from (`POB_ORDER_PLACE_FIELD`).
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
  const itemField = field('POB_ORDER_ITEM_FIELD');
  const placeField = field('POB_ORDER_PLACE_FIELD');
  return {
    orders: mode,
    order: {
      referenceField,
      descriptionField: field('POB_ORDER_DESCRIPTION_FIELD', 'Description'),
      ...(contactField ? { contactField } : {}),
      ...(memoType ? { memoType } : {}),
      ...(itemField ? { itemField } : {}),
      ...(placeField ? { placeField } : {}),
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

/**
 * POB's address as an administrator gave it in Clew (D167), checked as `POB_URL` is: an absolute address, https, or
 * plain http only on a host the deployment allows. The address without a trailing slash, or undefined when it is none
 * of that. Which hosts may be reached over plain http is the deployment's to say, never a setting.
 */
export function pobAddress(value, insecureHosts) {
  let at;
  try {
    at = new URL(value);
  } catch {
    return undefined;
  }
  if (at.username || at.password || at.hash) return undefined;
  if (at.protocol !== 'https:' && !(at.protocol === 'http:' && insecureHosts.includes(at.hostname))) return undefined;
  return value.replace(/\/+$/, '');
}
/**
 * What the POB source leaves for an administrator to fill in on Clew's page (D167): its address and its API key, each
 * only when the environment does not give it. A deployment that states both declares nothing, and works as before.
 */
function pobSettings(url, authorization) {
  return [
    ...(url
      ? []
      : [
          {
            key: 'pob.url',
            kind: 'url',
            label: 'POB:s adress',
            description:
              'Adressen till POB:s API med installationens sökväg och version, till exempel https://pob.example.se/api/v23.',
            required: true,
          },
        ]),
    ...(authorization
      ? []
      : [
          {
            key: 'pob.key',
            kind: 'secret',
            label: 'POB:s API-nyckel',
            description: 'Nyckeln som anslutningen anropar POB med.',
            required: true,
            // Given for that address: at another host Clew forgets it and asks again.
            ...(url ? {} : { belongsTo: 'pob.url' }),
          },
        ]),
  ];
}

/**
 * The settings of the POB source. The credential is read here and goes nowhere but the adapter. The address and the
 * credential may be left out: the connector then declares them as settings and waits for Clew to hand them over (D167).
 */
function readPob(env, insecureHosts) {
  const url = env.POB_URL ? address(env, 'POB_URL') : undefined;
  if (url && !plainHttpAllowed(url, insecureHosts))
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
    if (key) authorization = 'POBApi ' + key;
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

  // How cases are read (cases.mjs): the most one question may answer with, what a person reads for a status value,
  // and the zone POB writes a time without a zone in.
  const caseLimit = Number(env.POB_CASE_LIMIT ?? 500);
  if (!Number.isInteger(caseLimit) || caseLimit < 1 || caseLimit > 5000)
    throw new Error('POB_CASE_LIMIT must be a whole number from 1 to 5000.');
  const labels = name => {
    const table = jsonOf(env, name) ?? {};
    if (
      !table ||
      typeof table !== 'object' ||
      Array.isArray(table) ||
      !Object.values(table).every(v => typeof v === 'string')
    )
      throw new Error(`${name} must be a JSON object of strings.`);
    return table;
  };
  const statusLabels = labels('POB_STATUS_LABELS');
  // What a person reads for a case type, where the installation has a word of its own for POB's name of it.
  const typeLabels = labels('POB_TYPE_LABELS');
  const timeZone = env.POB_TIMEZONE || 'Europe/Stockholm';
  try {
    new Intl.DateTimeFormat('en', { timeZone });
  } catch {
    throw new Error('POB_TIMEZONE is not a time zone.');
  }

  return {
    ...(url ? { url } : {}),
    ...(authorization ? { authorization } : {}),
    settings: pobSettings(url, authorization),
    ...readOrders(env),
    fields: fieldMap(fields ?? {}),
    ...(env.POB_ACCOUNT_DOMAIN ? { accountDomain: env.POB_ACCOUNT_DOMAIN } : {}),
    listLimit,
    unitListLimit,
    caseLimit,
    statusLabels,
    typeLabels,
    timeZone,
    timeoutMs,
    inFlight,
    trace: env.POB_TRACE === 'true',
    insecureHosts,
  };
}
