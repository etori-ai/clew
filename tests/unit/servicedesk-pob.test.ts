import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { openRef, type Relation, type View } from '../../packages/contracts/src/index';
import { UNKNOWN, modelReading, type Actor, type RelationResolver } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { pobAddress, readConfig } from '../../connectors/servicedesk/config.mjs';
import { createConnector } from '../../connectors/servicedesk/connector.mjs';
import { pobDesk } from '../../connectors/servicedesk/desk.mjs';
import { amount, createPobServices } from '../../connectors/servicedesk/pob.mjs';
import { assertionFor, testJwks } from '../connector-authority';

/**
 * The service desk with POB as its source (D151): what a person holds, read from POB's service agreements with their
 * prices, for the person themself and for their manager. POB is made up here and answers in the shapes read from a
 * running POB 2.3 (connectors/servicedesk/README.md): a bare list of `{ Type, Data }`, every value a string, a
 * reference as `{ Data: { Id, … } }`, an amount with a decimal comma, a time without a zone. The connector checks the
 * person's own token, finds the one customer record that carries their account, and compares every row again.
 */
const ID = 'servicedesk';
const secret = 'test-secret-test-secret';
const at = Date.parse('2026-11-27T09:00:00+01:00');
const issuer = 'https://idp.test/realms/clew';
const AUTHORIZATION = 'POBApi made-up-key';

const person = (userName: string, name: string, role: Actor['role']): Actor => ({
  id: 'person-' + userName,
  name,
  unitId: 'unit-skola',
  unitLabel: 'Enheten',
  role,
  userName,
});
const hillevi = person('hillevi', 'Hillevi Berg', 'manager');
const anna = person('anna', 'Anna Lindqvist', 'employee');
const karin = person('karin', 'Karin Holm', 'employee');

const READS: Record<string, Record<string, Relation>> = {
  hillevi: { hillevi: 'self', anna: 'managed', karin: 'managed', erik: 'managed' },
  anna: { anna: 'self' },
  karin: { karin: 'self' },
};
const KNOWN = new Set(['hillevi', 'anna', 'karin', 'erik', 'hassan']);
const directory: RelationResolver = async (actor, entity, keys, admits) =>
  keys.flatMap(asked => {
    const key = asked.toLowerCase();
    if (entity !== 'person' || !actor.userName || !KNOWN.has(key)) return [];
    const relation = READS[actor.userName.toLowerCase()]?.[key] ?? 'colleague';
    return admits.includes(relation) ? [{ asked, key, relation }] : [];
  });

/** An identity provider: a key pair, its public key set, and tokens signed with it. */
function provider() {
  const keys = generateKeyPair('RS256', { extractable: true });
  return {
    jwks: async () => ({
      keys: [{ ...(await exportJWK((await keys).publicKey)), kid: 'idp-1', alg: 'RS256', use: 'sig' }],
    }),
    token: async (username: string, claims: Record<string, unknown> = {}) =>
      new SignJWT({ preferred_username: username, iss: issuer, aud: ID, exp: at / 1000 + 60, ...claims })
        .setProtectedHeader({ alg: 'RS256', kid: 'idp-1', typ: 'JWT' })
        .sign((await keys).privateKey),
  };
}
const idp = provider();
const stranger = provider();
const as = (username: string, claims?: Record<string, unknown>) => ({
  delegate: async () => idp.token(username, claims),
});

type Envelope = { Type: string; Data: Record<string, unknown> };
/** The responsibility number of the school's cost centre, as the installation states it for `unit-skola`. */
const COST_CENTRE = '90010100';
const ref = (id: string, description?: string) => ({
  Type: 'Ref',
  $id: id,
  Data: { Id: id, ...(description ? { Description: description } : {}) },
});
const customer = (id: string, account: string, extra: Record<string, unknown> = {}): Envelope => ({
  Type: 'Customer',
  Data: { Id: id, DomainUserId: account, 'Virtual.IsLogicallyDeleted': '', ...extra },
});
/** The names POB has on its customer records. */
const NAMES: Record<string, [string, string]> = {
  'c-anna': ['Anna', 'Lindqvist'],
  'c-hillevi': ['Hillevi', 'Berg'],
  'c-xanna': ['Xanna', 'Ek'],
  'c-gone': ['Gunnar', 'Holm'],
  'c-moved': ['Maria', 'Sund'],
  'c-noorg': ['Nils', 'Ek'],
};
const customerRef = (id: string) => ({
  Type: 'Customer',
  $id: id,
  Data: { Id: id, FirstName: NAMES[id]?.[0] ?? '', LastName: NAMES[id]?.[1] ?? '' },
});
/** One item as POB answers it: its kind and article by reference, and a description that says where it stands. */
const item = (id: string, kind: string, article: string, extra: Record<string, unknown> = {}): Envelope => ({
  Type: 'ConfigurationItem',
  Data: {
    Id: id,
    CIType: ref('k-' + id, kind),
    Item: ref('a-' + id, article),
    SerialNumber: 'SN' + id,
    OptionalNumber: 'PC' + id,
    'Virtual.PersonligGemensam': '',
    Description: 'Skolan, rum 12, Anna Lindqvist',
    ...extra,
  },
});
const ITEMS = [item('412345', 'Bärbar datorarbetsplats', 'Bärbar 14 tum', { 'Virtual.PersonligGemensam': '0' })];
const agreement = (
  id: string,
  customerId: string,
  service: string,
  price: string,
  extra: Record<string, unknown> = {},
): Envelope => ({
  Type: 'ServiceLevelAgreement',
  Data: {
    Id: id,
    ...(customerId ? { Customer: customerRef(customerId) } : {}),
    // A cost centre's id is one accounting string; the unit's responsibility number is its first group.
    Account: ref(`${COST_CENTRE}        511000 1234`),
    ServiceMaster: ref('s-' + id, service),
    ServiceType: ref('t-1', 'Datorarbetsplatser, medarbetare'),
    Price: price,
    PricePeriod: '2',
    'Virtual.PricePeriodWebLabelFromServiceCalc': '9',
    StartDate: '2025-03-01 00:00:00',
    ExpirationDate: '',
    ...extra,
  },
});

const CUSTOMERS = [
  customer('c-hillevi', 'KOMMUN\\hillevi'),
  customer('c-anna', 'KOMMUN\\anna'),
  // An account that ends as Anna's does: POB's filter on the ending answers it, and it is not Anna.
  customer('c-xanna', 'KOMMUN\\xanna'),
  // Two records for one account.
  customer('c-karin-1', 'KOMMUN\\karin'),
  customer('c-karin-2', 'SKOLA\\karin'),
];
const AGREEMENTS = [
  agreement('700101', 'c-anna', 'Bärbar dator', '4380,00', { ConfigurationItem: ref('412345', 'Bärbar dator 14') }),
  agreement('700102', 'c-anna', 'Mobilabonnemang Fast 5 GB', '948,50', {
    ServiceType: ref('t-2', 'Mobil som tjänst, fasta kostnader'),
    StartDate: '2024-09-15 00:00:00',
  }),
  // Ended last month: not something the person holds any longer.
  agreement('700103', 'c-anna', 'Standardskärm', '600,00', { ExpirationDate: '2026-10-31 00:00:00' }),
  agreement('700201', 'c-hillevi', 'Bärbar dator', '4380,00'),
  agreement('700301', 'c-xanna', 'Stor skärm', '1200,00'),
];

/** The made-up POB: answers a list by its one filter, as POB does, and records every call. */
function madeUpPob({
  agreements = AGREEMENTS,
  customers = CUSTOMERS,
  items = ITEMS,
  status = 200,
  ignoreFilter = false,
  slow,
  cases = [],
  locations = [],
}: {
  /** The places POB holds, for a desk whose places are searched. */
  locations?: Envelope[];
  /** The cases POB holds; one made by `PUT /case` joins them with the next number. */
  cases?: Envelope[];
  /** Hold one answer until the test has observed the pending state on every page. */
  slow?: { filter: string; until: Promise<void> };
  agreements?: Envelope[];
  customers?: Envelope[];
  items?: Envelope[];
  status?: number;
  ignoreFilter?: boolean;
} = {}) {
  const calls: { method: string; path: string; filter: string; authorization: string | null }[] = [];
  const fetch = async (input: string, init?: RequestInit) => {
    const url = new URL(input);
    const filter = url.searchParams.get('filter') ?? '';
    calls.push({
      method: init?.method ?? 'GET',
      path: url.pathname.replace('/api/v23', ''),
      filter,
      authorization: new Headers(init?.headers).get('authorization'),
    });
    if (status !== 200) return new Response('no', { status });
    if (slow && filter === slow.filter) await slow.until;
    if (url.pathname.endsWith('/case') && init?.method === 'PUT') {
      const made = JSON.parse(String(init.body)) as Envelope & { Memo?: unknown };
      const filed = { ...made, Data: { ...made.Data, Id: String(5001 + cases.length) } };
      cases.push(filed);
      return Response.json(filed);
    }
    // Several conditions on the one field are "any of them", as POB reads them.
    const conditions = filter.split(',').map(condition => condition.split('='));
    const field = conditions[0]?.[0];
    const values = conditions.map(([, value = '']) => value);
    const limit = Number(url.searchParams.get('limit'));
    let rows: Envelope[] = [];
    if (url.pathname.endsWith('/customer'))
      rows = customers.filter(c =>
        field === 'DomainUserId'
          ? values.some(v => String(c.Data.DomainUserId).toLowerCase().endsWith(v.replace(/^%/, '').toLowerCase()))
          : values.includes(String(c.Data.Id)),
      );
    if (url.pathname.endsWith('/configurationitem')) rows = items.filter(i => values.includes(String(i.Data.Id)));
    if (url.pathname.endsWith('/location')) rows = locations;
    // A value that ends in a percent sign is a beginning, as POB reads it.
    if (url.pathname.endsWith('/case'))
      rows = cases.filter(c =>
        values.some(v =>
          v.endsWith('%') ? String(c.Data[field ?? '']).startsWith(v.slice(0, -1)) : v === String(c.Data[field ?? '']),
        ),
      );
    if (url.pathname.endsWith('/sla'))
      rows = agreements.filter(a => {
        if (ignoreFilter) return true;
        const of = (key: string) => (a.Data[key] as { Data: { Id: string } } | undefined)?.Data.Id;
        return field === 'Account.Id'
          ? values.some(v => !!of('Account')?.startsWith(v.replace(/%$/, '')))
          : values.includes(of('Customer') ?? '');
      });
    // POB answers the fields asked for and nothing else: a field the adapter does not ask for is not there.
    const asked = url.searchParams.get('fields')?.split(',');
    const answered = asked
      ? rows.map(row => ({
          ...row,
          Data: Object.fromEntries(
            Object.entries(row.Data).filter(([key]) => asked.some(f => f === key || f.startsWith(key + '.'))),
          ),
        }))
      : rows;
    return Response.json(answered.slice(0, limit));
  };
  return { fetch, calls, cases };
}

type Rows = { rows: Record<string, unknown>[] };
/** A page with key figures, perhaps a series, and rows. */
type Page = Rows & {
  title: string;
  units?: string;
  pending?: string;
  accounts?: string;
  noAccount?: string;
  excluded?: string;
  person?: string;
  status?: string;
  ordered?: string;
  note?: string;
  metrics: {
    id: string;
    label: string;
    value: number;
    unit: string;
    period: string;
    tone?: string;
    comparison?: string;
  }[];
  series?: { period: string; categories: string[]; series: { values: number[] }[] };
};
const figures = (page: Page) => Object.fromEntries(page.metrics.map(m => [m.id, m.value]));
/** The person's token for the connector's audience, as Clew's token exchange answers it; none when it cannot. */
type Delegate = { delegate: () => Promise<string | undefined> };

function stack({
  pob = madeUpPob(),
  api = {},
  connector = {},
  unitAccounts = { 'unit-skola': [COST_CENTRE] },
  orders = 'off',
  unitOrganisations = {},
  places = false,
  now = () => at,
}: {
  /** The time, for the desk and the connector alike; fixed unless a test moves it. */
  now?: () => number;
  /** Whether a place is searched among POB's places. */
  places?: boolean;
  /** A unit's id to the numbers of the organisations POB has its people in. */
  unitOrganisations?: Record<string, string[]>;
  /** Whether a manager may order the desk to end or move services: off, walked without sending, or sent. */
  orders?: 'off' | 'dry' | 'send';
  unitAccounts?: Record<string, string[]>;
  pob?: ReturnType<typeof madeUpPob>;
  api?: Partial<Parameters<typeof createPobServices>[0]>;
  connector?: Parameters<typeof createConnector>[0];
} = {}) {
  const services = createPobServices({
    url: 'https://pob.test/api/v23',
    authorization: AUTHORIZATION,
    fetch: pob.fetch,
    now,
    log: () => {},
    ...api,
  });
  const service = createConnector({
    jwks: testJwks,
    secret,
    clock: () => new Date(now()),
    desk: pobDesk({ api: services, unitAccounts, unitOrganisations, orders, places, now }),
    identity: { issuer, jwks: idp.jwks },
    ...connector,
  });
  const fetch: FetchLike = (input, init) => service.handle(new Request(input, init));
  const registry = new Registry({ relations: directory });
  registry.register(
    remoteConnector(parseManifest(service.manifest, ID), {
      url: 'http://servicedesk',
      key: secret,
      assert: assertionFor(ID, secret),
      fetch,
    }),
  );
  const held = (who: Actor, about: string, token: Delegate = as(who.userName!)) =>
    registry.run<Rows>(who, 'servicedesk.equipment', { person: about }, token);
  const summary = (who: Actor, keys: string[], token: Delegate = as(who.userName!)) =>
    registry.run<Rows>(who, 'servicedesk.person', { keys }, token);
  const mine = (who: Actor, token: Delegate = as(who.userName!)) =>
    registry.run<Page>(who, 'servicedesk.mine', {}, token);
  const overview = (who: Actor) => registry.run<Rows>(who, 'servicedesk.costsByUnit', {}, as(who.userName!));
  const costs = (who: Actor, unit?: string) =>
    registry.run<Page>(who, 'servicedesk.costs', unit ? { unit } : {}, as(who.userName!));
  const costsByPerson = (who: Actor, unit?: string) =>
    registry.run<Rows>(who, 'servicedesk.costsByPerson', unit ? { unit } : {}, as(who.userName!));
  /** One person's services on a unit, by the word their row of "per person" carries. */
  const holder = (who: Actor, input: Record<string, unknown>) =>
    registry.run<Page>(who, 'servicedesk.holder', input, as(who.userName!));
  /** An order about them, as Clew dispatches an approved decision: the capability, its input and the operation's id. */
  const order = (
    who: Actor,
    name: 'endServices' | 'moveServices' | 'moveSelected',
    input: Record<string, unknown>,
    operationId?: string,
  ) =>
    registry.run<{ headline: string; rows: Record<string, unknown>[] }>(who, 'servicedesk.' + name, input, {
      ...as(who.userName!),
      ...(operationId ? { operationId } : {}),
    });
  const effect = (who: Actor, name: 'endServices' | 'moveServices' | 'moveSelected', input: Record<string, unknown>) =>
    registry.run<{ rows: { label: string; detail?: string }[] }>(
      who,
      `servicedesk.${name}Effect`,
      input,
      as(who.userName!),
    );
  return { registry, service, pob, held, summary, mine, overview, costs, costsByPerson, holder, order, effect };
}

const UNAVAILABLE = 'IT-servicedesken svarar inte just nu.';
const REFUSED = 'IT-servicedesken godtar inte din inloggning just nu.';

