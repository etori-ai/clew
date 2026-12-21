import { mandateRoutes } from '../../apps/server/src/routes/mandates';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import { AssistantActivityPageSchema, AssistantOwnSchema, checkContract } from '../../packages/contracts/src/index';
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
  const put = (path: string, body: string, as = 'hillevi', extra: Record<string, string> = {}) =>
    routes.request(at(path), {
      method: 'PUT',
      headers: { ...headers(as, { 'content-type': 'application/json' }), ...extra },
      body,
    });
  return { store, own, routes, get, remove, put, at };
}
const noStore = (response: Response) => expect(response.headers.get('cache-control')).toContain('no-store');
const EMPTY = { reminders: [], tasks: [], notes: [], memory: { on: true } };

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
      tasks: [],
      notes: [{ id: note.id, text: 'Gillar te', createdAt: T0 }],
      memory: { on: true },
    });
    // Another person sees nothing of it and cannot take it away.
    expect(await (await s.get('/assistant/own', 'hassan')).json()).toEqual(EMPTY);
    const theirs = await s.remove(`/assistant/reminders/${task.id}`, 'hassan');
    expect(theirs.status).toBe(404);
    expect(await theirs.json()).toEqual({ error: 'Påminnelsen finns inte.' });
    const removed = await s.remove(`/assistant/reminders/${task.id}`);
    expect(removed.status).toBe(204);
    noStore(removed);
    const gone = await s.remove(`/assistant/notes/${note.id}`);
    expect(gone.status).toBe(204);
    expect(await (await s.get('/assistant/own')).json()).toEqual(EMPTY);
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
  test('the person takes a standing task away, and only a standing task of theirs (D176 item 9)', async () => {
    const s = stack();
    const task = await s.own.task(people.hillevi!, { text: 'Sammanfatta veckan', dueAt: '2026-12-14T08:00:00.000Z' });
    const reminder = await s.own.remind(people.hillevi!, { text: 'Ring Bo', dueAt: '2026-12-14T08:00:00.000Z' });
    expect((await (await s.get('/assistant/own')).json()).tasks).toMatchObject([{ id: task.id, kind: 'task' }]);
    for (const [path, as] of [
      [`/assistant/tasks/${task.id}`, 'hassan'],
      [`/assistant/tasks/${reminder.id}`, 'hillevi'],
      ['/assistant/tasks/id-99', 'hillevi'],
      [`/assistant/tasks/${'x'.repeat(81)}`, 'hillevi'],
    ] as const) {
      const refused = await s.remove(path, as);
      expect(refused.status).toBe(404);
      noStore(refused);
      expect(await refused.json()).toEqual({ error: 'Uppdraget finns inte.' });
    }
    // A reminder's path does not take a standing task away either.
    expect((await s.remove(`/assistant/reminders/${task.id}`)).status).toBe(404);
    const removed = await s.remove(`/assistant/tasks/${task.id}`);
    expect(removed.status).toBe(204);
    noStore(removed);
    expect((await s.remove(`/assistant/tasks/${task.id}`)).status).toBe(404);
    const listed = await (await s.get('/assistant/own')).json();
    expect(checkContract(AssistantOwnSchema, listed)).toBe(true);
    expect(listed.tasks).toEqual([]);
    expect(listed.reminders).toHaveLength(1);
    expect(s.store.audit.filter(a => a.action === 'assistant.task.removed')).toEqual([
      {
        actor: 'person:hillevi',
        action: 'assistant.task.removed',
        subject: `assistant-task:${task.id}`,
        at: T0,
        details: { owner: 'hillevi', by: 'person' },
      },
    ]);
  });
  test('the person switches new notes off and on; a body out of its contract or without the token changes nothing (D176 item 9)', async () => {
    const s = stack();
    const off = await s.put('/assistant/memory', JSON.stringify({ on: false }));
    expect(off.status).toBe(200);
    noStore(off);
    expect(await off.json()).toEqual({ on: false });
    expect((await (await s.get('/assistant/own')).json()).memory).toEqual({ on: false });
    expect((await (await s.get('/assistant/own', 'hassan')).json()).memory).toEqual({ on: true });
    for (const body of [
      '{"on":"no"}',
      '{}',
      '{"on":false,"more":1}',
      'not json',
      JSON.stringify({ on: 'x'.repeat(2000) }),
    ]) {
      const refused = await s.put('/assistant/memory', body);
      expect(refused.status).toBe(400);
      noStore(refused);
      expect((await refused.json()).error).toMatch(/^(Ogiltig förfrågan\.|För stor förfrågan\.)$/);
    }
    const forged = await s.routes.request(s.at('/assistant/memory'), {
      method: 'PUT',
      headers: { cookie: '__Host-clew-session=hillevi', origin: ORIGIN, 'content-type': 'application/json' },
      body: JSON.stringify({ on: true }),
    });
    expect(forged.status).toBe(403);
    expect(await s.store.memoryOn('hillevi')).toBe(false);
    expect(await (await s.put('/assistant/memory', JSON.stringify({ on: true }))).json()).toEqual({ on: true });
    expect(s.store.audit).toEqual([
      {
        actor: 'person:hillevi',
        action: 'assistant.memory.set',
        subject: 'person:hillevi',
        at: T0,
        details: { on: false },
      },
      {
        actor: 'person:hillevi',
        action: 'assistant.memory.set',
        subject: 'person:hillevi',
        at: T0,
        details: { on: true },
      },
    ]);
  });
  test('the person reads what the assistant did for them, a page at a time; another person reads none of it (D176 items 8 and 9)', async () => {
    const s = stack();
    const by = { conversation: 'c1' };
    const reminder = await s.own.remind(people.hillevi!, { text: 'Ring Bo', dueAt: '2026-12-14T08:00:00.000Z' }, by);
    await s.own.note(people.hillevi!, { text: 'Gillar te' }, by);
    // The person's own hand is no activity of the assistant's.
    await s.own.removeReminder(people.hillevi!, reminder.id);
    const read = await s.get('/assistant/activity');
    expect(read.status).toBe(200);
    noStore(read);
    const page = await read.json();
    expect(checkContract(AssistantActivityPageSchema, page)).toBe(true);
    expect(page).toEqual({
      items: [
        { id: '2', at: T0, kind: 'note-added', text: 'Gillar te' },
        { id: '1', at: T0, kind: 'reminder-set', text: 'Ring Bo' },
      ],
    });
    expect(await (await s.get('/assistant/activity', 'hassan')).json()).toEqual({ items: [] });
    for (const after of ['garbage', '2026-12-12T08:00:00.000Z', `${T0}|x`]) {
      const refused = await s.get(`/assistant/activity?after=${encodeURIComponent(after)}`);
      expect(refused.status).toBe(400);
      expect(await refused.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
    expect((await s.get('/assistant/activity', 'nobody')).status).toBe(401);
  });
});

