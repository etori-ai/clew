// The workbench connector (D176 item 5): a person's working material, held for a few hours and asked small questions
// of, with its own instance of the tool runtime as its engine (engine.mjs). Clew speaks only the connector protocol to
// it: the five reads of the workbench profile, `POST /clew/workbench/put` and `POST /clew/workbench/release`. The
// engine downloads an item from this connector's link route (links.mjs), which is never a route of Clew's.
//
// Everything is done as the person of the verified assertion. Nothing of the material is logged: no file name, no
// query, no cell and no column name; a log line has ids of the workbench's own, sizes, counts and durations.
import { createHmac, randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createVerifier, b64 } from './verification.mjs';
import {
  ALIAS,
  BYTES_MAX,
  CONNECTOR,
  JOINED_MAX,
  NAME,
  READS,
  REF,
  SPACE,
  SQL_MAX,
  TABLE_MEDIA,
  manifest,
} from './manifest.mjs';
import { Refusal, STORED, asUtf8, fileEnding, invalid, sha256, tableAsCsv } from './material.mjs';
import { DEFAULTS, createStore } from './store.mjs';
import { DOWNLOAD, createLinks, serveLink } from './links.mjs';
import { EngineRefused, EngineUnavailable } from './engine.mjs';
import { TYPED_TABLE_MEDIA, typedCsv, checkTyped, typedInspection, typedQuery } from './typed-table.mjs';
import { inspection, problem, result, series, unsafeIntegers } from './shapes.mjs';

export { manifest };
export const PUT_ROUTE = '/clew/workbench/put';
export const RELEASE_ROUTE = '/clew/workbench/release';
/** The most a route that takes JSON takes: a capability's input or a release, a few kilobytes at most. */
const JSON_MAX = 1_000_000;

const spaceRe = new RegExp(SPACE);
const refRe = new RegExp(REF);
const nameRe = new RegExp(NAME);
const aliasRe = new RegExp(ALIAS);
const isSpace = v => typeof v === 'string' && spaceRe.test(v);
const isRef = v => typeof v === 'string' && v.length <= 80 && refRe.test(v);
const isSheet = v => v === undefined || (typeof v === 'string' && v.length >= 1 && v.length <= 120);
const isObject = v => !!v && typeof v === 'object' && !Array.isArray(v);
/** An object holding only `keys`; what is not named in the input's schema is refused, as Clew refuses it. */
const only = (v, keys) => isObject(v) && Object.keys(v).every(k => keys.includes(k));
const badRequest = () => invalid('Ogiltig förfrågan.');

