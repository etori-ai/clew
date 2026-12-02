import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, EntityDetail, EntityKind } from '../../packages/contracts/src/index';
import { entityRoutes } from '../../apps/server/src/routes/entities';
import type { EntityUsecases } from '../../apps/server/src/modules/entities/usecases';

/**
 * The entities routes (D97, D161) are thin: they parse the address or the body, call one use case with the session's
 * context and answer what it returns. Whatever the reader may not reach answers the same 404 as an unknown address; a malformed source
 * name is a bad request. The use cases are stubbed here; `entities.test.ts` holds what they decide.
 */
const persona = { id: 'hillevi', name: 'Hillevi' } as AuthenticatedContext;
const detail = (key: string): EntityDetail => ({
  entity: { kind: 'person', key, sourceKey: 'anna.l', name: 'Anna' },
  relation: 'managed',
  actions: [],
  sections: [],
  cards: [],
});
function stack() {
  const calls: unknown[][] = [];
  const entities: Pick<EntityUsecases, 'list' | 'rows' | 'summary' | 'match' | 'detail' | 'section' | 'names'> = {
    list: async (p, kind, select) => {
      calls.push(['list', p.id, kind, ...(select ? [select] : [])]);
      return {
        kind,
        people: 0,
        found: 0,
        allGroups: [],
        groups: [],
        columns: [],
        lenses: [],
        actions: [],
        attention: [],
      };
    },
    rows: async (p, kind, capability, keys) => {
      calls.push(['rows', p.id, kind, capability, keys]);
      return capability === 'hr.absence' ? { capability, status: 'ok', rows: [] } : undefined;
    },
    summary: async (p, kind, capability, group) => {
      calls.push(['summary', p.id, kind, capability, group]);
      return capability === 'hr.absence'
        ? { capability, status: 'ok', of: 3, covered: 2, marked: 1, tone: 'warn', values: [] }
        : undefined;
    },
    match: async (p, kind, capability, fields) => {
      calls.push(['match', p.id, kind, capability, fields]);
      return capability === 'hr.absence' ? (fields.ref === 'emp:1' ? { key: 'anna' } : {}) : undefined;
    },
    detail: async (p, kind: EntityKind, key) => {
      calls.push(['detail', p.id, kind, key]);
      return key === 'nobody' ? undefined : detail(key);
    },
    section: async (p, kind, key, capability) => {
      calls.push(['section', p.id, kind, key, capability]);
      return key === 'nobody' ? undefined : { capability, status: 'timeout' };
    },
    names: async (p, subjects) => {
      calls.push(['names', p.id, subjects]);
      return subjects.filter(s => s.key !== 'nobody').map(s => ({ ...s, name: 'Namn ' + s.key }));
    },
  };
  const routes = entityRoutes({
    entities,
    // The session guard's part: who is signed in. The real guard also checks the cookie.
    guard: async (c, next) => {
      c.set('session', { context: persona } as never);
      await next();
    },
  });
  // Served as `main.ts` mounts it under /api/entities; the paths below are the part after that.
  const get = (path: string) => routes.request('http://clew.test' + path);
  const post = (path: string, body: string) =>
    routes.request('http://clew.test' + path, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body,
    });
  return { calls, get, post };
}

