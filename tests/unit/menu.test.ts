import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { assertionFor, testJwks } from '../connector-authority';
import { ROW_TOOLS_MAX, type AuthenticatedContext } from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  menuEligible,
  menuProblem,
  menuRowOf,
  type Capability,
  type Connector,
} from '../../packages/connectors/src/index';
import { checkConnector } from '../../packages/connectors/src/check';
import {
  ManifestError,
  fetchManifest,
  parseManifest,
  remoteConnector,
  type FetchLike,
} from '../../packages/connectors/src/remote';
import type { ConnectorManifest } from '../../packages/connectors/src/protocol';
import { createConnector as createHello } from '../../connectors/hello/connector.mjs';
import {
  createConnector as createTelefonbok,
  manifest as phonebookManifest,
} from '../../connectors/phonebook/connector.mjs';
import { memoryConnectorStore } from '../../apps/server/src/connectors/adapters/memory';
import { connectorUsecases, type AdminDeps } from '../../apps/server/src/connectors/usecases/admin';
import { applyRow, type ReconcileDeps } from '../../apps/server/src/connectors/reconcile';
import { describeBundled } from '../../apps/server/src/connectors/describe';

/**
 * Views as tools in the menu (D40): which views can be one, what a connector may say about its row, who gets a row, and
 * the administrator's choice, view by view, with its audit row. The phone book runs in process behind a fetch, on the
 * memory store.
 */
const persona = (
  id: string,
  role: 'manager' | 'employee',
  unitId: string,
  capabilities: string[] = [],
): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: 'Enheten',
  role,
  organisationId: 'sundsvall',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities,
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  async authorize() {
    return { version: 'v1' };
  },
});
const mikael = persona('mikael', 'employee', 'unit-it', ['admin.connectors']),
  hassan = persona('hassan', 'employee', 'unit-skola');
const SECRET = 'test-secret-test-secret';
const T0 = '2026-11-05T12:00:00.000Z';
// The installation's RS256 assertion, as Clew signs it (D44); a label other than SECRET is another issuer's key.
const sign = (secret: string, aud: string) => assertionFor(aud, secret);
const search = {
  connector: 'phonebook',
  source: 'Telefonboken',
  capability: 'phonebook.directory',
  title: 'Sök i telefonboken',
  label: 'Telefonbok',
  icon: 'phone',
};
const team = {
  connector: 'phonebook',
  source: 'Telefonboken',
  capability: 'phonebook.team',
  title: 'Mitt teams kontaktlista',
  label: 'Mitt team',
  icon: 'people',
};
const base = phonebookManifest as unknown as ConnectorManifest;
/** The phone book's manifest with one capability changed. */
const withCapability = (name: string, change: (c: ConnectorManifest['capabilities'][number]) => unknown) => ({
  ...base,
  capabilities: base.capabilities.map(c => (c.name === name ? change(c) : c)),
});
const withoutHints = { ...base, capabilities: base.capabilities.map(({ menu: _menu, ...c }) => c) };

