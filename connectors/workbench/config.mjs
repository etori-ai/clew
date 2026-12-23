// The workbench's configuration, read from its environment by server.mjs alone and refused at start, with the variable
// named, when it is missing or wrong. README.md has the table.
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { keysAddress } from './verification.mjs';
import { DEFAULTS } from './store.mjs';

const MIB = 1024 * 1024;

/** A whole number from `min` to `max`, or the default when the variable is unset. */
function whole(env, name, fallback, min, max) {
  const raw = env[name];
  if (raw === undefined || raw === '') return fallback;
  const n = Number(raw);
  if (!Number.isInteger(n) || n < min || n > max)
    throw new Error(`${name} must be a whole number from ${min} to ${max}.`);
  return n;
}

/** An exact origin, `scheme://host[:port]` with nothing after it, http or https; or null. */
function origin(value) {
  try {
    const url = new URL(value);
    const exact = String(value).replace(/\/$/, '');
    return ['http:', 'https:'].includes(url.protocol) && url.origin === exact ? exact : null;
  } catch {
    return null;
  }
}

/** The configuration in `env`, or an error that names the variable at fault. */
export function configOf(env) {
  // CLEW_URL is where Clew's public keys are fetched on the first call: one they cannot be fetched from is refused here.
  if (!keysAddress(env.CLEW_URL))
    throw new Error(
      "CLEW_URL must be Clew's base URL, where its public keys are fetched: https, or plain http only on a host of the " +
        'development stack.',
    );
  if ((env.CLEW_CONNECTOR_SECRET ?? '').length < 16)
    throw new Error('CLEW_CONNECTOR_SECRET must be the transport secret shared with Clew, 16 characters or more.');
  let runtime;
  try {
    runtime = new URL(env.TOOL_RUNTIME_URL ?? '');
  } catch {
    throw new Error("TOOL_RUNTIME_URL must be the tool runtime's base URL, such as https://tool-runtime:3010.");
  }
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(runtime.hostname);
  if (!(
    runtime.protocol === 'https:' ||
    (runtime.protocol === 'http:' && (local || env.TOOL_RUNTIME_ALLOW_HTTP === 'true'))
  ))
    throw new Error(
      'TOOL_RUNTIME_URL must be https, or plain http on localhost or, with TOOL_RUNTIME_ALLOW_HTTP=true, on a private ' +
        'network that only the workbench and the runtime share.',
    );
  if ((env.TOOL_RUNTIME_TOKEN ?? '').length < 32)
    throw new Error(
      "TOOL_RUNTIME_TOKEN must be the runtime's bearer token, 32 characters or more, as the runtime has it.",
    );
  const fileOrigin = origin(env.WORKBENCH_FILE_ORIGIN ?? '');
  if (!fileOrigin)
    throw new Error(
      'WORKBENCH_FILE_ORIGIN must be the origin the tool runtime reaches this connector at, such as ' +
        'http://workbench:4057: a scheme, a host and a port, nothing after them.',
    );
  return {
    port: whole(env, 'PORT', 4057, 1, 65_535),
    secret: env.CLEW_CONNECTOR_SECRET,
    clewUrl: env.CLEW_URL,
    runtime: { url: runtime.origin, token: env.TOOL_RUNTIME_TOKEN },
    fileOrigin,
    directory: env.WORKBENCH_DIRECTORY || join(tmpdir(), 'clew-workbench'),
    lifetimeMinutes: whole(env, 'WORKBENCH_LIFETIME_MINUTES', DEFAULTS.lifetimeMinutes, 5, 7 * 24 * 60),
    personItems: whole(env, 'WORKBENCH_PERSON_ITEMS', DEFAULTS.personItems, 1, 10_000),
    personBytes: whole(env, 'WORKBENCH_PERSON_MB', DEFAULTS.personBytes / MIB, 1, 1_000_000) * MIB,
    totalBytes: whole(env, 'WORKBENCH_TOTAL_MB', DEFAULTS.totalBytes / MIB, 1, 10_000_000) * MIB,
  };
}
