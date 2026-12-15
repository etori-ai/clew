import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, jwtVerify, type JWTPayload } from 'jose';
import { Registry } from '../registry';
import { CapabilityError, openGovernance, UNKNOWN, type Actor } from '../../packages/connectors/src/index';
import { manifestProblems, parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { checkConnector } from '../../packages/connectors/src/check';
import {
  TOOLS_FILES_ROUTE,
  WORKBENCH_PUT_ROUTE,
  WORKBENCH_RELEASE_ROUTE,
  protocolSchema,
} from '../../packages/connectors/src/protocol';
import { computableReads } from '../../packages/connectors/src/validation';
import { WORKBENCH_TABLE_MEDIA } from '../../packages/contracts/src/workbench';
import { testAuthority, testJwks } from '../connector-authority';

/**
 * The workbench profile (D176 item 5) inside the process: a manifest that declares it, the transport that puts an
 * item's bytes and releases it as the person, the registry's governance around each of its entry points, the reads kept
 * out of every list a person or a model is shown, the installation's assertion on the put, and the conformance check's
 * probe. The service below verifies every assertion as a connector must: the route, the digest of the exact body (an
 * item's bytes on a put) and the `material` claim, which is the only place an item is named.
 */
const secret = 'test-secret-test-secret';
const hillevi: Actor = { id: 'hillevi', name: 'Hillevi Berg', unitId: 'u1', unitLabel: 'Skola', role: 'manager' };
const hassan: Actor = { id: 'hassan', name: 'Hassan Ali', unitId: 'u1', unitLabel: 'Skola', role: 'employee' };
const SPACE = '6f1c2a4e-1b2c-4d3e-8f4a-0123456789ab';
const CSV = new TextEncoder().encode('namn,antal\nA,1\nB,2\nC,3\n');
const hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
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
const manifestOf = (change: (m: any) => void = () => undefined, id = 'wb') => {
  const m: any = {
    protocol: 1,
    id,
    kind: 'passthrough',
    source: id === 'wb' ? 'Räknebordet' : 'Räknebordet 2',
    scan: false,
    areas: [],
    uses: ['calendar.today'],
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
      // An ordinary read that answers rows, beside the profile: what the administrator's compute switch is about.
      read(`${id}.rows`, {
        title: 'Rader',
        model: true,
        output: { type: 'object', properties: { rows: { type: 'array', items: { type: 'object' } } } },
        view: { kind: 'table', title: 'namn', fields: [{ key: 'namn', label: 'Namn' }] },
      }),
    ],
  };
  change(m);
  return m;
};
interface Options {
  /** A put's item names another digest. */
  wrongDigest?: boolean;
  /** A put's item names another name. */
  wrongName?: boolean;
  /** A put answers out of the profile's shape. */
  malformedPut?: boolean;
  /** The material read answers out of the profile's shape. */
  malformedMaterial?: boolean;
  /** A space answers whoever asks. */
  othersSee?: boolean;
  /** A released item is still listed. */
  keepAfterRelease?: boolean;
  /** A release answers not-found. */
  releaseNotFound?: boolean;
}
interface Item {
  ref: string;
  kind: 'file' | 'table';
  name: string;
  size: number;
  sha256: string;
  rows: number;
  columns: number;
  expires: string;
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
/** A workbench service in the process: one in-memory store of the profile, verifying every request as a connector must. */
function service(options: Options = {}, id = 'wb') {
  const calls: Array<{ path: string; claims: JWTPayload & Record<string, any>; body?: any; bytes?: Uint8Array }> = [];
  const spaces = new Map<string, Item[]>();
  let next = 0;
  const error = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status });
  const handle = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/clew/manifest') return Response.json(manifestOf(undefined, id));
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
      request.headers.get('x-clew-connector-key') !== secret ||
      claims.path !== path ||
      claims.body !== createHash('sha256').update(bytes).digest('base64url') ||
      (path === WORKBENCH_PUT_ROUTE) !== (claims.material !== undefined)
    )
      return new Response('', { status: 401 });
    const json = path === WORKBENCH_PUT_ROUTE ? undefined : JSON.parse(new TextDecoder().decode(bytes));
    calls.push({ path, claims, ...(json ? { body: json } : { bytes }) });
    const actor = claims.actor.id as string;
    const key = (space: unknown) => (options.othersSee ? String(space) : `${actor}:${String(space)}`);
    const items = (space: unknown) => spaces.get(key(space)) ?? [];
    switch (path) {
      case WORKBENCH_PUT_ROUTE: {
        const claim = claims.material as { space: string; kind: 'file' | 'table'; name: string };
        const text = new TextDecoder().decode(bytes);
        if (text.startsWith('%PDF')) return error(400, 'invalid', 'Filen går inte att läsa som en tabell.');
        const lines = text.trim().split('\n');
        const item: Item = {
          ref: `item-${++next}`,
          kind: claim.kind,
          name: options.wrongName ? 'annan.csv' : claim.name,
          size: bytes.length,
          sha256: options.wrongDigest ? 'f'.repeat(64) : hex(bytes),
          rows: lines.length - 1,
          columns: lines[0]!.split(',').length,
          expires: '2026-12-12T10:00:00.000Z',
        };
        if (options.malformedPut) return Response.json({ item: { ...item, size: 'stor' } });
        spaces.set(key(claim.space), [...items(claim.space), item]);
        return Response.json({ item });
      }
      case WORKBENCH_RELEASE_ROUTE: {
        if (options.releaseNotFound) return error(404, 'not-found', 'Arbetsmaterialet finns inte.');
        if (!options.keepAfterRelease)
          spaces.set(
            key(json.space),
            json.item === undefined ? [] : items(json.space).filter(i => i.ref !== json.item),
          );
        return new Response(null, { status: 204 });
      }
      case `/clew/capabilities/${id}.material`:
        return Response.json({
          output: options.malformedMaterial ? { items: [{ ref: 'item-1' }] } : { items: items(json.input.space) },
        });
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
        if (/hemlig/.test(json.input.sql))
          return Response.json({ output: { problem: 'Kolumnen "hemlig" finns inte i tabellen t.' } });
        return Response.json({ output: { columns: ['n'], rows: [[item.rows]] } });
      }
      case `/clew/capabilities/${id}.bars`:
      case `/clew/capabilities/${id}.lines`:
        return Response.json({
          output: /hemlig/.test(json.input.sql) ? { problem: 'Kolumnen "hemlig" finns inte.' } : { series },
        });
      case `/clew/capabilities/${id}.rows`:
        return Response.json({ output: { rows: [{ namn: 'A' }] } });
    }
    return error(404, 'not-found', 'Okänd väg.');
  };
  const fetch: FetchLike = (input, init) => handle(new Request(input, init));
  return { calls, spaces, fetch, handle };
}
/** The installation's signer, granting the callback `uses` names wherever it may: the workbench must not let it. */
const assertFor =
  (id: string) =>
  async (
    actor: Actor,
    chain: string[] = [],
    binding?: Parameters<Awaited<ReturnType<typeof testAuthority>>['assert']>[4],
  ) =>
    (await testAuthority(secret)).assert(id, actor, ['calendar.today'], chain, binding);