describe('the service desk over POB', () => {
  test('declares what POB stands behind and nothing else, and asks for the person’s token', () => {
    const { service } = stack();
    const manifest = parseManifest(service.manifest, ID);
    expect(manifest.capabilities.map(c => c.name)).toEqual([
      'servicedesk.person',
      'servicedesk.equipment',
      'servicedesk.mine',
      'servicedesk.costs',
      'servicedesk.costsByUnit',
      'servicedesk.costsByPerson',
      'servicedesk.attention',
      'servicedesk.holder',
      'servicedesk.service',
    ]);
    // A manager of several units is answered for each of them (D135).
    expect(manifest.assignments).toBe(true);
    expect(manifest.delegation).toEqual({ audience: ID });
    expect(manifest.scan).toBe(false);
    expect(manifest.areas).toEqual([]);
    expect(manifest.capabilities.map(c => c.title)).toEqual([
      'IT-tjänster',
      'IT-tjänster',
      'Mina IT-tjänster',
      'IT-kostnader',
      'IT-kostnader per enhet',
      'IT-kostnader per person',
      'IT-tjänster där personen har slutat eller bytt enhet',
      'IT-tjänster på enheten',
      'IT-tjänst',
    ]);
    // The five pages open without input, so an administrator can put them under Verktyg; one person's services on a
    // unit are opened from a row and are no tool.
    expect(manifest.capabilities.slice(2).map(c => c.menu?.label)).toEqual([
      'Mina IT-tjänster',
      'IT-kostnader',
      'IT-kostnader per enhet',
      'IT-kostnader per person',
      'Slutat eller bytt enhet',
      undefined,
      undefined,
    ]);
  });

  test('a person reads the services they hold, each with its price and what the price is for', async () => {
    const { held, pob } = stack();
    expect((await held(anna, 'anna')).rows).toEqual([
      {
        ref: 'equipment:servicedesk:700102',
        kind: 'Mobil som tjänst, fasta kostnader',
        model: 'Mobilabonnemang Fast 5 GB',
        since: '2024-09-15',
        price: 948.5,
        period: 'per år',
      },
      {
        ref: 'equipment:servicedesk:700101',
        kind: 'Datorarbetsplatser, medarbetare',
        model: 'Bärbar dator',
        inventoryNumber: '412345',
        since: '2025-03-01',
        // What the item is, from the item itself: its kind, its article, its designation and serial number, and that
        // POB says it is the person's own. Never the item's description, which says where it stands and names people.
        hardware: 'Bärbar datorarbetsplats',
        article: 'Bärbar 14 tum',
        designation: 'PC412345',
        serial: 'SN412345',
        shared: 'Personlig',
        price: 4380,
        period: 'per år',
      },
    ]);
    // Asked for by how the account ends, then by the one record's id, then the items by theirs; only GET, with the
    // installation's key.
    expect(pob.calls.map(c => `${c.method} ${c.path} ${c.filter}`)).toEqual([
      'GET /customer DomainUserId=%anna',
      'GET /sla Customer.Id=c-anna',
      'GET /configurationitem Id=412345',
    ]);
    expect(new Set(pob.calls.map(c => c.authorization))).toEqual(new Set([AUTHORIZATION]));
  });

  test('a manager reads what someone who reports to them holds, and nobody reads a colleague’s', async () => {
    const { held, summary, pob } = stack();
    expect((await held(hillevi, 'anna')).rows.map(r => r.model)).toEqual(['Mobilabonnemang Fast 5 GB', 'Bärbar dator']);
    expect((await summary(hillevi, ['anna', 'hillevi', 'hassan'])).rows).toEqual([
      { key: 'anna', devices: 2, cost: 5328.5 },
      { key: 'hillevi', devices: 1, cost: 4380 },
    ]);
    const before = pob.calls.length;
    await expect(held(anna, 'hillevi')).rejects.toThrow(UNKNOWN);
    await expect(held(hillevi, 'hassan')).rejects.toThrow(UNKNOWN);
    expect(pob.calls.length).toBe(before);
  });

  test('a page that asks for the summary and the list at once is one read of POB', async () => {
    const { held, summary, pob } = stack();
    await Promise.all([summary(hillevi, ['anna']), held(hillevi, 'anna'), summary(hillevi, ['anna'])]);
    expect(pob.calls.map(c => c.path).sort()).toEqual(['/configurationitem', '/customer', '/sla']);
  });

  test('an item’s designation is shown only when it is one word, and an item POB does not answer is left bare', async () => {
    const spoken = stack({
      pob: madeUpPob({
        items: [item('412345', 'Bärbar datorarbetsplats', 'Bärbar 14 tum', { OptionalNumber: 'Annas dator (skolan)' })],
      }),
    });
    const [, laptop] = (await spoken.held(anna, 'anna')).rows;
    expect(laptop).toMatchObject({ hardware: 'Bärbar datorarbetsplats', article: 'Bärbar 14 tum' });
    expect(laptop).not.toHaveProperty('designation');
    expect(laptop).not.toHaveProperty('shared');
    const bare = (await stack({ pob: madeUpPob({ items: [] }) }).held(anna, 'anna')).rows[1];
    expect(bare).toMatchObject({ model: 'Bärbar dator', inventoryNumber: '412345' });
    expect(bare).not.toHaveProperty('hardware');
    // Another item's details are never put on this one: POB is asked by the item's own id.
    const other = stack({ pob: madeUpPob({ items: [item('999999', 'Mobiltelefon', 'Telefon')] }) });
    expect((await other.held(anna, 'anna')).rows[1]).not.toHaveProperty('hardware');
  });

  test('a person POB does not know has nothing, and no row in a summary', async () => {
    const { held, summary } = stack();
    expect((await held(hillevi, 'erik')).rows).toEqual([]);
    expect((await summary(hillevi, ['erik'])).rows).toEqual([]);
  });

  test('a price for something other than a year is shown as it is and never summed', async () => {
    const pob = madeUpPob({
      agreements: [
        agreement('700101', 'c-anna', 'Bärbar dator', '4380,00'),
        agreement('700104', 'c-anna', 'Utskrift', '0,35', { 'Virtual.PricePeriodWebLabelFromServiceCalc': '2' }),
      ],
    });
    const { held, summary } = stack({ pob });
    expect((await held(anna, 'anna')).rows.map(r => [r.price, r.period])).toEqual([
      [4380, 'per år'],
      [0.35, 'per styck'],
    ]);
    expect((await summary(anna, ['anna'])).rows).toEqual([{ key: 'anna', devices: 2 }]);
  });

  test('no call reaches POB without the person’s own token for this audience', async () => {
    const { held, pob } = stack();
    await expect(held(anna, 'anna', { delegate: async () => undefined })).rejects.toThrow(
      'Din inloggning kan inte styrkas mot IT-servicedesken i den här sessionen.',
    );
    await expect(held(anna, 'anna', as('anna', { aud: 'another' }))).rejects.toThrow(REFUSED);
    await expect(held(anna, 'anna', as('anna', { exp: at / 1000 - 1 }))).rejects.toThrow(REFUSED);
    await expect(held(anna, 'anna', { delegate: async () => stranger.token('anna') })).rejects.toThrow(REFUSED);
    // A token for someone else than the person Clew signed for.
    await expect(held(anna, 'anna', as('hillevi'))).rejects.toThrow(
      'Inloggningen mot IT-servicedesken hör till en annan person än den som använder Clew.',
    );
    expect(pob.calls).toEqual([]);
  });

  test('two records for one account are nobody: nothing is shown and the summary has no row', async () => {
    const { held, summary } = stack();
    await expect(held(karin, 'karin')).rejects.toThrow(
      'Personens uppgifter i IT-servicedesken är inte entydiga, så de kan inte visas här.',
    );
    expect((await summary(hillevi, ['karin', 'anna'])).rows.map(r => r.key)).toEqual(['anna']);
  });

  test('with the account’s domain configured, a record under another domain is not the person', async () => {
    const { held } = stack({ api: { accountDomain: 'KOMMUN' } });
    // Karin's second record is the school's: with the domain set she is one person again.
    expect((await held(karin, 'karin')).rows).toEqual([]);
    const other = stack({ api: { accountDomain: 'SKOLA' } });
    expect((await other.held(anna, 'anna')).rows).toEqual([]);
  });

  test('a row that is not the person asked for is an outage, never someone else’s services', async () => {
    const { held, summary } = stack({ pob: madeUpPob({ ignoreFilter: true }) });
    await expect(held(anna, 'anna')).rejects.toThrow(UNAVAILABLE);
    await expect(summary(anna, ['anna'])).rejects.toThrow(UNAVAILABLE);
  });

  test('a list POB may have cut is never shown as whole or counted', async () => {
    const { held, summary } = stack({ api: { listLimit: 1 } });
    await expect(held(anna, 'anna')).rejects.toThrow('Personen har fler IT-tjänster än som kan visas här.');
    await expect(summary(anna, ['anna'])).rejects.toThrow(UNAVAILABLE);
    // Exactly as many as the cap is the whole list.
    expect((await held(hillevi, 'hillevi')).rows).toHaveLength(1);
  });

  test('an agreement that cannot be read is an outage, not a skipped row', async () => {
    for (const broken of [{ Price: 'gratis' }, { StartDate: '' }, { ServiceMaster: ref('s-1') }]) {
      const pob = madeUpPob({ agreements: [agreement('700101', 'c-anna', 'Bärbar dator', '4380,00', broken)] });
      await expect(stack({ pob }).held(anna, 'anna')).rejects.toThrow(UNAVAILABLE);
    }
  });

  test('a POB that does not answer, or refuses the key, is an outage, and a refused key is not tried again at once', async () => {
    await expect(stack({ pob: madeUpPob({ status: 500 }) }).held(anna, 'anna')).rejects.toThrow(UNAVAILABLE);
    const refused = stack({ pob: madeUpPob({ status: 401 }) });
    await expect(refused.held(anna, 'anna')).rejects.toThrow(UNAVAILABLE);
    await expect(refused.held(anna, 'anna')).rejects.toThrow(UNAVAILABLE);
    expect(refused.pob.calls).toHaveLength(1);
  });

  test('a POB that is too slow is left alone for a short while each time, and the operator is told once', async () => {
    let clock = at;
    let calls = 0;
    const lines: string[] = [];
    const silent = async () => {
      calls++;
      throw new DOMException('The operation timed out.', 'TimeoutError');
    };
    const services = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: AUTHORIZATION,
      fetch: silent,
      now: () => clock,
      log: line => lines.push(line),
    });
    await expect(services.person('anna')).rejects.toThrow('POB did not answer.');
    // Opened again at once: POB is not asked.
    await expect(services.person('anna')).rejects.toThrow('waiting before the next try');
    expect(calls).toBe(1);
    // A call has fifteen seconds: more than twice the slowest answer seen, and less than a page waits.
    expect(lines).toEqual(['POB did not answer /customer within 15000 ms; it is not asked again for 15 s.']);
    // After the pause it is asked once more. It was reached and is only slow, so the pause does not grow: a slow POB
    // answers the next call or the one after, and its pages are not kept away for minutes.
    for (const asked of [2, 3, 4, 5]) {
      clock += 15_000;
      await expect(services.person('anna')).rejects.toThrow('POB did not answer.');
      expect(calls).toBe(asked);
      expect(lines.at(-1)).toContain('not asked again for 15 s');
    }
  });

  test('a POB that cannot be reached is left alone longer each time, up to two minutes', async () => {
    let clock = at;
    let calls = 0;
    const lines: string[] = [];
    const services = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: AUTHORIZATION,
      fetch: async () => {
        calls++;
        throw new TypeError('fetch failed');
      },
      now: () => clock,
      log: line => lines.push(line),
    });
    const pauses: string[] = [];
    for (const pause of [15, 30, 60, 120, 120]) {
      await expect(services.person('anna')).rejects.toThrow('POB did not answer.');
      await expect(services.person('anna')).rejects.toThrow('waiting before the next try');
      pauses.push(lines.at(-1)!);
      clock += pause * 1000;
    }
    expect(calls).toBe(5);
    expect(pauses).toEqual(
      [15, 30, 60, 120, 120].map(s => `POB could not be reached for /customer; it is not asked again for ${s} s.`),
    );
  });

  test('a page about a whole group is two calls to POB, not two a person', async () => {
    const { summary, held, pob } = stack();
    expect((await summary(hillevi, ['anna', 'hillevi', 'erik', 'karin'])).rows).toEqual([
      { key: 'anna', devices: 2, cost: 5328.5 },
      { key: 'hillevi', devices: 1, cost: 4380 },
    ]);
    expect(pob.calls.map(c => `${c.path} ${c.filter}`)).toEqual([
      '/customer DomainUserId=%anna,DomainUserId=%hillevi,DomainUserId=%erik,DomainUserId=%karin',
      '/sla Customer.Id=c-anna,Customer.Id=c-hillevi',
    ]);
    // The list behind a row is then already read but for what its items are, and so is the page asked again.
    await held(hillevi, 'anna');
    await summary(hillevi, ['anna', 'hillevi']);
    expect(pob.calls.slice(2).map(c => `${c.path} ${c.filter}`)).toEqual(['/configurationitem Id=412345']);
    // Karin's two records are not kept as nobody: she is asked about again.
    await summary(hillevi, ['karin']);
    expect(pob.calls.slice(3).map(c => `${c.path} ${c.filter}`)).toEqual(['/customer DomainUserId=%karin']);
  });

  test('a value that cannot stand in a filter never reaches POB', async () => {
    const pob = madeUpPob();
    const services = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: AUTHORIZATION,
      fetch: pob.fetch,
    });
    await expect(services.person("anna' or 1=1")).rejects.toThrow();
    await expect(services.services('c-anna,Id=1')).rejects.toThrow();
    expect(pob.calls).toEqual([]);
  });

  test('an amount is read as POB writes it', () => {
    expect(amount('2403,00')).toBe(2403);
    expect(amount('0,35000')).toBe(0.35);
    expect(amount('8270')).toBe(8270);
    expect(amount('2 403,00')).toBeUndefined();
    expect(amount('')).toBeUndefined();
    expect(amount(12)).toBeUndefined();
  });
});

describe('the service desk’s pages over POB', () => {
  /** The school's cost centre: Anna's two, Hillevi's one, a shared screen with nobody on it, and one that has ended. */
  const school = () =>
    madeUpPob({
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
        agreement('700401', '', 'Standardskärm', '600,00'),
        agreement('700402', '', 'Standardskärm', '600,00', { ExpirationDate: '2026-10-31 00:00:00' }),
      ],
    });

  test('"Mina IT-tjänster" is the caller’s own services, asked for by nobody’s key', async () => {
    const { mine, held } = stack();
    const page = await mine(anna);
    expect(page.rows).toEqual((await held(anna, 'anna')).rows);
    expect(page.title).toBe('Det här står på dig hos IT-servicedesken');
    expect(figures(page)).toEqual({ month: 444.04, cost: 5328.5, count: 2, kinds: 2 });
    expect(page.note).toContain('internpriser');
    const nothing = await mine(person('erik', 'Erik Ek', 'employee'));
    expect([nothing.rows, figures(nothing)]).toEqual([[], { month: 0, cost: 0, count: 0, kinds: 0 }]);
  });

  test('"IT-kostnader" is what the manager’s unit pays for: key figures, the price by type, and a row a service', async () => {
    const { costs, pob } = stack({ pob: school() });
    const page = await costs(hillevi);
    // One unit with one cost centre is the page's title, and with every price for a year the page has no fact at all:
    // the cost centre is on every row, and nothing is left out.
    expect(page.title).toBe(`Enheten\u00a0· ${COST_CENTRE}`);
    expect([page.units, page.pending, page.noAccount, page.excluded]).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    // Two people hold three of the four services; nobody is registered on the shared screen.
    // The four figures of the startsidan prototype's page, each with a line under it that says what it is over.
    expect(figures(page)).toEqual({ month: 859.04, cost: 10308.5, count: 4, gone: 0 });
    expect(page.metrics.map(m => [`${m.label}, ${m.unit}`, m.comparison])).toEqual([
      ['Pris per månad, kr', undefined],
      ['Pris per år, kr', undefined],
      ['Tjänster, st', 'För 2 personer, 1 utan registrerad person'],
      ['Har slutat men kostar, kr', 'Ingen som har slutat'],
    ]);
    expect([page.series!.categories, page.series!.series[0]!.values]).toEqual([
      // Each type with how many services it is, as the startsidan prototype names a category.
      ['Datorarbetsplatser, medarbetare (3)', 'Mobil som tjänst, fasta kostnader (1)'],
      [9360, 948.5],
    ]);
    const rows = page.rows;
    expect(rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      // Each service names its unit, so the row opens it (D166).
      {
        model: 'Bärbar dator',
        kind: 'Datorarbetsplatser, medarbetare',
        count: 2,
        cost: 8760,
        account: COST_CENTRE,
        unit: 'unit-skola',
      },
      {
        model: 'Mobilabonnemang Fast 5 GB',
        kind: 'Mobil som tjänst, fasta kostnader',
        count: 1,
        cost: 948.5,
        account: COST_CENTRE,
        unit: 'unit-skola',
      },
      // Nobody is registered on the shared screen; the one that ended last month is not counted.
      {
        model: 'Standardskärm',
        kind: 'Datorarbetsplatser, medarbetare',
        count: 1,
        unassigned: 1,
        cost: 600,
        account: COST_CENTRE,
        unit: 'unit-skola',
      },
      { model: 'Summa', count: 4, unassigned: 1, cost: 10308.5 },
    ]);
    // The types the page can be narrowed to, each with how many services it is (D166).
    expect((page as Page & { kinds?: unknown }).kinds).toEqual([
      { value: 'Datorarbetsplatser, medarbetare', label: 'Datorarbetsplatser, medarbetare (3)' },
      { value: 'Mobil som tjänst, fasta kostnader', label: 'Mobil som tjänst, fasta kostnader (1)' },
    ]);
    // The overview is the same cost centre as one row, read once for both pages.
    expect((await stack({ pob: school() }).overview(hillevi)).rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { unit: 'unit-skola', name: 'Enheten', account: COST_CENTRE, count: 4, unassigned: 1, cost: 10308.5 },
    ]);
    // One read of the cost centre by how its id begins, and one of the records the services are on, which says who
    // the desk no longer has; nobody is asked for by name.
    expect(pob.calls.map(c => `${c.method} ${c.path} ${c.filter}`)).toEqual([
      `GET /sla Account.Id=${COST_CENTRE}%`,
      'GET /customer Id=c-anna,Id=c-hillevi',
    ]);
    // Asked again, as a page that stands open is: POB is not.
    await costs(hillevi);
    expect(pob.calls).toHaveLength(2);
  });

  test('only the unit’s manager reads it, and only for the unit Clew signed', async () => {
    const { costs, pob } = stack({ pob: school() });
    await expect(costs(anna)).rejects.toThrow();
    const elsewhere = { ...hillevi, unitId: 'unit-omsorg' };
    await expect(costs(elsewhere)).rejects.toThrow('Enheten har inget kostnadsställe angivet för IT-servicedesken.');
    expect(pob.calls).toEqual([]);
  });

  test('"IT-kostnader per person" is everyone the cost centre pays for, the caller’s people or not', async () => {
    const pob = madeUpPob({
      customers: [
        ...CUSTOMERS,
        // Gunnar has left: POB marks his record, and his phone is still on the school's cost centre.
        customer('c-gone', 'KOMMUN\\gunnar', { 'Virtual.IsLogicallyDeleted': '1' }),
      ],
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
        agreement('700601', 'c-gone', 'Mobilabonnemang Fast 5 GB', '948,50'),
        agreement('700401', '', 'Standardskärm', '600,00'),
      ],
    });
    const { costsByPerson } = stack({ pob });
    const rows = (await costsByPerson(hillevi)).rows;
    // Whoever the desk no longer has comes first, as what a manager acts on; then the dearest.
    expect(rows.map(({ ref: _ref, unit: _unit, holder: _holder, ...row }) => row)).toEqual([
      {
        name: 'Gunnar Holm',
        person: 'gunnar',
        count: 1,
        cost: 948.5,
        status: 'Har slutat',
      },
      { name: 'Anna Lindqvist', person: 'anna', count: 2, cost: 5328.5 },
      { name: 'Hillevi Berg', person: 'hillevi', count: 1, cost: 4380 },
      { name: 'Utan registrerad person', count: 1, cost: 600 },
      { name: 'Summa', count: 5, cost: 11257 },
    ]);
    // A row of a person opens their services on the unit by a word of the connector's own: no account, no name.
    expect(
      rows.map(r => [r.unit, typeof r.holder === 'string' && /^holder:servicedesk:[0-9a-f]{24}$/.test(r.holder)]),
    ).toEqual([
      ['unit-skola', true],
      ['unit-skola', true],
      ['unit-skola', true],
      [undefined, false],
      [undefined, false],
    ]);
    expect(JSON.stringify(rows.map(r => r.holder))).not.toMatch(/gunnar|anna|hillevi|c-/);
    // The cost centre in one read, and whose account each record is in one more.
    expect(pob.calls.map(c => `${c.path} ${c.filter}`)).toEqual([
      `/sla Account.Id=${COST_CENTRE}%`,
      '/customer Id=c-anna,Id=c-hillevi,Id=c-gone',
    ]);
    await expect(costsByPerson(anna)).rejects.toThrow();
  });

  test('a record whose account another record carries too, or under another domain, names nobody in Clew', async () => {
    const twins = madeUpPob({
      customers: [customer('c-anna', 'KOMMUN\\anna'), customer('c-hillevi', 'KOMMUN\\anna')],
      agreements: AGREEMENTS.filter(a => ['700101', '700201'].includes(String(a.Data.Id))),
    });
    expect((await stack({ pob: twins }).costsByPerson(hillevi)).rows.map(r => [r.name, r.person])).toEqual([
      ['Anna Lindqvist', undefined],
      ['Hillevi Berg', undefined],
      ['Summa', undefined],
    ]);
    const elsewhere = stack({ api: { accountDomain: 'SKOLA' } });
    expect((await elsewhere.costsByPerson(hillevi)).rows.every(r => r.person === undefined)).toBe(true);
  });

  test('an agreement on another cost centre is an outage, a longer number included', async () => {
    const other = agreement('700501', 'c-anna', 'Bärbar dator', '4380,00', {
      Account: ref(`${COST_CENTRE}9       511000`),
    });
    await expect(stack({ pob: madeUpPob({ agreements: [other] }) }).costs(hillevi)).rejects.toThrow(UNAVAILABLE);
    const stray = agreement('700502', 'c-anna', 'Bärbar dator', '4380,00', { Account: ref('99990000        511000') });
    await expect(stack({ pob: madeUpPob({ agreements: [stray], ignoreFilter: true }) }).costs(hillevi)).rejects.toThrow(
      UNAVAILABLE,
    );
  });

  test('a cost centre POB may have cut is refused, never summed over part of it', async () => {
    const { costs } = stack({ pob: school(), api: { unitListLimit: 3 } });
    await expect(costs(hillevi)).rejects.toThrow('Kostnadsstället har fler IT-tjänster än som kan visas här.');
  });

  test('a price that is not for a year is not summed with the rest', async () => {
    const pob = madeUpPob({
      agreements: [
        agreement('700101', 'c-anna', 'Bärbar dator', '4380,00'),
        agreement('700104', '', 'Utskrift', '0,35', { 'Virtual.PricePeriodWebLabelFromServiceCalc': '2' }),
      ],
    });
    const page = await stack({ pob }).costs(hillevi);
    const rows = page.rows;
    // The page says what its sums leave out, as a fact of its own.
    expect(page.excluded).toBe('1 tjänst med annat pris än per år');
    expect(rows.map(row => [row.model, row.count, row.cost])).toEqual([
      ['Bärbar dator', 1, 4380],
      ['Utskrift', 1, undefined],
      ['Summa för tjänster med pris per år', 1, 4380],
    ]);
    // The unit's row and each person's say how many are left out of their sum.
    const { overview, costsByPerson } = stack({ pob });
    expect((await overview(hillevi)).rows.map(row => [row.count, row.cost, row.excluded, row.status])).toEqual([
      [2, 4380, '1 tjänst med annat pris än per år', undefined],
    ]);
    // By person it stands with the price, under its own label, and not with where the person is.
    expect((await costsByPerson(hillevi)).rows.map(row => [row.name, row.cost, row.excluded, row.status])).toEqual([
      ['Anna Lindqvist', 4380, undefined, undefined],
      ['Utan registrerad person', 0, '1 tjänst med annat pris än per år', undefined],
      ['Summa', 4380, '1 tjänst med annat pris än per år', undefined],
    ]);
  });
});

