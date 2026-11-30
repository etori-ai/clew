// The service-desk fixture's handlers and HTTP boundary. manifest.mjs owns the contract, desk.mjs the source port and
// the one mapping from the desk's records to Clew's rows, fixture.mjs the generated records, state.mjs the store.
// Independently runnable with Node; imports nothing from the rest of the repository (D21).
//
// The desk knows a person by their user name (`actor.userName`, the directory's, D68), the same key Clew asks about a
// person with (D97). Who may be asked about is Clew's (D117): an order, its effect, the summary and the equipment answer
// only a key the verified request vouches for as the caller themself or a manager's direct report. What the person made
// is theirs alone: the list, one request and a comment on one (D137) answer the caller's own and nobody else's, and a
// manager reading the summary about a report counts only what someone else ordered on the report's behalf. A caller
// without a user name is refused, never answered as someone who has nothing.
import { createHash } from 'node:crypto';
import { createVerifier } from './verification.mjs';
import {
  manifest,
  manifestFor,
  ADMITS,
  CATALOGUE,
  COMMENT_MAX,
  CONNECTOR,
  DEFAULT_AUDIENCE,
  KEYS_MAX,
  SOURCE,
  STATES,
} from './manifest.mjs';
import { shortDate } from './fixture.mjs';
import { equipmentRow, fixtureDesk, isOpen, numberOf, requestDetail, requestRow, yearlyCost } from './desk.mjs';
import { ACCOUNT_PATTERN, createTokenVerifier } from './identity.mjs';
import { Ambiguous, SourceUnavailable } from './pob.mjs';
import { memoryState } from './state.mjs';

export { manifest };

class Invalid extends Error {}
class Denied extends Error {}
class NotFound extends Error {}
class Conflict extends Error {}
/** The person's own token did not prove who they are (D151 item 3). Its message is one of REFUSALS' keys. */
class Refusal extends Error {}
/** The realism switches, process configuration only (never a route): what a real source does to a connector now and then. */
export const FAULTS = ['', 'unavailable', 'slow', 'unauthorized', 'conflict', 'crash-after-commit'];
/** The states a request can be moved to on the fixture's own route. */
export const ADVANCES = ['active', 'waiting-on-me', 'closed'];
const FIXTURE_ROUTE = '/fixture/requests/';

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (code, message, status) => json({ error: { code, message } }, status);
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const fold = value => String(value).toLowerCase();
const CATALOGUE_VALUES = CATALOGUE.map(c => c.value);
const NOTE_MAX = 1000;
const NOT_THERE = 'Personen finns inte i IT-servicedesken, eller så får du inte se uppgifterna.';
/** A caller the desk cannot know: no user name in the assertion. Refused, never answered as someone with nothing. */
const UNKNOWN_CALLER = 'IT-servicedesken känner inte igen dig.';
const SAME_ID = 'Beslutet gäller annat innehåll.';
/** Why a person's own token did not let them through, in their words. */
const REFUSALS = {
  missing: 'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
  refused: 'IT-servicedesken godtar inte din inloggning just nu.',
  'no-user-name': 'Ditt konto i Clew saknar användarnamn, så din inloggning kan inte styrkas mot IT-servicedesken.',
  mismatch: 'Inloggningen mot IT-servicedesken hör till en annan person än den som använder Clew.',
};
const AMBIGUOUS = 'Personens uppgifter i IT-servicedesken är inte entydiga, så de kan inte visas här.';
const TOO_MANY = 'Personen har fler IT-tjänster än som kan visas här.';
const NO_COST_CENTRE = 'Enheten har inget kostnadsställe angivet för IT-servicedesken.';
const UNIT_TOO_MANY = 'Kostnadsstället har fler IT-tjänster än som kan visas här.';
const MANAGERS_ONLY = 'IT-kostnaderna visas för enhetens chef.';
const NOBODY = 'Utan registrerad person';
const NOT_YOUR_UNIT = 'Enheten finns inte bland dem du är chef för.';
const NO_TYPE = 'Utan typ';
const STILL_READ = 'Hämtas från IT-servicedesken';
/** What the prices are, in the person's words. */
const PRICES =
  'Priserna är IT-servicedeskens internpriser, som din enhet betalar. De gäller per år om inget annat står.';
/** What a key figure is about: the agreements that run today. */
const PERIOD = 'Avtal som gäller i dag';
const sentence = words => words.charAt(0).toUpperCase() + words.slice(1) + '.';
/** A cost centre whose read has not come back within the time a page has. */
const PENDING = Symbol('pending');
const money = amount => Math.round(amount * 100) / 100;
/** What a row says when some of its services have a price for something other than a year: they are not in its sum. */
const otherPriced = n =>
  `${n} ${n === 1 ? 'tjänst har' : 'tjänster har'} annat pris än per år och är inte ${n === 1 ? 'medräknad' : 'medräknade'}`;
const nonEmptyText = value => (typeof value === 'string' && value.trim() ? value.trim() : undefined);

/**
 * `state` is the source's own store (SQLite in the service, memory in tests); `clock` is the source's clock; `fault` one
 * of FAULTS; `fixtureKey` opens the fixture's own route that moves a request forward (`POST /fixture/requests/<number>`,
 * outside the protocol, as the HR fixture's feed is): without it the route answers 401. `desk` is the source port
 * (desk.mjs); the fixture over `state` by default. `fresh` reseeds the records.
 *
 * `identity` turns on the check of the person's own token (D151 item 3), which a desk that takes one credential needs:
 * the identity provider's `issuer`, and `jwksUrl` or, in tests, `jwks`. The manifest then declares `delegation` for
 * `audience`, and no call reaches the desk without a token the provider signed for that audience, whose account
 * (`accountClaim`) is the person Clew signed its assertion for.
 */
