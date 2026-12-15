// The workbench's engine behind a port of two calls, and its one adapter: the connector's own instance of the tool
// runtime (the Eneo project's, AGPL-3.0, a separate process), driven over its file-analysis endpoint as MCP JSON-RPC
// over plain HTTP POST, without a session and without an MCP library.
//
// The port, which a test plays with a fake:
//   inspect({ user, files: [{ url, filename }] })
//     -> { files: [{ filename, sheets: [{ name, columns: [{ name, type, profile? }], parsed_rows, rejected_rows,
//          sample_rows: [{ <column>: value }], queryable? }] }] }
//   query({ user, file: { url, filename, sheet? }, files: [{ url, filename, sheet?, alias }], sql })
//     -> { columns: string[], rows: unknown[][], truncated: boolean }
// `user` is the person as a UUID of the workbench's own making. Both throw `EngineRefused` when the engine refuses
// the file or the query (its code and its message, which may quote the material: never logged), and
// `EngineUnavailable` when it cannot answer at all (down, busy, timed out, or misconfigured).

/** The engine refused what it was asked: the file cannot be read as a table, or the query cannot be run. */
export class EngineRefused extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'EngineRefused';
    this.code = code;
  }
}
/** The engine could not answer: `reason` is a short code of ours or the runtime's, safe to log. */
export class EngineUnavailable extends Error {
  constructor(reason) {
    super('The engine did not answer.');
    this.name = 'EngineUnavailable';
    this.reason = reason;
  }
}

/**
 * The runtime's codes that are about the runtime or how it is reached, never about the file or the query: these are
 * the workbench failing, answered `unavailable`. Every other code is the engine refusing the file or the query.
 */
const UNAVAILABLE = new Set([
  'BUSY',
  'CANCELLED',
  'TIMEOUT',
  'SANDBOX_CRASH',
  'INTERNAL_ERROR',
  'IDENTITY_REQUIRED',
  'FILE_ORIGIN_UNKNOWN',
  'FILE_ORIGIN_NOT_ALLOWED',
  'INVALID_URL',
  'STALE_REFERENCE',
  'DOWNLOAD_DENIED',
  'DOWNLOAD_FAILED',
  'DOWNLOAD_UNREACHABLE',
]);

/**
 * The longest a call may take: the runtime gives one tool call 55 seconds, downloads and queue included, and answers
 * TIMEOUT itself; this is the backstop, under the 60 seconds Clew waits for a put.
 */
export const ENGINE_MS = 57_000;

/** A tool error's text, `CODE: message Request ID: <uuid>`, as its code and its message. */
export function toolError(text) {
  const plain = String(text ?? '').replace(/\s*Request ID: [0-9a-fA-F-]+\s*$/, '');
  const coded = /^([A-Z][A-Z0-9_]*): ([\s\S]*)$/.exec(plain);
  if (coded) return { code: coded[1], message: coded[2] };
  // The MCP library's own refusal of a call's arguments, before the tool runs.
  if (/^MCP error -32602\b/.test(plain)) return { code: 'INVALID_ARGUMENTS', message: plain };
  return { code: 'UNKNOWN', message: plain };
}

/** The JSON-RPC answer in a body that is JSON, or the first message of a body that is an event stream. */
function rpcAnswer(contentType, body) {
  if (/^text\/event-stream/.test(contentType ?? '')) {
    const data = body
      .split(/\r?\n/)
      .find(line => line.startsWith('data:'))
      ?.slice(5);
    return JSON.parse(data ?? '');
  }
  return JSON.parse(body);
}

/**
 * The adapter for the tool runtime at `url`, called with its bearer `token` and as the installation `tenant` (a
 * UUID). `fileOrigin` is where the runtime downloads files from, this connector as the runtime reaches it: the runtime
 * downloads only from that origin, and only a link of the attachment shape.
 */
export function runtimeEngine({
  url,
  token,
  tenant,
  fileOrigin,
  fetch: fetchImpl = globalThis.fetch,
  timeoutMs = ENGINE_MS,
}) {
  const endpoint = new URL('/mcp/file-analysis', url).toString();
  let calls = 0;
  async function call(user, name, args) {
    let response, body;
    try {
      response = await fetchImpl(endpoint, {
        method: 'POST',
        redirect: 'error',
        // No Origin header: the runtime refuses any request that carries one.
        headers: {
          authorization: 'Bearer ' + token,
          'content-type': 'application/json',
          accept: 'application/json, text/event-stream',
          'x-eneo-tenant-id': tenant,
          'x-eneo-user-id': user,
          'x-eneo-file-origin': fileOrigin,
        },
        body: JSON.stringify({ jsonrpc: '2.0', id: ++calls, method: 'tools/call', params: { name, arguments: args } }),
        signal: AbortSignal.timeout(timeoutMs),
      });
      body = await response.text();
    } catch (error) {
      throw new EngineUnavailable(error?.name === 'TimeoutError' ? 'timeout' : 'unreachable');
    }
    if (response.status !== 200) throw new EngineUnavailable('http-' + response.status);
    let answer;
    try {
      answer = rpcAnswer(response.headers.get('content-type'), body);
    } catch {
      throw new EngineUnavailable('unreadable');
    }
    if (answer?.error) {
      if (answer.error.code === -32602)
        throw new EngineRefused('INVALID_ARGUMENTS', String(answer.error.message ?? ''));
      throw new EngineUnavailable('rpc-' + answer.error.code);
    }
    const result = answer?.result;
    if (result?.isError) {
      const { code, message } = toolError(result.content?.find(c => c?.type === 'text')?.text);
      if (UNAVAILABLE.has(code)) throw new EngineUnavailable(code);
      throw new EngineRefused(code, message);
    }
    if (!result?.structuredContent || typeof result.structuredContent !== 'object')
      throw new EngineUnavailable('unreadable');
    return result.structuredContent;
  }
  return {
    async inspect({ user, files }) {
      const out = await call(user, 'inspect_table', { files: files.map(f => ({ url: f.url, filename: f.filename })) });
      if (!Array.isArray(out.files)) throw new EngineUnavailable('unreadable');
      return out;
    },
    async query({ user, file, files = [], sql }) {
      const ref = f => ({ url: f.url, filename: f.filename, ...(f.sheet ? { sheet: f.sheet } : {}) });
      const out = await call(user, 'query_table', {
        file: ref(file),
        ...(files.length ? { files: files.map(f => ({ ...ref(f), alias: f.alias })) } : {}),
        sql,
        display: 'none',
      });
      if (!Array.isArray(out.columns) || !Array.isArray(out.rows)) throw new EngineUnavailable('unreadable');
      return { columns: out.columns, rows: out.rows, truncated: out.truncated === true };
    },
  };
}
