// The service desk behind a port, and the one place its records become what Clew is shown (D123). The port speaks the
// desk's own records, the envelopes a typical service-desk API answers with (`{ Type, Data, Memo }`, fixture.mjs); a
// real desk is a second implementation of the same functions, and nothing in connector.mjs changes. The in-memory
// fixture below implements all of it; `pobDesk` at the end answers what a person holds from POB (D151).
//
//   listRequests({ requester } | { contact })  the cases a person made, or the cases made for them: every open one, and
//                                               closed ones too (how many is the desk's choice)
//   getRequest(number)                          one case by the desk's number, or null
//   createRequest({ requester, contact, item, note, reference, digest })
//                                               files an order from the catalogue and answers the case; a `reference`
//                                               the desk has filed before answers that case and files nothing, so an
//                                               order sent twice under one operation id is one order. The desk keeps
//                                               the `digest` of the order with the reference (as an external reference
//                                               field would), so the connector can tell the same order sent again from
//                                               another caller's or another input under the same id
//   findByReference(reference)                  the case filed under a reference, or null
//   addComment({ number, author, text, reference, digest })
//                                               adds the person's comment to a case and answers the case; a
//                                               `reference` the desk has a comment under answers that case and adds
//                                               nothing, as an order sent twice does, with the `digest` kept beside it
//   findCommentByReference(reference)           the case and the comment added under a reference, or null
//   listEquipment(person)                       what is registered to a person, `{ items, complete }`: configuration items,
//                                               and with a desk that invoices, the services the person holds with
//                                               their price. `complete` is false when the desk may have cut the list
//   catalogueItem(item)                         the desk's entry for an orderable value: category, group, lead days
//   listUnitServices(unit)                      what a unit pays for, `{ accounts, items, complete }`: the services on
//                                               the unit's cost centres, each with its price and whether a person is
//                                               registered on it; null for a unit the desk has no cost centre for.
//                                               Only a desk that invoices answers it
//
//   listErrands(person)                        the open cases the person handles, each `{ serviceCase, relation }`:
//                                               `assigned` to them, or waiting unassigned in a `group` they belong to
//   getErrand(id, person)                       one case the person handles, closed or not, with the reporter's own
//                                               text as its `Memo`; null for a case that is not theirs to handle
//   reportFault({ reporter, title, description, placeId, computerId, reference })
//                                               files a fault report with the person as its reporter and answers the
//                                               case; a `reference` the desk has filed before answers that case
//   faultLinks                                  `{ place, computer }`: whether the desk keeps a reference to the place
//                                               (`placeId`, from `listPlaces`) and to the computer (`computerId`, an
//                                               item's `InventoryNumber`) of a fault report, beside its text. A desk
//                                               that does not say is sent neither
//   listPlaces()                                every place the desk has, `{ places, complete }`, each `{ id, name, numbered?,
//                                               description?, street?, town? }`: what the place of a fault report is
//                                               searched among. Only a desk that says `servicedesk.places`
//   reporterOf(person)                          'one' when the person can stand as a reporter, 'none' or 'ambiguous'
//                                               when the desk does not have exactly one record of them. A desk that
//                                               knows everyone by their user name need not answer it
//
// `getRequest` is asked with the person as its second argument: a desk that keeps its own records of people (POB)
// answers the case only when it is that person's, with `Data.Requester` set to them; the fixture, which keeps the user
// name on the case, answers any case and the connector compares.
//
// A desk need not answer all of it: `supports` names the capabilities a desk stands behind (every one, when it is
// left out), and the connector declares no more than that. `pobDesk` below answers what a person holds and pays for,
// and with the installation's case settings the errands a person handles and what they reported (D151, cases.mjs).
//
// Every function answers a promise, as a desk over HTTP would. Who may see what is not the port's: the connector checks
// that a case is the caller's own and that Clew vouched for the person an order or a read names (D117).
import { caseDesk } from './cases.mjs';
import { CATALOGUE, FAULT, GROUPS, PLACES, addDays, caseNumber, dateIn, seed } from './fixture.mjs';
import { SOURCE } from './manifest.mjs';
import { Ambiguous } from './pob.mjs';

/** The connector's id, the first part of every ref. */
const ID = 'servicedesk';

/**
 * What each of the desk's statuses means: for the person who waits (D123 item 3) the shared `state` and the desk's own
 * word for it in Swedish, and for the person who handles the case what kind of status it is (cases.mjs `STATUS_KINDS`).
 * A status the table does not know counts as being handled, under its own name.
 */
