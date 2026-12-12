// Serves connector.mjs over HTTP, with the tool runtime at TOOL_RUNTIME_URL as its engine. Environment (README.md has
// the full table):
//   PORT (default 4057), CLEW_CONNECTOR_SECRET (shared with Clew), CLEW_URL (where Clew's keys are fetched)
//   TOOL_RUNTIME_URL            the runtime's base URL; https, or plain http with TOOL_RUNTIME_ALLOW_HTTP=true
//   TOOL_RUNTIME_TOKEN          the runtime's bearer token, the same value the runtime is started with
//   WORKBENCH_FILE_ORIGIN       where the runtime reaches this connector, such as http://workbench:4057
//   WORKBENCH_LIFETIME_MINUTES  how long an item lives from its put (default 480)
//   WORKBENCH_PERSON_ITEMS      the most items one person holds in all (default 60)
//   WORKBENCH_PERSON_MB         the most one person holds in all, in MiB stored (default 200)
//   WORKBENCH_TOTAL_MB          the most everyone holds together, in MiB stored (default 2048)
//   WORKBENCH_DIRECTORY         where the bytes are kept (default clew-workbench in the system's temporary directory)
// State is this process's: a restart erases everything it held.
import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { listener } from './http.mjs';
import { configOf } from './config.mjs';
import { createConnector } from './connector.mjs';
import { runtimeEngine } from './engine.mjs';
import { BYTES_MAX } from './manifest.mjs';

const config = configOf(process.env);
const engine = runtimeEngine({
  url: config.runtime.url,
  token: config.runtime.token,
  fileOrigin: config.fileOrigin,
  // The installation as the runtime knows it: this process's own, so nothing of it outlives the items.
  tenant: randomUUID(),
});
const connector = createConnector({
  secret: config.secret,
  clewUrl: config.clewUrl,
  engine,
  fileOrigin: config.fileOrigin,
  directory: config.directory,
  lifetimeMinutes: config.lifetimeMinutes,
  personItems: config.personItems,
  personBytes: config.personBytes,
  totalBytes: config.totalBytes,
});
// An item expires by itself even when nobody asks about it again.
setInterval(() => connector.sweep(), 60_000).unref();
// The shared listener with one limit, the put's: a file's bytes. Every other route is JSON, which the connector itself
// refuses past a megabyte (connector.mjs).
const server = createServer(listener(connector.handle, { limit: BYTES_MAX }));
server.listen(config.port, () =>
  console.log(
    `workbench connector listening on :${config.port}, items live ${config.lifetimeMinutes} minutes, engine at ${config.runtime.url}`,
  ),
);
const stop = () =>
  server.close(() => {
    connector.close();
    process.exit(0);
  });
process.on('SIGTERM', stop);
process.on('SIGINT', stop);
