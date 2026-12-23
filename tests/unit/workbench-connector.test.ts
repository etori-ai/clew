import { afterEach, describe, expect, test } from 'bun:test';
import { createHash, createSign, generateKeyPairSync, randomUUID } from 'node:crypto';
import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { typedWorkbenchTable } from '../../packages/connectors/src/workbench-table';
import { checkContract } from '../../packages/contracts/src/index';
import {
  WorkbenchChartSchema,
  WorkbenchInspectionSchema,
  WorkbenchItemSchema,
  WorkbenchMaterialSchema,
  WorkbenchResultSchema,
} from '../../packages/contracts/src/workbench';
import { createConnector, manifest as workbenchManifest } from '../../connectors/workbench/connector.mjs';
import {
  EngineRefused,
  EngineUnavailable,
  runtimeEngine,
  type EngineAnswer,
  type EngineFile,
  type EngineInspection,
  type WorkbenchEngine,
} from '../../connectors/workbench/engine.mjs';
import { configOf } from '../../connectors/workbench/config.mjs';

/**
 * The workbench connector (D176 item 5) over its HTTP handler as Clew calls it, with an engine the test plays: what a
 * put keeps and refuses, the bounds, a space and an item that are one person's, expiry and release, the reads in the
 * profile's shapes, the link the engine downloads from, and the adapter for the tool runtime against a played HTTP
 * endpoint. The assertions are signed by a key of the test's own, as the protocol describes them, so that the suite
 * does not hang on Clew's server; one read is also signed by Clew's own test authority.
 */
const secret = 'workbench-test-transport-key';
const origin = 'http://workbench:4057';
type Actor = { id: string; name: string; unitId: string; unitLabel: string; role: 'manager' | 'employee' };
const hillevi: Actor = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
};
const hassan: Actor = {
  id: 'hassan',
  name: 'Hassan Ali',
  unitId: 'unit-omsorg',
  unitLabel: 'Hemtjänst Centrum',
  role: 'employee',
};

const { privateKey, publicKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
const jwks = { keys: [{ ...publicKey.export({ format: 'jwk' }), kid: 'workbench-test', alg: 'RS256', use: 'sig' }] };
const b64 = (value: string | Uint8Array) => Buffer.from(value).toString('base64url');
const digest = (body: string | Uint8Array) =>
  createHash('sha256')
    .update(typeof body === 'string' ? Buffer.from(body) : body)
    .digest('base64url');
const hex = (body: Uint8Array) => createHash('sha256').update(body).digest('hex');
/** An assertion as Clew signs one (D117): for one route and one body, with the `material` claim on a put. */
function sign(actor: Actor, path: string, body: string | Uint8Array, extra: Record<string, unknown> = {}) {
  const now = Math.floor(Date.now() / 1000);
  const capability = /^\/clew\/capabilities\/(.+)$/.exec(path)?.[1];
  const header = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT', kid: 'workbench-test' }));
  const payload = b64(
    JSON.stringify({
      iss: 'clew',
      aud: 'workbench',
      sub: actor.id,
      actor,
      iat: now,
      exp: now + 60,
      jti: randomUUID(),
      path,
      body: digest(body),
      ...(capability ? { capability } : {}),
      ...extra,
    }),
  );
  const signer = createSign('RSA-SHA256');
  signer.update(header + '.' + payload);
  return header + '.' + payload + '.' + signer.sign(privateKey).toString('base64url');
}

/** Bytes a request may carry as its body. */
type Bytes = Uint8Array<ArrayBuffer>;
const enc = (text: string): Bytes => new TextEncoder().encode(text);
const csv = (rows: string[]) => enc(rows.join('\n') + '\n');
/** A small CSV parser for the played engine: quotes, and the separator the header uses. */
function parseCsv(text: string) {
  const separator = [';', '\t', ','].find(s => (text.split('\n')[0] ?? '').includes(s)) ?? ',';
  const rows: string[][] = [];
  let row: string[] = [],
    field = '',
    quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') ((field += '"'), i++);
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === separator) (row.push(field), (field = ''));
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      (row.push(field), rows.push(row), (row = []), (field = ''));
    } else field += c;
  }
  if (field || row.length) (row.push(field), rows.push(row));
  return rows.filter(r => r.some(v => v !== ''));
}

type Call = { kind: 'inspect' | 'query'; user: string; files: EngineFile[]; sql?: string };
type Download = { url: string; status: number; text: string; headers: Headers };
/**
 * An engine the test plays: it downloads every file it is handed through the connector's own link route, as the
 * runtime does, reads a CSV as a table and answers a query with what the test says.
 */
function playedEngine() {
  const calls: Call[] = [];
  const downloads: Download[] = [];
  let handle: ((request: Request) => Promise<Response>) | undefined;
  const state: {
    inspect?: (texts: string[], files: EngineFile[]) => EngineInspection | Promise<EngineInspection>;
    query?: (call: Call) => EngineAnswer | Promise<EngineAnswer>;
  } = {};
  async function fetchAll(files: EngineFile[]) {
    const texts: string[] = [];
    for (const file of files) {
      const response = await handle!(new Request(file.url));
      const text = new TextDecoder().decode(await response.arrayBuffer());
      downloads.push({ url: file.url, status: response.status, text, headers: response.headers });
      if (response.status !== 200) throw new EngineUnavailable('DOWNLOAD_FAILED');
      texts.push(text);
    }
    return texts;
  }
  const engine: WorkbenchEngine = {
    async inspect(call) {
      calls.push({ kind: 'inspect', user: call.user, files: call.files });
      const texts = await fetchAll(call.files);
      if (state.inspect) return state.inspect(texts, call.files);
      return {
        files: call.files.map((file, i) => {
          if (file.filename.endsWith('.xlsx'))
            return {
              filename: file.filename,
              sheets: ['Lån', 'Om'].map(name => ({
                name,
                columns: [{ name: 'År', type: 'BIGINT' }],
                parsed_rows: name === 'Lån' ? 3 : 1,
                rejected_rows: 0,
                sample_rows: [{ År: '2026' }],
              })),
            };
          const [header = [], ...rows] = parseCsv(texts[i]!);
          return {
            filename: file.filename,
            sheets: [
              {
                name: 'Sheet1',
                columns: header.map(name => ({ name, type: 'VARCHAR' })),
                parsed_rows: rows.length,
                rejected_rows: 0,
                sample_rows: rows.slice(0, 5).map(r => Object.fromEntries(header.map((h, j) => [h, r[j] ?? null]))),
              },
            ],
          };
        }),
      };
    },
    async query(call) {
      const files = [call.file, ...call.files];
      const recorded: Call = { kind: 'query', user: call.user, files, sql: call.sql };
      calls.push(recorded);
      await fetchAll(files);
      return state.query ? state.query(recorded) : { columns: ['n'], rows: [[1]], truncated: false };
    },
  };
  return { engine, calls, downloads, state, bind: (h: typeof handle) => (handle = h) };
}

const directories: string[] = [];
afterEach(() => {
  for (const dir of directories.splice(0)) rmSync(dir, { recursive: true, force: true });
});