describe('a manager of several units', () => {
  const PRESCHOOL = '90010200';
  /** Hillevi leads the school and a preschool, and is placed on home care without leading it (D135). */
  const several: Actor = {
    ...hillevi,
    unitLabel: 'Skolan',
    assignments: [
      { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' },
      { unitId: 'unit-forskola', unitLabel: 'Förskolan Björken', role: 'manager' },
      { unitId: 'unit-omsorg', unitLabel: 'Hemtjänsten', role: 'employee' },
    ],
  };
  const unitAccounts = { 'unit-skola': [COST_CENTRE], 'unit-forskola': [PRESCHOOL], 'unit-omsorg': ['90019900'] };
  const both = (extra: Parameters<typeof madeUpPob>[0] = {}) =>
    madeUpPob({
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
        agreement('700701', 'c-xanna', 'Bärbar dator', '4380,00', { Account: ref(`${PRESCHOOL}        511000`) }),
        agreement('700702', '', 'Standardskärm', '600,00', { Account: ref(`${PRESCHOOL}        511000`) }),
        agreement('700801', 'c-anna', 'Bärbar dator', '4380,00', { Account: ref('90019900        511000') }),
      ],
      ...extra,
    });

  test('"IT-kostnader" has a row for each unit they lead, with a sum, and none for a unit they only work in', async () => {
    const { overview, pob } = stack({ pob: both(), unitAccounts });
    expect((await overview(several)).rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { unit: 'unit-forskola', name: 'Förskolan Björken', account: PRESCHOOL, count: 2, unassigned: 1, cost: 4980 },
      { unit: 'unit-skola', name: 'Skolan', account: COST_CENTRE, count: 3, cost: 9708.5 },
      { name: 'Summa', count: 5, unassigned: 1, cost: 14688.5 },
    ]);
    expect(pob.calls.map(c => c.filter).sort()).toEqual([`Account.Id=${COST_CENTRE}%`, `Account.Id=${PRESCHOOL}%`]);
  });

  test('a row opens that unit alone, and a unit they do not lead is not found', async () => {
    const { costs, costsByPerson, pob } = stack({ pob: both(), unitAccounts });
    expect((await costs(several, 'unit-forskola')).rows.map(r => [r.model, r.count, r.unitName])).toEqual([
      ['Bärbar dator', 1, undefined],
      ['Standardskärm', 1, undefined],
      ['Summa', 2, undefined],
    ]);
    expect((await costsByPerson(several, 'unit-forskola')).rows.map(r => r.name)).toEqual([
      'Xanna Ek',
      'Utan registrerad person',
      'Summa',
    ]);
    const before = pob.calls.length;
    await expect(costs(several, 'unit-omsorg')).rejects.toThrow('Enheten finns inte bland dem du är chef för.');
    await expect(costsByPerson(several, 'unit-annan')).rejects.toThrow('Enheten finns inte bland dem du är chef för.');
    expect(pob.calls.length).toBe(before);
  });

  test('without a unit the pages are every unit they lead, each row saying which', async () => {
    const { costs, costsByPerson } = stack({ pob: both(), unitAccounts });
    expect((await costs(several)).rows.map(r => [r.model, r.count, r.unitName])).toEqual([
      ['Bärbar dator', 2, 'Skolan'],
      ['Bärbar dator', 1, 'Förskolan Björken'],
      ['Mobilabonnemang Fast 5 GB', 1, 'Skolan'],
      ['Standardskärm', 1, 'Förskolan Björken'],
      ['Summa', 5, undefined],
    ]);
    expect((await costsByPerson(several)).rows.map(r => [r.name, r.unitName])).toEqual([
      ['Anna Lindqvist', 'Skolan'],
      ['Hillevi Berg', 'Skolan'],
      ['Xanna Ek', 'Förskolan Björken'],
      ['Utan registrerad person', 'Förskolan Björken'],
      ['Summa', undefined],
    ]);
  });

  test('a unit without a cost centre says so, and nothing is summed', async () => {
    const { overview, costs } = stack({ pob: both(), unitAccounts: { 'unit-skola': [COST_CENTRE] } });
    expect((await overview(several)).rows.map(r => [r.name, r.count, r.status])).toEqual([
      ['Förskolan Björken', undefined, 'Saknar kostnadsställe'],
      ['Skolan', 3, undefined],
    ]);
    // The page of services shows the units that have one, and names the one that has none under its own fact.
    const page = await costs(several);
    expect(page.rows.at(-1)).toMatchObject({ model: 'Summa', count: 3 });
    expect([page.title, page.noAccount]).toEqual([`Skolan\u00a0· ${COST_CENTRE}`, 'Förskolan Björken']);
  });

  test('a cost centre still being read says so on its row, is never summed, and is there when asked again', async () => {
    const answer = Promise.withResolvers<void>();
    const pob = both({ slow: { filter: `Account.Id=${PRESCHOOL}%`, until: answer.promise } });
    const { overview, costs, costsByPerson } = stack({ pob, unitAccounts, connector: { budgetMs: 30 } });
    try {
      // Nothing is read beforehand. POB is asked one thing at a time, and the units are read in turn, so the school is
      // whole before the slow cost centre is asked for; asked for all together, the school's people stood behind the
      // slow read and no unit was whole in time.
      const part = await costs(several);
      expect((await overview(several)).rows.map(r => [r.name, r.count, r.status])).toEqual([
        ['Förskolan Björken', undefined, 'Hämtas fortfarande'],
        ['Skolan', 3, undefined],
      ]);
      // The page of services shows the unit that is read and names the other; every figure and the sum say which part.
      expect(part).toMatchObject({
        title: '1 av 2 enheter',
        units: 'Skolan',
        pending: 'Förskolan Björken. Visas när sidan läses in igen.',
      });
      expect(part.metrics.map(m => [m.id, m.value, m.period])).toEqual([
        ['month', expect.any(Number), 'Avtal som gäller i dag, 1 av 2 enheter'],
        ['cost', expect.any(Number), 'Avtal som gäller i dag, 1 av 2 enheter'],
        ['count', 3, 'Avtal som gäller i dag, 1 av 2 enheter'],
        ['gone', 0, 'Avtal som gäller i dag, 1 av 2 enheter'],
      ]);
      expect(part.series?.period).toBe('Avtal som gäller i dag, 1 av 2 enheter');
      expect(part.rows.every(r => r.unitName === undefined || r.unitName === 'Skolan')).toBe(true);
      expect(part.rows.at(-1)).toMatchObject({ model: 'Summa för 1 av 2 enheter', count: 3 });
      // By person the unit still being read is a row that says so, and nothing is summed.
      const people = await costsByPerson(several);
      expect(people.rows.at(-1)).toEqual({
        ref: expect.stringContaining('costs:servicedesk:pending:'),
        name: 'Hämtas fortfarande',
        unitName: 'Förskolan Björken',
      });
      expect(people.rows.some(r => r.name === 'Summa')).toBe(false);
    } finally {
      answer.resolve();
    }
    expect((await overview(several)).rows.map(r => [r.name, r.count])).toEqual([
      ['Förskolan Björken', 2],
      ['Skolan', 3],
      ['Summa', 5],
    ]);
    // Read, the page is whole again and says nothing of parts.
    const whole = await costs(several);
    expect(whole.title).toBe('2 enheter');
    expect(whole.pending).toBeUndefined();
    expect(whole.units).toBe('Skolan, Förskolan Björken');
    expect(whole.metrics[0]?.period).toBe('Avtal som gäller i dag');
    expect(whole.rows.at(-1)).toMatchObject({ model: 'Summa', count: 5 });
    // Each cost centre was read once for the services, however many times the pages asked.
    expect(pob.calls.filter(c => c.path === '/sla')).toHaveLength(2);
  });
  test('with no cost centre read yet a page of services has nothing to show and says the desk does not answer', async () => {
    const answer = Promise.withResolvers<void>();
    const pob = both({ slow: { filter: `Account.Id=${PRESCHOOL}%`, until: answer.promise } });
    const { costs, costsByPerson } = stack({ pob, unitAccounts, connector: { budgetMs: 30 } });
    try {
      await expect(costs(several, 'unit-forskola')).rejects.toThrow(UNAVAILABLE);
      await expect(costsByPerson(several, 'unit-forskola')).rejects.toThrow(UNAVAILABLE);
    } finally {
      answer.resolve();
    }
  });
});