test('only a person with CSRF can delegate, and only the server binds a reviewed proposal', async () => {
  const granted: unknown[] = [];
  const routes = mandateRoutes({
    guard: protectedRoute(read),
    requestId: async () => 'a'.repeat(64),
    item: async (_p, id) => ({ id, title: 'Trasig projektor' }),
    mandates: {
      list: async () => [],
      offers: async () => [],
      revoke: async (p, id) => p.id === 'hillevi' && id === 'mine',
      grant: async (p, input) => {
        granted.push([p.id, input]);
        return { ...input, id: 'mine', createdAt: T0 };
      },
    },
  });
  const path = 'http://clew.test/assistant/mandates';
  const send = (input: unknown, token = CSRF) =>
    routes.request(path, {
      method: 'POST',
      headers: headers('hillevi', { 'content-type': 'application/json', 'x-csrf-token': token }),
      body: JSON.stringify(input),
    });
  const base = {
    connector: 'hello',
    capability: 'hello.markDone',
    registrationId: '11111111-2222-3333-4444-555555555555',
    mandateRevision: 'v1',
  };
  const proposal = { ...base, kind: 'once', threadId: 'case1', action: { actionId: 'finish', version: '1' } };
  expect((await send(proposal, '')).status).toBe(403);
  for (const input of [
    { ...base, kind: 'once', requestId: 'a'.repeat(64) },
    { ...base, kind: 'ongoing', person: 'someone' },
    { ...base, kind: 'period', from: 100, until: 10 },
    { ...proposal, requestId: 'b'.repeat(64) },
  ])
    expect((await send(input)).status).toBe(400);
  expect(granted).toHaveLength(0);
  const saved = await send(proposal);
  expect(saved.status).toBe(201);
  noStore(saved);
  // The work item is kept with the grant; the answer names it by its title and never carries its bare id field.
  expect(granted).toEqual([['hillevi', { ...base, kind: 'once', threadId: 'case1', requestId: 'a'.repeat(64) }]]);
  expect(await saved.json()).toEqual({
    ...base,
    kind: 'once',
    requestId: 'a'.repeat(64),
    id: 'mine',
    createdAt: T0,
    item: { id: 'case1', title: 'Trasig projektor' },
  });
  for (const [as, status] of [
    ['hassan', 404],
    ['hillevi', 204],
  ] as const)
    expect((await routes.request(path + '/mine', { method: 'DELETE', headers: headers(as) })).status).toBe(status);
});