function world() {
  const registry = new Registry();
  const store = memoryConnectorStore();
  const phonebook = createTelefonbok({ jwks: testJwks, secret: SECRET });
  const hello = createHello({
    jwks: testJwks,
    secret: SECRET,
    clewUrl: 'http://clew',
    fetch: async () => Response.json({ output: { events: [] } }),
  });
  // What the phone book serves as its manifest, so a test can change it between two fetches.
  const served: { manifest: unknown } = { manifest: base };
  const fetchLike: FetchLike = async (input, init) => {
    if (input.startsWith('http://hello')) return hello.handle(new Request(input, init));
    if (input.endsWith('/clew/manifest')) return Response.json(served.manifest);
    return phonebook.handle(new Request(input, init));
  };
  const live = {
    register(source: { id: string; url: string; secret: string }, manifest: ConnectorManifest) {
      registry.replace(
        remoteConnector(manifest, { url: source.url, assert: sign(source.secret, source.id), fetch: fetchLike }),
      );
    },
    unregister(id: string) {
      registry.unregister(id);
    },
  };
  const deps: AdminDeps = {
    store,
    registry,
    clock: () => new Date(T0),
    live,
    units: { list: async () => [] },
    groups: { list: async () => [] },
    secrets: {
      seal: (v, id) => `sealed(${id}):${v}`,
      open: (s, id) => s.replace(`sealed(${id}):`, ''),
      sealSetting: (v, id, key) => `sealed(${id}:${key}):${v}`,
      openSetting: (s, id, key) => s.replace(`sealed(${id}:${key}):`, ''),
    },
    transport: {
      fetchManifest: (url, id) => fetchManifest(url, id, fetchLike),
      check: ({ url, id, secret }) =>
        checkConnector({
          url,
          id,
          assert: sign(secret, id),
          assertForeign: sign('another-secret-another', id),
          fetch: fetchLike,
        }),
      handOver: async () => ({ state: 'unreachable' }),
    },
  };
  const reconcile = (target: Registry): ReconcileDeps => ({
    registry: target,
    store,
    secrets: deps.secrets,
    bundled: [],
    clock: deps.clock,
    log: () => undefined,
    live: {
      register(source, manifest) {
        target.replace(
          remoteConnector(manifest, { url: source.url, assert: sign(source.secret, source.id), fetch: fetchLike }),
        );
      },
      unregister(id) {
        target.unregister(id);
      },
    },
  });
  return { registry, store, admin: connectorUsecases(deps), served, reconcile };
}
const menuAudit = (store: ReturnType<typeof memoryConnectorStore>) =>
  store.audit.filter(a => a.action === 'connector.menu');
const rowAudit = (store: ReturnType<typeof memoryConnectorStore>) =>
  store.audit.filter(a => a.action === 'connector.row').map(a => a.details);
/** The phone book's manifest as another connector's, so an installation has four views that can be tools. */
const asConnector = (id: string) => JSON.parse(JSON.stringify(base).replaceAll('phonebook', id)) as ConnectorManifest;
const labels = (registry: Registry, who: AuthenticatedContext) =>
  registry.menu(audiencedActorOf(who)).map(e => e.label);

