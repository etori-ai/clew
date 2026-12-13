// The service desk connector's handlers and HTTP boundary. manifest.mjs owns the contract, desk.mjs the source port and
// the one mapping from the desk's records to Clew's rows, fixture.mjs the generated records, state.mjs the store.
// Independently runnable with Node; imports nothing from the rest of the repository (D21).
//
// With a desk that takes one account (POB, D151 item 3) this connector is the trust boundary: it validates the
// person's own token itself (identity.mjs), checks that it is the person Clew signed for, and only then asks the
// desk, narrowed to that person. The desk's adapter compares every record with the person again (cases.mjs), and
// without a valid token no call is made to the desk at all.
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
import {
  equipmentRow,
  errandDetail,
  errandIdOf,
  errandRow,
  fixtureDesk,
  isOpen,
  kindOfCase,
  numberOf,
  requestDetail,
  requestRow,
  yearlyCost,
} from './desk.mjs';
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
/** The most answers the protocol lets an action suggest for one ask (D162). */
const SUGGESTED_MAX = 25;
/** The longest place a fault report takes. */
const PLACE_MAX = 200;
/** How long a fault report waits to learn what it links to before it is sent with the text alone. */
const LINK_MS = 6_000;
/** The longest phone number and address a fault report carries for whom to contact (D165). */
const NAME_MAX = 120;
const PHONE_MAX = 40;
const EMAIL_MAX = 254;
const SAME_ID = 'Beslutet gäller annat innehåll.';
/** Why a person's own token did not let them through, in their words. */
const REFUSALS = {
  missing: 'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
  refused: 'IT-servicedesken godtar inte din inloggning just nu.',
  'no-user-name': 'Ditt konto i Clew saknar användarnamn, så din inloggning kan inte styrkas mot IT-servicedesken.',
  mismatch: 'Inloggningen mot IT-servicedesken hör till en annan person än den som använder Clew.',
};
const AMBIGUOUS = 'Personens uppgifter i IT-servicedesken är inte entydiga, så de kan inte visas här.';
const NO_REPORTER = 'Du finns inte som anmälare i IT-servicedesken, så en felanmälan kan inte skickas härifrån.';
const NO_ERRAND = 'Ärendet finns inte, eller så har du inte tillgång till det.';
const CLOSED_CASE =
  'Ärendet är avslutat och tar inte emot kommentarer. Gör en ny felanmälan eller beställning om något behöver göras.';
const TITLE_MAX = 80;
const clip = (text, limit) => (text.length <= limit ? text : text.slice(0, limit - 1).trimEnd() + '…');
const TOO_MANY = 'Personen har fler IT-tjänster än som kan visas här.';
const NO_COST_CENTRE = 'Enheten har inget kostnadsställe angivet för IT-servicedesken.';
const UNIT_TOO_MANY = 'Kostnadsstället har fler IT-tjänster än som kan visas här.';
const MANAGERS_ONLY = 'IT-kostnaderna visas för enhetens chef.';
const NOBODY = 'Utan registrerad person';
const NOT_YOUR_UNIT = 'Enheten finns inte bland dem du är chef för.';
const NO_TYPE = 'Utan typ';
const NO_SERVICE = 'Tjänsten finns inte på kostnadsstället, eller så får du inte se den.';
const STILL_READ = 'Hämtas fortfarande';
/**
 * What the desk's pages say of a person it no longer has, and of one it has in another organisation than the unit's,
 * by its name where the desk has one. One wording each, on every page: the list by person, the list of services to act
 * on and the person's own page. The pages are the desk's, so they do not say whose word it is.
 */
const HAS_LEFT = 'Har slutat';
const belongsTo = organisation => (organisation?.name ? `Hör till ${organisation.name}` : 'Hör till en annan enhet');
/** The same where Clew asks for a decision, away from the desk's pages: there it says whose word it is. */
const elsewhereWords = organisation => `${belongsTo(organisation)} enligt IT-servicedesken`;
const NO_HOLDER = 'Personen har inga IT-tjänster på enheten, eller så får du inte se dem.';
const NO_ACCOUNT = 'Kostnadsstället finns inte bland dem du är chef för.';
const NO_NAME = 'Namn saknas';
/** What an order is called once it is placed, by its kind; and the kind alone, under a label that says "Beställt". */
const ORDERED = { end: 'Uppsägning beställd', move: 'Byte av kostnadsställe begärt' };
const ORDER_KIND = { end: 'Uppsägning', move: 'Byte av kostnadsställe' };
const DRY_RUN = 'Provläge: inget skickas till IT-servicedesken.';
/** What the prices are, in the person's words. */
const PRICES =
  'Priserna är IT-servicedeskens internpriser, som din enhet betalar. De gäller per år om inget annat står.';