type Options = Partial<Parameters<typeof createConnector>[0]>;
function bench(options: Options = {}) {
  const directory = mkdtempSync(join(tmpdir(), 'clew-workbench-test-'));
  directories.push(directory);
  let at = Date.parse('2026-12-12T09:00:00Z');
  const played = playedEngine();
  const logs: string[] = [];
  const connector = createConnector({
    jwks,
    secret,
    engine: played.engine,
    fileOrigin: origin,
    directory,
    clock: () => at,
    log: line => logs.push(line),
    ...options,
  });
  played.bind(connector.handle);
  const space = randomUUID();
  const put = (
    name: string,
    bytes: Bytes,
    {
      actor = hillevi,
      kind = 'file',
      mediaType = 'text/csv',
      into = space,
    }: { actor?: Actor; kind?: string; mediaType?: string; into?: string } = {},
  ) => {
    const material = { space: into, kind, name, mediaType };
    return connector.handle(
      new Request('http://workbench/clew/workbench/put', {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + sign(actor, '/clew/workbench/put', bytes, { material }),
          'x-clew-connector-key': secret,
          'content-type': 'application/octet-stream',
        },
        body: bytes,
      }),
    );
  };
  const post = (path: string, actor: Actor, body: unknown, extra: Record<string, unknown> = {}) => {
    const text = JSON.stringify(body);
    return connector.handle(
      new Request('http://workbench' + path, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + sign(actor, path, text, extra),
          'x-clew-connector-key': secret,
          'content-type': 'application/json',
        },
        body: text,
      }),
    );
  };
  const read = (name: string, input: unknown, actor: Actor = hillevi) =>
    post('/clew/capabilities/' + name, actor, { actor, input });
  const output = async (name: string, input: unknown, actor: Actor = hillevi) => {
    const response = await read(name, input, actor);
    expect(response.status).toBe(200);
    return ((await response.json()) as { output: Record<string, unknown> }).output;
  };
  const putItem = async (name: string, bytes: Bytes, options: Parameters<typeof put>[2] = {}) => {
    const response = await put(name, bytes, options);
    const body = (await response.json()) as { item: Item };
    expect(response.status).toBe(200);
    return body.item;
  };
  return {
    connector,
    played,
    directory,
    space,
    logs,
    put,
    putItem,
    post,
    read,
    output,
    release: (input: unknown, actor: Actor = hillevi) => post('/clew/workbench/release', actor, input),
    files: () => readdirSync(directory),
    advance: (ms: number) => {
      at += ms;
    },
    now: () => at,
  };
}
type Item = {
  ref: string;
  kind: string;
  name: string;
  size: number;
  sha256: string;
  rows: number;
  columns: number;
  sheets?: string[];
  expires: string;
};
const refusal = async (response: Response) => ({
  status: response.status,
  ...((await response.json()) as { error: { code: string; message: string } }).error,
});
const budget = csv(['Enhet;Månad;Belopp', 'Skönsmons skola;2026-01;1234,50', 'Hemtjänst Centrum;2026-01;2500,00']);

describe('the manifest', () => {
  test("is one Clew's parser accepts, the workbench profile's rules included", async () => {
    const { parseManifest } = await import('../../packages/connectors/src/remote');
    expect(parseManifest(workbenchManifest, 'workbench').workbench).toBeDefined();
  });

  test('declares the workbench profile: five reads of its own, none offered to the model, two drawn as charts', () => {
    const manifest = workbenchManifest as {
      id: string;
      workbench: Record<string, string>;
      capabilities: Array<{
        name: string;
        kind: string;
        model: boolean;
        view?: { kind: string; body?: string; chart?: string };
      }>;
    };
    expect(manifest.id).toBe('workbench');
    expect(manifest.workbench).toEqual({
      material: 'workbench.material',
      inspect: 'workbench.inspect',
      query: 'workbench.query',
      bars: 'workbench.bars',
      lines: 'workbench.lines',
    });
    expect(manifest.capabilities.map(c => [c.name, c.kind, c.model])).toEqual(
      Object.values(manifest.workbench).map(name => [name, 'read', false]),
    );
    const views = Object.fromEntries(manifest.capabilities.map(c => [c.name, c.view]));
    expect(views['workbench.bars']).toEqual({ kind: 'series', body: 'series', chart: 'bar' });
    expect(views['workbench.lines']).toEqual({ kind: 'series', body: 'series', chart: 'line' });
  });
});