describe('which views can be tools, and what a connector may say about its row', () => {
  const view = { kind: 'text' as const, body: 'text' };
  const list = {
    name: 'x.list',
    kind: 'read',
    title: 'Visa listan',
    input: { type: 'object', properties: { query: {} } },
    output: {},
    view,
  };
  const card = {
    name: 'x.card',
    kind: 'read',
    title: 'Kort',
    input: { type: 'object', properties: { ref: {} }, required: ['ref'] },
    output: {},
    view,
  };
  const plain = { name: 'x.plain', kind: 'read', title: 'Utan vy', input: {}, output: {} };
  const act = { name: 'x.do', kind: 'execute', title: 'Gör', input: {}, output: {}, view };
  const hint = { label: 'Lista', icon: 'book' as const };
  test('a tool is a read with a declared view that opens without input; a row is one click and no question', () => {
    expect([list, card, plain, act].map(c => menuEligible(c))).toEqual([true, false, false, false]);
  });
  test("the row takes the connector's name and icon for it, and without them the capability's title and a plain icon", () => {
    expect(menuRowOf({ ...list, menu: hint })).toEqual({ label: 'Lista', icon: 'book' });
    expect(menuRowOf(list)).toEqual({ label: 'Visa listan', icon: 'document' });
    expect(menuRowOf(card)).toBeUndefined();
  });
  test('a connector may name a row only on a view that can be a tool', () => {
    expect(menuProblem({ ...list, menu: hint })).toBeUndefined();
    expect(menuProblem(list)).toBeUndefined();
    expect(menuProblem({ ...card, menu: hint })).toMatch(/needs input/);
    expect(menuProblem({ ...plain, menu: hint })).toMatch(/declares none/);
    expect(menuProblem({ ...act, menu: hint })).toMatch(/only a read/);
  });
  test("the manifest loader holds a remote connector to it: several views may be named, a label must fit, an icon is one of Clew's, and nothing else rides along", () => {
    const manifest = parseManifest(phonebookManifest, 'phonebook');
    expect(manifest.capabilities.filter(c => c.menu).map(c => [c.name, c.menu])).toEqual([
      ['phonebook.directory', { label: 'Telefonbok', icon: 'phone' }],
      ['phonebook.team', { label: 'Mitt team', icon: 'people' }],
    ]);
    expect(() =>
      parseManifest(withCapability('phonebook.person', c => ({ ...c, menu: { label: 'Kort', icon: 'people' } }))),
    ).toThrow(ManifestError);
    expect(() =>
      parseManifest(withCapability('phonebook.person', c => ({ ...c, menu: { label: 'Kort', icon: 'people' } }))),
    ).toThrow(/needs input.*D40/);
    expect(() =>
      parseManifest(withCapability('phonebook.fetch', c => ({ ...c, menu: { label: 'Hämta', icon: 'link' } }))),
    ).toThrow(/D40/);
    expect(() =>
      parseManifest(
        withCapability('phonebook.team', c => ({
          ...c,
          menu: { label: 'Hela mitt teams kontaktlista', icon: 'people' },
        })),
      ),
    ).toThrow(/Invalid connector manifest/);
    expect(() =>
      parseManifest(withCapability('phonebook.team', c => ({ ...c, menu: { label: 'Mitt team', icon: '<svg/>' } }))),
    ).toThrow(/Invalid connector manifest/);
    expect(() =>
      parseManifest(
        withCapability('phonebook.team', c => ({
          ...c,
          menu: { label: 'Mitt team', icon: 'people', href: 'https://example.com' },
        })),
      ),
    ).toThrow(/Invalid connector manifest/);
    // The connector-wide row of the first build is not a thing a manifest can carry.
    expect(() =>
      parseManifest({ ...base, menu: { capability: 'phonebook.directory', label: 'Telefonbok', icon: 'phone' } }),
    ).toThrow(/Invalid connector manifest/);
  });
  test('a bundled connector is held to the same rule when it registers, and its description carries the name', () => {
    const run = async () => ({ text: '' });
    const capability = (over: Partial<Capability>): Capability => ({
      name: 'x.list',
      kind: 'read',
      title: 'Visa listan',
      description: 'En lista.',
      input: {} as never,
      output: {} as never,
      model: false,
      scope: {},
      view,
      run,
      ...over,
    });
    const connector = (c: Capability): Connector => ({
      id: 'x',
      kind: 'derived',
      source: 'X',
      areas: [],
      capabilities: [c],
    });
    expect(() => new Registry().register(connector(capability({ view: undefined, menu: hint })))).toThrow(/D40/);
    const ok = connector(capability({ menu: hint }));
    expect(new Registry().register(ok).find('x.list')!.capability.menu).toEqual(hint);
    expect(describeBundled(ok).capabilities[0]!.menu).toEqual(hint);
  });
});

