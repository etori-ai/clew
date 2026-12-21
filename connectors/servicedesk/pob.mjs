// POB as the desk's source (D151): what a person and a unit pay for, and the cases a person handles or reported. The
// only file that knows POB's address, its credential, its paths and its field names. It reads with GET; the one write
// is an order to the desk, a case made with PUT. README.md, "POB as the source", says what has been seen against a
// running POB and what is still assumed: the reads of services have met one, the reads of cases (`cases`, at the end)
// have not.
//
// It is built so that a wrong assumption fails as "the desk does not answer" and never as someone else's services or
// as a list that looks whole:
//   - a person is the one customer record whose account is theirs; two records count as none (D151 item 3);
//   - a list is asked for by that record's id, and every row that comes back is compared with the id again here, so a
//     filter POB ignored or matched loosely cannot make one person another;
//   - one row more than the cap is asked for, so a list that was cut is known to be cut (POB's answer does not say);
//   - a row this file cannot read (no id, no service, a price that is no number) is an outage, not a skipped row.

import { AsyncLocalStorage } from 'node:async_hooks';

/** What the work in hand is to the queue of calls to POB: `background` for work nobody is waiting for. */
const work = new AsyncLocalStorage();

/** The desk did not answer, or answered something this file cannot stand behind. Its text stays in the connector. */
/** How long a POB that did not answer is left alone, at the least: fifteen seconds. */
const STALL_PAUSE = 15_000;
export class SourceUnavailable extends Error {}
/** POB answered 401 or 403: it was reached and does not take the credential. Unavailable to a person, as any outage is. */
export class CredentialRefused extends SourceUnavailable {}
/**
 * A write was sent and POB did not say what became of it: it timed out, the connection broke, or the answer could not
 * be read. The record may have been made all the same, so the caller reads it back before it calls anything failed.
 */
export class OutcomeUnknown extends SourceUnavailable {}
/** More than one of the desk's records carries the person's account: who they are cannot be told. */
export class Ambiguous extends Error {}

/** A value that may stand in a filter sent to POB: an account or an id. POB builds its query from the filter. */
const FILTER_VALUE = /^[A-Za-z0-9._@-]{1,128}$/;
const FIELD_NAME = /^[A-Za-z0-9_.]{1,80}$/;

/**
 * What POB calls what the connector needs. An installation whose POB names a field otherwise sets it in `POB_FIELDS`.
 * `account` is the person's directory account on a customer; the rest are on a service agreement (`/sla`), where
 * `costCentre` is the reference to the cost centre, `period` the service's own label for its price period and
 * `agreementPeriod` the agreement's, used when the service has none. An item's free-text description is never read:
 * it says where the item stands and often names a person.
 */
export const DEFAULT_FIELDS = {
  account: 'DomainUserId',
  customer: 'Customer',
  costCentre: 'Account',
  service: 'ServiceMaster',
  type: 'ServiceType',
  item: 'ConfigurationItem',
  price: 'Price',
  // How many of the service one agreement is for: its price is for one of them (seen 2026-12-04, D166), so what the
  // agreement costs is the price times this.
  quantity: 'Quantity',
  period: 'Virtual.PricePeriodWebLabelFromServiceCalc',
  agreementPeriod: 'PricePeriod',
  start: 'StartDate',
  end: 'ExpirationDate',
  // On the customer record an agreement names: the person's name as POB has it, and POB's own mark of a record that
  // is no longer in use.
  firstName: 'FirstName',
  lastName: 'LastName',
  inactive: 'Virtual.IsLogicallyDeleted',
  // On a customer record: the organisation POB has the person in, a reference with its number and its name. Where
  // the installation says which of them is which unit, it tells a person who belongs to another unit.
  organisation: 'Organization',
  // On an item (`/configurationitem`): what kind of thing it is, the article it is, its serial number, its short
  // designation (a computer's name, a subscription's number) and whether POB says it is shared.
  itemKind: 'CIType',
  itemArticle: 'Item',
  itemSerial: 'SerialNumber',
  itemDesignation: 'OptionalNumber',
  itemShared: 'Virtual.PersonligGemensam',
  // On a case (`/case`), by the names POB's own description of a case gives them (`/entity/Case`): its number, its
  // title, its status, type and category, the handler and the group it is assigned to, the customer record of who
  // reported it, and when it was opened and closed. `caseChanged` is when it last changed, for an installation whose
  // POB has such a field: this description has none, so a case then says when it was opened. `caseSuspendedTo` is the
  // time a parked case is parked to, where POB has one.
  caseNumber: 'Id',
  caseTitle: 'Description',
  caseStatus: 'CaseStatus',
  caseType: 'CaseType',
  caseCategory: 'CaseCategory',
  caseHandler: 'Responsible',
  caseGroup: 'ResponsibleGroup',
  caseCustomer: 'Contact.Customer',
  caseOpened: 'Times.OpenedDate',
  caseClosed: 'Times.ClosedDate',
  caseChanged: '',
  caseSuspendedTo: '',
  // On a place (`/location`): its id, which is its name or, for some, a number; its description; the street and the
  // postcode with the town; and the day it was removed, empty for a place in use.
  placeId: 'Id',
  placeDescription: 'Description',
  placeStreet: 'Addr1',
  placeTown: 'Addr2',
  placeDeleted: 'DeleteDate',
  // On a user (`/user`), a handler: the directory account, and the list of the groups the handler belongs to.
  userAccount: 'DomainUserName',
  userGroups: 'UserGroupList',
};
/** The most places read from POB: more than that is a list that was cut. */
const PLACES_MAX = 10_000;
/** The most cases one decision's orders are read back as: one an agreement, and no person holds more than this. */
const ORDER_CASES_MAX = 200;
/** The fields an installation may leave empty: what they say is then not read. */
const OPTIONAL_FIELDS = ['caseClosed', 'caseChanged', 'caseSuspendedTo', 'userGroups'];
/**
 * POB's own enumeration of periods (`SLM.Periods`, a constant of the product), by number: what a price is for, in
 * Swedish. A number outside it is shown as it stands.
 */
export const PERIODS = {
  0: undefined,
  1: 'timme',
  2: 'styck',
  3: 'dag',
  4: 'vecka',
  5: 'fjorton dagar',
  6: 'månad',
  7: 'kvartal',
  8: 'halvår',
  9: 'år',
  10: '2 år',
  11: '3 år',
  12: undefined,
  13: '4 år',
  14: '5 år',
};