describe('a put', () => {
  test('keeps a file and answers the item: the bytes taken by size and SHA-256, its rows and columns, its expiry', async () => {
    const w = bench();
    const item = await w.putItem('Budget 2026.csv', budget);
    expect(checkContract(WorkbenchItemSchema, item)).toBe(true);
    expect(item).toMatchObject({ kind: 'file', name: 'Budget 2026.csv', size: budget.length, rows: 2, columns: 3 });
    expect(item.sha256).toBe(hex(budget));
    expect(item.ref).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(Date.parse(item.expires)).toBe(w.now() + 8 * 60 * 60_000);
    // The engine read it at the put, through its link, under a name that is not the person's.
    expect(w.played.calls).toMatchObject([{ kind: 'inspect', files: [{ filename: 'material.csv' }] }]);
    expect(w.played.downloads[0]!.text).toBe(new TextDecoder().decode(budget));
    const material = await w.output('workbench.material', { space: w.space });
    expect(checkContract(WorkbenchMaterialSchema, material)).toBe(true);
    expect(material).toEqual({ items: [item] });
    expect(w.files()).toEqual([item.ref]);
  });

  test("keeps a workbook with its sheets, read by the name's ending whatever the media type says", async () => {
    const w = bench();
    const bytes = new Uint8Array([0x50, 0x4b, 0x03, 0x04, 1, 2, 3]);
    const item = await w.putItem('Lån.XLSX', bytes, { mediaType: 'application/octet-stream' });
    expect(item).toMatchObject({ rows: 3, columns: 1, sheets: ['Lån', 'Om'] });
    expect(w.played.calls[0]!.files[0]!.filename).toBe('material.xlsx');
  });

  test('stores a table of JSON Lines as CSV for the engine, nested objects as dotted columns', async () => {
    const w = bench();
    const lines = [
      { enhet: 'Skönsmons skola', period: '2026-01', andel: 5.2, kod: '0012', chef: { namn: 'Åsa "Åsen" Öberg' } },
      { enhet: 'Hemtjänst Centrum', period: '2026-01', andel: null, kod: '0040', taggar: ['a', 'b'], aktiv: true },
    ];
    const bytes = enc(lines.map(l => JSON.stringify(l)).join('\n') + '\n');
    const item = await w.putItem('Sjukfrånvaro (Personalsystemet)', bytes, {
      kind: 'table',
      mediaType: 'application/x-ndjson',
    });
    expect(item).toMatchObject({ kind: 'table', size: bytes.length, sha256: hex(bytes), rows: 2, columns: 7 });
    expect(w.played.calls[0]!.files[0]!.filename).toBe('material.csv');
    expect(parseCsv(w.played.downloads[0]!.text)).toEqual([
      ['enhet', 'period', 'andel', 'kod', 'chef.namn', 'taggar', 'aktiv'],
      ['Skönsmons skola', '2026-01', '5.2', '0012', 'Åsa "Åsen" Öberg', '', ''],
      ['Hemtjänst Centrum', '2026-01', '', '0040', '', '["a","b"]', 'true'],
    ]);
  });

  test('refuses two fields that would make one dotted column, in one row or in two and in either order, naming the column and no value', async () => {
    const w = bench();
    const table = { kind: 'table', mediaType: 'application/x-ndjson' };
    const message = (column: string) =>
      `Tabellen har två olika fält som båda skulle bli kolumnen "${column}". Byt namn på det ena av dem.`;
    const cases: Array<[string, string]> = [
      // The review's line, and its fields the other way round.
      ['{"order.amount":12,"order":{"amount":45}}', 'order.amount'],
      ['{"order":{"amount":45},"order.amount":12}', 'order.amount'],
      // In two rows, either first, and with a row between them that has neither.
      ['{"order.amount":12}\n{"order":{"amount":45}}', 'order.amount'],
      ['{"order":{"amount":45}}\n{"order.amount":12}', 'order.amount'],
      ['{"order.amount":12,"x":1}\n{"x":2}\n{"order":{"amount":45},"x":3}', 'order.amount'],
      // Dots at several levels: three paths to a.b.c, any two of them meeting.
      ['{"a.b":{"c":1}}\n{"a":{"b.c":2}}', 'a.b.c'],
      ['{"a":{"b.c":1}}\n{"a":{"b":{"c":2}}}', 'a.b.c'],
      ['{"a.b":{"c":1},"a":{"b":{"c":2}}}', 'a.b.c'],
      // An empty key is a path of its own too.
      ['{"a":{"":1}}\n{"a.":2}', 'a.'],
      ['{"":{"a":1},".a":2}', '.a'],
    ];
    for (const [lines, column] of cases) {
      const refused = await refusal(await w.put('Rader', enc(lines + '\n'), table));
      expect([lines, refused]).toEqual([lines, { status: 400, code: 'invalid', message: message(column) }]);
      expect(refused.message).not.toMatch(/\d/);
    }
    // A long name is cut, so that the message stays within the protocol's 200 characters.
    const long = 'k'.repeat(150);
    const cut = await refusal(
      await w.put('Rader', enc(JSON.stringify({ [long + '.' + long]: 1, [long]: { [long]: 2 } })), table),
    );
    expect(cut.message).toBe(message('k'.repeat(80) + '…'));
    expect(cut.message.length).toBeLessThanOrEqual(200);
    expect(w.played.calls).toEqual([]);
    expect(w.files()).toEqual([]);
  });

  test('keeps a column that is one path in every row: dotted names alone, nested ones alone, and a key that is a value in one row and an object in another', async () => {
    const w = bench();
    const table = { kind: 'table', mediaType: 'application/x-ndjson' };
    const cases: Array<[string, string[][]]> = [
      ['{"order.amount":12}\n{"order.amount":45}', [['order.amount'], ['12'], ['45']]],
      ['{"order":{"amount":12}}\n{"order":{"amount":45}}', [['order.amount'], ['12'], ['45']]],
      ['{"a.b":{"c":1}}\n{"a.b":{"c":2}}', [['a.b.c'], ['1'], ['2']]],
      [
        '{"order":5}\n{"order":{"amount":1}}',
        [
          ['order', 'order.amount'],
          ['5', ''],
          ['', '1'],
        ],
      ],
      [
        '{"order":{"amount":1}}\n{"order":5}',
        [
          ['order.amount', 'order'],
          ['1', ''],
          ['', '5'],
        ],
      ],
    ];
    for (const [i, [lines, expected]] of cases.entries()) {
      await w.putItem('Rader ' + i, enc(lines + '\n'), table);
      expect([lines, parseCsv(w.played.downloads[i]!.text)]).toEqual([lines, expected]);
    }
  });

  test('typed tables protect every cell before inference and expose the requested names and types', async () => {
    const w = bench();
    const columns = [
      { name: 'ocr', type: 'identifier' },
      { name: 'amount', type: 'decimal', scale: 2 },
      { name: 'day', type: 'date' },
      { name: 'label"quoted', type: 'text' },
    ] as const;
    const rows = [
      ['1234567890123456789012345', '1234567890123456.10', '2024-02-29', "hej, 'värld'"],
      ['0012', '-0.01', null, ''],
    ];
    const table = typedWorkbenchTable(columns, rows);
    const item = await w.putItem('Typad', table.bytes, table);
    expect(item.rows).toBe(2);
    const csv = w.played.downloads[0]!.text;
    expect(csv).not.toContain('1234567890123456789012345');
    expect(csv).not.toContain('1234567890123456.10');
    const inspected = await w.output('workbench.inspect', { space: w.space, item: item.ref });
    expect(checkContract(WorkbenchInspectionSchema, inspected)).toBe(true);
    expect(inspected.sample).toEqual(rows);
    expect(inspected.columns).toEqual([
      { name: 'ocr', type: 'VARCHAR' },
      { name: 'amount', type: 'DECIMAL(38,2)' },
      { name: 'day', type: 'DATE' },
      { name: 'label"quoted', type: 'VARCHAR' },
    ]);
    await w.output('workbench.query', {
      space: w.space,
      item: item.ref,
      sql: 'SELECT SUM(amount) FROM t;',
      with: [{ item: item.ref, as: 'other' }],
    });
    const sql = w.played.calls.at(-1)!.sql!;
    expect(sql).toContain('AS "label""quoted"');
    expect(sql).toContain('"other" AS (SELECT ');
    expect(sql).not.toContain('värld');
    expect(sql).not.toContain('1234567890123456789012345');
  });

  test('typed tables refuse ambiguous types, invalid dates and implicit rounding before contacting the engine', async () => {
    const w = bench();
    const money = { name: 'amount', type: 'decimal', scale: 2 } as const;
    const table = typedWorkbenchTable([money], [['1.00']]);
    for (const [columns, row] of [
      [[money], [1.23]],
      [[money], ['1.1']],
      [[money], ['1.005']],
      [[money], ['1e2']],
      [[money], ['1'.repeat(37) + '.00']],
      [[{ ...money, scale: 19 }], ['1']],
      [[{ ...money, scale: '2) AS x FROM t' }], ['1']],
      [[{ name: 'd', type: 'date' }], ['2025-02-29']],
      [[{ name: 'd', type: 'date' }], ['01/12/2025']],
      [[{ name: 'id', type: 'identifier' }], [9007199254740992]],
      [[money], []],
      [
        [money, { ...money, name: 'AMOUNT' }],
        ['1.00', '1.00'],
      ],
    ]) {
      const bytes = enc(JSON.stringify({ columns }) + '\n' + JSON.stringify(row) + '\n');
      expect(await refusal(await w.put('Fel', bytes, table))).toMatchObject({ code: 'invalid' });
    }
    expect(w.played.calls).toHaveLength(0);
    expect(w.files()).toEqual([]);
  });

  test('typed material is removed if the reader drops a row or changes a column type', async () => {
    const w = bench();
    const table = typedWorkbenchTable([{ name: 'id', type: 'identifier' }], [['0001']]);
    for (const [rows, type] of [
      [0, 'VARCHAR'],
      [1, 'DOUBLE'],
    ] as const) {
      w.played.state.inspect = () => ({
        files: [
          {
            sheets: [
              { name: 't', columns: [{ name: 'c0', type }], parsed_rows: rows, rejected_rows: 0, sample_rows: [] },
            ],
          },
        ],
      });
      expect(await refusal(await w.put('Fel', table.bytes, table))).toMatchObject({ code: 'invalid' });
      expect(w.files()).toEqual([]);
    }
  });

  test('refuses rounded JSON integers before sending the table to the engine', async () => {
    const w = bench();
    for (const number of ['9007199254740993', '-9007199254740993', '1e500']) {
      const response = await w.put('Rader', enc('{"a":[' + number + ']}'), {
        kind: 'table',
        mediaType: 'application/x-ndjson',
      });
      expect(await refusal(response)).toMatchObject({
        code: 'invalid',
        message: expect.stringContaining('för stora tal'),
      });
    }
    expect(w.played.calls).toHaveLength(0);
    expect(w.files()).toEqual([]);
  });

  test('refuses unsafe inferred floating-point integers, including outside the sample, and retains exact text', async () => {
    const w = bench();
    const ocr = '1234567890123456789012345';
    for (const profile of [{ values: ['1.2345678901234568e+24'] }, { max: ocr }, { min: '-' + ocr }]) {
      w.played.state.inspect = () => ({
        files: [
          {
            sheets: [
              {
                name: 'Sheet1',
                columns: [{ name: 'OCR', type: 'DOUBLE', profile }],
                parsed_rows: 30,
                rejected_rows: 0,
                sample_rows: [],
              },
            ],
          },
        ],
      });
      expect(await refusal(await w.put('OCR.csv', enc('OCR\n' + ocr)))).toMatchObject({
        code: 'invalid',
        message: expect.stringContaining('avrundats'),
      });
      expect(w.files()).toEqual([]);
      expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [] });
    }
    w.played.state.inspect = () => ({
      files: [
        {
          sheets: [
            {
              name: 'Sheet1',
              columns: [{ name: 'OCR', type: 'VARCHAR', profile: { values: [ocr] } }],
              parsed_rows: 1,
              rejected_rows: 0,
              sample_rows: [{ OCR: ocr }],
            },
          ],
        },
      ],
    });
    const item = await w.putItem('OCR.csv', enc('OCR\n' + ocr));
    expect(await w.output('workbench.inspect', { space: w.space, item: item.ref })).toMatchObject({ sample: [[ocr]] });
  });

  test('takes a CSV in Windows-1252 and stores it as UTF-8, while size and SHA-256 are of the bytes received', async () => {
    const w = bench();
    // "Enhet;Chef\nSkönsmons skola;Åsa Öberg – vikarie\n" in Windows-1252: ö, Å, Ö and the dash are single bytes.
    const text = 'Enhet;Chef\nSkönsmons skola;Åsa Öberg – vikarie\n';
    const table: Record<string, number> = { ö: 0xf6, Å: 0xc5, Ö: 0xd6, '–': 0x96 };
    const bytes = new Uint8Array([...text].map(c => table[c] ?? c.charCodeAt(0)));
    expect(() => new TextDecoder('utf-8', { fatal: true }).decode(bytes)).toThrow();
    const item = await w.putItem('Personal.csv', bytes);
    expect(item).toMatchObject({ size: bytes.length, sha256: hex(bytes), rows: 1, columns: 2 });
    const served = w.played.downloads[0]!;
    expect(served.text).toBe(text);
    // The link's entity tag is the digest of what it serves, which is not what was received.
    expect(served.headers.get('etag')).toBe(`"${hex(enc(text))}"`);
    expect(served.headers.get('etag')).not.toBe(`"${item.sha256}"`);
  });

  test('refuses a file the engine cannot read as a table, and keeps nothing of it', async () => {
    const w = bench();
    w.played.state.inspect = () => {
      throw new EngineRefused('INVALID_FILE', 'The workbook could not be read.');
    };
    expect(await refusal(await w.put('Trasig.xlsx', enc('not a workbook')))).toEqual({
      status: 400,
      code: 'invalid',
      message: 'Filen går inte att läsa som en tabell.',
    });
    expect(w.files()).toEqual([]);
    expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [] });
    // The link the engine was handed answers nothing any more.
    const response = await w.connector.handle(new Request(w.played.calls[0]!.files[0]!.url));
    expect(response.status).toBe(404);
    // The engine refusing for size has its own words; an engine that cannot answer keeps nothing either.
    w.played.state.inspect = () => {
      throw new EngineRefused('INGEST_LIMIT', 'Workbook is empty or exceeds sheet/expanded size limits.');
    };
    expect((await refusal(await w.put('Stor.xlsx', enc('PK')))).message).toBe(
      'Filen är för stor för att läsas som en tabell.',
    );
    w.played.state.inspect = () => {
      throw new EngineUnavailable('BUSY');
    };
    expect(await refusal(await w.put('Budget.csv', budget))).toEqual({
      status: 503,
      code: 'unavailable',
      message: 'Räknebordet svarar inte just nu.',
    });
    expect(w.files()).toEqual([]);
  });

  test('refuses what is not a table before the engine is asked, in Swedish', async () => {
    const w = bench();
    const cases: Array<[Parameters<typeof w.put>, string]> = [
      [['Rapport.pdf', enc('%PDF')], 'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).'],
      [['.csv', enc('a\n1\n')], 'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).'],
      [['Tom.csv', new Uint8Array()], 'Filen är tom.'],
      [['Stor.csv', new Uint8Array(20 * 1024 * 1024 + 1)], 'Filen är för stor. Högst 20 MB.'],
      [
        ['Rader', enc('{"a":1}\nnot json\n'), { kind: 'table', mediaType: 'application/x-ndjson' }],
        'Tabellen går inte att läsa.',
      ],
      [['Rader', enc('[1,2]\n'), { kind: 'table', mediaType: 'application/x-ndjson' }], 'Tabellen går inte att läsa.'],
      [['Rader', enc('\n\n'), { kind: 'table', mediaType: 'application/x-ndjson' }], 'Tabellen är tom.'],
      [
        [
          'Rader',
          enc(JSON.stringify(Object.fromEntries(Array.from({ length: 201 }, (_, i) => ['k' + i, i])))),
          { kind: 'table', mediaType: 'application/x-ndjson' },
        ],
        'Tabellen har fler än 200 kolumner.',
      ],
      [['Rader', enc('{"a":1}\n'), { kind: 'table', mediaType: 'text/csv' }], 'Ogiltig förfrågan.'],
      [['Rader', enc('{"a":1}\n'), { kind: 'note' }], 'Ogiltig förfrågan.'],
      [['Bad/name.csv', budget], 'Ogiltig förfrågan.'],
      [['Budget.csv', budget, { into: 'not-a-space' }], 'Ogiltig förfrågan.'],
    ];
    for (const [args, message] of cases)
      expect([args[0], await refusal(await w.put(...args))]).toEqual([
        args[0],
        { status: 400, code: 'invalid', message },
      ]);
    expect(w.played.calls).toEqual([]);
    expect(w.files()).toEqual([]);
  });

  test('takes a table of up to 50 000 rows and refuses one more', async () => {
    const w = bench();
    const rows = (n: number) => enc(Array.from({ length: n }, (_, i) => `{"n":${i}}`).join('\n'));
    expect(
      (await w.putItem('Stor tabell', rows(50_000), { kind: 'table', mediaType: 'application/x-ndjson' })).rows,
    ).toBe(50_000);
    expect(
      (await refusal(await w.put('För stor', rows(50_001), { kind: 'table', mediaType: 'application/x-ndjson' })))
        .message,
    ).toBe('Tabellen har fler än 50 000 rader.');
  });
});