function world(options: Options = {}, change?: (m: any) => void) {
  const source = service(options);
  const refused: Array<{ topic: string; problem: string }> = [];
  const registry = new Registry({ onRefused: (_id, topic, problem) => refused.push({ topic, problem }) });
  registry.register(
    remoteConnector(parseManifest(manifestOf(change), 'wb'), {
      url: 'http://wb',
      key: secret,
      assert: assertFor('wb'),
      fetch: source.fetch,
    }),
  );
  return { ...source, registry, refused };
}
const put = (change: object = {}) => ({
  space: SPACE,
  kind: 'file' as const,
  name: 'Elever.csv',
  mediaType: 'Text/CSV',
  bytes: CSV,
  ...change,
});
const failsWith = async (promise: Promise<unknown>, code: string, message?: string) => {
  const error = await promise.then(
    () => undefined,
    e => e,
  );
  expect(error).toBeInstanceOf(CapabilityError);
  expect((error as CapabilityError).code).toBe(code as never);
  if (message) expect((error as Error).message).toBe(message);
};

describe('the workbench profile in a manifest (D176 item 5)', () => {
  test('loads, and the connector carries the five reads beside a put and a release', () => {
    const m = parseManifest(manifestOf(), 'wb');
    expect(m.workbench).toEqual({
      material: 'wb.material',
      inspect: 'wb.inspect',
      query: 'wb.query',
      bars: 'wb.bars',
      lines: 'wb.lines',
    });
    const connector = remoteConnector(m, { url: 'http://wb', assert: async () => 'x' });
    expect(Object.keys(connector.workbench!).sort()).toEqual(
      ['bars', 'inspect', 'lines', 'material', 'put', 'query', 'release'].sort(),
    );
    expect(
      remoteConnector(
        parseManifest(
          manifestOf(x => delete x.workbench),
          'wb',
        ),
        { url: 'http://wb', assert: async () => 'x' },
      ).workbench,
    ).toBeUndefined();
    // The published schema carries the profile's shapes.
    const defs = Object.keys(protocolSchema().$defs);
    for (const name of ['WorkbenchPutClaim', 'WorkbenchPutAnswer', 'WorkbenchRelease', 'WorkbenchChart'])
      expect(defs).toContain(name);
  });
  test('refuses names that are not five reads of the manifest, a model tool, a view on a read of its own shape and a chart that is not its own', () => {
    const problems = (change: (m: any) => void) => manifestProblems(manifestOf(change), 'wb');
    expect(problems(m => (m.workbench.material = 'wb.nothing'))).toEqual([
      'Workbench material names wb.nothing, which is not a read of this manifest (D176).',
    ]);
    expect(problems(m => (m.workbench.query = 'wb.inspect'))).toEqual([
      'Workbench query names wb.inspect, which workbench.inspect names too; name five reads (D176).',
    ]);
    expect(problems(m => (m.capabilities[2].model = true))).toEqual([
      "Workbench query capability wb.query is reached only through Clew's workbench entry points; declare model: false (D176).",
    ]);
    expect(problems(m => (m.capabilities[0].view = { kind: 'text', body: 'text' }))).toContain(
      'Workbench material capability wb.material has a shape of its own and declares no view (D176).',
    );
    expect(problems(m => (m.capabilities[3].view.chart = 'line'))).toEqual([
      "Workbench bars capability wb.bars declares a series view over the property series with chart: 'bar' (D176).",
    ]);
    expect(problems(m => delete m.capabilities[4].view)).toEqual([
      "Workbench lines capability wb.lines declares a series view over the property series with chart: 'line' (D176).",
    ]);
    // A read of another profile's shape is not one of the workbench's.
    expect(
      problems(m => {
        m.capabilities.push(read('wb.search'));
        m.workbench.inspect = 'wb.search';
      }),
    ).toContain(
      "Workbench inspect names wb.search, which has a shape of its own elsewhere (a profile, the header, assistants or tools); name a read of the workbench's own (D176).",
    );
    expect(problems(m => (m.capabilities[1].about = { entity: 'person' }))[0]).toMatch(/a profile read or the header/);
    expect(problems(m => (m.workbench.extra = 'x'))[0]).toMatch(/^\/workbench\/extra/);
  });
  test('the reads that answer rows are the table and list reads beside the profiles', () => {
    expect(computableReads(parseManifest(manifestOf(), 'wb'))).toEqual(['wb.rows']);
  });
});

