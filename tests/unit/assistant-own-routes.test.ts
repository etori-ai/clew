import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { AssistantOwnSchema, checkContract } from '../../packages/contracts/src/index';
import { protectedRoute } from '../../apps/server/src/context';
import { AuthError, type Session } from '../../apps/server/src/auth';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { assistantOwnRoutes } from '../../apps/server/src/routes/assistant-own';

/**
 * The assistant's own data over HTTP (D176 item 9), as the browser reaches it under `/api`: the person's reminders and
 * notes read, and either taken away; another person's or an id nobody has is not found, in Swedish; nothing can be set
 * or written here; a change without the session's token is refused; and every answer is kept from a cache.
 */
const settings: Record<string, string> = {
  OIDC_ISSUER: 'https://idp.example.test/realms/own',
  OIDC_CLIENT_ID: 'clew-own-test',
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
const T0 = '2026-12-12T08:00:00.000Z';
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

function stack() {
  const store = memoryThreadStore();
  let n = 0;
  const own = ownUsecases({ store, clock: () => new Date(T0), ids: () => `id-${++n}` });
  const routes = assistantOwnRoutes({ own, guard: protectedRoute(read) });
  const at = (path: string) => 'http://clew.test' + path;
  const get = (path: string, as = 'hillevi') => routes.request(at(path), { headers: headers(as) });
  const remove = (path: string, as = 'hillevi') => routes.request(at(path), { method: 'DELETE', headers: headers(as) });
  return { store, own, routes, get, remove, at };
}
const noStore = (response: Response) => expect(response.headers.get('cache-control')).toContain('no-store');

describe('the assistant’s own data routes (D176 item 9)', () => {
  test('the person reads their reminders and notes, and takes one of each away', async () => {
    const s = stack();
    const by = { conversation: 'c1' };
    const task = await s.own.remind(people.hillevi!, { text: 'Ring Bo', dueAt: '2026-12-14T08:00:00.000Z' }, by);
    const note = await s.own.note(people.hillevi!, { text: 'Gillar te' }, by);
    const listed = await s.get('/assistant/own');
    expect(listed.status).toBe(200);
    noStore(listed);
    const body = await listed.json();
    expect(checkContract(AssistantOwnSchema, body)).toBe(true);
    expect(body).toEqual({
      reminders: [
        { id: task.id, kind: 'reminder', text: 'Ring Bo', dueAt: task.dueAt, state: 'active', createdAt: T0 },
      ],
      notes: [{ id: note.id, text: 'Gillar te', createdAt: T0 }],
    });
    // Another person sees nothing of it and cannot take it away.
    expect(await (await s.get('/assistant/own', 'hassan')).json()).toEqual({ reminders: [], notes: [] });
    const theirs = await s.remove(`/assistant/reminders/${task.id}`, 'hassan');
    expect(theirs.status).toBe(404);
    expect(await theirs.json()).toEqual({ error: 'Påminnelsen finns inte.' });
    const removed = await s.remove(`/assistant/reminders/${task.id}`);
    expect(removed.status).toBe(204);
    noStore(removed);
    const gone = await s.remove(`/assistant/notes/${note.id}`);
    expect(gone.status).toBe(204);
    expect(await (await s.get('/assistant/own')).json()).toEqual({ reminders: [], notes: [] });
    // Taken away by the person: the audit rows name the person.
    expect(s.store.audit.filter(a => a.action.endsWith('.removed'))).toMatchObject([
      { actor: 'person:hillevi', action: 'assistant.reminder.removed', details: { owner: 'hillevi', by: 'person' } },
      { actor: 'person:hillevi', action: 'assistant.note.removed', details: { owner: 'hillevi', by: 'person' } },
    ]);
  });
  test('an id nobody has, or one out of shape, is not found in Swedish and writes nothing', async () => {
    const s = stack();
    const reminder = await s.remove('/assistant/reminders/id-9');
    expect(reminder.status).toBe(404);
    noStore(reminder);
    expect(await reminder.json()).toEqual({ error: 'Påminnelsen finns inte.' });
    const note = await s.remove(`/assistant/notes/${'x'.repeat(81)}`);
    expect(note.status).toBe(404);
    expect(await note.json()).toEqual({ error: 'Anteckningen finns inte.' });
    expect((await s.remove('/assistant/notes/a%20b')).status).toBe(404);
    expect(s.store.audit).toEqual([]);
  });
  test('nothing is set or written over HTTP, and a change without the session’s token is refused', async () => {
    const s = stack();
    const task = await s.own.remind(people.hillevi!, { text: 'Ring Bo', dueAt: '2026-12-14T08:00:00.000Z' });
    for (const path of ['/assistant/own', '/assistant/reminders', '/assistant/notes']) {
      const posted = await s.routes.request(s.at(path), {
        method: 'POST',
        headers: headers('hillevi', { 'content-type': 'application/json' }),
        body: JSON.stringify({ text: 'Ny', dueAt: '2026-12-15T08:00:00.000Z' }),
      });
      expect(posted.status).toBe(404);
    }
    const forged = await s.routes.request(s.at(`/assistant/reminders/${task.id}`), {
      method: 'DELETE',
      headers: { cookie: '__Host-clew-session=hillevi', origin: ORIGIN },
    });
    expect(forged.status).toBe(403);
    expect((await s.get('/assistant/own', 'nobody')).status).toBe(401);
    expect((await s.own.list(people.hillevi!)).reminders).toHaveLength(1);
  });
});