export const STATUSES = {
  Registered: { state: 'new', kind: 'new', word: 'Mottagen' },
  'In Progress': { state: 'active', kind: 'open', word: 'Pågår' },
  Ordered: { state: 'active', kind: 'waiting-other', word: 'Beställd från leverantör' },
  'In Delivery': { state: 'active', kind: 'waiting-other', word: 'Under leverans' },
  'Awaiting Customer': { state: 'waiting-on-me', kind: 'waiting-reporter', word: 'Väntar på ditt svar' },
  'Ready for Pickup': { state: 'waiting-on-me', kind: 'waiting-reporter', word: 'Klar att hämta' },
  Delivered: { state: 'closed', kind: 'closed', word: 'Levererad' },
  Resolved: { state: 'closed', kind: 'closed', word: 'Löst' },
  Cancelled: { state: 'closed', kind: 'closed', word: 'Makulerad' },
};
/** What a case is, in the person's words: an order or a fault report. */
const KIND = { 'Service Request': 'Beställning', Incident: 'Felanmälan' };
/** What the handler of a case reads for a status the person who waits reads as theirs to answer. */
const HANDLER_WORDS = { 'Awaiting Customer': 'Väntar på användaren', 'Ready for Pickup': 'Väntar på avhämtning' };

const fold = value => String(value).toLowerCase();
const nonEmpty = value => (typeof value === 'string' && value.trim() ? value.trim() : undefined);
const clip = (value, limit) => (value.length <= limit ? value : value.slice(0, limit - 1).trimEnd() + '…');
const shortDay = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', timeZone: 'Europe/Stockholm' });

// ---- The mapping: the desk's records as Clew's rows. The only code that reads `Data`. ----

/**
 * What a case's status means. A desk whose statuses are an installation's own says the kind and its own word on the
 * record (`StatusKind`, `StatusWord`, cases.mjs); the fixture's statuses are the table above. For the person who
 * reported it, a case waits on them when the desk has asked them something, and otherwise on the desk, whatever the
 * desk in turn waits for.
 */
function meaningOf(serviceCase) {
  const data = serviceCase.Data;
  if (!data.StatusKind) {
    const known = STATUSES[data.Status];
    return known ?? { state: 'active', kind: 'open', word: String(data.Status) };
  }
  const kind = data.StatusKind;
  const state =
    kind === 'closed'
      ? 'closed'
      : kind === 'waiting-reporter'
        ? 'waiting-on-me'
        : kind === 'new' && !data.SuspendedTo
          ? 'new'
          : 'active';
  return { state, kind, word: nonEmpty(data.StatusWord) ?? String(data.Status) };
}
/** The one text of a case a list shows: its number, its category and what it is. Never the subject, never a name. */
const labelOf = serviceCase => {
  const data = serviceCase.Data;
  const what = [data.Category, data.TypeName ?? KIND[serviceCase.Type] ?? 'Ärende'].filter(Boolean).join(', ');
  return `${data.Number} · ${what}`;
};
/** What a ref of this connector names a case by: the desk's id where it has one besides its number. */
const idOf = serviceCase => serviceCase.Data.Id ?? serviceCase.Data.Number;
const CASE_ID = '[A-Za-z0-9-]{1,80}';

export const isOpen = serviceCase => meaningOf(serviceCase).state !== 'closed';
export const requestRef = serviceCase => `request:${ID}:${idOf(serviceCase)}`;
/** The desk's number or id in a request ref this connector made, or undefined. */
export const numberOf = ref => new RegExp(`^request:servicedesk:(${CASE_ID})$`).exec(String(ref))?.[1];
/** The same in an errand ref. */
export const errandIdOf = ref => new RegExp(`^errand:servicedesk:(${CASE_ID})$`).exec(String(ref))?.[1];
/** Whether a case is an order or a fault report, where the desk's type says which; undefined where it does not. */
export const kindOfCase = serviceCase =>
  serviceCase.Type === 'Incident' ? 'fault' : serviceCase.Type === 'Service Request' ? 'order' : undefined;

/**
 * One case as a row of the requests profile (D123): the number and the type, never the subject, the description or a
 * name; the shared state and the desk's own word for its status; when it was made and, where the desk promises one, the
 * day it is expected.
 */