describe('whose workbench a connector is (D176 item 5)', () => {
  test('the person in its audience, switched on, its query open to them and to the model; the first by id of two', () => {
    const { registry } = world();
    expect(registry.workbenchFor(hillevi)).toEqual({ connector: 'wb', source: 'Räknebordet' });
    expect(registry.workbenchFor(hassan)).toEqual({ connector: 'wb', source: 'Räknebordet' });
    registry.govern('wb', { ...openGovernance(), audience: { mode: 'selected', roles: ['manager'] } });
    expect(registry.workbenchFor(hassan)).toBeUndefined();
    expect(registry.workbenchFor(hillevi)).toBeDefined();
    registry.govern('wb', { ...openGovernance(), state: 'disabled' });
    expect(registry.workbenchFor(hillevi)).toBeUndefined();
    registry.govern('wb', { ...openGovernance(), toolsEnabled: false });
    expect(registry.workbenchFor(hillevi)).toBeUndefined();
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.query': { model: false } } });
    expect(registry.workbenchFor(hillevi)).toBeUndefined();
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.query': { enabled: false } } });
    expect(registry.workbenchFor(hillevi)).toBeUndefined();
    registry.govern('wb', openGovernance());
    const second = service({}, 'wa');
    registry.register(
      remoteConnector(parseManifest(manifestOf(undefined, 'wa'), 'wa'), {
        url: 'http://wa',
        key: secret,
        assert: assertFor('wa'),
        fetch: second.fetch,
      }),
    );
    expect(registry.workbenchFor(hillevi)).toEqual({ connector: 'wa', source: 'Räknebordet 2' });
    registry.govern('wa', { ...openGovernance(), state: 'disabled' });
    expect(registry.workbenchFor(hillevi)).toEqual({ connector: 'wb', source: 'Räknebordet' });
  });
});

