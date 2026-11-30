import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { SignJWT, exportJWK, generateKeyPair } from 'jose';
import type { Relation } from '../../packages/contracts/src/index';
import { UNKNOWN, type Actor, type RelationResolver } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { readConfig } from '../../connectors/servicedesk/config.mjs';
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
}: {
  /** One question POB takes its time with: the filter as it is asked, and how long. */
  slow?: { filter: string; ms: number };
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
    if (slow && filter === slow.filter) await new Promise(resolve => setTimeout(resolve, slow.ms));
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
    if (url.pathname.endsWith('/sla'))
      rows = agreements.filter(a => {
        if (ignoreFilter) return true;
        const of = (key: string) => (a.Data[key] as { Data: { Id: string } } | undefined)?.Data.Id;
        return field === 'Account.Id'
          ? values.some(v => !!of('Account')?.startsWith(v.replace(/%$/, '')))
          : values.includes(of('Customer') ?? '');
      });
    return Response.json(rows.slice(0, limit));
  };
  return { fetch, calls };
}

type Rows = { rows: Record<string, unknown>[] };
/** A page with key figures, perhaps a series, and rows. */
type Page = Rows & {
  title: string;
  units?: string;
  pending?: string;
  accounts?: string;
  note?: string;
  metrics: { id: string; label: string; value: number; unit: string; period: string }[];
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
}: {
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
    desk: pobDesk({ api: services, unitAccounts, now: () => at }),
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
  return { registry, service, pob, held, summary, mine, overview, costs, costsByPerson };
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
    ]);
    // The four pages open without input, so an administrator can put them under Verktyg.
    expect(manifest.capabilities.slice(2).map(c => c.menu?.label)).toEqual([
      'Mina IT-tjänster',
      'IT-kostnader',
      'IT-kostnader per enhet',
      'IT-kostnader per person',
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

  test('a POB that does not answer is left alone for a while, and the operator is told once', async () => {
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
    expect(lines).toEqual(['POB did not answer /customer within 10000 ms; it is not asked again for 15 s.']);
    // After the pause it is asked once more, and left alone for twice as long.
    clock += 15_000;
    await expect(services.person('anna')).rejects.toThrow('POB did not answer.');
    expect(calls).toBe(2);
    expect(lines[1]).toContain('not asked again for 30 s');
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
    expect(figures(page)).toEqual({ cost: 5328.5, count: 2, kinds: 2 });
    expect(page.note).toContain('internpriser');
    const nothing = await mine(person('erik', 'Erik Ek', 'employee'));
    expect([nothing.rows, figures(nothing)]).toEqual([[], { cost: 0, count: 0, kinds: 0 }]);
  });

  test('"IT-kostnader" is what the manager’s unit pays for: key figures, the price by type, and a row a service', async () => {
    const { costs, pob } = stack({ pob: school() });
    const page = await costs(hillevi);
    expect(page).toMatchObject({ title: 'Enheten', units: 'Enheten', accounts: COST_CENTRE });
    expect(page.note).toBeUndefined();
    // Two people hold three of the four services; nobody is registered on the shared screen.
    expect(figures(page)).toEqual({ cost: 10308.5, count: 4, unassigned: 1, people: 2 });
    expect(page.metrics.map(m => `${m.label}, ${m.unit}`)).toEqual([
      'Pris per år, kr',
      'Tjänster, st',
      'Utan registrerad person, st',
      'Personer med tjänster, st',
    ]);
    expect([page.series!.categories, page.series!.series[0]!.values]).toEqual([
      ['Datorarbetsplatser, medarbetare', 'Mobil som tjänst, fasta kostnader'],
      [9360, 948.5],
    ]);
    const rows = page.rows;
    expect(rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      {
        model: 'Bärbar dator',
        kind: 'Datorarbetsplatser, medarbetare',
        count: 2,
        unassigned: 0,
        cost: 8760,
        account: COST_CENTRE,
      },
      {
        model: 'Mobilabonnemang Fast 5 GB',
        kind: 'Mobil som tjänst, fasta kostnader',
        count: 1,
        unassigned: 0,
        cost: 948.5,
        account: COST_CENTRE,
      },
      // Nobody is registered on the shared screen; the one that ended last month is not counted.
      {
        model: 'Standardskärm',
        kind: 'Datorarbetsplatser, medarbetare',
        count: 1,
        unassigned: 1,
        cost: 600,
        account: COST_CENTRE,
      },
      { model: 'Summa', count: 4, unassigned: 1, cost: 10308.5 },
    ]);
    // The overview is the same cost centre as one row, read once for both pages.
    expect((await stack({ pob: school() }).overview(hillevi)).rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { unit: 'unit-skola', name: 'Enheten', account: COST_CENTRE, count: 4, unassigned: 1, cost: 10308.5 },
    ]);
    // One read of the cost centre by how its id begins, and nobody is asked for by name.
    expect(pob.calls.map(c => `${c.method} ${c.path} ${c.filter}`)).toEqual([`GET /sla Account.Id=${COST_CENTRE}%`]);
    // Asked again, as a page that stands open is: POB is not.
    await costs(hillevi);
    expect(pob.calls).toHaveLength(1);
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
    expect(rows.map(({ ref: _ref, ...row }) => row)).toEqual([
      { name: 'Anna Lindqvist', person: 'anna', count: 2, cost: 5328.5 },
      { name: 'Hillevi Berg', person: 'hillevi', count: 1, cost: 4380 },
      {
        name: 'Gunnar Holm',
        person: 'gunnar',
        count: 1,
        cost: 948.5,
        status: 'Inte längre aktiv hos IT-servicedesken',
      },
      { name: 'Utan registrerad person', count: 1, cost: 600 },
      { name: 'Summa', count: 5, cost: 11257 },
    ]);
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
    const rows = (await stack({ pob }).costs(hillevi)).rows;
    expect(rows.map(row => [row.model, row.count, row.cost])).toEqual([
      ['Bärbar dator', 1, 4380],
      ['Utskrift', 1, undefined],
      ['Summa för tjänster med pris per år', 1, 4380],
    ]);
    // The unit's row and each person's say how many are left out of their sum.
    const { overview, costsByPerson } = stack({ pob });
    expect((await overview(hillevi)).rows.map(row => [row.count, row.cost, row.status])).toEqual([
      [2, 4380, '1 tjänst har annat pris än per år och är inte medräknad'],
    ]);
    expect((await costsByPerson(hillevi)).rows.map(row => [row.name, row.cost, row.status])).toEqual([
      ['Anna Lindqvist', 4380, undefined],
      ['Utan registrerad person', 0, '1 tjänst har annat pris än per år och är inte medräknad'],
      ['Summa', 4380, '1 tjänst har annat pris än per år och är inte medräknad'],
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
      { unit: 'unit-skola', name: 'Skolan', account: COST_CENTRE, count: 3, unassigned: 0, cost: 9708.5 },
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
      ['Förskolan Björken', undefined, 'Inget kostnadsställe angivet'],
      ['Skolan', 3, undefined],
    ]);
    // The pages of services show the units that have one.
    expect((await costs(several)).rows.at(-1)).toMatchObject({ model: 'Summa', count: 3 });
  });

  test('a cost centre still being read says so on its row, is never summed, and is there when asked again', async () => {
    const pob = both({ slow: { filter: `Account.Id=${PRESCHOOL}%`, ms: 120 } });
    const { overview, costs, costsByPerson } = stack({ pob, unitAccounts, connector: { budgetMs: 30 } });
    // The school's people are read first: POB is asked one thing at a time, so nothing gets past the slow read.
    await costsByPerson(several, 'unit-skola');
    expect((await overview(several)).rows.map(r => [r.name, r.count, r.status])).toEqual([
      ['Förskolan Björken', undefined, 'Hämtas från IT-servicedesken'],
      ['Skolan', 3, undefined],
    ]);
    // The page of services shows the unit that is read and names the other; every figure and the sum say which part.
    const part = await costs(several);
    expect(part).toMatchObject({
      title: '1 av 2 enheter',
      units: 'Skolan',
      pending: 'Förskolan Björken',
      note: 'Sidan visar 1 av 2 enheter. Resten hämtas från IT-servicedesken och visas när sidan läses in igen.',
    });
    expect(part.metrics.map(m => [m.id, m.value, m.period])).toEqual([
      ['cost', expect.any(Number), 'Avtal som gäller i dag, 1 av 2 enheter'],
      ['count', 3, 'Avtal som gäller i dag, 1 av 2 enheter'],
      ['unassigned', expect.any(Number), 'Avtal som gäller i dag, 1 av 2 enheter'],
      ['people', expect.any(Number), 'Avtal som gäller i dag, 1 av 2 enheter'],
    ]);
    expect(part.series?.period).toBe('Avtal som gäller i dag, 1 av 2 enheter');
    expect(part.rows.every(r => r.unitName === undefined || r.unitName === 'Skolan')).toBe(true);
    expect(part.rows.at(-1)).toMatchObject({ model: 'Summa för 1 av 2 enheter', count: 3 });
    // By person the unit still being read is a row that says so, and nothing is summed.
    const people = await costsByPerson(several);
    expect(people.rows.at(-1)).toEqual({
      ref: expect.stringContaining('costs:servicedesk:pending:'),
      name: 'Hämtas från IT-servicedesken',
      unitName: 'Förskolan Björken',
    });
    expect(people.rows.some(r => r.name === 'Summa')).toBe(false);
    await new Promise(resolve => setTimeout(resolve, 200));
    expect((await overview(several)).rows.map(r => [r.name, r.count])).toEqual([
      ['Förskolan Björken', 2],
      ['Skolan', 3],
      ['Summa', 5],
    ]);
    // Read, the page is whole again and says nothing of parts.
    const whole = await costs(several);
    expect(whole.title).toBe('2 enheter');
    expect(whole.pending).toBeUndefined();
    expect(whole.note).toBeUndefined();
    expect(whole.metrics[0]?.period).toBe('Avtal som gäller i dag');
    expect(whole.rows.at(-1)).toMatchObject({ model: 'Summa', count: 5 });
    // Each cost centre was read once for the services, however many times the pages asked.
    expect(pob.calls.filter(c => c.path === '/sla')).toHaveLength(2);
  });
  test('with no cost centre read yet a page of services has nothing to show and says the desk does not answer', async () => {
    const pob = both({ slow: { filter: `Account.Id=${PRESCHOOL}%`, ms: 120 } });
    const { costs, costsByPerson } = stack({ pob, unitAccounts, connector: { budgetMs: 30 } });
    await expect(costs(several, 'unit-forskola')).rejects.toThrow(UNAVAILABLE);
    await expect(costsByPerson(several, 'unit-forskola')).rejects.toThrow(UNAVAILABLE);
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
  test('POB needs an address, a credential and the identity provider', () => {
    const pob = { SERVICEDESK_SOURCE: 'pob', POB_URL: 'https://pob.test/api/v23', POB_API_KEY: 'made-up-key' };
    expect(() => readConfig(pob)).toThrow('SERVICEDESK_IDP_ISSUER is required with the pob source.');
    expect(() => readConfig({ ...pob, ...idpSettings, POB_API_KEY: '' })).toThrow('A credential for POB is required');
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