test('a one-off grant names its work item only while the person may read it, and never by its bare id', async () => {
  const base = {
    connector: 'desk',
    capability: 'desk.createCase',
    registrationId: '11111111-2222-3333-4444-555555555555',
    mandateRevision: 'v1',
    createdAt: T0,
  };
  const asked: [string, string][] = [];
  const titles: Record<string, string> = { readable: 'Trasig projektor i sal 12', other: 'Lampa i korridoren' };
  const routes = mandateRoutes({
    guard: protectedRoute(read),
    requestId: async () => 'a'.repeat(64),
    // As the item's own page reads it: only an item the person may read now has a title here.
    item: async (p, id) => {
      asked.push([p.id, id]);
      if (id === 'broken') throw new Error('store unavailable');
      if (id === 'moved') return { id: 'elsewhere', title: 'Fel ärende' };
      return titles[id] && p.id === 'hillevi' ? { id, title: titles[id] } : undefined;
    },
    mandates: {
      list: async () => [
        { ...base, id: 'm1', kind: 'once', requestId: '1'.repeat(64), threadId: 'readable' },
        { ...base, id: 'm2', kind: 'once', requestId: '2'.repeat(64), threadId: 'readable' },
        { ...base, id: 'm3', kind: 'once', requestId: '3'.repeat(64), threadId: 'other' },
        { ...base, id: 'm4', kind: 'once', requestId: '4'.repeat(64), threadId: 'closed' },
        { ...base, id: 'm5', kind: 'once', requestId: '5'.repeat(64), threadId: 'broken' },
        { ...base, id: 'm6', kind: 'once', requestId: '6'.repeat(64), threadId: 'moved' },
        { ...base, id: 'm7', kind: 'once', requestId: '7'.repeat(64) },
        { ...base, id: 'm8', kind: 'ongoing' },
      ],
      offers: async () => [],
      revoke: async () => false,
      grant: async () => {
        throw new Error('not here');
      },
    },
  });
  const listed = async (as: string) => {
    const response = await routes.request('http://clew.test/assistant/mandates', { headers: headers(as) });
    expect(response.status).toBe(200);
    noStore(response);
    return ((await response.json()) as { grants: Record<string, unknown>[] }).grants;
  };
  const mine = await listed('hillevi');
  expect(mine.map(g => [g.id, g.item])).toEqual([
    ['m1', { id: 'readable', title: 'Trasig projektor i sal 12' }],
    ['m2', { id: 'readable', title: 'Trasig projektor i sal 12' }],
    ['m3', { id: 'other', title: 'Lampa i korridoren' }],
    ['m4', undefined],
    ['m5', undefined],
    ['m6', undefined],
    ['m7', undefined],
    ['m8', undefined],
  ]);
  for (const g of mine) expect(g).not.toHaveProperty('threadId');
  // One read per work item, as the person who asks.
  expect(asked).toEqual([
    ['hillevi', 'readable'],
    ['hillevi', 'other'],
    ['hillevi', 'closed'],
    ['hillevi', 'broken'],
    ['hillevi', 'moved'],
  ]);
  // Someone who may not read the items is told nothing of them: no title, no id.
  const theirs = await listed('hassan');
  for (const g of theirs) {
    expect(g).not.toHaveProperty('item');
    expect(g).not.toHaveProperty('threadId');
    expect(JSON.stringify(g)).not.toContain('readable');
  }
});
