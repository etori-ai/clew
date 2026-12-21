import { entranceEditorSettings } from '@clew/contracts/entrances';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import { ENTRANCE_BODY_MAX, type EntranceAdminView, type EntranceDocument } from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import type { EntranceCatalogue } from '../../apps/server/src/modules/entrances/ports';
import { EDITORS_NAMED, RESERVED_ADDRESS, entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { entranceRoutes } from '../../apps/server/src/routes/entrances';
import { entranceAdminRoutes } from '../../apps/server/src/routes/entrances-admin';
import { favouriteRoutes } from '../../apps/server/src/routes/favourites';

/**
 * Audience entrances over HTTP (D178): a reader's routes at `/api/entrances` and Administration › Ingångar under
 * `/api/admin/entrances`, each behind a session guard, over the use cases on the memory store. What a reader outside an
 * entrance is answered (the same 404 as for a name nobody made), what a body has to be, who may change what, the
 * session's origin and CSRF token, and that every refusal is in Swedish and writes nothing. The session is read by a
 * stub of `authenticate`, one cookie per person.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/entrances',
  OIDC_CLIENT_ID: 'clew-entrances-test',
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
const T = '2026-12-02T08:00:00.000Z';
const UNKNOWN = { error: 'Okänd adress.' };
const DENIED = 'Du saknar behörighet för åtgärden.';
const INVALID = 'Ogiltig förfrågan.';

const document = (overrides: Partial<EntranceDocument> = {}): EntranceDocument => ({
  name: 'Chef',
  line: 'Läget på din enhet.',
  audience: { mode: 'selected', units: ['unit-skola'] },
  views: [
    {
      key: 'chef',
      name: 'Chef',
      opensFirstFor: { mode: 'all' },
      sections: [
        {
          key: 'verktyg',
          heading: 'Verktyg',
          items: [
            { kind: 'view', key: 'telefonbok', capability: 'phonebook.search' },
            { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sickleave' },
            { kind: 'assistant', key: 'hr', id: 'eneo:hr' },
          ],
        },
      ],
    },
  ],
  ...overrides,
});

function stack() {
  const store = memoryEntranceStore();
  const catalogue: EntranceCatalogue = {
    views: async () => [
      { capability: 'phonebook.search', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
    ],
    figures: async () => [{ connector: 'qlik', area: 'sickleave', name: 'Sjukfrånvaro', source: 'Beslutsstödet' }],
    figure: async () => ({ label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn' }),
    actions: async () => [],
    assistants: async () => ({
      assistants: [{ id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' }],
      complete: true,
    }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  let n = 0;
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    clock: () => new Date(T),
    ids: () => `e${++n}`,
  });
  const persona = (id: string, unitId: string, capabilities: string[] = []): AuthenticatedContext => ({
    id,
    name: id,
    unitId,
    unitLabel: unitId,
    role: 'employee',
    organisationId: 'org',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities,
    authorizationVersion: 'v',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v' }),
  });
  /** One person per cookie: an administrator, an editor, a reader and one outside the entrance's audience. */
  const people: Record<string, AuthenticatedContext> = {
    admin: persona('mikael', 'unit-it', ['admin.entrances']),
    editor: persona('karin', 'unit-hr'),
    reader: persona('hillevi', 'unit-skola'),
    outside: persona('hassan', 'unit-omsorg'),
  };
  const read = async (raw: string | undefined): Promise<Session> => {
    const context = raw ? people[raw] : undefined;
    if (!context) throw new AuthError(401, 'expired');
    return { context, csrfToken: CSRF, sessionKey: 'key', policyVersion: 'version', row: {} } as never;
  };
  const reader = entranceRoutes({ entrances: usecases, guard: protectedRoute(read) });
  const admin = entranceAdminRoutes(usecases, protectedRoute(read));
  const stars = favouriteRoutes({ entrances: usecases, guard: protectedRoute(read) });
  const headers = (as: string, extra: Record<string, string> = {}) => ({
    cookie: `__Host-clew-session=${as}`,
    origin: ORIGIN,
    'x-csrf-token': CSRF,
    'content-type': 'application/json',
    ...extra,
  });
  /** A reader's GET, at the path after `/api/entrances`. */
  const get = (path: string, as = 'reader') => reader.request('http://clew.test' + path, { headers: headers(as) });
  /** An administration request, at the path after `/api/admin/entrances`. */
  const send = (
    method: 'GET' | 'POST' | 'PUT' | 'DELETE',
    path: string,
    body?: unknown,
    { as = 'admin', extra = {} }: { as?: string; extra?: Record<string, string> } = {},
  ) =>
    admin.request('http://clew.test' + path, {
      method,
      headers: headers(as, extra),
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  /** Made by the administrator, kept by the HR unit, and published with the document above. */
  async function publish() {
    const created = await usecases.create(people.admin!, { slug: 'chef', name: 'Chef' });
    await usecases.setEditors(people.admin!, 'chef', {
      expected: entranceEditorSettings(created),
      editors: { mode: 'selected', units: ['unit-hr'] },
      publishKept: false,
    });
    const changed = await usecases.change(people.admin!, 'chef', { id: 'e1', revision: 1, document: document() });
    await usecases.publish(people.admin!, 'chef', { id: changed.id, revision: changed.revision });
  }
  /** A request to `/api/favourites`, as the reader unless said otherwise. */
  const favourites = (
    method: 'GET' | 'PUT',
    body?: unknown,
    { as = 'reader', extra = {}, path = '/' }: { as?: string; extra?: Record<string, string>; path?: string } = {},
  ) =>
    stars.request('http://clew.test' + path, {
      method,
      headers: headers(as, extra),
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  return { store, get, send, publish, favourites };
}
async function refused(response: Response, status: number, body: Record<string, unknown>) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store, private');
  expect(await response.json()).toEqual(body);
}

describe('`/api/entrances`', () => {
  test('a reader lists the entrances they may read and reads one, resolved for them', async () => {
    const { get, publish } = stack();
    await publish();
    const list = await get('/');
    expect(list.status).toBe(200);
    expect(list.headers.get('cache-control')).toBe('no-store, private');
    expect(await list.json()).toEqual({ entrances: [{ slug: 'chef', name: 'Chef', line: 'Läget på din enhet.' }] });
    const page = await get('/chef');
    expect(page.status).toBe(200);
    expect(await page.json()).toMatchObject({
      slug: 'chef',
      opensFirst: 'chef',
      views: [{ key: 'chef' }],
      keeps: false,
      starred: [],
    });
    expect(await (await get('/chef/figures/sjuk')).json()).toEqual({
      figure: { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn', observedAt: T },
    });
    expect(await (await get('/chef/assistants')).json()).toEqual({
      assistants: [
        {
          kind: 'assistant',
          key: 'hr',
          ref: 'assistant:eneo:hr',
          view: 'chef',
          section: 'verktyg',
          order: 2,
          id: 'eneo:hr',
          name: 'HR-assistenten',
          connector: 'eneo',
          source: 'Eneo',
        },
      ],
    });
  });
  test('outside the audience, a draft and a name nobody made all answer the same 404, in Swedish', async () => {
    const { get, publish, send } = stack();
    await publish();
    // A draft its editors may read, which no reader may.
    expect((await send('POST', '/', { slug: 'utkast', name: 'Utkast' })).status).toBe(201);
    expect((await send('GET', '/utkast')).status).toBe(200);
    for (const [path, as] of [
      ['/chef', 'outside'],
      ['/chef/figures/sjuk', 'outside'],
      ['/chef/assistants', 'outside'],
      ['/utkast', 'reader'],
      ['/ingen', 'reader'],
      ['/ingen/figures/sjuk', 'reader'],
      ['/chef/figures/telefonbok', 'reader'],
      ['/chef/figures/ingen', 'reader'],
    ] as const)
      await refused(await get(path, as), 404, UNKNOWN);
    expect(await (await get('/', 'outside')).json()).toEqual({ entrances: [] });
  });
  test('without a session nothing is read', async () => {
    const { get, publish } = stack();
    await publish();
    expect((await get('/chef', 'nobody')).status).toBe(401);
  });
  test('whoever keeps the entrance reads its published page outside its audience, unlisted; a draft stays unknown to them', async () => {
    const { get, publish, send, favourites } = stack();
    await publish();
    // The administrator and the HR editor are outside the school's audience.
    for (const as of ['admin', 'editor']) {
      // Listed for its audience alone: they open it by its address.
      expect(await (await get('/', as)).json()).toEqual({ entrances: [] });
      const page = await get('/chef', as);
      expect(page.status).toBe(200);
      expect(await page.json()).toMatchObject({ slug: 'chef', keeps: true, starred: [] });
      expect((await get('/chef/figures/sjuk', as)).status).toBe(200);
      expect((await get('/chef/assistants', as)).status).toBe(200);
    }
    expect(await (await get('/chef', 'reader')).json()).toMatchObject({ keeps: false });
    expect(await (await get('/', 'reader')).json()).toEqual({
      entrances: [{ slug: 'chef', name: 'Chef', line: 'Läget på din enhet.' }],
    });
    expect(
      (await favourites('PUT', { entrance: 'chef', ref: 'view:phonebook.search', starred: true }, { as: 'admin' }))
        .status,
    ).toBe(200);
    // A draft, kept by the same people, is no page of theirs to read.
    expect(
      (await send('POST', '/', { slug: 'utkast', name: 'Utkast', editors: { mode: 'selected', units: ['unit-hr'] } }))
        .status,
    ).toBe(201);
    for (const as of ['admin', 'editor']) {
      await refused(await get('/utkast', as), 404, UNKNOWN);
      await refused(await get('/utkast/assistants', as), 404, UNKNOWN);
    }
    // Whoever neither keeps nor reads it: the same 404 as before.
    await refused(await get('/chef', 'outside'), 404, UNKNOWN);
    expect(await (await get('/', 'outside')).json()).toEqual({ entrances: [] });
  });
});

describe('`/api/entrances/overview`', () => {
  test('every published entrance for everyone signed in, with what each person has of it; never taken for an address', async () => {
    const { get, publish, send, store } = stack();
    await publish();
    // A draft, which is in nobody's overview.
    expect((await send('POST', '/', { slug: 'utkast', name: 'Utkast' })).status).toBe(201);
    const audited = store.audit.length;
    const chef = { name: 'Chef', line: 'Läget på din enhet.' };
    for (const [as, row, makes] of [
      ['reader', { ...chef, access: 'reads', slug: 'chef' }, false],
      ['editor', { ...chef, access: 'keeps', slug: 'chef' }, false],
      ['admin', { ...chef, access: 'keeps', slug: 'chef' }, true],
      ['outside', { ...chef, access: 'none' }, false],
    ] as const) {
      const answer = await get('/overview', as);
      expect(answer.status).toBe(200);
      expect(answer.headers.get('cache-control')).toBe('no-store, private');
      expect(await answer.json()).toEqual({ entrances: [row], makes });
    }
    // The entrance's own address still answers as one nobody made to whoever may not read it.
    await refused(await get('/chef', 'outside'), 404, UNKNOWN);
    expect((await get('/overview', 'nobody')).status).toBe(401);
    expect(store.audit).toHaveLength(audited);
  });
  test("the overview's address is refused as an entrance's, in Swedish", async () => {
    const { send, store } = stack();
    await refused(await send('POST', '/', { slug: 'overview', name: 'Översikt' }), 400, { error: RESERVED_ADDRESS });
    expect(store.audit).toEqual([]);
  });
});

describe('`/api/favourites`', () => {
  test('a reader stars a thing, reads Mina verktyg and the entrance with it starred, and takes the star away', async () => {
    const { get, favourites, publish, store } = stack();
    await publish();
    const audited = store.audit.length;
    const starred = await favourites('PUT', { entrance: 'chef', ref: 'view:phonebook.search', starred: true });
    expect(starred.status).toBe(200);
    expect(starred.headers.get('cache-control')).toBe('no-store, private');
    expect(await starred.json()).toEqual({ starred: ['view:phonebook.search'] });
    const mine = await favourites('GET');
    expect(mine.status).toBe(200);
    expect(mine.headers.get('cache-control')).toBe('no-store, private');
    expect(await mine.json()).toEqual({
      items: [
        {
          kind: 'view',
          key: 'telefonbok',
          ref: 'view:phonebook.search',
          order: 0,
          capability: 'phonebook.search',
          name: 'Telefonbok',
          connector: 'phonebook',
          source: 'Telefonboken',
          path: '/tools/phonebook.search',
          entrance: 'chef',
          entranceName: 'Chef',
          position: 0,
        },
      ],
    });
    // A starred assistant: answered from what is kept, here the sources' answer when it was starred.
    expect((await favourites('PUT', { entrance: 'chef', ref: 'assistant:eneo:hr', starred: true })).status).toBe(200);
    const sources = await favourites('GET', undefined, { path: '/sources' });
    expect(sources.status).toBe(200);
    expect(sources.headers.get('cache-control')).toBe('no-store, private');
    expect(await sources.json()).toEqual({
      items: [
        {
          kind: 'assistant',
          key: 'hr',
          ref: 'assistant:eneo:hr',
          view: 'chef',
          section: 'verktyg',
          order: 2,
          id: 'eneo:hr',
          name: 'HR-assistenten',
          connector: 'eneo',
          source: 'Eneo',
          entrance: 'chef',
          entranceName: 'Chef',
          position: 1,
        },
      ],
    });
    expect((await favourites('GET', undefined, { path: '/sources', as: 'nobody' })).status).toBe(401);
    expect((await favourites('PUT', { entrance: 'chef', ref: 'assistant:eneo:hr', starred: false })).status).toBe(200);
    expect(await (await get('/chef')).json()).toMatchObject({ starred: ['view:phonebook.search'], keeps: false });
    expect(await (await favourites('GET', undefined, { as: 'outside' })).json()).toEqual({ items: [] });
    const taken = await favourites('PUT', { entrance: 'chef', ref: 'view:phonebook.search', starred: false });
    expect(await taken.json()).toEqual({ starred: [] });
    expect(store.audit.slice(audited).map(a => [a.actor, a.action, a.details])).toEqual([
      ['person:hillevi', 'favourite.add', { kind: 'view' }],
      ['person:hillevi', 'favourite.add', { kind: 'assistant' }],
      ['person:hillevi', 'favourite.remove', { kind: 'assistant' }],
      ['person:hillevi', 'favourite.remove', { kind: 'view' }],
    ]);
  });
  test('what may not be starred is the 404 of an address nobody made; a body out of contract, no CSRF token or no session is refused', async () => {
    const { favourites, publish, store } = stack();
    await publish();
    const audited = store.audit.length;
    for (const [body, as] of [
      [{ entrance: 'chef', ref: 'view:phonebook.search', starred: true }, 'outside'],
      [{ entrance: 'chef', ref: 'view:nothing.placed', starred: true }, 'reader'],
      [{ entrance: 'ingen', ref: 'view:phonebook.search', starred: true }, 'reader'],
    ] as const)
      await refused(await favourites('PUT', body, { as }), 404, UNKNOWN);
    for (const body of [
      { entrance: 'chef', ref: 'view:phonebook.search' },
      { entrance: 'Chef!', ref: 'view:phonebook.search', starred: true },
      { entrance: 'chef', ref: '', starred: true },
      { entrance: 'chef', ref: 'x'.repeat(3000), starred: true },
      { entrance: 'chef', ref: 'view:phonebook.search', starred: true, name: 'Telefonbok' },
      '{"entrance":',
    ])
      await refused(await favourites('PUT', body), 400, { error: INVALID });
    await refused(await favourites('PUT', 'x'.repeat(20_000)), 400, { error: 'För stor förfrågan.' });
    await refused(
      await favourites(
        'PUT',
        { entrance: 'chef', ref: 'view:phonebook.search', starred: true },
        { extra: { 'x-csrf-token': 'csrf-2' } },
      ),
      403,
      { error: DENIED, code: 'invalid' },
    );
    expect((await favourites('GET', undefined, { as: 'nobody' })).status).toBe(401);
    expect(store.audit).toHaveLength(audited);
  });
});

describe('`/api/admin/entrances`', () => {
  test('an entrance is made with its readers, its editors and its first view; the address new and editors for everyone are refused', async () => {
    const { send, store } = stack();
    const made = await send('POST', '/', {
      slug: 'chef',
      name: 'Chef',
      audience: { mode: 'selected', units: ['unit-skola'] },
      editors: { mode: 'selected', units: ['unit-hr'] },
    });
    expect(made.status).toBe(201);
    expect(await made.json()).toMatchObject({
      editors: { mode: 'selected', units: ['unit-hr'] },
      draft: {
        audience: { mode: 'selected', units: ['unit-skola'] },
        views: [{ key: 'view-1', name: 'Chef', opensFirstFor: { mode: 'all' }, sections: [] }],
      },
    });
    expect(store.audit.map(a => a.action)).toEqual(['entrance.create', 'entrance.editors']);
    await refused(await send('POST', '/', { slug: 'new', name: 'Ny' }), 400, { error: RESERVED_ADDRESS });
    await refused(await send('POST', '/', { slug: 'ny', name: 'Ny', editors: { mode: 'all' } }), 400, {
      error: EDITORS_NAMED,
    });
    await refused(await send('POST', '/', { slug: 'ny', name: 'Ny', audience: { mode: 'some' } }), 400, {
      error: INVALID,
    });
    expect(store.audit).toHaveLength(2);
  });
  test('reusing an address refuses an older tab even when the new entrance has the same draft revision', async () => {
    const { send, store } = stack();
    const create = async (name: string) =>
      (await (await send('POST', '/', { slug: 'chef', name })).json()) as EntranceAdminView;
    const old = await create('Första');
    expect((await send('DELETE', '/chef')).status).toBe(400);
    expect((await send('DELETE', '/chef?id=')).status).toBe(400);
    expect((await send('DELETE', '/chef?id=' + old.id + '&id=other')).status).toBe(400);
    expect((await send('DELETE', '/chef?id=' + old.id)).status).toBe(204);
    const replacement = await create('Nästa');
    expect(replacement.revision).toBe(old.revision);
    const audited = store.audit.length;
    expect((await send('DELETE', '/chef?id=' + old.id)).status).toBe(409);
    expect(
      (await send('PUT', '/chef/draft', { id: old.id, revision: old.revision, document: document() })).status,
    ).toBe(409);
    expect((await send('POST', '/chef/publish', { id: old.id, revision: old.revision })).status).toBe(409);
    expect(
      (
        await send('PUT', '/chef/editors', {
          expected: entranceEditorSettings(old),
          editors: old.editors,
          publishKept: true,
        })
      ).status,
    ).toBe(409);
    expect(store.audit).toHaveLength(audited);
    const unchanged = (await (await send('GET', '/chef')).json()) as EntranceAdminView;
    expect(unchanged).toMatchObject({ id: replacement.id, published: false, draft: { name: 'Nästa' } });
    expect((await send('POST', '/chef/publish', { id: replacement.id, revision: replacement.revision })).status).toBe(
      200,
    );
  });

  test('changing a publishing rule accepts a full-sized previous and current editor audience', async () => {
    const { send } = stack();
    const editors = { mode: 'selected', groups: Array.from({ length: 190 }, (_, i) => 'g'.repeat(200) + i) };
    const made = (await (await send('POST', '/', { slug: 'chef', name: 'Chef', editors })).json()) as EntranceAdminView;
    expect(
      (await send('PUT', '/chef/editors', { expected: entranceEditorSettings(made), editors, publishKept: true }))
        .status,
    ).toBe(200);
  });

  test('the administrator makes, changes, publishes, sets the editors of and removes an entrance', async () => {
    const { send, store } = stack();
    const made = await send('POST', '/', { slug: 'chef', name: 'Chef' });
    expect(made.status).toBe(201);
    expect(((await made.json()) as EntranceAdminView).revision).toBe(1);
    const changed = await send('PUT', '/chef/draft', { id: 'e1', revision: 1, document: document() });
    expect(changed.status).toBe(200);
    const view = (await changed.json()) as EntranceAdminView;
    expect(view.revision).toBe(2);
    expect(view.items).toEqual({
      telefonbok: { resolves: true, name: 'Telefonbok', source: 'Telefonboken' },
      sjuk: { resolves: true, name: 'Sjukfrånvaro', source: 'Beslutsstödet' },
      hr: { resolves: true, name: 'HR-assistenten', source: 'Eneo' },
    });
    expect((await send('POST', '/chef/publish', { id: 'e1', revision: 2 })).status).toBe(200);
    const editors = await send('PUT', '/chef/editors', {
      expected: entranceEditorSettings(view),
      editors: { mode: 'selected', groups: ['ad:hr'] },
      publishKept: true,
    });
    expect(((await editors.json()) as EntranceAdminView).publishKept).toBe(true);
    const list = await send('GET', '/');
    // Each row says who reads the entrance, as its draft does.
    expect(await list.json()).toMatchObject({
      mayCreate: true,
      entrances: [{ slug: 'chef', published: true, audience: { mode: 'selected', units: ['unit-skola'] } }],
    });
    expect((await send('GET', '/chef/offers')).status).toBe(200);
    const removed = await send('DELETE', '/chef?id=' + view.id);
    expect(removed.status).toBe(204);
    expect(store.audit.map(a => a.action)).toEqual([
      'entrance.create',
      'entrance.change',
      'entrance.publish',
      'entrance.editors',
      'entrance.remove',
    ]);
  });
  test('a change against a revision saved since is a 409, and an entrance the person does not keep a 404', async () => {
    const { send, store, publish } = stack();
    await publish();
    const audited = store.audit.length;
    await refused(
      await send('PUT', '/chef/draft', { id: 'e1', revision: 1, document: document() }, { as: 'editor' }),
      409,
      {
        error: 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.',
      },
    );
    await refused(await send('POST', '/chef/publish', { id: 'e1', revision: 1 }, { as: 'editor' }), 409, {
      error: 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.',
    });
    for (const [method, path, body] of [
      ['GET', '/chef', undefined],
      ['GET', '/chef/offers', undefined],
      ['PUT', '/chef/draft', { id: 'e1', revision: 2, document: document() }],
      ['POST', '/chef/publish', { id: 'e1', revision: 2 }],
      [
        'PUT',
        '/chef/editors',
        {
          expected: { id: 'e1', editors: { mode: 'selected' }, publishKept: false },
          editors: { mode: 'all' },
          publishKept: false,
        },
      ],
      ['DELETE', '/chef?id=e1', undefined],
    ] as const)
      await refused(await send(method, path, body, { as: 'reader' }), 404, UNKNOWN);
    expect(store.audit).toHaveLength(audited);
  });
  test('an editor changes and publishes but may not make, set editors or remove: a 403 in Swedish', async () => {
    const { send, store, publish } = stack();
    await publish();
    const doc = document();
    doc.views[0]!.name = 'Chefer';
    expect((await send('PUT', '/chef/draft', { id: 'e1', revision: 2, document: doc }, { as: 'editor' })).status).toBe(
      200,
    );
    expect((await send('POST', '/chef/publish', { id: 'e1', revision: 3 }, { as: 'editor' })).status).toBe(200);
    const audited = store.audit.length;
    await refused(await send('POST', '/', { slug: 'ny', name: 'Ny' }, { as: 'editor' }), 403, {
      error: DENIED,
      code: 'denied',
    });
    await refused(
      await send(
        'PUT',
        '/chef/editors',
        {
          expected: { id: 'e1', editors: { mode: 'selected' }, publishKept: false },
          editors: { mode: 'all' },
          publishKept: false,
        },
        { as: 'editor' },
      ),
      403,
      { error: DENIED, code: 'denied' },
    );
    await refused(await send('DELETE', '/chef?id=e1', undefined, { as: 'editor' }), 403, {
      error: DENIED,
      code: 'denied',
    });
    expect(await (await send('GET', '/', undefined, { as: 'editor' })).json()).toMatchObject({
      mayCreate: false,
      entrances: [{ slug: 'chef' }],
    });
    expect(store.audit).toHaveLength(audited);
  });
  test('a body out of contract, too large, or without the CSRF token is refused before anything is written', async () => {
    const { send, store } = stack();
    await refused(await send('POST', '/', { slug: 'chef' }), 400, { error: INVALID });
    await refused(await send('POST', '/', { slug: 'Chef!', name: 'Chef' }), 400, { error: INVALID });
    await refused(await send('POST', '/', '{"slug":'), 400, { error: INVALID });
    await refused(
      await send('POST', '/', { slug: 'chef', name: 'Chef' }, { extra: { 'x-csrf-token': 'csrf-2' } }),
      403,
      {
        error: DENIED,
        code: 'invalid',
      },
    );
    await send('POST', '/', { slug: 'chef', name: 'Chef' });
    const bad = document();
    (bad.views[0]!.sections[0]!.items as unknown[]).push({ kind: 'tool', key: 'verktyg', ref: 'eneo:mailing' });
    await refused(await send('PUT', '/chef/draft', { id: 'e1', revision: 1, document: bad }), 400, { error: INVALID });
    const link = document();
    link.views[0]!.sections[0]!.items = [{ kind: 'link', key: 'x', address: 'javascript:alert(1)', name: 'X' }];
    await refused(await send('PUT', '/chef/draft', { id: 'e1', revision: 1, document: link }), 400, { error: INVALID });
    await refused(await send('PUT', '/chef/draft', 'x'.repeat(ENTRANCE_BODY_MAX + 1)), 400, {
      error: 'För stor förfrågan.',
    });
    await refused(await send('PUT', '/chef/draft', { id: 'e1', revision: 1, document: document({ name: ' ' }) }), 400, {
      error: 'Ge ingången ett namn.',
    });
    expect(store.audit.map(a => a.action)).toEqual(['entrance.create']);
  });
});
