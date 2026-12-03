import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import type { ToolDeclaration } from '@clew/contracts/tools';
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
import { CapabilityError, ToolChangedError, ToolRunError } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { registryToolSources } from '../../apps/server/src/connectors/tools';
import { memoryToolStore } from '../../apps/server/src/modules/tools/adapters/memory';
import type { ToolSources } from '../../apps/server/src/modules/tools/ports';
import { toolUsecases } from '../../apps/server/src/modules/tools/usecases';
import { toolRoutes } from '../../apps/server/src/routes/tools';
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
  return { registry, store, usecases, get, post };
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
    expect(page.declaration).toMatchObject({ ref: 'mailing', version: '1', answer: { kind: 'document' } });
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

  test('a mailing is done within its start: the document comes back, and the start writes its audit row with no value', async () => {
    const s = stack();
    const operationId = press();
    const response = await s.post('/communication/mailing/runs', { version: '1', values: mailingValues, operationId });
    expect(response.status).toBe(200);
    noStore(response);
    const started = await response.json();
    expect(checkContract(ToolRunStartedSchema, started)).toBe(true);
    expect(started.state).toBe('done');
    expect(checkContract(DocumentBundleSchema, started.result)).toBe(true);
    expect(started.result.ref).toBe(started.run);

    expect(s.store.rows).toEqual([
      {
        actor: 'person:hillevi',
        action: 'tool.run',
        subject: 'tool:communication:mailing',
        details: {
          connector: 'communication',
          tool: 'mailing',
          version: '1',
          operation: operationId,
          outcome: 'done',
          run: started.run,
          ms: expect.any(Number),
        },
      },
    ]);
    const written = JSON.stringify(s.store.rows);
    for (const value of [SECRET_TITLE, SECRET_BODY, 'Skönsmon', 'disruption', 'Utskick.pdf'])
      expect(written).not.toContain(value);

    // The same press again is the same run, and its row says so by the operation id.
    const again = await (
      await s.post('/communication/mailing/runs', { version: '1', values: mailingValues, operationId })
    ).json();
    expect(again.run).toBe(started.run);
    expect(s.store.rows).toHaveLength(2);
    expect(s.store.rows[1]!.details).toMatchObject({ operation: operationId, run: started.run, outcome: 'done' });
  });

  test("the result, a document's bytes and the release, as the person who started the run and nobody else", async () => {
    const s = stack();
    const started = await (
      await s.post('/communication/mailing/runs', { version: '1', values: mailingValues, operationId: press() })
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
    // Reads and releases write no audit row: the start's is the only one.
    expect(s.store.rows).toHaveLength(1);
  });

  test('a summary runs on: the start answers running, the state is asked until done, and the result is Markdown', async () => {
    const s = stack();
    const started = await (
      await s.post('/communication/summary/runs', {
        version: '1',
        values: { text: 'Första meningen. Andra meningen. Tredje meningen.', length: 'short' },
        operationId: press(),
      })
    ).json();
    expect(started).toEqual({ run: expect.any(String), state: 'running' });
    expect(s.store.rows[0]!.details).toMatchObject({ tool: 'summary', outcome: 'running', run: started.run });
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
    expect(changed).toMatchObject({ changed: true, declaration: { ref: 'mailing', version: '1' } });
    expect(s.store.rows).toEqual([]);
  });

  test('values that do not fit the form are 400 with a Swedish line at each field, and nothing is sent or written', async () => {
    const s = stack();
    const response = await s.post('/communication/mailing/runs', {
      version: '1',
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
      { version: '1', values: mailingValues, operationId: press() },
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

/** A declaration of the test's own, for sources that end a start as the fixture does not. */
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
function stubbed(start: ToolSources['start']) {
  const store = memoryToolStore();
  const sources: ToolSources = {
    listed: async () => ({ tools: [], complete: true }),
    declaration: async () => declaration,
    source: () => 'Brevsystemet',
    start,
    state: async () => ({ state: 'done' }),
    result: async () => ({ text: 'ok' }),
    document: async () => {
      throw new CapabilityError('Dokumentet finns inte.', 'not-found');
    },
    release: async () => undefined,
  };
  const usecases = toolUsecases({ sources, store, clock: () => new Date('2026-12-03T09:00:00Z') });
  const routes = toolRoutes({ tools: usecases, guard: protectedRoute(read) });
  const post = (values: Record<string, string>) =>
    routes.request('http://clew.test/brev/letter/runs', {
      method: 'POST',
      headers: headers('hillevi'),
      body: JSON.stringify({ version: '2', values, operationId: 'c9f1f7f2-5d1e-4c1b-9a51-1f0d2b3c4d5e' }),
    });
  return { store, post };
}

describe('how a start that reached the source ended, in its audit row (D166 item 9)', () => {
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
      {
        connector: 'brev',
        tool: 'letter',
        version: '2',
        operation: 'c9f1f7f2-5d1e-4c1b-9a51-1f0d2b3c4d5e',
        outcome: 'refused',
        code: 'invalid',
        fields: 1,
        ms: 0,
      },
    ]);
    expect(JSON.stringify(s.store.rows)).not.toContain('Hemlig rubrik');
  });

  test('a tool published again while the form was sent is 409 with the new declaration, and the row says changed', async () => {
    const s = stubbed(async () => {
      throw new ToolChangedError({ ...declaration, version: '3' });
    });
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(409);
    expect((await response.json()).declaration.version).toBe('3');
    expect(s.store.rows[0]!.details).toMatchObject({ outcome: 'changed', version: '2' });
  });

  test("a source that does not answer is 503 in Clew's words, and the row says unavailable", async () => {
    const s = stubbed(async () => {
      throw new CapabilityError('Internt fel: databasen svarar inte (tabell runs).', 'unavailable');
    });
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({ error: 'Brevsystemet svarar inte just nu.' });
    expect(s.store.rows[0]!.details).toMatchObject({ outcome: 'unavailable', code: 'unavailable' });
  });

  test('a failed run is answered with its code, and so is its row', async () => {
    const s = stubbed(async () => ({ run: 'r-1', state: 'failed', code: 'denied' }));
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ run: 'r-1', state: 'failed', code: 'denied' });
    expect(s.store.rows[0]!.details).toMatchObject({ outcome: 'failed', code: 'denied', run: 'r-1' });
  });

  test('a start whose audit row is not written hands nothing on, so a retried press writes it', async () => {
    const s = stubbed(async () => ({ run: 'r-1', state: 'done', result: { text: 'Hemligt svar' } }));
    s.store.failing = true;
    const response = await s.post({ title: 'Rubrik' });
    expect(response.status).toBe(503);
    expect(JSON.stringify(await response.json())).not.toContain('Hemligt svar');
    s.store.failing = false;
    const retried = await s.post({ title: 'Rubrik' });
    expect(retried.status).toBe(200);
    expect(s.store.rows).toHaveLength(1);
  });
});
