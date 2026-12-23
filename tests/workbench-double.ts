import { createHash } from 'node:crypto';
import { createLocalJWKSet, jwtVerify, type JWTPayload } from 'jose';
import { parseManifest, remoteConnector, type FetchLike } from '../packages/connectors/src/remote';
import { WORKBENCH_PUT_ROUTE, WORKBENCH_RELEASE_ROUTE } from '../packages/connectors/src/protocol';
import { testAuthority, testJwks } from './connector-authority';
import type { Actor } from '../packages/connectors/src/index';

/**
 * A workbench (D176 item 5) in the process, for the suites of the working material: the profile's five reads, a put
 * and a release behind the real transport (`remoteConnector`), every request verified as a connector must (the
 * installation's assertion, the route, the digest of the exact body, the `material` claim on a put). It keeps each
 * person's spaces apart, reads a file as CSV and a table as JSON Lines, and answers a query with the item's row count,
 * `queryRows` rows of its own, or a problem when the query names `hemlig`. Lifted from the double in
 * `tests/unit/workbench-profile.test.ts`, which tests the profile itself.
 */
export const WORKBENCH_SECRET = 'test-secret-test-secret';
const loose = { type: 'object' };
const read = (name: string, extra: object = {}) => ({
  name,
  kind: 'read',
  title: 'Räknebordet',
  description: 'Arbetsmaterial.',
  input: loose,
  output: loose,
  model: false,
  scope: {},
  ...extra,
});
export const workbenchManifest = (id = 'wb') => ({
  protocol: 1,
  id,
  kind: 'passthrough',
  source: 'Räknebordet',
  scan: false,
  areas: [],
  uses: [],
  workbench: {
    material: `${id}.material`,
    inspect: `${id}.inspect`,
    query: `${id}.query`,
    bars: `${id}.bars`,
    lines: `${id}.lines`,
  },
  capabilities: [
    read(`${id}.material`),
    read(`${id}.inspect`),
    read(`${id}.query`),
    read(`${id}.bars`, { view: { kind: 'series', body: 'series', chart: 'bar' } }),
    read(`${id}.lines`, { view: { kind: 'series', body: 'series', chart: 'line' } }),
  ],
});
export interface WorkbenchItemHeld {
  ref: string;
  kind: 'file' | 'table';
  name: string;
  size: number;
  sha256: string;
  rows: number;
  columns: number;
  expires: string;
}
export interface WorkbenchDoubleOptions {
  /** How many rows a query answers, of one column `n`; absent, one row with the item's row count. */
  queryRows?: number;
}
const series = {
  title: 'Antal',
  unit: 'st',
  period: 'Arbetsmaterial',
  dataAt: '2026-12-12T09:00:00.000Z',
  axis: 'category',
  categories: ['A', 'B', 'C'],
  series: [{ id: 'antal', label: 'Antal', role: 'actual', values: [1, 2, 3] }],
};
export function workbenchDouble(options: WorkbenchDoubleOptions = {}, id = 'wb') {
  const calls: Array<{ path: string; actor: string; body?: any }> = [];
  const puts: Array<{
    actor: string;
    claim: { space: string; kind: string; name: string; mediaType: string };
    bytes: Uint8Array;
  }> = [];
  const spaces = new Map<string, WorkbenchItemHeld[]>();
  const state = {
    down: false,
    putFails: false,
    queryRows: options.queryRows,
    /** How long a read of what a space holds takes. */
    materialDelayMs: 0,
  };
  let next = 0;
  const error = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status });
  const handle = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/clew/manifest') return Response.json(workbenchManifest(id));
    const bytes = new Uint8Array(await request.arrayBuffer());
    let claims: JWTPayload & Record<string, any>;
    try {
      const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
      claims = (await jwtVerify(token, createLocalJWKSet(await testJwks()), { issuer: 'clew', audience: id }))
        .payload as JWTPayload & Record<string, any>;
    } catch {
      return new Response('', { status: 401 });
    }
    if (
      request.headers.get('x-clew-connector-key') !== WORKBENCH_SECRET ||
      claims.path !== path ||
      claims.body !== createHash('sha256').update(bytes).digest('base64url') ||
      (path === WORKBENCH_PUT_ROUTE) !== (claims.material !== undefined)
    )
      return new Response('', { status: 401 });
    const actor = claims.actor.id as string;
    const json = path === WORKBENCH_PUT_ROUTE ? undefined : JSON.parse(new TextDecoder().decode(bytes));
    calls.push({ path, actor, ...(json ? { body: json } : {}) });
    const key = (space: unknown) => `${actor}:${String(space)}`;
    const items = (space: unknown) => spaces.get(key(space)) ?? [];
    switch (path) {
      case WORKBENCH_PUT_ROUTE: {
        const claim = claims.material as { space: string; kind: 'file' | 'table'; name: string; mediaType: string };
        if (state.putFails) return error(503, 'unavailable', 'Räknebordet svarar inte just nu.');
        const text = new TextDecoder().decode(bytes);
        if (text.startsWith('%PDF')) return error(400, 'invalid', 'Filen går inte att läsa som en tabell.');
        puts.push({ actor, claim, bytes });
        const lines = text.trim().split('\n');
        const table = claim.kind === 'table';
        const item: WorkbenchItemHeld = {
          ref: `item-${++next}`,
          kind: claim.kind,
          name: claim.name,
          size: bytes.length,
          sha256: createHash('sha256').update(bytes).digest('hex'),
          rows: table ? lines.length : lines.length - 1,
          columns: table ? Object.keys(JSON.parse(lines[0]!)).length : lines[0]!.split(',').length,
          expires: '2026-12-12T10:00:00.000Z',
        };
        spaces.set(key(claim.space), [...items(claim.space), item]);
        return Response.json({ item });
      }
      case WORKBENCH_RELEASE_ROUTE:
        spaces.set(key(json.space), json.item === undefined ? [] : items(json.space).filter(i => i.ref !== json.item));
        return new Response(null, { status: 204 });
      case `/clew/capabilities/${id}.material`:
        if (state.materialDelayMs) await new Promise(resolve => setTimeout(resolve, state.materialDelayMs));
        return Response.json({ output: { items: items(json.input.space) } });
      case `/clew/capabilities/${id}.inspect`: {
        const item = items(json.input.space).find(i => i.ref === json.input.item);
        if (!item) return error(404, 'not-found', 'Arbetsmaterialet finns inte.');
        return Response.json({
          output: {
            name: item.name,
            rows: item.rows,
            columns: [
              { name: 'namn', type: 'VARCHAR' },
              { name: 'antal', type: 'BIGINT' },
            ],
            sample: [
              ['A', 1],
              ['B', 2],
            ],
          },
        });
      }
      case `/clew/capabilities/${id}.query`: {
        const item = items(json.input.space).find(i => i.ref === json.input.item);
        if (!item) return error(404, 'not-found', 'Arbetsmaterialet finns inte.');
        for (const joined of json.input.with ?? [])
          if (!items(json.input.space).some(i => i.ref === joined.item))
            return error(404, 'not-found', 'Arbetsmaterialet finns inte.');
        if (/hemlig/.test(json.input.sql))
          return Response.json({ output: { problem: 'Kolumnen "hemlig" finns inte i tabellen t.' } });
        if (state.queryRows !== undefined)
          return Response.json({
            output: { columns: ['n'], rows: Array.from({ length: state.queryRows }, (_, i) => [i + 1]) },
          });
        return Response.json({ output: { columns: ['n'], rows: [[item.rows]] } });
      }
      case `/clew/capabilities/${id}.bars`:
      case `/clew/capabilities/${id}.lines`: {
        const item = items(json.input.space).find(i => i.ref === json.input.item);
        if (!item) return error(404, 'not-found', 'Arbetsmaterialet finns inte.');
        return Response.json({
          output: /hemlig/.test(json.input.sql) ? { problem: 'Kolumnen "hemlig" finns inte.' } : { series },
        });
      }
    }
    return error(404, 'not-found', 'Okänd väg.');
  };
  const fetch: FetchLike = async (input, init) => {
    if (state.down) throw new TypeError('fetch failed');
    return handle(new Request(input, init));
  };
  /** The workbench as a connector of the registry, behind the real transport. */
  const connector = () =>
    remoteConnector(parseManifest(workbenchManifest(id), id), {
      url: `http://${id}`,
      key: WORKBENCH_SECRET,
      assert: async (
        actor: Actor,
        chain: string[] = [],
        binding?: Parameters<Awaited<ReturnType<typeof testAuthority>>['assert']>[4],
      ) => (await testAuthority(WORKBENCH_SECRET)).assert(id, actor, [], chain, binding),
      fetch,
    });
  /** An item gone from a person's space, as one that expired is. */
  const expire = (actor: string, space: string, ref: string) =>
    spaces.set(
      `${actor}:${space}`,
      (spaces.get(`${actor}:${space}`) ?? []).filter(i => i.ref !== ref),
    );
  return { calls, puts, spaces, state, connector, expire, handle };
}