describe('the entities routes', () => {
  test('the list, the opened entity and its section reach their use case', async () => {
    const { calls, get } = stack();
    for (const path of ['/person', '/person/rows?capability=hr.absence']) {
      const old = await get(path);
      expect(old.status).toBe(409);
      expect(await old.json()).toEqual({
        error: 'Personal har uppdaterats. Ladda om sidan för att visa alla medarbetare.',
      });
    }
    expect((await get('/person?v=2')).status).toBe(200);
    expect(await (await get('/person/anna.lindqvist%40kommun')).json()).toMatchObject({
      entity: { key: 'anna.lindqvist@kommun' },
    });
    expect(await (await get('/person/anna/section?capability=appraisals.round')).json()).toEqual({
      capability: 'appraisals.round',
      status: 'timeout',
    });
    expect(calls).toEqual([
      ['list', 'hillevi', 'person'],
      ['detail', 'hillevi', 'person', 'anna.lindqvist@kommun'],
      ['section', 'hillevi', 'person', 'anna', 'appraisals.round'],
    ]);
  });
  test('the list as the reader narrowed it is posted: the words of a search stand in no address (D161)', async () => {
    const { calls, post } = stack();
    const select = { words: 'anna lind', group: 'unit-skola', size: 50, page: 2, lens: 'hr.absence' };
    expect((await post('/person/list', JSON.stringify(select))).status).toBe(200);
    expect((await post('/person/list', JSON.stringify({ pages: [{ group: 'unit-skola', page: 3 }] }))).status).toBe(
      200,
    );
    expect((await post('/unit/list', '{}')).status).toBe(200);
    for (const body of [
      '',
      'not json',
      '[]',
      JSON.stringify({ size: 30 }),
      JSON.stringify({ page: 0 }),
      JSON.stringify({ words: 'a'.repeat(101) }),
      JSON.stringify({ pages: [{ group: 'unit-skola', page: 1.5 }] }),
      JSON.stringify({ sort: 'name' }),
    ]) {
      const refused = await post('/person/list', body);
      expect([body.slice(0, 40), refused.status]).toEqual([body.slice(0, 40), 400]);
      expect(await refused.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
    expect((await post('/room/list', '{}')).status).toBe(404);
    expect(calls).toEqual([
      ['list', 'hillevi', 'person', select],
      ['list', 'hillevi', 'person', { pages: [{ group: 'unit-skola', page: 3 }] }],
      ['list', 'hillevi', 'unit', {}],
    ]);
  });
  test("a source's rows for the people a page draws, a lens as numbers and the person a row is about are posted", async () => {
    const { calls, post } = stack();
    expect(
      await (await post('/person/rows', JSON.stringify({ capability: 'hr.absence', keys: ['anna', 'erik'] }))).json(),
    ).toEqual({ capability: 'hr.absence', status: 'ok', rows: [] });
    expect(
      await (await post('/person/summary', JSON.stringify({ capability: 'hr.absence', group: 'unit-skola' }))).json(),
    ).toEqual({ capability: 'hr.absence', status: 'ok', of: 3, covered: 2, marked: 1, tone: 'warn', values: [] });
    expect(await (await post('/person/summary', JSON.stringify({ capability: 'hr.absence' }))).json()).toMatchObject({
      of: 3,
    });
    const match = (ref: string) => post('/person/match', JSON.stringify({ capability: 'hr.absence', fields: { ref } }));
    expect(await (await match('emp:1')).json()).toEqual({ key: 'anna' });
    // No row holds the values: an answer without a key, not a refusal.
    expect([(await match('emp:9')).status, await (await match('emp:9')).json()]).toEqual([200, {}]);
    expect(calls).toEqual([
      ['rows', 'hillevi', 'person', 'hr.absence', ['anna', 'erik']],
      ['summary', 'hillevi', 'person', 'hr.absence', 'unit-skola'],
      ['summary', 'hillevi', 'person', 'hr.absence', undefined],
      ['match', 'hillevi', 'person', 'hr.absence', { ref: 'emp:1' }],
      ['match', 'hillevi', 'person', 'hr.absence', { ref: 'emp:9' }],
      ['match', 'hillevi', 'person', 'hr.absence', { ref: 'emp:9' }],
    ]);
    // A source that is not the reader's answers the one 404, and what is not as its schema says is a bad request.
    for (const [path, body] of [
      ['/person/rows', { capability: 'hr.other', keys: [] }],
      ['/person/summary', { capability: 'hr.other' }],
      ['/person/match', { capability: 'hr.other', fields: { ref: 'emp:1' } }],
      ['/room/rows', { capability: 'hr.absence', keys: [] }],
    ] as const) {
      const answer = await post(path, JSON.stringify(body));
      expect([path, answer.status]).toEqual([path, 404]);
      expect(await answer.json()).toEqual({ error: 'Okänd adress.' });
    }
    for (const [path, body] of [
      ['/person/rows', { capability: 'hr.absence' }],
      ['/person/rows', { capability: 'Hr x', keys: [] }],
      ['/person/rows', { capability: 'hr.absence', keys: Array.from({ length: 1001 }, (_, i) => 'p' + i) }],
      ['/person/summary', { capability: 'hr.absence', group: '' }],
      ['/person/match', { capability: 'hr.absence', fields: {} }],
      ['/person/match', { capability: 'hr.absence', fields: { ref: 1 } }],
    ] as const) {
      const answer = await post(path, JSON.stringify(body));
      expect([path, JSON.stringify(body).slice(0, 50), answer.status]).toEqual([
        path,
        JSON.stringify(body).slice(0, 50),
        400,
      ]);
    }
  });
  test('a kind Clew does not have, a key outside the rule and a source not theirs all answer the one 404', async () => {
    const { calls, get } = stack();
    for (const path of [
      '/room',
      '/room/anna',
      '/room/anna/section?capability=hr.absence',
      '/person/nobody',
      '/person/nobody/section?capability=hr.absence',
    ]) {
      const answer = await get(path);
      expect([path, answer.status]).toEqual([path, 404]);
      expect(await answer.json()).toEqual({ error: 'Okänd adress.' });
      expect(answer.headers.get('cache-control')).toBe('no-store, private');
    }
    // The unknown kinds reached no use case.
    expect(calls.filter(c => c[2] === 'room')).toEqual([]);
  });
  test('a person called "rows" or "list" is opened as any other; a source name that is no name is a bad request', async () => {
    const { calls, get } = stack();
    expect(await (await get('/person/rows')).json()).toMatchObject({ entity: { key: 'rows' } });
    expect(await (await get('/person/list')).json()).toMatchObject({ entity: { key: 'list' } });
    for (const path of ['/person/anna/section', '/person/anna/section?capability=Hr x']) {
      const answer = await get(path);
      expect([path, answer.status]).toEqual([path, 400]);
      expect(await answer.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
    expect(calls).toEqual([
      ['detail', 'hillevi', 'person', 'rows'],
      ['detail', 'hillevi', 'person', 'list'],
    ]);
  });
  test('the names of a list: the subjects in the body reach the use case, at most 200; anything else is a bad request', async () => {
    const { calls, post } = stack();
    const subjects = [
      { entity: 'person', key: 'anna' },
      { entity: 'unit', key: 'unit-skola' },
      { entity: 'person', key: 'nobody' },
    ];
    const answer = await post('/names', JSON.stringify({ subjects }));
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({
      names: [
        { entity: 'person', key: 'anna', name: 'Namn anna' },
        { entity: 'unit', key: 'unit-skola', name: 'Namn unit-skola' },
      ],
    });
    const many = (n: number) =>
      JSON.stringify({ subjects: Array.from({ length: n }, (_, i) => ({ entity: 'person', key: 'p' + i })) });
    expect((await post('/names', many(200))).status).toBe(200);
    for (const body of [
      many(201),
      '',
      'not json',
      '[]',
      JSON.stringify({}),
      JSON.stringify({ subjects: [{ entity: 'room', key: 'a' }] }),
      JSON.stringify({ subjects: [{ entity: 'person', key: '' }] }),
      JSON.stringify({ subjects: [], extra: true }),
    ]) {
      const refused = await post('/names', body);
      expect([body.slice(0, 40), refused.status]).toEqual([body.slice(0, 40), 400]);
      expect(await refused.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
    expect(calls.map(c => [c[0], c[1], (c[2] as unknown[]).length])).toEqual([
      ['names', 'hillevi', 3],
      ['names', 'hillevi', 200],
    ]);
  });
});