describe('the bounds', () => {
  test('a space holds at most 20 items', async () => {
    const w = bench();
    for (let i = 0; i < 20; i++) await w.putItem(`Fil ${i}.csv`, budget);
    expect(await refusal(await w.put('Fil 21.csv', budget))).toEqual({
      status: 400,
      code: 'invalid',
      message: 'Ett samtal får ha högst 20 filer och tabeller. Ta bort något först.',
    });
    // Another space of the same person takes one.
    await w.putItem('Annat samtal.csv', budget, { into: randomUUID() });
  });

  test('one person holds at most so many items and bytes in all, and everyone together at most so many bytes', async () => {
    const items = bench({ personItems: 2 });
    await items.putItem('A.csv', budget);
    await items.putItem('B.csv', budget, { into: randomUUID() });
    expect((await refusal(await items.put('C.csv', budget, { into: randomUUID() }))).message).toBe(
      'Du har för många filer och tabeller just nu. Ta bort något först.',
    );
    // Another person is not held to Hillevi's count.
    await items.putItem('Hassans.csv', budget, { actor: hassan, into: randomUUID() });

    const bytes = bench({ personBytes: budget.length * 2 });
    await bytes.putItem('A.csv', budget);
    await bytes.putItem('B.csv', budget);
    expect((await refusal(await bytes.put('C.csv', budget))).message).toBe(
      'Du har för mycket arbetsmaterial just nu. Ta bort något först.',
    );
    // Released, the bytes are free again.
    const [first] = (await bytes.output('workbench.material', { space: bytes.space })).items as Item[];
    expect((await bytes.release({ space: bytes.space, item: first!.ref })).status).toBe(204);
    await bytes.putItem('C.csv', budget);

    const total = bench({ totalBytes: budget.length });
    await total.putItem('A.csv', budget);
    expect(await refusal(await total.put('B.csv', budget, { actor: hassan, into: randomUUID() }))).toEqual({
      status: 503,
      code: 'unavailable',
      message: 'Räknebordet är fullt just nu. Försök igen senare.',
    });
  });
});

describe("another person's material", () => {
  test('does not exist: their space holds nothing, their item is not found, and a release leaves it', async () => {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    expect(await w.output('workbench.material', { space: w.space }, hassan)).toEqual({ items: [] });
    const unknown = await refusal(await w.read('workbench.inspect', { space: w.space, item: randomUUID() }));
    for (const [name, input] of [
      ['workbench.inspect', { space: w.space, item: item.ref }],
      ['workbench.query', { space: w.space, item: item.ref, sql: 'SELECT 1' }],
      ['workbench.bars', { space: w.space, item: item.ref, sql: 'SELECT 1', title: 'x' }],
    ] as const)
      expect(await refusal(await w.read(name, input, hassan))).toEqual(unknown);
    expect(unknown).toEqual({ status: 404, code: 'not-found', message: 'Arbetsmaterialet finns inte.' });
    // A put into their space is refused as a space that does not exist.
    expect(await refusal(await w.put('In.csv', budget, { actor: hassan }))).toEqual(unknown);
    // A release of theirs, of one item or the whole space, leaves Hillevi's as it is.
    expect((await w.release({ space: w.space, item: item.ref }, hassan)).status).toBe(204);
    expect((await w.release({ space: w.space }, hassan)).status).toBe(204);
    expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [item] });
    // Hassan's own item, joined in a query of Hillevi's, does not exist either.
    const hassans = await w.putItem('Egen.csv', budget, { actor: hassan, into: randomUUID() });
    expect(w.files().sort()).toEqual([item.ref, hassans.ref].sort());
    expect(
      await refusal(
        await w.read('workbench.query', {
          space: w.space,
          item: item.ref,
          with: [{ item: hassans.ref, as: 'other' }],
          sql: 'SELECT 1',
        }),
      ),
    ).toEqual(unknown);
  });
});