describe('services of someone who has left or moved, ordered ended or moved by the manager who pays (D151 item 7)', () => {
  /** The school's cost centre with Gunnar, whom POB marks as gone, still holding a phone there. */
  const left = () =>
    madeUpPob({
      customers: [...CUSTOMERS, customer('c-gone', 'KOMMUN\\gunnar', { 'Virtual.IsLogicallyDeleted': '1' })],
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
        agreement('700601', 'c-gone', 'Mobilabonnemang Fast 5 GB', '948,50'),
        agreement('700401', '', 'Standardskärm', '600,00'),
      ],
    });
  /** How an installation says a case is written, with made-up field names and values. */
  const caseFields = {
    referenceField: 'ExternalRef',
    descriptionField: 'Description',
    contactField: 'Contact.Customer',
    memoType: 'Problem',
    itemField: 'CIInfo.Ci',
    end: { CaseType: 'Avslut av tjänst', ResponsibleGroup: 'Servicedesk' },
    move: { CaseType: 'Byte av kostnadsställe', ResponsibleGroup: 'Servicedesk' },
  };
  /** What ending asks besides the page's input: where the equipment is, and a number, since Clew has none for her. */
  const fetched = { place: 'Skolan, expeditionen', contactPhone: '060-12 34 56' };
  /** The page input of one person's row of "per person". */
  const rowOf = async (world: ReturnType<typeof stack>, name: string) => {
    const row = (await world.costsByPerson(hillevi)).rows.find(r => r.name === name)!;
    return { unit: row.unit as string, holder: row.holder as string };
  };
  const ORDER_NAMES = [
    'servicedesk.endServices',
    'servicedesk.endServicesEffect',
    'servicedesk.moveServices',
    'servicedesk.moveServicesEffect',
    'servicedesk.moveSelected',
    'servicedesk.moveSelectedEffect',
    'servicedesk.toActOn',
    'servicedesk.prepareMove',
    'servicedesk.prepareEnd',
  ];

  test('the unit’s page says what is still paid for people the desk no longer has', async () => {
    const page = await stack({ pob: left() }).costs(hillevi);
    expect(figures(page)).toMatchObject({ cost: 11257, count: 5, gone: 948.5 });
    expect(page.metrics.find(m => m.id === 'gone')).toMatchObject({
      label: 'Har slutat men kostar',
      tone: 'warn',
      comparison: '1 person har slutat',
    });
    // The figure leads to the services it counts (D157); one that counts nothing leads nowhere.
    expect((page.metrics.find(m => m.id === 'gone') as { opens?: unknown }).opens).toEqual({
      capability: 'servicedesk.attention',
      title: 'Slutat eller bytt enhet',
      input: {},
    });
    const none = await stack().costs(hillevi);
    expect((none.metrics.find(m => m.id === 'gone') as { opens?: unknown }).opens).toBeUndefined();
  });

  /**
   * The school with the organisation POB has each person in: Anna and Hillevi in the school's own (840), Maria in the
   * preschool's (912), Nils in none, and Gunnar gone.
   */
  const withOrganisations = () => madeUpPob(withOrganisationsData());
  const withOrganisationsData = () => ({
    customers: [
      customer('c-hillevi', 'KOMMUN\\hillevi', { Organization: ref('840', 'Skolan') }),
      customer('c-anna', 'KOMMUN\\anna', { Organization: ref('840', 'Skolan') }),
      customer('c-moved', 'KOMMUN\\maria', { Organization: ref('912', 'Förskolan Björken') }),
      customer('c-noorg', 'KOMMUN\\nils'),
      customer('c-gone', 'KOMMUN\\gunnar', {
        'Virtual.IsLogicallyDeleted': '1',
        Organization: ref('912', 'Förskolan Björken'),
      }),
    ],
    agreements: [
      ...AGREEMENTS.filter(a => ['700101', '700201'].includes(String(a.Data.Id))),
      agreement('700601', 'c-gone', 'Mobilabonnemang Fast 5 GB', '948,50'),
      agreement('700701', 'c-moved', 'Bärbar dator', '4380,00'),
      agreement('700702', 'c-moved', 'Stor skärm', '1200,00'),
      agreement('700801', 'c-noorg', 'Standardskärm', '600,00'),
    ],
  });
  const school = { 'unit-skola': ['840'] };

  test('a person POB has in another organisation than the unit’s belongs to another unit, and stands after those who have left', async () => {
    const world = stack({ pob: withOrganisations(), unitOrganisations: school });
    const rows = (await world.costsByPerson(hillevi)).rows;
    expect(rows.map(r => [r.name, r.cost, r.status])).toEqual([
      ['Gunnar Holm', 948.5, 'Har slutat'],
      ['Maria Sund', 5580, 'Hör till Förskolan Björken'],
      ['Anna Lindqvist', 4380, undefined],
      ['Hillevi Berg', 4380, undefined],
      // Nobody is marked for want of an organisation: what POB does not say is not guessed.
      ['Nils Ek', 600, undefined],
      ['Summa', 15888.5, undefined],
    ]);
    const page = await world.costs(hillevi);
    expect(page.metrics.find(m => m.id === 'gone')).toMatchObject({
      label: 'Slutat eller bytt enhet',
      value: 6528.5,
      tone: 'warn',
      comparison: '1 person har slutat, 1 person har bytt enhet',
    });
    // The list the figure leads to: a row a service, those who have left first, then by the person; each row opens
    // that person's services on the unit by the same word their row of "per person" carries.
    const list = await world.registry.run<Rows>(hillevi, 'servicedesk.attention', {}, as('hillevi'));
    expect(list.rows.map(r => [r.model, r.name, r.status, r.cost, r.account])).toEqual([
      ['Mobilabonnemang Fast 5 GB', 'Gunnar Holm', 'Har slutat', 948.5, COST_CENTRE],
      ['Bärbar dator', 'Maria Sund', 'Hör till Förskolan Björken', 4380, COST_CENTRE],
      ['Stor skärm', 'Maria Sund', 'Hör till Förskolan Björken', 1200, COST_CENTRE],
      ['Summa', undefined, undefined, 6528.5, undefined],
    ]);
    const moved = await rowOf(world, 'Maria Sund');
    expect(list.rows.slice(1, 3).map(r => [r.unit, r.holder])).toEqual([
      [moved.unit, moved.holder],
      [moved.unit, moved.holder],
    ]);
    // Nobody who is still on the unit is in it, and an employee does not open it.
    expect(JSON.stringify(list.rows)).not.toMatch(/Anna|Hillevi|Nils/);
    await expect(world.registry.run(anna, 'servicedesk.attention', {}, as('anna'))).rejects.toThrow();
    // The person's own page says where the desk has them.
    const maria = await world.holder(hillevi, await rowOf(world, 'Maria Sund'));
    expect(maria.status).toBe('Hör till Förskolan Björken');
    // Of someone the desk has on the unit the page says nothing: there is nothing to act on.
    expect((await world.holder(hillevi, await rowOf(world, 'Anna Lindqvist'))).status).toBeUndefined();
    // One read of the records says who has left and where the others are: no call more than before.
    expect(world.pob.calls.filter(c => c.path === '/customer')).toHaveLength(1);
  });

  test('without the unit’s organisations named, nobody is marked as belonging elsewhere', async () => {
    const world = stack({ pob: withOrganisations() });
    expect((await world.costsByPerson(hillevi)).rows.map(r => r.status).filter(Boolean)).toEqual(['Har slutat']);
    expect((await world.costs(hillevi)).metrics.find(m => m.id === 'gone')).toMatchObject({
      label: 'Har slutat men kostar',
      value: 948.5,
      comparison: '1 person har slutat',
    });
    // Nor for another unit than the one whose organisations are named.
    const other = stack({ pob: withOrganisations(), unitOrganisations: { 'unit-omsorg': ['840'] } });
    expect((await other.costsByPerson(hillevi)).rows.map(r => r.status).filter(Boolean)).toEqual(['Har slutat']);
  });

  test('a move says where the desk has the person, before the manager decides and in the order', async () => {
    const pob = withOrganisations();
    const world = stack({ pob, unitOrganisations: school, orders: 'send', api: { order: caseFields } });
    const maria = await rowOf(world, 'Maria Sund');
    expect((await world.effect(hillevi, 'moveServices', maria)).rows.map(r => r.label)).toEqual([
      'Byte av kostnadsställe begärs för 2 tjänster',
      '2 ärenden skapas hos IT-servicedesken',
      'Hör till Förskolan Björken enligt IT-servicedesken',
    ]);
    // Someone the desk has on the unit can still be moved: the desk may be behind, and the manager is told so.
    expect((await world.effect(hillevi, 'moveServices', await rowOf(world, 'Anna Lindqvist'))).rows.slice(1)).toEqual([
      {
        label: 'IT-servicedesken har personen på den här enheten',
        detail: 'Begär flytten bara om du vet att personen har bytt enhet',
      },
    ]);
    await world.order(hillevi, 'moveServices', maria, 'op-move');
    const filed = pob.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } };
    expect(filed.Memo.Problem.Memo.split('\n')).toContain('Personens organisation enligt POB: 912 Förskolan Björken');
  });

  /** What the scan answers for a person: the cards and whether the answer is whole. */
  const cards = (world: ReturnType<typeof stack>, who: Actor, token: object = as(who.userName!)) =>
    world.registry.scanOne(who, ID, token);

  test('a manager gets a card for each person who has left and one for those who have moved, and no card names anyone', async () => {
    const world = stack({
      pob: withOrganisations(),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    const manifest = parseManifest(world.service.manifest, ID);
    // A desk that takes orders and lists no requests still scans, with the manager's area alone.
    expect(manifest.scan).toBe(true);
    expect(manifest.areas.map(a => [a.id, a.title, a.roles, a.standing])).toEqual([
      ['it-costs', 'IT-kostnader', ['manager'], ['servicedesk.attention']],
    ]);
    const seen = await cards(world, hillevi);
    expect(seen.observation).toMatchObject({ completeness: 'complete', exhausted: true });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const maria = await rowOf(world, 'Maria Sund');
    expect(seen.drafts).toHaveLength(2);
    // The one who has left: the order to end their services is the card's button, and its rows are the services.
    expect(seen.drafts[0]).toMatchObject({
      topic: `servicedesk:left:${String(gunnar.holder).split(':').pop()}`,
      area: 'it-costs',
      title: 'Säg upp IT-tjänster för en person som har slutat',
      summary: 'En person som har slutat har 1 tjänst kvar på Enheten. Den kostar 948,5 kr per år.',
      items: [{ label: 'Mobilabonnemang Fast 5 GB', detail: '948,5 kr per år', selectable: false }],
      actions: [
        {
          label: 'Säg upp tjänsterna',
          capability: 'servicedesk.endServices',
          kind: 'execute',
          role: 'primary',
          input: gunnar,
        },
        { label: 'Visa tjänsterna', capability: 'servicedesk.holder', kind: 'read', role: 'secondary', input: gunnar },
      ],
      waitingOn: null,
      subjects: [{ entity: 'unit', key: 'unit-skola' }],
      occurrences: [{ key: gunnar.holder, period: 'once' }],
    });
    // Those the desk has elsewhere: one card for the unit, a row a person, ticked by the manager and never
    // beforehand, with the move for those ticked as its button and the list of them beside it.
    expect(seen.drafts[1]).toMatchObject({
      area: 'it-costs',
      title: 'IT-tjänster för en person som har bytt enhet',
      summary:
        'En person som IT-servicedesken har på en annan enhet har 2 tjänster kvar på Enheten. De kostar 5 580 kr per år. Hör personen inte längre till enheten, välj raden och begär byte av kostnadsställe.',
      items: [
        {
          ref: maria.holder,
          label: 'Hör till Förskolan Björken',
          detail: '2 tjänster, 5 580 kr per år',
          selectable: true,
          selected: false,
          subject: { entity: 'person', key: 'maria' },
        },
      ],
      actions: [
        {
          label: 'Begär byte av kostnadsställe',
          capability: 'servicedesk.moveSelected',
          kind: 'execute',
          role: 'primary',
          usesItems: true,
          input: { unit: 'unit-skola' },
        },
        {
          label: 'Visa tjänsterna',
          capability: 'servicedesk.attention',
          kind: 'read',
          role: 'secondary',
          input: { unit: 'unit-skola' },
        },
      ],
      subjects: [{ entity: 'unit', key: 'unit-skola' }],
    });
    // A person is a key on a row, never a name in a card's text (D151 item 10); those still on the unit raise nothing.
    expect(JSON.stringify(seen.drafts)).not.toMatch(/Gunnar|Holm|Maria|Sund|Anna|Hillevi|Nils/);
    // An employee has no cards, and the answer is whole.
    expect(await cards(world, anna)).toMatchObject({ drafts: [], observation: { completeness: 'complete' } });
  });

  test('what is ordered raises no card: the card the order was placed from stands as its receipt', async () => {
    const world = stack({
      pob: withOrganisations(),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    const before = await cards(world, hillevi);
    await world.order(hillevi, 'endServices', { ...(await rowOf(world, 'Gunnar Holm')), ...fetched }, 'op-end');
    const ended = await cards(world, hillevi);
    expect(ended.drafts.map(d => d.title)).toEqual(['IT-tjänster för en person som har bytt enhet']);
    // The card about those who have moved is the same card, unchanged.
    expect(ended.drafts[0]!.occurrences).toEqual(before.drafts[1]!.occurrences);
    await world.order(hillevi, 'moveServices', await rowOf(world, 'Maria Sund'), 'op-move');
    expect(await cards(world, hillevi)).toMatchObject({ drafts: [], observation: { completeness: 'complete' } });
  });

  test('a dry run says so on the card, and a desk that takes no orders raises none', async () => {
    const dry = stack({ pob: withOrganisations(), unitOrganisations: school, orders: 'dry' });
    expect((await cards(dry, hillevi)).drafts[0]!.summary).toBe(
      'En person som har slutat har 1 tjänst kvar på Enheten. Den kostar 948,5 kr per år. Provläge: inget skickas till IT-servicedesken.',
    );
    const off = stack({ pob: withOrganisations(), unitOrganisations: school });
    expect(parseManifest(off.service.manifest, ID)).toMatchObject({ scan: false, areas: [] });
  });

  test('a unit still being read makes the answer partial, so no card is resolved on it, and it is there when asked again', async () => {
    const answer = Promise.withResolvers<void>();
    const pob = madeUpPob({
      ...withOrganisationsData(),
      slow: { filter: `Account.Id=${COST_CENTRE}%`, until: answer.promise },
    });
    const world = stack({
      pob,
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
      connector: { budgetMs: 30 },
    });
    try {
      expect(await cards(world, hillevi)).toMatchObject({
        drafts: [],
        observation: { completeness: 'partial', exhausted: false },
      });
    } finally {
      answer.resolve();
    }
    await new Promise(resolve => setTimeout(resolve, 20));
    expect(await cards(world, hillevi)).toMatchObject({
      drafts: [{ area: 'it-costs' }, { area: 'it-costs' }],
      observation: { completeness: 'complete' },
    });
  });

  test('the scan keeps what a unit pays for an hour, so a manager’s visits do not each read the cost centre again', async () => {
    let clock = at;
    const pob = withOrganisations();
    const world = stack({
      pob,
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
      now: () => clock,
    });
    const token = as('hillevi', { exp: at / 1000 + 3 * 3600 });
    const reads = () => pob.calls.filter(c => c.path === '/sla').length;
    expect((await cards(world, hillevi, token)).drafts).toHaveLength(2);
    const maria = await rowOf(world, 'Maria Sund');
    const first = reads();
    expect(first).toBeGreaterThan(0);
    // Past what the desk itself keeps a cost centre, and within the hour: nothing is asked of POB.
    clock = at + 20 * 60_000;
    expect((await cards(world, hillevi, token)).drafts).toHaveLength(2);
    expect(reads()).toBe(first);
    // An order placed meanwhile is seen at once: it is in the connector's own store.
    await world.registry.run(hillevi, 'servicedesk.moveServices', maria, {
      ...token,
      operationId: 'op-move',
    });
    const after = reads();
    expect((await cards(world, hillevi, token)).drafts.map(d => d.title)).toEqual([
      'Säg upp IT-tjänster för en person som har slutat',
    ]);
    expect(reads()).toBe(after);
    // After the hour the cost centre is read again.
    clock = at + 81 * 60_000;
    await cards(world, hillevi, token);
    expect(reads()).toBeGreaterThan(after);
  });

  test('a unit that cannot be read takes nothing from the others, is not read at every scan, and is waited for an hour and no longer', async () => {
    let clock = at;
    const pob = madeUpPob(withOrganisationsData());
    // POB answers no every time it is asked for the preschool's cost centre.
    const PRESCHOOL = '90010200';
    let refused = 0;
    const broken = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        input.includes(`Account.Id=${PRESCHOOL}`)
          ? (refused++, Promise.resolve(new Response('no', { status: 500 })))
          : pob.fetch(input, init),
    };
    const both = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' as const },
        { unitId: 'unit-forskola', unitLabel: 'Förskolan Björken', role: 'manager' as const },
      ],
    };
    const world = stack({
      pob: broken,
      unitAccounts: { 'unit-skola': [COST_CENTRE], 'unit-forskola': [PRESCHOOL] },
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
      now: () => clock,
    });
    const token = as('hillevi', { exp: at / 1000 + 3 * 3600 });
    const titles = ['Säg upp IT-tjänster för en person som har slutat', 'IT-tjänster för en person som har bytt enhet'];
    // The school's cards are there, and the answer says nothing about the preschool: no card is resolved on it.
    const first = await cards(world, both, token);
    expect(first.drafts.map(d => d.title)).toEqual(titles);
    expect(first.observation).toMatchObject({ completeness: 'partial', exhausted: false });
    expect(refused).toBe(1);
    // A scan a minute later does not ask POB for the unit again; one after five minutes does.
    clock = at + 60_000;
    expect((await cards(world, both, token)).observation).toMatchObject({ completeness: 'partial' });
    expect(refused).toBe(1);
    clock = at + 6 * 60_000;
    await cards(world, both, token);
    expect(refused).toBe(2);
    // After an hour the scan answers without the unit, so the person's other cards can be resolved again.
    clock = at + 61 * 60_000;
    const later = await cards(world, both, token);
    expect(later.drafts.map(d => d.title)).toEqual(titles);
    expect(later.observation).toMatchObject({ completeness: 'complete', exhausted: true });
  });

  test('a unit that was read and cannot be read again keeps its cards as they were', async () => {
    let clock = at;
    let down = false;
    const pob = madeUpPob(withOrganisationsData());
    const failing = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        down && input.includes('/sla') ? Promise.resolve(new Response('no', { status: 500 })) : pob.fetch(input, init),
    };
    const world = stack({
      pob: failing,
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
      now: () => clock,
    });
    const token = as('hillevi', { exp: at / 1000 + 3 * 3600 });
    const first = await cards(world, hillevi, token);
    expect(first.drafts).toHaveLength(2);
    down = true;
    clock = at + 61 * 60_000;
    const later = await cards(world, hillevi, token);
    expect(later.drafts).toEqual(first.drafts);
    expect(later.observation).toMatchObject({ completeness: 'complete', exhausted: true });
  });

  test('a row of "per person" opens that person’s services on the unit, headed by the unit and never by the person', async () => {
    const world = stack({ pob: left() });
    const page = await world.holder(hillevi, await rowOf(world, 'Gunnar Holm'));
    expect(page).toMatchObject({
      // A work item started from the page carries its heading: the unit and the count, no name (item 10).
      title: '1 IT-tjänst på Enheten',
      person: 'Gunnar Holm',
      status: 'Har slutat',
    });
    // The unit and the count are the heading and the cost centre is on the row: no fact and no figure repeats them,
    // and what a manager can do is the page's actions, not a sentence about them.
    expect(Object.keys(page).sort()).toEqual(['metrics', 'person', 'rows', 'status', 'title']);
    expect(figures(page)).toEqual({ month: 79.04, cost: 948.5 });
    expect(page.rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      {
        model: 'Mobilabonnemang Fast 5 GB',
        kind: 'Datorarbetsplatser, medarbetare',
        since: '2025-03-01',
        cost: 948.5,
        account: COST_CENTRE,
      },
    ]);
    // Someone the desk still has: who and what, and nothing said of where they stand.
    const anna = await world.holder(hillevi, await rowOf(world, 'Anna Lindqvist'));
    expect(anna.title).toBe('2 IT-tjänster på Enheten');
    expect(Object.keys(anna).sort()).toEqual(['metrics', 'person', 'rows', 'title']);
  });

  test('only the unit’s manager opens it, only for a unit Clew signed, and a word that matches nobody is nobody', async () => {
    const world = stack({ pob: left() });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const NOBODY_THERE = 'Personen har inga IT-tjänster på enheten, eller så får du inte se dem.';
    await expect(world.holder(anna, gunnar)).rejects.toThrow();
    await expect(world.holder(hillevi, { ...gunnar, unit: 'unit-omsorg' })).rejects.toThrow(
      'Enheten finns inte bland dem du är chef för.',
    );
    await expect(world.holder(hillevi, { ...gunnar, holder: 'holder:servicedesk:' + '0'.repeat(24) })).rejects.toThrow(
      NOBODY_THERE,
    );
    // The word is one unit's: carried to another unit the same manager has, it is nobody there.
    const two = stack({
      pob: left(),
      unitAccounts: { 'unit-skola': [COST_CENTRE], 'unit-forskola': [COST_CENTRE] },
    });
    const both = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' as const },
        { unitId: 'unit-forskola', unitLabel: 'Förskolan Björken', role: 'manager' as const },
      ],
    };
    const word = (await two.costsByPerson(both, 'unit-skola')).rows.find(r => r.name === 'Gunnar Holm')!.holder;
    await expect(two.holder(both, { unit: 'unit-forskola', holder: word })).rejects.toThrow(NOBODY_THERE);
  });

  test('orders are off until the installation turns them on: nothing to order is declared', () => {
    const names = (orders: 'off' | 'dry') =>
      parseManifest(stack({ orders }).service.manifest, ID).capabilities.map(c => c.name);
    expect(names('off').filter(n => ORDER_NAMES.includes(n) || n === 'servicedesk.lookup')).toEqual([]);
    expect(names('dry').filter(n => ORDER_NAMES.includes(n) || n === 'servicedesk.lookup')).toEqual([
      'servicedesk.lookup',
      ...ORDER_NAMES,
    ]);
    // The orders about one person stand on the page of the person's services, which fills the unit and the person;
    // the move for several is the card's own, about no record.
    const declared = parseManifest(stack({ orders: 'dry' }).service.manifest, ID).capabilities;
    expect(
      declared.filter(c => c.kind === 'execute').map(c => [c.name, c.title, (c.about as { record?: string })?.record]),
    ).toEqual([
      ['servicedesk.endServices', 'Säg upp tjänsterna', 'servicedesk.holder'],
      ['servicedesk.moveServices', 'Begär byte av kostnadsställe', 'servicedesk.holder'],
      ['servicedesk.moveSelected', 'Begär byte av kostnadsställe', undefined],
    ]);
    // Sending needs the installation's case fields: without them the desk does not start.
    expect(() => stack({ orders: 'send' })).toThrow('Orders cannot be sent');
  });

  test('a dry run walks the whole way and sends nothing to POB, and says so before and after', async () => {
    const world = stack({ pob: left(), orders: 'dry' });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const ending = { ...gunnar, ...fetched };
    expect((await world.effect(hillevi, 'endServices', ending)).rows).toEqual([
      {
        label: '1 tjänst sägs upp hos IT-servicedesken',
        detail: 'De kostar 948,5 kr per år. IT-servicedesken avslutar dem och hör av sig om hämtning av utrustningen',
      },
      // Where the equipment is fetched and whom the desk contacts: the manager, unless she names someone else.
      {
        label: 'Utrustningen hämtas på Skolan, expeditionen',
        detail: 'IT-servicedesken kontaktar Hillevi Berg, 060-12 34 56',
      },
      { label: 'Provläge: inget skickas till IT-servicedesken.' },
    ]);
    const receipt = await world.order(hillevi, 'endServices', ending, 'op-dry');
    expect(receipt.headline).toBe('Provläge: beställningen skickades inte till IT-servicedesken.');
    expect(receipt.rows.map(r => [r.label, r.outcome, r.detail])).toEqual([
      ['Mobilabonnemang Fast 5 GB', 'skipped', 'inget skickat'],
    ]);
    // POB was read, and never written to or asked about a case.
    expect(world.pob.calls.every(c => c.method === 'GET' && c.path !== '/case')).toBe(true);
    expect(world.pob.cases).toEqual([]);
    // Nothing was sent, so nothing is ordered: the page and the list are as they were, and the order can be tried again.
    const page = await world.holder(hillevi, gunnar);
    expect(page.ordered).toBeUndefined();
    expect(page.rows[0]!.ordered).toBeUndefined();
    expect((await world.costsByPerson(hillevi)).rows[0]).toMatchObject({
      name: 'Gunnar Holm',
      status: 'Har slutat',
    });
    expect((await world.order(hillevi, 'endServices', ending, 'op-dry-2')).headline).toBe(
      'Provläge: beställningen skickades inte till IT-servicedesken.',
    );
  });

  test('ending is a case a service in POB, made once, found again by its reference, and nothing on an agreement is changed', async () => {
    const pob = left();
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const ending = { ...gunnar, ...fetched };
    const before = pob.calls.length;
    const receipt = await world.order(hillevi, 'endServices', ending, 'op-1');
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, ärende 5001.');
    expect(receipt.rows.map(r => [r.label, r.outcome, r.detail])).toEqual([
      ['Mobilabonnemang Fast 5 GB', 'done', 'uppsägning beställd, ärende 5001'],
    ]);
    // The reference is looked for before anything is created (D45), and then the one case is made.
    const sent = pob.calls.slice(before).map(c => `${c.method} ${c.path}`);
    expect(sent.filter(c => c.endsWith('/case'))).toEqual(['GET /case', 'PUT /case']);
    expect(sent.some(c => c.startsWith('PUT /sla') || c.startsWith('POST'))).toBe(false);
    expect(pob.cases).toHaveLength(1);
    const filed = pob.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } };
    expect(filed.Data).toMatchObject({
      CaseType: 'Avslut av tjänst',
      ResponsibleGroup: 'Servicedesk',
      // The title is the desk's own form's: what is ended.
      Description: 'Uppsägning Mobilabonnemang Fast 5 GB',
      // The manager who asked, by their own record in POB.
      'Contact.Customer': 'c-hillevi',
    });
    // The agreement has no item, so the case refers to none.
    expect(filed.Data).not.toHaveProperty('CIInfo.Ci');
    // The decision's reference, the kind of order and the agreement's: every case of one decision begins alike.
    expect(String(filed.Data.ExternalRef)).toMatch(/^clew-[0-9a-f]{24}-e-700601$/);
    // Laid out as the desk's form for ending a service: what, where it is fetched, whom to contact.
    expect(filed.Memo.Problem.Memo.split('\n')).toEqual([
      'Uppsägning av en IT-tjänst, beställd i Clew av enhetens chef.',
      'Personen tjänsten är registrerad på finns inte längre kvar som aktiv kund.',
      '',
      'Vad avser uppsägningen: Mobilabonnemang Fast 5 GB',
      'Avtal: 700601',
      'Enhet: Enheten',
      `Kostnadsställe: ${COST_CENTRE}`,
      'Kundpost: c-gone',
      '',
      'UPPGIFTER INFÖR INHÄMTNING',
      'Plats: Skolan, expeditionen',
      '',
      'KONTAKTUPPGIFTER VID UPPHÄMTNING',
      'För- och efternamn: Hillevi Berg',
      'Mobilnummer/Telefonnummer: 060-12 34 56',
    ]);
    // The same decision again answers the same and makes nothing.
    expect(await world.order(hillevi, 'endServices', ending, 'op-1')).toEqual(receipt);
    expect(pob.cases).toHaveLength(1);
    expect(await world.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-1' }, as('hillevi'))).toEqual({
      found: true,
      result: receipt,
    });
    expect((await world.holder(hillevi, gunnar)).ordered).toBe('Uppsägning 2026-11-27, ärende 5001');
    expect((await world.holder(hillevi, gunnar)).rows[0]).toMatchObject({ ordered: 'Uppsägning, ärende 5001' });
    expect((await world.costsByPerson(hillevi)).rows[0]).toMatchObject({
      name: 'Gunnar Holm',
      status: 'Har slutat. Beställt',
    });
    // What is ordered is not ordered again under another decision.
    await expect(world.order(hillevi, 'endServices', ending, 'op-2')).rejects.toThrow(
      'Alla tjänsterna är redan beställda hos IT-servicedesken.',
    );
    // A connector that lost its own log finds the case in POB by the reference, and does not make another.
    const restarted = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect((await restarted.order(hillevi, 'endServices', ending, 'op-1')).headline).toBe(
      'Beställt hos IT-servicedesken, ärende 5001.',
    );
    expect(pob.cases).toHaveLength(1);
    // Read back, it knows the cases the desk has and not how many there should be: it says those, never that the
    // order is whole, and remembers the agreement as ordered again, so the page says it and it is not ordered twice.
    const lost = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect((await lost.holder(hillevi, gunnar)).ordered).toBeUndefined();
    expect(await lost.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-1' }, as('hillevi'))).toEqual({
      found: true,
      result: {
        headline:
          'Ärende 5001 finns hos IT-servicedesken för beställningen. Kontrollera på personens sida att allt är beställt.',
        rows: [{ ref: 'order:servicedesk:5001', label: 'Beställning', outcome: 'done', detail: 'ärende 5001' }],
      },
    });
    expect(await lost.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-other' }, as('hillevi'))).toEqual({
      found: false,
    });
    expect((await lost.holder(hillevi, gunnar)).ordered).toBe('Uppsägning, ärende 5001');
    await expect(lost.order(hillevi, 'endServices', ending, 'op-3')).rejects.toThrow(
      'Alla tjänsterna är redan beställda hos IT-servicedesken.',
    );
    expect(pob.cases).toHaveLength(1);
  });

  test('ending is for someone the desk no longer has, moving for someone it still has, and the manager may say where', async () => {
    const pob = left();
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const stillThere = await rowOf(world, 'Anna Lindqvist');
    await expect(world.order(hillevi, 'endServices', { ...stillThere, ...fetched }, 'op-a')).rejects.toThrow(
      'Personen är aktiv hos IT-servicedesken, så tjänsterna sägs inte upp härifrån.',
    );
    await expect(world.effect(hillevi, 'moveServices', gunnar)).rejects.toThrow(
      'Personen finns inte längre kvar hos IT-servicedesken, så det finns inget kostnadsställe att flytta till.',
    );
    // An employee orders nothing, and neither does the manager of another unit.
    await expect(world.order(anna, 'moveServices', stillThere, 'op-b')).rejects.toThrow();
    expect(pob.cases).toEqual([]);
    const input = { ...stillThere, note: 'Hon arbetar på förskolan sedan i höstas.' };
    expect((await world.effect(hillevi, 'moveServices', input)).rows).toEqual([
      {
        label: 'Byte av kostnadsställe begärs för 2 tjänster',
        detail:
          'De kostar 5 328,5 kr per år. IT-servicedesken flyttar dem till det kostnadsställe personen hör till nu, med ditt meddelande',
      },
      // Said before the manager decides: the desk gets a case a service, as its own forms file them.
      {
        label: '2 ärenden skapas hos IT-servicedesken',
        detail: 'Ett för varje tjänst i listan, så att var och en kan hanteras för sig',
      },
    ]);
    const receipt = await world.order(hillevi, 'moveServices', input, 'op-move');
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, 2 ärenden.');
    expect(receipt.rows.map(r => [r.label, r.detail])).toEqual([
      ['Bärbar dator', 'byte av kostnadsställe begärt, ärende 5001'],
      ['Mobilabonnemang Fast 5 GB', 'byte av kostnadsställe begärt, ärende 5002'],
    ]);
    const [laptop, phone] = pob.cases as (Envelope & { Memo: { Problem: { Memo: string } } })[];
    expect(laptop!.Data).toMatchObject({
      CaseType: 'Byte av kostnadsställe',
      Description: 'Byte av kostnadsställe Bärbar dator',
      // The item the agreement is for, by its id, as the desk's own cases refer to one.
      'CIInfo.Ci': '412345',
    });
    expect(phone!.Data).toMatchObject({ Description: 'Byte av kostnadsställe Mobilabonnemang Fast 5 GB' });
    expect(phone!.Data).not.toHaveProperty('CIInfo.Ci');
    // One decision, two references that begin alike and end with each agreement.
    const references = pob.cases.map(c => String(c.Data.ExternalRef));
    expect(references[0]).toMatch(/^clew-[0-9a-f]{24}-m-700101$/);
    expect(references[1]).toBe(references[0]!.replace(/700101$/, '700102'));
    expect(laptop!.Memo.Problem.Memo.split('\n')).toEqual([
      'Begäran om byte av kostnadsställe för en IT-tjänst, beställd i Clew av chefen för enheten som betalar.',
      'Personen tjänsten är registrerad på hör inte längre till enheten. Flytta tjänsten till det kostnadsställe personen hör till nu.',
      '',
      'Vad avser förändringen: Bärbar dator',
      'Avtal: 700101',
      // What the item is, so the handler finds it: its name, its model and its serial number.
      'Utrustning: PC412345, Bärbar 14 tum, serienummer SN412345',
      'Enhet: Enheten',
      `Nuvarande kostnadsställe: ${COST_CENTRE}`,
      'Kundpost: c-anna',
      '',
      // The manager who asked is whom the desk contacts; this test's Clew has no number for her.
      'KONTAKTUPPGIFT',
      'Kontaktperson: Hillevi Berg',
      '',
      'Meddelande från chefen:',
      'Hon arbetar på förskolan sedan i höstas.',
      '',
      'Ärende 1 av 2 i samma beställning.',
    ]);
    const page = await world.holder(hillevi, stillThere);
    expect(page.ordered).toBe('Byte av kostnadsställe 2026-11-27, ärenden 5001, 5002');
    expect(page.rows.map(r => r.ordered)).toEqual([
      'Byte av kostnadsställe, ärende 5001',
      'Byte av kostnadsställe, ärende 5002',
    ]);
    // The same decision again makes nothing, and a connector that lost its log reads both cases back from POB.
    expect(await world.order(hillevi, 'moveServices', input, 'op-move')).toEqual(receipt);
    expect(pob.cases).toHaveLength(2);
    const restarted = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect(
      await restarted.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-move' }, as('hillevi')),
    ).toMatchObject({
      found: true,
      result: {
        headline:
          '2 ärenden finns hos IT-servicedesken för beställningen. Kontrollera på personens sida att allt är beställt.',
        rows: [{ detail: 'ärende 5001' }, { detail: 'ärende 5002' }],
      },
    });
    expect((await restarted.holder(hillevi, stillThere)).rows.map(r => r.ordered)).toEqual([
      'Byte av kostnadsställe, ärende 5001',
      'Byte av kostnadsställe, ärende 5002',
    ]);
  });

  test('a POB that stops taking the cases part of the way leaves the rest to be ordered again', async () => {
    const pob = left();
    // POB makes the first case and refuses the ones after it, until it is mended.
    let made = 0;
    let mended = false;
    const tiring = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        init?.method === 'PUT' && !mended && ++made > 1
          ? Promise.resolve(new Response('no', { status: 500 }))
          : pob.fetch(input, init),
    };
    const world = stack({ pob: tiring, orders: 'send', api: { order: caseFields } });
    const anna = await rowOf(world, 'Anna Lindqvist');
    const receipt = await world.order(hillevi, 'moveServices', anna, 'op-half');
    expect(receipt.headline).toBe('1 av 2 tjänster är beställda hos IT-servicedesken. Beställ de övriga igen.');
    expect(receipt.rows.map(r => [r.label, r.outcome, r.detail])).toEqual([
      ['Bärbar dator', 'done', 'byte av kostnadsställe begärt, ärende 5001'],
      ['Mobilabonnemang Fast 5 GB', 'failed', 'inte beställd, försök igen'],
    ]);
    // The page says which service is ordered, and the other can be ordered again: one more case, for it alone.
    expect((await world.holder(hillevi, anna)).ordered).toBe('1 av 2: Byte av kostnadsställe 2026-11-27, ärende 5001');
    expect(pob.cases).toHaveLength(1);
    mended = true;
    const again = await world.order(hillevi, 'moveServices', anna, 'op-rest');
    expect(again.rows.map(r => [r.label, r.outcome])).toEqual([['Mobilabonnemang Fast 5 GB', 'done']]);
    expect(pob.cases.map(c => c.Data.Description)).toEqual([
      'Byte av kostnadsställe Bärbar dator',
      'Byte av kostnadsställe Mobilabonnemang Fast 5 GB',
    ]);
  });

  /** The school with two people the desk has elsewhere: Maria with two services and Nils with one. */
  const twoMoved = () => {
    const data = withOrganisationsData();
    return madeUpPob({
      ...data,
      customers: data.customers.map(c =>
        c.Data.Id === 'c-noorg'
          ? customer('c-noorg', 'KOMMUN\\nils', { Organization: ref('913', 'Förskolan Eken') })
          : c,
      ),
    });
  };
  const memoOf = (made: Envelope) => (made as Envelope & { Memo: { Problem: { Memo: string } } }).Memo.Problem.Memo;

  test('the card about those who have moved orders the move for the people ticked on it: a case a service, a row a person', async () => {
    const pob = twoMoved();
    const world = stack({ pob, unitOrganisations: school, orders: 'send', api: { order: caseFields } });
    const maria = await rowOf(world, 'Maria Sund');
    const nils = await rowOf(world, 'Nils Ek');
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const onUnit = await rowOf(world, 'Anna Lindqvist');
    const card = (await cards(world, hillevi)).drafts.find(
      d => d.title === 'IT-tjänster för personer som har bytt enhet',
    )!;
    // The rows are the people, by the word their row of "per person" carries, and the button sends those ticked.
    expect(card.items!.map(i => [i.ref, i.label, i.selectable, i.selected])).toEqual([
      [maria.holder, 'Hör till Förskolan Björken', true, false],
      [nils.holder, 'Hör till Förskolan Eken', true, false],
    ]);
    const input = { unit: 'unit-skola', refs: [maria.holder, nils.holder] };
    expect((await world.effect(hillevi, 'moveSelected', input)).rows).toEqual([
      {
        label: 'Byte av kostnadsställe begärs för 3 tjänster, för 2 personer',
        detail:
          'De kostar 6 180 kr per år. IT-servicedesken flyttar dem till det kostnadsställe var och en hör till nu',
      },
      {
        label: '3 ärenden skapas hos IT-servicedesken',
        detail: 'Ett för varje tjänst i listan, så att var och en kan hanteras för sig',
      },
    ]);
    // Someone ticked who has left, or who is on the unit, is said and nothing is ordered for them.
    const mixed = await world.effect(hillevi, 'moveSelected', {
      unit: 'unit-skola',
      refs: [nils.holder, gunnar.holder, onUnit.holder],
    });
    expect(mixed.rows.map(r => r.label)).toEqual([
      'Byte av kostnadsställe begärs för 1 tjänst, för en person',
      '2 av de valda är inte längre aktuella',
    ]);
    await expect(world.effect(hillevi, 'moveSelected', { unit: 'unit-skola', refs: [gunnar.holder] })).rejects.toThrow(
      'Ingen av de valda har tjänster kvar att begära byte för.',
    );
    // Nobody but the unit's manager orders, and a unit that is not hers is unknown.
    await expect(world.order(anna, 'moveSelected', input, 'op-no')).rejects.toThrow();
    await expect(world.order(hillevi, 'moveSelected', { ...input, unit: 'unit-annan' }, 'op-no')).rejects.toThrow();
    expect(pob.cases).toEqual([]);

    const receipt = await world.order(hillevi, 'moveSelected', { ...input, note: 'De bytte i augusti.' }, 'op-several');
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, 3 ärenden.');
    // A row a person, under the card's own word for them, so the card knows whom the order is done for.
    expect(Object.fromEntries(receipt.rows.map(r => [r.ref, [r.label, r.outcome]]))).toEqual({
      [maria.holder]: ['Hör till Förskolan Björken', 'done'],
      [nils.holder]: ['Hör till Förskolan Eken', 'done'],
    });
    expect(receipt.rows.map(r => r.detail).sort()).toEqual(
      [
        `byte av kostnadsställe begärt, ärenden ${pob.cases
          .filter(c => memoOf(c).includes('Kundpost: c-moved'))
          .map(c => c.Data.Id)
          .join(', ')}`,
        `byte av kostnadsställe begärt, ärende ${pob.cases.find(c => memoOf(c).includes('Kundpost: c-noorg'))!.Data.Id}`,
      ].sort(),
    );
    // Each case says whose it is and where the desk has that person, and carries the manager's words.
    expect(pob.cases.map(c => c.Data.Description).sort()).toEqual([
      'Byte av kostnadsställe Bärbar dator',
      'Byte av kostnadsställe Standardskärm',
      'Byte av kostnadsställe Stor skärm',
    ]);
    const forNils = memoOf(pob.cases.find(c => c.Data.Description === 'Byte av kostnadsställe Standardskärm')!);
    expect(forNils).toContain('Personens organisation enligt POB: 913 Förskolan Eken');
    expect(forNils).toContain('Meddelande från chefen:\nDe bytte i augusti.');
    expect(forNils).toContain('Ärende ');
    expect(forNils).not.toMatch(/Maria|Nils|Sund|Ek\b/);
    // Asked again under the same id it is the same answer and no new case; each person's page says it is ordered.
    expect(await world.order(hillevi, 'moveSelected', { ...input, note: 'De bytte i augusti.' }, 'op-several')).toEqual(
      receipt,
    );
    expect(pob.cases).toHaveLength(3);
    expect((await world.holder(hillevi, nils)).ordered).toContain('Byte av kostnadsställe');
    // Nothing is left to order: the card is gone, and the same people cannot be ordered for again.
    expect((await cards(world, hillevi)).drafts.map(d => d.title)).toEqual([
      'Säg upp IT-tjänster för en person som har slutat',
    ]);
    await expect(world.order(hillevi, 'moveSelected', input, 'op-again')).rejects.toThrow(
      'Ingen av de valda har tjänster kvar att begära byte för.',
    );
  });

  test('an order for several that POB stops part of the way says of each person how far it came, also when read back', async () => {
    const pob = twoMoved();
    // POB makes the first two cases and refuses the third, until it is mended.
    let made = 0;
    let mended = false;
    const tiring = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        init?.method === 'PUT' && !mended && ++made > 2
          ? Promise.resolve(new Response('no', { status: 500 }))
          : pob.fetch(input, init),
    };
    const world = stack({ pob: tiring, unitOrganisations: school, orders: 'send', api: { order: caseFields } });
    const maria = await rowOf(world, 'Maria Sund');
    const nils = await rowOf(world, 'Nils Ek');
    // The people are taken in the order of their words, so who is first is theirs to say.
    const [first, second] = [maria, nils].sort((a, b) => a.holder.localeCompare(b.holder));
    const input = { unit: 'unit-skola', refs: [maria.holder, nils.holder] };
    const receipt = await world.order(hillevi, 'moveSelected', input, 'op-part');
    expect(receipt.headline).toBe('2 av 3 tjänster är beställda hos IT-servicedesken. Beställ de övriga igen.');
    const outcomes = Object.fromEntries(receipt.rows.map(r => [r.ref, [r.outcome, r.detail]]));
    if (first === maria) {
      expect(outcomes[maria.holder]![0]).toBe('done');
      expect(outcomes[nils.holder]).toEqual(['failed', 'inte beställd, försök igen']);
    } else {
      expect(outcomes[nils.holder]![0]).toBe('done');
      expect(outcomes[maria.holder]).toEqual([
        'failed',
        `1 av 2 tjänster beställda, ärende ${pob.cases[1]!.Data.Id}. Beställ resten igen`,
      ]);
    }
    expect(outcomes[second!.holder]![0]).toBe('failed');
    // Read back from the desk it is the same receipt, a row a person.
    expect(await asHillevi(world, 'lookup', { operationId: 'op-part' })).toEqual({
      found: true,
      result: receipt,
    } as never);
    // The one not done can be ordered again, for what is left of theirs alone.
    mended = true;
    const again = await world.order(hillevi, 'moveSelected', input, 'op-rest');
    expect(again.headline).toBe('Beställt hos IT-servicedesken, ärende ' + pob.cases[2]!.Data.Id + '.');
    expect(again.rows).toEqual([expect.objectContaining({ ref: second!.holder, outcome: 'done' })]);
    expect(pob.cases).toHaveLength(3);
  });

  test('an order for several takes people whole while they fit in twenty services, and leaves the rest for the next', async () => {
    const data = withOrganisationsData();
    const pob = madeUpPob({
      customers: [
        ...data.customers.filter(c => !['c-noorg', 'c-xanna'].includes(String(c.Data.Id))),
        customer('c-noorg', 'KOMMUN\\nils', { Organization: ref('913', 'Förskolan Eken') }),
      ],
      agreements: [
        ...Array.from({ length: 12 }, (_, i) => agreement(String(720001 + i), 'c-moved', `Skärm ${i + 1}`, '600,00')),
        ...Array.from({ length: 12 }, (_, i) => agreement(String(730001 + i), 'c-noorg', `Dator ${i + 1}`, '600,00')),
      ],
    });
    const world = stack({ pob, unitOrganisations: school, orders: 'send', api: { order: caseFields } });
    const maria = await rowOf(world, 'Maria Sund');
    const nils = await rowOf(world, 'Nils Ek');
    const input = { unit: 'unit-skola', refs: [maria.holder, nils.holder] };
    expect((await world.effect(hillevi, 'moveSelected', input)).rows.map(r => [r.label, r.detail])).toEqual([
      ['Byte av kostnadsställe begärs för 12 tjänster, för en person', expect.any(String)],
      ['12 ärenden skapas hos IT-servicedesken', expect.any(String)],
      ['Högst 20 tjänster beställs åt gången', '12 tjänster står kvar att beställa efter den här beställningen'],
    ]);
    const receipt = await world.order(hillevi, 'moveSelected', input, 'op-first');
    expect(pob.cases).toHaveLength(12);
    expect(receipt.rows.map(r => r.outcome).sort()).toEqual(['done', 'skipped']);
    expect(receipt.rows.find(r => r.outcome === 'skipped')!.detail).toBe('inte beställd än, beställ igen');
    const rest = await world.order(hillevi, 'moveSelected', input, 'op-second');
    expect(rest.rows).toEqual([expect.objectContaining({ outcome: 'done' })]);
    expect(pob.cases).toHaveLength(24);
  });

  /** One of the assistant's tools, called for a person: none of them takes anything. */
  const assistant = <T = Record<string, unknown>>(world: ReturnType<typeof stack>, who: Actor, name: string) =>
    world.registry.run<T>(who, 'servicedesk.' + name, {}, as(who.userName!));
  type Told = {
    rows: { ref: string; unit: string; name: string; left: number; moved: number; count: number; cost: number }[];
    left: number;
    moved: number;
    advice: string;
  };
  type Prepared = {
    topic: string;
    occurrences?: unknown;
    items: { ref: string; label: string; detail: string; selectable: boolean; selected: boolean }[];
  };
  const MOVE_ADVICE =
    'För dem som har bytt enhet: förbered ett ärende med verktyget "Byt kostnadsställe för IT-tjänster". Chefen väljer personerna i ärendet och bekräftar.';
  const NAMES_OR_KEYS = /Gunnar|Holm|Maria|Sund|Anna|Lindqvist|Nils|maria|gunnar|holder:|c-moved|c-gone|c-anna/;

  test('the assistant is told how many there are and what the manager can do, and never who', async () => {
    const world = stack({
      pob: withOrganisations(),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    const told = await assistant<Told>(world, hillevi, 'toActOn');
    expect(told).toEqual({
      rows: [
        {
          ref: expect.stringMatching(/^away:servicedesk:unit:[0-9a-f]{16}$/),
          unit: 'unit-skola',
          name: 'Enheten',
          left: 1,
          moved: 1,
          count: 3,
          cost: 6528.5,
        },
      ],
      left: 1,
      moved: 1,
      advice: `${MOVE_ADVICE} En person har slutat: förbered uppsägningen med verktyget "Säg upp IT-tjänster". Chefen säger var utrustningen hämtas och bekräftar.`,
    });
    expect(JSON.stringify(told)).not.toMatch(NAMES_OR_KEYS);
    // The read and the two proposes are the model's; an order never is (D8).
    const declared = parseManifest(world.service.manifest, ID).capabilities;
    // The read is a table a unit: shown to a person without a model it is rows under Swedish labels, and the model is
    // given the same rows with the advice beside them. The advice names each propose by the title the model sees.
    const read = declared.find(c => c.name === 'servicedesk.toActOn')!;
    expect(read.view).toMatchObject({
      kind: 'table',
      title: 'name',
      open: { capability: 'servicedesk.attention', params: { unit: 'unit' } },
      fields: [
        { key: 'name', label: 'Enhet' },
        { key: 'left', label: 'Har slutat' },
        { key: 'moved', label: 'Har bytt enhet' },
        { key: 'count', label: 'Tjänster' },
        { key: 'cost', label: 'Pris per år' },
      ],
    });
    const reading = JSON.stringify(modelReading(read.view, read.title, told));
    expect(reading).toContain('Har bytt enhet');
    expect(reading).toContain('förbered ett ärende med verktyget');
    expect(reading).not.toMatch(NAMES_OR_KEYS);
    for (const name of ['servicedesk.prepareMove', 'servicedesk.prepareEnd'])
      expect(told.advice).toContain(`"${declared.find(c => c.name === name)!.title}"`);
    // What a refusal of a propose means is in its description, since the model is never told the connector's words.
    for (const name of ['servicedesk.prepareMove', 'servicedesk.prepareEnd'])
      expect(declared.find(c => c.name === name)!.description).toMatch(/Nekas när .*: läs då råden i läsningen/);
    expect(declared.filter(c => /toActOn|prepare/.test(c.name)).map(c => [c.name, c.kind, c.model])).toEqual([
      ['servicedesk.toActOn', 'read', true],
      ['servicedesk.prepareMove', 'propose', true],
      ['servicedesk.prepareEnd', 'propose', true],
    ]);
    expect(declared.filter(c => c.kind === 'execute' && c.model)).toEqual([]);
    // Only a manager is told anything.
    await expect(assistant(world, anna, 'toActOn')).rejects.toThrow();
    // Nobody the desk has elsewhere: the manager is told where she asks for the move herself, and a dry run says so.
    const none = await assistant<Told>(stack({ pob: left(), orders: 'dry' }), hillevi, 'toActOn');
    expect(none).toMatchObject({ left: 1, moved: 0 });
    expect(none.advice).toContain('IT-servicedesken har ingen av enheternas personer på en annan enhet.');
    expect(none.advice).toContain('Åtgärder, Begär byte av kostnadsställe');
    expect(none.advice.endsWith('Provläge: inget skickas till IT-servicedesken.')).toBe(true);
    // What is ordered is no longer counted.
    await world.order(hillevi, 'moveServices', await rowOf(world, 'Maria Sund'), 'op-told');
    expect(await assistant<Told>(world, hillevi, 'toActOn')).toMatchObject({ left: 1, moved: 0 });
  });

  test('asked by the assistant, the move is one work item about every unit of the manager’s, nobody ticked, and the order finds each person’s unit', async () => {
    const PRESCHOOL = '90010200';
    const data = withOrganisationsData();
    // Maria has moved from the school to the preschool, and Anna the other way: each has something left behind.
    const pob = madeUpPob({
      ...data,
      agreements: [
        ...data.agreements,
        agreement('700901', 'c-anna', 'Läsplatta', '1500,00', { Account: ref(`${PRESCHOOL}        511000`) }),
      ],
    });
    const both = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' as const },
        { unitId: 'unit-forskola', unitLabel: 'Förskolan Björken', role: 'manager' as const },
      ],
    };
    const world = stack({
      pob,
      unitAccounts: { 'unit-skola': [COST_CENTRE], 'unit-forskola': [PRESCHOOL] },
      unitOrganisations: { 'unit-skola': ['840'], 'unit-forskola': ['912'] },
      orders: 'send',
      api: { order: caseFields },
    });
    const draft = await assistant<Prepared>(world, both, 'prepareMove');
    expect(draft).toMatchObject({
      topic: 'servicedesk:move',
      area: 'it-costs',
      title: 'Begär byte av kostnadsställe för IT-tjänster',
      summary:
        '2 personer som IT-servicedesken har på en annan enhet har 3 tjänster kvar på dina enheter. De kostar 7 080 kr per år. Inget är skickat. Välj dem som inte längre hör till enheten och begär byte av kostnadsställe.',
      reason: 'Du bad om att byta kostnadsställe för IT-tjänster',
      actions: [
        { capability: 'servicedesk.moveSelected', kind: 'execute', role: 'primary', usesItems: true, input: {} },
        { capability: 'servicedesk.attention', kind: 'read', role: 'secondary', input: {} },
      ],
      subjects: [
        { entity: 'unit', key: 'unit-skola' },
        { entity: 'unit', key: 'unit-forskola' },
      ],
    });
    // It is the person's own request, not something the scan saw: it has no occurrence.
    expect(draft.occurrences).toBeUndefined();
    expect(draft.items.map(i => [i.label, i.detail, i.selectable, i.selected])).toEqual([
      ['Hör till Förskolan Björken', 'På Skolan, 2 tjänster, 5 580 kr per år', true, false],
      ['Hör till Skolan', 'På Förskolan Björken, 1 tjänst, 1 500 kr per år', true, false],
    ]);
    const { items: _rows, ...text } = draft;
    expect(JSON.stringify(text)).not.toMatch(NAMES_OR_KEYS);
    // The card names no unit, so the order finds each person's unit by the row's word.
    const refs = draft.items.map(i => i.ref);
    expect((await world.effect(both, 'moveSelected', { refs })).rows[0]!.label).toBe(
      'Byte av kostnadsställe begärs för 3 tjänster, för 2 personer',
    );
    const receipt = await world.order(both, 'moveSelected', { refs }, 'op-units');
    expect(receipt.rows.map(r => [r.ref, r.outcome]).sort()).toEqual(refs.map(r => [r, 'done']).sort());
    const tablet = memoOf(pob.cases.find(c => c.Data.Description === 'Byte av kostnadsställe Läsplatta')!);
    expect(tablet).toContain('Enhet: Förskolan Björken');
    expect(tablet).toContain(`Nuvarande kostnadsställe: ${PRESCHOOL}`);
    expect(tablet).toContain('Personens organisation enligt POB: 840 Skolan');
    expect(memoOf(pob.cases.find(c => c.Data.Description === 'Byte av kostnadsställe Stor skärm')!)).toContain(
      'Enhet: Skolan',
    );
    // Nothing is left to move, so there is nothing to prepare, and the assistant is told so.
    await expect(assistant(world, both, 'prepareMove')).rejects.toThrow(
      'IT-servicedesken har ingen av enheternas personer på en annan enhet.',
    );
    expect(await assistant<Told>(world, both, 'toActOn')).toMatchObject({ moved: 0 });
  });

  /**
   * A manager of the school and the preschool, where Maria has moved from the school to the preschool and Anna the
   * other way, so each unit has someone the desk has elsewhere, and Gunnar has left the school. `down` takes the
   * preschool's cost centre away: POB answers no for it.
   */
  const acrossUnits = (options: { unitListLimit?: number } = {}) => {
    const PRESCHOOL = '90010200';
    const data = withOrganisationsData();
    const pob = madeUpPob({
      ...data,
      agreements: [
        ...data.agreements,
        agreement('700901', 'c-anna', 'Läsplatta', '1500,00', { Account: ref(`${PRESCHOOL}        511000`) }),
      ],
    });
    const state = { down: false, clock: at };
    const world = stack({
      pob: {
        ...pob,
        fetch: (input: string, init?: RequestInit) =>
          state.down && input.includes(`Account.Id=${PRESCHOOL}`)
            ? Promise.resolve(new Response('no', { status: 500 }))
            : pob.fetch(input, init),
      },
      unitAccounts: { 'unit-skola': [COST_CENTRE], 'unit-forskola': [PRESCHOOL] },
      unitOrganisations: { 'unit-skola': ['840'], 'unit-forskola': ['912'] },
      orders: 'send',
      api: { order: caseFields, ...options },
      now: () => state.clock,
    });
    const both = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' as const },
        { unitId: 'unit-forskola', unitLabel: 'Förskolan Björken', role: 'manager' as const },
      ],
    };
    return { world, pob, both, state };
  };
  const NOT_ALL_READ = 'Alla enheter har inte hunnit läsas än, så det kan finnas fler.';

  test('a unit that cannot be read takes nothing from what the assistant is told about the others, or from an order for someone on them', async () => {
    const { world, both, state, pob } = acrossUnits();
    state.down = true;
    // The school is answered, and the answer says it is not all. One who has left is then not known to be the only
    // one, so the assistant is sent to the card and prepares no ending.
    const told = await assistant<Told>(world, both, 'toActOn');
    expect(told.rows.map(r => [r.name, r.left, r.moved])).toEqual([['Skolan', 1, 1]]);
    expect(told.advice).toContain(NOT_ALL_READ);
    expect(told.advice).toContain('En person har slutat och har ett eget ärende i Att göra under IT-kostnader');
    await expect(assistant(world, both, 'prepareEnd')).rejects.toThrow(UNAVAILABLE);
    // The move is prepared with those who were read, and the work item says more may be missing.
    const token = as('hillevi', { exp: at / 1000 + 3 * 3600 });
    const draft = await world.registry.run<Prepared & { summary: string }>(both, 'servicedesk.prepareMove', {}, token);
    expect(draft.items.map(i => i.label)).toEqual(['Hör till Förskolan Björken']);
    expect(draft.summary).toContain(
      'Alla enheter kunde inte läsas, så fler kan saknas: be assistenten igen om en stund.',
    );
    // An order for the person on the school reads the school alone, and goes through.
    const refs = draft.items.map(i => i.ref);
    const receipt = await world.order(both, 'moveSelected', { refs }, 'op-one-unit');
    expect(receipt.rows.map(r => r.outcome)).toEqual(['done']);
    expect(pob.cases).toHaveLength(2);
    // A row nobody was found for may be the unread unit's: that is an outage, never "not current".
    await expect(
      world.effect(both, 'moveSelected', { refs: ['holder:servicedesk:' + '0'.repeat(24)] }),
    ).rejects.toThrow(UNAVAILABLE);
    // With nobody found and a unit unread there is nothing to prepare, and that is an outage too, not a refusal.
    await expect(world.registry.run(both, 'servicedesk.prepareMove', {}, token)).rejects.toThrow(UNAVAILABLE);
    // Read again, both units are answered.
    state.down = false;
    const whole = await world.registry.run<Told>(both, 'servicedesk.toActOn', {}, token);
    expect(whole.rows.map(r => [r.name, r.left, r.moved])).toEqual([
      ['Skolan', 1, 0],
      ['Förskolan Björken', 0, 1],
    ]);
    expect(whole.advice).not.toContain(NOT_ALL_READ);
    // What the scan has kept of a unit stands in for it when it cannot be read: the scan read both, the page's own
    // read of the preschool is too old six minutes later, and POB says no again.
    await cards(world, both, token);
    state.clock = at + 6 * 60_000;
    state.down = true;
    const kept = await world.registry.run<Told>(both, 'servicedesk.toActOn', {}, token);
    expect(kept.rows.map(r => r.name)).toEqual(['Skolan', 'Förskolan Björken']);
    expect(kept.advice).not.toContain(NOT_ALL_READ);
  });

  test('a unit whose list may be cut, or without a cost centre, is left out and said, never an error the assistant is told to correct', async () => {
    // The school has more services than are read at once; the preschool has one.
    const { world, both } = acrossUnits({ unitListLimit: 2 });
    const told = await assistant<Told>(world, both, 'toActOn');
    expect(told.rows.map(r => [r.name, r.moved])).toEqual([['Förskolan Björken', 1]]);
    expect(told.advice).toContain('En enhet har fler tjänster än som kan läsas här och är inte medräknad.');
    const draft = await assistant<Prepared & { summary: string }>(world, both, 'prepareMove');
    expect(draft.items.map(i => i.label)).toEqual(['Hör till Skolan']);
    expect(draft.summary).toContain('Alla enheter kunde inte läsas, så fler kan saknas');
    // No unit of the manager's has a cost centre: nothing can be read, and the answer says that.
    const lone = stack({
      pob: withOrganisations(),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    const none = await assistant<Told>(lone, { ...hillevi, unitId: 'unit-omsorg' }, 'toActOn');
    expect(none).toMatchObject({ rows: [], left: 0, moved: 0 });
    expect(none.advice).toContain('Inga kostnadsställen är inställda för chefens enheter');
  });

  test('a person ordered for from a unit’s own card is said on the assistant’s work item before the manager decides, and is gone when it is prepared again', async () => {
    const { world, both, pob } = acrossUnits();
    const draft = await assistant<Prepared>(world, both, 'prepareMove');
    const maria = draft.items.find(i => i.label === 'Hör till Förskolan Björken')!.ref;
    const anna = draft.items.find(i => i.label === 'Hör till Skolan')!.ref;
    // Ordered from the school's own card, which names its unit.
    await world.order(both, 'moveSelected', { unit: 'unit-skola', refs: [maria] }, 'op-unit-card');
    expect(pob.cases).toHaveLength(2);
    // The work item prepared before still has her row. Ticked with another, the dialog says she is not current and
    // the order is for the other alone; ticked alone, nothing is ordered.
    const effect = await world.effect(both, 'moveSelected', { refs: [maria, anna] });
    expect(effect.rows.map(r => r.label)).toEqual([
      'Byte av kostnadsställe begärs för 1 tjänst, för en person',
      'En av de valda är inte längre aktuell',
    ]);
    await expect(world.order(both, 'moveSelected', { refs: [maria] }, 'op-stale')).rejects.toThrow(
      'Ingen av de valda har tjänster kvar att begära byte för.',
    );
    expect(pob.cases).toHaveLength(2);
    // Asked for again, the work item is as the desk has it now; Clew brings the open one up to date with it.
    expect((await assistant<Prepared>(world, both, 'prepareMove')).items.map(i => i.ref)).toEqual([anna]);
  });

  test('asked by the assistant, ending is the work item of the one person who has left; with several or none there is nothing to prepare', async () => {
    const world = stack({
      pob: withOrganisations(),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const draft = await assistant<Prepared>(world, hillevi, 'prepareEnd');
    expect(draft).toMatchObject({
      topic: `servicedesk:end:${gunnar.holder.split(':').pop()}`,
      area: 'it-costs',
      title: 'Säg upp IT-tjänster',
      summary:
        'En person som har slutat har 1 tjänst kvar på Enheten. Den kostar 948,5 kr per år. Inget är skickat: fyll i var utrustningen hämtas och skicka.',
      reason: 'Du bad om att säga upp IT-tjänster',
      items: [{ label: 'Mobilabonnemang Fast 5 GB', selectable: false }],
      actions: [
        { capability: 'servicedesk.endServices', kind: 'execute', role: 'primary', input: gunnar },
        { capability: 'servicedesk.holder', kind: 'read', role: 'secondary', input: gunnar },
      ],
    });
    expect(draft.occurrences).toBeUndefined();
    expect(JSON.stringify(draft)).not.toMatch(/Gunnar|Holm/);
    // Once it is ordered nobody is left, and there is nothing to prepare.
    await world.order(hillevi, 'endServices', { ...gunnar, ...fetched }, 'op-ended');
    await expect(assistant(world, hillevi, 'prepareEnd')).rejects.toThrow(
      'Ingen som har slutat har tjänster kvar på enheterna.',
    );
    // Two who have left: the assistant is told nothing that could pick one, so it prepares none and says where they are.
    const data = withOrganisationsData();
    const two = stack({
      pob: madeUpPob({
        ...data,
        customers: data.customers.map(c =>
          c.Data.Id === 'c-noorg' ? customer('c-noorg', 'KOMMUN\\nils', { 'Virtual.IsLogicallyDeleted': '1' }) : c,
        ),
      }),
      unitOrganisations: school,
      orders: 'send',
      api: { order: caseFields },
    });
    await expect(assistant(two, hillevi, 'prepareEnd')).rejects.toThrow(
      'Flera personer har slutat: var och en har ett eget ärende i Att göra.',
    );
    expect((await assistant<Told>(two, hillevi, 'toActOn')).advice).toContain(
      '2 personer har slutat. Varje person har ett eget ärende i Att göra under IT-kostnader, med knappen Säg upp tjänsterna.',
    );
    // Neither is a manager's alone to ask for by accident: an employee prepares nothing.
    await expect(assistant(world, anna, 'prepareEnd')).rejects.toThrow();
    await expect(assistant(world, anna, 'prepareMove')).rejects.toThrow();
  });

  /** A capability called as Hillevi with a token that outlives a clock the test moves. */
  const asHillevi = (world: ReturnType<typeof stack>, name: string, input: unknown, operationId?: string) =>
    world.registry.run<{ found?: boolean; headline?: string; ordered?: string; rows?: Record<string, unknown>[] }>(
      hillevi,
      'servicedesk.' + name,
      input,
      { ...as('hillevi', { exp: at / 1000 + 3 * 3600 }), ...(operationId ? { operationId } : {}) },
    );
  const lostAnswer = () => Object.assign(new Error('timed out'), { name: 'TimeoutError' });

  test('a case POB made without answering is not called failed: the order is not known until the desk is read back', async () => {
    const pob = left();
    let clock = at;
    // POB makes the second case, and its answer is lost on the way.
    let puts = 0;
    const lossy = {
      ...pob,
      fetch: async (input: string, init?: RequestInit) => {
        const answer = await pob.fetch(input, init);
        if (init?.method === 'PUT' && ++puts === 2) throw lostAnswer();
        return answer;
      },
    };
    const world = stack({ pob: lossy, orders: 'send', api: { order: caseFields }, now: () => clock });
    const anna = await rowOf(world, 'Anna Lindqvist');
    await expect(asHillevi(world, 'moveServices', anna, 'op-lost')).rejects.toThrow(UNAVAILABLE);
    expect(pob.cases).toHaveLength(2);
    // What was made is remembered at once; the other is not said to be ordered, and not said to have failed.
    expect((await asHillevi(world, 'holder', anna)).ordered).toBe(
      '1 av 2: Byte av kostnadsställe 2026-11-27, ärende 5001',
    );
    // POB is left alone a while after a call it did not answer: nothing is known yet.
    await expect(asHillevi(world, 'lookup', { operationId: 'op-lost' })).rejects.toThrow(UNAVAILABLE);
    clock = at + 30_000;
    expect(await asHillevi(world, 'lookup', { operationId: 'op-lost' })).toMatchObject({
      found: true,
      result: {
        headline: 'Beställt hos IT-servicedesken, 2 ärenden.',
        rows: [
          { label: 'Bärbar dator', outcome: 'done', detail: 'byte av kostnadsställe begärt, ärende 5001' },
          { label: 'Mobilabonnemang Fast 5 GB', outcome: 'done', detail: 'byte av kostnadsställe begärt, ärende 5002' },
        ],
      },
    });
    // Both are ordered now, so neither is ordered again.
    await expect(asHillevi(world, 'moveServices', anna, 'op-again')).rejects.toThrow(
      'Alla tjänsterna är redan beställda hos IT-servicedesken.',
    );
    expect(pob.cases).toHaveLength(2);
  });

  test('a case sent without an answer that POB did not make is called failed only when the desk has had time to file it', async () => {
    const pob = left();
    let clock = at;
    let puts = 0;
    const lossy = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        init?.method === 'PUT' && ++puts === 2 ? Promise.reject(lostAnswer()) : pob.fetch(input, init),
    };
    const world = stack({ pob: lossy, orders: 'send', api: { order: caseFields }, now: () => clock });
    const anna = await rowOf(world, 'Anna Lindqvist');
    await expect(asHillevi(world, 'moveServices', anna, 'op-lost')).rejects.toThrow(UNAVAILABLE);
    expect(pob.cases).toHaveLength(1);
    // Soon after, the desk has one case: the other may still be on its way in, and is not known.
    clock = at + 30_000;
    expect(await asHillevi(world, 'lookup', { operationId: 'op-lost' })).toMatchObject({
      found: true,
      result: {
        headline: '1 av 2 tjänster är beställda hos IT-servicedesken. Resten är inte bekräftade än.',
        rows: [
          { outcome: 'done', detail: 'byte av kostnadsställe begärt, ärende 5001' },
          { outcome: 'unknown', detail: 'inte bekräftad än' },
        ],
      },
    });
    // Later it is not there: not ordered, and ordered again as one more case.
    clock = at + 180_000;
    expect(await asHillevi(world, 'lookup', { operationId: 'op-lost' })).toMatchObject({
      found: true,
      result: {
        headline: '1 av 2 tjänster är beställda hos IT-servicedesken. Beställ de övriga igen.',
        rows: [{ outcome: 'done' }, { outcome: 'failed', detail: 'inte beställd, försök igen' }],
      },
    });
    expect((await asHillevi(world, 'moveServices', anna, 'op-rest')).rows).toMatchObject([
      { label: 'Mobilabonnemang Fast 5 GB', outcome: 'done' },
    ]);
    expect(pob.cases).toHaveLength(2);
  });

  test('an order that takes longer than Clew waits is answered as not known, goes on, and is read back with its receipt', async () => {
    const pob = left();
    const gate = Promise.withResolvers<void>();
    const slow = {
      ...pob,
      fetch: async (input: string, init?: RequestInit) => {
        if (init?.method === 'PUT') await gate.promise;
        return pob.fetch(input, init);
      },
    };
    const world = stack({
      pob: slow,
      orders: 'send',
      api: { order: caseFields },
      connector: { orderAnswerMs: 20 },
    });
    const anna = await rowOf(world, 'Anna Lindqvist');
    const lookup = () => world.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-slow' }, as('hillevi'));
    try {
      await expect(world.order(hillevi, 'moveServices', anna, 'op-slow')).rejects.toThrow(UNAVAILABLE);
      expect(pob.cases).toEqual([]);
      // While the cases are being made the read-back does not know, and the same decision sent again makes nothing more.
      await expect(lookup()).rejects.toThrow(UNAVAILABLE);
      await expect(world.order(hillevi, 'moveServices', anna, 'op-slow')).rejects.toThrow(UNAVAILABLE);
    } finally {
      gate.resolve();
    }
    await new Promise(resolve => setTimeout(resolve, 30));
    expect(pob.cases).toHaveLength(2);
    const read = (await lookup()) as { found: boolean; result: { headline: string; rows: Record<string, unknown>[] } };
    expect(read).toMatchObject({ found: true, result: { headline: 'Beställt hos IT-servicedesken, 2 ärenden.' } });
    expect(await world.order(hillevi, 'moveServices', anna, 'op-slow')).toEqual(read.result);
    expect(pob.cases).toHaveLength(2);
  });

  test('the cases are made in as many lanes as POB is sent calls in', async () => {
    const pob = left();
    let open = 0;
    let most = 0;
    const counting = {
      ...pob,
      fetch: async (input: string, init?: RequestInit) => {
        if (init?.method !== 'PUT') return pob.fetch(input, init);
        most = Math.max(most, ++open);
        await new Promise(resolve => setTimeout(resolve, 10));
        open--;
        return pob.fetch(input, init);
      },
    };
    const world = stack({ pob: counting, orders: 'send', api: { order: caseFields, inFlight: 2 } });
    const receipt = await world.order(hillevi, 'moveServices', await rowOf(world, 'Anna Lindqvist'), 'op-lanes');
    expect(most).toBe(2);
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, 2 ärenden.');
    expect(receipt.rows.map(r => r.outcome)).toEqual(['done', 'done']);
    expect(new Set(receipt.rows.map(r => r.detail)).size).toBe(2);
  });

  test('one order takes at most twenty services, says what is left, and the next order takes the rest', async () => {
    const pob = madeUpPob({
      agreements: Array.from({ length: 22 }, (_, i) =>
        agreement(String(710001 + i), 'c-anna', `Skärm ${String(i + 1).padStart(2, '0')}`, '600,00'),
      ),
    });
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const anna = await rowOf(world, 'Anna Lindqvist');
    const rows = (await world.effect(hillevi, 'moveServices', anna)).rows;
    expect(rows.slice(0, 3)).toEqual([
      expect.objectContaining({ label: 'Byte av kostnadsställe begärs för 20 tjänster' }),
      expect.objectContaining({ label: '20 ärenden skapas hos IT-servicedesken' }),
      {
        label: 'Högst 20 tjänster beställs åt gången',
        detail: '2 tjänster står kvar att beställa efter den här beställningen',
      },
    ]);
    const first = await world.order(hillevi, 'moveServices', anna, 'op-many');
    expect(first.headline).toBe(
      'Beställt hos IT-servicedesken, 20 ärenden. 2 tjänster står kvar att beställa efter den här beställningen.',
    );
    expect(first.rows).toHaveLength(20);
    expect(pob.cases).toHaveLength(20);
    const rest = await world.order(hillevi, 'moveServices', anna, 'op-rest');
    expect(rest.headline).toBe('Beställt hos IT-servicedesken, 2 ärenden.');
    expect(pob.cases).toHaveLength(22);
    expect(new Set(pob.cases.map(c => String(c.Data.ExternalRef).split('-').pop())).size).toBe(22);
  });

  test('ending asks where the equipment is and whom to contact: the manager, or the one she names', async () => {
    const pob = left();
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    // Without a place Clew does not send the order at all: the input asks for it.
    await expect(world.order(hillevi, 'endServices', gunnar, 'op-0')).rejects.toThrow('Ogiltig förfrågan');
    // Clew has no number for her, and the desk fetches the equipment from someone it can reach.
    await expect(
      world.order(hillevi, 'endServices', { ...gunnar, place: 'Skolan, expeditionen' }, 'op-1'),
    ).rejects.toThrow('Telefonnummer: fyll i ett nummer som IT-servicedesken når kontaktpersonen på.');
    // Her own number and address from Clew's directory are filled in for her, and for nobody she names instead.
    const known = { ...hillevi, phone: '060-11 11 11', email: 'hillevi@kommun.test' };
    await expect(
      world.order(known, 'endServices', { ...gunnar, place: 'Skolan', contactName: 'Vaktmästare Olle' }, 'op-2'),
    ).rejects.toThrow('Telefonnummer: fyll i ett nummer som IT-servicedesken når kontaktpersonen på.');
    expect(pob.cases).toEqual([]);
    const input = {
      ...gunnar,
      place: 'Skolan',
      contactName: 'Vaktmästare Olle',
      contactPhone: '060-22 22 22',
      note: 'Telefonen ligger i kassaskåpet.',
    };
    expect((await world.effect(known, 'endServices', input)).rows[1]).toEqual({
      label: 'Utrustningen hämtas på Skolan',
      detail: 'IT-servicedesken kontaktar Vaktmästare Olle, 060-22 22 22',
    });
    await world.order(known, 'endServices', input, 'op-3');
    const text = (pob.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } }).Memo.Problem.Memo;
    expect(text.split('\n').slice(-6)).toEqual([
      'KONTAKTUPPGIFTER VID UPPHÄMTNING',
      'För- och efternamn: Vaktmästare Olle',
      'Mobilnummer/Telefonnummer: 060-22 22 22',
      '',
      'Ytterligare information:',
      'Telefonen ligger i kassaskåpet.',
    ]);
    expect(text).not.toContain('hillevi@kommun.test');
    expect(text).not.toContain('060-11 11 11');
    // Left to herself she is the contact, with what Clew's directory has for her.
    const own = stack({ pob: left(), orders: 'dry' });
    expect(
      (await own.effect(known, 'endServices', { ...(await rowOf(own, 'Gunnar Holm')), place: 'Skolan' })).rows[1],
    ).toMatchObject({ detail: 'IT-servicedesken kontaktar Hillevi Berg, 060-11 11 11, hillevi@kommun.test' });
  });

  test('the place is one of the desk’s where it is searched: the case refers to it and says its address', async () => {
    const withPlaces = () =>
      madeUpPob({
        customers: [...CUSTOMERS, customer('c-gone', 'KOMMUN\\gunnar', { 'Virtual.IsLogicallyDeleted': '1' })],
        agreements: [agreement('700601', 'c-gone', 'Mobilabonnemang Fast 5 GB', '948,50')],
        locations: [
          {
            Type: 'Location',
            Data: { Id: 'Skolan', Description: '', Addr1: 'Skolgatan 1', Addr2: '851 85 Sundsvall' },
          },
        ],
      });
    const over = (pob: ReturnType<typeof madeUpPob>) =>
      stack({ pob, orders: 'send', places: true, api: { order: { ...caseFields, placeField: 'Contact.Location' } } });
    const pob = withPlaces();
    const world = over(pob);
    // The place is searched as a fault report's is, though this desk takes no fault reports.
    const declared = parseManifest(world.service.manifest, ID).capabilities;
    expect(declared.map(c => c.name)).toContain('servicedesk.places');
    expect(declared.find(c => c.name === 'servicedesk.endServices')!.asks).toEqual([
      {
        kind: 'text',
        property: 'place',
        label: 'Var finns utrustningen?',
        required: true,
        search: 'servicedesk.places',
      },
      { kind: 'text', property: 'contactName', label: 'Kontaktperson vid hämtning, om inte du', required: false },
      { kind: 'text', property: 'contactPhone', label: 'Telefonnummer till kontaktpersonen', required: false },
      { kind: 'text', property: 'contactEmail', label: 'E-postadress till kontaktpersonen', required: false },
      { kind: 'long-text', property: 'note', label: 'Ytterligare information', required: false },
    ]);
    // A desk whose places are not searched asks for the place as a line of text.
    expect(
      parseManifest(stack({ orders: 'dry' }).service.manifest, ID).capabilities.find(
        c => c.name === 'servicedesk.endServices',
      )!.asks![0],
    ).toEqual({ kind: 'text', property: 'place', label: 'Var finns utrustningen?', required: true });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    await world.order(hillevi, 'endServices', { ...gunnar, place: 'Skolan', contactPhone: '060-12 34 56' }, 'op-1');
    const filed = pob.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } };
    expect(filed.Data).toMatchObject({ 'Contact.Location': 'Skolan' });
    expect(filed.Memo.Problem.Memo).toContain(
      'UPPGIFTER INFÖR INHÄMTNING\nPlats: Skolan\nGatuadress: Skolgatan 1\nPostnummer: 851 85\nPostort: Sundsvall',
    );
    // A place that is none of the desk's is in the text alone.
    const elsewhere = withPlaces();
    await over(elsewhere).order(
      hillevi,
      'endServices',
      { ...gunnar, place: 'Hemma hos Gunnar', contactPhone: '060-12 34 56' },
      'op-2',
    );
    const loose = elsewhere.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } };
    expect(loose.Data).not.toHaveProperty('Contact.Location');
    expect(loose.Memo.Problem.Memo).toContain('UPPGIFTER INFÖR INHÄMTNING\nPlats: Hemma hos Gunnar\n\nKONTAKT');
  });

  test('a POB that does not take the order leaves nothing ordered', async () => {
    const pob = left();
    // POB answers every read and refuses to make a case.
    const refusing = {
      ...pob,
      fetch: (input: string, init?: RequestInit) =>
        init?.method === 'PUT' ? Promise.resolve(new Response('no', { status: 500 })) : pob.fetch(input, init),
    };
    const world = stack({ pob: refusing, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const ending = { ...gunnar, ...fetched };
    await expect(world.order(hillevi, 'endServices', ending, 'op-x')).rejects.toThrow(UNAVAILABLE);
    expect((await world.holder(hillevi, gunnar)).ordered).toBeUndefined();
    expect(pob.cases).toEqual([]);
    // The same decision once POB takes it: one case, under the same reference.
    const mended = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect((await mended.order(hillevi, 'endServices', ending, 'op-x')).headline).toBe(
      'Beställt hos IT-servicedesken, ärende 5001.',
    );
  });
});