describe('a put (D176 item 5)', () => {
  test('sends the bytes as the body and the item named in the material claim, with no callback grant, and answers the item', async () => {
    const { registry, calls } = world();
    const item = await registry.putMaterial(hillevi, 'wb', put());
    expect(item).toMatchObject({ kind: 'file', name: 'Elever.csv', size: CSV.length, sha256: hex(CSV), rows: 3 });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.path).toBe(WORKBENCH_PUT_ROUTE);
    expect(call!.bytes).toEqual(CSV);
    expect(call!.claims.material).toEqual({ space: SPACE, kind: 'file', name: 'Elever.csv', mediaType: 'text/csv' });
    expect(call!.claims.body).toBe(createHash('sha256').update(CSV).digest('base64url'));
    expect(call!.claims.callback).toBeUndefined();
    expect(call!.claims.actor.id).toBe('hillevi');
    // A table of a read, as JSON Lines.
    const rows = new TextEncoder().encode('{"namn":"A"}\n{"namn":"B"}\n');
    expect(
      await registry.putMaterial(hillevi, 'wb', {
        space: SPACE,
        kind: 'table',
        name: 'Rader (Räknebordet)',
        mediaType: WORKBENCH_TABLE_MEDIA,
        bytes: rows,
      }),
    ).toMatchObject({ kind: 'table', size: rows.length });
  });
  test('an item out of bounds is refused for the person and never sent', async () => {
    const { registry, calls } = world();
    await failsWith(
      registry.putMaterial(hillevi, 'wb', put({ name: 'Elever.pdf' })),
      'invalid',
      'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).',
    );
    await failsWith(registry.putMaterial(hillevi, 'wb', put({ bytes: new Uint8Array() })), 'invalid', 'Filen är tom.');
    await failsWith(registry.putMaterial(hillevi, 'wb', put({ name: '../Elever.csv' })), 'invalid');
    await failsWith(registry.putMaterial(hillevi, 'wb', put({ space: 'not-a-space' })), 'invalid');
    await failsWith(
      registry.putMaterial(hillevi, 'wb', put({ kind: 'table', name: 'Rader', mediaType: 'text/csv' })),
      'invalid',
      'Tabellen går inte att lämna över.',
    );
    await failsWith(
      registry.putMaterial(hillevi, 'wb', put({ kind: 'table', name: 'Rader', bytes: new Uint8Array() })),
      'invalid',
      'Tabellen är tom.',
    );
    expect(calls).toEqual([]);
  });
  test("the source's own refusal is passed on with its words", async () => {
    const { registry } = world();
    await failsWith(
      registry.putMaterial(hillevi, 'wb', put({ bytes: new TextEncoder().encode('%PDF-1.7') })),
      'invalid',
      'Filen går inte att läsa som en tabell.',
    );
  });
  test('an answer that does not name the bytes sent, or another name, or out of shape, is the source failing, reported without a value', async () => {
    for (const [options, problem] of [
      [{ wrongDigest: true }, 'an item does not name the bytes sent'],
      [{ wrongName: true }, 'an item names another kind or name than the one sent'],
      [{ malformedPut: true }, 'a put answer is not a WorkbenchPutAnswer'],
    ] as const) {
      const { registry, refused } = world(options);
      await failsWith(registry.putMaterial(hillevi, 'wb', put()), 'unavailable', 'Källans svar kunde inte verifieras.');
      expect(refused).toEqual([{ topic: 'workbench', problem }]);
    }
  });
  test('a connector that is not the person’s workbench answers as a name nobody registered, and nothing is sent', async () => {
    const { registry, calls } = world();
    registry.govern('wb', { ...openGovernance(), audience: { mode: 'selected', roles: ['manager'] } });
    await failsWith(registry.putMaterial(hassan, 'wb', put()), 'not-found', UNKNOWN);
    await failsWith(registry.putMaterial(hillevi, 'missing', put()), 'not-found', UNKNOWN);
    registry.govern('wb', { ...openGovernance(), toolsEnabled: false });
    await failsWith(registry.putMaterial(hillevi, 'wb', put()), 'not-found', UNKNOWN);
    expect(calls).toEqual([]);
  });
  test('the person’s live authority is read before the put and again after it', async () => {
    const { registry } = world();
    let asked = 0;
    await registry.putMaterial(hillevi, 'wb', put(), {
      authorize: async () => {
        asked++;
      },
    });
    expect(asked).toBe(2);
    await expect(
      registry.putMaterial(hillevi, 'wb', put(), {
        authorize: async () => {
          throw new Error('Session expired');
        },
      }),
    ).rejects.toThrow('Session expired');
  });
});

