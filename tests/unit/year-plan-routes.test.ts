import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, YearPlanAdminView, YearPlanEntryInput, YearPlanNow } from '@clew/contracts';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryYearPlanDirectory, memoryYearPlanStore } from '../../apps/server/src/modules/yearplan/adapters/memory';
import { yearPlanUsecases } from '../../apps/server/src/modules/yearplan/usecases';
import { yearPlanAdminRoutes, yearPlanRoutes } from '../../apps/server/src/routes/year-plan';

/**
 * The year plan over HTTP (D168): `/api/year-plan` for the person and `/api/admin/year-plan` for the administrator,
 * over the use cases on the memory adapters. Who may read and change what (the capability, the session's origin and
 * CSRF token), what a body has to be, and that every refusal is in Swedish and writes nothing. The session is read by a
 * stub of `authenticate`, one cookie per person; nothing here needs the database.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/yearplan',
  OIDC_CLIENT_ID: 'clew-yearplan-test',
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
const DENIED = { error: 'Du saknar behörighet för åtgärden.', code: 'denied' };
const INVALID = { error: 'Ogiltig förfrågan.' };
const entry = (overrides: Partial<YearPlanEntryInput> = {}): YearPlanEntryInput => ({
  title: 'Bokslut',
  time: { kind: 'period', from: '2026-12-01', to: '2026-12-20' },
  showDaysBefore: 0,
  audience: { unitId: null },
  ...overrides,
});

function stack() {
  const store = memoryYearPlanStore();
  let n = 0;
  const persona = (id: string, role: 'manager' | 'employee', capabilities: string[]): AuthenticatedContext => ({
    id,
    name: id,
    unitId: 'vard',
    unitLabel: 'Vård och omsorg',
    role,
    organisationId: 'poc',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities,
    authorizationVersion: 'v',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v' }),
  });
  const people: Record<string, AuthenticatedContext> = {
    admin: persona('anna', 'employee', ['admin.yearplan']),
    manager: persona('maria', 'manager', []),
    employee: persona('erik', 'employee', ['admin.users']),
  };
  const read = async (raw: string | undefined): Promise<Session> => {
    const context = raw ? people[raw] : undefined;
    if (!context) throw new AuthError(401, 'expired');
    return { context, csrfToken: CSRF, sessionKey: 'key', policyVersion: 'version', row: {} } as never;
  };
  const yearPlan = yearPlanUsecases({
    store,
    directory: memoryYearPlanDirectory({ poc: [{ id: 'vard', label: 'Vård och omsorg', parentId: null }] }),
    clock: () => new Date('2026-12-11T09:00:00.000Z'),
    ids: () => `entry-${++n}`,
  });
  const admin = yearPlanAdminRoutes(yearPlan, protectedRoute(read));
  const mine = yearPlanRoutes(yearPlan, protectedRoute(read));
  const send = (
    routes: typeof admin,
    method: string,
    path: string,
    body?: unknown,
    { as = 'admin', headers = {} }: { as?: string; headers?: Record<string, string> } = {},
  ) =>
    routes.request('http://clew.test' + path, {
      method,
      headers: {
        ...(as ? { cookie: `__Host-clew-session=${as}` } : {}),
        origin: ORIGIN,
        'x-csrf-token': CSRF,
        'content-type': 'application/json',
        ...headers,
      },
      ...(body === undefined ? {} : { body: typeof body === 'string' ? body : JSON.stringify(body) }),
    });
  return { store, admin, mine, send };
}
async function refused(response: Response, status: number, body: Record<string, unknown>) {
  expect(response.status).toBe(status);
  expect(response.headers.get('cache-control')).toBe('no-store, private');
  expect(await response.json()).toMatchObject(body);
}

describe('`/api/admin/year-plan`', () => {
  test('an administrator writes, changes and removes an entry, each answered with the list', async () => {
    const { store, admin, send } = stack();
    const created = await send(admin, 'POST', '/', entry());
    expect(created.status).toBe(200);
    expect(created.headers.get('cache-control')).toBe('no-store, private');
    expect(((await created.json()) as YearPlanAdminView).entries.map(e => [e.id, e.title, e.revision])).toEqual([
      ['entry-1', 'Bokslut', 1],
    ]);
    const changed = await send(admin, 'PUT', '/entry-1', { revision: 1, entry: entry({ title: 'Årsbokslut' }) });
    expect(((await changed.json()) as YearPlanAdminView).entries.map(e => [e.title, e.revision])).toEqual([
      ['Årsbokslut', 2],
    ]);
    const listed = await send(admin, 'GET', '/');
    expect(((await listed.json()) as YearPlanAdminView).units).toEqual([
      { id: 'vard', label: 'Vård och omsorg', path: [] },
    ]);
    const exported = (await (await send(admin, 'GET', '/export')).json()) as { format: string; entries: unknown[] };
    expect([exported.format, exported.entries.length]).toEqual(['clew.yearplan/1', 1]);
    const previewed = await send(admin, 'POST', '/preview', { today: '2026-12-11', unitId: 'vard' });
    expect(((await previewed.json()) as { now: YearPlanNow }).now.items.map(i => i.title)).toEqual(['Årsbokslut']);
    const removed = await send(admin, 'DELETE', '/entry-1?revision=2');
    expect(((await removed.json()) as YearPlanAdminView).entries).toEqual([]);
    expect(store.audit.map(a => a.action)).toEqual([
      'yearplan.entry.created',
      'yearplan.entry.changed',
      'yearplan.entry.removed',
    ]);
  });

  test('anyone without the capability is refused on every route, and nothing is written', async () => {
    const { store, admin, send } = stack();
    for (const as of ['manager', 'employee']) {
      await refused(await send(admin, 'GET', '/', undefined, { as }), 403, DENIED);
      await refused(await send(admin, 'GET', '/export', undefined, { as }), 403, DENIED);
      await refused(await send(admin, 'POST', '/', entry(), { as }), 403, DENIED);
      await refused(await send(admin, 'PUT', '/entry-1', { revision: 1, entry: entry() }, { as }), 403, DENIED);
      await refused(await send(admin, 'DELETE', '/entry-1?revision=1', undefined, { as }), 403, DENIED);
      await refused(await send(admin, 'POST', '/preview', { today: '2026-12-11', unitId: null }, { as }), 403, DENIED);
    }
    expect((await send(admin, 'GET', '/', undefined, { as: '' })).status).toBe(401);
    expect(await store.entries('poc')).toEqual([]);
    expect(store.audit).toEqual([]);
  });

  test("a change without the session's CSRF token or from another origin is refused", async () => {
    const { store, admin, send } = stack();
    expect((await send(admin, 'POST', '/', entry(), { headers: { 'x-csrf-token': 'other' } })).status).toBe(403);
    expect((await send(admin, 'POST', '/', entry(), { headers: { origin: 'https://evil.example.test' } })).status).toBe(
      403,
    );
    expect(await store.entries('poc')).toEqual([]);
  });

  test('a body that is not an entry is refused in Swedish, and so is a removal without its revision', async () => {
    const { store, admin, send } = stack();
    await refused(await send(admin, 'POST', '/', '{'), 400, INVALID);
    await refused(await send(admin, 'POST', '/', { title: 'Bokslut' }), 400, INVALID);
    await refused(await send(admin, 'POST', '/', { ...entry(), role: 'employee' }), 400, INVALID);
    await refused(await send(admin, 'POST', '/', entry({ time: { kind: 'monthly', day: 1, days: 40 } })), 400, INVALID);
    await refused(await send(admin, 'POST', '/', entry({ text: 'x'.repeat(9000) })), 400, {
      error: 'För stor förfrågan.',
    });
    await refused(await send(admin, 'PUT', '/entry-1', entry()), 400, INVALID);
    await refused(await send(admin, 'DELETE', '/entry-1'), 400, INVALID);
    await refused(await send(admin, 'DELETE', '/entry-1?revision=0'), 400, INVALID);
    await refused(await send(admin, 'POST', '/', entry({ audience: { unitId: 'okänd' } })), 400, {
      error: 'Enheten finns inte i organisationen.',
    });
    expect(await store.entries('poc')).toEqual([]);
    expect(store.audit).toEqual([]);
  });
});

describe('`/api/year-plan`', () => {
  test('a manager reads what is on today and their year; an employee is answered with nothing', async () => {
    const { admin, mine, send } = stack();
    await send(admin, 'POST', '/', entry());
    const now = await send(mine, 'GET', '/now', undefined, { as: 'manager' });
    expect(now.status).toBe(200);
    expect(now.headers.get('cache-control')).toBe('no-store, private');
    expect(((await now.json()) as YearPlanNow).items.map(i => [i.title, i.state, i.days])).toEqual([
      ['Bokslut', 'ongoing', 9],
    ]);
    const year = (await (await send(mine, 'GET', '/', undefined, { as: 'manager' })).json()) as {
      applies: boolean;
      items: unknown[];
    };
    expect([year.applies, year.items.length]).toEqual([true, 1]);
    expect(await (await send(mine, 'GET', '/now', undefined, { as: 'employee' })).json()).toEqual({
      today: '2026-12-11',
      items: [],
    });
    expect((await send(mine, 'GET', '/now', undefined, { as: '' })).status).toBe(401);
  });
});