describe('expiry and release', () => {
  test('an item expires by itself at its time, bytes and all, and its link answers nothing', async () => {
    const w = bench({ lifetimeMinutes: 60 });
    const first = await w.putItem('A.csv', budget);
    w.advance(30 * 60_000);
    const second = await w.putItem('B.csv', budget);
    expect(Date.parse(second.expires) - Date.parse(first.expires)).toBe(30 * 60_000);
    w.advance(30 * 60_000);
    // A sweep without any request erases what has expired.
    w.connector.sweep();
    expect(w.files()).toEqual([second.ref]);
    expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [second] });
    expect(await refusal(await w.read('workbench.inspect', { space: w.space, item: first.ref }))).toMatchObject({
      status: 404,
    });
    w.advance(30 * 60_000);
    expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [] });
    expect(w.files()).toEqual([]);
    expect(w.logs.filter(l => l.startsWith('expired'))).toHaveLength(2);
  });

  test('a release erases one item at once, or the whole space; what is gone already is no error', async () => {
    const w = bench();
    const a = await w.putItem('A.csv', budget);
    const b = await w.putItem('B.csv', budget);
    const c = await w.putItem('C.csv', budget);
    expect((await w.release({ space: w.space, item: a.ref })).status).toBe(204);
    expect(w.files().sort()).toEqual([b.ref, c.ref].sort());
    expect((await w.release({ space: w.space, item: a.ref })).status).toBe(204);
    expect((await w.release({ space: w.space })).status).toBe(204);
    expect(w.files()).toEqual([]);
    expect(await w.output('workbench.material', { space: w.space })).toEqual({ items: [] });
    expect((await w.release({ space: randomUUID() })).status).toBe(204);
    expect(await refusal(await w.release({ space: w.space, item: 'a/b' }))).toMatchObject({ status: 400 });
    // The space stays the person's after it is emptied.
    expect(await refusal(await w.put('In.csv', budget, { actor: hassan }))).toMatchObject({ status: 404 });
  });

  test('closing erases everything; a new process erases what an earlier one left', async () => {
    const w = bench();
    await w.putItem('A.csv', budget);
    w.connector.close();
    expect(w.files()).toEqual([]);
    const left = bench();
    await left.putItem('A.csv', budget);
    createConnector({ jwks, secret, engine: left.played.engine, fileOrigin: origin, directory: left.directory });
    expect(left.files()).toEqual([]);
  });
});