describe('who gets a row', () => {
  const registry = () =>
    new Registry().register(
      remoteConnector(parseManifest(phonebookManifest, 'phonebook'), {
        url: 'http://phonebook',
        assert: sign(SECRET, 'phonebook'),
        fetch: async () => Response.json({}),
      }),
    );
  const governed = (
    capabilities: Record<string, { enabled?: false; model?: false; menu?: true; row?: true }>,
    over: object = {},
  ) => ({
    state: 'enabled' as const,
    audience: { mode: 'all' as const },
    scanEnabled: true,
    toolsEnabled: true,
    capabilities,
    ...over,
  });
  test('nobody until an administrator chooses the view: naming a row does not take a place in the menu', () => {
    const r = registry();
    expect(r.menu(audiencedActorOf(hassan))).toEqual([]);
    r.govern('phonebook', governed({}));
    expect(r.menu(audiencedActorOf(hassan))).toEqual([]);
    r.govern('phonebook', governed({ 'phonebook.directory': { menu: true } }));
    expect(r.menu(audiencedActorOf(hassan))).toEqual([search as never]);
  });
  test('each view is chosen by itself, and several of one connector come in alphabetical order', () => {
    const r = registry();
    r.govern('phonebook', governed({ 'phonebook.team': { menu: true } }));
    expect(r.menu(audiencedActorOf(hassan))).toEqual([team as never]);
    r.govern('phonebook', governed({ 'phonebook.directory': { menu: true }, 'phonebook.team': { menu: true } }));
    expect(r.menu(audiencedActorOf(hassan))).toEqual([team, search] as never[]);
  });
  test('only a person in the audience, only while the connector and the read are on, and never a view that cannot be a tool', () => {
    const r = registry();
    const both = { 'phonebook.directory': { menu: true as const }, 'phonebook.team': { menu: true as const } };
    r.govern('phonebook', governed(both, { audience: { mode: 'selected', units: ['unit-it'] } }));
    expect(labels(r, hassan)).toEqual([]);
    expect(labels(r, mikael)).toEqual(['Mitt team', 'Telefonbok']);
    r.govern('phonebook', governed(both, { state: 'disabled' }));
    expect(labels(r, mikael)).toEqual([]);
    r.govern('phonebook', governed({ ...both, 'phonebook.directory': { enabled: false, menu: true } }));
    expect(labels(r, mikael)).toEqual(['Mitt team']);
    // The contact card needs a reference: a stored choice for it is never a row.
    r.govern('phonebook', governed({ 'phonebook.person': { menu: true } }));
    expect(labels(r, mikael)).toEqual([]);
  });
  test('a view moved to the row under the header says so, and only while it is in the menu (D152)', () => {
    const r = registry();
    r.govern(
      'phonebook',
      governed({ 'phonebook.directory': { menu: true, row: true }, 'phonebook.team': { menu: true } }),
    );
    expect(r.menu(audiencedActorOf(hassan))).toEqual([team, { ...search, row: true }] as never[]);
    // A stored `row` with no `menu` beside it places nothing.
    r.govern('phonebook', governed({ 'phonebook.directory': { row: true } }));
    expect(r.menu(audiencedActorOf(hassan))).toEqual([]);
  });
  test('an audience of one provisioned group gives its members the row and nobody else (D68)', () => {
    const r = registry();
    const both = { 'phonebook.directory': { menu: true as const }, 'phonebook.team': { menu: true as const } };
    r.govern('phonebook', governed(both, { audience: { mode: 'selected', groups: ['S-1-5-21-vaxeln'] } }));
    expect(labels(r, { ...hassan, groups: ['S-1-5-21-vaxeln'] })).toEqual(['Mitt team', 'Telefonbok']);
    expect(labels(r, { ...hassan, groups: ['S-1-5-21-annan'] })).toEqual([]);
    expect(labels(r, mikael)).toEqual([]);
  });
  test('tools of several connectors come in one alphabetical order, whatever order they were registered in', () => {
    const run = async () => ({ text: '' });
    const tool = (id: string, label: string): Connector => ({
      id,
      kind: 'derived',
      source: id,
      areas: [],
      capabilities: [
        {
          name: id + '.open',
          kind: 'read',
          title: label,
          description: label,
          input: {} as never,
          output: {} as never,
          model: false,
          scope: {},
          view: { kind: 'text', body: 'text' },
          run,
        },
      ],
    });
    const r = new Registry();
    for (const [id, label] of [
      ['c', 'Ärenden'],
      ['a', 'Östra arkivet'],
      ['b', 'Avtal'],
    ] as const) {
      r.register(tool(id, label));
      r.govern(id, governed({ [id + '.open']: { menu: true } }));
    }
    expect(labels(r, hassan)).toEqual(['Avtal', 'Ärenden', 'Östra arkivet']);
  });
});