/** A UUID-shaped key for a text, keyed by this process's own secret: the person as the engine knows them. */
function uuidOf(key, text) {
  const h = createHmac('sha256', key).update(text).digest('hex');
  const variant = (8 | (parseInt(h[16], 16) & 3)).toString(16);
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-${variant}${h.slice(17, 20)}-${h.slice(20, 32)}`;
}

/** The `material` claim of a verified assertion, or undefined. The verifier has checked the token's signature. */
function claimOf(token) {
  try {
    return JSON.parse(b64(String(token).split('.')[1])).material;
  } catch {
    return undefined;
  }
}
/** Whether a `material` claim names the four things it names, each as the profile has them. */
const goodClaim = claim =>
  only(claim, ['space', 'kind', 'name', 'mediaType']) &&
  isSpace(claim.space) &&
  (claim.kind === 'file' || claim.kind === 'table') &&
  typeof claim.name === 'string' &&
  claim.name.length >= 1 &&
  claim.name.length <= 200 &&
  nameRe.test(claim.name) &&
  typeof claim.mediaType === 'string' &&
  claim.mediaType.length <= 191;

/** An item as the profile answers it. */
const answerOf = item => ({
  ref: item.id,
  kind: item.kind,
  name: item.name,
  size: item.size,
  sha256: item.sha256,
  rows: item.rows,
  columns: item.columns,
  ...(item.sheets ? { sheets: item.sheets } : {}),
  expires: new Date(item.expires).toISOString(),
});
const workbook = item => item.stored.filename.endsWith('.xlsx');

/**
 * Build the service. `engine` is the port of engine.mjs (the runtime adapter in production, a fake in tests); `jwks`,
 * `secret`, `clewUrl` and `fetch` are the verifier's, as every connector's. `fileOrigin` is where the engine reaches this
 * connector. The bounds, the lifetime, the directory and the clock have defaults; `key` is the process's own secret for
 * links and the person's key at the engine, random unless a test gives one.
 */
export function createConnector({
  jwks,
  secret,
  clewUrl = process.env.CLEW_URL ?? '',
  fetch: fetchImpl = globalThis.fetch,
  engine,
  fileOrigin,
  directory = join(tmpdir(), 'clew-workbench'),
  lifetimeMinutes = DEFAULTS.lifetimeMinutes,
  personItems = DEFAULTS.personItems,
  personBytes = DEFAULTS.personBytes,
  totalBytes = DEFAULTS.totalBytes,
  clock = () => Date.now(),
  key = randomBytes(32),
  log = line => console.log(`${CONNECTOR} connector: ${line}`),
  ids,
} = {}) {
  if (!engine) throw new Error('The workbench needs an engine.');
  const verify = createVerifier({ secret, jwks, clewUrl, fetch: fetchImpl }, CONNECTOR);
  const store = createStore({
    directory,
    clock,
    lifetimeMs: lifetimeMinutes * 60_000,
    personItems,
    personBytes,
    totalBytes,
    log,
    ...(ids ? { ids } : {}),
  });
  const links = createLinks({ origin: fileOrigin, key: createHmac('sha256', key).update('links').digest() });
  const userOf = actor => uuidOf(key, 'person\n' + actor.id);
  const json = (body, status = 200) =>
    new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
  const fail = (code, message, status) => json({ error: { code, message } }, status);
  /** An item as the engine downloads it: a link that holds two minutes, and a name that says how to read it. */
  const engineRef = item => ({ url: links.link(item.id, clock()), filename: item.stored.filename });
  const elapsed = start => `${Math.round(clock() - start)} ms`;

  /** The person behind a request and the `material` claim, which only the put route carries; or null. */
  async function person(request, path) {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    const actor = await verify(token, request.headers.get('x-clew-connector-key'), request);
    if (!actor) return null;
    const material = claimOf(token);
    if (path === PUT_ROUTE ? material === undefined : material !== undefined) return null;
    const { file: _file, material: _material, ...plain } = actor;
    return { actor: plain, material };
  }

  async function put(actor, claim, bytes) {
    if (!goodClaim(claim)) throw badRequest();
    if (store.spaceOf(claim.space, actor.id) === 'other')
      throw new Refusal('not-found', 404, 'Arbetsmaterialet finns inte.');
    if (bytes.length < 1) throw invalid(claim.kind === 'file' ? 'Filen är tom.' : 'Tabellen är tom.');
    if (bytes.length > BYTES_MAX) throw invalid(`Filen är för stor. Högst ${BYTES_MAX / (1024 * 1024)} MB.`);
    let stored;
    if (claim.kind === 'file') {
      const ending = fileEnding(claim.name);
      if (!ending) throw invalid('Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).');
      const as = STORED[ending.slice(1)];
      stored = { ...as, bytes: ending === '.xlsx' ? bytes : asUtf8(bytes).bytes };
    } else if (claim.mediaType === TYPED_TABLE_MEDIA) {
      stored = { ...STORED.csv, ...typedCsv(bytes) };
    } else {
      if (claim.mediaType.split(';')[0].trim().toLowerCase() !== TABLE_MEDIA) throw badRequest();
      stored = { ...STORED.csv, bytes: tableAsCsv(bytes).bytes };
    }
    stored.sha256 = sha256(stored.bytes);
    const start = clock();
    const item = store.reserve({
      owner: actor.id,
      space: claim.space,
      kind: claim.kind,
      name: claim.name,
      size: bytes.length,
      sha256: sha256(bytes),
      stored,
    });
    try {
      const read = await engine.inspect({ user: userOf(actor), files: [engineRef(item)] });
      const sheets = read.files?.[0]?.sheets;
      if (!Array.isArray(sheets) || !sheets.length || !Array.isArray(sheets[0].columns) || !sheets[0].columns.length)
        throw new EngineRefused('INVALID_FILE', 'No table.');
      if (sheets.length > 20 || sheets.some(s => (s.columns?.length ?? 0) > 200))
        throw new EngineRefused('INGEST_LIMIT', 'Too large.');
      if (stored.typed) checkTyped(stored.typed, sheets[0]);
      if (unsafeIntegers(sheets))
        throw invalid(
          'Stora tal kan ha avrundats. Lägg till ett bokstavsprefix på långa identifierare innan du skickar tabellen.',
        );
      store.commit(item, {
        typed: stored.typed,
        rows: Math.max(0, Math.trunc(Number(sheets[0].parsed_rows) || 0)),
        columns: sheets[0].columns.length,
        sheets: workbook(item) ? sheets.map(s => String(s.name).slice(0, 120)) : undefined,
      });
      log(
        `put ${item.id}: ${item.size} bytes taken, ${item.stored.length} stored, ${item.rows} rows, ${item.columns} columns, read in ${elapsed(start)}`,
      );
      return { item: answerOf(item) };
    } catch (error) {
      // Nothing is kept of a file the engine could not read, nor of one it could not be asked about.
      store.erase(item);
      if (error instanceof EngineRefused)
        throw invalid(
          error.code === 'FILE_TOO_LARGE' || error.code === 'INGEST_LIMIT'
            ? 'Filen är för stor för att läsas som en tabell.'
            : claim.kind === 'file'
              ? 'Filen går inte att läsa som en tabell.'
              : 'Tabellen går inte att läsa.',
        );
      throw error;
    }
  }

  /** The item asked of and the items joined with it, each the person's and in the same space. */
  function itemsOf(actor, input) {
    const main = store.item(input.space, actor.id, input.item);
    const joined = (input.with ?? []).map(w => ({
      item: store.item(input.space, actor.id, w.item),
      sheet: w.sheet,
      alias: w.as,
    }));
    return { main, joined };
  }
  const queryInput = (input, extra = []) =>
    only(input, ['space', 'item', 'sheet', 'with', 'sql', ...extra]) &&
    isSpace(input.space) &&
    isRef(input.item) &&
    isSheet(input.sheet) &&
    typeof input.sql === 'string' &&
    input.sql.length >= 1 &&
    input.sql.length <= SQL_MAX &&
    (input.with === undefined ||
      (Array.isArray(input.with) &&
        input.with.length <= JOINED_MAX &&
        input.with.every(
          w =>
            only(w, ['item', 'sheet', 'as']) &&
            isRef(w.item) &&
            isSheet(w.sheet) &&
            typeof w.as === 'string' &&
            aliasRe.test(w.as),
        )));
  /** One query, answered by the engine, or its refusal as a `problem` for whoever wrote the query. */
  async function ask(actor, input) {
    const { main, joined } = itemsOf(actor, input);
    const aliases = joined.map(j => j.alias);
    if (aliases.includes('t') || new Set(aliases).size !== aliases.length)
      return problem('Each joined item needs its own name, and t is the item asked of.');
    const start = clock();
    try {
      const answer = await engine.query({
        user: userOf(actor),
        file: { ...engineRef(main), ...(workbook(main) && input.sheet ? { sheet: input.sheet } : {}) },
        files: joined.map(j => ({
          ...engineRef(j.item),
          ...(workbook(j.item) && j.sheet ? { sheet: j.sheet } : {}),
          alias: j.alias,
        })),
        sql: typedQuery(main, joined, input.sql),
      });
      log(
        `query ${main.id} with ${joined.length} joined: ${answer.columns.length} columns, ${answer.rows.length} rows in ${elapsed(start)}`,
      );
      return { answer, main };
    } catch (error) {
      if (!(error instanceof EngineRefused)) throw error;
      // The engine's words may quote a cell: answered to the caller, never logged.
      log(`query ${main.id} with ${joined.length} joined: refused in ${elapsed(start)}`);
      return problem(error.message);
    }
  }

  const reads = {
    [READS.material]: async (actor, input) => {
      if (!only(input, ['space']) || !isSpace(input.space)) throw badRequest();
      return { items: store.list(input.space, actor.id).map(answerOf) };
    },
    [READS.inspect]: async (actor, input) => {
      if (
        !only(input, ['space', 'item', 'sheet']) ||
        !isSpace(input.space) ||
        !isRef(input.item) ||
        !isSheet(input.sheet)
      )
        throw badRequest();
      const item = store.item(input.space, actor.id, input.item);
      let read;
      try {
        read = await engine.inspect({ user: userOf(actor), files: [engineRef(item)] });
      } catch (error) {
        // The engine read this item when it was put: a refusal now is the engine failing, not the item.
        if (error instanceof EngineRefused) throw new EngineUnavailable(error.code);
        throw error;
      }
      const sheets = read.files?.[0]?.sheets ?? [];
      const found = workbook(item) && input.sheet ? sheets.find(s => s.name === input.sheet) : sheets[0];
      if (!found) throw new Refusal('not-found', 404, 'Arbetsboken har inget blad med det namnet.');
      return inspection(
        item.name,
        item.typed ? typedInspection(item.typed, found) : found,
        workbook(item) ? String(found.name).slice(0, 120) : undefined,
      );
    },
    [READS.query]: async (actor, input) => {
      if (!queryInput(input)) throw badRequest();
      const asked = await ask(actor, input);
      return asked.problem ? asked : result(asked.answer);
    },
    [READS.bars]: (actor, input) => chart(actor, input, 'bar'),
    [READS.lines]: (actor, input) => chart(actor, input, 'line'),
  };
  async function chart(actor, input, drawn) {
    if (
      !queryInput(input, ['title', 'unit']) ||
      typeof input.title !== 'string' ||
      input.title.length < 1 ||
      input.title.length > 200 ||
      (input.unit !== undefined && (typeof input.unit !== 'string' || input.unit.length > 24))
    )
      throw badRequest();
    const asked = await ask(actor, input);
    if (asked.problem) return asked;
    return series(asked.answer, {
      title: input.title,
      unit: input.unit,
      period: asked.main.name,
      chart: drawn,
      now: clock(),
    });
  }

  async function handle(request) {
    const url = new URL(request.url);
    const path = url.pathname;
    if (request.method === 'GET' && path === '/clew/manifest') return json(manifest);
    // The engine's download of an item: the link's token is its only key (links.mjs).
    const download = DOWNLOAD.exec(path);
    if (download) {
      const item = store.byId(download[1]);
      return serveLink(request, {
        id: download[1],
        item,
        links,
        now: clock(),
        read: () => (item ? store.read(item) : undefined),
      });
    }
    if (request.method !== 'POST' || !path.startsWith('/clew/')) return fail('not-found', 'Okänd adress.', 404);
    // The listener takes a put's 20 MiB on every route; a route that takes JSON takes a capability's input, no more.
    if (path !== PUT_ROUTE && (await request.clone().arrayBuffer()).byteLength > JSON_MAX)
      return fail('invalid', 'Förfrågan är för stor.', 413);
    const caller = await person(request, path);
    if (!caller) return fail('denied', 'Ogiltigt behörighetsbevis.', 401);
    const { actor } = caller;
    try {
      // The bytes of one item, named by the assertion's `material` claim alone (the verifier bound them to it).
      if (path === PUT_ROUTE)
        return json(await put(actor, caller.material, new Uint8Array(await request.arrayBuffer())));
      let body;
      try {
        body = await request.json();
      } catch {
        return fail('invalid', 'Ogiltig förfrågan.', 400);
      }
      if (path === RELEASE_ROUTE) {
        if (!only(body, ['space', 'item']) || !isSpace(body.space) || (body.item !== undefined && !isRef(body.item)))
          throw badRequest();
        store.release(body.space, actor.id, body.item);
        return new Response(null, { status: 204 });
      }
      if (!path.startsWith('/clew/capabilities/')) return fail('not-found', 'Okänd adress.', 404);
      const name = decodeURIComponent(path.slice('/clew/capabilities/'.length));
      const read = Object.hasOwn(reads, name) ? reads[name] : undefined;
      if (!read) return fail('not-found', 'Okänd förmåga.', 404);
      const input = isObject(body) && isObject(body.input) ? body.input : {};
      return json({ output: await read(actor, input) });
    } catch (error) {
      if (error instanceof Refusal) return fail(error.code, error.message, error.status);
      if (error instanceof EngineUnavailable) {
        log(`engine unavailable (${error.reason})`);
        return fail('unavailable', 'Räknebordet svarar inte just nu.', 503);
      }
      // Only the error's name: what it carries may be the material.
      log(`unexpected ${error?.name}`);
      return fail('unavailable', 'Räknebordet svarar inte just nu.', 503);
    }
  }

  return {
    manifest,
    handle,
    /** Erases what has expired; server.mjs calls it every minute, and every request sweeps first. */
    sweep: () => store.sweep(),
    /** Erases everything held: the process is ending. */
    close: () => store.close(),
  };
}
