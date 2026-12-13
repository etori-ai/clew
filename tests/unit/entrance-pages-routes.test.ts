import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import {
  ENTRANCE_BODY_MAX,
  type EntranceAdminView,
  type EntranceDocument,
  type EntrancePageReading,
} from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import type { EntranceCatalogue } from '../../apps/server/src/modules/entrances/ports';
import { entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { entranceRoutes } from '../../apps/server/src/routes/entrances';
import { entranceAdminRoutes } from '../../apps/server/src/routes/entrances-admin';
import { usablePage } from '../entrance-page-fixture';

/**
 * Guidance pages over HTTP (D165 items 8 and 9, answer 8): `GET /api/entrances/<slug>/pages/<page>` for a reader, and
 * under `/api/admin/entrances` the draft exported as a file and a document taken in by `POST`. Over the use cases on
 * the memory store, behind a session guard read by a stub, one cookie per person.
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
const UNKNOWN = { error: 'Okänd adress.' };

const document = (): EntranceDocument => ({
  name: 'Kommunikation',
  audience: { mode: 'selected', units: ['unit-skola'] },
  views: [
    {
      key: 'alla',
      name: 'Alla',
      opensFirstFor: { mode: 'all' },
      sections: [
        { key: 'sidor', heading: 'Vägledning', items: [{ kind: 'page', key: 'till-sidan', page: 'evenemang' }] },
      ],
    },
  ],
  pages: [usablePage()],
});

function stack() {
  const store = memoryEntranceStore();
  const catalogue: EntranceCatalogue = {
    views: async () => [],
    figures: async () => [],
    figure: async () => undefined,
    actions: async () => [],
    assistants: async () => ({ assistants: [], complete: true }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  let n = 0;
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    directory: { forReader: () => ({ contact: async () => ({ id: 'bo', name: 'Bo Chef' }) }) },
    clock: () => new Date('2026-12-02T08:00:00.000Z'),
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
  const people: Record<string, AuthenticatedContext> = {
    admin: persona('mikael', 'unit-it', ['admin.entrances']),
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
  const headers = (as: string) => ({
    cookie: `__Host-clew-session=${as}`,
    origin: ORIGIN,
    'x-csrf-token': CSRF,
    'content-type': 'application/json',
  });
  const get = (path: string, as = 'reader') => reader.request('http://clew.test' + path, { headers: headers(as) });
  const send = (method: 'GET' | 'POST', path: string, body?: unknown, as = 'admin') =>
    admin.request('http://clew.test' + path, {
      method,
      headers: headers(as),
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  return { usecases, people, get, send };
}

describe('`GET /api/entrances/<slug>/pages/<page>`', () => {
  test('answers the published page for a reader, and the 404 of an unknown name otherwise', async () => {
    const { send, get } = stack();
    const made = (await (
      await send('POST', '/', { slug: 'kommunikation', name: 'Kommunikation', document: document() })
    ).json()) as EntranceAdminView;
    // A draft is not read: the page is unknown until it is published.
    expect((await get('/kommunikation/pages/kommunicera-evenemang')).status).toBe(404);
    expect((await send('POST', '/kommunikation/publish', { id: made.id, revision: made.revision })).status).toBe(200);
    const page = await get('/kommunikation/pages/kommunicera-evenemang');
    expect(page.status).toBe(200);
    expect(page.headers.get('cache-control')).toBe('no-store, private');
    const body = (await page.json()) as EntrancePageReading;
    expect(body).toMatchObject({
      slug: 'kommunicera-evenemang',
      path: '/entrances/kommunikation/kommunicera-evenemang',
    });
    expect(body.blocks.filter(b => b.kind === 'contact').map(b => b.kind === 'contact' && b.person.name)).toEqual([
      'Bo Chef',
      'Bo Chef',
    ]);
    for (const [path, as] of [
      ['/kommunikation/pages/kommunicera-evenemang', 'outside'],
      ['/kommunikation/pages/ingen', 'reader'],
      ['/ingen/pages/kommunicera-evenemang', 'reader'],
    ] as const) {
      const refused = await get(path, as);
      expect(refused.status).toBe(404);
      expect(await refused.json()).toEqual(UNKNOWN);
    }
  });
});

describe('`/api/admin/entrances`: an entrance handed over', () => {
  test('the draft is exported as a file, and taken in again as a new entrance', async () => {
    const { send } = stack();
    expect(
      (await send('POST', '/', { slug: 'kommunikation', name: 'Kommunikation', document: document() })).status,
    ).toBe(201);
    const file = await send('GET', '/kommunikation/export');
    expect(file.status).toBe(200);
    expect(file.headers.get('content-type')).toBe('application/json; charset=utf-8');
    expect(file.headers.get('content-disposition')).toBe('attachment; filename="kommunikation.entrance.json"');
    expect(file.headers.get('cache-control')).toBe('no-store, private');
    const exported = (await file.json()) as EntranceDocument;
    expect(exported).toEqual(document());
    const taken = await send('POST', '/', { slug: 'kopia', name: 'Kopia', document: exported });
    expect(taken.status).toBe(201);
    expect(((await taken.json()) as EntranceAdminView).draft).toEqual({ ...document(), name: 'Kopia' });
    // Nobody but whoever keeps it may export it.
    const refused = await send('GET', '/kommunikation/export', undefined, 'reader');
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual(UNKNOWN);
  });
  test('one who does not hold admin.entrances is refused before a body as large as a document is read', async () => {
    const { send } = stack();
    // Out of contract and long: a holder would be told the body is wrong; anyone else is refused before it is read.
    const refused = await send('POST', '/', '{' + 'x'.repeat(100_000), 'reader');
    expect(refused.status).toBe(403);
    expect(await refused.json()).toEqual({ error: 'Du saknar behörighet för åtgärden.', code: 'denied' });
    const holder = await send('POST', '/', '{' + 'x'.repeat(100_000));
    expect(holder.status).toBe(400);
    expect(await holder.json()).toEqual({ error: 'Ogiltig förfrågan.' });
  });
  test('a document out of contract or larger than a draft may be is refused before anything is written', async () => {
    const { send } = stack();
    const bad = {
      slug: 'x',
      name: 'X',
      document: { ...document(), pages: [{ ...usablePage(), blocks: [{ kind: 'video', id: 'v' }] }] },
    };
    const refused = await send('POST', '/', bad);
    expect(refused.status).toBe(400);
    expect(await refused.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    const large = await send('POST', '/', 'x'.repeat(ENTRANCE_BODY_MAX + 1));
    expect(large.status).toBe(400);
    expect(await large.json()).toEqual({ error: 'För stor förfrågan.' });
    expect((await send('GET', '/')).status).toBe(200);
    expect(((await (await send('GET', '/')).json()) as { entrances: unknown[] }).entrances).toEqual([]);
  });
});