describe('"IT-kostnader" narrowed to a type of service, and a service opened from its row (D166)', () => {
  /** The school as on the page above: two laptops (Anna's and Hillevi's), Anna's phone, a screen with nobody on it. */
  const school = () =>
    madeUpPob({
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
        agreement('700401', '', 'Standardskärm', '600,00'),
      ],
    });
  type ServicePage = Page & { kind?: string; unitName?: string; account?: string; kinds?: unknown };
  const service = (world: ReturnType<typeof stack>, input: Record<string, unknown>) =>
    world.registry.run<ServicePage>(hillevi, 'servicedesk.service', input, as('hillevi'));
  /** What a row of "IT-kostnader" opens, as the page reads it from the declaration: the read and its input. */
  const opened = (world: ReturnType<typeof stack>, row: Record<string, unknown>) => {
    const view = parseManifest(world.service.manifest, ID).capabilities.find(c => c.name === 'servicedesk.costs')!
      .view as Extract<View, { kind: 'record' }>;
    return openRef(view.items!.open!, row, 'IT-servicedesken');
  };

  test('one type chosen: its services alone, in the figures, the bars and the rows, and the types stay to choose', async () => {
    const world = stack({ pob: school() });
    const page = await world.registry.run<Page & { kinds: unknown[] }>(
      hillevi,
      'servicedesk.costs',
      { kind: 'Mobil som tjänst, fasta kostnader' },
      as('hillevi'),
    );
    expect(figures(page)).toMatchObject({ cost: 948.5, count: 1 });
    expect(page.rows.map(r => r.model)).toEqual(['Mobilabonnemang Fast 5 GB']);
    expect(page.series?.categories).toEqual(['Mobil som tjänst, fasta kostnader (1)']);
    expect(page.kinds).toHaveLength(2);
    // A type the units have none of is still a choice, with none, so the page says what it is narrowed to.
    const none = await world.registry.run<Page & { kinds: { value: string; label: string }[] }>(
      hillevi,
      'servicedesk.costs',
      { kind: 'Skrivare' },
      as('hillevi'),
    );
    expect([none.rows, figures(none).count]).toEqual([[], 0]);
    expect(none.kinds.find(k => k.value === 'Skrivare')).toEqual({ value: 'Skrivare', label: 'Skrivare (0)' });
  });

  test('a row opens the service: how many, whom each is registered to, and those registered to nobody', async () => {
    const world = stack({ pob: school() });
    const rows = (await world.costs(hillevi)).rows;
    const laptops = opened(
      world,
      rows.find(r => r.model === 'Bärbar dator')!,
    )!;
    expect(laptops).toEqual({
      capability: 'servicedesk.service',
      title: 'IT-tjänst',
      input: { unit: 'unit-skola', account: COST_CENTRE, service: 'Bärbar dator' },
      source: 'IT-servicedesken',
    });
    // The sum names no unit and opens nothing.
    expect(
      opened(
        world,
        rows.find(r => r.model === 'Summa')!,
      ),
    ).toBeUndefined();

    const page = await service(world, laptops.input);
    expect([page.title, page.kind, page.unitName, page.account]).toEqual([
      'Bärbar dator',
      'Datorarbetsplatser, medarbetare',
      'Enheten',
      COST_CENTRE,
    ]);
    expect(figures(page)).toEqual({ month: 730, cost: 8760, count: 2, nobody: 0 });
    // A row each, by the name the desk has; the name leads to the person in Clew, and the row opens their services on
    // the unit by the same word "per person" carries.
    expect(page.rows.map(({ ref: _ref, holder, ...row }) => ({ ...row, holder: typeof holder })) as unknown).toEqual([
      {
        name: 'Anna Lindqvist',
        person: 'anna',
        unit: 'unit-skola',
        // The computer's name, its model and its serial number, as POB has them on the item and a person's list of
        // services shows them, never POB's own id for the item.
        designation: 'PC412345',
        article: 'Bärbar 14 tum',
        serial: 'SN412345',
        since: '2025-03-01',
        cost: 4380,
        holder: 'string',
      },
      {
        name: 'Hillevi Berg',
        person: 'hillevi',
        unit: 'unit-skola',
        since: '2025-03-01',
        cost: 4380,
        holder: 'string',
      },
    ]);
    const anna = page.rows[0]!;
    const theirs = await world.holder(hillevi, { unit: anna.unit, holder: anna.holder });
    expect(theirs.person).toBe('Anna Lindqvist');
  });

  test('a service registered to nobody says so, and its figure leads to those alone', async () => {
    const world = stack({ pob: school() });
    const input = { unit: 'unit-skola', account: COST_CENTRE, service: 'Standardskärm' };
    const page = await service(world, input);
    expect(figures(page)).toMatchObject({ count: 1, nobody: 1 });
    const nobody = page.metrics.find(m => m.id === 'nobody') as unknown as { opens?: { input: unknown } };
    expect(nobody.opens?.input).toEqual({ ...input, who: 'nobody' });
    // Registered to nobody: no person to lead to and no services of theirs to open.
    expect(page.rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { name: 'Utan registrerad person', since: '2025-03-01', cost: 600 },
    ]);
    expect((await service(world, { ...input, who: 'person' })).rows).toEqual([]);
    expect((await service(world, { ...input, who: 'nobody' })).rows).toHaveLength(1);
  });

  test('an agreement for several is counted and priced for all of them, and its row says how many', async () => {
    // POB writes the price of one and how many the agreement is for: sixteen screens at 600 a year are 9 600 a year.
    const world = stack({
      pob: madeUpPob({
        agreements: [
          ...AGREEMENTS.filter(a => ['700101', '700102', '700201'].includes(String(a.Data.Id))),
          agreement('700401', '', 'Standardskärm', '600,00', { Quantity: '16,00' }),
        ],
      }),
    });
    const costs = await world.costs(hillevi);
    expect(costs.rows.find(r => r.model === 'Standardskärm')).toMatchObject({ count: 16, unassigned: 16 });
    expect(figures(costs)).toMatchObject({ count: 19, cost: 8760 + 948.5 + 9600 });
    const page = await service(world, { unit: 'unit-skola', account: COST_CENTRE, service: 'Standardskärm' });
    expect(figures(page)).toMatchObject({ cost: 9600, count: 16, nobody: 16 });
    expect(page.rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { name: 'Utan registrerad person', since: '2025-03-01', quantity: 16, cost: 9600 },
    ]);

    // How many that is not a whole number from one up cannot be read, and the page is an outage, never a guess.
    for (const Quantity of ['1,5', '0,00', 'många']) {
      const broken = stack({
        pob: madeUpPob({ agreements: [agreement('700401', '', 'Standardskärm', '600,00', { Quantity })] }),
      });
      await expect(broken.costs(hillevi)).rejects.toThrow();
    }
  });

  test('a service, a cost centre or a unit the manager does not have is not found', async () => {
    const world = stack({ pob: school() });
    const input = { unit: 'unit-skola', account: COST_CENTRE, service: 'Bärbar dator' };
    await expect(service(world, { ...input, service: 'Stor skärm' })).rejects.toThrow();
    await expect(service(world, { ...input, account: '90019999' })).rejects.toThrow();
    await expect(service(world, { ...input, unit: 'unit-omsorg' })).rejects.toThrow();
    await expect(world.registry.run(anna, 'servicedesk.service', input, as('anna'))).rejects.toThrow();
  });
});

