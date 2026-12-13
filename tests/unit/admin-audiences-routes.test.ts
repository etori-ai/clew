import { entranceEditorSettings } from '@clew/contracts/entrances';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { Registry } from '../registry';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryConnectorStore } from '../../apps/server/src/connectors/adapters/memory';
import { connectorUsecases } from '../../apps/server/src/connectors/usecases/admin';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { audienceListRoutes } from '../../apps/server/src/routes/admin-audiences';
import { entranceAdminRoutes } from '../../apps/server/src/routes/entrances-admin';

/**
 * Who may read the units and groups an audience names, over HTTP (D178 item 6): `GET /api/admin/units` and `/groups`
 * answer whoever holds `admin.connectors`, whoever holds `admin.entrances`, and an editor of at least one entrance, who
 * holds no administration capability at all; anyone else is refused in Swedish. Each behind the guard `routes/admin.ts`
 * puts over the whole administration (`protectedRoute`), which asks nothing but a session, beside Ingångar, which
 * answers an editor too. The session is read by a stub of `authenticate`, one cookie per person.
 */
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
  connectors: persona('mikael', 'unit-it', ['admin.connectors']),
  entrances: persona('anna', 'unit-it', ['admin.entrances']),
  /** On the HR unit, which keeps the entrance: no capability of the administration. */
  editor: persona('karin', 'unit-hr'),
  /** Holds another administration capability, keeps no entrance. */
  users: persona('ulla', 'unit-it', ['admin.users']),
  nobody: persona('hassan', 'unit-omsorg'),
};
const UNITS = [{ id: 'unit-hr', label: 'HR-avdelningen' }];
const GROUPS = [{ id: 'ad:alla-chefer', label: 'Alla chefer' }];
const DENIED = { error: 'Du saknar behörighet för åtgärden.', code: 'denied' };

async function stack() {
  const entrances = entranceUsecases({
    checks: compiledChecks(),
    store: memoryEntranceStore(),
    catalogue: {
      views: async () => [],
      figures: async () => [],
      figure: async () => undefined,
      actions: async () => [],
      assistants: async () => ({ assistants: [], complete: true }),
      inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
    },
    clock: () => new Date('2026-12-02T08:00:00.000Z'),
    ids: () => 'e1',
  });
  const created = await entrances.create(people.entrances!, { slug: 'chef', name: 'Chef' });
  await entrances.setEditors(people.entrances!, 'chef', {
    expected: entranceEditorSettings(created),
    editors: { mode: 'selected', units: ['unit-hr'] },
    publishKept: false,
  });
  const connectors = connectorUsecases({
    store: memoryConnectorStore(),
    registry: new Registry(),
    secrets: { seal: v => v, open: v => v, sealSetting: v => v, openSetting: v => v },
    transport: {
      fetchManifest: () => Promise.reject(new Error('not asked')),
      check: () => Promise.reject(new Error('not asked')),
      handOver: () => Promise.reject(new Error('not asked')),
    },
    live: { register: () => undefined, unregister: () => undefined },
    units: { list: async () => UNITS },
    groups: { list: async () => GROUPS },
    clock: () => new Date('2026-12-02T08:00:00.000Z'),
    readsAudiences: persona => entrances.keeps(persona),
  });
  const read = async (raw: string | undefined): Promise<Session> => {
    const context = raw ? people[raw] : undefined;
    if (!context) throw new AuthError(401, 'expired');
    return { context, csrfToken: 'csrf', sessionKey: 'key', policyVersion: 'version', row: {} } as never;
  };
  // As under `routes/admin.ts`: the administration's session guard, which asks nothing but a session, the use cases
  // deciding the rest.
  const lists = audienceListRoutes(connectors, protectedRoute(read));
  const ingangar = entranceAdminRoutes(entrances, protectedRoute(read));
  return (path: string, as: string) =>
    (path.startsWith('/entrances') ? ingangar : lists).request(
      'http://clew.test' + (path.startsWith('/entrances') ? path.slice('/entrances'.length) || '/' : path),
      { headers: { cookie: `__Host-clew-session=${as}` } },
    );
}

describe('`/api/admin/units` and `/api/admin/groups`', () => {
  test('admin.connectors, admin.entrances and an editor of an entrance read both lists', async () => {
    const get = await stack();
    for (const as of ['connectors', 'entrances', 'editor']) {
      const units = await get('/units', as);
      expect(units.status).toBe(200);
      expect(await units.json()).toEqual({ units: UNITS });
      const groups = await get('/groups', as);
      expect(groups.status).toBe(200);
      expect(await groups.json()).toEqual({ groups: GROUPS });
    }
  });
  test('anyone who keeps no entrance and lacks admin.connectors is refused, in Swedish; without a session, nothing', async () => {
    const get = await stack();
    for (const as of ['users', 'nobody'])
      for (const path of ['/units', '/groups']) {
        const refused = await get(path, as);
        expect(refused.status).toBe(403);
        expect(await refused.json()).toEqual(DENIED);
      }
    expect((await get('/units', 'stranger')).status).toBe(401);
  });
  test('the administration’s guard lets an editor with no capability reach Ingångar, which lists what they keep', async () => {
    const get = await stack();
    const list = await get('/entrances', 'editor');
    expect(list.status).toBe(200);
    expect(await list.json()).toMatchObject({ mayCreate: false, entrances: [{ slug: 'chef' }] });
    expect((await get('/entrances/chef', 'editor')).status).toBe(200);
    // Anyone else is answered too, with nothing to keep.
    expect(await (await get('/entrances', 'nobody')).json()).toMatchObject({ mayCreate: false, entrances: [] });
  });
});