describe('every read a person may open is a view with a page of its own (D116)', () => {
  const registry = () =>
    new Registry().register(
      remoteConnector(parseManifest(phonebookManifest, 'phonebook'), {
        url: 'http://phonebook',
        assert: sign(SECRET, 'phonebook'),
        fetch: async () => Response.json({}),
      }),
    );
  const on = (over: object = {}) => ({
    state: 'enabled' as const,
    audience: { mode: 'all' as const },
    scanEnabled: true,
    toolsEnabled: true,
    capabilities: {},
    ...over,
  });
  test('each read with its title and the kind of view it declares, placed in the menu or not', () => {
    const r = registry();
    r.govern('phonebook', on());
    expect(r.views(audiencedActorOf(hassan))).toEqual([
      // A read the assistant may make for the person says so (D141 rule 4): it is among the model's tools for them.
      { capability: 'phonebook.directory', title: 'Sök i telefonboken', kind: 'table', assistant: true },
      { capability: 'phonebook.team', title: 'Mitt teams kontaktlista', kind: 'list', assistant: true },
      { capability: 'phonebook.person', title: 'Kontaktkort', kind: 'detail' },
      { capability: 'phonebook.search', title: 'Sök person', kind: 'list', assistant: true },
      // A read that declares no view is listed without a kind: it opens beside the page, and a page if it has rows.
      { capability: 'phonebook.fetch', title: 'Hämta person' },
    ]);
  });
  test('a read is marked for the assistant exactly when it is among the model’s tools for the person (D141 rule 4)', () => {
    const r = registry();
    const marked = () =>
      r
        .views(audiencedActorOf(hassan))
        .filter(v => v.assistant)
        .map(v => v.capability);
    const tools = () =>
      r
        .tools(audiencedActorOf(hassan))
        .filter(t => t.kind === 'read')
        .map(t => t.name);
    r.govern('phonebook', on());
    expect(marked()).toEqual(tools());
    expect(marked()).toContain('phonebook.directory');
    // The read's own switch on Anslutna system (D122 item 4): still a view, no longer the assistant's.
    r.govern('phonebook', on({ capabilities: { 'phonebook.directory': { model: false } } }));
    expect(r.views(audiencedActorOf(hassan)).find(v => v.capability === 'phonebook.directory')).toEqual({
      capability: 'phonebook.directory',
      title: 'Sök i telefonboken',
      kind: 'table',
    });
    expect(marked()).toEqual(tools());
    // The connector's assistant switch: every read stays a view, none is the assistant's.
    r.govern('phonebook', on({ toolsEnabled: false }));
    expect(r.views(audiencedActorOf(hassan)).length).toBeGreaterThan(0);
    expect(marked()).toEqual([]);
  });
  test('a read the person may not call is missing, exactly as one that does not exist', () => {
    const r = registry();
    r.govern('phonebook', on({ audience: { mode: 'selected', units: ['unit-it'] } }));
    expect(r.views(audiencedActorOf(hassan))).toEqual([]);
    expect(r.views(audiencedActorOf(mikael)).map(v => v.capability)).toContain('phonebook.directory');
    r.govern('phonebook', on({ capabilities: { 'phonebook.directory': { enabled: false } } }));
    expect(r.views(audiencedActorOf(hassan)).map(v => v.capability)).not.toContain('phonebook.directory');
    r.govern('phonebook', on({ state: 'disabled' }));
    expect(r.views(audiencedActorOf(hassan))).toEqual([]);
  });
});