describe('a page of costs narrowed to one cost centre, chosen on the page (D156)', () => {
  const OTHER = '90010200';
  /** The school with two cost centres: the phone is on the second. */
  const twoCentres = () =>
    madeUpPob({
      agreements: [
        ...AGREEMENTS.filter(a => ['700101', '700201'].includes(String(a.Data.Id))),
        agreement('700102', 'c-anna', 'Mobilabonnemang Fast 5 GB', '948,50', {
          Account: ref(`${OTHER}        511000 1234`),
        }),
      ],
    });
  const both = { 'unit-skola': [COST_CENTRE, OTHER] };
  const narrowed = (world: ReturnType<typeof stack>, input: Record<string, unknown>) =>
    world.registry.run<Page & { choices: { value: string; label: string }[] }>(
      hillevi,
      'servicedesk.costs',
      input,
      as('hillevi'),
    );

  test('the answer carries the cost centres to choose between, and the manifest binds the choice to the input', async () => {
    const world = stack({ pob: twoCentres(), unitAccounts: both });
    const declared = parseManifest(world.service.manifest, ID).capabilities;
    const account = { key: 'account', label: 'Kostnadsställe', all: 'Alla kostnadsställen', optionsFrom: 'choices' };
    expect((declared.find(c => c.name === 'servicedesk.costsByPerson')!.view as { input?: unknown }).input).toEqual({
      filter: account,
    });
    // "IT-kostnader" is narrowed to a type of service too, beside the cost centre (D166).
    expect((declared.find(c => c.name === 'servicedesk.costs')!.view as { input?: unknown }).input).toEqual({
      filters: [account, { key: 'kind', label: 'Typ av tjänst', all: 'Alla typer av tjänster', optionsFrom: 'kinds' }],
    });
    const page = await narrowed(world, {});
    expect(page.choices).toEqual([
      { value: COST_CENTRE, label: COST_CENTRE },
      { value: OTHER, label: OTHER },
    ]);
    // With several cost centres the title is the unit alone: the choice under it names them.
    expect(page.title).toBe('Enheten');
    expect(figures(page)).toMatchObject({ cost: 9708.5, count: 3 });
    // A unit with one cost centre has nothing to choose between: one choice, which the page does not draw.
    expect((await narrowed(stack({ pob: twoCentres() }), {})).choices).toEqual([
      { value: COST_CENTRE, label: COST_CENTRE },
    ]);
  });

  test('one cost centre chosen: its services alone, in the figures, the bars, the rows and the list by person', async () => {
    const world = stack({ pob: twoCentres(), unitAccounts: both });
    const page = await narrowed(world, { account: OTHER });
    expect(page.title).toBe(`Enheten · ${OTHER}`);
    expect(figures(page)).toMatchObject({ cost: 948.5, count: 1 });
    expect(page.rows.map(r => [r.model, r.account])).toEqual([['Mobilabonnemang Fast 5 GB', OTHER]]);
    expect(page.series?.categories).toEqual(['Datorarbetsplatser, medarbetare (1)']);
    // The choices stay the unit's own, so another can be chosen from the narrowed page.
    expect(page.choices.map(c => c.value)).toEqual([COST_CENTRE, OTHER]);
    const people = await world.registry.run<Rows & { choices: unknown[] }>(
      hillevi,
      'servicedesk.costsByPerson',
      { account: COST_CENTRE },
      as('hillevi'),
    );
    expect(people.rows.map(r => [r.name, r.count])).toEqual([
      ['Anna Lindqvist', 1],
      ['Hillevi Berg', 1],
      ['Summa', 2],
    ]);
    expect(people.choices).toHaveLength(2);
    // The cost centre was read once for the unit, however it was narrowed.
    expect(world.pob.calls.filter(c => c.path === '/sla')).toHaveLength(2);
  });

  test('a cost centre of no unit the caller manages is unknown, and so is anything that is not a number', async () => {
    const world = stack({ pob: twoCentres(), unitAccounts: { ...both, 'unit-omsorg': ['90019900'] } });
    await expect(narrowed(world, { account: '90019900' })).rejects.toThrow(
      'Kostnadsstället finns inte bland dem du är chef för.',
    );
    await expect(narrowed(world, { account: 'unit-skola' })).rejects.toThrow();
    // With a unit named too, the cost centre must be that unit's.
    const several = {
      ...hillevi,
      assignments: [
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' as const },
        { unitId: 'unit-omsorg', unitLabel: 'Omsorgen', role: 'manager' as const },
      ],
    };
    await expect(
      world.registry.run(several, 'servicedesk.costs', { unit: 'unit-skola', account: '90019900' }, as('hillevi')),
    ).rejects.toThrow('Kostnadsstället finns inte bland dem du är chef för.');
    // Over several units each choice says which unit it is.
    // Narrowed to one cost centre, the units left out by the choice are not said to lack one.
    expect(
      (await world.registry.run<Page>(several, 'servicedesk.costs', { account: OTHER }, as('hillevi'))).noAccount,
    ).toBeUndefined();
    const page = await world.registry.run<{ choices: { label: string }[] }>(
      several,
      'servicedesk.costsByPerson',
      { unit: 'unit-skola' },
      as('hillevi'),
    );
    expect(page.choices.map(c => c.label)).toEqual([COST_CENTRE, OTHER]);
    expect(
      (
        await world.registry.run<{ choices: { label: string }[] }>(
          several,
          'servicedesk.costsByPerson',
          { account: OTHER },
          as('hillevi'),
        )
      ).choices.map(c => c.label),
    ).toEqual([`Skolan · ${COST_CENTRE}`, `Skolan · ${OTHER}`, 'Omsorgen · 90019900']);
  });
});