describe('the reads', () => {
  test("inspect answers the engine's profile in the profile's shape, rows aligned with the columns", async () => {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    const many = Array.from({ length: 30 }, (_, i) => `v${i}`);
    w.played.state.inspect = () => ({
      files: [
        {
          sheets: [
            {
              name: 'Sheet1',
              columns: [
                { name: 'Enhet', type: 'VARCHAR', profile: { distinctCount: 3, values: ['A', 'B', ''] } },
                { name: 'Kod', type: 'VARCHAR', profile: { distinctCount: 30, values: many } },
                { name: 'Belopp', type: 'DOUBLE', profile: { distinctCount: 900, min: '1.5', max: '99000' } },
                {
                  name: 'Text',
                  type: 'VARCHAR',
                  profile: { distinctCount: 800, examples: ['x', 'y', 'z', 'w'], hint: 'Cast with TRY_CAST.' },
                },
              ],
              parsed_rows: 1200,
              rejected_rows: 2,
              sample_rows: [
                { Belopp: 1.5, Enhet: 'A', Kod: 7n as unknown, Text: { nested: true } },
                { Enhet: 'B', Kod: 'v1', Belopp: null, Text: 'x'.repeat(5000) },
              ],
            },
          ],
        },
      ],
    });
    const inspection = await w.output('workbench.inspect', { space: w.space, item: item.ref });
    expect(checkContract(WorkbenchInspectionSchema, inspection)).toBe(true);
    expect(inspection).toMatchObject({
      name: 'Budget.csv',
      rows: 1200,
      rejected: 2,
      columns: [
        { name: 'Enhet', type: 'VARCHAR', distinct: 3, values: ['A', 'B', ''] },
        { name: 'Kod', type: 'VARCHAR', distinct: 30, examples: ['v0', 'v1', 'v2'] },
        {
          name: 'Belopp',
          type: 'DOUBLE',
          distinct: 900,
          min: '1.5',
          max: '99000',
          hint: expect.stringContaining('SUM(CAST(amount AS DECIMAL(18,2)))'),
        },
        { name: 'Text', type: 'VARCHAR', distinct: 800, examples: ['x', 'y', 'z'], hint: 'Cast with TRY_CAST.' },
      ],
    });
    expect((inspection.columns as Array<Record<string, unknown>>)[1]!.values).toBeUndefined();
    expect('sheet' in inspection).toBe(false);
    const sample = inspection.sample as unknown[][];
    expect(sample[0]).toEqual(['A', '7', 1.5, '{"nested":true}']);
    expect(sample[1]!.slice(0, 3)).toEqual(['B', 'v1', null]);
    expect((sample[1]![3] as string).length).toBe(4000);
  });

  test("inspect names a workbook's sheet, the first unless one is asked for, and refuses a sheet it lacks", async () => {
    const w = bench();
    const item = await w.putItem('Lån.xlsx', enc('PK'));
    expect(await w.output('workbench.inspect', { space: w.space, item: item.ref })).toMatchObject({
      sheet: 'Lån',
      rows: 3,
    });
    expect(await w.output('workbench.inspect', { space: w.space, item: item.ref, sheet: 'Om' })).toMatchObject({
      sheet: 'Om',
      rows: 1,
    });
    expect(
      await refusal(await w.read('workbench.inspect', { space: w.space, item: item.ref, sheet: 'Saknas' })),
    ).toEqual({
      status: 404,
      code: 'not-found',
      message: 'Arbetsboken har inget blad med det namnet.',
    });
  });

  test('a query hands the engine the item and the joined ones as links, and answers its result', async () => {
    const w = bench();
    const main = await w.putItem('Budget.csv', budget);
    const book = await w.putItem('Lån.xlsx', enc('PK'));
    const table = await w.putItem('Tabell', enc('{"a":1}\n'), { kind: 'table', mediaType: 'application/x-ndjson' });
    w.played.state.query = () => ({
      columns: ['Enhet', 'Summa', ''],
      rows: [
        ['A', 12.5, '3'],
        ['B', null, 4n as unknown],
      ],
      truncated: true,
    });
    const answer = await w.output('workbench.query', {
      space: w.space,
      item: main.ref,
      sheet: 'ignored for a CSV',
      with: [
        { item: book.ref, sheet: 'Om', as: 'lan' },
        { item: table.ref, as: 'tabell' },
      ],
      sql: 'SELECT Enhet, SUM(x) AS Summa FROM t JOIN lan USING (Enhet)',
    });
    expect(checkContract(WorkbenchResultSchema, answer)).toBe(true);
    expect(answer).toEqual({
      columns: ['Enhet', 'Summa', 'column3'],
      rows: [
        ['A', 12.5, '3'],
        ['B', null, '4'],
      ],
      truncated: true,
    });
    const call = w.played.calls.at(-1)!;
    expect(call.sql).toBe('SELECT Enhet, SUM(x) AS Summa FROM t JOIN lan USING (Enhet)');
    expect(call.files.map(f => ({ ...f, url: new URL(f.url).pathname }))).toEqual([
      { filename: 'material.csv', url: `/api/v1/files/${main.ref}/original/download/` },
      { filename: 'material.xlsx', sheet: 'Om', alias: 'lan', url: `/api/v1/files/${book.ref}/original/download/` },
      { filename: 'material.csv', alias: 'tabell', url: `/api/v1/files/${table.ref}/original/download/` },
    ] as never);
    // The person is a key of the workbench's own at the engine, the same on every call, never their id.
    expect(new Set(w.played.calls.map(c => c.user)).size).toBe(1);
    expect(call.user).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(call.user).not.toContain('hillevi');
  });

  test("a query the engine refuses is answered as a problem in the engine's words, cut to 600, and never logged", async () => {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    const secretCell = 'Referenced column "Hemlig cell" not found. ';
    w.played.state.query = () => {
      throw new EngineRefused('QUERY_REJECTED', secretCell + 'x'.repeat(900));
    };
    const answer = await w.output('workbench.query', { space: w.space, item: item.ref, sql: 'SELECT "Hemlig cell"' });
    expect(checkContract(WorkbenchResultSchema, answer)).toBe(true);
    expect((answer.problem as string).startsWith(secretCell)).toBe(true);
    expect((answer.problem as string).length).toBe(600);
    expect(w.logs.join('\n')).not.toContain('Hemlig');
    // Aliases that clash are a problem before the engine is asked.
    const calls = w.played.calls.length;
    expect(
      await w.output('workbench.query', {
        space: w.space,
        item: item.ref,
        with: [
          { item: item.ref, as: 'b' },
          { item: item.ref, as: 'b' },
        ],
        sql: 'SELECT 1',
      }),
    ).toHaveProperty('problem');
    expect(
      await w.output('workbench.query', {
        space: w.space,
        item: item.ref,
        with: [{ item: item.ref, as: 't' }],
        sql: 'SELECT 1',
      }),
    ).toHaveProperty('problem');
    expect(w.played.calls.length).toBe(calls);
    // An engine that cannot answer is the workbench failing.
    w.played.state.query = () => {
      throw new EngineUnavailable('TIMEOUT');
    };
    expect(await refusal(await w.read('workbench.query', { space: w.space, item: item.ref, sql: 'SELECT 1' }))).toEqual(
      {
        status: 503,
        code: 'unavailable',
        message: 'Räknebordet svarar inte just nu.',
      },
    );
  });

  test('a read with input outside its schema is refused', async () => {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    for (const [name, input] of [
      ['workbench.material', {}],
      ['workbench.material', { space: w.space, extra: 1 }],
      ['workbench.inspect', { space: w.space }],
      ['workbench.query', { space: w.space, item: item.ref }],
      ['workbench.query', { space: w.space, item: item.ref, sql: 'x'.repeat(10_001) }],
      ['workbench.query', { space: w.space, item: item.ref, sql: 'SELECT 1', with: [{ item: item.ref, as: 'Bad' }] }],
      [
        'workbench.query',
        { space: w.space, item: item.ref, sql: 'SELECT 1', with: Array(5).fill({ item: item.ref, as: 'a' }) },
      ],
      ['workbench.bars', { space: w.space, item: item.ref, sql: 'SELECT 1' }],
      ['workbench.lines', { space: w.space, item: item.ref, sql: 'SELECT 1', title: 'x', unit: 'x'.repeat(25) }],
    ] as const)
      expect([name, await refusal(await w.read(name, input))]).toEqual([
        name,
        { status: 400, code: 'invalid', message: 'Ogiltig förfrågan.' },
      ]);
    expect(await refusal(await w.read('workbench.nothing', {}))).toMatchObject({ status: 404, code: 'not-found' });
  });

  test('bars and lines draw the result as a Series: categories first, every other column a series of numbers', async () => {
    const w = bench();
    const item = await w.putItem('Budget 2026.csv', budget);
    w.played.state.query = () => ({
      columns: ['Enhet', 'Summa', 'Antal'],
      rows: [
        ['Hemtjänst Centrum', 5250.75, '2'],
        ['Skönsmons skola', null, '1e3'],
        [null, 1, '-4.5'],
      ],
      truncated: false,
    });
    const input = { space: w.space, item: item.ref, sql: 'SELECT …', title: 'Budget per enhet' };
    const bars = await w.output('workbench.bars', { ...input, unit: 'kr' });
    expect(checkContract(WorkbenchChartSchema, bars)).toBe(true);
    expect(bars).toEqual({
      series: {
        title: 'Budget per enhet',
        unit: 'kr',
        period: 'Budget 2026.csv',
        dataAt: new Date(w.now()).toISOString(),
        axis: 'category',
        categories: ['Hemtjänst Centrum', 'Skönsmons skola', '(saknas)'],
        series: [
          { id: 's1', label: 'Summa', role: 'actual', values: [5250.75, null, 1] },
          { id: 's2', label: 'Antal', role: 'actual', values: [2, 1000, -4.5] },
        ],
      },
    });
    const lines = await w.output('workbench.lines', input);
    expect(checkContract(WorkbenchChartSchema, lines)).toBe(true);
    expect(lines).toMatchObject({ series: { axis: 'time', unit: '' } });
  });

  test('what cannot be drawn is a problem: a value that is no number, one column, too many, too few or too many rows', async () => {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    const input = { space: w.space, item: item.ref, sql: 'SELECT …', title: 'Diagram' };
    const answers: Array<[EngineAnswer, RegExp]> = [
      [{ columns: ['a', 'b'], rows: [['x', '1,5']], truncated: false }, /not a number in row 1/],
      [{ columns: ['a'], rows: [['x']], truncated: false }, /at least two columns/],
      [{ columns: ['a', ...'bcdefgh'], rows: [['x', 1, 2, 3, 4, 5, 6, 7]], truncated: false }, /at most 6 series/],
      [{ columns: ['a', 'b'], rows: [], truncated: false }, /no rows/],
      [
        { columns: ['a', 'b'], rows: Array.from({ length: 101 }, (_, i) => [String(i), i]), truncated: false },
        /at most 100 categories/,
      ],
      [{ columns: ['a', 'b'], rows: [['x', 1]], truncated: true }, /at most 100 categories/],
    ];
    for (const [answer, message] of answers) {
      w.played.state.query = () => answer;
      const chart = await w.output('workbench.bars', input);
      expect(checkContract(WorkbenchChartSchema, chart)).toBe(true);
      expect(chart.problem).toMatch(message);
    }
  });
});