const text = value => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const scalar = value => (typeof value === 'number' && Number.isFinite(value) ? String(value) : text(value));
/** A reference is `{ Type, $id, Data: { Id, … } }` when read. */
const refId = value => (value && typeof value === 'object' ? scalar(value.Data?.Id) : undefined);
const refLabel = value => (value && typeof value === 'object' ? text(value.Data?.Description) : undefined);
/** A reference POB answered that points at no record: the field is there, and its `Data.Id` is empty. */
const emptyRef = value =>
  !!value && typeof value === 'object' && !!value.Data && (value.Data.Id === '' || value.Data.Id === null);
/** An amount as POB writes it: digits with a decimal comma (`"2403,00"`). Undefined for anything else. */
export function amount(value) {
  if (typeof value !== 'string' || !/^-?\d{1,12}(,\d{1,5})?$/.test(value.trim())) return undefined;
  return Math.round(Number(value.trim().replace(',', '.')) * 100) / 100;
}
/** The calendar day of a time as POB writes it (`yyyy-MM-dd HH:mm:ss`, no zone). */
const dayOf = value => (typeof value === 'string' ? /^(\d{4}-\d{2}-\d{2})([ T]|$)/.exec(value)?.[1] : undefined);

/** The fields as configured: the defaults with an installation's own names over them. Throws on a name that is none. */
export function fieldMap(overrides = {}) {
  if (!overrides || typeof overrides !== 'object' || Array.isArray(overrides))
    throw new Error('POB_FIELDS must be a JSON object.');
  const fields = { ...DEFAULT_FIELDS };
  for (const [concept, name] of Object.entries(overrides)) {
    if (!Object.hasOwn(DEFAULT_FIELDS, concept))
      throw new Error(`POB_FIELDS: "${concept}" is not one of ${Object.keys(DEFAULT_FIELDS).join(', ')}.`);
    if (name === '' && OPTIONAL_FIELDS.includes(concept)) fields[concept] = '';
    else if (typeof name !== 'string' || !FIELD_NAME.test(name))
      throw new Error(`POB_FIELDS: "${concept}" must be a field name.`);
    else fields[concept] = name;
  }
  return fields;
}

/**
 * An instant from what POB wrote. A time with a zone is read as it stands; one without is read in `timeZone`, the zone
 * the installation says its POB writes in. Undefined for anything that is not a time.
 */
export function instantIn(value, timeZone) {
  if (typeof value !== 'string') return undefined;
  if (/([zZ]|[+-]\d{2}:?\d{2})$/.test(value))
    return Number.isFinite(Date.parse(value)) ? new Date(Date.parse(value)).toISOString() : undefined;
  const m = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{2}):(\d{2})(?::(\d{2}))?/.exec(value);
  if (!m) return undefined;
  const wall = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +(m[6] ?? 0));
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    hourCycle: 'h23',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  }).formatToParts(new Date(wall));
  const part = type => +parts.find(p => p.type === type).value;
  const shown = Date.UTC(part('year'), part('month') - 1, part('day'), part('hour'), part('minute'), part('second'));
  return new Date(wall - (shown - wall)).toISOString();
}

/**
 * url: POB's API base, with the installation's path and version (`…/api/v23`). authorization: the whole value of the
 * Authorization header. accountDomain: what stands before the backslash in the account POB keeps for a customer
 * (`DOMAIN\account`); with it set, a record under another domain is not the person. listLimit: the most agreements one
 * person's list holds; more than that is a list that was cut. unitListLimit: the same for one cost centre; POB answers
 * about eighty agreements a second, so a larger cap needs a longer `timeoutMs`. timeoutMs: how long one call may take,
 * fifteen seconds unless the installation says otherwise. The slowest of 193 answered calls took seven, and a POB that
 * had not answered by then did not answer in 110 either, so a longer wait only keeps every other call waiting. A page
 * is answered with what there is after twenty seconds: a read it gave up on goes on and is kept, so the page asked
 * again has it. today: the day, for leaving out agreements that have ended. caseLimit: the most cases one question
 * about a person's cases may answer with; more is an answer that was cut. statusLabels: what a person reads for a
 * status value of a case. fault: how a reported fault is written as a case (`fields`, the installation's own case
 * fields with their values, `referenceField`, the field for Clew's reference, and `placeField` and `computerField`, the
 * case's references to a place and to an item, each written only where it is named); without it no fault is filed.
 * order: how an order to the desk is written as a case (`end` and `move`, the installation's own case fields for each
 * kind, `referenceField`, and `itemField` and `placeField`, the case's references to the item an agreement is for and
 * to the place it is fetched from, each written only where it is named); without it no order is sent.
 * typeLabels: what a person reads for a case type, where the installation has a word of its
 * own for POB's name of it; the type itself, which the rule in cases.mjs goes by, stays POB's. timeZone: the zone POB
 * writes a time without a zone in.
 */
