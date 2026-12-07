import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import type { AuthenticatedContext } from '@clew/contracts';
import { TOOL_REFUSAL_FIELDS_MAX, type ToolDeclaration, type ToolRunAnswer } from '@clew/contracts/tools';
import {
  TOOL_RUN_BODY_MAX,
  ToolPageSchema,
  ToolRunChangedSchema,
  ToolRunRefusedSchema,
  ToolRunStartedSchema,
  ToolRunStateAnswerSchema,
  ToolsListingSchema,
} from '@clew/contracts/tools-api';
import { checkContract, DocumentBundleSchema } from '../../packages/contracts/src/index';
import { CapabilityError, ToolRunError, type Connector } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { registryToolSources } from '../../apps/server/src/connectors/tools';
import { memoryToolStore } from '../../apps/server/src/modules/tools/adapters/memory';
import { toolUsecases } from '../../apps/server/src/modules/tools/usecases';
import { toolRoutes } from '../../apps/server/src/routes/tools';
import { attachment, safeName } from '../../apps/server/src/routes/download-name';
import { createConnector, manifest } from '../../connectors/communication/connector.mjs';
import { memoryState } from '../../connectors/communication/state.mjs';
import { assertionFor, testJwks } from '../connector-authority';
import { FIXTURE_SECRET, fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * Tools over HTTP (D166), as the browser reaches them at `/api/tools`: the routes over the use cases over the registry,
 * with the communication fixture run in-process behind the protocol, as the development stack runs it. What the person
 * may list and run, a tool's form, a start that is done at once and one that runs on, a repeated press, a stale form,
 * refused values, a run that is another person's, its result, its document and its release; that only a person's press
 * starts a run and writes the one audit row a start has (`tool.run`), with no value in it; and that every answer holds
 * nothing for a cache. Then the start's other endings over sources of the test's own: a source's refusal, a tool
 * published again, a source that does not answer, and a store that does not write.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/tools',
  OIDC_CLIENT_ID: 'clew-tools-test',
  OIDC_CLIENT_SECRET: 'synthetic-secret',
  PUBLIC_URL: 'https://clew.example.test',
};
const previous: Record<string, string | undefined> = {};
beforeAll(() => {
  for (const [k, v] of Object.entries(settings)) {
    previous[k] = process.env[k];
    process.env[k] = v;
  }
  delete process.env.FRONTEND_ORIGINS;
});
afterAll(() => {
  for (const [k, v] of Object.entries(previous))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});
const ORIGIN = 'https://clew.example.test';
const CSRF = 'csrf-1';
const UNKNOWN = { error: 'Okänd adress.' };
/** Values no audit row, log line or answer but the person's own may hold. */
const SECRET_TITLE = 'Vattenavstängning på Hemlighetsgatan';
const SECRET_BODY = 'Vattnet stängs av på tisdag mellan nio och tolv.';
const mailingValues = {
  title: SECRET_TITLE,
  body: SECRET_BODY,
  template: 'disruption',
  channels: ['letter'],
  copies: 120,
  areas: ['Skönsmon'],
};

const persona = (id: string, unitId: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: unitId,
  role: 'employee',
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v' }),
});
const people: Record<string, AuthenticatedContext> = {
  hillevi: persona('hillevi', 'unit-skola'),
  hassan: persona('hassan', 'unit-omsorg'),
};
const read = async (raw: string | undefined): Promise<Session> => {
  const context = raw ? people[raw] : undefined;
  if (!context) throw new AuthError(401, 'expired');
  return { context, csrfToken: CSRF, sessionKey: 'key', policyVersion: 'version', row: {} } as never;
};
const headers = (as: string, extra: Record<string, string> = {}) => ({
  cookie: `__Host-clew-session=${as}`,
  origin: ORIGIN,
  'x-csrf-token': CSRF,
  'content-type': 'application/json',
  ...extra,
});