describe('the administrator chooses, view by view', () => {
  test('a new connector lists the views that can be tools, all off; choosing one is one audit row and the row is there for the audience at once', async () => {
    const { admin, store, registry } = world();
    const { connector, report } = await admin.add(mikael, {
      id: 'phonebook',
      url: 'http://phonebook',
      secret: SECRET,
    });
    expect(report.items.find(i => i.label === 'Verktyg i menyn')?.description).toBe(
      'Telefonbok, Mitt team kan väljas till menyn av en administratör.',
    );
    expect(connector.capabilities.map(c => [c.name, c.menu])).toEqual([
      ['phonebook.directory', { label: 'Telefonbok', icon: 'phone', on: false, row: false }],
      ['phonebook.team', { label: 'Mitt team', icon: 'people', on: false, row: false }],
      ['phonebook.person', null],
      ['phonebook.search', null],
      ['phonebook.fetch', null],
    ]);
    await admin.update(mikael, 'phonebook', { state: 'enabled' });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([]);
    expect((await admin.preview(mikael, 'phonebook', { role: 'employee' })).menu).toEqual([]);

    const updated = await admin.update(mikael, 'phonebook', { menu: { 'phonebook.directory': true } });
    expect(updated.capabilities.filter(c => c.menu?.on).map(c => c.name)).toEqual(['phonebook.directory']);
    expect((await store.read('phonebook'))!.capabilities).toEqual({ 'phonebook.directory': { menu: true } });
    expect(menuAudit(store)).toEqual([
      {
        actor: 'person:mikael',
        action: 'connector.menu',
        subject: 'connector:phonebook',
        at: T0,
        details: { capability: 'phonebook.directory', to: true, label: 'Telefonbok' },
      },
    ]);
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([search as never]);
    // The same choice again changes nothing and writes nothing.
    await admin.update(mikael, 'phonebook', { menu: { 'phonebook.directory': true } });
    expect(menuAudit(store)).toHaveLength(1);

    // A second view of the same connector, and the first one out, in one go: one audit row each.
    await admin.update(mikael, 'phonebook', { menu: { 'phonebook.team': true, 'phonebook.directory': false } });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([team as never]);
    expect((await store.read('phonebook'))!.capabilities).toEqual({ 'phonebook.team': { menu: true } });
    expect(menuAudit(store).map(a => a.details)).toEqual([
      { capability: 'phonebook.directory', to: true, label: 'Telefonbok' },
      { capability: 'phonebook.team', to: true, label: 'Mitt team' },
      { capability: 'phonebook.directory', to: false, label: 'Telefonbok' },
    ]);
    expect((await admin.preview(mikael, 'phonebook', { role: 'employee' })).menu).toEqual(['Mitt team']);
  });
  test("the choice and the capability's own switches do not disturb each other", async () => {
    const { admin, store, registry } = world();
    await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await admin.update(mikael, 'phonebook', {
      state: 'enabled',
      menu: { 'phonebook.directory': true },
      capabilities: { 'phonebook.directory': { model: false } },
    });
    expect((await store.read('phonebook'))!.capabilities).toEqual({
      'phonebook.directory': { model: false, menu: true },
    });
    // Switched off, the view is out of the menu; switched on again, it is back without being chosen again.
    await admin.update(mikael, 'phonebook', { capabilities: { 'phonebook.directory': { enabled: false } } });
    expect((await store.read('phonebook'))!.capabilities).toEqual({
      'phonebook.directory': { enabled: false, menu: true },
    });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([]);
    await admin.update(mikael, 'phonebook', { capabilities: { 'phonebook.directory': {} } });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([search as never]);
    await admin.update(mikael, 'phonebook', { menu: { 'phonebook.directory': false } });
    expect((await store.read('phonebook'))!.capabilities).toEqual({});
  });
  test('only an administrator may, and a view that cannot be a tool, or does not exist, is refused in Swedish with nothing written', async () => {
    const { admin, store } = world();
    await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await expect(admin.update(hassan, 'phonebook', { menu: { 'phonebook.directory': true } })).rejects.toThrow(
      /behörighet/,
    );
    await expect(admin.update(mikael, 'phonebook', { menu: { 'phonebook.person': true } })).rejects.toThrow(
      'Förmågan kan inte ligga i menyn',
    );
    await expect(admin.update(mikael, 'phonebook', { menu: { 'phonebook.nothing': true } })).rejects.toThrow(
      'Okänd förmåga',
    );
    await admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
    const hello = await admin.read(mikael, 'hello');
    expect(hello.capabilities.every(c => c.menu === null)).toBe(true);
    await expect(admin.update(mikael, 'hello', { menu: { 'hello.greeting': true } })).rejects.toThrow(
      'Förmågan kan inte ligga i menyn',
    );
    expect(menuAudit(store)).toEqual([]);
    expect((await store.read('phonebook'))!.capabilities).toEqual({});
  });
  test("a connector that names no row still has its views to choose from, under the capability's title", async () => {
    const { admin, registry, served } = world();
    served.manifest = withoutHints;
    const { connector } = await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    expect(connector.capabilities.find(c => c.name === 'phonebook.team')!.menu).toEqual({
      label: 'Mitt teams kontaktlista',
      icon: 'document',
      on: false,
      row: false,
    });
    await admin.update(mikael, 'phonebook', { state: 'enabled', menu: { 'phonebook.team': true } });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([
      { ...team, label: 'Mitt teams kontaktlista', icon: 'document' } as never,
    ]);
    // The service starts naming its rows: the refetched manifest lists the capabilities as changed, and the chosen view takes the name.
    served.manifest = base;
    const review = await admin.refreshManifest(mikael, 'phonebook', {});
    expect(review.diff).toMatchObject({
      same: false,
      changed: [
        { name: 'phonebook.directory', fields: expect.any(Array) },
        { name: 'phonebook.team', fields: expect.any(Array) },
      ],
    });
    await admin.refreshManifest(mikael, 'phonebook', { apply: true, offered: review.connector.offered!.revision });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([team as never]);
  });
  test('a view that stops being a tool in a new manifest drops out of the menu, though it was chosen', async () => {
    const { admin, registry, served } = world();
    await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await admin.update(mikael, 'phonebook', {
      state: 'enabled',
      menu: { 'phonebook.team': true, 'phonebook.directory': true },
    });
    served.manifest = withCapability('phonebook.team', ({ view: _view, menu: _menu, ...c }) => c);
    const offered = (await admin.refreshManifest(mikael, 'phonebook', {})).connector.offered!.revision;
    const applied = await admin.refreshManifest(mikael, 'phonebook', { apply: true, offered });
    expect(applied.connector.capabilities.find(c => c.name === 'phonebook.team')!.menu).toBeNull();
    expect(labels(registry, hassan)).toEqual(['Telefonbok']);
  });
  test('the choice is in the row, so a server that starts again draws the same menu', async () => {
    const { admin, store, reconcile } = world();
    await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await admin.update(mikael, 'phonebook', { state: 'enabled', menu: { 'phonebook.team': true } });
    const restarted = new Registry();
    await applyRow(reconcile(restarted), (await store.read('phonebook'))!);
    expect(restarted.menu(audiencedActorOf(hassan))).toEqual([team as never]);
  });
});