describe('the service desk’s configuration', () => {
  const idpSettings = {
    SERVICEDESK_IDP_ISSUER: issuer,
    SERVICEDESK_IDP_JWKS_URL: 'https://idp.test/realms/clew/certs',
  };
  test('the fixture is the default source and checks no token unless an identity provider is named', () => {
    expect(() =>
      readConfig({
        SERVICEDESK_SOURCE: 'pob',
        POB_URL: 'https://pob.test/api/v23',
        POB_API_KEY: 'made-up-key',
        ...idpSettings,
        SERVICEDESK_UNIT_ACCOUNTS: '{"unit-skola":["9001 0100"]}',
      }),
    ).toThrow('"unit-skola" must have a list of cost centres, digits only.');
    expect(readConfig({})).toEqual({
      source: 'fixture',
      identity: undefined,
      audience: 'servicedesk',
      accountClaim: 'preferred_username',
    });
    expect(readConfig(idpSettings).identity?.issuer).toBe(issuer);
  });
  test('the unit’s organisations in POB are a table of the installation’s, checked when the connector starts', () => {
    const pob = {
      SERVICEDESK_SOURCE: 'pob',
      POB_URL: 'https://pob.test/api/v23',
      POB_API_KEY: 'made-up-key',
      ...idpSettings,
    };
    expect(readConfig(pob).unitOrganisations).toEqual({});
    expect(
      readConfig({ ...pob, SERVICEDESK_UNIT_ORGANISATIONS: '{"unit-skola":["840","841"]}' }).unitOrganisations,
    ).toEqual({ 'unit-skola': ['840', '841'] });
    expect(() => readConfig({ ...pob, SERVICEDESK_UNIT_ORGANISATIONS: '{"unit-skola":"840"}' })).toThrow(
      'SERVICEDESK_UNIT_ORGANISATIONS: "unit-skola" must have a list of organisation numbers.',
    );
    expect(() => readConfig({ ...pob, SERVICEDESK_UNIT_ORGANISATIONS: '[' })).toThrow(
      'SERVICEDESK_UNIT_ORGANISATIONS must be valid JSON.',
    );
  });
  test('orders are off unless the installation says dry or send, and sending needs its case fields', () => {
    const pob = {
      SERVICEDESK_SOURCE: 'pob',
      POB_URL: 'https://pob.test/api/v23',
      POB_API_KEY: 'made-up-key',
      ...idpSettings,
    };
    expect(readConfig(pob).pob).toMatchObject({ orders: 'off' });
    expect(readConfig({ ...pob, POB_ORDERS: 'dry' }).pob).toMatchObject({ orders: 'dry' });
    expect(readConfig({ ...pob, POB_ORDERS: 'dry' }).pob?.order).toBeUndefined();
    expect(() => readConfig({ ...pob, POB_ORDERS: 'yes' })).toThrow('POB_ORDERS must be one of off, dry, send.');
    const send = { ...pob, POB_ORDERS: 'send' };
    expect(() => readConfig(send)).toThrow('POB_ORDER_REFERENCE_FIELD is required with POB_ORDERS=send.');
    expect(() => readConfig({ ...send, POB_ORDER_REFERENCE_FIELD: 'ExternalRef' })).toThrow(
      'POB_ORDER_END is required with POB_ORDERS=send',
    );
    expect(() =>
      readConfig({
        ...send,
        POB_ORDER_REFERENCE_FIELD: 'ExternalRef',
        POB_ORDER_END: '{"CaseType":"Avslut"}',
        POB_ORDER_MOVE: '{"Case Type":"Flytt"}',
      }),
    ).toThrow('POB_ORDER_MOVE must be a JSON object of case fields, each with a text value.');
    expect(
      readConfig({
        ...send,
        POB_ORDER_REFERENCE_FIELD: 'ExternalRef',
        POB_ORDER_MEMO_TYPE: 'Problem',
        POB_ORDER_ITEM_FIELD: 'CIInfo.Ci',
        POB_ORDER_PLACE_FIELD: 'Contact.Location',
        POB_ORDER_END: '{"CaseType":"Avslut"}',
        POB_ORDER_MOVE: '{"CaseType":"Flytt"}',
      }).pob,
    ).toMatchObject({
      orders: 'send',
      order: {
        referenceField: 'ExternalRef',
        descriptionField: 'Description',
        memoType: 'Problem',
        // Where the installation names them, a case refers to the agreement's item and to the place it is fetched from.
        itemField: 'CIInfo.Ci',
        placeField: 'Contact.Location',
        end: { CaseType: 'Avslut' },
        move: { CaseType: 'Flytt' },
      },
    });
    expect(() =>
      readConfig({
        ...send,
        POB_ORDER_REFERENCE_FIELD: 'ExternalRef',
        POB_ORDER_ITEM_FIELD: 'CI Info',
        POB_ORDER_END: '{"CaseType":"Avslut"}',
        POB_ORDER_MOVE: '{"CaseType":"Flytt"}',
      }),
    ).toThrow('POB_ORDER_ITEM_FIELD must be a field name.');
    // A field is written with one thing: the item is not the reference, and the installation's own fields set neither.
    const api = (order: Record<string, unknown>) => () =>
      createPobServices({
        url: 'https://pob.test/api/v23',
        authorization: AUTHORIZATION,
        order: { referenceField: 'ExternalRef', descriptionField: 'Description', end: {}, move: {}, ...order },
      });
    expect(api({ itemField: 'ExternalRef' })).toThrow('An order is written with one field used for two things.');
    expect(api({ itemField: 'CIInfo.Ci', end: { 'CIInfo.Ci': '1' } })).toThrow(
      'POB_ORDER_END: "CIInfo.Ci" is not a field the installation sets.',
    );
  });
  test('POB needs an address, a credential and the identity provider', () => {
    const pob = { SERVICEDESK_SOURCE: 'pob', POB_URL: 'https://pob.test/api/v23', POB_API_KEY: 'made-up-key' };
    expect(() => readConfig(pob)).toThrow('SERVICEDESK_IDP_ISSUER is required with the pob source.');
    // Without the address or the credential the connector declares them as settings for Clew's page (D167), each only
    // when the environment does not give it, and a key given without its address belongs to no setting.
    expect(readConfig({ ...pob, ...idpSettings }).pob!.settings).toEqual([]);
    expect(readConfig({ ...pob, ...idpSettings, POB_API_KEY: '' }).pob).toMatchObject({
      url: 'https://pob.test/api/v23',
      settings: [{ key: 'pob.key', kind: 'secret', label: 'POB:s API-nyckel', required: true }],
    });
    const neither = readConfig({ SERVICEDESK_SOURCE: 'pob', ...idpSettings }).pob!;
    expect(neither.url).toBeUndefined();
    expect(neither.authorization).toBeUndefined();
    expect(neither.settings.map(s => [s.key, s.kind, s.required, s.belongsTo])).toEqual([
      ['pob.url', 'url', true, undefined],
      ['pob.key', 'secret', true, 'pob.url'],
    ]);
    // An address an administrator gives is held to what `POB_URL` is: https, or a host the deployment allows.
    expect(pobAddress('https://pob.test/api/v23/', [])).toBe('https://pob.test/api/v23');
    expect(pobAddress('http://pob.test/api', [])).toBeUndefined();
    expect(pobAddress('http://pob.test/api', ['pob.test'])).toBe('http://pob.test/api');
    expect(pobAddress('https://user:pw@pob.test/api', [])).toBeUndefined();
    expect(pobAddress('pob.test/api', [])).toBeUndefined();
    expect(() => readConfig({ ...pob, ...idpSettings, POB_URL: 'http://pob.test/api' })).toThrow(
      'POB_URL must be https',
    );
    expect(() => readConfig({ ...pob, ...idpSettings, POB_FIELDS: '{"cost":"Price"}' })).toThrow(
      '"cost" is not one of',
    );
    const read = readConfig({ ...pob, ...idpSettings, POB_ACCOUNT_DOMAIN: 'KOMMUN', POB_LIST_LIMIT: '300' });
    expect(read.pob).toMatchObject({
      authorization: 'POBApi made-up-key',
      accountDomain: 'KOMMUN',
      listLimit: 300,
    });
    expect(() => readConfig({ SERVICEDESK_SOURCE: 'other' })).toThrow('Unknown SERVICEDESK_SOURCE');
  });
});