export function requestRow(serviceCase) {
  const data = serviceCase.Data;
  const meaning = meaningOf(serviceCase);
  return {
    ref: requestRef(serviceCase),
    label: labelOf(serviceCase),
    state: meaning.state,
    status: meaning.word,
    since: new Date(data.OpenedAt).toISOString(),
    ...(data.ExpectedOn && meaning.state !== 'closed' ? { expectedAt: data.ExpectedOn } : {}),
    ...(data.Link ? { link: data.Link } : {}),
  };
}
/** When a comment was added, as the history says it: "4 december 2026 kl. 10:00". */
const commentDay = new Intl.DateTimeFormat('sv-SE', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'Europe/Stockholm',
});
const commentTime = new Intl.DateTimeFormat('sv-SE', {
  hour: '2-digit',
  minute: '2-digit',
  timeZone: 'Europe/Stockholm',
});
const commentWhen = at => {
  const date = new Date(at);
  return Number.isNaN(date.getTime()) ? undefined : `${commentDay.format(date)} kl. ${commentTime.format(date)}`;
};
/** How many characters of a case's history a read carries: the newest entries stay whole, the oldest is clipped. */
export const HISTORY_MAX = 12000;
/**
 * A case's history, oldest first, entries apart by a line of `---` (a `long-text` value, D164): its own text and, for
 * a desk that keeps comments beside it, the person's comments, each under when it was written. A desk that keeps them
 * in the text itself (`CommentsInMemo`, POB) has them there already. Too long a history loses the start of its
 * oldest entries, never the newest.
 */
function historyOf(serviceCase) {
  const data = serviceCase.Data;
  const own = nonEmpty(serviceCase.Memo);
  const comments = data.CommentsInMemo
    ? []
    : (data.Comments ?? []).flatMap(comment => {
        const said = nonEmpty(comment.Text);
        if (!said) return [];
        const when = comment.At && commentWhen(comment.At);
        return [`${when ? `Din kommentar, ${when}:` : 'Din kommentar:'}\n\n${said}`];
      });
  const history = [...(own ? [own] : []), ...comments].join('\n\n---\n\n');
  if (!history) return undefined;
  return history.length <= HISTORY_MAX ? history : '…' + history.slice(history.length - HISTORY_MAX + 1).trimStart();
}
/**
 * One case with its free text, for the person who made it: the row, the group handling it, the subject, its history
 * with the person's comments in it, and what the desk wrote last (D137).
 */
export function requestDetail(serviceCase) {
  const data = serviceCase.Data;
  const latest = nonEmpty(data.Notes?.at(-1)?.Text);
  const description = historyOf(serviceCase);
  const group = nonEmpty(data.ResponsibleGroup);
  return {
    ...requestRow(serviceCase),
    ...(group ? { group: clip(group, 120) } : {}),
    title: clip(nonEmpty(data.Subject) ?? nonEmpty(data.Category) ?? data.Number, 200),
    ...(description ? { description } : {}),
    ...(latest ? { latest: clip(latest, 1000) } : {}),
  };
}
/**
 * One case as a row of the errand profile (D89), for the person who handles it: `relation` is how it is theirs,
 * `assigned` to them or waiting in their `group`. The shared state says whose move it is: an errand assigned to the
 * person waits on them unless it is parked or waits for someone else; one in their group's queue is new or active.
 * `since` is when it last changed. `now` tells a parking that has passed from one that holds.
 */
export function errandRow(serviceCase, relation, now = Date.now()) {
  const data = serviceCase.Data;
  const meaning = meaningOf(serviceCase);
  const kind = meaning.kind;
  const parked = !!data.SuspendedTo && Date.parse(data.SuspendedTo) > now;
  const state =
    kind === 'closed'
      ? 'closed'
      : parked || kind === 'waiting-other' || kind === 'waiting-reporter'
        ? 'waiting-on-others'
        : relation === 'assigned'
          ? 'waiting-on-me'
          : kind === 'new'
            ? 'new'
            : 'active';
  // Who the errand waits on, in the handler's words, where the errand says so.
  const waitingOn =
    state === 'closed'
      ? undefined
      : parked
        ? `Parkerat till ${shortDay.format(new Date(data.SuspendedTo))}`
        : state === 'waiting-on-me'
          ? 'Dig'
          : kind === 'waiting-reporter'
            ? 'Anmälaren'
            : relation === 'group'
              ? 'Din grupp'
              : undefined;
  return {
    ref: `errand:${ID}:${idOf(serviceCase)}`,
    label: labelOf(serviceCase),
    state,
    status: HANDLER_WORDS[data.StatusKind ? '' : data.Status] ?? meaning.word,
    since: new Date(data.ChangedAt ?? data.OpenedAt).toISOString(),
    area: nonEmpty(data.ResponsibleGroup) ?? SOURCE,
    ...(waitingOn ? { waitingOn } : {}),
    ...(data.Link ? { link: data.Link } : {}),
  };
}
/** One errand with the reporter's own text, for the person who handles it. */
export function errandDetail(serviceCase, relation, now = Date.now()) {
  const title = nonEmpty(serviceCase.Data.Subject);
  const description = nonEmpty(serviceCase.Memo);
  return {
    ...errandRow(serviceCase, relation, now),
    ...(title ? { title: clip(title, 200) } : {}),
    ...(description ? { description: clip(description, 4000) } : {}),
  };
}
/**
 * One configuration item or service as a row of what a person holds: what it is, the model or the service, the
 * inventory number where there is one, since when, and where the desk invoices it, its price and what the price is for.
 */
