import { entranceEditorSettings } from '@clew/contracts/entrances';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomBytes, randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { database, schema } from '../../packages/db/src/index';
import { randomToken, tokenDigest } from '../../apps/server/src/auth-crypto';
import { entrances } from '../../apps/server/src/composition/entrances';
import { failure } from '../../apps/server/src/context';
import { adminRoutes } from '../../apps/server/src/routes/admin';
import { authRoutes } from '../../apps/server/src/routes/auth';

/**
 * Who keeps an audience entrance (D178 item 6), through the server's own routes on PostgreSQL with real sessions: the
 * session answer says `keepsEntrance` of whoever holds `admin.entrances` and of an editor who holds no capability, and
 * not of a person who keeps none; and the administration as `routes/admin.ts` mounts it, behind its one session guard,
 * lets that editor read the units and groups an audience names and their entrances, and nothing else of it.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/entrances',
  OIDC_CLIENT_ID: 'clew-entrance-sessions-test',
  OIDC_CLIENT_SECRET: 'synthetic-secret',
  PUBLIC_URL: 'https://clew.example.test',
};
const previous: Record<string, string | undefined> = {};
const run = randomUUID().slice(0, 8);
const unit = `sessions-unit-${run}`;
const slug = `sessions-${run}`;
let entranceId: string | undefined;
const people: string[] = [];
const digests: string[] = [];
const cookies: Record<'holder' | 'editor' | 'nobody', string> = { holder: '', editor: '', nobody: '' };
const operator: AuthenticatedContext = {
  id: 'operator',
  name: 'Test',
  unitId: '',
  unitLabel: '',
  role: 'employee',
  organisationId: 'test',
  principal: { id: 'operator:test', kind: 'person' },
  capabilities: ['admin.entrances'],
  authorizationVersion: 'operator',
  sessionBinding: 'operator:test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'operator' }),
};
/** A provisioned person with a grant, bound to a subject, signed in: the cookie of their session. */
async function signedIn(key: string, unitId: string, capabilities: string[]) {
  const id = `sessions-${key}-${run}`,
    subject = 'subject-' + id;
  people.push(id);
  await database()
    .insert(schema.people)
    .values({ id, organisationId: 'test', name: `Syntetisk ${key}` });
  await database()
    .insert(schema.accessGrants)
    .values({ personId: id, unitId, unitLabel: unitId, role: 'employee', capabilities });
  await database().insert(schema.identityBindings).values({ issuer: settings.OIDC_ISSUER!, subject, personId: id });
  const raw = randomToken(),
    digest = tokenDigest(raw),
    later = new Date(Date.now() + 3600_000);
  digests.push(digest);
  await database().insert(schema.sessions).values({
    digest,
    personId: id,
    issuer: settings.OIDC_ISSUER!,
    subject,
    clientId: settings.OIDC_CLIENT_ID!,
    csrf: 'csrf',
    tokens: 'sealed',
    tokenExpiresAt: later,
    idleExpiresAt: later,
    expiresAt: later,
  });
  return raw;
}
const as = (who: keyof typeof cookies) => ({ headers: { cookie: `__Host-clew-session=${cookies[who]}` } });
beforeAll(async () => {
  process.env.MASTER_KEY ??= randomBytes(32).toString('base64');
  for (const [k, v] of Object.entries(settings)) {
    previous[k] = process.env[k];
    process.env[k] = v;
  }
  // As `main.ts` maps every handler's error for the whole app, which the administration is mounted in.
  adminRoutes.onError((error, c) => failure(c, error));
  cookies.holder = await signedIn('holder', `sessions-elsewhere-${run}`, ['admin.entrances']);
  cookies.editor = await signedIn('editor', unit, []);
  cookies.nobody = await signedIn('nobody', `sessions-elsewhere-${run}`, []);
  const created = await entrances.create(operator, { slug, name: 'Chef' });
  entranceId = created.id;
  await entrances.setEditors(operator, slug, {
    expected: entranceEditorSettings(created),
    editors: { mode: 'selected', units: [unit] },
    publishKept: false,
  });
});
afterAll(async () => {
  if (entranceId) await entrances.remove(operator, slug, entranceId).catch(() => undefined);
  if (digests.length) await database().delete(schema.sessions).where(inArray(schema.sessions.digest, digests));
  if (people.length) {
    await database()
      .delete(schema.authenticationAudit)
      .where(
        inArray(
          schema.authenticationAudit.actor,
          people.map(p => 'person:' + p),
        ),
      );
    await database().delete(schema.identityBindings).where(inArray(schema.identityBindings.personId, people));
    await database().delete(schema.accessGrants).where(inArray(schema.accessGrants.personId, people));
    await database().delete(schema.people).where(inArray(schema.people.id, people));
    await database().delete(schema.personChanges).where(inArray(schema.personChanges.personId, people));
  }
  for (const [k, v] of Object.entries(previous))
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
});

describe('the session answer says whether the person keeps an entrance', () => {
  test('a holder of admin.entrances and an editor with no capability keep one; a person who keeps none does not', async () => {
    const answers = Object.fromEntries(
      await Promise.all(
        (['holder', 'editor', 'nobody'] as const).map(async who => {
          const answer = await authRoutes.request('/session', as(who));
          expect(answer.status).toBe(200);
          const body = (await answer.json()) as { admin: boolean; keepsEntrance: boolean };
          return [who, { admin: body.admin, keepsEntrance: body.keepsEntrance }];
        }),
      ),
    );
    expect(answers).toEqual({
      holder: { admin: true, keepsEntrance: true },
      editor: { admin: false, keepsEntrance: true },
      nobody: { admin: false, keepsEntrance: false },
    });
  });
});

describe('the administration as it is mounted', () => {
  test('an editor with no capability reads the units, the groups and the entrances they keep, and nothing else', async () => {
    for (const path of ['/units', '/groups', '/entrances']) {
      const answer = await adminRoutes.request(path, as('editor'));
      expect([path, answer.status]).toEqual([path, 200]);
    }
    const list = (await (await adminRoutes.request('/entrances', as('editor'))).json()) as {
      entrances: Array<{ slug: string }>;
    };
    expect(list.entrances.map(e => e.slug)).toEqual([slug]);
    for (const path of ['/connectors', '/users', '/models', '/organisation', '/reliability', '/appearance']) {
      const answer = await adminRoutes.request(path, as('editor'));
      expect([path, answer.status]).toEqual([path, 403]);
    }
  });
  test('a person who keeps no entrance is refused the units and groups, and is listed no entrance', async () => {
    for (const path of ['/units', '/groups']) {
      const answer = await adminRoutes.request(path, as('nobody'));
      expect([path, answer.status]).toEqual([path, 403]);
    }
    const list = await adminRoutes.request('/entrances', as('nobody'));
    expect(await list.json()).toEqual({ entrances: [], mayCreate: false, names: { units: {}, groups: {} } });
  });
});