describe('a view of the menu as a page of the row under the header (D152)', () => {
  const placed = async () => {
    const w = world();
    await w.admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await w.admin.update(mikael, 'phonebook', {
      state: 'enabled',
      menu: { 'phonebook.directory': true, 'phonebook.team': true },
    });
    return w;
  };
  test('moving it is one audit row, it is in the row for the audience at once, and moving it back is another', async () => {
    const { admin, store, registry } = await placed();
    const moved = await admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': true } });
    expect(moved.capabilities.find(c => c.name === 'phonebook.directory')!.menu).toEqual({
      label: 'Telefonbok',
      icon: 'phone',
      on: true,
      row: true,
    });
    expect((await store.read('phonebook'))!.capabilities).toEqual({
      'phonebook.directory': { menu: true, row: true },
      'phonebook.team': { menu: true },
    });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([team, { ...search, row: true }] as never[]);
    expect(store.audit.filter(a => a.action === 'connector.row')).toEqual([
      {
        actor: 'person:mikael',
        action: 'connector.row',
        subject: 'connector:phonebook',
        at: T0,
        details: { capability: 'phonebook.directory', to: true, label: 'Telefonbok' },
      },
    ]);
    // The same choice again changes nothing and writes nothing.
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': true } });
    expect(rowAudit(store)).toHaveLength(1);
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': false } });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([team, search] as never[]);
    expect((await store.read('phonebook'))!.capabilities['phonebook.directory']).toEqual({ menu: true });
    expect(rowAudit(store)).toEqual([
      { capability: 'phonebook.directory', to: true, label: 'Telefonbok' },
      { capability: 'phonebook.directory', to: false, label: 'Telefonbok' },
    ]);
  });
  test('only a view that is in the menu can be moved, in the same change or an earlier one', async () => {
    const { admin, store } = world();
    await admin.add(mikael, { id: 'phonebook', url: 'http://phonebook', secret: SECRET });
    await admin.update(mikael, 'phonebook', { state: 'enabled' });
    await expect(admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': true } })).rejects.toThrow(
      'Vyn ligger inte i menyn',
    );
    await expect(admin.update(mikael, 'phonebook', { row: { 'phonebook.nothing': true } })).rejects.toThrow(
      'Okänd förmåga',
    );
    await expect(
      admin.update(mikael, 'phonebook', {
        menu: { 'phonebook.directory': false },
        row: { 'phonebook.directory': true },
      }),
    ).rejects.toThrow('Vyn ligger inte i menyn');
    await expect(admin.update(hassan, 'phonebook', { row: { 'phonebook.directory': true } })).rejects.toThrow(
      /behörighet/,
    );
    expect(rowAudit(store)).toEqual([]);
    expect((await store.read('phonebook'))!.capabilities).toEqual({});
    // Placed in the menu and moved to the row in one change: one audit row each.
    await admin.update(mikael, 'phonebook', {
      menu: { 'phonebook.directory': true },
      row: { 'phonebook.directory': true },
    });
    expect((await store.read('phonebook'))!.capabilities).toEqual({
      'phonebook.directory': { menu: true, row: true },
    });
    expect(menuAudit(store)).toHaveLength(1);
    expect(rowAudit(store)).toHaveLength(1);
  });
  test('a view taken out of the menu leaves the row with it, and the switches of the capability leave it there', async () => {
    const { admin, store, registry } = await placed();
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': true } });
    await admin.update(mikael, 'phonebook', { capabilities: { 'phonebook.directory': { model: false } } });
    expect((await store.read('phonebook'))!.capabilities['phonebook.directory']).toEqual({
      model: false,
      menu: true,
      row: true,
    });
    await admin.update(mikael, 'phonebook', { menu: { 'phonebook.directory': false } });
    expect((await store.read('phonebook'))!.capabilities['phonebook.directory']).toEqual({ model: false });
    expect(rowAudit(store)).toEqual([
      { capability: 'phonebook.directory', to: true, label: 'Telefonbok' },
      { capability: 'phonebook.directory', to: false, label: 'Telefonbok' },
    ]);
    // Chosen for the menu again, it is under Verktyg: the row is chosen anew.
    await admin.update(mikael, 'phonebook', { menu: { 'phonebook.directory': true } });
    expect(registry.menu(audiencedActorOf(hassan))).toEqual([team, search] as never[]);
  });
  test(`at most ${ROW_TOOLS_MAX} across every connector: the next one is refused in Swedish with nothing written`, async () => {
    const { admin, store, served } = await placed();
    served.manifest = asConnector('other');
    await admin.add(mikael, { id: 'other', url: 'http://other', secret: SECRET });
    served.manifest = base;
    await admin.update(mikael, 'other', {
      state: 'enabled',
      menu: { 'other.directory': true, 'other.team': true },
    });
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.directory': true, 'phonebook.team': true } });
    await admin.update(mikael, 'other', { row: { 'other.directory': true } });
    await expect(admin.update(mikael, 'other', { row: { 'other.team': true } })).rejects.toThrow(
      `Högst ${ROW_TOOLS_MAX} vyer kan stå som egna flikar`,
    );
    expect((await store.read('other'))!.capabilities).toEqual({
      'other.directory': { menu: true, row: true },
      'other.team': { menu: true },
    });
    expect(rowAudit(store)).toHaveLength(3);
    // One moved back makes room.
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.team': false } });
    await admin.update(mikael, 'other', { row: { 'other.team': true } });
    expect((await store.read('other'))!.capabilities['other.team']).toEqual({ menu: true, row: true });
  });
  test('the place is in the row, so a server that starts again draws the same row', async () => {
    const { admin, store, reconcile } = await placed();
    await admin.update(mikael, 'phonebook', { row: { 'phonebook.team': true } });
    const restarted = new Registry();
    await applyRow(reconcile(restarted), (await store.read('phonebook'))!);
    expect(restarted.menu(audiencedActorOf(hassan))).toEqual([{ ...team, row: true }, search] as never[]);
  });
});