describe('the link the engine downloads from', () => {
  async function linked() {
    const w = bench();
    const item = await w.putItem('Budget.csv', budget);
    const url = w.played.calls[0]!.files[0]!.url;
    return {
      w,
      item,
      url,
      get: (u: string, headers: Record<string, string> = {}) => w.connector.handle(new Request(u, { headers })),
    };
  }

  test('answers the stored bytes whole, with their length, type and entity tag, and 304 to a matching tag', async () => {
    const { url, get } = await linked();
    expect(url).toMatch(
      /^http:\/\/workbench:4057\/api\/v1\/files\/[0-9a-f-]{36}\/original\/download\/\?token=\d+\.[A-Za-z0-9_-]{43}$/,
    );
    const response = await get(url);
    const body = new Uint8Array(await response.arrayBuffer());
    expect(response.status).toBe(200);
    expect(body).toEqual(budget);
    expect(response.headers.get('content-type')).toBe('text/csv');
    expect(response.headers.get('content-length')).toBe(String(budget.length));
    expect(response.headers.get('etag')).toBe(`"${hex(budget)}"`);
    expect(response.headers.get('content-encoding')).toBeNull();
    const again = await get(url, { 'if-none-match': `"${hex(budget)}"` });
    expect(again.status).toBe(304);
    expect(again.headers.get('etag')).toBe(`"${hex(budget)}"`);
    expect((await get(url, { 'if-none-match': '"other"' })).status).toBe(200);
  });

  test('serves each kind with the type the engine reads it by', async () => {
    const w = bench();
    await w.putItem('A.tsv', enc('a\tb\n1\t2\n'));
    await w.putItem('B.xlsx', enc('PK'));
    await w.putItem('C', enc('{"a":1}\n'), { kind: 'table', mediaType: 'application/x-ndjson; charset=utf-8' });
    expect(w.played.downloads.map(d => d.headers.get('content-type'))).toEqual([
      'text/tab-separated-values',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'text/csv',
    ]);
  });

  test('refuses a token that is missing, altered, expired or minted for another item, all with the same 404', async () => {
    const { w, url, get } = await linked();
    const other = await w.putItem('Annan.csv', budget);
    const otherUrl = w.played.calls.at(-1)!.files[0]!.url;
    const token = new URL(url).searchParams.get('token')!;
    const path = new URL(url).pathname;
    const otherPath = new URL(otherUrl).pathname;
    expect(otherPath).toContain(other.ref);
    const tampered = token.slice(0, -1) + (token.endsWith('A') ? 'B' : 'A');
    for (const u of [
      origin + path,
      origin + path + '?token=',
      origin + path + '?token=' + tampered,
      origin + otherPath + '?token=' + token,
      origin + `/api/v1/files/${randomUUID()}/original/download/?token=` + token,
    ])
      expect([u, (await get(u)).status]).toEqual([u, 404]);
    expect((await w.connector.handle(new Request(url, { method: 'POST', body: 'x' }))).status).toBe(405);
    w.advance(121_000);
    expect((await get(url)).status).toBe(404);
  });
});

describe('the assertion', () => {
  test('a put needs the material claim, and only a put may carry one; a copy, another body or key is refused', async () => {
    const w = bench();
    const denied = { status: 401, code: 'denied', message: 'Ogiltigt behörighetsbevis.' };
    const putWith = (token: string, body: Bytes, key = secret) =>
      w.connector.handle(
        new Request('http://workbench/clew/workbench/put', {
          method: 'POST',
          headers: { authorization: 'Bearer ' + token, 'x-clew-connector-key': key },
          body,
        }),
      );
    const material = { space: w.space, kind: 'file', name: 'Budget.csv', mediaType: 'text/csv' };
    expect(await refusal(await putWith(sign(hillevi, '/clew/workbench/put', budget), budget))).toEqual(denied);
    expect(await refusal(await putWith(sign(hillevi, '/clew/workbench/put', budget, { material }), enc('x')))).toEqual(
      denied,
    );
    expect(
      await refusal(
        await putWith(sign(hillevi, '/clew/workbench/put', budget, { material }), budget, 'wrong-key-wrong-key'),
      ),
    ).toEqual(denied);
    const token = sign(hillevi, '/clew/workbench/put', budget, { material });
    expect((await putWith(token, budget)).status).toBe(200);
    expect(await refusal(await putWith(token, budget))).toEqual(denied);
    // A read whose assertion carries a material claim is refused, as is a put's assertion on a read.
    expect(
      await refusal(
        await w.post(
          '/clew/capabilities/workbench.material',
          hillevi,
          { actor: hillevi, input: { space: w.space } },
          { material },
        ),
      ),
    ).toEqual(denied);
    // A claim out of shape is refused as a request.
    expect(
      await refusal(
        await putWith(sign(hillevi, '/clew/workbench/put', budget, { material: { ...material, extra: 1 } }), budget),
      ),
    ).toMatchObject({ status: 400 });
  });

  test("takes a read signed by Clew's own authority", async () => {
    // Imported here, so that the rest of the suite does not hang on Clew's signer.
    const { signedRequest, testJwks } = await import('../connector-authority');
    const w = bench({ jwks: testJwks });
    const response = await w.connector.handle(
      await signedRequest('http://workbench/clew/capabilities/workbench.material', {
        id: 'workbench',
        actor: hillevi,
        body: { actor: hillevi, input: { space: w.space } },
        key: secret,
      }),
    );
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ output: { items: [] } });
  });
});

describe('over HTTP', () => {
  test("through the shared listener with the put's limit: a put's bytes arrive whole, past 20 MiB nothing is read, and JSON past a megabyte is refused", async () => {
    const { createServer } = await import('node:http');
    const { listener } = await import('../../connectors/workbench/http.mjs');
    const w = bench();
    // As server.mjs serves it.
    const server = createServer(listener(w.connector.handle, { limit: 20 * 1024 * 1024 }));
    await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
    const { port } = server.address() as { port: number };
    try {
      // Every byte value, so that nothing on the way reads the body as text.
      const bytes = new Uint8Array(Array.from({ length: 4096 }, (_, i) => i % 256));
      const material = { space: w.space, kind: 'file', name: 'Bok.xlsx', mediaType: 'application/octet-stream' };
      const put = (body: Bytes) =>
        fetch(`http://127.0.0.1:${port}/clew/workbench/put`, {
          method: 'POST',
          headers: {
            authorization: 'Bearer ' + sign(hillevi, '/clew/workbench/put', body, { material }),
            'x-clew-connector-key': secret,
            'content-type': 'application/octet-stream',
          },
          body,
        });
      const taken = await put(bytes);
      expect(taken.status).toBe(200);
      expect(((await taken.json()) as { item: Item }).item).toMatchObject({ size: 4096, sha256: hex(bytes) });
      expect(await refusal(await put(new Uint8Array(20 * 1024 * 1024 + 1)))).toEqual({
        status: 413,
        code: 'invalid',
        message: 'Förfrågan är för stor.',
      });
      // A read's input is JSON, a few kilobytes: past a megabyte it is refused before the assertion is read.
      const large = JSON.stringify({ actor: hillevi, input: { space: w.space, pad: 'x'.repeat(1_000_000) } });
      const read = await fetch(`http://127.0.0.1:${port}/clew/capabilities/workbench.material`, {
        method: 'POST',
        headers: {
          authorization: 'Bearer ' + sign(hillevi, '/clew/capabilities/workbench.material', large),
          'x-clew-connector-key': secret,
          'content-type': 'application/json',
        },
        body: large,
      });
      expect(await refusal(read)).toEqual({ status: 413, code: 'invalid', message: 'Förfrågan är för stor.' });
    } finally {
      server.close();
    }
  });
});

describe('the log', () => {
  test('holds ids of its own, sizes, counts and durations: never a name, a query, a column or a cell', async () => {
    const w = bench();
    const item = await w.putItem('Hemliga löner.csv', csv(['Namn;Lön', 'Åsa Öberg;41000']));
    w.played.state.query = () => ({ columns: ['Lön'], rows: [['41000']], truncated: false });
    await w.output('workbench.query', {
      space: w.space,
      item: item.ref,
      sql: 'SELECT "Lön" FROM t WHERE Namn = \'Åsa Öberg\'',
    });
    await w.output('workbench.bars', {
      space: w.space,
      item: item.ref,
      sql: 'SELECT Namn, "Lön" FROM t',
      title: 'Löner',
    });
    await w.release({ space: w.space });
    const all = w.logs.join('\n');
    expect(all).toContain(item.ref);
    for (const material of ['Hemliga', 'löner', 'Lön', 'Åsa', 'Öberg', '41000', 'SELECT', w.space, 'hillevi'])
      expect([material, all.includes(material)]).toEqual([material, false]);
  });
});