/** The routes over the registry, the communication fixture (its summary done in 50 ms) and the HR fixture, which has no tools. */
function stack() {
  const registry = new Registry();
  const service = createConnector({
    jwks: testJwks,
    secret: FIXTURE_SECRET,
    state: memoryState(),
    summaryMs: 50,
  });
  const fetch: FetchLike = (input, init) => service.handle(new Request(input, init));
  registry.register(
    remoteConnector(parseManifest(manifest, 'communication'), {
      url: 'http://communication',
      key: FIXTURE_SECRET,
      assert: assertionFor('communication', FIXTURE_SECRET),
      fetch,
    }),
  );
  for (const c of fixtureConnectors({ only: ['hr'] }).connectors) registry.register(c);
  const store = memoryToolStore();
  let at = Date.parse('2026-12-03T09:00:00Z');
  const usecases = toolUsecases({ sources: registryToolSources(registry), store, clock: () => new Date((at += 7)) });
  const routes = toolRoutes({ tools: usecases, guard: protectedRoute(read) });
  const get = (path: string, as = 'hillevi') => routes.request('http://clew.test' + path, { headers: headers(as) });
  const post = (path: string, body?: unknown, as = 'hillevi', extra: Record<string, string> = {}) =>
    routes.request('http://clew.test' + path, {
      method: 'POST',
      headers: headers(as, extra),
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  /** The version of a tool's form as its page reads it now: what the browser sends back with a start. */
  const version = async (tool: string): Promise<string> =>
    (await (await get('/communication/' + tool)).json()).declaration.version;
  return { registry, store, usecases, get, post, version };
}
const press = () => crypto.randomUUID();
const noStore = (response: Response) => expect(response.headers.get('cache-control')).toContain('no-store');

describe('the tools routes (D166) over the communication fixture', () => {
  test('the listing has the tools the person may run now, across connectors, and holds nothing for a cache', async () => {
    const s = stack();
    const response = await s.get('/');
    expect(response.status).toBe(200);
    noStore(response);
    const listing = await response.json();
    expect(checkContract(ToolsListingSchema, listing)).toBe(true);
    expect(listing.complete).toBe(true);
    expect(listing.tools.map((t: { connector: string; ref: string }) => `${t.connector}:${t.ref}`)).toEqual([
      'communication:mailing',
      'communication:summary',
    ]);
    expect(listing.tools[0]).toMatchObject({ name: 'Utskick', source: 'Kommunikation', model: false, kept: false });
  });

  test("a tool's page is its declaration read now and its system's name; anything the person may not reach is 404", async () => {
    const s = stack();
    const response = await s.get('/communication/mailing');
    expect(response.status).toBe(200);
    noStore(response);
    const page = await response.json();
    expect(checkContract(ToolPageSchema, page)).toBe(true);
    expect(page.source).toBe('Kommunikation');
    expect(page.declaration).toMatchObject({ ref: 'mailing', answer: { kind: 'document' } });
    // A tool nobody made, a connector with no tools, one nobody registered and an address no tool can have.
    for (const path of ['/communication/nothing', '/hr/mailing', '/nobody/mailing', '/Communication/mailing']) {
      const refused = await s.get(path);
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual(UNKNOWN);
    }
    // A connector whose tools an administrator switched off is the same.
    s.registry.govern('communication', {
      ...s.registry.governance('communication'),
      capabilities: { 'communication.tools': { enabled: false } },
    });
    expect((await s.get('/communication/mailing')).status).toBe(404);
    expect((await (await s.get('/')).json()).tools).toEqual([]);
  });

  test('a mailing is done within its start: the document comes back, and the start writes its two audit rows with no value', async () => {
    const s = stack();
    const operationId = press();
    const version = await s.version('mailing');
    const response = await s.post('/communication/mailing/runs', { version, values: mailingValues, operationId });
    expect(response.status).toBe(200);
    noStore(response);
    const started = await response.json();
    expect(checkContract(ToolRunStartedSchema, started)).toBe(true);
    expect(started.state).toBe('done');
    expect(checkContract(DocumentBundleSchema, started.result)).toBe(true);
    expect(started.result.ref).toBe(started.run);

    const names = { connector: 'communication', tool: 'mailing', version, operation: operationId };
    expect(s.store.rows).toEqual([
      { actor: 'person:hillevi', action: 'tool.sent', subject: 'tool:communication:mailing', details: names },
      {
        actor: 'person:hillevi',
        action: 'tool.ended',
        subject: 'tool:communication:mailing',
        details: { ...names, outcome: 'done', run: started.run, ms: expect.any(Number) },
      },
    ]);
    const written = JSON.stringify(s.store.rows);
    for (const value of [SECRET_TITLE, SECRET_BODY, 'Skönsmon', 'disruption', 'Utskick.pdf'])
      expect(written).not.toContain(value);

    // The same press again is the same run: its start was sent and ended so once, and nothing more is written.
    const again = await (
      await s.post('/communication/mailing/runs', { version, values: mailingValues, operationId })
    ).json();
    expect(again.run).toBe(started.run);
    expect(s.store.rows).toHaveLength(2);
  });

  test("the result, a document's bytes and the release, as the person who started the run and nobody else", async () => {
    const s = stack();
    const started = await (
      await s.post('/communication/mailing/runs', {
        version: await s.version('mailing'),
        values: mailingValues,
        operationId: press(),
      })
    ).json();
    const run = started.run as string;
    const doc = started.result.documents[0];

    const result = await s.get(`/communication/mailing/runs/${run}/result`);
    expect(result.status).toBe(200);
    noStore(result);
    expect(await result.json()).toEqual(started.result);

    const query = `revision=${encodeURIComponent(started.result.revision)}&documentRevision=${encodeURIComponent(doc.revision)}`;
    const bytes = await s.get(`/communication/mailing/runs/${run}/documents/${doc.id}?${query}`);
    expect(bytes.status).toBe(200);
    expect(bytes.headers.get('content-type')).toBe('application/pdf');
    expect(bytes.headers.get('content-disposition')).toBe("attachment; filename*=UTF-8''Utskick.pdf");
    expect(bytes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(bytes.headers.get('content-security-policy')).toBe("default-src 'none'; sandbox");
    noStore(bytes);
    const body = new Uint8Array(await bytes.arrayBuffer());
    expect(body.length).toBe(doc.size);
    expect(new TextDecoder().decode(body.slice(0, 5))).toBe('%PDF-');
    // A document of a revision the result no longer has is refused, and a query without one is not read.
    expect(
      (await s.get(`/communication/mailing/runs/${run}/documents/${doc.id}?revision=x&documentRevision=y`)).status,
    ).toBe(400);
    expect((await s.get(`/communication/mailing/runs/${run}/documents/${doc.id}`)).status).toBe(400);
    // A tool whose answer is no document has none, whatever the run.
    expect((await s.get(`/communication/summary/runs/${run}/documents/${doc.id}?${query}`)).status).toBe(404);

    // Another person is told the run does not exist: its state, its result and its document.
    for (const path of [
      `/communication/runs/${run}`,
      `/communication/mailing/runs/${run}/result`,
      `/communication/mailing/runs/${run}/documents/${doc.id}?${query}`,
    ])
      expect((await s.get(path, 'hassan')).status).toBe(404);

    const state = await s.get(`/communication/runs/${run}`);
    expect(state.status).toBe(200);
    expect(await state.json()).toEqual({ state: 'done' });

    // The release erases a run that is not kept; asked again, it is still done. Then nothing of the run is left.
    const released = await s.post(`/communication/runs/${run}/release`);
    expect(released.status).toBe(204);
    noStore(released);
    expect((await s.post(`/communication/runs/${run}/release`)).status).toBe(204);
    expect((await s.get(`/communication/mailing/runs/${run}/result`)).status).toBe(404);
    expect((await s.get(`/communication/mailing/runs/${run}/documents/${doc.id}?${query}`)).status).toBe(404);
    expect((await s.get(`/communication/runs/${run}`)).status).toBe(404);
    // Reads and releases write no audit row: the start's two are the only ones.
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended']);
  });

  test('a summary runs on: the start answers running, the state is asked until done, and the result is Markdown', async () => {
    const s = stack();
    const started = await (
      await s.post('/communication/summary/runs', {
        version: await s.version('summary'),
        values: { text: 'Första meningen. Andra meningen. Tredje meningen.', length: 'short' },
        operationId: press(),
      })
    ).json();
    // How far it has come passes through as the source said it (D166, amended 2026-12-03): waiting to start.
    expect(started).toEqual({ run: expect.any(String), state: 'running', progress: { done: 0, of: 3 } });
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended']);
    expect(s.store.rows[1]!.details).toMatchObject({ tool: 'summary', outcome: 'running', run: started.run });
    let state: { state: string } = { state: 'running' };
    for (let i = 0; i < 50 && state.state === 'running'; i++) {
      await new Promise(resolve => setTimeout(resolve, 20));
      const response = await s.get(`/communication/runs/${started.run}`);
      noStore(response);
      state = await response.json();
      expect(checkContract(ToolRunStateAnswerSchema, state)).toBe(true);
    }
    expect(state).toEqual({ state: 'done' });
    const result = await (await s.get(`/communication/summary/runs/${started.run}/result`)).json();
    expect(typeof result.text).toBe('string');
    expect(JSON.stringify(s.store.rows)).not.toContain('Första meningen');
    // No audit row holds how far a run came.
    expect(JSON.stringify(s.store.rows)).not.toContain('progress');
  });

  test("a run's state passes its progress through while it runs, as the source said it, and holds none for a cache", async () => {
    // A summary that only the tool clock would end: every state answer is running, with its steps as the source says.
    const registry = new Registry();
    let clock = Date.parse('2026-12-03T09:00:00Z');
    const service = createConnector({
      jwks: testJwks,
      secret: FIXTURE_SECRET,
      state: memoryState(),
      summaryMs: 600_000,
      toolClock: () => clock,
    });
    registry.register(
      remoteConnector(parseManifest(manifest, 'communication'), {
        url: 'http://communication',
        key: FIXTURE_SECRET,
        assert: assertionFor('communication', FIXTURE_SECRET),
        fetch: (input, init) => service.handle(new Request(input, init)),
      }),
    );
    const store = memoryToolStore();
    const usecases = toolUsecases({ sources: registryToolSources(registry), store, clock: () => new Date(clock) });
    const routes = toolRoutes({ tools: usecases, guard: protectedRoute(read) });
    const get = (path: string) => routes.request('http://clew.test' + path, { headers: headers('hillevi') });
    const page = await (await get('/communication/summary')).json();
    const started = await (
      await routes.request('http://clew.test/communication/summary/runs', {
        method: 'POST',
        headers: headers('hillevi'),
        body: JSON.stringify({
          version: page.declaration.version,
          values: { text: 'En mening.', length: 'short' },
          operationId: press(),
        }),
      })
    ).json();
    clock += 300_000;
    const response = await get(`/communication/runs/${started.run}`);
    noStore(response);
    const state = await response.json();
    expect(state).toEqual({ state: 'running', progress: { done: 1, of: 3, label: 'Väljer det viktigaste' } });
    expect(checkContract(ToolRunStateAnswerSchema, state)).toBe(true);
    expect(JSON.stringify(store.rows)).not.toContain('progress');
    expect(JSON.stringify(store.rows)).not.toContain('Väljer');
    service.close();
  });

  test('a form drawn from another version is 409 with the tool as it is now, and nothing runs or is written', async () => {
    const s = stack();
    const response = await s.post('/communication/mailing/runs', {
      version: '0',
      values: mailingValues,
      operationId: press(),
    });
    expect(response.status).toBe(409);
    noStore(response);
    const changed = await response.json();
    expect(checkContract(ToolRunChangedSchema, changed)).toBe(true);
    expect(changed).toMatchObject({
      changed: true,
      declaration: { ref: 'mailing', version: await s.version('mailing') },
    });
    expect(s.store.rows).toEqual([]);
  });

  test('values that do not fit the form are 400 with a Swedish line at each field, and nothing is sent or written', async () => {
    const s = stack();
    const response = await s.post('/communication/mailing/runs', {
      version: await s.version('mailing'),
      values: { ...mailingValues, title: '  ', copies: 0, template: 'poster' },
      operationId: press(),
    });
    expect(response.status).toBe(400);
    noStore(response);
    const refused = await response.json();
    expect(checkContract(ToolRunRefusedSchema, refused)).toBe(true);
    expect(refused).toEqual({
      error: 'Formuläret behöver rättas.',
      fields: [
        { name: 'title', message: 'Fyll i fältet.' },
        { name: 'template', message: 'Välj ett av alternativen.' },
        { name: 'copies', message: 'Minst 1.' },
      ],
    });
    expect(s.store.rows).toEqual([]);
  });

  test('a body that is not a start, too large, or sent without the session token is refused before anything is read', async () => {
    const s = stack();
    for (const body of [
      {},
      { version: '1', values: mailingValues },
      { version: '1', values: mailingValues, operationId: 'not-a-uuid' },
      { version: '1', values: mailingValues, operationId: press(), actor: 'someone-else' },
      'not json',
    ]) {
      const response = await s.post('/communication/mailing/runs', body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
    const large = await s.post(
      '/communication/mailing/runs',
      JSON.stringify({ version: '1', values: { body: 'x'.repeat(TOOL_RUN_BODY_MAX) }, operationId: press() }),
    );
    expect(large.status).toBe(400);
    expect(await large.json()).toEqual({ error: 'För stor förfrågan.' });
    const forged = await s.post(
      '/communication/mailing/runs',
      { version: await s.version('mailing'), values: mailingValues, operationId: press() },
      'hillevi',
      { 'x-csrf-token': 'wrong' },
    );
    expect(forged.status).toBe(403);
    expect(s.store.rows).toEqual([]);
  });

  test('without a session nothing is answered', async () => {
    const s = stack();
    expect((await s.get('/', 'nobody')).status).toBe(401);
    expect((await s.get('/communication/mailing', 'nobody')).status).toBe(401);
  });
});

/** A declaration of the test's own, for a source that ends a start as the fixture does not. */
const declaration: ToolDeclaration = {
  ref: 'letter',
  version: '2',
  name: 'Brev',
  model: false,
  kept: false,
  fields: [{ kind: 'text', name: 'title', label: 'Rubrik', required: true }],
  files: [],
  answer: { kind: 'text' },
};
const OPERATION = 'c9f1f7f2-5d1e-4c1b-9a51-1f0d2b3c4d5e';
const NAMES = { connector: 'brev', tool: 'letter', version: '2', operation: OPERATION };
/** A document of 199 letters and an emoji as its name, and its bytes. */
const PDF = new TextEncoder().encode('%PDF-1.7 brev');
const LONG_NAME = 'a'.repeat(198) + '😀';
const bundle = (run: string) => ({
  ref: run,
  revision: 'r',
  title: 'Brev',
  documents: [
    {
      id: 'd1',
      revision: 'r1',
      title: 'Brev',
      filename: LONG_NAME,
      mediaType: 'application/pdf' as const,
      size: PDF.length,
      sha256: createHash('sha256').update(PDF).digest('hex'),
      required: true,
    },
  ],
});
interface Source {
  registry: Registry;
  /** The declaration the source answers now; a start may change it, as a tool published again. */
  current: { declaration: ToolDeclaration };
}
/**
 * The routes over the registry and a source of the test's own, in process, with the tools profile: every start, result
 * and document goes through the registry's own checks, `beforeDispatch` and the errors it throws after a run started,
 * so what is tested is the path the server runs. `start` is what the source does with a start that reaches it.
 */
function stubbed(
  start: (source: Source) => Promise<ToolRunAnswer>,
  options: { declaration?: ToolDeclaration; result?: (run: string) => unknown } = {},
) {
  const store = memoryToolStore();
  const calls = { starts: 0, released: [] as string[], rowsAtStart: [] as unknown[] };
  const logs: unknown[][] = [];
  const registry = new Registry();
  const current = { declaration: options.declaration ?? declaration };
  const capability = (name: string, input: object, run: (input: any) => Promise<unknown>) => ({
    name,
    kind: 'read' as const,
    title: 'Brev',
    description: 'Brevsystemets verktyg.',
    input: input as never,
    output: {} as never,
    model: false,
    scope: {},
    run: (_actor: unknown, input: unknown) => run(input),
  });
  const connector: Connector = {
    id: 'brev',
    kind: 'passthrough',
    source: 'Brevsystemet',
    areas: [],
    capabilities: [
      capability('brev.tools', { type: 'object' }, async () => ({ tools: [] })),
      capability(
        'brev.tool',
        { type: 'object', properties: { tool: { type: 'string' } } },
        async () => current.declaration,
      ),
      capability(
        'brev.toolResult',
        { type: 'object', properties: { run: { type: 'string' } } },
        async (input: { run: string }) => (options.result ? options.result(input.run) : { text: 'ok' }),
      ),
    ],
    documents: async () => ({ bytes: PDF, mediaType: 'application/pdf', revision: 'r1' }),
    tools: {
      list: 'brev.tools',
      describe: 'brev.tool',
      result: 'brev.toolResult',
      start: async () => {
        calls.starts++;
        // What the store holds when the start leaves Clew: a process that dies now leaves this behind.
        calls.rowsAtStart.push(structuredClone(store.rows));
        return start({ registry, current });
      },
      state: async () => ({ state: 'done' }),
      release: async (_actor, run) => {
        calls.released.push(run);
      },
      file: async () => {
        throw new CapabilityError('Okänd adress.', 'not-found');
      },
    },
  };
  registry.register(connector);
  const usecases = toolUsecases({
    sources: registryToolSources(registry),
    store,
    clock: () => new Date('2026-12-03T09:00:00Z'),
    log: (...line) => logs.push(line),
  });
  const routes = toolRoutes({ tools: usecases, guard: protectedRoute(read) });
  const post = (values: Record<string, string>, operationId = OPERATION) =>
    routes.request('http://clew.test/brev/letter/runs', {
      method: 'POST',
      headers: headers('hillevi'),
      body: JSON.stringify({ version: '2', values, operationId }),
    });
  const get = (path: string) => routes.request('http://clew.test' + path, { headers: headers('hillevi') });
  return { store, calls, logs, post, get, current };
}
/** No value, file name or result of the test's in the rows or the log lines. */
const nothingOf = (s: { store: { rows: unknown[] }; logs: unknown[][] }, ...values: string[]) => {
  const written = JSON.stringify([s.store.rows, s.logs]);
  for (const value of values) expect(written).not.toContain(value);
};
const done =
  (text = 'Hemligt svar') =>
  async (): Promise<ToolRunAnswer> => ({
    run: 'r-1',
    state: 'done',
    result: { text },
  });

describe('a start is recorded as sent before it leaves Clew, and how it ended after (D166 item 9, D45/D47)', () => {
  test("the sent row is written in the registry's last step before the start is sent, so a process that dies then leaves it", async () => {
    const s = stubbed(done());
    expect((await s.post({ title: 'Hemlig rubrik' })).status).toBe(200);
    expect(s.calls.rowsAtStart).toEqual([
      [{ actor: 'person:hillevi', action: 'tool.sent', subject: 'tool:brev:letter', details: NAMES }],
    ]);
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended']);
    expect(s.store.rows[1]!.details).toEqual({ ...NAMES, outcome: 'done', run: 'r-1', ms: 0 });
    nothingOf(s, 'Hemlig rubrik', 'Hemligt svar');
  });

  test('a sent row that cannot be written sends nothing', async () => {
    const s = stubbed(done());
    s.store.failing.sent = true;
    const response = await s.post({ title: 'Hemlig rubrik' });
    expect(response.status).toBe(503);
    expect(s.calls.starts).toBe(0);
    expect(s.store.rows).toEqual([]);
  });

  test('an ending that cannot be written still answers the person, is logged without a value, and a repeat starts no second run', async () => {
    const s = stubbed(done());
    s.store.failing.ended = true;
    const response = await s.post({ title: 'Hemlig rubrik' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ run: 'r-1', state: 'done', result: { text: 'Hemligt svar' } });
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent']);
    expect(s.logs).toEqual([
      [
        'how a tool start ended was not recorded',
        { connector: 'brev', tool: 'letter', operation: OPERATION, outcome: 'done', error: 'Error' },
      ],
    ]);
    // The person got the result, so the server sends no release: their page does.
    expect(s.calls.released).toEqual([]);
    // A repeat of the same press is the same run: no second sent row, and now its ending.
    s.store.failing.ended = false;
    expect((await s.post({ title: 'Hemlig rubrik' })).status).toBe(200);
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended']);
    nothingOf(s, 'Hemlig rubrik', 'Hemligt svar');
  });

  test("a result out of the declaration's shape is withheld, recorded with its run, and released when the tool is not kept", async () => {
    // The declaration answers text; the source answers a value, which Clew does not pass on.
    const value = async (): Promise<ToolRunAnswer> => ({
      run: 'r-7',
      state: 'done',
      result: { value: { hemligt: 1 } },
    });
    const s = stubbed(value);
    const response = await s.post({ title: 'Hemlig rubrik' });
    expect(response.status).toBe(503);
    expect(s.store.rows[1]).toEqual({
      actor: 'person:hillevi',
      action: 'tool.ended',
      subject: 'tool:brev:letter',
      details: { ...NAMES, outcome: 'unavailable', code: 'unavailable', run: 'r-7', ms: 0 },
    });
    expect(s.calls.released).toEqual(['r-7']);
    nothingOf(s, 'Hemlig rubrik', 'hemligt');
    // A kept tool's run stays in its source, as the person's.
    const kept = stubbed(value, { declaration: { ...declaration, kept: true } });
    expect((await kept.post({ title: 'Rubrik' })).status).toBe(503);
    expect(kept.store.rows[1]!.details).toMatchObject({ outcome: 'unavailable', run: 'r-7' });
    expect(kept.calls.released).toEqual([]);
  });

  test('a run whose person lost access while the source answered is recorded with its run, and its release is refused as theirs', async () => {
    const s = stubbed(async ({ registry }) => {
      registry.govern('brev', { ...registry.governance('brev'), state: 'disabled' });
      return { run: 'r-9', state: 'running' };
    });
    const response = await s.post({ title: 'Hemlig rubrik' });
    expect(response.status).toBe(404);
    expect(s.store.rows[1]!.details).toEqual({ ...NAMES, outcome: 'not-found', code: 'not-found', run: 'r-9', ms: 0 });
    // The release goes as the person, who may no longer reach the system: it is refused, and said without a value.
    expect(s.calls.released).toEqual([]);
    expect(s.logs).toEqual([
      [
        'a tool run nobody will read was not released',
        { connector: 'brev', tool: 'letter', operation: OPERATION, error: 'CapabilityError' },
      ],
    ]);
  });

  test("Clew's own refusals before anything is sent write no row: a file the form needs, a stale form, values that do not fit", async () => {
    const withFile = stubbed(done(), {
      declaration: {
        ...declaration,
        files: [
          {
            name: 'bilaga',
            label: 'Bilaga',
            required: true,
            maxFiles: 1,
            maxBytes: 1000,
            mediaTypes: ['application/pdf'],
          },
        ],
      },
    });
    const refused = await withFile.post({ title: 'Rubrik' });
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({
      error: 'Formuläret behöver rättas.',
      fields: [{ name: 'bilaga', message: 'Lägg till en fil.' }],
    });
    const stale = stubbed(done(), { declaration: { ...declaration, version: '3' } });
    expect((await stale.post({ title: 'Rubrik' })).status).toBe(409);
    const empty = stubbed(done());
    const fields = await empty.post({ title: '  ', other: 'x' });
    expect(fields.status).toBe(400);
    expect((await fields.json()).fields.map((f: { name: string }) => f.name)).toEqual(['title', 'other']);
    for (const s of [withFile, stale, empty]) {
      expect(s.calls.starts).toBe(0);
      expect(s.store.rows).toEqual([]);
    }
  });

  test('repeats of one press sent at once write one sent row and one ending', async () => {
    const s = stubbed(async () => {
      await new Promise(resolve => setTimeout(resolve, 5));
      return { run: 'r-1', state: 'running' };
    });
    const answers = await Promise.all([1, 2, 3, 4].map(() => s.post({ title: 'Rubrik' })));
    expect(answers.map(a => a.status)).toEqual([200, 200, 200, 200]);
    expect(s.calls.starts).toBe(4);
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended']);
    // Another press is another start, with its own rows.
    await s.post({ title: 'Rubrik' }, '0b8f6a3e-9d0c-4f8e-8a51-2e1d3c4b5a69');
    expect(s.store.rows.map(r => r.action)).toEqual(['tool.sent', 'tool.ended', 'tool.sent', 'tool.ended']);
  });
});

describe('how a start that was sent ended, in its second row', () => {
  test("a source's refusal of the values is 400 with its fields, and the row counts them, never which values", async () => {
    const s = stubbed(async () => {
      throw new ToolRunError('Rubriken finns redan.', 'invalid', [{ name: 'title', message: 'Rubriken finns redan.' }]);
    });
    const response = await s.post({ title: 'Hemlig rubrik' });
    expect(response.status).toBe(400);
    expect(await response.json()).toEqual({
      error: 'Formuläret behöver rättas.',
      fields: [{ name: 'title', message: 'Rubriken finns redan.' }],
    });
    expect(s.store.rows.map(r => r.details)).toEqual([
      NAMES,
      { ...NAMES, outcome: 'refused', code: 'invalid', fields: 1, ms: 0 },
    ]);
    nothingOf(s, 'Hemlig rubrik', 'Rubriken finns redan');
  });

  test("a refusal that names more fields than the browser's contract holds is cut to its bound", async () => {
    const many = Array.from({ length: TOOL_REFUSAL_FIELDS_MAX + 3 }, (_, i) => ({
      name: `f${i}`,
      message: 'Fyll i fältet.',
    }));
    const s = stubbed(async () => {
      throw new ToolRunError('Formuläret behöver rättas.', 'invalid', many);
    });
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(400);
    const refused = await response.json();
    expect(refused.fields).toHaveLength(TOOL_REFUSAL_FIELDS_MAX);
    expect(checkContract(ToolRunRefusedSchema, refused)).toBe(true);
  });

  test('a tool published again while the form was sent is 409 with the new declaration, and the row says changed', async () => {
    const s = stubbed(async ({ current }) => {
      current.declaration = { ...declaration, version: '3' };
      throw new CapabilityError('Formuläret är av en äldre version.', 'invalid');
    });
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(409);
    expect((await response.json()).declaration.version).toBe('3');
    expect(s.store.rows[1]!.details).toEqual({ ...NAMES, outcome: 'changed', ms: 0 });
  });

  test("a source that does not answer is 503 in Clew's words, and the row says unavailable", async () => {
    const s = stubbed(async () => {
      throw new CapabilityError('Internt fel: databasen svarar inte (tabell runs).', 'unavailable');
    });
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Brevsystemet svarar inte just nu.' });
    expect(s.store.rows[1]!.details).toEqual({ ...NAMES, outcome: 'unavailable', code: 'unavailable', ms: 0 });
    nothingOf(s, 'Internt fel');
  });

  test('a failed run is answered with its code, and so is its row', async () => {
    const s = stubbed(async () => ({ run: 'r-1', state: 'failed', code: 'denied' }));
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ run: 'r-1', state: 'failed', code: 'denied' });
    expect(s.store.rows[1]!.details).toMatchObject({ outcome: 'failed', code: 'denied', run: 'r-1' });
  });
});

describe('a result read with the version the run was started from (D166 item 7)', () => {
  test('of a tool published again since, whose result no longer fits, is the 409 of a start with the new declaration', async () => {
    const s = stubbed(done());
    // Published again: it now answers documents, and the run's text no longer fits.
    s.current.declaration = {
      ...declaration,
      version: '3',
      answer: { kind: 'document', mediaTypes: ['application/pdf'] },
    };
    const changed = await s.get('/brev/letter/runs/r-1/result?version=2');
    expect(changed.status).toBe(409);
    noStore(changed);
    const body = await changed.json();
    expect(checkContract(ToolRunChangedSchema, body)).toBe(true);
    expect(body.declaration.version).toBe('3');
    // Without the version, or from the version it is, a result that does not fit is the source failing.
    expect((await s.get('/brev/letter/runs/r-1/result')).status).toBe(503);
    expect((await s.get('/brev/letter/runs/r-1/result?version=3')).status).toBe(503);
    // A result that fits is answered whatever the version, and a version that is none is refused.
    s.current.declaration = declaration;
    expect(await (await s.get('/brev/letter/runs/r-1/result?version=1')).json()).toEqual({ text: 'ok' });
    expect((await s.get('/brev/letter/runs/r-1/result?version=')).status).toBe(400);
  });
});

describe("a document's file name in its download", () => {
  test('is cut at 200 characters as a person counts them, never inside a pair of surrogates, and is well formed', () => {
    const emoji = safeName('a'.repeat(199) + '😀b');
    expect([...emoji]).toHaveLength(200);
    expect(emoji.endsWith('😀')).toBe(true);
    expect(() => encodeURIComponent(emoji)).not.toThrow();
    expect(safeName('\uD800rapport.pdf')).toBe('�rapport.pdf');
    expect(safeName('rapport\uDC00.pdf')).toBe('rapport�.pdf');
    expect(() => encodeURIComponent(safeName('\uDBFF'))).not.toThrow();
    expect(safeName('ett/två"\n.pdf')).toBe('ett_två__.pdf');
    expect(safeName(undefined)).toBe('dokument');
    // The header every download carries: a lone surrogate no longer throws.
    expect(attachment('\uD800.pdf')).toBe("attachment; filename*=UTF-8''" + encodeURIComponent('�.pdf'));
  });

  test('both routes that serve a document name it through the one helper', () => {
    for (const route of ['api.ts', 'tools.ts']) {
      const source = readFileSync(resolve(import.meta.dir, '../../apps/server/src/routes', route), 'utf8');
      expect(source).toMatch(/'Content-Disposition': attachment\(/);
      expect(source).not.toContain("filename*=UTF-8''");
    }
  });

  test('a document of a tool that answers documents is served with its long name, held to the declaration', async () => {
    const s = stubbed(done(), {
      declaration: { ...declaration, answer: { kind: 'document', mediaTypes: ['application/pdf'] } },
      result: run => bundle(run),
    });
    const response = await s.get('/brev/letter/runs/r-1/documents/d1?revision=r&documentRevision=r1');
    expect(response.status).toBe(200);
    expect(response.headers.get('content-disposition')).toBe(
      "attachment; filename*=UTF-8''" + encodeURIComponent(LONG_NAME),
    );
    expect(new Uint8Array(await response.arrayBuffer())).toEqual(PDF);
    // A declaration that answers Word only does not take a PDF; one that answers text has no document.
    s.current.declaration = {
      ...declaration,
      answer: {
        kind: 'document',
        mediaTypes: ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      },
    };
    expect((await s.get('/brev/letter/runs/r-1/documents/d1?revision=r&documentRevision=r1')).status).toBe(503);
    s.current.declaration = declaration;
    expect((await s.get('/brev/letter/runs/r-1/documents/d1?revision=r&documentRevision=r1')).status).toBe(404);
  });
});
