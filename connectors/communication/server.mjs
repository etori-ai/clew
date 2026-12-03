// Serves connector.mjs over HTTP with the SQLite store. Environment: PORT (4043), CLEW_CONNECTOR_SECRET, CLEW_URL,
// FIXTURE_DB (the SQLite file), FIXTURE_TODAY (a fixed day, YYYY-MM-DD), FIXTURE_RESEED, FIXTURE_FAULT, FIXTURE_UNIT_MAP,
// FIXTURE_PERSON_MAP (JSON objects, Clew id to the source's id), nothing else.
import { createServer } from 'node:http';
import { createConnector } from './connector.mjs';
import { sqliteState } from './state.mjs';

const env = process.env;
const parse = name => {
  if (!env[name]) return {};
  try {
    return JSON.parse(env[name]);
  } catch {
    throw new Error(name + ' must be a JSON object');
  }
};
const state = await sqliteState(env.FIXTURE_DB ?? './communication.sqlite');
const connector = createConnector({
  secret: env.CLEW_CONNECTOR_SECRET,
  clewUrl: env.CLEW_URL,
  state,
  clock: env.FIXTURE_TODAY ? () => new Date(env.FIXTURE_TODAY + 'T08:00:00+01:00') : () => new Date(),
  fault: env.FIXTURE_FAULT ?? '',
  unitMap: parse('FIXTURE_UNIT_MAP'),
  personMap: parse('FIXTURE_PERSON_MAP'),
  fresh: env.FIXTURE_RESEED === 'true',
});
// A body is bounded at 4 MiB, the protocol's bound (D166 item 11): a tool's form alone may hold 20 000 characters of
// text in a field. A file's body is the file, at most 25 MiB, as every document (D166 items 10 and 11).
const MAX_BODY = 4 * 1024 * 1024;
const MAX_FILE = 25 * 1024 * 1024;
// A tool run that is not kept is erased 15 minutes after it ended even when nobody asks about it again (D166 item 9).
setInterval(() => connector.sweep(), 60_000).unref();
const server = createServer(async (req, res) => {
  try {
    const chunks = [];
    let length = 0;
    for await (const chunk of req) {
      length += chunk.length;
      if (length > (req.url === '/clew/tools/files' ? MAX_FILE : MAX_BODY)) {
        res.writeHead(413);
        res.end();
        return;
      }
      chunks.push(chunk);
    }
    const response = await connector.handle(
      new Request('http://communication' + req.url, {
        method: req.method,
        headers: req.headers,
        ...(chunks.length ? { body: Buffer.concat(chunks) } : {}),
      }),
    );
    res.writeHead(response.status, Object.fromEntries(response.headers));
    res.end(Buffer.from(await response.arrayBuffer()));
  } catch (error) {
    console.error('communication fixture failure:', error.message);
    res.destroy();
  }
});
server.listen(Number(env.PORT ?? 4043), '0.0.0.0', () =>
  console.log(
    `communication connector listening on :${server.address().port}${env.FIXTURE_FAULT ? ` (fault: ${env.FIXTURE_FAULT})` : ''}`,
  ),
);
process.on('SIGTERM', () =>
  server.close(() => {
    connector.close();
    process.exit(0);
  }),
);
