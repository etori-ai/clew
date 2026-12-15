import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import {
  checkContract,
  ConversationMaterialSchema,
  MaterialItemSchema,
  MaterialOfferSchema,
} from '../../packages/contracts/src/index';
import { WORKBENCH_BYTES_MAX } from '../../packages/contracts/src/workbench';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { workingSet } from '../../apps/server/src/assistant/workingset';
import { conversationMaterialRoutes } from '../../apps/server/src/routes/conversation-material';
import { Registry } from '../registry';
import { workbenchDouble } from '../workbench-double';

/**
 * A conversation's working material over HTTP (D176 item 5), as the browser reaches it under `/api`: the offer, a file
 * handed in with its name in a header and its bytes as the body, what a space and a conversation hold, and an item
 * removed; the refusals in Swedish, each with its status; and every answer kept from a cache.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/material',
  OIDC_CLIENT_ID: 'clew-material-test',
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
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-skola',
  unitLabel: 'Skola',
  role: 'employee',
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v' }),
});
const people: Record<string, AuthenticatedContext> = { hillevi: persona('hillevi'), hassan: persona('hassan') };
const read = async (raw: string | undefined): Promise<Session> => {
  const context = raw ? people[raw] : undefined;
  if (!context) throw new AuthError(401, 'expired');
  return { context, csrfToken: CSRF, sessionKey: 'key', policyVersion: 'version', row: {} } as never;
};
const headers = (as: string, extra: Record<string, string> = {}) => ({
  cookie: `__Host-clew-session=${as}`,
  origin: ORIGIN,
  'x-csrf-token': CSRF,
  ...extra,
});
const CSV = 'namn,antal\nA,1\nB,2\n';
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function stack(options: { noWorkbench?: boolean } = {}) {
  const registry = new Registry();
  const wb = workbenchDouble();
  if (!options.noWorkbench) registry.register(wb.connector());
  const store = memoryThreadStore();
  let n = 0;
  const material = workingSet({
    store,
    registry,
    ...assistantFunctions({ registry }),
    clock: () => new Date('2026-12-12T08:00:00.000Z'),
    ids: () => uuid(++n),
  });
  const routes = conversationMaterialRoutes({ material, guard: protectedRoute(read) });
  const at = (path: string) => 'http://clew.test' + path;
  const get = (path: string, as = 'hillevi') => routes.request(at(path), { headers: headers(as) });
  const put = (body: BodyInit, name = 'Budget 2026.csv', path = '/conversation/material', extra = {}) =>
    routes.request(at(path), {
      method: 'POST',
      headers: headers('hillevi', { 'content-type': 'text/csv', 'x-file-name': encodeURIComponent(name), ...extra }),
      body,
    });
  const remove = (path: string, as = 'hillevi') => routes.request(at(path), { method: 'DELETE', headers: headers(as) });
  return { registry, wb, store, routes, get, put, remove };
}
const noStore = (response: Response) => expect(response.headers.get('cache-control')).toContain('no-store');

describe('the working material routes (D176 item 5)', () => {
  test('the offer, a file handed in, what its space holds, and the item removed', async () => {
    const s = stack();
    const offer = await s.get('/conversation/material/offer');
    expect(offer.status).toBe(200);
    noStore(offer);
    const offered = await offer.json();
    expect(checkContract(MaterialOfferSchema, offered.offer)).toBe(true);
    const handed = await s.put(CSV);
    expect(handed.status).toBe(200);
    noStore(handed);
    const { space, item } = await handed.json();
    expect(space).toBe(uuid(1));
    expect(checkContract(MaterialItemSchema, item)).toBe(true);
    expect(item).toMatchObject({ kind: 'file', name: 'Budget 2026.csv', rows: 2 });
    expect(s.wb.puts[0]!.claim).toMatchObject({ space, name: 'Budget 2026.csv', mediaType: 'text/csv' });
    // A second file in the same space.
    expect((await s.put(CSV, 'Utfall.tsv', `/conversation/material?space=${space}`)).status).toBe(200);
    const held = await s.get(`/conversation/material?space=${space}`);
    const body = await held.json();
    expect(checkContract(ConversationMaterialSchema, body)).toBe(true);
    expect(body.items.map((i: { name: string }) => i.name)).toEqual(['Budget 2026.csv', 'Utfall.tsv']);
    const removed = await s.remove(`/conversation/material?space=${space}&item=${item.ref}`);
    expect(removed.status).toBe(204);
    expect((await (await s.get(`/conversation/material?space=${space}`)).json()).items).toHaveLength(1);
    expect(s.store.audit.map(a => a.action)).toEqual([
      'conversation.material.added',
      'conversation.material.added',
      'conversation.material.removed',
    ]);
  });
  test('refusals: a file of another kind or with no name, a request out of shape, a file over the bound', async () => {
    const s = stack();
    const pdf = await s.put('x', 'rapport.pdf');
    expect(pdf.status).toBe(400);
    expect(await pdf.json()).toEqual({ error: 'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).' });
    const unnamed = await s.routes.request('http://clew.test/conversation/material', {
      method: 'POST',
      headers: headers('hillevi', { 'content-type': 'text/csv' }),
      body: CSV,
    });
    expect(unnamed.status).toBe(400);
    expect(await unnamed.json()).toEqual({ error: 'Filnamnet går inte att använda.' });
    const malformed = await s.put(CSV, 'x.csv', '/conversation/material', { 'x-file-name': '%E0%A4%A' });
    expect(malformed.status).toBe(400);
    expect((await s.get('/conversation/material?space=nej')).status).toBe(400);
    expect((await s.get('/conversation/material')).status).toBe(400);
    expect((await s.remove(`/conversation/material?space=${uuid(5)}&item=../x`)).status).toBe(400);
    // Sent in pieces past the bound: given up, never read whole.
    let sent = 0;
    const endless = new ReadableStream<Uint8Array>(
      {
        pull(controller) {
          sent += 1024 * 1024;
          controller.enqueue(new Uint8Array(1024 * 1024));
        },
      },
      { highWaterMark: 0 },
    );
    const large = await s.put(endless, 'stor.csv', '/conversation/material', {});
    expect(large.status).toBe(413);
    expect(await large.json()).toEqual({ error: 'Filen är för stor. Högst 20 MB.' });
    expect(sent).toBeLessThanOrEqual(WORKBENCH_BYTES_MAX + 2 * 1024 * 1024);
    expect(s.wb.puts).toEqual([]);
  });
  test('a change without the session’s token is refused before anything is read', async () => {
    const s = stack();
    const forged = await s.routes.request('http://clew.test/conversation/material', {
      method: 'POST',
      headers: { cookie: '__Host-clew-session=hillevi', origin: ORIGIN, 'x-file-name': 'a.csv' },
      body: CSV,
    });
    expect(forged.status).toBe(403);
    expect(s.wb.puts).toEqual([]);
  });
  test('a person with no workbench is offered nothing and a file is refused as not found', async () => {
    const s = stack({ noWorkbench: true });
    expect(await (await s.get('/conversation/material/offer')).json()).toEqual({});
    const refused = await s.put(CSV);
    expect(refused.status).toBe(404);
    expect(await refused.json()).toEqual({ error: 'Det går inte att lämna filer till assistenten.' });
  });
  test('a workbench that does not answer is a 503 in Swedish', async () => {
    const s = stack();
    const { space } = await (await s.put(CSV)).json();
    s.wb.state.down = true;
    const down = await s.get(`/conversation/material?space=${space}`);
    expect(down.status).toBe(503);
    expect(await down.json()).toEqual({ error: 'Arbetsmaterialet går inte att nå just nu.' });
  });
  test('a conversation that is not the person’s is not found, and one without material has none', async () => {
    const s = stack();
    const at = '2026-12-12T08:00:00.000Z';
    await s.store.transaction(async tx => {
      await tx.insertThread({
        id: 'c1',
        personId: 'hassan',
        kind: 'question',
        topic: 'question',
        title: 'Fråga',
        state: 'open',
        week: null,
        connector: 'clew',
        area: 'fragor',
        summary: '',
        items: [],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Du ställde en fråga', source: 'Assistenten', at },
        createdAt: at,
        updatedAt: at,
      });
      await tx.addMessage('c1', { role: 'user', body: 'Hej', at });
    });
    const other = await s.get('/conversations/c1/material');
    expect(other.status).toBe(404);
    expect(await other.json()).toEqual({ error: 'Samtalet finns inte.' });
    const own = await s.get('/conversations/c1/material', 'hassan');
    expect(own.status).toBe(200);
    expect(await own.json()).toEqual({});
  });
});