describe('the reads (D176 item 5)', () => {
  test('material, inspect, query and the two charts answer as the person, with no callback grant, each checked against the profile', async () => {
    const { registry, calls } = world();
    const item = await registry.putMaterial(hillevi, 'wb', put());
    expect((await registry.material(hillevi, 'wb', SPACE)).items.map(i => i.ref)).toEqual([item.ref]);
    // The space holds nothing for another person.
    expect((await registry.material(hassan, 'wb', SPACE)).items).toEqual([]);
    expect(await registry.inspectMaterial(hillevi, 'wb', { space: SPACE, item: item.ref })).toMatchObject({
      name: 'Elever.csv',
      rows: 3,
    });
    const query = { space: SPACE, item: item.ref, sql: 'SELECT count(*) AS n FROM t' };
    expect(await registry.queryMaterial(hillevi, 'wb', query)).toEqual({ columns: ['n'], rows: [[3]] });
    // A query that could not be run is answered with the engine's words, for the model to mend it.
    expect(await registry.queryMaterial(hillevi, 'wb', { ...query, sql: 'SELECT hemlig FROM t' })).toEqual({
      problem: 'Kolumnen "hemlig" finns inte i tabellen t.',
    });
    const chart = { ...query, title: 'Antal' };
    expect(await registry.chartMaterial(hillevi, 'wb', 'bars', chart)).toEqual({ series } as never);
    expect(await registry.chartMaterial(hillevi, 'wb', 'lines', chart)).toEqual({ series } as never);
    // A chart that could not be drawn says why, though its view draws a series.
    expect(await registry.chartMaterial(hillevi, 'wb', 'bars', { ...chart, sql: 'SELECT hemlig FROM t' })).toEqual({
      problem: 'Kolumnen "hemlig" finns inte.',
    });
    await failsWith(registry.chartMaterial(hillevi, 'wb', 'query' as never, chart), 'not-found', UNKNOWN);
    const reads = calls.filter(c => c.path.startsWith('/clew/capabilities/'));
    expect(reads.map(c => c.path)).toEqual([
      '/clew/capabilities/wb.material',
      '/clew/capabilities/wb.material',
      '/clew/capabilities/wb.inspect',
      '/clew/capabilities/wb.query',
      '/clew/capabilities/wb.query',
      '/clew/capabilities/wb.bars',
      '/clew/capabilities/wb.lines',
      '/clew/capabilities/wb.bars',
    ]);
    for (const c of reads) expect(c.claims.callback).toBeUndefined();
  });
  test('an input out of the profile’s shape is refused and never sent', async () => {
    const { registry, calls } = world();
    await failsWith(registry.material(hillevi, 'wb', 'not-a-space'), 'invalid');
    await failsWith(registry.queryMaterial(hillevi, 'wb', { space: SPACE, item: 'item-1', sql: '' }), 'invalid');
    await failsWith(
      registry.queryMaterial(hillevi, 'wb', { space: SPACE, item: 'item-1', sql: 'SELECT 1', extra: 1 } as never),
      'invalid',
    );
    await failsWith(
      registry.chartMaterial(hillevi, 'wb', 'bars', { space: SPACE, item: 'item-1', sql: 'SELECT 1' } as never),
      'invalid',
    );
    expect(calls).toEqual([]);
  });
  test('an answer out of the profile’s shape is the source failing, reported by its shape’s name alone', async () => {
    const { registry, refused } = world({ malformedMaterial: true });
    await failsWith(registry.material(hillevi, 'wb', SPACE), 'unavailable', 'Källans svar kunde inte verifieras.');
    expect(refused).toEqual([{ topic: 'workbench', problem: 'material answer is not a WorkbenchMaterial' }]);
  });
  test('a read of a connector that is not the person’s workbench answers as a name nobody registered', async () => {
    const { registry, calls } = world();
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.query': { model: false } } });
    await failsWith(registry.material(hillevi, 'wb', SPACE), 'not-found', UNKNOWN);
    await failsWith(registry.material(hillevi, 'finance', SPACE), 'not-found', UNKNOWN);
    expect(calls).toEqual([]);
  });
});

