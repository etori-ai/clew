import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import { openRef, type Relation, type View } from '../../packages/contracts/src/index';
import { UNKNOWN, type Actor, type RelationResolver } from '../../packages/connectors/src/index';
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
}: {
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
    if (url.pathname.endsWith('/case')) rows = cases.filter(c => values.includes(String(c.Data[field ?? ''])));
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
}: {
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
    now: () => at,
    log: () => {},
    ...api,
  });
  const service = createConnector({
    jwks: testJwks,
    secret,
    clock: () => new Date(at),
    desk: pobDesk({ api: services, unitAccounts, unitOrganisations, orders, now: () => at }),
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
    name: 'endServices' | 'moveServices',
    input: Record<string, unknown>,
    operationId?: string,
  ) =>
    registry.run<{ headline: string; rows: Record<string, unknown>[] }>(who, 'servicedesk.' + name, input, {
      ...as(who.userName!),
      ...(operationId ? { operationId } : {}),
    });
  const effect = (who: Actor, name: 'endServices' | 'moveServices', input: Record<string, unknown>) =>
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
    end: { CaseType: 'Avslut av tjänst', ResponsibleGroup: 'Servicedesk' },
    move: { CaseType: 'Byte av kostnadsställe', ResponsibleGroup: 'Servicedesk' },
  };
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
  const withOrganisations = () =>
    madeUpPob({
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
    // Both orders stand on the page of the person's services, which fills the unit and the person.
    const declared = parseManifest(stack({ orders: 'dry' }).service.manifest, ID).capabilities;
    expect(
      declared.filter(c => c.kind === 'execute').map(c => [c.name, c.title, (c.about as { record?: string }).record]),
    ).toEqual([
      ['servicedesk.endServices', 'Säg upp tjänsterna', 'servicedesk.holder'],
      ['servicedesk.moveServices', 'Begär byte av kostnadsställe', 'servicedesk.holder'],
    ]);
    // Sending needs the installation's case fields: without them the desk does not start.
    expect(() => stack({ orders: 'send' })).toThrow('Orders cannot be sent');
  });

  test('a dry run walks the whole way and sends nothing to POB, and says so before and after', async () => {
    const world = stack({ pob: left(), orders: 'dry' });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    expect((await world.effect(hillevi, 'endServices', gunnar)).rows).toEqual([
      {
        label: '1 tjänst sägs upp hos IT-servicedesken',
        detail:
          'De kostar 948,5 kr per år. IT-servicedesken avslutar dem och hör av sig om utrustning som ska lämnas in',
      },
      { label: 'Provläge: inget skickas till IT-servicedesken.' },
    ]);
    const receipt = await world.order(hillevi, 'endServices', gunnar, 'op-dry');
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
    expect((await world.order(hillevi, 'endServices', gunnar, 'op-dry-2')).headline).toBe(
      'Provläge: beställningen skickades inte till IT-servicedesken.',
    );
  });

  test('ending is one case in POB, made once, found again by its reference, and nothing on an agreement is changed', async () => {
    const pob = left();
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const before = pob.calls.length;
    const receipt = await world.order(hillevi, 'endServices', gunnar, 'op-1');
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, ärende 5001.');
    expect(receipt.rows.map(r => [r.label, r.outcome, r.detail])).toEqual([
      ['Mobilabonnemang Fast 5 GB', 'done', 'uppsägning beställd'],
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
      Description: '1 tjänst sägs upp hos IT-servicedesken (Enheten)',
      // The manager who asked, by their own record in POB.
      'Contact.Customer': 'c-hillevi',
    });
    expect(String(filed.Data.ExternalRef)).toMatch(/^clew-[0-9a-f]{32}$/);
    expect(filed.Memo.Problem.Memo.split('\n')).toEqual([
      'Uppsägning av IT-tjänster, beställd i Clew av enhetens chef.',
      'Personen tjänsterna är registrerade på finns inte längre kvar som aktiv kund.',
      'Enhet: Enheten',
      `Kostnadsställe: ${COST_CENTRE}`,
      'Kundpost: c-gone',
      'Avtal:',
      '- 700601: Mobilabonnemang Fast 5 GB',
    ]);
    // The same decision again answers the same and makes nothing.
    expect(await world.order(hillevi, 'endServices', gunnar, 'op-1')).toEqual(receipt);
    expect(pob.cases).toHaveLength(1);
    expect(await world.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-1' }, as('hillevi'))).toEqual({
      found: true,
      result: receipt,
    });
    expect((await world.holder(hillevi, gunnar)).ordered).toBe('Uppsägning 2026-11-27, ärende 5001');
    expect((await world.holder(hillevi, gunnar)).rows[0]).toMatchObject({ ordered: 'Uppsägning' });
    expect((await world.costsByPerson(hillevi)).rows[0]).toMatchObject({
      name: 'Gunnar Holm',
      status: 'Har slutat. Beställt',
    });
    // What is ordered is not ordered again under another decision.
    await expect(world.order(hillevi, 'endServices', gunnar, 'op-2')).rejects.toThrow(
      'Alla tjänsterna är redan beställda hos IT-servicedesken.',
    );
    // A connector that lost its own log finds the case in POB by the reference, and does not make another.
    const restarted = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect(
      await restarted.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-1' }, as('hillevi')),
    ).toMatchObject({ found: true, result: { headline: 'Beställt hos IT-servicedesken, ärende 5001.' } });
    expect(
      await restarted.registry.run(hillevi, 'servicedesk.lookup', { operationId: 'op-other' }, as('hillevi')),
    ).toEqual({ found: false });
    expect((await restarted.order(hillevi, 'endServices', gunnar, 'op-1')).headline).toBe(
      'Beställt hos IT-servicedesken, ärende 5001.',
    );
    expect(pob.cases).toHaveLength(1);
  });

  test('ending is for someone the desk no longer has, moving for someone it still has, and the manager may say where', async () => {
    const pob = left();
    const world = stack({ pob, orders: 'send', api: { order: caseFields } });
    const gunnar = await rowOf(world, 'Gunnar Holm');
    const stillThere = await rowOf(world, 'Anna Lindqvist');
    await expect(world.order(hillevi, 'endServices', stillThere, 'op-a')).rejects.toThrow(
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
    ]);
    const receipt = await world.order(hillevi, 'moveServices', input, 'op-move');
    expect(receipt.headline).toBe('Beställt hos IT-servicedesken, ärende 5001.');
    expect(receipt.rows.map(r => r.detail)).toEqual(['byte av kostnadsställe begärt', 'byte av kostnadsställe begärt']);
    const filed = pob.cases[0] as Envelope & { Memo: { Problem: { Memo: string } } };
    expect(filed.Data).toMatchObject({
      CaseType: 'Byte av kostnadsställe',
      Description: 'Byte av kostnadsställe begärs för 2 tjänster (Enheten)',
    });
    expect(filed.Memo.Problem.Memo.split('\n').slice(-5)).toEqual([
      'Avtal:',
      '- 700101: Bärbar dator',
      '- 700102: Mobilabonnemang Fast 5 GB',
      'Meddelande från chefen:',
      'Hon arbetar på förskolan sedan i höstas.',
    ]);
    expect((await world.holder(hillevi, stillThere)).ordered).toBe('Byte av kostnadsställe 2026-11-27, ärende 5001');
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
    await expect(world.order(hillevi, 'endServices', gunnar, 'op-x')).rejects.toThrow(UNAVAILABLE);
    expect((await world.holder(hillevi, gunnar)).ordered).toBeUndefined();
    expect(pob.cases).toEqual([]);
    // The same decision once POB takes it: one case, under the same reference.
    const mended = stack({ pob, orders: 'send', api: { order: caseFields } });
    expect((await mended.order(hillevi, 'endServices', gunnar, 'op-x')).headline).toBe(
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
        POB_ORDER_END: '{"CaseType":"Avslut"}',
        POB_ORDER_MOVE: '{"CaseType":"Flytt"}',
      }).pob,
    ).toMatchObject({
      orders: 'send',
      order: {
        referenceField: 'ExternalRef',
        descriptionField: 'Description',
        memoType: 'Problem',
        end: { CaseType: 'Avslut' },
        move: { CaseType: 'Flytt' },
      },
    });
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
