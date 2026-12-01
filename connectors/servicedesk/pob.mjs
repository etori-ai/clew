// POB as the desk's source for what a person pays for (D151): the only file that knows POB's address, its credential,
// its paths and its field names. It only ever sends GET. README.md, "POB as the source", says what has been seen
// against a running POB and what is still assumed.
//
// It is built so that a wrong assumption fails as "the desk does not answer" and never as someone else's services or
// as a list that looks whole:
//   - a person is the one customer record whose account is theirs; two records count as none (D151 item 3);
//   - a list is asked for by that record's id, and every row that comes back is compared with the id again here, so a
//     filter POB ignored or matched loosely cannot make one person another;
//   - one row more than the cap is asked for, so a list that was cut is known to be cut (POB's answer does not say);
//   - a row this file cannot read (no id, no service, a price that is no number) is an outage, not a skipped row.

/** The desk did not answer, or answered something this file cannot stand behind. Its text stays in the connector. */
/** How long a POB that did not answer is left alone, at the least: fifteen seconds. */
const STALL_PAUSE = 15_000;
export class SourceUnavailable extends Error {}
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
};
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
    if (typeof name !== 'string' || !FIELD_NAME.test(name))
      throw new Error(`POB_FIELDS: "${concept}" must be a field name.`);
    fields[concept] = name;
  }
  return fields;
}

/**
 * url: POB's API base, with the installation's path and version (`…/api/v23`). authorization: the whole value of the
 * Authorization header. accountDomain: what stands before the backslash in the account POB keeps for a customer
 * (`DOMAIN\account`); with it set, a record under another domain is not the person. listLimit: the most agreements one
 * person's list holds; more than that is a list that was cut. unitListLimit: the same for one cost centre; POB answers
 * about eighty agreements a second, so a larger cap needs a longer `timeoutMs`. timeoutMs: how long one call may take,
 * thirty seconds unless the installation says otherwise. It is longer than a page waits (the connector answers a page
 * with what it has after seven seconds): a read the page gave up on goes on and is kept, so the page asked again has
 * it, where a call cut off at ten seconds was thrown away and asked for again from the start, for as long as POB was
 * slower than that. today: the day, for leaving out agreements that have ended.
 */
export function createPobServices({
  url,
  authorization,
  fields = DEFAULT_FIELDS,
  accountDomain,
  listLimit = 200,
  unitListLimit = 700,
  timeoutMs = 30_000,
  inFlight = 1,
  maxWaiting = 60,
  trace = false,
  insecureHosts = ['localhost', '127.0.0.1'],
  order,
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
  let running = 0;
  const waiting = [];
  const slot = async () => {
    if (running >= inFlight) {
      if (waiting.length >= maxWaiting) throw new SourceUnavailable('Too many calls are waiting for POB.');
      await new Promise(resolve => waiting.push(resolve));
    }
    running++;
  };
  const release = () => {
    running--;
    waiting.shift()?.();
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
  async function call(method, path, query, body) {
    if (now() < blockedUntil) throw new SourceUnavailable('POB refused the credential; waiting before the next try.');
    if (now() < stalledUntil) throw new SourceUnavailable('POB did not answer; waiting before the next try.');
    await slot();
    const began = now();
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
              ? `POB did not answer ${path} within ${timeoutMs} ms; it is not asked again for ${pause / 1000} s.`
              : `POB could not be reached for ${path}; it is not asked again for ${pause / 1000} s.`,
          );
        }
        throw new SourceUnavailable('POB did not answer.');
      }
      stalls = 0;
      if (response.status === 401 || response.status === 403) {
        refusals++;
        const pause = Math.min(30_000 * 2 ** (refusals - 1), 600_000);
        blockedUntil = now() + pause;
        log(`POB refused the credential (${response.status}); it is not asked again for ${pause / 1000} s.`);
        throw new SourceUnavailable('POB refused the credential.');
      }
      refusals = 0;
      if (!response.ok) {
        log(`POB answered ${response.status} on ${path}.`);
        throw new SourceUnavailable(`POB answered ${response.status}.`);
      }
      let answer;
      try {
        answer = await response.json();
      } catch {
        throw new SourceUnavailable('POB answered something that is not JSON.');
      }
      // `trace` says what was asked and how long it took: the path, the count and the time, never a value.
      if (trace)
        log(
          `POB ${method === 'GET' ? '' : method + ' '}${path} answered ${Array.isArray(answer) ? answer.length + ' rows' : 'one record'} in ${now() - began} ms.`,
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
      ...(period ? { period } : {}),
      since,
      ends: dayOf(data[fields.end]),
      ...(customer ? { customer } : {}),
      ...(customer && holder ? { holder } : {}),
    };
  }

  return {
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
          fields.price,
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

    /** Whether POB answers with this credential: one customer row, nothing kept. Throws `SourceUnavailable` otherwise. */
    /** Whether an order to the desk can be sent: the installation has said how a case is written (`order`). */
    orders: !!order,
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
     * An order to the desk, as a case: the installation's own case fields for the kind of order (`order.end`,
     * `order.move`), what it is about in words, the reference it is found by again, and who asked. The agreements are
     * named in the text; nothing on an agreement is changed here. Answers the case's number.
     * ASSUMED: `PUT /case` takes `{ Type: 'Case', Data, Memo }` and answers the case it made with its `Id`.
     */
    async placeOrder({ kind, reference, summary, text: body, requester }) {
      if (!order) throw new SourceUnavailable('Orders are not configured.');
      if (!FILTER_VALUE.test(reference)) throw new SourceUnavailable('A reference that cannot stand in a filter.');
      const before = await this.findOrder(reference);
      if (before) return before;
      const answer = await call('PUT', '/case', undefined, {
        Type: 'Case',
        Data: {
          ...order[kind],
          [order.descriptionField]: order.memoType ? summary : `${summary}\n\n${body}`,
          [order.referenceField]: reference,
          ...(order.contactField && requester ? { [order.contactField]: requester } : {}),
        },
        Memo: order.memoType ? { [order.memoType]: { Memo: body, Extension: '.txt' } } : {},
      });
      // The answer names the case; one that does not is read back by the reference.
      const number = scalar(answer?.Data?.Id) ?? (await this.findOrder(reference))?.number;
      if (!number) throw new SourceUnavailable('POB did not say which case it made.');
      return { number };
    },
    async check() {
      await rows('/customer', { field: 'Id', value: 'x', like: true, limit: 1, select: ['Id'] });
    },
  };
}