describe('a release (D176 item 5)', () => {
  test('erases one item or the whole space, as the person; what is gone already is no error', async () => {
    const { registry, calls } = world();
    const first = await registry.putMaterial(hillevi, 'wb', put());
    const second = await registry.putMaterial(hillevi, 'wb', put({ name: 'Andra.csv' }));
    await registry.releaseMaterial(hillevi, 'wb', { space: SPACE, item: first.ref });
    expect((await registry.material(hillevi, 'wb', SPACE)).items.map(i => i.ref)).toEqual([second.ref]);
    await registry.releaseMaterial(hillevi, 'wb', { space: SPACE });
    expect((await registry.material(hillevi, 'wb', SPACE)).items).toEqual([]);
    await registry.releaseMaterial(hillevi, 'wb', { space: SPACE, item: first.ref });
    const releases = calls.filter(c => c.path === WORKBENCH_RELEASE_ROUTE);
    expect(releases.map(c => c.body)).toEqual([
      { space: SPACE, item: first.ref },
      { space: SPACE },
      { space: SPACE, item: first.ref },
    ]);
    for (const c of releases) expect(c.claims).toMatchObject({ actor: { id: 'hillevi' } });
    for (const c of releases) expect(c.claims.callback).toBeUndefined();
    const gone = world({ releaseNotFound: true });
    await gone.registry.releaseMaterial(hillevi, 'wb', { space: SPACE });
    // A release out of shape is nothing to erase.
    await registry.releaseMaterial(hillevi, 'wb', { space: 'not-a-space' });
    expect(calls.filter(c => c.path === WORKBENCH_RELEASE_ROUTE)).toHaveLength(3);
  });
  test('stays open to the person while the workbench is closed to the assistant, and closes with the connector', async () => {
    const { registry, calls } = world();
    registry.govern('wb', { ...openGovernance(), toolsEnabled: false });
    await registry.releaseMaterial(hillevi, 'wb', { space: SPACE });
    expect(calls.map(c => c.path)).toEqual([WORKBENCH_RELEASE_ROUTE]);
    registry.govern('wb', { ...openGovernance(), state: 'disabled' });
    await failsWith(registry.releaseMaterial(hillevi, 'wb', { space: SPACE }), 'not-found', UNKNOWN);
    await failsWith(registry.releaseMaterial(hillevi, 'missing', { space: SPACE }), 'not-found', UNKNOWN);
  });
});

