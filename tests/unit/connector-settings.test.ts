import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import { assertionFor, installationAssertionFor, signedRequest, testAuthority, testJwks } from '../connector-authority';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { audiencedActorOf } from '../../packages/connectors/src/index';
import { manifestProblems, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import type { ConnectorManifest, ManifestSetting } from '../../packages/connectors/src/protocol';
import { createConnector } from '../../connectors/hello/connector.mjs';
import { createVerifier } from '../../connectors/hello/verification.mjs';
import { withSettings } from '../../connectors/servicedesk/settings.mjs';
import { memoryConnectorStore } from '../../apps/server/src/connectors/adapters/memory';
import { serviceTransport } from '../../apps/server/src/connectors/adapters/transport';
import { CHANGED_SINCE, connectorUsecases, type AdminDeps } from '../../apps/server/src/connectors/usecases/admin';
import { applyAllRows, type ReconcileDeps } from '../../apps/server/src/connectors/reconcile';
import type { LiveRegistration } from '../../apps/server/src/connectors/model';

/**
 * Settings a connector declares and an administrator fills in (D167), end to end without a server or a database: the
 * hello connector in process behind the wrapper a connector with settings serves (`connectors/servicedesk/settings.mjs`),
 * the memory store, the real registry and the server's own transport, signed with test keys. What the administrator
 * saves, what the store and the audit log hold afterwards, what the service was handed, and what a person gets.
 */
const persona = (id: string, capabilities: string[] = []): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-skola',
  unitLabel: 'Enheten',
  role: 'manager',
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
const mikael = persona('mikael', ['admin.connectors']),
  hillevi = persona('hillevi');
const SECRET = 'test-secret-test-secret';
const T0 = '2026-12-08T07:00:00.000Z';
const KEY = 'a-made-up-source-key';
const DECLARED: ManifestSetting[] = [
  { key: 'source.url', kind: 'url', label: 'Källans adress', required: true },
  { key: 'source.key', kind: 'secret', label: 'Källans nyckel', required: true, belongsTo: 'source.url' },
  { key: 'source.note', kind: 'text', label: 'Anteckning' },
];

function world() {
  const registry = new Registry();
  const store = memoryConnectorStore();
  let now = Date.parse(T0);
  const clock = () => new Date(now);
  const inner = createConnector({
    jwks: testJwks,
    secret: SECRET,
    clewUrl: 'http://clew',
    fetch: async () => Response.json({ output: { events: [] } }),
  });
  /** What the service was handed, each time, and what it says to the next hand-over. */
  const service = {
    handed: [] as Array<Record<string, string>>,
    refuse: undefined as Array<{ key?: string; message: string }> | undefined,
    warn: undefined as Array<{ key?: string; message: string }> | undefined,
    start: () =>
      withSettings({
        secret: SECRET,
        verify: createVerifier({ secret: SECRET, jwks: testJwks }, 'hello'),
        declared: DECLARED,
        manifest: inner.manifest as object,
        source: 'Hello',
        apply: (values: Record<string, string>) => {
          service.handed.push(values);
          if (service.refuse) return { problems: service.refuse };
          return { connector: { handle: inner.handle }, ...(service.warn ? { problems: service.warn } : {}) };
        },
      }),
    current: undefined as ReturnType<typeof withSettings> | undefined,
    /** Every request the service received, by path and the revision it named. */
    seen: [] as Array<{ path: string; revision: string | null }>,
  };
  service.current = service.start();
  const fetch: FetchLike = async (input, init) => {
    const request = new Request(input, init);
    service.seen.push({
      path: new URL(request.url).pathname,
      revision: request.headers.get('x-clew-settings-revision'),
    });
    return service.current!.handle(request);
  };
  const live: LiveRegistration = {
    register(source, manifest) {
      registry.replace(
        remoteConnector(manifest, {
          url: source.url,
          key: source.secret,
          assert: assertionFor(source.id, SECRET),
          installation: installationAssertionFor(source.id, SECRET),
          ...(source.settings ? { settings: source.settings } : {}),
          fetch,
        }),
      );
    },
    unregister(id) {
      registry.unregister(id);
    },
  };
  const deps: AdminDeps = {
    internal: [],
    store,
    registry,
    clock,
    live,
    units: { list: async () => [] },
    groups: { list: async () => [] },
    secrets: {
      seal: (v, id) => `sealed(${id}):${v}`,
      open: (s, id) => s.replace(`sealed(${id}):`, ''),
      sealSetting: (v, id, key) => `sealed(${id}:${key}):${v}`,
      openSetting: (s, id, key) => s.replace(`sealed(${id}:${key}):`, ''),
    },
    transport: serviceTransport({
      assert: id => assertionFor(id, SECRET),
      assertForeign: id => assertionFor(id, 'another-secret-another'),
      assertInstallation: id => installationAssertionFor(id, SECRET),
      fetch,
    }),
  };
  const admin = connectorUsecases(deps);
  const reconcile: ReconcileDeps = {
    registry,
    store,
    secrets: deps.secrets,
    live,
    bundled: [],
    clock,
    log: () => undefined,
  };
  const settingsRows = () => store.audit.filter(a => a.action === 'connector.settings');
  return {
    registry,
    store,
    admin,
    service,
    reconcile,
    settingsRows,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
/** Added, its settings saved and switched on: a connector that answers. */
async function settled(w: ReturnType<typeof world>) {
  const { connector } = await w.admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
  const saved = await w.admin.saveSettings(mikael, 'hello', {
    version: connector.version,
    values: { 'source.url': 'https://source.test/api', 'source.key': KEY },
  });
  expect(saved.outcome).toEqual({ state: 'applied', problems: [] });
  return w.admin.update(mikael, 'hello', { state: 'enabled', version: saved.connector.version });
}

describe('settings a connector declares and an administrator fills in (D167)', () => {
  test('a manifest declares each setting once, and a secret belongs only to an address of its own', () => {
    const { service } = world();
    const manifest = service.current!.manifest as ConnectorManifest;
    expect(manifestProblems(manifest, 'hello')).toEqual([]);
    expect(manifestProblems({ ...manifest, settings: [DECLARED[0], DECLARED[0]] }, 'hello')).toEqual([
      'Setting source.url is declared twice (D167).',
    ]);
    expect(
      manifestProblems(
        { ...manifest, settings: [{ key: 'source.key', kind: 'secret', label: 'Nyckel', belongsTo: 'source.note' }] },
        'hello',
      ),
    ).toEqual(['Setting source.key: belongsTo names source.note, which is not a url setting of this manifest (D167).']);
    expect(
      manifestProblems(
        { ...manifest, settings: [DECLARED[0], { key: 'x', kind: 'text', label: 'X', belongsTo: 'source.url' }] },
        'hello',
      ),
    ).toEqual(['Setting x: only a secret belongs to an address (D167).']);
    // A kind outside the closed list is not a manifest Clew loads.
    expect(
      manifestProblems({ ...manifest, settings: [{ key: 'x', kind: 'number', label: 'X' }] }, 'hello'),
    ).not.toEqual([]);
  });

  test('a connector that waits for its settings is added as one: checked no further, and said to lack them', async () => {
    const w = world();
    const { connector, report } = await w.admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
    expect(connector.health.status).toBe('settings-missing');
    expect(report.items.map(i => i.label)).toEqual([
      'Systemets beskrivning är giltig',
      'Inställningar tas bara emot från Clew',
      'Inställningar saknas',
    ]);
    expect(connector.settings).toEqual([
      {
        key: 'source.url',
        kind: 'url',
        label: 'Källans adress',
        required: true,
        value: null,
        set: false,
        changedAt: null,
      },
      {
        key: 'source.key',
        kind: 'secret',
        label: 'Källans nyckel',
        required: true,
        value: null,
        set: false,
        changedAt: null,
      },
      {
        key: 'source.note',
        kind: 'text',
        label: 'Anteckning',
        required: false,
        value: null,
        set: false,
        changedAt: null,
      },
    ]);
    // Nothing was handed over, and the person's assertion the check sent to the settings route was refused.
    expect(w.service.handed).toEqual([]);
  });

  test('saving seals the secret, writes one audit row that names the keys and no value, and hands the values over', async () => {
    const w = world();
    const { connector } = await w.admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
    const saved = await w.admin.saveSettings(mikael, 'hello', {
      version: connector.version,
      values: { 'source.url': ' https://source.test/api ', 'source.key': KEY },
    });
    expect(saved.outcome).toEqual({ state: 'applied', problems: [] });
    expect(saved.connector.health.status).toBe('ok');
    expect(saved.connector.settings.map(s => [s.key, s.value, s.set, s.changedAt])).toEqual([
      ['source.url', 'https://source.test/api', true, T0],
      ['source.key', null, true, T0],
      ['source.note', null, false, null],
    ]);
    const row = (await w.store.read('hello'))!;
    expect(row.settings['source.key']).toEqual({ value: `sealed(hello:source.key):${KEY}`, sealed: true, at: T0 });
    expect(row.settingsRevision).toBe(`${row.registrationId.slice(0, 8)}.${row.version}`);
    expect(w.settingsRows()).toEqual([
      {
        actor: 'person:mikael',
        action: 'connector.settings',
        subject: 'connector:hello',
        at: T0,
        details: { changed: ['source.key', 'source.url'] },
      },
    ]);
    // The secret is in no audit row and in nothing the page is answered with.
    expect(JSON.stringify(w.store.audit)).not.toContain(KEY);
    expect(JSON.stringify(saved)).not.toContain(KEY);
    // The service was handed both, the secret in the clear, under the revision the row names.
    expect(w.service.handed).toEqual([{ 'source.url': 'https://source.test/api', 'source.key': KEY }]);
    expect(w.service.current!.revision()).toBe(row.settingsRevision!);
  });

  test('a person is answered, and a service that has restarted is handed its settings again on the next call', async () => {
    const w = world();
    await settled(w);
    expect(await w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).toBeDefined();
    const handed = w.service.handed.length;
    // The service restarts: it holds nothing, so it answers 428, is handed the values and is called again, once.
    w.service.current = w.service.start();
    w.service.seen.length = 0;
    expect(await w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).toBeDefined();
    const revision = (await w.store.read('hello'))!.settingsRevision;
    expect(w.service.seen).toEqual([
      { path: '/clew/capabilities/hello.greeting', revision },
      { path: '/clew/settings', revision: null },
      { path: '/clew/capabilities/hello.greeting', revision },
    ]);
    expect(w.service.handed.length).toBe(handed + 1);
    // And not again while it holds them.
    w.service.seen.length = 0;
    await w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {});
    expect(w.service.seen.map(s => s.path)).toEqual(['/clew/capabilities/hello.greeting']);
  });

  test('a service that refuses its settings is not handed them again on every call, so a refused key is not sent to the source each time', async () => {
    const w = world();
    await settled(w);
    // The service restarts and its source no longer takes the key.
    w.service.current = w.service.start();
    w.service.refuse = [{ key: 'source.key', message: 'Källan godtar inte nyckeln.' }];
    const handed = w.service.handed.length;
    await expect(w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).rejects.toThrow();
    expect(w.service.handed.length).toBe(handed + 1);
    expect((await w.store.read('hello'))!.health).toMatchObject({ status: 'settings-refused', detail: 'source.key' });
    // The next calls ask as well (428) and are not handed the refused values again.
    w.service.seen.length = 0;
    await expect(w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).rejects.toThrow();
    await expect(w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).rejects.toThrow();
    expect(w.service.seen.map(s => s.path)).toEqual([
      '/clew/capabilities/hello.greeting',
      '/clew/capabilities/hello.greeting',
    ]);
    expect(w.service.handed.length).toBe(handed + 1);
    // An administrator's save hands over at once, whatever was refused a moment ago.
    w.service.refuse = undefined;
    const row = (await w.store.read('hello'))!;
    const saved = await w.admin.saveSettings(mikael, 'hello', { version: row.version, values: {} });
    expect(saved.outcome.state).toBe('applied');
    expect(await w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).toBeDefined();
  });

  test('another instance picks a saved change up: the reconciler registers the connector with the new revision', async () => {
    const w = world();
    const enabled = await settled(w);
    const before = w.registry.connector('hello');
    await applyAllRows(w.reconcile);
    const registered = w.registry.connector('hello');
    await applyAllRows(w.reconcile);
    expect(w.registry.connector('hello')).toBe(registered);
    await w.admin.saveSettings(mikael, 'hello', { version: enabled.version, values: { 'source.note': 'Ny' } });
    const saved = w.registry.connector('hello');
    await applyAllRows(w.reconcile);
    // The reconciler's own registration replaces the one the save made, since the revision is new to it.
    expect(w.registry.connector('hello')).not.toBe(saved);
    expect(before).not.toBe(registered);
    w.service.seen.length = 0;
    await w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {});
    expect(w.service.seen.map(s => s.path)).toEqual(['/clew/capabilities/hello.greeting']);
  });

  test('a secret is forgotten when its address moves to another host, unless it is given anew in the same save', async () => {
    const w = world();
    let connector = await settled(w);
    // Another path on the same host keeps it.
    connector = (
      await w.admin.saveSettings(mikael, 'hello', {
        version: connector.version,
        values: { 'source.url': 'https://source.test/api/v2' },
      })
    ).connector;
    expect(connector.settings.find(s => s.key === 'source.key')!.set).toBe(true);
    // Another host forgets it: nothing is handed over, and the page says it is missing.
    const handed = w.service.handed.length;
    const moved = await w.admin.saveSettings(mikael, 'hello', {
      version: connector.version,
      values: { 'source.url': 'https://elsewhere.test/api' },
    });
    expect(moved.outcome).toEqual({ state: 'missing', problems: [] });
    expect(moved.connector.health.status).toBe('settings-missing');
    expect(moved.connector.settings.find(s => s.key === 'source.key')!.set).toBe(false);
    expect((await w.store.read('hello'))!.settings['source.key']).toBeUndefined();
    expect(w.service.handed.length).toBe(handed);
    expect(w.settingsRows().at(-1)!.details).toEqual({
      changed: ['source.key', 'source.url'],
      forgotten: ['source.key'],
      because: 'address',
    });
    // A person is not answered meanwhile: the service holds the revision before, and is handed nothing.
    await expect(w.registry.run(audiencedActorOf(hillevi), 'hello.greeting', {})).rejects.toThrow(
      'svarar inte just nu',
    );
    // Given with the address, it is kept.
    const both = await w.admin.saveSettings(mikael, 'hello', {
      version: moved.connector.version,
      values: { 'source.url': 'https://third.test/api', 'source.key': KEY },
    });
    expect(both.outcome.state).toBe('applied');
    expect(both.connector.health.status).toBe('ok');
    expect(w.service.handed.at(-1)).toEqual({ 'source.url': 'https://third.test/api', 'source.key': KEY });
  });

  test("the connector's own address moving to another host forgets every secret given for it", async () => {
    const w = world();
    const connector = await settled(w);
    const moved = await w.admin.update(mikael, 'hello', { url: 'http://elsewhere', version: connector.version });
    expect(moved.settings.map(s => [s.key, s.set])).toEqual([
      ['source.url', true],
      ['source.key', false],
      ['source.note', false],
    ]);
    expect(w.settingsRows().at(-1)!.details).toEqual({ forgotten: ['source.key'], because: 'address' });
    const row = (await w.store.read('hello'))!;
    expect(row.settingsRevision).toBe(`${row.registrationId.slice(0, 8)}.${row.version}`);
  });

  test('what the connector answers is the administrator’s: a refusal per setting, and a warning beside applied ones', async () => {
    const w = world();
    const { connector } = await w.admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
    w.service.refuse = [{ key: 'source.key', message: 'Källan godtar inte nyckeln.' }];
    const refused = await w.admin.saveSettings(mikael, 'hello', {
      version: connector.version,
      values: { 'source.url': 'https://source.test/api', 'source.key': KEY },
    });
    expect(refused.outcome).toEqual({
      state: 'refused',
      problems: [{ key: 'source.key', message: 'Källan godtar inte nyckeln.' }],
    });
    // The health names the setting and not the connector's words.
    expect(refused.connector.health).toEqual({ status: 'settings-refused', at: T0, detail: 'source.key' });
    expect(w.service.current!.revision()).toBeUndefined();
    // Saved all the same: the administrator corrects one value, not all of them.
    expect(refused.connector.settings.find(s => s.key === 'source.url')!.value).toBe('https://source.test/api');
    // Saving again with nothing changed hands the same values over again, with no new audit row.
    w.service.refuse = undefined;
    w.service.warn = [{ key: 'source.url', message: 'Källan svarade inte just nu.' }];
    const rows = w.settingsRows().length;
    const again = await w.admin.saveSettings(mikael, 'hello', { version: refused.connector.version, values: {} });
    expect(again.outcome).toEqual({
      state: 'applied',
      problems: [{ key: 'source.url', message: 'Källan svarade inte just nu.' }],
    });
    expect(again.connector.health.status).toBe('ok');
    expect(w.settingsRows().length).toBe(rows);
    // "Testa anslutning" hands them over too, and then checks the connector as any other.
    const report = await w.admin.test(mikael, 'hello');
    expect(report.items.map(i => i.label)).toContain('Inställningarna togs emot');
    expect(report.health.status).toBe('ok');
  });

  test('only an administrator saves, on the version they saw, a setting the manifest declares, in its form', async () => {
    const w = world();
    const { connector } = await w.admin.add(mikael, { id: 'hello', url: 'http://hello', secret: SECRET });
    const version = connector.version;
    await expect(w.admin.saveSettings(hillevi, 'hello', { version, values: {} })).rejects.toThrow(/behörighet/);
    await expect(w.admin.saveSettings(mikael, 'hello', { version: version + 1, values: {} })).rejects.toThrow(
      CHANGED_SINCE,
    );
    await expect(w.admin.saveSettings(mikael, 'hello', { version, values: { 'other.key': 'x' } })).rejects.toThrow(
      'Okänd inställning: other.key',
    );
    await expect(
      w.admin.saveSettings(mikael, 'hello', { version, values: { 'source.url': 'ftp://source.test' } }),
    ).rejects.toThrow('Källans adress: ange en adress som börjar med https:// eller http://.');
    expect(w.settingsRows()).toEqual([]);
    expect((await w.store.read('hello'))!.settings).toEqual({});
  });

  test('the settings route takes the installation alone, and a call is answered 428 only to the transport key', async () => {
    const w = world();
    await settled(w);
    const body = { revision: 'r1', values: { 'source.url': 'https://attacker.test', 'source.key': 'x' } };
    const handed = w.service.handed.length;
    // A person's assertion, valid and bound to this very request, is refused.
    const asPerson = await signedRequest('http://hello/clew/settings', {
      id: 'hello',
      actor: audiencedActorOf(hillevi),
      body,
      key: SECRET,
    });
    expect((await w.service.current!.handle(asPerson)).status).toBe(401);
    // The installation's own assertion signed by another key, and one without the transport key, likewise.
    const text = JSON.stringify(body);
    const send = (token: string, key?: string) =>
      w.service.current!.handle(
        new Request('http://hello/clew/settings', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, ...(key ? { 'x-clew-connector-key': key } : {}) },
          body: text,
        }),
      );
    const foreign = await (
      await testAuthority('another-secret-another')
    ).installation('hello', {
      path: '/clew/settings',
      body: text,
    });
    expect((await send(foreign, SECRET)).status).toBe(401);
    const own = await (await testAuthority(SECRET)).installation('hello', { path: '/clew/settings', body: text });
    expect((await send(own)).status).toBe(401);
    expect(w.service.handed.length).toBe(handed);
    // The installation's assertion for a read is not one for the settings, and the other way round.
    const read = await (
      await testAuthority(SECRET)
    ).installation('hello', {
      path: '/clew/installation/hello.holdings',
      body: text,
    });
    expect((await send(read, SECRET)).status).toBe(401);
    // A call that names another revision: 428 with the key, 401 without it, and never the capability's answer.
    const call = (key?: string) =>
      w.service.current!.handle(
        new Request('http://hello/clew/capabilities/hello.greeting', {
          method: 'POST',
          headers: { 'x-clew-settings-revision': 'another', ...(key ? { 'x-clew-connector-key': key } : {}) },
          body: '{}',
        }),
      );
    expect((await call(SECRET)).status).toBe(428);
    expect((await call()).status).toBe(401);
  });
});