describe('the line of calls to POB', () => {
  test('background work waits behind the calls a person is waiting for, in a line of its own', async () => {
    const asked: string[] = [];
    const gate = Promise.withResolvers<void>();
    const api = createPobServices({
      url: 'https://pob.test/api/v23',
      authorization: AUTHORIZATION,
      maxWaiting: 1,
      log: () => {},
      fetch: async (input: string) => {
        asked.push(new URL(input).pathname.split('/').pop()!);
        // The first call holds the one lane until the test lets it go.
        if (asked.length === 1) await gate.promise;
        return Response.json([]);
      },
    });
    const running = api.check();
    // Two reads of a manager's scan: one waits, and one more than the line holds is an outage at once.
    const behind = [1, 2].map(() => api.background(() => api.unitServices(COST_CENTRE)));
    for (const read of behind) read.catch(() => {});
    await new Promise(resolve => setTimeout(resolve, 5));
    // A person's call asked after them is not refused by their line, and goes before them.
    const person = api.check();
    await new Promise(resolve => setTimeout(resolve, 5));
    gate.resolve();
    await Promise.all([running, person]);
    const outcomes = await Promise.allSettled(behind);
    expect(outcomes.map(o => o.status).sort()).toEqual(['fulfilled', 'rejected']);
    expect(asked).toEqual(['customer', 'customer', 'sla']);
  });
});