describe('the reads are reached only through the workbench entry points (D176 item 5)', () => {
  const five = ['wb.material', 'wb.inspect', 'wb.query', 'wb.bars', 'wb.lines'];
  test('no tool, view, menu row, area, catalogue or list of what a person may call names one', async () => {
    const { registry } = world({}, m => {
      m.areas = [
        { id: 'arbete', title: 'Arbete', roles: ['manager'], standing: ['wb.bars', 'wb.rows'], schedules: [] },
      ];
    });
    registry.govern('wb', {
      ...openGovernance(),
      capabilities: Object.fromEntries(five.map(name => [name, { menu: true as const }])),
    });
    const names = [
      ...registry.tools(hillevi).map(t => t.name),
      ...registry.views(hillevi).map(v => v.capability),
      ...registry.menu(hillevi).map(m => m.capability),
      ...registry.capabilitiesFor(hillevi).map(c => c.capability.name),
      ...registry.catalogueFor(hillevi).flatMap(c => c.capabilities.map(x => x.capability.name)),
      ...registry.standaloneActions(hillevi).map(a => a.capability),
    ];
    for (const name of five) expect(names).not.toContain(name);
    const [area] = await registry.areas(hillevi, { figures: false });
    expect(area!.standing.map(s => s.capability)).toEqual(['wb.rows']);
    // The ordinary read beside the profile is listed as any read is.
    expect(registry.views(hillevi).map(v => v.capability)).toContain('wb.rows');
  });
  test('a person’s own read finds the three that are not drawn as a name nobody registered; a drawn chart is read again by its name', async () => {
    const { registry, calls } = world();
    const item = await registry.putMaterial(hillevi, 'wb', put());
    for (const name of ['wb.material', 'wb.inspect', 'wb.query']) {
      await failsWith(registry.run(hillevi, name, { space: SPACE }), 'not-found', UNKNOWN);
      expect(registry.allowed(hillevi, name)).toBeUndefined();
    }
    const chart = { space: SPACE, item: item.ref, sql: 'SELECT namn, antal FROM t', title: 'Antal' };
    expect(registry.allowed(hillevi, 'wb.bars')).toBeDefined();
    expect(await registry.run(hillevi, 'wb.bars', chart)).toEqual({ series });
    expect(await registry.run(hillevi, 'wb.lines', chart)).toEqual({ series });
    // Never through another connector's callback.
    await failsWith(registry.clewFor(hillevi).call('wb.bars', chart), 'not-found', UNKNOWN);
    expect(calls.filter(c => c.path === '/clew/capabilities/wb.bars')).toHaveLength(1);
  });
});

describe('the reads an administrator lets be computed on (D176 item 5)', () => {
  test('a read that answers rows, switched on and open to the model; never one of the profile’s', () => {
    const { registry } = world();
    expect(registry.mayCompute('wb', 'wb.rows')).toBe(false);
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.rows': { compute: true } } });
    expect(registry.mayCompute('wb', 'wb.rows')).toBe(true);
    expect(registry.mayCompute('other', 'wb.rows')).toBe(false);
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.bars': { compute: true } } });
    expect(registry.mayCompute('wb', 'wb.bars')).toBe(false);
    registry.govern('wb', { ...openGovernance(), capabilities: { 'wb.rows': { compute: true, model: false } } });
    expect(registry.mayCompute('wb', 'wb.rows')).toBe(false);
    registry.govern('wb', {
      ...openGovernance(),
      toolsEnabled: false,
      capabilities: { 'wb.rows': { compute: true } },
    });
    expect(registry.mayCompute('wb', 'wb.rows')).toBe(false);
  });
});