/** What a key figure is about: the agreements that run today. */
const PERIOD = 'Avtal som gäller i dag';
const sentence = words => words.charAt(0).toUpperCase() + words.slice(1) + '.';
/** A cost centre whose read has not come back within the time a page has. */
const PENDING = Symbol('pending');
const money = amount => Math.round(amount * 100) / 100;
/** The same under a label that says they are not counted: "Inte medräknat: 1 tjänst med annat pris än per år". */
const notPerYear = n => `${n} ${n === 1 ? 'tjänst' : 'tjänster'} med annat pris än per år`;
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
  budgetMs = 20_000,
  verifier,
} = {}) {
  if (!FAULTS.includes(fault)) throw new Error(`FIXTURE_FAULT must be one of ${FAULTS.filter(Boolean).join(', ')}`);
  // One verifier for the life of the process: a connector built again when its settings change (D167, settings.mjs) is
  // handed the one before's, so an assertion taken once stays taken.
  const verify = verifier ?? createVerifier({ secret, jwks, clewUrl, fetch: fetchImpl }, CONNECTOR);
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
    if (!verifyToken) return undefined;
    if (!token) throw new Refusal('missing');
    const checked = await verifyToken(token);
    if (checked.status === 'unavailable') throw new SourceUnavailable('The keys could not be fetched.');
    if (checked.status !== 'ok') throw new Refusal('refused');
    const account = checked.claims[accountClaim];
    if (typeof account !== 'string' || !ACCOUNT_PATTERN.test(account)) throw new Refusal('refused');
    if (!me(actor)) throw new Refusal('no-user-name');
    if (fold(account) !== fold(me(actor))) throw new Refusal('mismatch');
    return account;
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
   * finds it. Clew waits twenty-five seconds for this connector; a cost centre can take five, and they are read one at a time.
   *
   * The units are read one after another, each whole before the next begins, in as many lanes as the desk reads at
   * once (`parallel`; all at once for a desk that does not say). A unit is several calls to the desk, and asked for all
   * together every unit's first call stood before any unit's last: three units took ten seconds to the first whole
   * one, the page had nothing to show within its time and said the desk did not answer, each time what was kept had
   * grown too old. Read in turn, the first unit is whole after its own calls, and the page shows it and names the rest.
   */
  async function unitCosts(units, read) {
    let timer;
    const late = new Promise(resolve => (timer = setTimeout(() => resolve(PENDING), budgetMs)));
    const lanes = Math.max(1, source.parallel ?? units.length);
    const reads = [];
    for (const [i, unit] of units.entries()) {
      const before = reads[i - lanes];
      reads.push(
        before
          ? before.then(
              () => source[read](unit.unitId),
              () => source[read](unit.unitId),
            )
          : source[read](unit.unitId),
      );
    }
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
    let units = unitsOf(actor, input.unit);
    // Narrowed to one cost centre (the page's choice): only the unit that has it is read, and only its services there
    // are answered. A cost centre of no unit the caller manages is unknown, as a unit that is not theirs is.
    const account = input.account;
    if (account !== undefined) {
      units = units.filter(unit => typeof account === 'string' && accountsOf(unit).includes(account));
      if (!units.length) throw new NotFound(NO_ACCOUNT);
    }
    const answers = await unitCosts(units, read);
    const pending = units.filter((_, i) => answers[i] === PENDING);
    const found = units
      .map((unit, i) => ({ unit, held: answers[i] }))
      .filter(({ held }) => held && held !== PENDING)
      .map(({ unit, held }) =>
        account === undefined
          ? { unit, held }
          : { unit, held: { ...held, accounts: [account], items: held.items.filter(i => i.Data.Account === account) } },
      );
    if (!found.length && pending.length) throw new SourceUnavailable('A cost centre is still being read.');
    if (!found.length) throw new Invalid(NO_COST_CENTRE);
    if (found.some(({ held }) => !held.complete)) throw new Invalid(UNIT_TOO_MANY);
    return { read: found, pending };
  }
  /** A unit's cost centres as the desk's installation names them; none for a desk or a unit that names none. */
  const accountsOf = unit => source.accountsOf?.(unit.unitId) ?? [];
  /**
   * The cost centres a page of costs can be narrowed to (D156): those of the units asked for, each named with its unit
   * where there are several units. The page draws a choice only when there are two or more.
   */
  function accountChoices(actor, unit) {
    const units = unitsOf(actor, unit);
    return units.flatMap(u =>
      accountsOf(u).map(account => ({
        value: account,
        label: units.length > 1 ? `${u.name}\u00a0· ${account}` : account,
      })),
    );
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

  /**
   * The price for a month and for a year, the first two key figures of a page of services: the desk prices a year, and
   * the month is a twelfth of it.
   */
  const priceFigures = (yearly, period = PERIOD) => [
    figure('month', 'Pris per månad', money(yearly / 12), 'kr', period),
    figure('cost', 'Pris per år', money(yearly), 'kr', period),
  ];
  /** The word a row carries for one person's record on one unit: the connector's own, opaque, the same every time. */
  const holderWord = (unitId, customer) => `holder:${CONNECTOR}:${hash([unitId, customer]).slice(0, 24)}`;
  /** What this connector ordered for an agreement, if anything: the kind of order, the desk's case and the day. */
  const orderedFor = id => state.get('order:' + id);
  const orderWords = order => `${ORDER_KIND[order.kind]} ${order.at.slice(0, 10)}, ärende ${order.number}`;
  /** An amount in a sentence, as Swedish writes it: a space between the thousands, a comma before the öre. */
  const kronor = amount => new Intl.NumberFormat('sv-SE').format(amount).replace(/\u00a0/g, ' ');
  /**
   * The services registered to one person on the cost centres of one unit the caller is manager of: the unit Clew
   * signed, the person by the word a row of "per person" carries. A word that matches nobody there is nobody, in the
   * same words as a unit that is not the caller's.
   */
  async function holderOf(actor, input) {
    if (typeof input.unit !== 'string' || typeof input.holder !== 'string') throw new NotFound(NO_HOLDER);
    const { read } = await unitDetail(actor, { unit: input.unit }, 'listUnitHolders');
    const { unit, held } = read[0];
    const items = held.items.filter(i => i.Data.Customer && holderWord(unit.unitId, i.Data.Customer) === input.holder);
    if (!items.length) throw new NotFound(NO_HOLDER);
    const { Customer: customer, Holder: name, HolderInactive: inactive } = items[0].Data;
    return {
      unit,
      items,
      customer,
      name: name ?? NO_NAME,
      inactive: !!inactive,
      // Whether the desk has the person in another organisation than the unit's, and whether it can tell at all.
      elsewhere: !!items[0].Data.HolderElsewhere,
      organisation: items[0].Data.HolderOrganisation,
      tellsElsewhere: !!held.tellsElsewhere,
    };
  }
  /**
   * What an order would be about, checked as the order checks it (D112): ending is for a person the desk no longer
   * has, moving for one it still has, and neither for a service that is already ordered.
   */
  async function servicesToOrder(kind, actor, input) {
    if (!source.orders || source.orders === 'off')
      throw new Denied('Beställningar till IT-servicedesken är inte påslagna.');
    const found = await holderOf(actor, input);
    if (kind === 'end' && !found.inactive)
      throw new Invalid(
        'Personen är aktiv hos IT-servicedesken, så tjänsterna sägs inte upp härifrån. Har personen bytt enhet kan du begära byte av kostnadsställe.',
      );
    if (kind === 'move' && found.inactive)
      throw new Invalid(
        'Personen finns inte längre kvar hos IT-servicedesken, så det finns inget kostnadsställe att flytta till. Säg upp tjänsterna i stället.',
      );
    const services = found.items.filter(i => !orderedFor(i.Data.Id));
    if (!services.length) throw new Invalid('Alla tjänsterna är redan beställda hos IT-servicedesken.');
    const note = input.note === undefined ? undefined : nonEmptyText(input.note);
    if (note && note.length > NOTE_MAX) throw new Invalid(`Meddelandet får vara högst ${NOTE_MAX} tecken.`);
    const yearly = services.filter(i => i.Data.PricePeriod === 'år').reduce((n, i) => n + i.Data.Price, 0);
    return { ...found, services, yearly: money(yearly), note };
  }
  const countOf = n => `${n} ${n === 1 ? 'tjänst' : 'tjänster'}`;
  /**
   * How many services some agreements are: one agreement may be for several of a service (POB's `Quantity`, D166), and
   * its price is already for all of them.
   */
  const howMany = data => data.Quantity ?? 1;
  const countIn = items => items.reduce((n, i) => n + howMany(i.Data), 0);
  /** What the desk is asked to do, as the receipt and the effect say it. */
  const orderLine = (kind, n) =>
    kind === 'end' ? `${countOf(n)} sägs upp hos IT-servicedesken` : `Byte av kostnadsställe begärs för ${countOf(n)}`;
  const orderDetail = (kind, yearly) =>
    kind === 'end'
      ? `De kostar ${kronor(yearly)} kr per år. IT-servicedesken avslutar dem och hör av sig om utrustning som ska lämnas in`
      : `De kostar ${kronor(yearly)} kr per år. IT-servicedesken flyttar dem till det kostnadsställe personen hör till nu`;
  /** The receipt of an order: one row a service, and the desk's case number where one was made. */
  const orderReceiptOf = (kind, services, placed, unitId) => ({
    headline: placed.dry
      ? 'Provläge: beställningen skickades inte till IT-servicedesken.'
      : `Beställt hos IT-servicedesken, ärende ${placed.number}.`,
    rows: services.slice(0, 50).map(({ Data: data }) => ({
      ref: `service:${CONNECTOR}:${hash([unitId, data.Id]).slice(0, 16)}`,
      label: data.Model,
      outcome: placed.dry ? 'skipped' : 'done',
      detail: placed.dry ? 'inget skickat' : ORDERED[kind].toLowerCase(),
    })),
  });
  /**
   * An order to the desk, placed once (D45): the desk is asked under a reference made from Clew's operation id, and
   * what was ordered is remembered a service, so the page says it and the same service is not ordered twice. The
   * memory is this connector's own store: kept in a file it outlives a restart, in memory it does not, and then a
   * service ordered before the restart can be ordered again, as a second case the desk sees beside the first.
   */
  async function placeOrder(kind, actor, input, operationId) {
    const found = await servicesToOrder(kind, actor, input);
    const { unit, services, customer, note } = found;
    const reference = 'clew-' + hash(operationId ?? [actorKey(actor), kind, input, now()]).slice(0, 32);
    const text = [
      kind === 'end'
        ? 'Uppsägning av IT-tjänster, beställd i Clew av enhetens chef.'
        : 'Begäran om byte av kostnadsställe för IT-tjänster, beställd i Clew av chefen för enheten som betalar.',
      kind === 'end'
        ? 'Personen tjänsterna är registrerade på finns inte längre kvar som aktiv kund.'
        : 'Personen tjänsterna är registrerade på hör inte längre till enheten. Flytta tjänsterna till det kostnadsställe personen hör till nu.',
      `Enhet: ${unit.name}`,
      `Kostnadsställe: ${[...new Set(services.map(i => i.Data.Account))].join(', ')}`,
      `Kundpost: ${customer}`,
      ...(kind === 'move' && found.organisation
        ? [
            `Personens organisation enligt POB: ${found.organisation.id}${found.organisation.name ? ' ' + found.organisation.name : ''}`,
          ]
        : []),
      'Avtal:',
      ...services.map(({ Data: data }) => `- ${data.Id}: ${data.Model}`),
      ...(note ? ['Meddelande från chefen:', note] : []),
    ].join('\n');
    const placed = await source.placeOrder({
      kind,
      reference,
      summary: `${orderLine(kind, countIn(services))} (${unit.name})`,
      text,
      requester: await source.requesterOf(me(actor)),
    });
    // A dry run sent nothing, so nothing is ordered: Clew is told every row was skipped, and the page stays as it was.
    if (!placed.dry) {
      const at = now();
      for (const { Data: data } of services) state.set('order:' + data.Id, { kind, at, number: placed.number });
    }
    return orderReceiptOf(kind, services, placed, unit.unitId);
  }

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
    const found = await source.getRequest(number, me(actor));
    if (!found || fold(found.Data.Requester) !== fold(me(actor))) throw new NotFound();
    // A closed case is one nobody at the desk works on any more: a comment there would be read by no one.
    if (!isOpen(found)) throw new Invalid(CLOSED_CASE);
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
  /** A fault as the person reported it, or an Invalid that says what is missing. The reporter is never part of it. */
  function faultOf(input) {
    const said = key => (typeof input[key] === 'string' ? input[key].trim() : '');
    const problem = said('problem');
    if (!problem) throw new Invalid('Beskriv vad som är fel.');
    const firstLine = problem.split(/\r?\n|(?<=[.!?])\s/)[0] ?? problem;
    return {
      // The desk wants a title; the person is asked for one text, so its first sentence is the title.
      title: clip(firstLine, TITLE_MAX),
      problem,
      place: said('place'),
      computer: said('computer'),
      contact: { name: said('contactName'), phone: said('contactPhone'), email: said('contactEmail') },
    };
  }
  /**
   * A fault report's text, laid out as the desk's own form lays it out, so its handlers read it as they read the rest:
   * what is wrong, the computer, where (the unit the person is employed on, the place and the place's address where
   * the place is one of the desk's), and whom to contact (D165). A line is there only when it says something.
   */
  function faultText(fault, unit, address) {
    const lines = pairs => pairs.filter(([, value]) => value).map(([label, value]) => `${label}: ${value}`);
    return [
      [fault.problem],
      lines([['Datornamn', fault.computer]]),
      lines([
        ['Avdelning/Arbetsplats', unit],
        ['Plats', fault.place],
        ['Gatuadress', address?.street],
        ['Postnummer', address?.postcode],
        ['Postort', address?.town],
      ]),
      lines([
        ['Kontaktperson', fault.contact.name],
        ['Telefonnummer', fault.contact.phone],
        ['E-postadress', fault.contact.email],
      ]),
    ]
      .filter(block => block.length)
      .map(block => block.join('\n'))
      .join('\n\n');
  }
  /**
   * The reporter of a fault: the caller, and at a desk that keeps its own records of people, the one record of theirs.
   * Without it nothing is prepared or sent, and the person is told why.
   */
  async function reporterOf(actor) {
    if (!me(actor)) throw new Denied(UNKNOWN_CALLER);
    const known = source.reporterOf ? await source.reporterOf(me(actor)) : 'one';
    if (known === 'ambiguous') throw new Ambiguous();
    if (known !== 'one') throw new Denied(NO_REPORTER);
    return me(actor);
  }

  /**
   * Whether an item is a computer, by what the desk says it is: its kind of hardware where the desk has one (POB), else
   * its type and its name. ASSUMED: the word for it ends in "dator" or "datorarbetsplats" ("Bärbar dator", "Kraftfull
   * Bärbar datorarbetsplats"). A word that only begins so is something else ("Datorskärm"), and so is an accessory
   * ("Datorarbetsplats Tillbehör").
   */
  const isComputer = data => {
    const what = nonEmptyText(data.Hardware) ?? [data.Kind, data.Model].filter(Boolean).join(' ');
    return /dator(er|arbetsplats(er)?)?(?!\p{L})/iu.test(what) && !/skärm|tillbehör/iu.test(what);
  };
  /**
   * The person's own computers as the desk has them registered, for the fault report's suggestions (D162): the name a
   * fault report asks for, and what the person is asked with. The name is the item's designation where the desk has
   * one (POB writes a computer's name there), else its inventory number. A desk that cannot say what the person holds
   * suggests nothing: the suggestion is a help, and the fault report works without it. `id` is the desk's own id of the
   * item, there when exactly one item has the name.
   */
  async function computersOf(account) {
    let held;
    try {
      held = await source.listEquipment(account);
    } catch {
      return [];
    }
    if (!held || held.ambiguous || !held.complete) return [];
    const found = new Map();
    const items = new Map();
    for (const { Data: data } of held.items) {
      if (!isComputer(data)) continue;
      const name = nonEmptyText(data.Designation) ?? nonEmptyText(data.InventoryNumber);
      if (!name || name.length > 80) continue;
      const id = nonEmptyText(data.InventoryNumber);
      items.set(fold(name), (items.get(fold(name)) ?? new Set()).add(id));
      if (found.has(name)) continue;
      found.set(
        name,
        clip([name, nonEmptyText(data.Article) ?? nonEmptyText(data.Model)].filter(Boolean).join(' · '), 120),
      );
    }
    return [...found].map(([value, label]) => {
      const [id, ...others] = items.get(fold(value));
      return { value, label, ...(id && !others.length ? { id } : {}) };
    });
  }
  /**
   * The desk's places as answers to "Plats" (D163): the name is what is sent, and the name with the address
   * is what the person reads. A place the desk has twice, once under its name and once under a number, with the same
   * name in the same town, is one answer, the one with a name of its own. Places that share only the name are told apart
   * by their address.
   */
  /**
   * A place's address in the desk's form's three lines. The desk writes the postcode and the town on one line ("852 30
   * Sundsvall", seen 2026-12-04 on 868 of 966 places in use); a line written otherwise is the town as it stands.
   */
  const addressOf = place => {
    const split = /^(\d{3})\s?(\d{2})[\s,]+(.+)$/.exec(place.town ?? '');
    return {
      ...(place.street ? { street: place.street } : {}),
      ...(split
        ? { postcode: `${split[1]} ${split[2]}`, town: split[3].trim() }
        : place.town
          ? { town: place.town }
          : {}),
    };
  };
  const placeAnswers = places => {
    const distinct = new Map();
    const inTown = place => JSON.stringify([fold(place.name), fold(place.town ?? '')]);
    const named = new Set(places.filter(place => !place.numbered).map(inTown));
    for (const place of places) {
      if (place.numbered && named.has(inTown(place))) continue;
      const key = JSON.stringify([inTown(place), fold(place.street ?? '')]);
      if (!distinct.has(key)) distinct.set(key, place);
    }
    const shared = new Map();
    for (const place of distinct.values()) shared.set(fold(place.name), (shared.get(fold(place.name)) ?? 0) + 1);
    const answers = new Map();
    for (const place of distinct.values()) {
      const where = [place.street, place.town].filter(Boolean).join(', ');
      const value = shared.get(fold(place.name)) > 1 && where ? `${place.name}, ${where}` : place.name;
      const detail = [place.description, value === place.name ? where : ''].filter(Boolean).join(', ');
      if (value.length <= PLACE_MAX && !answers.has(value))
        answers.set(value, {
          id: place.id,
          address: addressOf(place),
          value,
          label: clip(detail ? `${value} · ${detail}` : value, 120),
          name: fold(place.name),
          text: fold([place.name, place.description, where].filter(Boolean).join(' ')),
        });
    }
    return [...answers.values()];
  };
  /**
   * Those that hold every word of the query, the ones whose name begins with it first, then those with it in the name.
   * A place asked for by its whole label is that place: it is what the person read, and may be what they answer with.
   */
  const matchingPlaces = (answers, query) => {
    const said = fold(query).trim();
    const words = said.split(/[\s,]+/).filter(word => /[\p{L}\p{N}]/u.test(word));
    const whole = a => fold(a.label) === said;
    const rank = a =>
      a.name === said || whole(a) ? 0 : a.name.startsWith(said) ? 1 : words.every(w => a.name.includes(w)) ? 2 : 3;
    return answers
      .filter(a => whole(a) || (words.length && words.every(word => a.text.includes(word))))
      .sort((a, b) => rank(a) - rank(b) || a.value.localeCompare(b.value, 'sv'))
      .map(({ value, label }) => ({ value, label }));
  };
  /**
   * What of a fault report the desk has a record of (D163 item 4): the place, when what is said is exactly one of the
   * desk's places, and the computer, when it is exactly one of the reporter's own. Anything else is in the text alone,
   * and so is everything when the desk does not answer within LINK_MS: a report is never held up by what it links to.
   * Nobody else's computer is looked up, so the name of a colleague's links nothing.
   */
  async function linksOf(reporter, { place, computer }) {
    const wanted = source.faultLinks ?? {};
    // The place is looked up for its address as well (D165), whether or not the desk keeps a reference to it.
    let timer;
    const late = new Promise(resolve => (timer = setTimeout(resolve, LINK_MS)));
    const within = read => Promise.race([read().catch(() => undefined), late]);
    try {
      const [answers, computers] = await Promise.all([
        place && source.listPlaces
          ? within(async () => {
              const { places, complete } = await source.listPlaces();
              return complete ? placeAnswers(places) : undefined;
            })
          : undefined,
        wanted.computer && computer ? within(() => computersOf(reporter)) : undefined,
      ]);
      const only = (found, said) => {
        const same = (found ?? []).filter(answer => fold(answer.value) === fold(said));
        return same.length === 1 ? same[0] : undefined;
      };
      const one = (found, said) => {
        const answer = only(found, said);
        return answer?.id ? { id: answer.id, value: answer.value } : undefined;
      };
      const where = only(answers, place);
      return {
        place: wanted.place ? one(answers, place) : undefined,
        ...(where?.address && Object.keys(where.address).length ? { address: where.address } : {}),
        computer: wanted.computer ? one(computers, computer) : undefined,
      };
    } finally {
      clearTimeout(timer);
    }
  }
  /** The same in words, after what is said of the case; nothing for a desk that keeps no such references. */
  const linkWords = links => {
    const linked = [
      links.place ? `platsen ${links.place.value}` : undefined,
      links.computer ? `datorn ${links.computer.value}` : undefined,
    ].filter(Boolean);
    return linked.length ? ` Ärendet kopplas till ${linked.join(' och ')}.` : '';
  };
  /** What the text says besides what is wrong, in words, so nobody is surprised by what the handlers read (D165). */
  const textWords = (fault, actor, links) => {
    const told = [
      actor.unitLabel ? `din avdelning (${actor.unitLabel})` : undefined,
      links.address ? 'platsens adress' : undefined,
      fault.contact.name || fault.contact.phone || fault.contact.email ? 'kontaktuppgifterna' : undefined,
    ].filter(Boolean);
    return told.length
      ? ` Beskrivningen får också ${told.length > 1 ? `${told.slice(0, -1).join(', ')} och ${told.at(-1)}` : told[0]}.`
      : '';
  };
  /**
   * The desk's places that have the name of a unit the person is employed on (D163 item 6 as amended, D165): their
   * unit first, then the others they belong to. Seldom any: few units are places by name. Nothing when the desk does
   * not answer within LINK_MS, so the form is never held up by it; the places are read on, for the first search.
   */
  async function workplacesOf(actor) {
    if (!source.listPlaces) return [];
    const units = [actor.unitLabel, ...(actor.assignments ?? []).map(a => a?.unitLabel)].filter(
      (label, i, all) => typeof label === 'string' && label.trim() && all.indexOf(label) === i,
    );
    let timer;
    const late = new Promise(resolve => (timer = setTimeout(() => resolve(undefined), LINK_MS)));
    try {
      const read = await Promise.race([source.listPlaces().catch(() => undefined), late]);
      if (!read?.complete) return [];
      const answers = placeAnswers(read.places);
      return units.flatMap(unit => answers.filter(answer => answer.name === fold(unit.trim())));
    } finally {
      clearTimeout(timer);
    }
  }
  /**
   * One answer is what the ask is filled in with; several are what the person chooses between. Past what the protocol
   * takes (25) the first are suggested and the rest are said to exist, so nobody reads the list as all there is.
   */
  const suggestionFor = (property, found) =>
    found.length === 1
      ? { [property]: { value: found[0].value } }
      : found.length
        ? {
            [property]: {
              options: found.slice(0, SUGGESTED_MAX).map(({ value, label }) => ({ value, label })),
              ...(found.length > SUGGESTED_MAX ? { more: true } : {}),
            },
          }
        : {};

  const stateOrder = row => STATES.indexOf(row.state);
  /** An errand list's order: what waits on the handler first, then the oldest. */
  const ERRAND_ORDER = ['waiting-on-me', 'new', 'active', 'waiting-on-others', 'closed'];

  const reads = {
    // The requests profile (D123): the caller's own, what waits on them first, then the oldest; what is closed is last,
    // the newest of it first.
    // A caller the desk cannot know is refused: an empty list would say that they ordered nothing (D123 item 4).
    'servicedesk.requests': async actor => {
      const person = me(actor);
      if (!person) throw new Denied(UNKNOWN_CALLER);
      const rows = (await source.listRequests({ requester: person })).map(requestRow);
      rows.sort(
        (a, b) =>
          stateOrder(a) - stateOrder(b) ||
          (a.state === 'closed' ? -1 : 1) * (Date.parse(a.since) - Date.parse(b.since)) ||
          a.ref.localeCompare(b.ref),
      );
      return { rows };
    },
    // One request with its free text, the caller's own only: anything else is not found, so nobody learns it exists.
    'servicedesk.request': async (actor, input) => {
      const number = numberOf(input.ref);
      if (!number) throw new Invalid('Ogiltig referens.');
      if (!me(actor)) throw new NotFound();
      const found = await source.getRequest(number, me(actor));
      if (!found || fold(found.Data.Requester) !== fold(me(actor))) throw new NotFound();
      return requestDetail(found);
    },
    // The errand profile (D89): the open cases the caller handles as one of the desk's staff, assigned to them or
    // waiting in their group's queue. What a person reported is a request above, so the profile's `reported` view,
    // which Clew's errand list says to every case system, is taken and answered with nothing.
    'servicedesk.errands': async (actor, input) => {
      const view = input.view ?? 'assigned';
      if (view !== 'assigned' && view !== 'reported') throw new Invalid('Okänd vy.');
      if (!me(actor)) throw new Denied(UNKNOWN_CALLER);
      if (view === 'reported') return { rows: [] };
      const at = clock().getTime();
      const rows = (await source.listErrands(me(actor)))
        // Whatever the desk answered, only what it says is this person's to handle, and still open, is a row.
        .filter(({ serviceCase, relation }) => (relation === 'assigned' || relation === 'group') && isOpen(serviceCase))
        .map(({ serviceCase, relation }) => errandRow(serviceCase, relation, at))
        .sort(
          (a, b) =>
            ERRAND_ORDER.indexOf(a.state) - ERRAND_ORDER.indexOf(b.state) ||
            Date.parse(a.since) - Date.parse(b.since) ||
            a.ref.localeCompare(b.ref),
        );
      return { rows };
    },
    // One errand the caller handles, with the reporter's own text: anything else is not found, so nobody learns that
    // it exists. As its reporter the person opens it as a request.
    'servicedesk.errand': async (actor, input) => {
      const id = errandIdOf(input.ref);
      if (!id) throw new Invalid('Ogiltig ärendereferens.');
      const found = me(actor) ? await source.getErrand(id, me(actor)) : null;
      if (!found || (found.relation !== 'assigned' && found.relation !== 'group')) throw new NotFound(NO_ERRAND);
      return errandDetail(found.serviceCase, found.relation, clock().getTime());
    },
    // Reporting a fault. Writes nothing: the work item it answers has one button, the execute below; what the
    // assistant was told is shown by Clew as a draft of that button's asks, which the person can change before
    // anything is sent.
    'servicedesk.reportFault': async (actor, input) => {
      const reporter = await reporterOf(actor);
      // What is known already is filled in, so the person is not asked for it (D162, D165): their one computer, or the
      // ones to choose between, when the fault is said to be their own computer's (a wrong computer on the case is worse
      // than none, so nothing is filled in when nobody has said whose it is); the place, where a
      // unit the person is employed on has the name of one of the desk's places (D163 item 6 as amended); and whom to
      // contact, the person themselves, with the address and the phone number Clew's directory has for them. All of it
      // stays an answer the person can change or remove.
      const own = input?.about === 'own-computer';
      const [computers, workplace] = await Promise.all([own ? computersOf(reporter) : [], workplacesOf(actor)]);
      const suggested = {
        ...suggestionFor('computer', computers),
        ...suggestionFor('place', workplace),
        ...(actor.name ? suggestionFor('contactName', [{ value: clip(actor.name, NAME_MAX) }]) : {}),
        ...(actor.phone ? suggestionFor('contactPhone', [{ value: clip(actor.phone, PHONE_MAX) }]) : {}),
        ...(actor.email ? suggestionFor('contactEmail', [{ value: clip(actor.email, EMAIL_MAX) }]) : {}),
      };
      return {
        topic: 'servicedesk:fault',
        area: 'it-service',
        title: 'Felanmäl IT',
        summary:
          'Ett utkast till en felanmälan i IT-servicedesken. Inget är skickat: fyll i det som saknas och skicka. Fel i lokaler anmäls inte här.',
        reason: 'Du bad om att göra en felanmälan',
        items: [],
        actions: [
          {
            id: 'send',
            label: 'Skicka felanmälan',
            capability: 'servicedesk.createCase',
            kind: 'execute',
            role: 'primary',
            ...(Object.keys(suggested).length ? { suggested } : {}),
          },
        ],
      };
    },
    // The desk's places that match what the person has written (D163). Nothing in it is about a person: a place has a
    // name and an address, and the desk is asked for the same list whoever searches.
    'servicedesk.places': async (actor, input) => {
      if (!me(actor)) throw new Denied(UNKNOWN_CALLER);
      if (typeof input.query !== 'string' || !input.query.trim()) throw new Invalid('Skriv vad du söker efter.');
      const { places, complete } = await source.listPlaces();
      const found = matchingPlaces(placeAnswers(places), input.query);
      return {
        options: found.slice(0, SUGGESTED_MAX),
        ...(found.length > SUGGESTED_MAX || !complete ? { more: true } : {}),
      };
    },
    // What servicedesk.createCase will do with the same input (D112), checked as it checks and written nowhere.
    'servicedesk.createEffect': async (actor, input) => {
      const reporter = await reporterOf(actor);
      const fault = faultOf(input);
      const { title } = fault;
      const links = await linksOf(reporter, fault);
      return {
        rows: [
          {
            label: 'Ett ärende skapas i IT-servicedesken',
            detail: clip(
              `${/[.!?]$/.test(title) ? title : `${title}.`} Du står som anmälare.${source.faultKind ? ` Typ: ${source.faultKind}.` : ''}${linkWords(links)}${textWords(fault, actor, links)}`,
              400,
            ),
          },
        ],
      };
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
      const group = found.Data.ResponsibleGroup;
      return {
        rows: [
          {
            label: `Din kommentar läggs till på ${row.label}`,
            detail: [
              group ? `${group} ser den i ärendet` : 'Den syns i ärendet hos IT-servicedesken',
              // A desk that does not record who wrote a comment gets the name and the time in the text itself.
              source.signsComments ? 'med ditt namn och tiden först i texten' : '',
            ]
              .filter(Boolean)
              .join(', '),
          },
        ],
      };
    },
    // What ending or moving a person's services on a unit will order (D112), checked as the order checks it; nothing
    // is sent. A dry run says so before the person decides.
    'servicedesk.endServicesEffect': async (actor, input) => {
      const { services, yearly } = await servicesToOrder('end', actor, input);
      return {
        rows: [
          { label: orderLine('end', countIn(services)), detail: orderDetail('end', yearly) },
          ...(source.orders === 'dry' ? [{ label: DRY_RUN }] : []),
        ],
      };
    },
    'servicedesk.moveServicesEffect': async (actor, input) => {
      const { services, yearly, note, elsewhere, organisation, tellsElsewhere } = await servicesToOrder(
        'move',
        actor,
        input,
      );
      return {
        rows: [
          {
            label: orderLine('move', countIn(services)),
            detail: orderDetail('move', yearly) + (note ? ', med ditt meddelande' : ''),
          },
          // Where the desk has the person, said before the manager decides: the desk may be behind, or the manager.
          ...(elsewhere
            ? [{ label: elsewhereWords(organisation) }]
            : tellsElsewhere
              ? [
                  {
                    label: 'IT-servicedesken har personen på den här enheten',
                    detail: 'Begär flytten bara om du vet att personen har bytt enhet',
                  },
                ]
              : []),
          ...(source.orders === 'dry' ? [{ label: DRY_RUN }] : []),
        ],
      };
    },
    // The services a manager has reason to act on (D151 item 7): each service whose person the desk no longer has, or
    // has in another unit, a row a service and sorted by the person, those who have left first. The row opens that
    // person's services on the unit, where the order is placed. A unit still being read is a row that says so.
    'servicedesk.attention': async (actor, input) => {
      const { read, pending } = await unitDetail(actor, input, 'listUnitHolders');
      const total = read.length + pending.length;
      const rows = read
        .flatMap(({ unit, held }) =>
          held.items
            .filter(i => i.Data.HolderInactive || i.Data.HolderElsewhere)
            .map(({ Data: data }) => ({
              ref: `service:${CONNECTOR}:${hash([unit.unitId, data.Id]).slice(0, 16)}`,
              model: data.Model,
              ...(data.Kind ? { kind: data.Kind } : {}),
              name: data.Holder ?? NO_NAME,
              status: [
                data.HolderInactive ? HAS_LEFT : belongsTo(data.HolderOrganisation),
                orderedFor(data.Id) ? ORDERED[orderedFor(data.Id).kind] : '',
              ]
                .filter(Boolean)
                .join('. '),
              ...(howMany(data) > 1 ? { quantity: howMany(data) } : {}),
              ...(data.PricePeriod === 'år' ? { cost: money(data.Price) } : {}),
              account: data.Account,
              ...(total > 1 ? { unitName: unit.name } : {}),
              unit: unit.unitId,
              holder: holderWord(unit.unitId, data.Customer),
              gone: !!data.HolderInactive,
            })),
        )
        .sort(
          (a, b) =>
            Number(b.gone) - Number(a.gone) ||
            a.name.localeCompare(b.name, 'sv') ||
            a.holder.localeCompare(b.holder) ||
            (b.cost ?? 0) - (a.cost ?? 0) ||
            a.model.localeCompare(b.model, 'sv') ||
            a.ref.localeCompare(b.ref),
        )
        .map(({ gone, ...row }) => row);
      return {
        choices: accountChoices(actor, input.unit).slice(0, 50),
        rows: [
          ...rows,
          ...pending.map(unit => ({
            ref: `costs:${CONNECTOR}:pending:${hash(unit.unitId).slice(0, 16)}`,
            model: STILL_READ,
            unitName: unit.name,
          })),
          ...(rows.length > 1 && !pending.length
            ? [
                {
                  ref: `costs:${CONNECTOR}:attention-sum`,
                  model: 'Summa',
                  cost: money(rows.reduce((n, row) => n + (row.cost ?? 0), 0)),
                },
              ]
            : []),
        ],
      };
    },
    // One person's services on one unit's cost centres, as a page (D151 item 7): who they are registered to and whether
    // the desk still has that person, what they cost, each service, and what is ordered for them. The heading names the
    // unit and the count, never the person, since a work item started from the page carries it (item 10).
    'servicedesk.holder': async (actor, input) => {
      const found = await holderOf(actor, input);
      const { unit, items } = found;
      const perYear = items.filter(i => i.Data.PricePeriod === 'år');
      const other = countIn(items) - countIn(perYear);
      const orders = items.map(i => orderedFor(i.Data.Id)).filter(Boolean);
      return {
        title: `${countOf(countIn(items)).replace(/^(\d+) /, '$1 IT-')} på ${unit.name}`,
        person: found.name,
        // Said only of someone a manager has reason to act on; the actions on the page are what can be done about it.
        ...(found.inactive ? { status: HAS_LEFT } : found.elsewhere ? { status: belongsTo(found.organisation) } : {}),
        ...(orders.length
          ? {
              ordered:
                (orders.length < items.length
                  ? `${countIn(items.filter(i => orderedFor(i.Data.Id)))} av ${countIn(items)}: `
                  : '') + orderWords(orders[0]),
            }
          : {}),
        ...(other ? { excluded: notPerYear(other) } : {}),
        // The unit and the count are the title, and the cost centre is on every row: the figures are the price alone.
        metrics: priceFigures(perYear.reduce((n, i) => n + i.Data.Price, 0)),
        rows: [...items]
          .sort((a, b) => b.Data.Price - a.Data.Price || a.Data.Model.localeCompare(b.Data.Model, 'sv'))
          .map(({ Data: data }) => {
            const order = orderedFor(data.Id);
            return {
              ref: `service:${CONNECTOR}:${hash([unit.unitId, data.Id]).slice(0, 16)}`,
              model: data.Model,
              ...(data.Kind ? { kind: data.Kind } : {}),
              since: data.AssignedOn,
              ...(howMany(data) > 1 ? { quantity: howMany(data) } : {}),
              ...(data.PricePeriod === 'år' ? { cost: money(data.Price) } : {}),
              account: data.Account,
              ...(order ? { ordered: ORDER_KIND[order.kind] } : {}),
            };
          }),
      };
    },
    // One row of "IT-kostnader" opened (D166): one service on one cost centre of a unit the caller is manager of. The
    // key figures are over all of them; the rows are those the page shows, registered to a person or to nobody. Each
    // registered row opens that person's services on the unit by the word "per person" carries.
    'servicedesk.service': async (actor, input) => {
      if (typeof input.unit !== 'string' || typeof input.account !== 'string' || typeof input.service !== 'string')
        throw new NotFound(NO_SERVICE);
      const { read } = await unitDetail(actor, { unit: input.unit, account: input.account }, 'listUnitHolders');
      const { unit, held } = read[0];
      const all = held.items.filter(i => i.Data.Model === input.service);
      if (!all.length) throw new NotFound(NO_SERVICE);
      const shown =
        input.who === 'person'
          ? all.filter(i => i.Data.Customer)
          : input.who === 'nobody'
            ? all.filter(i => !i.Data.Customer)
            : all;
      const perYear = all.filter(i => i.Data.PricePeriod === 'år');
      const other = countIn(all) - countIn(perYear);
      const registered = all.filter(i => i.Data.Customer);
      const people = new Set(registered.map(i => i.Data.Customer)).size;
      const nobody = countIn(all) - countIn(registered);
      const gone = countIn(registered.filter(i => i.Data.HolderInactive || i.Data.HolderElsewhere));
      const tells = !!held.tellsElsewhere;
      // Those who have left first, then those in another unit, by name; those registered to nobody last.
      const rank = data => (!data.Customer ? 3 : data.HolderInactive ? 0 : data.HolderElsewhere ? 1 : 2);
      const nameOf = data => (data.Customer ? (data.Holder ?? NO_NAME) : NOBODY);
      // What each item is, as a person's list of services has it: what it is called (a computer's name), its model and,
      // for a thing one can hold, its serial number. The desk's own id for the item says nothing to a manager. A desk
      // that keeps them on the record has them already; the item is read where any of them is missing.
      const known = data => data.Designation && data.Article && (data.SerialNumber || !data.Hardware);
      const ids = shown.filter(i => !known(i.Data) && i.Data.InventoryNumber).map(i => i.Data.InventoryNumber);
      const what = source.describeItems && ids.length ? await source.describeItems(ids) : new Map();
      const itemOf = data => {
        const item = what.get(data.InventoryNumber) ?? {};
        const hardware = data.Hardware ?? item.kind;
        const serial = data.SerialNumber ?? item.serial;
        return {
          designation: data.Designation ?? item.designation,
          article: data.Article ?? item.article,
          // A serial number only where the item is a thing, as on a person's list: a licence's says nothing.
          serial: hardware ? serial : undefined,
        };
      };
      const rows = [...shown]
        .sort(
          (a, b) =>
            rank(a.Data) - rank(b.Data) ||
            nameOf(a.Data).localeCompare(nameOf(b.Data), 'sv') ||
            String(a.Data.AssignedOn ?? '').localeCompare(String(b.Data.AssignedOn ?? '')) ||
            String(a.Data.Id).localeCompare(String(b.Data.Id)),
        )
        .map(({ Data: data }) => {
          const order = orderedFor(data.Id);
          const item = itemOf(data);
          const status = [
            data.HolderInactive ? HAS_LEFT : data.HolderElsewhere ? belongsTo(data.HolderOrganisation) : '',
            order ? orderWords(order) : '',
          ]
            .filter(Boolean)
            .join('. ');
          return {
            ref: `service:${CONNECTOR}:${hash([unit.unitId, data.Id]).slice(0, 16)}`,
            name: nameOf(data),
            ...(data.HolderAccount ? { person: data.HolderAccount } : {}),
            ...(data.Customer ? { unit: unit.unitId, holder: holderWord(unit.unitId, data.Customer) } : {}),
            ...(item.designation ? { designation: String(item.designation).slice(0, 80) } : {}),
            ...(item.article ? { article: String(item.article).slice(0, 120) } : {}),
            ...(item.serial ? { serial: String(item.serial).slice(0, 80) } : {}),
            ...(data.AssignedOn ? { since: data.AssignedOn } : {}),
            ...(howMany(data) > 1 ? { quantity: howMany(data) } : {}),
            ...(data.PricePeriod === 'år' ? { cost: money(data.Price) } : {}),
            ...(status ? { status: status.slice(0, 200) } : {}),
          };
        });
      const kind = all.find(i => i.Data.Kind)?.Data.Kind;
      const narrowed = { unit: unit.unitId, account: input.account, service: input.service };
      return {
        title: input.service,
        ...(kind ? { kind } : {}),
        unitName: unit.name,
        account: input.account,
        ...(other ? { excluded: notPerYear(other) } : {}),
        metrics: [
          ...priceFigures(perYear.reduce((n, i) => n + i.Data.Price, 0)),
          {
            ...figure('count', 'Tjänster', countIn(all), 'st'),
            comparison: `För ${people} ${people === 1 ? 'person' : 'personer'}`,
          },
          {
            ...figure('nobody', NOBODY, nobody, 'st'),
            // The figure leads to the services it counts (D157), on this same page.
            ...(nobody && input.who !== 'nobody'
              ? { opens: { capability: 'servicedesk.service', title: NOBODY, input: { ...narrowed, who: 'nobody' } } }
              : {}),
          },
          ...(gone
            ? [
                {
                  ...figure('gone', tells ? 'Slutat eller bytt enhet' : 'Har slutat men kostar', gone, 'st'),
                  tone: 'warn',
                },
              ]
            : []),
        ],
        rows,
      };
    },
    // The read-back (D45): the operation log, and when the answer was lost before it was logged, the desk itself, which
    // filed the order, or added the comment, under the operation id.
    'servicedesk.lookup': async (actor, input) => {
      const op = state.get('op:' + input.operationId);
      if (op) return op.person === actorKey(actor) ? { found: true, result: op.result } : { found: false };
      // A desk that takes orders to end or move services files each under a reference made from the operation id.
      if (source.findOrder) {
        const placed = await source.findOrder('clew-' + hash(input.operationId).slice(0, 32));
        if (placed)
          return {
            found: true,
            result: {
              headline: `Beställt hos IT-servicedesken, ärende ${placed.number}.`,
              rows: [{ ref: `order:${CONNECTOR}:${placed.number}`, label: 'Beställning', outcome: 'done', detail: '' }],
            },
          };
      }
      // A desk that files orders from the catalogue under the operation id (the fixture).
      const filed = source.findByReference ? await source.findByReference(input.operationId) : null;
      if (filed)
        return me(actor) && fold(filed.Data.Requester) === fold(me(actor))
          ? { found: true, result: orderReceipt(filed) }
          : { found: false };
      // A desk that takes comments finds one by the operation id it was added under.
      const commented = source.findCommentByReference ? await source.findCommentByReference(input.operationId) : null;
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
      // A desk that cannot say whom a case is for (`contacts: false`) is not asked: nothing is counted as ordered.
      const requests = filter => (source.listRequests && source.contacts !== false ? source.listRequests(filter) : []);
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
          devices: countIn(held.items),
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
      const other = countIn(items) - countIn(perYear);
      return {
        title: 'Det här står på dig hos IT-servicedesken',
        note: PRICES + (other ? ' ' + sentence(otherPriced(other)) : ''),
        metrics: [
          ...priceFigures(perYear.reduce((n, i) => n + i.Data.Price, 0)),
          figure('count', 'Tjänster', countIn(items), 'st'),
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
          if (!held) return { ...row, status: 'Saknar kostnadsställe' };
          const account = held.accounts.join(', ');
          if (!held.complete) return { ...row, account, status: 'Fler tjänster än som kan visas' };
          // The price for a year is summed over the services that have one; the rest are counted and said to be left out.
          const perYear = held.items.filter(i => i.Data.PricePeriod === 'år');
          const other = countIn(held.items) - countIn(perYear);
          return {
            ...row,
            account,
            count: countIn(held.items),
            unassigned: countIn(held.items.filter(i => !i.Data.Registered)),
            cost: money(perYear.reduce((n, i) => n + i.Data.Price, 0)),
            // What the price leaves out stands with the price, as on the list by person.
            ...(other ? { excluded: notPerYear(other), other } : {}),
          };
        })
        .sort((a, b) => a.name.localeCompare(b.name, 'sv') || a.ref.localeCompare(b.ref));
      const left = rows.reduce((n, row) => n + (row.other ?? 0), 0);
      return {
        rows: [
          ...rows.map(({ other, ...row }) => row),
          // The sum is there only when every unit has its own figures.
          ...(rows.length > 1 && rows.every(row => row.cost !== undefined)
            ? [
                {
                  ref: `costs:${CONNECTOR}:sum`,
                  name: 'Summa',
                  count: rows.reduce((n, row) => n + row.count, 0),
                  unassigned: rows.reduce((n, row) => n + row.unassigned, 0),
                  cost: money(rows.reduce((n, row) => n + row.cost, 0)),
                  ...(left ? { excluded: notPerYear(left) } : {}),
                },
              ]
            : []),
          // A row says how many of its services have nobody registered only when some have, as "IT-kostnader" does.
        ].map(({ unassigned, ...row }) => ({ ...row, ...(unassigned ? { unassigned } : {}) })),
      };
    },
    // One unit's cost centres, or those of every unit the caller is manager of, as one page: the key figures, the price
    // by type of service, and one row for each service on each cost centre, the dearest first, with the sum last.
    // While some of the units are still being read the page shows the ones that are, names the others, and every
    // figure and the sum say how many of the units they are over.
    'servicedesk.costs': async (actor, input) => {
      const asked = unitsOf(actor, input.unit);
      const { read: whole, pending } = await unitDetail(actor, input, 'listUnitHolders');
      // The types of service the page can be narrowed to (D166), each with how many there are, from everything read;
      // a type asked for that is not among them is still a choice, so the page says what it is narrowed to.
      const kindOf = data => data.Kind ?? NO_TYPE;
      const counted = new Map();
      for (const { held } of whole)
        for (const { Data: data } of held.items)
          counted.set(kindOf(data), (counted.get(kindOf(data)) ?? 0) + howMany(data));
      if (input.kind !== undefined && typeof input.kind !== 'string') throw new Invalid('Ogiltig förfrågan.');
      if (input.kind !== undefined && !counted.has(input.kind)) counted.set(input.kind, 0);
      const kinds = [...counted]
        .sort((a, b) => a[0].localeCompare(b[0], 'sv'))
        .map(([kind, n]) => ({ value: kind, label: `${kind} (${n})`.slice(0, 120) }));
      const read =
        input.kind === undefined
          ? whole
          : whole.map(({ unit, held }) => ({
              unit,
              held: { ...held, items: held.items.filter(i => kindOf(i.Data) === input.kind) },
            }));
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
            // The row opens the service on its cost centre (D166).
            unit: unit.unitId,
            yearly: true,
          };
          // Some agreements of a service carry no type: the row takes the type of one that does.
          group.kind ??= data.Kind;
          group.count += howMany(data);
          group.unassigned += data.Registered ? 0 : howMany(data);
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
      const other = countIn(items) - countIn(perYear);
      // Units without a cost centre are named, unless the page is narrowed to one cost centre: the others are then
      // left out by the choice, not for want of one.
      const without =
        input.account !== undefined
          ? []
          : asked.filter(
              unit => !read.some(r => r.unit.unitId === unit.unitId) && !pending.some(p => p.unitId === unit.unitId),
            );
      // The price by type of service, the dearest first; past a dozen the rest are one bar.
      // Each type is named with how many services it is, as the startsidan prototype names a category.
      const byType = new Map();
      for (const { Data: data } of perYear) {
        const type = byType.get(data.Kind ?? NO_TYPE) ?? [0, 0];
        byType.set(data.Kind ?? NO_TYPE, [type[0] + data.Price, type[1] + howMany(data)]);
      }
      const types = [...byType]
        .map(([type, [cost, count]]) => [type, cost, count])
        .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'sv'));
      const bars = (
        types.length > 12
          ? [
              ...types.slice(0, 11),
              ['Övriga', types.slice(11).reduce((n, t) => n + t[1], 0), types.slice(11).reduce((n, t) => n + t[2], 0)],
            ]
          : types
      ).map(([type, cost, count]) => [`${type} (${count})`, cost]);
      const people = new Set(items.map(i => i.Data.Customer).filter(Boolean)).size;
      const unassigned = countIn(items.filter(i => !i.Data.Registered));
      // What is still paid for people the desk no longer has: the prototype's "Slutat men kostar".
      const left = perYear.filter(i => i.Data.HolderInactive);
      const leavers = new Set(items.filter(i => i.Data.HolderInactive).map(i => i.Data.Customer)).size;
      // And for people the desk has in another organisation than the unit's, where the installation lets it tell.
      const moved = perYear.filter(i => i.Data.HolderElsewhere);
      const movers = new Set(items.filter(i => i.Data.HolderElsewhere).map(i => i.Data.Customer)).size;
      const tells = read.some(r => r.held.tellsElsewhere);
      const persons = n => `${n} ${n === 1 ? 'person' : 'personer'}`;
      const names = units => units.map(unit => unit.name).join(', ');
      const accounts = [...new Set(read.flatMap(r => r.held.accounts))];
      // One unit is the page's title, with its cost centre where it has one alone; several are counted in the title
      // and named among the facts. The cost centres are the page's choice and every row's, so no fact repeats them.
      const one = read.length === 1 ? read[0].unit.name : undefined;
      const account = input.account ?? (accounts.length === 1 ? accounts[0] : undefined);
      return {
        title: part || (one ? one + (account !== undefined ? `\u00a0· ${account}` : '') : `${read.length} enheter`),
        choices: accountChoices(actor, input.unit).slice(0, 50),
        kinds: kinds.slice(0, 50),
        ...(read.length > 1 || pending.length ? { units: names(read.map(r => r.unit)).slice(0, 400) } : {}),
        // What the page is not over, each under its own name: units still being read, units without a cost centre, and
        // services whose price is for something other than a year.
        ...(pending.length ? { pending: `${names(pending)}. Visas när sidan läses in igen.`.slice(0, 400) } : {}),
        ...(without.length ? { noAccount: names(without).slice(0, 400) } : {}),
        ...(other ? { excluded: notPerYear(other) } : {}),
        metrics: [
          // The four figures of the startsidan prototype's page: a month, a year, how many for how many people, and
          // what is still paid for people who have left.
          ...priceFigures(
            perYear.reduce((n, i) => n + i.Data.Price, 0),
            period,
          ),
          {
            ...figure('count', 'Tjänster', countIn(items), 'st', period),
            comparison:
              `För ${people} ${people === 1 ? 'person' : 'personer'}` +
              (unassigned ? `, ${unassigned} utan registrerad person` : ''),
          },
          {
            ...figure(
              'gone',
              tells ? 'Slutat eller bytt enhet' : 'Har slutat men kostar',
              money([...left, ...moved].reduce((n, i) => n + i.Data.Price, 0)),
              'kr',
              period,
            ),
            comparison:
              [leavers ? `${persons(leavers)} har slutat` : '', movers ? `${persons(movers)} har bytt enhet` : '']
                .filter(Boolean)
                .join(', ') || (tells ? 'Ingen har slutat eller bytt enhet' : 'Ingen som har slutat'),
            // The figure leads to the services it counts (D157), narrowed as this page is.
            ...(leavers || movers
              ? {
                  tone: 'warn',
                  opens: {
                    capability: 'servicedesk.attention',
                    title: 'Slutat eller bytt enhet',
                    input: {
                      ...(input.unit !== undefined ? { unit: input.unit } : {}),
                      ...(input.account !== undefined ? { account: input.account } : {}),
                    },
                  },
                }
              : {}),
          },
        ],
        series: {
          title: 'Pris per år efter typ av tjänst',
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
          // A row says how many of its services have nobody registered only when some have: the cell is then
          // "2 utan registrerad person" under the count, and empty for every other row.
        ].map(({ unassigned: without, ...row }) => ({ ...row, ...(without ? { unassigned: without } : {}) })),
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
            name: data.Customer ? (data.Holder ?? NO_NAME) : NOBODY,
            ...(data.HolderAccount ? { person: data.HolderAccount } : {}),
            count: 0,
            cost: 0,
            other: 0,
            inactive: !!data.HolderInactive,
            elsewhere: !!data.HolderElsewhere,
            organisation: data.HolderOrganisation,
            ordered: 0,
            ...(total > 1 ? { unitName: unit.name } : {}),
            // The row opens the person's services on the unit, by a word of the connector's own.
            ...(data.Customer ? { unit: unit.unitId, holder: holderWord(unit.unitId, data.Customer) } : {}),
            registered: !!data.Customer,
          };
          group.count += howMany(data);
          if (orderedFor(data.Id)) group.ordered += howMany(data);
          if (data.PricePeriod === 'år') group.cost += data.Price;
          else group.other += howMany(data);
          groups.set(key, group);
        }
      const left = [...groups.values()].reduce((n, group) => n + group.other, 0);
      const all = [...groups.values()].map(({ cost, other, inactive, elsewhere, organisation, ordered, ...row }) => {
        const status = [
          inactive ? HAS_LEFT : elsewhere ? belongsTo(organisation) : '',
          ordered ? (ordered === row.count ? 'Beställt' : `${ordered} av ${row.count} beställda`) : '',
        ]
          .filter(Boolean)
          .join('. ');
        // What a manager acts on: 2 for someone the desk no longer has, 1 for someone it has in another unit.
        return {
          ...row,
          gone: inactive ? 2 : elsewhere ? 1 : 0,
          cost: money(cost),
          // What the price leaves out stands with the price, not with where the person is.
          ...(other ? { excluded: notPerYear(other) } : {}),
          ...(status ? { status } : {}),
        };
      });
      // Those the desk no longer has come first, then those it has elsewhere; then the dearest.
      const byCost = (a, b) =>
        b.gone - a.gone ||
        (b.cost ?? 0) - (a.cost ?? 0) ||
        a.name.localeCompare(b.name, 'sv') ||
        a.ref.localeCompare(b.ref);
      const rows = [...all.filter(row => row.registered).sort(byCost), ...all.filter(row => !row.registered)].map(
        ({ registered, gone, ...row }) => row,
      );
      return {
        choices: accountChoices(actor, input.unit).slice(0, 50),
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
                  ...(left ? { excluded: notPerYear(left) } : {}),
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
    // Orders to the desk about one person's services on a unit (D151 item 7): a case there, never a change here.
    'servicedesk.endServices': (actor, input, _relations, operationId) => placeOrder('end', actor, input, operationId),
    'servicedesk.moveServices': (actor, input, _relations, operationId) =>
      placeOrder('move', actor, input, operationId),
    // A fault report: a case at the desk with the caller as its reporter. Nothing in the input can make the reporter
    // someone else. What was reported is the person's request from now on: the receipt names it as their list will.
    'servicedesk.createCase': async (actor, input, _relations, operationId) => {
      const reporter = await reporterOf(actor);
      const fault = faultOf(input);
      const links = await linksOf(reporter, fault);
      const made = await source.reportFault({
        reporter,
        title: fault.title,
        description: faultText(fault, actor.unitLabel, links.address),
        ...(links.place ? { placeId: links.place.id } : {}),
        ...(links.computer ? { computerId: links.computer.id } : {}),
        ...(operationId ? { reference: operationId } : {}),
      });
      if (!made || fold(made.Data.Requester) !== fold(reporter)) throw new Conflict(SAME_ID);
      const shown = requestRow(made);
      return {
        headline: 'Felanmälan är skickad',
        rows: [
          {
            ref: shown.ref,
            label: shown.label,
            outcome: 'done',
            detail: `Ärendet ${made.Data.Number} är skapat i IT-servicedesken med dig som anmälare.`,
          },
        ],
      };
    },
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
        // The name Clew vouched for, for a desk that writes who commented into the text itself (`signsComments`).
        authorName: actor.name,
        text,
        ...(operationId ? { reference: operationId, digest } : {}),
      });
      if (!filed) throw new NotFound();
      // A comment the desk added under this operation id before must be this caller's with this input.
      const kept = operationId && filed.Data.Comments?.find(c => c.Reference === operationId);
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
      // Whether it is an order or a fault report, where the desk's type says which.
      const kind = kindOfCase(serviceCase);
      const incident = kind === 'fault';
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
        reason: `${incident ? 'Du felanmälde' : forOther ? 'Du beställde åt en medarbetare' : kind ? 'Du beställde' : 'Du anmälde eller beställde'} ${shortDate(row.since)}`,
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
            label: incident ? 'Se felanmälan' : kind ? 'Se beställningen' : 'Visa',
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
    // took. Never a value of a record. Where the person's own token is checked, the desk is asked with one account
    // and its own log shows only that account, so the line also says who asked (the account the identity provider
    // vouched for) and, for one case, which: never its title, its text or a name from the desk.
    const began = clock().getTime();
    let called = { capability: url.pathname.slice('/clew/'.length) };
    const said = (outcome, more = {}) =>
      log?.({ at: now(), ...called, outcome, ...more, ms: clock().getTime() - began });
    try {
      const account = await identify(actor, request.headers.get('x-clew-delegated-token'));
      if (account) called = { ...called, account };
      if (url.pathname === '/clew/scan') {
        if (!declared.scan) return fail('not-found', 'Okänd adress.', 404);
        // Nobody to scan for is a failure, never a complete observation of nothing.
        if (!me(actor)) return fail('denied', UNKNOWN_CALLER, 403);
        const drafts = await scan(actor, me(actor));
        said('answered', { rows: drafts.length });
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
      const opened = errandIdOf(input.ref) ?? numberOf(input.ref);
      called = {
        capability: name,
        ...(account ? { account } : {}),
        ...(opened ? { case: opened } : {}),
        ...(Array.isArray(input.keys) ? { keys: input.keys.length } : {}),
      };
      let output;
      if (reads[name]) output = await reads[name](actor, input, relations);
      else {
        output = await execute(actor, name, input, request.headers.get('x-clew-operation-id') ?? undefined, relations);
        // The order is filed; the answer is lost on the way back. Clew must read it back, never order again.
        if (fault === 'crash-after-commit') return fail('unavailable', 'IT-servicedesken svarar inte just nu.', 503);
      }
      // A case that was filed is named in the line, as one that was opened is.
      if (name === 'servicedesk.createCase' && output?.rows?.[0]?.outcome === 'done')
        called = { ...called, case: numberOf(output.rows[0].ref) };
      said('answered', Array.isArray(output?.rows) ? { rows: output.rows.length } : {});
      return json({ output });
    } catch (error) {
      said(
        error instanceof SourceUnavailable
          ? 'unavailable'
          : error instanceof Refusal
            ? 'refused'
            : error instanceof NotFound
              ? 'not-found'
              : error instanceof Ambiguous
                ? 'ambiguous'
                : 'failed',
        error instanceof NotFound || error instanceof Ambiguous
          ? {}
          : { reason: error instanceof SourceUnavailable || error instanceof Refusal ? error.message : error?.name },
      );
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