export const equipmentRow = item => ({
  ref: `equipment:${ID}:${item.Data.Id ?? item.Data.InventoryNumber}`,
  kind: item.Data.Kind,
  model: item.Data.Model,
  ...(item.Data.InventoryNumber ? { inventoryNumber: item.Data.InventoryNumber } : {}),
  since: item.Data.AssignedOn,
  ...(item.Data.Hardware ? { hardware: item.Data.Hardware } : {}),
  ...(item.Data.Article ? { article: item.Data.Article } : {}),
  ...(item.Data.SerialNumber && item.Data.Hardware ? { serial: item.Data.SerialNumber } : {}),
  ...(item.Data.Designation ? { designation: item.Data.Designation } : {}),
  ...(typeof item.Data.Shared === 'boolean' ? { shared: item.Data.Shared ? 'Gemensam' : 'Personlig' } : {}),
  ...(item.Data.Quantity > 1 ? { quantity: item.Data.Quantity } : {}),
  ...(typeof item.Data.Price === 'number' ? { price: item.Data.Price } : {}),
  ...(item.Data.PricePeriod ? { period: `per ${item.Data.PricePeriod}` } : {}),
});
/**
 * What a list of such records costs for a year, or undefined when that cannot be said: the list was cut, or a record
 * has no price or a price for something other than a year. A sum over part of a list is never answered (D151 item 9).
 */
export const yearlyCost = ({ items, complete }) =>
  complete && items.length && items.every(i => typeof i.Data.Price === 'number' && i.Data.PricePeriod === 'år')
    ? Math.round(items.reduce((sum, i) => sum + i.Data.Price, 0) * 100) / 100
    : undefined;

// ---- The fixture: the desk's records in the connector's own store, seeded from today. ----

/**
 * The made-up desk over the fixture's store (state.mjs): its records are seeded relative to `clock` on first use and
 * kept under `records`. `advance` is the fixture's own, never the port's: it moves a case forward as the desk's staff
 * would, so a developer or a test can see a card wait and resolve.
 */