describe("the installation's assertion on a put (D176 item 5)", () => {
  test('binds the bytes and the material claim there, and refuses either anywhere else or the route without them', async () => {
    const authority = await testAuthority(secret);
    const claim = { space: SPACE, kind: 'file', name: 'Elever.csv', mediaType: 'text/csv' };
    const token = await authority.assert('wb', hillevi, ['calendar.today'], [], {
      path: WORKBENCH_PUT_ROUTE,
      body: CSV,
      material: claim as never,
      callback: false,
    });
    expect(decodeJwt(token)).toMatchObject({
      path: WORKBENCH_PUT_ROUTE,
      body: createHash('sha256').update(CSV).digest('base64url'),
      material: claim,
    });
    expect(decodeJwt(token).callback).toBeUndefined();
    const refused = (binding: object) =>
      expect(authority.assert('wb', hillevi, [], [], binding as never)).rejects.toThrow(/workbench's put/);
    await refused({ path: WORKBENCH_PUT_ROUTE, body: CSV });
    await refused({ path: WORKBENCH_PUT_ROUTE, body: '{}', material: claim });
    await refused({ path: WORKBENCH_RELEASE_ROUTE, body: '{}', material: claim });
    await refused({ path: WORKBENCH_RELEASE_ROUTE, body: CSV });
    await refused({ path: TOOLS_FILES_ROUTE, body: CSV, material: claim });
    await refused({ path: WORKBENCH_PUT_ROUTE, body: CSV, material: { ...claim, space: 'not-a-space' } });
    await refused({
      path: WORKBENCH_PUT_ROUTE,
      body: CSV,
      material: claim,
      file: { tool: 'x', slot: 'y', name: 'Elever.csv', mediaType: 'text/csv' },
    });
  });
});

describe('the conformance check of the workbench (D176 item 5)', () => {
  const check = (options: Options = {}) => {
    const source = service(options);
    return checkConnector({
      url: 'http://wb',
      id: 'wb',
      key: secret,
      assert: assertFor('wb'),
      assertForeign: async actor =>
        (await testAuthority('another-installation')).assert('wb', actor, [], [], { path: '/x', body: '' }),
      fetch: source.fetch,
    });
  };
  const fails = (report: Awaited<ReturnType<typeof checkConnector>>) =>
    report.findings.filter(f => f.level === 'fail').map(f => f.text);
  test('puts a file, finds it listed to its person alone, counts it, releases it and finds it gone', async () => {
    const report = await check();
    expect(fails(report)).toEqual([]);
    expect(report.findings.map(f => f.text)).toEqual(
      expect.arrayContaining([
        'workbench: a CSV file of three rows put as manager was taken: 3 rows, 2 columns, its bytes named',
        'workbench: material lists the item put',
        'workbench: the space holds nothing for the employee',
        'workbench: a query counting the rows of the item put answered 3',
        'workbench: a released item is no longer listed',
      ]),
    );
    expect(report.items.find(i => i.label === 'Räknebordet')).toMatchObject({ level: 'ok' });
  });
  test('fails a source that shows a space to another person, keeps what was released or names other bytes', async () => {
    expect(fails(await check({ othersSee: true }))).toContain(
      "workbench: material lists the manager's item to the employee in the same space",
    );
    expect(fails(await check({ keepAfterRelease: true }))).toContain(
      'workbench: material still lists an item that was released',
    );
    expect(fails(await check({ wrongDigest: true }))).toEqual(
      expect.arrayContaining(['workbench: an item does not name the bytes sent']),
    );
  });
});