export function createPobServices({
  url,
  authorization,
  fields = DEFAULT_FIELDS,
  accountDomain,
  listLimit = 200,
  unitListLimit = 700,
  timeoutMs = 15_000,
  inFlight = 1,
  maxWaiting = 60,
  trace = false,
  insecureHosts = ['localhost', '127.0.0.1'],
  order,
  fault,
  caseLimit = 500,
  statusLabels = {},
  typeLabels = {},
  timeZone = 'Europe/Stockholm',
  fetch: fetchImpl = globalThis.fetch,
  now = () => Date.now(),
  today = () => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(now())),
  log = message => console.warn('servicedesk connector: ' + message),
} = {}) {
  if (!url) throw new Error('POB_URL is required.');
  const base = new URL(url);
  if (base.protocol !== 'https:' && !(base.protocol === 'http:' && insecureHosts.includes(base.hostname)))
    throw new Error('POB_URL must be https.');
  if (!authorization) throw new Error('A credential for POB is required: POB_AUTHORIZATION or POB_AUTHORIZATION_FILE.');
  if (accountDomain !== undefined && !FILTER_VALUE.test(accountDomain))
    throw new Error('POB_ACCOUNT_DOMAIN is not a domain name.');
  if (order && !FIELD_NAME.test(order.referenceField ?? ''))
    throw new Error('POB_ORDER_REFERENCE_FIELD must be a field name.');
  if (order?.itemField !== undefined && !FIELD_NAME.test(order.itemField))
    throw new Error('POB_ORDER_ITEM_FIELD must be a field name.');
  if (order?.placeField !== undefined && !FIELD_NAME.test(order.placeField))
    throw new Error('POB_ORDER_PLACE_FIELD must be a field name.');
  // What an order is about, where and under which reference are written by the adapter from what it is asked.
  const ordered = [
    order?.referenceField,
    order?.descriptionField,
    order?.contactField,
    order?.itemField,
    order?.placeField,
  ].filter(Boolean);
  if (new Set(ordered).size !== ordered.length)
    throw new Error('An order is written with one field used for two things.');
  for (const [kind, table] of [
    ['END', order?.end],
    ['MOVE', order?.move],
  ])
    for (const name of Object.keys(table ?? {}))
      if (ordered.includes(name)) throw new Error(`POB_ORDER_${kind}: "${name}" is not a field the installation sets.`);
  if (fault?.referenceField !== undefined && !FIELD_NAME.test(fault.referenceField))
    throw new Error('POB_FAULT_REFERENCE_FIELD must be a field name.');
  if (fault?.placeField !== undefined && !FIELD_NAME.test(fault.placeField))
    throw new Error('POB_FAULT_PLACE_FIELD must be a field name.');
  if (fault?.computerField !== undefined && !FIELD_NAME.test(fault.computerField))
    throw new Error('POB_FAULT_COMPUTER_FIELD must be a field name.');
  const written = [
    fields.caseType,
    fields.caseCategory,
    fields.caseGroup,
    fields.caseCustomer,
    fields.caseTitle,
    'Id',
    fault?.referenceField,
    fault?.placeField,
    fault?.computerField,
  ].filter(Boolean);
  if (new Set(written).size !== written.length)
    throw new Error('A reported fault is written with one field used for two things.');
  // What a reported fault is, who reported it and its title are written by the adapter from what it is asked: a
  // setting that names one of those fields would let the installation's value stand over the person's.
  for (const name of Object.keys(fault?.fields ?? {}))
    if (!FIELD_NAME.test(name) || written.includes(name))
      throw new Error(`POB_FAULT_FIELDS: "${name}" is not a field the installation sets.`);
  const root = base.toString().replace(/\/+$/, '');

  // A credential POB refuses is not tried again at once: a wrong key must not become a locked account.
  let refusals = 0,
    blockedUntil = 0;
  // A POB that does not answer is left alone for a while: a page opened again and again must not pile calls on a
  // system that is already struggling. One that cannot be reached at all is left alone longer each time, up to two
  // minutes. One that is reached and only too slow is left alone for the shortest pause every time: a slow POB
  // answers the next call or the one after, and a pause that doubled kept its pages away for minutes after it was
  // answering again. The operator's log says so once per pause, never a value.
  let stalls = 0,
    stalledUntil = 0;
  // One call at a time unless the installation says otherwise, so that one page of Clew does not become a burst
  // against POB, and no more than a few waiting: beyond that a call is an outage at once, never a longer queue.
  // Background work (`background`: a manager's scan reading cost centres) waits in a line of its own, behind every
  // call a person is waiting for, so that it neither fills their line nor stands before them in it.
  let running = 0;
  const waiting = [];
  const waitingBehind = [];
  const slot = async () => {
    if (running >= inFlight) {
      const line = work.getStore() === 'background' ? waitingBehind : waiting;
      if (line.length >= maxWaiting) throw new SourceUnavailable('Too many calls are waiting for POB.');
      await new Promise(resolve => line.push(resolve));
    }
    running++;
  };
  const release = () => {
    running--;
    (waiting.shift() ?? waitingBehind.shift())?.();
  };

  /**
   * One list from POB. The filter is `Field=value`, with `%` for "anything" where `like` asks for it; the value is an
   * account or an id and nothing else, and the query is written out by hand since POB reads `=` and `,` as they stand.
   */
  async function rows(path, { field, value, like = false, limit, select }) {
    // `like` is false for an exact value, true or 'ends' for a value with anything before it, 'starts' for one with
    // anything after it.
    // Several values are several conditions on the one field, which POB reads as "any of them".
    const values = Array.isArray(value) ? value : [value];
    if (!FIELD_NAME.test(field) || !values.length || !values.every(v => FILTER_VALUE.test(v)))
      throw new SourceUnavailable('A value that cannot stand in a filter.');
    const query =
      `filter=${values.map(v => `${field}=${like && like !== 'starts' ? '%25' : ''}${encodeURIComponent(v)}${like === 'starts' ? '%25' : ''}`).join(',')}` +
      `&limit=${limit}&fields=${select.map(encodeURIComponent).join(',')}`;
    const answer = await call('GET', path, query);
    if (!Array.isArray(answer)) throw new SourceUnavailable('POB answered something that is not a list.');
    return answer;
  }

  /**
   * One call to POB, one at a time with the others: a read (`GET` with a query) or a write (`PUT` with a body). The
   * pauses after a POB that does not answer and after a refused credential hold for both.
   */
  async function call(method, path, query, body, { missing = false, empty = false } = {}) {
    if (now() < blockedUntil) throw new SourceUnavailable('POB refused the credential; waiting before the next try.');
    if (now() < stalledUntil) throw new SourceUnavailable('POB did not answer; waiting before the next try.');
    await slot();
    const began = now();
    // What the operator's log names a call by: the path, with a case's id taken out of it.
    const shown = path.replace(/\/case\/[^/]+/, '/case/{id}');
    try {
      // What was waiting when a pause began is not sent either.
      if (now() < stalledUntil) throw new SourceUnavailable('POB did not answer; waiting before the next try.');
      let response;
      try {
        response = await fetchImpl(`${root}${path}${query ? '?' + query : ''}`, {
          method,
          headers: {
            Authorization: authorization,
            Accept: 'application/json',
            ...(body === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          ...(body === undefined ? {} : { body: JSON.stringify(body) }),
          signal: AbortSignal.timeout(timeoutMs),
          redirect: 'error',
        });
      } catch (error) {
        // Calls that were already on their way when the pause began do not lengthen it.
        if (now() >= stalledUntil) {
          // Out of time is a POB that was reached and has not answered yet; anything else never reached it.
          const slow = error?.name === 'TimeoutError';
          if (!slow) stalls++;
          const pause = slow ? STALL_PAUSE : Math.min(STALL_PAUSE * 2 ** (stalls - 1), 120_000);
          stalledUntil = now() + pause;
          log(
            slow
              ? `POB did not answer ${shown} within ${timeoutMs} ms; it is not asked again for ${pause / 1000} s.`
              : `POB could not be reached for ${shown}; it is not asked again for ${pause / 1000} s.`,
          );
        }
        // The request was on its way: what POB did with it is not known.
        throw Object.assign(new SourceUnavailable('POB did not answer.'), { unanswered: true });
      }
      stalls = 0;
      if (response.status === 401 || response.status === 403) {
        refusals++;
        const pause = Math.min(30_000 * 2 ** (refusals - 1), 600_000);
        blockedUntil = now() + pause;
        log(`POB refused the credential (${response.status}); it is not asked again for ${pause / 1000} s.`);
        throw new CredentialRefused('POB refused the credential.');
      }
      refusals = 0;
      // One record asked for by its id: POB having none is an answer, not an outage.
      if (missing && response.status === 404) return null;
      if (!response.ok) {
        log(`POB answered ${response.status} on ${shown}.`);
        throw new SourceUnavailable(`POB answered ${response.status}.`);
      }
      let answer;
      try {
        // A change POB takes may be answered with nothing at all (`empty`, seen 2026-12-04 on a memo added to a case).
        const body = await response.text();
        answer = empty && !body.trim() ? null : JSON.parse(body);
      } catch {
        // POB took the call and answered what cannot be read: a write may have been made.
        throw Object.assign(new SourceUnavailable('POB answered something that is not JSON.'), { unanswered: true });
      }
      // `trace` says what was asked and how long it took: the path, the count and the time, never a value.
      if (trace)
        log(
          `POB ${method === 'GET' ? '' : method + ' '}${shown} answered ${Array.isArray(answer) ? answer.length + ' rows' : 'one record'} in ${now() - began} ms.`,
        );
      return answer;
    } finally {
      release();
    }
  }

  /** Whether an account POB keeps (`DOMAIN\account`, or the bare account) is this account. */
  function sameAccount(kept, account) {
    const at = kept.lastIndexOf('\\');
    const domain = at < 0 ? undefined : kept.slice(0, at);
    const name = at < 0 ? kept : kept.slice(at + 1);
    if (name.toLowerCase() !== account.toLowerCase()) return false;
    return (
      accountDomain === undefined || (domain !== undefined && domain.toLowerCase() === accountDomain.toLowerCase())
    );
  }

  /** One agreement as the desk's port speaks of what a person holds, or an outage for a row that cannot be read. */
  function agreement(row, { customerId, account } = {}) {
    const data = row?.Data;
    const id = data && scalar(data.Id);
    const service = data && refLabel(data[fields.service]);
    const price = data && amount(data[fields.price]);
    const since = data && dayOf(data[fields.start]);
    if (!id || !service || price === undefined || !since)
      throw new SourceUnavailable('An agreement that could not be read.');
    // Asked for by the person's record, and compared with it again: a filter POB ignored is an outage, not a list.
    const customer = refId(data[fields.customer]);
    if (customerId !== undefined && customer?.toLowerCase() !== customerId.toLowerCase())
      throw new SourceUnavailable('An agreement that is not the person asked for.');
    // Asked for by a cost centre: its id is one accounting string, and the unit's responsibility number is its first
    // group. An agreement on another first group, a longer one included, is not the unit's.
    if (account !== undefined && refId(data[fields.costCentre])?.trim().split(/\s+/)[0] !== account)
      throw new SourceUnavailable('An agreement that is not on the cost centre asked for.');
    // How many the agreement is for: none written is one, and anything but a whole number from one up is a row that
    // cannot be read.
    const written = data[fields.quantity];
    const quantity =
      written === undefined || written === null || (typeof written === 'string' && !written.trim())
        ? 1
        : amount(written);
    if (!Number.isInteger(quantity) || quantity < 1)
      throw new SourceUnavailable('An agreement whose quantity could not be read.');
    const item = data[fields.item];
    const period = PERIODS[scalar(data[fields.period])] ?? PERIODS[scalar(data[fields.agreementPeriod])];
    const who = data[fields.customer]?.Data;
    const holder = who && [text(who[fields.firstName]), text(who[fields.lastName])].filter(Boolean).join(' ');
    return {
      id,
      service,
      type: refLabel(data[fields.type]),
      ...(refId(item) ? { item: refId(item) } : {}),
      price,
      quantity,
      ...(period ? { period } : {}),
      since,
      ends: dayOf(data[fields.end]),
      ...(customer ? { customer } : {}),
      ...(customer && holder ? { holder } : {}),
    };
  }

  // ---- Cases: the case port of cases.mjs. ASSUMED where marked: no case has been read from a running POB. ----

  /** A status, a type or a category is a reference when read, or a bare value for an enumeration. */
  const valueOf = value => refId(value) ?? scalar(value);
  /**
   * A case in the shape cases.mjs works with, or an outage: a case this file cannot read is not skipped. ASSUMED: a
   * field named with a dot (`Contact.Customer`, `Times.OpenedDate`) is a key of `Data` written so, as the fields of a
   * service agreement are. Null for a case POB holds without a type (seen 2026-12-03: the type is a reference with an
   * empty id): POB did answer, and a case of no type is of none of the types Clew may read, so it is left out as a
   * case of another type is. A case whose type POB did not answer at all is still an outage.
   */
  function errand(payload) {
    const data = payload?.Data;
    const id = data && scalar(data.Id);
    const status = data && valueOf(data[fields.caseStatus]);
    const caseType = data && valueOf(data[fields.caseType]);
    const created = data && instantIn(data[fields.caseOpened], timeZone);
    const changed = data && fields.caseChanged ? instantIn(data[fields.caseChanged], timeZone) : undefined;
    const closedAt = data && fields.caseClosed ? instantIn(data[fields.caseClosed], timeZone) : undefined;
    if (id && !caseType && emptyRef(data[fields.caseType])) {
      if (trace) log(`POB case ${id} has no type and is left out.`);
      return null;
    }
    if (!id || !status || !caseType || !created || (fields.caseChanged && !changed))
      throw new SourceUnavailable('A case that could not be read.');
    const suspendedTo = fields.caseSuspendedTo ? instantIn(data[fields.caseSuspendedTo], timeZone) : undefined;
    return {
      id,
      number: scalar(data[fields.caseNumber]) ?? id,
      caseType,
      // What a type, a category and a group are called is the reference's id: in POB the id of such a record is its
      // name ("Service Request", "IT Support"), and its `Description` is a text about it, often a help text for the
      // person who files a case ("Fyll gärna i frågan i ärenderubriken"), which is never shown as a name. Where the
      // installation has a word of its own for a type (`typeLabels`), a person reads that.
      type: text(typeLabels[caseType]) ?? caseType,
      category: valueOf(data[fields.caseCategory]),
      status,
      statusLabel: text(statusLabels[status]) ?? refLabel(data[fields.caseStatus]) ?? status,
      // POB's own word for finished, where the installation names the field: a case with a day it was closed.
      closed: !!closedAt,
      handlerId: refId(data[fields.caseHandler]),
      groupId: refId(data[fields.caseGroup]),
      group: refId(data[fields.caseGroup]),
      customerId: refId(data[fields.caseCustomer]),
      title: text(data[fields.caseTitle]),
      // When it last changed, where POB says; else when it was closed, and for an open case when it was opened.
      since: changed ?? closedAt ?? created,
      created,
      ...(suspendedTo ? { suspendedTo } : {}),
    };
  }
  const caseFields = () =>
    [
      'Id',
      fields.caseNumber,
      fields.caseTitle,
      fields.caseStatus,
      fields.caseType,
      fields.caseCategory,
      fields.caseHandler,
      fields.caseGroup,
      fields.caseCustomer,
      fields.caseOpened,
      fields.caseClosed,
      fields.caseChanged,
      fields.caseSuspendedTo,
    ].filter((name, i, all) => name && all.indexOf(name) === i);

  /**
   * The handler record of an account: `{ status: 'one', id, groups }`, `{ status: 'none' }` or
   * `{ status: 'ambiguous' }`. Asked for by how the account ends and compared here again, as a customer record is.
   * ASSUMED: a user's groups are a list of references or of ids in `userGroups`.
   */
  async function handler(account) {
    const found = (
      await rows('/user', {
        field: fields.userAccount,
        value: account,
        like: true,
        limit: 5,
        select: ['Id', fields.userAccount, fields.userGroups].filter(Boolean),
      })
    ).filter(record => {
      const kept = record?.Data?.[fields.userAccount];
      if (typeof kept !== 'string') throw new SourceUnavailable('A record without the field it was asked for by.');
      return sameAccount(kept, account);
    });
    if (found.length === 0) return { status: 'none' };
    if (found.length > 1) return { status: 'ambiguous' };
    const id = scalar(found[0].Data.Id);
    if (!id || !FILTER_VALUE.test(id)) throw new SourceUnavailable('A record without an id that can be asked by.');
    const groups = fields.userGroups ? found[0].Data[fields.userGroups] : undefined;
    return {
      status: 'one',
      id,
      groups: Array.isArray(groups) ? groups.map(valueOf).filter(group => group && FILTER_VALUE.test(group)) : [],
    };
  }

  const cases = {
    /** The person's records in POB: the handler they are, and the customer record they report as. */
    async person(account) {
      if (!FILTER_VALUE.test(account)) return { handler: { status: 'none' }, customer: { status: 'none' } };
      const [user, customer] = await Promise.all([
        handler(account),
        api.person(account).catch(error => {
          if (error instanceof Ambiguous) return { status: 'ambiguous' };
          throw error;
        }),
      ]);
      return { handler: user, customer };
    },

    /**
     * The cases that are the person's in one relation, open and closed: one condition a question, on the handler, the
     * reporter's customer record or a group, each by its id. `caseTypes` is not sent to POB: cases.mjs drops any other
     * type, and compares every case with the person again. One row more than the cap is asked for, so a full answer
     * says that there is more.
     */
    async list(person, relation) {
      const asked =
        relation === 'assigned' && person.handler
          ? [[fields.caseHandler, person.handler.id]]
          : relation === 'reported' && person.customer
            ? [[fields.caseCustomer, person.customer.id]]
            : relation === 'group' && person.handler
              ? person.handler.groups.map(group => [fields.caseGroup, group])
              : [];
      const answers = await Promise.all(
        asked.map(([field, value]) =>
          rows('/case', { field: `${field}.Id`, value, limit: caseLimit + 1, select: caseFields() }),
        ),
      );
      return {
        cases: answers
          .flatMap(answer => answer.slice(0, caseLimit))
          .map(errand)
          .filter(Boolean),
        complete: answers.every(answer => answer.length <= caseLimit),
      };
    },

    /** One case by its id, whoever it belongs to: cases.mjs decides. Null when POB has none. */
    async one(id) {
      if (!FILTER_VALUE.test(id)) return null;
      const payload = await call('GET', '/case/' + encodeURIComponent(id), undefined, undefined, { missing: true });
      return payload ? errand(payload) : null;
    },

    /**
     * One memo type of one case. ASSUMED: `GET /case/{id}/memo?type=<type>&scope=all` answers
     * `{ Memo: { <type>: { Memo, Extension } } }`.
     */
    async memo(id, type) {
      if (!FILTER_VALUE.test(id) || !FIELD_NAME.test(type ?? '')) return null;
      const payload = await call(
        'GET',
        '/case/' + encodeURIComponent(id) + '/memo',
        `type=${encodeURIComponent(type)}&scope=all`,
        undefined,
        { missing: true },
      );
      const memo = payload?.Memo?.[type];
      return memo && typeof memo.Memo === 'string' ? { text: memo.Memo, extension: text(memo.Extension) } : null;
    },

    /**
     * Adds text to one memo type of one case. POB has no call for a comment, so the case is changed with the memo alone
     * (`POST /case`). Seen 2026-12-04 in the test environment: POB keeps what the memo held and puts the new text first,
     * as an entry of its own, and answers with nothing. POB records no author or time for the entry; the text says them.
     */
    async addToMemo(id, memoType, note) {
      if (!FILTER_VALUE.test(id) || !FIELD_NAME.test(memoType ?? '') || !text(note))
        throw new SourceUnavailable('A comment that cannot be written.');
      await call(
        'POST',
        '/case',
        undefined,
        { Type: 'Case', Data: { Id: id }, Memo: { [memoType]: { Memo: note, Extension: '.txt' } } },
        { empty: true },
      );
    },

    /**
     * A reported fault as a case (D151 item 8), only where the installation has said how one is written (`fault`):
     * the type, the category and the group it is asked with, the reporter's customer record, the title, the person's
     * own text as the memo it is read from again, and the installation's further fields (`fault.fields`: POB refuses
     * a case without a priority, seen 2026-12-03). `PUT` creates in POB on every call, so where the installation names
     * a field for Clew's reference (`fault.referenceField`) the reference is looked for first and a repeated call
     * answers the case it already made; without one a repeated call is a second case, which is why Clew never sends
     * a fault report again by itself. The case is read back as any case is: what POB answers a create with is its id
     * and nothing this file stands behind (seen 2026-12-03: a list of one record, with the triggers that ran).
     */
    ...(fault
      ? {
          /** Whether a case is written with a reference to its place and to its computer. */
          faultLinks: { place: !!fault.placeField, computer: !!fault.computerField },
          async create(
            { customerId, title, description, caseType, category, groupId, memoType, placeId, computerId },
            reference,
          ) {
            const referenced = fault.referenceField && reference ? reference : undefined;
            if (referenced && !FILTER_VALUE.test(referenced))
              throw new SourceUnavailable('A reference that cannot stand in a filter.');
            if (!text(customerId) || !text(title) || !text(caseType) || !FIELD_NAME.test(memoType ?? ''))
              throw new SourceUnavailable('A fault that cannot be written as a case.');
            const filed = async () => {
              if (!referenced) return undefined;
              const found = (
                await rows('/case', {
                  field: fault.referenceField,
                  value: referenced,
                  limit: 2,
                  select: ['Id', fault.referenceField],
                })
              ).filter(row => scalar(row?.Data?.[fault.referenceField]) === referenced);
              if (found.length > 1) throw new SourceUnavailable('Two cases carry one reference.');
              return found[0] && scalar(found[0].Data.Id);
            };
            let id = await filed();
            if (!id) {
              const answer = await call('PUT', '/case', undefined, {
                Type: 'Case',
                Data: {
                  ...fault.fields,
                  [fields.caseType]: caseType,
                  ...(text(category) ? { [fields.caseCategory]: category } : {}),
                  ...(text(groupId) ? { [fields.caseGroup]: groupId } : {}),
                  [fields.caseCustomer]: customerId,
                  [fields.caseTitle]: title,
                  // ASSUMED: a place and an item are written by their id, as the customer is.
                  ...(fault.placeField && text(placeId) ? { [fault.placeField]: placeId } : {}),
                  ...(fault.computerField && text(computerId) ? { [fault.computerField]: computerId } : {}),
                  ...(referenced ? { [fault.referenceField]: referenced } : {}),
                },
                Memo: text(description) ? { [memoType]: { Memo: description, Extension: '.txt' } } : {},
              });
              id = scalar((Array.isArray(answer) ? answer[0] : answer)?.Data?.Id) ?? (await filed());
            }
            if (!id) throw new SourceUnavailable('POB did not say which case it made.');
            const made = await cases.one(id);
            if (!made) throw new SourceUnavailable('The case POB made could not be read.');
            return made;
          },
        }
      : {}),

    /**
     * The case fields the configuration names that POB's own description of a case does not have (`/entity/Case`,
     * each field a record whose `Data.field` is its name). An empty list when all are there.
     */
    async missingFields() {
      const described = await call('GET', '/entity/Case');
      const listed = described?.Data?.fields;
      if (!Array.isArray(listed)) throw new SourceUnavailable('POB did not describe a case.');
      const names = new Set(listed.map(field => text(field?.Data?.field)).filter(Boolean));
      // The fields a reported fault is written with are checked too: a name POB does not have would be found by the
      // first person who sends one.
      const sent = fault
        ? [...Object.keys(fault.fields ?? {}), fault.referenceField, fault.placeField, fault.computerField].filter(
            Boolean,
          )
        : [];
      const orderFields = order ? [...ordered, ...Object.keys(order.end ?? {}), ...Object.keys(order.move ?? {})] : [];
      return [...new Set([...caseFields(), ...sent, ...orderFields])].filter(name => !names.has(name));
    },
  };

  const api = {
    /** The case port (cases.mjs): the cases a person handles or reported. */
    cases,
    /** How many calls POB is sent at once: the rest wait their turn, in the order they were asked. */
    inFlight,
    /**
     * The person's customer record: `{ status: 'one', id }`, or `{ status: 'none' }`. Asked for by how the account
     * ends, since POB keeps it with a domain before it, and every record that came back is compared with the account
     * here. Two records for one account throw `Ambiguous`.
     */
    async person(account) {
      const found = (
        await rows('/customer', {
          field: fields.account,
          value: account,
          like: true,
          limit: 5,
          select: ['Id', fields.account],
        })
      ).filter(record => {
        const kept = record?.Data?.[fields.account];
        // A record without the field cannot be compared, and is not guessed at.
        if (typeof kept !== 'string') throw new SourceUnavailable('A record without the field it was asked for by.');
        return sameAccount(kept, account);
      });
      if (found.length === 0) return { status: 'none' };
      if (found.length > 1) throw new Ambiguous();
      const id = scalar(found[0].Data.Id);
      if (!id || !FILTER_VALUE.test(id)) throw new SourceUnavailable('A record without an id that can be asked by.');
      return { status: 'one', id };
    },

    /**
     * The service agreements whose customer is this record and that have not ended: `{ agreements, complete }`. The
     * list is whole only when POB answered no more than the cap.
     */
    async services(customerId) {
      const answer = await rows('/sla', {
        field: `${fields.customer}.Id`,
        value: customerId,
        limit: listLimit + 1,
        select: [
          'Id',
          fields.customer,
          fields.service,
          fields.type,
          fields.item,
          fields.price,
          fields.quantity,
          fields.period,
          fields.agreementPeriod,
          fields.start,
          fields.end,
        ],
      });
      const day = today();
      return {
        agreements: answer
          .slice(0, listLimit)
          .map(row => agreement(row, { customerId }))
          .filter(a => !a.ends || a.ends >= day),
        complete: answer.length <= listLimit,
      };
    },

    /**
     * The customer records of several people in one question: a map from each account, in lower case, to
     * `{ status: 'one', id }`, `{ status: 'none' }` or `{ status: 'ambiguous' }`. The same rule as `person`, for a page
     * that asks about a whole group: two calls to POB for the group, not two a person.
     */
    async people(accounts) {
      const asked = [...new Set(accounts.map(a => a.toLowerCase()))];
      const found = new Map(asked.map(a => [a, []]));
      // Each account may match a few records by its ending; more rows than that is an answer that was cut.
      const cap = asked.length * 4;
      const answer = asked.length
        ? await rows('/customer', {
            field: fields.account,
            value: asked,
            like: true,
            limit: cap + 1,
            select: ['Id', fields.account],
          })
        : [];
      if (answer.length > cap) throw new SourceUnavailable('More customer records than can be told apart.');
      for (const record of answer) {
        const kept = record?.Data?.[fields.account];
        if (typeof kept !== 'string') throw new SourceUnavailable('A record without the field it was asked for by.');
        for (const account of asked) if (sameAccount(kept, account)) found.get(account).push(record);
      }
      return new Map(
        asked.map(account => {
          const records = found.get(account);
          if (records.length === 0) return [account, { status: 'none' }];
          if (records.length > 1) return [account, { status: 'ambiguous' }];
          const id = scalar(records[0].Data.Id);
          if (!id || !FILTER_VALUE.test(id))
            throw new SourceUnavailable('A record without an id that can be asked by.');
          return [account, { status: 'one', id }];
        }),
      );
    },

    /**
     * The service agreements of several customer records in one question: a map from each id to
     * `{ agreements, complete }`. Every agreement must be one of the records asked for. A list that fills the cap is
     * cut for all of them, since which of them lost rows cannot be told.
     */
    async servicesOf(customerIds) {
      const ids = [...new Set(customerIds)];
      const held = new Map(ids.map(id => [id.toLowerCase(), []]));
      const answer = ids.length
        ? await rows('/sla', {
            field: `${fields.customer}.Id`,
            value: ids,
            limit: unitListLimit + 1,
            select: [
              'Id',
              fields.customer,
              fields.service,
              fields.type,
              fields.item,
              fields.price,
              fields.quantity,
              fields.period,
              fields.agreementPeriod,
              fields.start,
              fields.end,
            ],
          })
        : [];
      const day = today();
      for (const row of answer.slice(0, unitListLimit)) {
        const read = agreement(row);
        const list = read.customer && held.get(read.customer.toLowerCase());
        if (!list) throw new SourceUnavailable('An agreement that is not one of the people asked for.');
        if (!read.ends || read.ends >= day) list.push(read);
      }
      const complete = answer.length <= unitListLimit;
      return new Map(
        ids.map(id => {
          const agreements = held.get(id.toLowerCase());
          return [id, { agreements, complete: complete && agreements.length <= listLimit }];
        }),
      );
    },

    /**
     * The service agreements on one cost centre that have not ended: `{ agreements, complete }`. `account` is the
     * unit's responsibility number, the first group of the cost centre's id, digits only. Each agreement says which
     * customer record it is for, where there is one; who that is, is not read here.
     */
    async unitServices(account) {
      if (!/^[0-9]{1,20}$/.test(account)) throw new SourceUnavailable('A cost centre that cannot stand in a filter.');
      const answer = await rows('/sla', {
        field: `${fields.costCentre}.Id`,
        value: account,
        like: 'starts',
        limit: unitListLimit + 1,
        select: [
          'Id',
          fields.costCentre,
          fields.customer,
          fields.service,
          fields.type,
          // The item an agreement is for: its number stands on the page of one service (D166).
          fields.item,
          fields.price,
          fields.quantity,
          fields.period,
          fields.agreementPeriod,
          fields.start,
          fields.end,
        ],
      });
      const day = today();
      return {
        agreements: answer
          .slice(0, unitListLimit)
          .map(row => agreement(row, { account }))
          .filter(a => !a.ends || a.ends >= day),
        complete: answer.length <= unitListLimit,
      };
    },

    /**
     * Whose account each of several customer records is, in one question: a map from each id to
     * `{ account?, inactive, organisation? }`. The account is what stands after the domain; with `accountDomain` set, a
     * record under another domain has none. `inactive` is POB's own mark of a record no longer in use. `organisation`
     * is the organisation POB has the person in, by its number and, where POB names it, its name.
     */
    async customers(customerIds) {
      const ids = [...new Set(customerIds)];
      const wanted = new Map(ids.map(id => [id.toLowerCase(), id]));
      const out = new Map();
      const answer = ids.length
        ? await rows('/customer', {
            field: 'Id',
            value: ids,
            limit: ids.length * 2 + 1,
            select: ['Id', fields.account, fields.inactive, fields.organisation],
          })
        : [];
      for (const record of answer) {
        const id = wanted.get(scalar(record?.Data?.Id)?.toLowerCase());
        if (!id) throw new SourceUnavailable('A customer record that was not asked for.');
        // Two records under one id: nothing is said of whose it is.
        if (out.has(id)) {
          out.set(id, { inactive: false });
          continue;
        }
        const kept = text(record.Data[fields.account]);
        const at = kept ? kept.lastIndexOf('\\') : -1;
        const domain = kept && at >= 0 ? kept.slice(0, at) : undefined;
        const name = kept && (at >= 0 ? kept.slice(at + 1) : kept);
        const ours =
          accountDomain === undefined || (domain !== undefined && domain.toLowerCase() === accountDomain.toLowerCase());
        const organisation = refId(record.Data[fields.organisation]);
        const organisationName = refLabel(record.Data[fields.organisation]);
        out.set(id, {
          ...(name && ours && FILTER_VALUE.test(name) ? { account: name } : {}),
          inactive: scalar(record.Data[fields.inactive]) === '1',
          ...(organisation
            ? { organisation: { id: organisation, ...(organisationName ? { name: organisationName } : {}) } }
            : {}),
        });
      }
      return out;
    },

    /**
     * What several items are, in one question: a map from each id to `{ kind?, article?, serial?, designation?,
     * shared? }`. The kind and the article are the catalogue's words; the designation is taken only when it is one word
     * of letters and digits, since anything longer is free text. `shared` is there only when POB says which.
     */
    async items(itemIds) {
      const ids = [...new Set(itemIds)];
      const wanted = new Map(ids.map(id => [id.toLowerCase(), id]));
      const out = new Map();
      const answer = ids.length
        ? await rows('/configurationitem', {
            field: 'Id',
            value: ids,
            limit: ids.length * 2 + 1,
            select: [
              'Id',
              fields.itemKind,
              fields.itemArticle,
              fields.itemSerial,
              fields.itemDesignation,
              fields.itemShared,
            ],
          })
        : [];
      for (const record of answer) {
        const id = wanted.get(scalar(record?.Data?.Id)?.toLowerCase());
        if (!id) throw new SourceUnavailable('An item that was not asked for.');
        const data = record.Data;
        const designation = text(data[fields.itemDesignation]);
        const shared = scalar(data[fields.itemShared]);
        out.set(id, {
          kind: refLabel(data[fields.itemKind]),
          article: refLabel(data[fields.itemArticle]),
          serial: text(data[fields.itemSerial]),
          ...(designation && /^[A-Za-z0-9+-]{1,40}$/.test(designation) ? { designation } : {}),
          ...(shared === '0' ? { shared: false } : shared === '1' ? { shared: true } : {}),
        });
      }
      return out;
    },

    /**
     * Every place POB has that is not removed: `{ places, complete }`, each with its id, its name and, where POB has them, a
     * description that says something else, a street and a town. A place whose id is a number is called by its
     * description. All of them are there, a flat as well as a school: a municipality's computers stand in both.
     */
    async places() {
      const select = [
        fields.placeId,
        fields.placeDescription,
        fields.placeStreet,
        fields.placeTown,
        fields.placeDeleted,
      ].filter((name, i, all) => all.indexOf(name) === i);
      const answer = await call(
        'GET',
        '/location',
        `limit=${PLACES_MAX + 1}&fields=${select.map(encodeURIComponent).join(',')}`,
      );
      if (!Array.isArray(answer)) throw new SourceUnavailable('POB answered something that is not a list.');
      return {
        places: answer
          .slice(0, PLACES_MAX)
          .map(row => row?.Data)
          .map(data => {
            const id = data && scalar(data[fields.placeId]);
            if (!id) throw new SourceUnavailable('A place that could not be read.');
            if (text(data[fields.placeDeleted])) return null;
            const description = text(data[fields.placeDescription]);
            const numbered = /^\d+$/.test(id);
            const name = numbered && description ? description : id;
            const street = text(data[fields.placeStreet]);
            const town = text(data[fields.placeTown]);
            return {
              id,
              name,
              numbered,
              ...(description && description.toLowerCase() !== name.toLowerCase() ? { description } : {}),
              ...(street ? { street } : {}),
              ...(town ? { town } : {}),
            };
          })
          .filter(Boolean),
        complete: answer.length <= PLACES_MAX,
      };
    },

    /**
     * Runs `read` as background work: every call to POB it makes, however deep, waits behind the calls a person is
     * waiting for. For what nobody is waiting on, as a manager's scan reading the cost centres of their units.
     */
    background: read => work.run('background', read),
    /** Whether an order to the desk can be sent: the installation has said how a case is written (`order`). */
    orders: !!order,
    /** Whether an order's case is written with a reference to the item it is about and to the place it is fetched from. */
    orderLinks: { item: !!order?.itemField, place: !!order?.placeField },
    /**
     * The case the desk filed under a reference of Clew's, or nothing. An order is created once (D45): `PUT` creates in
     * POB, so nothing is created before the reference has been looked for. Two cases under one reference are an outage.
     * ASSUMED: a case is filtered on the reference field as any list is, and carries its number as `Id`.
     */
    async findOrder(reference) {
      if (!order) throw new SourceUnavailable('Orders are not configured.');
      const found = (
        await rows('/case', {
          field: order.referenceField,
          value: reference,
          limit: 2,
          select: ['Id', order.referenceField],
        })
      ).filter(row => scalar(row?.Data?.[order.referenceField]) === reference);
      if (found.length > 1) throw new SourceUnavailable('Two orders carry one reference.');
      const number = found[0] && scalar(found[0].Data.Id);
      return number ? { number } : undefined;
    },
    /**
     * The cases the desk filed under the references that begin as given: one decision in Clew is a case an agreement,
     * each under the decision's reference followed by its own. Each with its number and its reference, in the order of
     * their numbers. ASSUMED: the reference field is filtered on its beginning as an account is on its ending.
     */
    async findOrders(prefix) {
      if (!order) throw new SourceUnavailable('Orders are not configured.');
      const found = (
        await rows('/case', {
          field: order.referenceField,
          value: prefix,
          like: 'starts',
          limit: ORDER_CASES_MAX + 1,
          select: ['Id', order.referenceField],
        })
      )
        .map(row => ({ number: scalar(row?.Data?.Id), reference: scalar(row?.Data?.[order.referenceField]) }))
        .filter(row => row.number && row.reference?.startsWith(prefix));
      if (found.length > ORDER_CASES_MAX) throw new SourceUnavailable('More orders under one decision than one holds.');
      return found.sort((a, b) => a.number.localeCompare(b.number, 'sv', { numeric: true }));
    },
    /**
     * An order to the desk, as a case about one agreement: the installation's own case fields for the kind of order
     * (`order.end`, `order.move`), what it is about in words, the reference it is found by again, who asked, and,
     * where the installation names the fields, the item the agreement is for and the place it is fetched from. The
     * agreement is named in the text; nothing on an agreement is changed here. Answers the case's number.
     * `PUT /case` takes `{ Type: 'Case', Data, Memo }` with each reference given as its id (seen 2026-12-03).
     * ASSUMED: an item and a place are written by their id, as the customer is.
     */
    async placeOrder({ kind, reference, summary, text: body, requester, itemId, placeId }) {
      if (!order) throw new SourceUnavailable('Orders are not configured.');
      if (!FILTER_VALUE.test(reference)) throw new SourceUnavailable('A reference that cannot stand in a filter.');
      const before = await this.findOrder(reference);
      if (before) return before;
      let answer;
      try {
        answer = await call('PUT', '/case', undefined, {
          Type: 'Case',
          Data: {
            ...order[kind],
            [order.descriptionField]: order.memoType ? summary : `${summary}\n\n${body}`,
            [order.referenceField]: reference,
            ...(order.contactField && requester ? { [order.contactField]: requester } : {}),
            ...(order.itemField && text(itemId) ? { [order.itemField]: itemId } : {}),
            ...(order.placeField && text(placeId) ? { [order.placeField]: placeId } : {}),
          },
          Memo: order.memoType ? { [order.memoType]: { Memo: body, Extension: '.txt' } } : {},
        });
      } catch (error) {
        // Sent and not answered: POB may have made the case all the same. A POB that answered no made none.
        if (error?.unanswered) throw new OutcomeUnknown('POB did not answer whether it made the case.');
        throw error;
      }
      // The answer names the case; one that does not is read back by the reference, and a case that cannot be read
      // back either may still be there.
      // POB answers a create with a list of the one record it made (seen 2026-12-03); a bare record is taken too.
      const number =
        scalar((Array.isArray(answer) ? answer[0] : answer)?.Data?.Id) ??
        (await this.findOrder(reference).catch(() => undefined))?.number;
      if (!number) throw new OutcomeUnknown('POB did not say which case it made.');
      return { number };
    },
    /** Whether POB answers with this credential: one customer row, nothing kept. Throws `SourceUnavailable` otherwise. */
    async check() {
      await rows('/customer', { field: 'Id', value: 'x', like: true, limit: 1, select: ['Id'] });
    },
  };
  return api;
}