export function fixtureDesk({ state, clock = () => new Date() }) {
  const today = () => dateIn(clock());
  const now = () => clock().toISOString();
  if (!state.get('records')) state.set('records', seed(today()));
  const records = () => state.get('records');
  const byOpened = (a, b) => Date.parse(b.Data.OpenedAt) - Date.parse(a.Data.OpenedAt);
  /** How a case is a person's to handle: `assigned` to them, in their `group` with no handler, or not at all. */
  const handles = (serviceCase, person) => {
    const data = serviceCase.Data;
    if (data.Handler) return fold(data.Handler) === fold(person) ? 'assigned' : undefined;
    return (GROUPS[data.ResponsibleGroup] ?? []).some(member => fold(member) === fold(person)) ? 'group' : undefined;
  };

  return {
    async listRequests({ requester, contact }) {
      const who = requester ?? contact;
      if (typeof who !== 'string') return [];
      const field = requester !== undefined ? 'Requester' : 'Contact';
      return records()
        .cases.filter(c => fold(c.Data[field]) === fold(who))
        .sort(byOpened);
    },
    async getRequest(number) {
      return records().cases.find(c => c.Data.Number === number) ?? null;
    },
    async findByReference(reference) {
      return (reference && records().cases.find(c => c.Data.Reference === reference)) ?? null;
    },
    async createRequest({ requester, contact, item, note, reference, digest }) {
      return state.transaction(() => {
        const all = records();
        const filed = reference && all.cases.find(c => c.Data.Reference === reference);
        if (filed) return filed;
        const entry = CATALOGUE[item];
        if (!entry) throw new Error('The catalogue has no such item.');
        const day = today();
        all.sequence += 1;
        const created = {
          Type: 'Service Request',
          Data: {
            Number: caseNumber(day, all.sequence),
            Status: 'Registered',
            Category: entry.Category,
            Subject: entry.Subject,
            Item: item,
            ResponsibleGroup: entry.ResponsibleGroup,
            Contact: contact,
            Requester: requester,
            OpenedAt: now(),
            ExpectedOn: addDays(day, entry.LeadDays),
            ...(reference ? { Reference: reference, ReferenceDigest: digest ?? null } : {}),
            Notes: [],
          },
          Memo: note ?? '',
        };
        all.cases.push(created);
        state.set('records', all);
        return created;
      });
    },
    async addComment({ number, author, text, reference, digest }) {
      return state.transaction(() => {
        const all = records();
        const found = all.cases.find(c => c.Data.Number === number);
        if (!found) return null;
        const filed = reference && found.Data.Comments?.find(c => c.Reference === reference);
        if (filed) return found;
        found.Data.Comments = [
          ...(found.Data.Comments ?? []),
          {
            At: now(),
            Author: author,
            Text: text,
            ...(reference ? { Reference: reference, ReferenceDigest: digest ?? null } : {}),
          },
        ];
        state.set('records', all);
        return found;
      });
    },
    async findCommentByReference(reference) {
      if (!reference) return null;
      for (const serviceCase of records().cases) {
        const comment = serviceCase.Data.Comments?.find(c => c.Reference === reference);
        if (comment) return { serviceCase, comment };
      }
      return null;
    },
    async listEquipment(person) {
      return {
        items: records().items.filter(i => typeof person === 'string' && fold(i.Data.AssignedTo) === fold(person)),
        complete: true,
      };
    },
    async catalogueItem(item) {
      const entry = CATALOGUE[item];
      return entry ? { ...entry, ExpectedOn: addDays(today(), entry.LeadDays) } : null;
    },
    // The handler's view (D89): the desk's staff are members of its groups (fixture.mjs `GROUPS`). A case is a
    // person's to handle when it names them as its handler, or names nobody and waits in a group they belong to.
    async listErrands(person) {
      if (typeof person !== 'string') return [];
      return records()
        .cases.map(serviceCase => ({ serviceCase, relation: handles(serviceCase, person) }))
        .filter(({ serviceCase, relation }) => relation && isOpen(serviceCase))
        .sort((a, b) => byOpened(a.serviceCase, b.serviceCase));
    },
    async getErrand(id, person) {
      const serviceCase = records().cases.find(c => c.Data.Number === id);
      const relation = serviceCase && typeof person === 'string' ? handles(serviceCase, person) : undefined;
      return relation ? { serviceCase, relation } : null;
    },
    async listPlaces() {
      return { places: PLACES, complete: true };
    },
    /** What a reported fault becomes at the desk, in its own words. */
    faultKind: `${KIND.Incident}, ${FAULT.Category}`,
    async reportFault({ reporter, title, description, reference }) {
      return state.transaction(() => {
        const all = records();
        const filed = reference && all.cases.find(c => c.Data.Reference === reference);
        if (filed) return filed;
        const day = today();
        all.sequence += 1;
        const created = {
          Type: 'Incident',
          Data: {
            Number: caseNumber(day, all.sequence),
            Status: 'Registered',
            Category: FAULT.Category,
            Subject: title,
            ResponsibleGroup: FAULT.ResponsibleGroup,
            Contact: reporter,
            Requester: reporter,
            OpenedAt: now(),
            ...(reference ? { Reference: reference } : {}),
            Notes: [],
          },
          Memo: description,
        };
        all.cases.push(created);
        state.set('records', all);
        return created;
      });
    },
    /**
     * The fixture's own: move a case to `active`, `waiting-on-me` or `closed`, as the desk's staff would, with the note
     * they would write. Answers the case, or null for a number the desk does not have.
     */
    advance(number, to) {
      return state.transaction(() => {
        const all = records();
        const found = all.cases.find(c => c.Data.Number === number);
        if (!found) return null;
        const data = found.Data;
        if (to === 'active') data.Status = 'In Progress';
        if (to === 'waiting-on-me') {
          data.Status = 'Awaiting Customer';
          data.Notes.push({ At: now(), Text: 'Servicedesken behöver ett svar från dig för att gå vidare.' });
        }
        if (to === 'closed') {
          data.Status = found.Type === 'Incident' ? 'Resolved' : 'Delivered';
          data.Notes.push({
            At: now(),
            Text: found.Type === 'Incident' ? 'Felet är åtgärdat.' : 'Beställningen är levererad.',
          });
          data.ClosedAt = now();
        } else delete data.ClosedAt;
        state.set('records', all);
        return found;
      });
    },
  };
}

// ---- POB: what a person holds, read from POB's service agreements (pob.mjs). ----

/** How long a person's record in POB is kept: its id, nothing of what they hold. */
const PERSON_TTL = 300_000;
const PERSON_LIMIT = 2000;
/** How many people or customer records one question to POB names: a filter is a condition for each. */
const GROUP = 50;
/**
 * How long what a person holds is kept. One page of Clew asks for the summary and the list at the same moment, and a
 * page that stands open asks again whenever anything changes for the person, so without it one reader is a stream of
 * reads of POB. What a person holds changes by the day. Nothing is kept beyond it.
 */
const HELD_TTL = 300_000;
/** How long a cost centre's services are kept: what a unit pays for changes by the day, and the read is a slow one. */
const UNIT_TTL = 300_000;
/** How long the desk's places are kept: they change seldom, and a search asks for them at every pause in the writing. */
const PLACES_TTL = 3_600_000;