describe('the tool runtime adapter', () => {
  type Sent = { url: string; init: RequestInit & { headers: Record<string, string> } };
  function played(answer: (sent: Sent) => Response | Promise<Response>) {
    const sent: Sent[] = [];
    const engine = runtimeEngine({
      url: 'http://tool-runtime:3010',
      token: 'a'.repeat(40),
      tenant: '11111111-1111-4111-8111-111111111111',
      fileOrigin: origin,
      fetch: async (url, init) => {
        const s = { url, init: init as Sent['init'] };
        sent.push(s);
        return answer(s);
      },
    });
    return { engine, sent };
  }
  const structured = (content: unknown) =>
    Response.json({
      jsonrpc: '2.0',
      id: 1,
      result: { content: [{ type: 'text', text: JSON.stringify(content) }], structuredContent: content },
    });
  const toolError = (text: string) =>
    Response.json({ jsonrpc: '2.0', id: 1, result: { isError: true, content: [{ type: 'text', text }] } });
  const file = {
    url: origin + '/api/v1/files/0b7f3f2e-8a7e-4c41-9d3e-2a1c2b3d4e5f/original/download/?token=1.x',
    filename: 'material.csv',
  };
  const user = '22222222-2222-4222-8222-222222222222';

  test('sends one tools/call over plain POST with the bearer, the identity and the file origin, and no Origin', async () => {
    const inspection = { files: [{ filename: 'material.csv', sheets: [] }] };
    const { engine, sent } = played(() => structured(inspection));
    expect(await engine.inspect({ user, files: [file] })).toEqual(inspection);
    const [call] = sent;
    expect(call!.url).toBe('http://tool-runtime:3010/mcp/file-analysis');
    expect(call!.init.method).toBe('POST');
    expect(call!.init.headers).toEqual({
      authorization: 'Bearer ' + 'a'.repeat(40),
      'content-type': 'application/json',
      accept: 'application/json, text/event-stream',
      'x-eneo-tenant-id': '11111111-1111-4111-8111-111111111111',
      'x-eneo-user-id': user,
      'x-eneo-file-origin': origin,
    });
    expect(JSON.parse(call!.init.body as string)).toEqual({
      jsonrpc: '2.0',
      id: 1,
      method: 'tools/call',
      params: { name: 'inspect_table', arguments: { files: [{ url: file.url, filename: 'material.csv' }] } },
    });
  });

  test('asks a query with display none, a sheet only when one is named, and the joined files under their names', async () => {
    const { engine, sent } = played(() =>
      structured({
        display: 'none',
        columns: ['n'],
        rows: [['3']],
        returned_rows: 1,
        truncated: false,
        parsed_rows: 3,
        rejected_rows: 0,
      }),
    );
    expect(
      await engine.query({
        user,
        file: { ...file, sheet: 'Lån' },
        files: [{ url: file.url, filename: 'material.xlsx', alias: 'lan' }],
        sql: 'SELECT COUNT(*) AS n FROM t',
      }),
    ).toEqual({ columns: ['n'], rows: [['3']], truncated: false });
    expect(JSON.parse(sent[0]!.init.body as string).params).toEqual({
      name: 'query_table',
      arguments: {
        file: { url: file.url, filename: 'material.csv', sheet: 'Lån' },
        files: [{ url: file.url, filename: 'material.xlsx', alias: 'lan' }],
        sql: 'SELECT COUNT(*) AS n FROM t',
        display: 'none',
      },
    });
  });

  test("tells the engine's refusals from its failures", async () => {
    const refused = async (answer: () => Response | Promise<Response>) => {
      try {
        await played(answer).engine.query({ user, file, files: [], sql: 'SELECT 1' });
      } catch (error) {
        return error;
      }
      throw new Error('no error');
    };
    const rejected = await refused(() =>
      toolError('QUERY_REJECTED: Binder Error: column "x" not found. Request ID: 0b7f3f2e-8a7e-4c41-9d3e-2a1c2b3d4e5f'),
    );
    expect(rejected).toBeInstanceOf(EngineRefused);
    expect(rejected).toMatchObject({ code: 'QUERY_REJECTED', message: 'Binder Error: column "x" not found.' });
    expect(await refused(() => toolError('MCP error -32602: Input validation error'))).toMatchObject({
      code: 'INVALID_ARGUMENTS',
    });
    expect(
      await refused(() => Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32602, message: 'Invalid params' } })),
    ).toBeInstanceOf(EngineRefused);
    for (const [answer, reason] of [
      [() => toolError('BUSY: The runtime is busy. Request ID: 0b7f3f2e-8a7e-4c41-9d3e-2a1c2b3d4e5f'), 'BUSY'],
      [() => toolError('DOWNLOAD_FAILED: workbench answered the download with HTTP 404.'), 'DOWNLOAD_FAILED'],
      [() => toolError('IDENTITY_REQUIRED: This tool needs identity.'), 'IDENTITY_REQUIRED'],
      [() => new Response('Busy', { status: 429 }), 'http-429'],
      [() => new Response('Unauthorized', { status: 401 }), 'http-401'],
      [() => new Response('oops', { status: 500 }), 'http-500'],
      [() => new Response('not json', { status: 200 }), 'unreadable'],
      [() => Response.json({ jsonrpc: '2.0', id: 1, error: { code: -32603, message: 'Internal' } }), 'rpc--32603'],
      [
        () => {
          throw new TypeError('fetch failed');
        },
        'unreachable',
      ],
    ] as const) {
      const error = await refused(answer as () => Response);
      expect([reason, error instanceof EngineUnavailable, (error as EngineUnavailable).reason]).toEqual([
        reason,
        true,
        reason,
      ]);
    }
  });

  test('gives up after its time and reads an answer sent as an event stream', async () => {
    const slow = runtimeEngine({
      url: 'http://tool-runtime:3010',
      token: 'a'.repeat(40),
      tenant: '11111111-1111-4111-8111-111111111111',
      fileOrigin: origin,
      timeoutMs: 20,
      fetch: (_url, init) =>
        new Promise((_, reject) => init?.signal?.addEventListener('abort', () => reject(init.signal!.reason))),
    });
    expect(await slow.inspect({ user, files: [file] }).catch(e => (e as EngineUnavailable).reason)).toBe('timeout');
    const streamed = played(
      () =>
        new Response(
          `event: message\ndata: ${JSON.stringify({ jsonrpc: '2.0', id: 1, result: { structuredContent: { files: [] } } })}\n\n`,
          { headers: { 'content-type': 'text/event-stream' } },
        ),
    );
    expect(await streamed.engine.inspect({ user, files: [file] })).toEqual({ files: [] });
  });
});

describe('the configuration', () => {
  const good = {
    CLEW_URL: 'http://app:3000',
    CLEW_CONNECTOR_SECRET: 'clew-dev-only-transport-key',
    TOOL_RUNTIME_URL: 'http://tool-runtime:3010',
    TOOL_RUNTIME_ALLOW_HTTP: 'true',
    TOOL_RUNTIME_TOKEN: 'x'.repeat(32),
    WORKBENCH_FILE_ORIGIN: 'http://workbench:4057',
  };
  test('has defaults for the bounds, the lifetime and the port', () => {
    expect(configOf(good)).toMatchObject({
      port: 4057,
      runtime: { url: 'http://tool-runtime:3010', token: 'x'.repeat(32) },
      fileOrigin: 'http://workbench:4057',
      lifetimeMinutes: 480,
      personItems: 60,
      personBytes: 200 * 1024 * 1024,
      totalBytes: 2048 * 1024 * 1024,
    });
    expect(configOf({ ...good, WORKBENCH_LIFETIME_MINUTES: '60', WORKBENCH_PERSON_MB: '50' })).toMatchObject({
      lifetimeMinutes: 60,
      personBytes: 50 * 1024 * 1024,
    });
  });
  test('refuses a setting that is missing or wrong, naming it', () => {
    for (const [name, value] of [
      ['CLEW_URL', 'http://example.org'],
      ['CLEW_CONNECTOR_SECRET', 'short'],
      ['TOOL_RUNTIME_URL', 'not a url'],
      ['TOOL_RUNTIME_ALLOW_HTTP', 'false'],
      ['TOOL_RUNTIME_TOKEN', 'x'.repeat(31)],
      ['WORKBENCH_FILE_ORIGIN', 'http://workbench:4057/path'],
      ['WORKBENCH_LIFETIME_MINUTES', '0'],
      ['WORKBENCH_PERSON_ITEMS', 'many'],
    ] as const) {
      const variable = name === 'TOOL_RUNTIME_ALLOW_HTTP' ? 'TOOL_RUNTIME_URL' : name;
      expect(() => configOf({ ...good, [name]: value })).toThrow(variable);
    }
  });
});