export function createConnector({
  secret,
  jwks,
  clewUrl = process.env.CLEW_URL ?? '',
  fetch: fetchImpl = globalThis.fetch,
  state = memoryState(),
  clock = () => new Date(),
  fault = '',
  fixtureKey = '',
  fresh = false,
  desk,
  identity,
  audience = DEFAULT_AUDIENCE,
  accountClaim = 'preferred_username',
  log,
  budgetMs = 7000,
} = {}) {
  if (!FAULTS.includes(fault)) throw new Error(`FIXTURE_FAULT must be one of ${FAULTS.filter(Boolean).join(', ')}`);
  const verify = createVerifier({ secret, jwks, clewUrl, fetch: fetchImpl }, CONNECTOR);
  const now = () => clock().toISOString();
  if (fresh) for (const key of state.keys('')) state.delete(key);
  const source = desk ?? fixtureDesk({ state, clock });
  const verifyToken = identity
    ? createTokenVerifier({ ...identity, audience, now: () => clock().getTime() })
    : undefined;
  // What this connector declares: no more than its desk stands behind, and the delegation its identity check needs.
  const declared = manifestFor({
    supports: source.supports,
    audience: verifyToken ? audience : undefined,
    prices: !!source.prices,
  });
  /**
   * Who the request is for, when the person's own token is checked: the token is there, the identity provider signed
   * it for this audience and it has not expired, and its account is the person Clew signed for. Nothing here calls the
   * desk. Without `identity` Clew's assertion is the proof, as for every fixture.
   */
  async function identify(actor, token) {
    if (!verifyToken) return;
    if (!token) throw new Refusal('missing');
    const checked = await verifyToken(token);
    if (checked.status === 'unavailable') throw new SourceUnavailable('The keys could not be fetched.');
    if (checked.status !== 'ok') throw new Refusal('refused');
    const account = checked.claims[accountClaim];
    if (typeof account !== 'string' || !ACCOUNT_PATTERN.test(account)) throw new Refusal('refused');
    if (!me(actor)) throw new Refusal('no-user-name');
    if (fold(account) !== fold(me(actor))) throw new Refusal('mismatch');
  }

  /**
   * The units Clew signed the caller as manager of (D135, D151 item 4): every assignment with that role for a person who
   * holds several, else the one unit. Nothing else says which units a person may read the costs of.
   */
  const managed = actor =>
    (Array.isArray(actor.assignments) && actor.assignments.length > 1
      ? actor.assignments
      : [{ unitId: actor.unitId, unitLabel: actor.unitLabel, role: actor.role }]
    )
      .filter(a => a && a.role === 'manager' && typeof a.unitId === 'string' && a.unitId)
      .map(a => ({ unitId: a.unitId, name: nonEmptyText(a.unitLabel) ?? a.unitId }));
  /** Those units, or the one of them the input names. A unit the caller is not manager of is refused as unknown. */
  function unitsOf(actor, unit) {
    const units = managed(actor);
    if (!units.length) throw new Denied(MANAGERS_ONLY);
    if (unit === undefined) return units;
    const one = units.filter(u => u.unitId === unit);
    if (typeof unit !== 'string' || !one.length) throw new NotFound(NOT_YOUR_UNIT);
    return one;
  }
  /**
   * What each of the units pays for, as far as the desk answers within `budgetMs`: the desk's answer, or PENDING for a
   * unit whose cost centre is still being read. The read goes on and is kept by the desk, so the page asked again
   * finds it. Clew waits ten seconds for a read; a cost centre can take five, and they are read one at a time.
   */
  async function unitCosts(units, read) {
    let timer;
    const late = new Promise(resolve => (timer = setTimeout(() => resolve(PENDING), budgetMs)));
    const reads = units.map(unit => source[read](unit.unitId));
    // A read that fails after the answer was given is the desk's to forget, not an unhandled failure.
    for (const one of reads) one.catch(() => {});
    try {
      return await Promise.all(reads.map(one => Promise.race([one, late])));
    } finally {
      clearTimeout(timer);
    }
  }
  /**
   * The units of a page that shows services: `read`, each unit that is read with what it pays for, whole, and
   * `pending`, the units whose cost centre is still being read. The page shows the first and names the second, and
   * every figure over part of the units says which part (D151 item 9: a shorter list is never shown as the whole).
   * With nothing read yet there is nothing to show, and that is an outage; so is a unit whose list may have been cut.
   * Units without a cost centre are left out; when none has one, the page says so.
   */
  async function unitDetail(actor, input, read) {
    const units = unitsOf(actor, input.unit);
    const answers = await unitCosts(units, read);
    const pending = units.filter((_, i) => answers[i] === PENDING);
    const found = units.map((unit, i) => ({ unit, held: answers[i] })).filter(({ held }) => held && held !== PENDING);
    if (!found.length && pending.length) throw new SourceUnavailable('A cost centre is still being read.');
    if (!found.length) throw new Invalid(NO_COST_CENTRE);
    if (found.some(({ held }) => !held.complete)) throw new Invalid(UNIT_TOO_MANY);
    return { read: found, pending };
  }

  /** One key figure as Clew's published metric: a number, its unit, what it is about and when it was read. */
  const figure = (id, label, value, unit, period = PERIOD) => ({
    id,
    label,
    value,
    unit,
    period,
    dataAt: now(),
    tone: 'none',
  });

  /** The person as the desk knows them: their user name, or nobody. */
  const me = actor => (typeof actor.userName === 'string' && actor.userName ? actor.userName : undefined);
  /** Whose an operation is, for the operation log. */
  const actorKey = actor => me(actor) ?? 'id:' + actor.id;
  /**
   * How the caller stands to each person the request names, as Clew vouched for it (D117): the `about` of the verified
   * body, folded by key. Anything else (no `about`, another entity, a relation that is not a string) vouches for nobody.
   */
  function relationsOf(about) {
    const relations = new Map();
    if (!about || typeof about !== 'object' || about.entity !== 'person') return relations;
    const given = about.relations;
    if (!given || typeof given !== 'object' || Array.isArray(given)) return relations;
    for (const [key, relation] of Object.entries(given))
      if (typeof relation === 'string' && !relations.has(fold(key))) relations.set(fold(key), relation);
    return relations;
  }
  /** Whether Clew vouched for this person as the caller themself or a direct report, and nothing else (D117). */
  const vouched = (actor, key, relations) => {
    const relation = relations.get(fold(key));
    if (!ADMITS.includes(relation)) return false;
    return relation !== 'self' || (!!me(actor) && fold(me(actor)) === fold(key));
  };

  /** Checks an order as the desk takes it: for someone Clew vouched for, from the catalogue, a message within bounds. */
  function orderOf(actor, input, relations) {
    if (!me(actor)) throw new Invalid(UNKNOWN_CALLER);
    if (typeof input.person !== 'string' || !vouched(actor, input.person, relations))
      throw new Invalid('Personen finns inte bland dem du kan beställa åt.');
    if (!CATALOGUE_VALUES.includes(input.item)) throw new Invalid('Vad: välj något ur katalogen.');
    if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > NOTE_MAX))
      throw new Invalid(`Meddelande till servicedesken: högst ${NOTE_MAX} tecken.`);
    const note = typeof input.note === 'string' && input.note.trim() ? input.note.trim() : undefined;
    return { self: fold(input.person) === fold(me(actor)), note };
  }
  /**
   * What an order answers, and what its read-back answers again: the request by number and type, for whom, and the day
   * expected. Built only from what the desk recorded when it filed the order, never from where the request stands now:
   * the number, the type, the requester and the contact do not change, and `ExpectedOn` is the day set at filing, which
   * this desk never moves (`advance` changes the status and the notes only). So a receipt rebuilt from the desk after
   * the request was closed is the receipt first given. A desk that moves its expected day would have to keep the first.
   */
  const orderReceipt = serviceCase => {
    const row = requestRow(serviceCase);
    const data = serviceCase.Data;
    return {
      headline: 'Beställningen är registrerad i IT-servicedesken.',
      rows: [
        {
          ref: row.ref,
          label: row.label,
          outcome: 'done',
          detail: [
            fold(data.Contact) === fold(data.Requester) ? 'till dig' : 'till medarbetaren',
            data.ExpectedOn && `beräknas klar ${shortDate(data.ExpectedOn)}`,
          ]
            .filter(Boolean)
            .join(', '),
        },
      ],
    };
  };
  /**
   * Checks a comment as the desk takes it (D137): on a request the caller made, which anyone else is told does not
   * exist, with text within bounds. Answers the request's number and the text as the desk keeps it.
   */
  async function commentOf(actor, input) {
    if (!me(actor)) throw new Invalid(UNKNOWN_CALLER);
    const number = numberOf(input.ref);
    if (!number) throw new Invalid('Ogiltig referens.');
    const found = await source.getRequest(number);
    if (!found || fold(found.Data.Requester) !== fold(me(actor))) throw new NotFound();
    const text = typeof input.text === 'string' ? input.text.trim() : '';
    if (!text) throw new Invalid('Kommentar behöver fyllas i.');
    if (text.length > COMMENT_MAX) throw new Invalid(`Kommentar: högst ${COMMENT_MAX} tecken.`);
    return { found, number, text };
  }
  /** What a comment answers, and what its read-back answers again: the request by number and type, the comment added. */
  const commentReceipt = serviceCase => {
    const row = requestRow(serviceCase);
    return {
      headline: 'Kommentaren är tillagd i IT-servicedesken.',
      rows: [{ ref: row.ref, label: row.label, outcome: 'done', detail: 'din kommentar' }],
    };
  };
  const stateOrder = row => STATES.indexOf(row.state);

  const reads = {
    // The requests profile (D123): the caller's own, what waits on them first, then the oldest.
    // A caller the desk cannot know is refused: an empty list would say that they ordered nothing (D123 item 4).
    'servicedesk.requests': async actor => {
      const person = me(actor);
      if (!person) throw new Denied(UNKNOWN_CALLER);
      const rows = (await source.listRequests({ requester: person })).map(requestRow);
      rows.sort(
        (a, b) =>
          stateOrder(a) - stateOrder(b) || Date.parse(a.since) - Date.parse(b.since) || a.ref.localeCompare(b.ref),
      );
      return { rows };
    },
    // One request with its free text, the caller's own only: anything else is not found, so nobody learns it exists.
    'servicedesk.request': async (actor, input) => {
      const number = numberOf(input.ref);
      if (!number) throw new Invalid('Ogiltig referens.');
      const found = await source.getRequest(number);
      if (!found || !me(actor) || fold(found.Data.Requester) !== fold(me(actor))) throw new NotFound();
      return requestDetail(found);
    },
    // What servicedesk.order will do with the same input (D112), checked as the order checks it and written nowhere.
    'servicedesk.orderEffect': async (actor, input, relations) => {
      const { self, note } = orderOf(actor, input, relations);
      const entry = await source.catalogueItem(input.item);
      if (!entry) throw new Invalid('Vad: välj något ur katalogen.');
      const details = [
        self ? 'Till dig' : 'Till medarbetaren',
        `hanteras av ${entry.ResponsibleGroup}`,
        `beräknas klar ${shortDate(entry.ExpectedOn)}`,
        note ? 'med ditt meddelande' : undefined,
      ].filter(Boolean);
      return { rows: [{ label: `${entry.Subject} beställs`, detail: details.join(', ') }] };
    },
    // What servicedesk.comment will do with the same input (D112), checked as the comment checks it and written nowhere.
    'servicedesk.commentEffect': async (actor, input) => {
      const { found } = await commentOf(actor, input);
      const row = requestRow(found);
      return {
        rows: [
          {
            label: `Din kommentar läggs till på ${row.label}`,
            detail: `${found.Data.ResponsibleGroup} ser den i ärendet`,
          },
        ],
      };
    },
    // The read-back (D45): the operation log, and when the answer was lost before it was logged, the desk itself, which
    // filed the order, or added the comment, under the operation id.
    'servicedesk.lookup': async (actor, input) => {
      const op = state.get('op:' + input.operationId);
      if (op) return op.person === actorKey(actor) ? { found: true, result: op.result } : { found: false };
      const filed = await source.findByReference(input.operationId);
      if (filed)
        return me(actor) && fold(filed.Data.Requester) === fold(me(actor))
          ? { found: true, result: orderReceipt(filed) }
          : { found: false };
      const commented = await source.findCommentByReference(input.operationId);
      if (!commented || !me(actor) || fold(commented.comment.Author) !== fold(me(actor))) return { found: false };
      return { found: true, result: commentReceipt(commented.serviceCase) };
    },
    // About a person (D97): one row per key Clew vouched for that the desk knows, with what is registered to them and the
    // orders for them not yet delivered. A person reading about themself counts every such order; anyone else (their
    // manager) counts only the orders someone else placed on their behalf, never what the person ordered for themself.
    // Anyone else, an unknown key and a key asked twice are no row.
    'servicedesk.person': async (actor, input, relations) => {
      const keys = input.keys;
      if (!Array.isArray(keys) || keys.length > KEYS_MAX || keys.some(k => typeof k !== 'string' || !k))
        throw new Invalid('Ogiltig förfrågan.');
      const asked = [...new Map(keys.filter(k => vouched(actor, k, relations)).map(k => [fold(k), k])).values()];
      const requests = filter => (source.listRequests ? source.listRequests(filter) : []);
      // A desk that can be asked about a group at once is, so a page about many people is a few calls to it.
      const group = source.listEquipmentFor ? await source.listEquipmentFor(asked) : undefined;
      const rows = [];
      for (const key of asked) {
        let held;
        try {
          held = group ? group.get(key) : await source.listEquipment(key);
        } catch (error) {
          // Two records for one account: nothing is said about the person, as for one the desk does not know.
          if (error instanceof Ambiguous) continue;
          throw error;
        }
        if (held.ambiguous) continue;
        const [forThem, theirs] = await Promise.all([requests({ contact: key }), requests({ requester: key })]);
        if (!held.items.length && !forThem.length && !theirs.length) continue;
        const own = !!me(actor) && fold(me(actor)) === fold(key);
        const ordered = forThem.filter(
          c => isOpen(c) && c.Type === 'Service Request' && (own || fold(c.Data.Requester) !== fold(key)),
        ).length;
        const cost = yearlyCost(held);
        // A list the desk may have cut is not counted: the row then says nothing of how many.
        if (!held.complete) throw new SourceUnavailable('A list that may have been cut.');
        rows.push({
          key,
          devices: held.items.length,
          ...(ordered ? { ordered } : {}),
          ...(cost !== undefined ? { cost } : {}),
        });
      }
      return { rows };
    },
    // The caller's own services, as a page of its own. Nobody is asked for by key: the caller is who Clew signed.
    'servicedesk.mine': async actor => {
      if (!me(actor)) throw new Denied(UNKNOWN_CALLER);
      const { items, complete } = await source.listEquipment(me(actor));
      if (!complete) throw new Invalid(TOO_MANY);
      const perYear = items.filter(i => i.Data.PricePeriod === 'år');
      const other = items.length - perYear.length;
      return {
        title: 'Det här står på dig hos IT-servicedesken',
        note: PRICES + (other ? ' ' + sentence(otherPriced(other)) : ''),
        metrics: [
          figure('cost', 'Pris per år', money(perYear.reduce((n, i) => n + i.Data.Price, 0)), 'kr'),
          figure('count', 'Tjänster', items.length, 'st'),
          figure('kinds', 'Typer av tjänster', new Set(items.map(i => i.Data.Kind)).size, 'st'),
        ],
        rows: items.map(equipmentRow).sort((a, b) => a.since.localeCompare(b.since) || a.ref.localeCompare(b.ref)),
      };
    },
    // What each unit the caller is manager of pays for, a row a unit (D135, D151 item 4): nothing in the input names a
    // unit. A unit still being read, one without a cost centre and one whose list may have been cut say so and carry
    // no figures, and the sum is there only when every unit has its own.
    'servicedesk.costsByUnit': async actor => {
      const units = unitsOf(actor);
      const answers = await unitCosts(units, 'listUnitServices');
      const rows = units
        .map((unit, i) => {
          const held = answers[i];
          const row = {
            ref: `costs:${CONNECTOR}:unit:${hash(unit.unitId).slice(0, 16)}`,
            unit: unit.unitId,
            name: unit.name,
          };
          if (held === PENDING) return { ...row, status: STILL_READ };
          if (!held) return { ...row, status: 'Inget kostnadsställe angivet' };
          const account = held.accounts.join(', ');
          if (!held.complete) return { ...row, account, status: 'Fler tjänster än som kan visas' };
          // The price for a year is summed over the services that have one; the rest are counted and said to be left out.
          const perYear = held.items.filter(i => i.Data.PricePeriod === 'år');
          const other = held.items.length - perYear.length;
          return {
            ...row,
            account,
            count: held.items.length,
            unassigned: held.items.filter(i => !i.Data.Registered).length,
            cost: money(perYear.reduce((n, i) => n + i.Data.Price, 0)),
            ...(other ? { status: otherPriced(other), other } : {}),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'sv') || a.ref.localeCompare(b.ref));
      const left = rows.reduce((n, row) => n + (row.other ?? 0), 0);
      return {
        rows: [
          ...rows.map(({ other, ...row }) => row),
          ...(rows.length > 1 && rows.every(row => row.cost !== undefined)
            ? [
                {
                  ref: `costs:${CONNECTOR}:sum`,
                  name: 'Summa',
                  count: rows.reduce((n, row) => n + row.count, 0),
                  unassigned: rows.reduce((n, row) => n + row.unassigned, 0),
                  cost: money(rows.reduce((n, row) => n + row.cost, 0)),
                  ...(left ? { status: otherPriced(left) } : {}),
                },
              ]
            : []),
        ],
      };
    },
    // One unit's cost centres, or those of every unit the caller is manager of, as one page: the key figures, the price
    // by type of service, and one row for each service on each cost centre, the dearest first, with the sum last.
    // While some of the units are still being read the page shows the ones that are, names the others, and every
    // figure and the sum say how many of the units they are over.
    'servicedesk.costs': async (actor, input) => {
      const asked = unitsOf(actor, input.unit);
      const { read, pending } = await unitDetail(actor, input, 'listUnitServices');
      const total = read.length + pending.length;
      const part = pending.length ? `${read.length} av ${total} enheter` : '';
      const period = part ? `${PERIOD}, ${part}` : PERIOD;
      const groups = new Map();
      for (const { unit, held } of read)
        for (const { Data: data } of held.items) {
          const key = JSON.stringify([unit.unitId, data.Account, data.Model]);
          const group = groups.get(key) ?? {
            ref: `costs:${CONNECTOR}:${hash(key).slice(0, 16)}`,
            model: data.Model,
            kind: data.Kind,
            count: 0,
            unassigned: 0,
            cost: 0,
            account: data.Account,
            ...(total > 1 ? { unitName: unit.name } : {}),
            yearly: true,
          };
          // Some agreements of a service carry no type: the row takes the type of one that does.
          group.kind ??= data.Kind;
          group.count += 1;
          group.unassigned += data.Registered ? 0 : 1;
          group.cost += data.Price;
          group.yearly &&= data.PricePeriod === 'år';
          groups.set(key, group);
        }
      const rows = [...groups.values()]
        .sort((a, b) => b.cost - a.cost || a.model.localeCompare(b.model, 'sv') || a.ref.localeCompare(b.ref))
        .map(({ yearly, cost, kind, ...row }) => ({
          ...row,
          ...(kind ? { kind } : {}),
          ...(yearly ? { cost: money(cost) } : {}),
        }));
      // The sum is over the services with a price for a year, and says so when some have another.
      const priced = rows.filter(row => row.cost !== undefined);
      const items = read.flatMap(({ held }) => held.items);
      const perYear = items.filter(i => i.Data.PricePeriod === 'år');
      const other = items.length - perYear.length;
      const without = asked.filter(
        unit => !read.some(r => r.unit.unitId === unit.unitId) && !pending.some(p => p.unitId === unit.unitId),
      );
      // The price by type of service, the dearest first; past a dozen the rest are one bar.
      const byType = new Map();
      for (const { Data: data } of perYear)
        byType.set(data.Kind ?? NO_TYPE, (byType.get(data.Kind ?? NO_TYPE) ?? 0) + data.Price);
      const types = [...byType].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv'));
      const bars =
        types.length > 12 ? [...types.slice(0, 11), ['Övriga', types.slice(11).reduce((n, t) => n + t[1], 0)]] : types;
      const note = [
        part ? `Sidan visar ${part}. Resten hämtas från IT-servicedesken och visas när sidan läses in igen` : '',
        without.length ? `Inget kostnadsställe är angivet för ${without.map(u => u.name).join(', ')}` : '',
        other ? otherPriced(other) : '',
      ]
        .filter(Boolean)
        .map(sentence)
        .join(' ')
        .slice(0, 400);
      return {
        title: part || (read.length === 1 ? read[0].unit.name : `${read.length} enheter`),
        units: read.map(r => r.unit.name).join(', '),
        ...(pending.length ? { pending: pending.map(unit => unit.name).join(', ') } : {}),
        accounts: [...new Set(read.flatMap(r => r.held.accounts))].join(', '),
        ...(note ? { note } : {}),
        metrics: [
          figure('cost', 'Pris per år', money(perYear.reduce((n, i) => n + i.Data.Price, 0)), 'kr', period),
          figure('count', 'Tjänster', items.length, 'st', period),
          figure('unassigned', 'Utan registrerad person', items.filter(i => !i.Data.Registered).length, 'st', period),
          figure(
            'people',
            'Personer med tjänster',
            new Set(items.map(i => i.Data.Customer).filter(Boolean)).size,
            'st',
            period,
          ),
        ],
        series: {
          title: 'Pris per år per typ av tjänst',
          unit: 'kr',
          period,
          dataAt: now(),
          axis: 'category',
          categories: bars.length ? bars.map(([type]) => type) : [NO_TYPE],
          series: [
            {
              id: 'cost',
              label: 'Pris per år',
              role: 'actual',
              values: bars.length ? bars.map(([, cost]) => money(cost)) : [0],
            },
          ],
        },
        rows: [
          ...rows,
          ...(rows.length > 1 && priced.length
            ? [
                {
                  ref: `costs:${CONNECTOR}:service-sum`,
                  // Over part of the units the sum says which part, as the key figures do.
                  model:
                    priced.length === rows.length
                      ? 'Summa' + (part ? ` för ${part}` : '')
                      : 'Summa för tjänster med pris per år' + (part ? `, ${part}` : ''),
                  count: priced.reduce((n, row) => n + row.count, 0),
                  unassigned: priced.reduce((n, row) => n + row.unassigned, 0),
                  cost: money(priced.reduce((n, row) => n + row.cost, 0)),
                },
              ]
            : []),
        ],
      };
    },
    // The same cost centres by who each service is registered to (D151 item 5): everyone the desk has a service there
    // for, the caller's people today or not. A unit still being read is one row that says so. The name is the desk's; the account, where the desk's record carries one,
    // is the row's subject. Services with nobody registered are one row a unit, and the sum is last.
    'servicedesk.costsByPerson': async (actor, input) => {
      const { read, pending } = await unitDetail(actor, input, 'listUnitHolders');
      const total = read.length + pending.length;
      const groups = new Map();
      for (const { unit, held } of read)
        for (const { Data: data } of held.items) {
          const key = JSON.stringify([unit.unitId, data.Customer ?? '']);
          const group = groups.get(key) ?? {
            ref: `costs:${CONNECTOR}:${data.Customer ? 'person' : 'nobody'}:${hash(key).slice(0, 16)}`,
            name: data.Customer ? (data.Holder ?? 'Namn saknas hos IT-servicedesken') : NOBODY,
            ...(data.HolderAccount ? { person: data.HolderAccount } : {}),
            count: 0,
            cost: 0,
            other: 0,
            inactive: !!data.HolderInactive,
            ...(total > 1 ? { unitName: unit.name } : {}),
            registered: !!data.Customer,
          };
          group.count += 1;
          if (data.PricePeriod === 'år') group.cost += data.Price;
          else group.other += 1;
          groups.set(key, group);
        }
      const left = [...groups.values()].reduce((n, group) => n + group.other, 0);
      const all = [...groups.values()].map(({ cost, other, inactive, ...row }) => {
        const status = [inactive ? 'Inte längre aktiv hos IT-servicedesken' : '', other ? otherPriced(other) : '']
          .filter(Boolean)
          .join('. ');
        return { ...row, cost: money(cost), ...(status ? { status } : {}) };
      });
      const byCost = (a, b) =>
        (b.cost ?? 0) - (a.cost ?? 0) || a.name.localeCompare(b.name, 'sv') || a.ref.localeCompare(b.ref);
      const rows = [...all.filter(row => row.registered).sort(byCost), ...all.filter(row => !row.registered)].map(
        ({ registered, ...row }) => row,
      );
      return {
        rows: [
          ...rows,
          // A unit still being read is a row that says so, and then nothing is summed, as on "IT-kostnader per enhet".
          ...pending.map(unit => ({
            ref: `costs:${CONNECTOR}:pending:${hash(unit.unitId).slice(0, 16)}`,
            name: STILL_READ,
            unitName: unit.name,
          })),
          ...(rows.length > 1 && !pending.length
            ? [
                {
                  ref: `costs:${CONNECTOR}:person-sum`,
                  name: 'Summa',
                  count: rows.reduce((n, row) => n + row.count, 0),
                  cost: money(rows.reduce((n, row) => n + row.cost, 0)),
                  ...(left ? { status: otherPriced(left) } : {}),
                },
              ]
            : []),
        ],
      };
    },
    // One person's equipment, opened from the section's row with the person's key.
    'servicedesk.equipment': async (actor, input, relations) => {
      if (typeof input.person !== 'string' || !vouched(actor, input.person, relations)) throw new NotFound(NOT_THERE);
      const { items, complete } = await source.listEquipment(input.person);
      // A list that may have been cut is never shown as the whole of it (D151 item 9).
      if (!complete) throw new Invalid(TOO_MANY);
      return {
        rows: items.map(equipmentRow).sort((a, b) => a.since.localeCompare(b.since) || a.ref.localeCompare(b.ref)),
      };
    },
  };

  // Each write is one filing in the desk. The fault `conflict` is the desk answering that it took nothing.
  const writes = {
    // A comment on the caller's own request (D137), added once per operation id as an order is filed once.
    'servicedesk.comment': async (actor, input, _relations, operationId, digest) => {
      const { number, text } = await commentOf(actor, input);
      if (fault === 'conflict')
        return {
          headline: 'IT-servicedesken tog inte emot kommentaren.',
          rows: [{ ref: input.ref, label: 'Kommentar', outcome: 'failed', detail: 'försök igen' }],
        };
      const filed = await source.addComment({
        number,
        author: me(actor),
        text,
        ...(operationId ? { reference: operationId, digest } : {}),
      });
      // A comment the desk added under this operation id before must be this caller's with this input.
      const kept = operationId && filed.Data.Comments.find(c => c.Reference === operationId);
      if (kept && (fold(kept.Author) !== fold(me(actor)) || kept.ReferenceDigest !== digest))
        throw new Conflict(SAME_ID);
      return commentReceipt(filed);
    },
    'servicedesk.order': async (actor, input, relations, operationId, digest) => {
      const { note } = orderOf(actor, input, relations);
      if (fault === 'conflict')
        return {
          headline: 'IT-servicedesken tog inte emot beställningen.',
          rows: [{ ref: 'request:servicedesk:none', label: 'Beställning', outcome: 'failed', detail: 'försök igen' }],
        };
      const filed = await source.createRequest({
        requester: me(actor),
        contact: input.person,
        item: input.item,
        ...(note ? { note } : {}),
        ...(operationId ? { reference: operationId, digest } : {}),
      });
      // The desk answers what it filed under this operation id before, if anything: it must be this caller's order with
      // this input, or the id is refused as the operation log refuses it.
      if (operationId && (fold(filed.Data.Requester) !== fold(me(actor)) || filed.Data.ReferenceDigest !== digest))
        throw new Conflict(SAME_ID);
      return orderReceipt(filed);
    },
  };

  /**
   * A write runs once per approved operation (D45): the same operation id answers with the first result, a different
   * input under the same id is refused, and `servicedesk.lookup` finds the result afterwards. The desk files the order
   * under the operation id too, with the same digest, so an answer lost between the desk and the log is found again and
   * the id is still refused to another caller or another input. Without an id (a direct call) it just runs.
   */
  async function execute(actor, name, input, operationId, relations) {
    const person = actorKey(actor);
    const digest = hash({ person, name, input });
    if (operationId) {
      const existing = state.get('op:' + operationId);
      if (existing) {
        if (existing.person !== person || existing.digest !== digest) throw new Conflict(SAME_ID);
        return existing.result;
      }
    }
    const result = await writes[name](actor, input, relations, operationId, digest);
    if (operationId) state.set('op:' + operationId, { person, name, digest, result, at: now() });
    return result;
  }

  /**
   * One draft per open request the person made: waiting on the desk while it is the desk's move, the person's own work
   * when the desk waits for them (no `waitingOn`), due on the day the desk expects it. The card names the request by
   * number and type only; one made for someone else names that person by key (`subject`), never by name. Every open
   * request is in every answer, so a request the desk has closed is missing from a complete observation and its card
   * resolves (D45). A caller the desk cannot know is refused before this (`handle`): an empty, complete answer would
   * resolve every card they have.
   */
  async function scan(actor, person) {
    const open = (await source.listRequests({ requester: person })).filter(isOpen);
    return open.map(serviceCase => {
      const row = requestRow(serviceCase);
      const mine = row.state === 'waiting-on-me';
      const forOther = fold(serviceCase.Data.Contact) !== fold(person);
      const incident = serviceCase.Type === 'Incident';
      const draft = {
        topic: `servicedesk:req:${serviceCase.Data.Number}`,
        area: 'it-service',
        title: row.label,
        summary: [
          `${row.status}.`,
          row.expectedAt ? `Beräknas klar ${shortDate(row.expectedAt)}.` : '',
          mine ? 'Servicedesken väntar på dig.' : '',
        ]
          .filter(Boolean)
          .join(' '),
        reason: `${incident ? 'Du felanmälde' : forOther ? 'Du beställde åt en medarbetare' : 'Du beställde'} ${shortDate(row.since)}`,
        items: [
          {
            ref: row.ref,
            label: row.label,
            detail: row.status,
            selectable: false,
            selected: true,
            ...(forOther ? { subject: { entity: 'person', key: serviceCase.Data.Contact } } : {}),
          },
        ],
        actions: [
          {
            id: 'open',
            label: incident ? 'Se felanmälan' : 'Se beställningen',
            capability: 'servicedesk.request',
            kind: 'read',
            role: mine ? 'primary' : 'secondary',
            target: 'panel',
            input: { ref: row.ref },
          },
        ],
        waitingOn: mine ? null : SOURCE,
        deadline: row.expectedAt ?? null,
      };
      return {
        ...draft,
        occurrences: [
          { key: row.ref, revision: hash([row.state, row.status, row.expectedAt ?? null]), period: 'once' },
        ],
      };
    });
  }

  /** The fixture's own route (outside the protocol, behind its key): move a request forward as the desk's staff would. */
  async function fixtureRoute(request, url) {
    if (!fixtureKey || request.headers.get('x-fixture-key') !== fixtureKey) return fail('denied', 'Okänd nyckel.', 401);
    if (request.method !== 'POST' || typeof source.advance !== 'function')
      return fail('not-found', 'Okänd adress.', 404);
    let body;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Ogiltig förfrågan.', 400);
    }
    if (!ADVANCES.includes(body?.to)) return fail('invalid', `to must be one of ${ADVANCES.join(', ')}.`, 400);
    let number;
    try {
      number = decodeURIComponent(url.pathname.slice(FIXTURE_ROUTE.length));
    } catch {
      return fail('invalid', 'The number is not a valid path segment.', 400);
    }
    const moved = source.advance(number, body.to);
    if (!moved) return fail('not-found', 'Okänd beställning.', 404);
    const row = requestRow(moved);
    return json({ number: moved.Data.Number, state: row.state, status: row.status });
  }

  async function handle(request) {
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/clew/manifest') return json(declared);
    if (url.pathname.startsWith(FIXTURE_ROUTE)) return fixtureRoute(request, url);
    if (request.method !== 'POST' || !url.pathname.startsWith('/clew/')) return fail('not-found', 'Okänd adress.', 404);
    if (fault === 'unavailable') return fail('unavailable', 'IT-servicedesken svarar inte just nu.', 503);
    if (fault === 'slow') await new Promise(resolve => setTimeout(resolve, 1500));
    if (fault === 'unauthorized') return fail('denied', 'IT-servicedesken godtar inte anslutningens behörighet.', 401);
    // The assertion must have been issued for exactly this body and this capability (D117), so the `input` and the
    // `about` read below are Clew's.
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const actor = await verify(token, request.headers.get('x-clew-connector-key'), request);
    if (!actor) return fail('denied', 'Ogiltigt behörighetsbevis.', 401);
    let body;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Ogiltig förfrågan.', 400);
    }
    // One line per call for the operator: which capability, how many were asked about, how it went and how long it
    // took. Never who, and never a value of a record.
    const began = clock().getTime();
    let called = { capability: url.pathname.slice('/clew/'.length) };
    const said = (outcome, more = {}) =>
      log?.({ at: now(), ...called, outcome, ...more, ms: clock().getTime() - began });
    try {
      await identify(actor, request.headers.get('x-clew-delegated-token'));
      if (url.pathname === '/clew/scan') {
        if (!declared.scan) return fail('not-found', 'Okänd adress.', 404);
        // Nobody to scan for is a failure, never a complete observation of nothing.
        if (!me(actor)) return fail('denied', UNKNOWN_CALLER, 403);
        const drafts = await scan(actor, me(actor));
        return json({
          drafts,
          observation: {
            scope: actor.unitId + ':' + actor.role,
            observedAt: now(),
            version: hash(drafts),
            completeness: 'complete',
            exhausted: true,
          },
        });
      }
      if (url.pathname === '/clew/figure') return json({ figure: null });
      const name = decodeURIComponent(url.pathname.slice('/clew/capabilities/'.length));
      const capability = declared.capabilities.find(c => c.name === name);
      if (!capability) return fail('not-found', 'Okänd förmåga.', 404);
      // Scope again on this side: never trust that the caller filtered.
      // A person with several assignments (D135) has the role of any of them.
      const roles = Array.isArray(actor.assignments) ? actor.assignments.map(a => a?.role) : [];
      if (capability.scope.roles && ![actor.role, ...roles].some(role => capability.scope.roles.includes(role)))
        return fail('denied', 'Du saknar behörighet för åtgärden.', 403);
      const input = body && typeof body.input === 'object' && body.input ? body.input : {};
      const relations = relationsOf(body?.about);
      called = { capability: name, ...(Array.isArray(input.keys) ? { keys: input.keys.length } : {}) };
      let output;
      if (reads[name]) output = await reads[name](actor, input, relations);
      else {
        output = await execute(actor, name, input, request.headers.get('x-clew-operation-id') ?? undefined, relations);
        // The order is filed; the answer is lost on the way back. Clew must read it back, never order again.
        if (fault === 'crash-after-commit') return fail('unavailable', 'IT-servicedesken svarar inte just nu.', 503);
      }
      said('answered', Array.isArray(output?.rows) ? { rows: output.rows.length } : {});
      return json({ output });
    } catch (error) {
      said(error instanceof SourceUnavailable ? 'unavailable' : error instanceof Refusal ? 'refused' : 'failed', {
        reason: error instanceof SourceUnavailable || error instanceof Refusal ? error.message : error?.name,
      });
      if (error instanceof Invalid) return fail('invalid', error.message, 400);
      if (error instanceof Denied) return fail('denied', error.message, 403);
      if (error instanceof NotFound)
        return fail('not-found', error.message || 'Beställningen finns inte, eller så får du inte se den.', 404);
      if (error instanceof Conflict) return fail('invalid', error.message, 409);
      if (error instanceof Refusal) return fail('denied', REFUSALS[error.message] ?? REFUSALS.refused, 403);
      if (error instanceof Ambiguous) return fail('denied', AMBIGUOUS, 403);
      // The desk's own error text stays here, and so does anything an unexpected error carries: only its name is logged.
      if (!(error instanceof SourceUnavailable)) console.error('servicedesk connector failure:', error?.name);
      return fail('unavailable', 'IT-servicedesken svarar inte just nu.', 503);
    }
  }

  return { manifest: declared, handle, close: () => state.close() };
}