/**
 * The desk over POB's API (`createPobServices`, pob.mjs): a person is the one customer record that carries their
 * account, and what they hold is the service agreements on that record, each with the service, its type, the item it is
 * for, its price and what the price is for. With `cases`, the installation's case settings, it also answers the
 * errands a person handles, what they reported and, where switched on, the fault report (cases.mjs); what it stands
 * behind it says in `supports`. Two records for one account throw pob.mjs's `Ambiguous`; a POB that does not answer
 * throws its `SourceUnavailable`.
 */
export function pobDesk({
  api,
  unitAccounts = {},
  unitOrganisations = {},
  orders = 'off',
  cases,
  places: searchPlaces = false,
  now = () => Date.now(),
}) {
  if (orders === 'send' && !api.orders)
    throw new Error('Orders cannot be sent: the case fields are not configured (POB_ORDER_REFERENCE_FIELD).');
  // The errands a person handles, what they reported and the fault report (cases.mjs), where the installation has
  // said which case types Clew may read. `cases.source` is the case port: POB's API unless a test passes another.
  const errands = cases ? caseDesk({ ...cases, cases: cases.source ?? api.cases, now }) : undefined;
  /** What is kept under a key until it is too old: a promise, so everyone who asks meanwhile shares the one read. */
  const kept = (map, key) => {
    const entry = map.get(key);
    if (entry && entry.until <= now()) map.delete(key);
    return map.get(key)?.answer;
  };
  /** Keeps a read's answer under a key for `ttl`. An outage is not kept: the next question asks again. */
  const keep = (map, key, answer, ttl, limit = Infinity) => {
    map.set(key, { answer, until: now() + ttl });
    answer.catch(() => map.get(key)?.answer === answer && map.delete(key));
    if (map.size > limit) map.delete(map.keys().next().value);
    return answer;
  };
  const people = new Map();
  const held = new Map();
  const units = new Map();
  const things = new Map();
  const owners = new Map();
  const places = new Map();
  /** An account that can be asked for at all: anything else is nobody the desk knows. */
  const askable = account => /^[A-Za-z0-9._@-]{1,128}$/.test(account);
  const chunks = (list, size) =>
    Array.from({ length: Math.ceil(list.length / size) }, (_, i) => list.slice(i * size, (i + 1) * size));

  /**
   * The customer record of each account, in lower case: those not asked about lately are found in one call to POB for
   * every GROUP of them. An account two records carry is not kept, so it is asked about again next time.
   */
  async function records(accounts) {
    const unknown = accounts.filter(account => !kept(people, account));
    for (const group of chunks(unknown, GROUP)) {
      const answer = api.people(group);
      for (const account of group) {
        const one = keep(
          people,
          account,
          answer.then(all => all.get(account) ?? { status: 'none' }),
          PERSON_TTL,
          PERSON_LIMIT,
        );
        one
          .then(found => found.status === 'ambiguous' && people.get(account)?.answer === one && people.delete(account))
          .catch(() => {});
      }
    }
    return new Map(await Promise.all(accounts.map(async account => [account, await people.get(account).answer])));
  }
  /** What each customer record holds: those not read lately in one call to POB for every GROUP of them. */
  async function services(ids) {
    const fresh = ids.filter(id => !kept(held, id));
    for (const group of chunks(fresh, GROUP)) {
      const answer = api.servicesOf(group);
      for (const id of group)
        keep(
          held,
          id,
          answer.then(all => all.get(id)),
          HELD_TTL,
        );
    }
    return new Map(await Promise.all(ids.map(async id => [id, await held.get(id).answer])));
  }
  /** What each item is, by its id: those not read lately in one call to POB for every GROUP of them. */
  async function details(ids) {
    const asked = [...new Set(ids.filter(askable))];
    const fresh = asked.filter(id => !kept(things, id));
    for (const group of chunks(fresh, GROUP)) {
      const answer = api.items(group);
      for (const id of group)
        keep(
          things,
          id,
          answer.then(all => all.get(id)),
          HELD_TTL,
        );
    }
    return new Map(await Promise.all(asked.map(async id => [id, await things.get(id).answer])));
  }
  /** Whose account each customer record is, by its id, kept as long as a cost centre's services are. */
  async function holders(ids) {
    const asked = [...new Set(ids.filter(askable))];
    const fresh = asked.filter(id => !kept(owners, id));
    for (const group of chunks(fresh, GROUP)) {
      const answer = api.customers(group);
      for (const id of group)
        keep(
          owners,
          id,
          answer.then(all => all.get(id)),
          UNIT_TTL,
        );
    }
    return new Map(await Promise.all(asked.map(async id => [id, await owners.get(id).answer])));
  }
  /** One cost centre's services, read once for everyone who asks within UNIT_TTL. */
  const costCentre = account => kept(units, account) ?? keep(units, account, api.unitServices(account), UNIT_TTL);

  const serviceOf = (a, person) => ({
    Type: 'Service Agreement',
    Data: {
      Id: a.id,
      Kind: a.type ?? 'Tjänst',
      Model: a.service,
      ...(a.item ? { InventoryNumber: a.item } : {}),
      ...(person ? { AssignedTo: person } : {}),
      AssignedOn: a.since,
      // What the agreement costs, for all it is for: POB's price is for one (D166).
      Price: Math.round(a.price * (a.quantity ?? 1) * 100) / 100,
      ...((a.quantity ?? 1) > 1 ? { Quantity: a.quantity, UnitPrice: a.price } : {}),
      ...(a.period ? { PricePeriod: a.period } : {}),
    },
    Memo: '',
  });
  /**
   * What each of several people holds: a map from each person as asked to `{ items, complete }`, or to
   * `{ ambiguous: true }` for an account two records carry. A page that asks about a whole group is two calls to POB
   * for the group, not two a person.
   */
  async function listEquipmentFor(persons) {
    const accounts = [...new Set(persons.filter(p => typeof p === 'string' && askable(p)).map(fold))];
    const found = await records(accounts);
    const ids = [...new Set([...found.values()].filter(f => f.status === 'one').map(f => f.id))];
    const all = await services(ids);
    return new Map(
      persons.map(person => {
        const record = typeof person === 'string' ? found.get(fold(person)) : undefined;
        if (record?.status === 'ambiguous') return [person, { ambiguous: true }];
        if (record?.status !== 'one') return [person, { items: [], complete: true }];
        const { agreements, complete } = all.get(record.id);
        return [person, { items: agreements.map(a => serviceOf(a, person)), complete }];
      }),
    );
  }
  return {
    supports: [
      'servicedesk.person',
      'servicedesk.equipment',
      'servicedesk.mine',
      'servicedesk.costs',
      'servicedesk.costsByUnit',
      'servicedesk.costsByPerson',
      'servicedesk.attention',
      'servicedesk.holder',
      'servicedesk.service',
      // A manager orders the desk to end or move services only where the installation has turned orders on.
      ...(orders === 'off'
        ? []
        : [
            'servicedesk.endServices',
            'servicedesk.endServicesEffect',
            'servicedesk.moveServices',
            'servicedesk.moveServicesEffect',
            'servicedesk.moveSelected',
            'servicedesk.moveSelectedEffect',
            'servicedesk.toActOn',
            'servicedesk.prepareMove',
            'servicedesk.prepareEnd',
            'servicedesk.lookup',
          ]),
      ...(errands ? ['servicedesk.errands', 'servicedesk.errand', 'servicedesk.requests', 'servicedesk.request'] : []),
      // A person comments on a case they reported where the installation has turned comments on.
      ...(errands?.addComment
        ? ['servicedesk.comment', 'servicedesk.commentEffect', ...(orders === 'off' ? ['servicedesk.lookup'] : [])]
        : []),
      ...(errands?.reportFault
        ? ['servicedesk.reportFault', 'servicedesk.createCase', 'servicedesk.createEffect']
        : []),
      // The place of a fault report, and the place an ended service's equipment is fetched from, are searched among
      // POB's places where the installation has said so.
      ...(searchPlaces && (errands?.reportFault || orders !== 'off') ? ['servicedesk.places'] : []),
    ],
    ...(errands ?? {}),
    /** Every place POB has, read once for everyone who searches within PLACES_TTL (D163). */
    ...(searchPlaces ? { listPlaces: () => kept(places, 'all') ?? keep(places, 'all', api.places(), PLACES_TTL) } : {}),
    /** POB invoices what a person holds, so the reads word it as services with a price. */
    prices: true,
    /** Whether orders to the desk are off, walked without sending (`dry`), or sent. */
    orders,
    /**
     * How many units are read at once: as many as POB is sent calls at once. A unit is several calls (its cost centres,
     * then the records of the people on them), and each waits its turn behind every call asked before it. Asked for
     * all at once, no unit is whole until the last cost centre of the last unit is read.
     */
    parallel: api.inFlight ?? 1,
    /** Runs a read as the desk's background work: its calls wait behind those a person is waiting for. */
    background: read => (api.background ? api.background(read) : read()),
    /** The responsibility numbers of a unit's cost centres, as the installation names them; none for a unit it does not. */
    accountsOf: unit => (Object.hasOwn(unitAccounts, unit) ? [...unitAccounts[unit]] : []),
    /** The customer record of the person who asks, for the order's contact; nothing when the desk has not exactly one. */
    async requesterOf(account) {
      if (typeof account !== 'string' || !askable(account)) return undefined;
      const found = (await records([fold(account)])).get(fold(account));
      return found?.status === 'one' ? found.id : undefined;
    },
    /** The cases the desk filed under one decision's references, where orders are sent; none in a dry run. */
    async findOrders(prefix) {
      return orders === 'send' ? api.findOrders(prefix) : [];
    },
    /** Whether an order's case refers to the item it is about and to the place it is fetched from. */
    orderLinks: orders === 'send' ? api.orderLinks : { item: false, place: false },
    /**
     * An order to the desk (D151 item 7): a case in POB about one agreement, created once per reference. In a dry run
     * nothing is sent and the answer says so; what the manager is shown and what Clew records are otherwise the same.
     */
    async placeOrder(order) {
      if (orders === 'send') return api.placeOrder(order);
      if (orders === 'dry') return { dry: true };
      throw new Error('Orders are off.');
    },
    listEquipmentFor,
    /**
     * What each of several items is, by its id (D166): the same details a person's list has, its designation (a
     * computer's name) among them, read as that list reads them. An id POB does not answer is absent.
     */
    async describeItems(ids) {
      const what = await details(ids);
      return new Map([...what].filter(([, item]) => item));
    },
    /** One person's services, each with what the item it is for is: the list a person opens, not a count. */
    async listEquipment(person) {
      const answer = (await listEquipmentFor([person])).get(person);
      if (answer.ambiguous) throw new Ambiguous();
      const what = await details(answer.items.map(i => i.Data.InventoryNumber).filter(Boolean));
      for (const { Data: data } of answer.items) {
        const item = data.InventoryNumber && what.get(data.InventoryNumber);
        if (!item) continue;
        if (item.kind) data.Hardware = item.kind;
        if (item.article) data.Article = item.article;
        if (item.serial) data.SerialNumber = item.serial;
        if (item.designation) data.Designation = item.designation;
        if (item.shared !== undefined) data.Shared = item.shared;
      }
      return answer;
    },
    /**
     * What a unit pays for: the services on the cost centres the installation names for the unit (`unitAccounts`, the
     * unit's id to its responsibility numbers), one read a cost centre, one at a time. `Registered` says whether POB
     * has a person on the agreement; who it is, is not answered. Null for a unit without a cost centre.
     */
    async listUnitServices(unit) {
      const accounts = Object.hasOwn(unitAccounts, unit) ? unitAccounts[unit] : undefined;
      if (!accounts?.length) return null;
      const items = [];
      let complete = true;
      for (const account of accounts) {
        const answer = await costCentre(account);
        complete &&= answer.complete;
        for (const a of answer.agreements) {
          const item = serviceOf(a);
          // The type as POB has it, or none: a made-up word would split one service into two rows.
          item.Data.Kind = a.type;
          item.Data.Account = account;
          item.Data.Registered = !!a.customer;
          if (a.customer) item.Data.Customer = a.customer;
          if (a.holder) item.Data.Holder = a.holder;
          items.push(item);
        }
      }
      return { accounts, items, complete };
    },
    /**
     * The same, with whose account each registered person's record is (`HolderAccount`) and whether POB marks the
     * record as no longer in use (`HolderInactive`): one more call to POB for every GROUP of records. An account two
     * of the records carry is nobody's here. Where the installation names the unit's organisations in POB
     * (`unitOrganisations`), a person POB has in another organisation is marked (`HolderElsewhere`) with that
     * organisation (`HolderOrganisation`): they belong to another unit and their services are still paid for here.
     * A person without an organisation, and a unit without any named, mark nobody.
     */
    async listUnitHolders(unit) {
      const held = await this.listUnitServices(unit);
      if (!held) return null;
      const who = await holders(held.items.map(i => i.Data.Customer).filter(Boolean));
      const carried = new Map();
      for (const found of who.values())
        if (found?.account) carried.set(fold(found.account), (carried.get(fold(found.account)) ?? 0) + 1);
      const own = Object.hasOwn(unitOrganisations, unit) ? unitOrganisations[unit].map(fold) : [];
      return {
        ...held,
        // Whether the desk can tell who belongs to another unit here at all.
        tellsElsewhere: own.length > 0,
        items: held.items.map(item => {
          const found = item.Data.Customer ? who.get(item.Data.Customer) : undefined;
          const account = found?.account && carried.get(fold(found.account)) === 1 ? found.account : undefined;
          const elsewhere =
            own.length > 0 && !found?.inactive && !!found?.organisation && !own.includes(fold(found.organisation.id));
          return {
            ...item,
            Data: {
              ...item.Data,
              ...(account ? { HolderAccount: account } : {}),
              ...(found?.inactive ? { HolderInactive: true } : {}),
              ...(found?.organisation ? { HolderOrganisation: found.organisation } : {}),
              ...(elsewhere ? { HolderElsewhere: true } : {}),
            },
          };
        }),
      };
    },
  };
}
