// What the connector's process serves: the connector itself, or, when the deployment leaves settings for an
// administrator to give in Clew (D167), the connector behind the wrapper that waits for them (settings.mjs).
// server.mjs reads the environment and listens; the unit suite runs the same function over a made-up gateway.
import { createConnector } from './connector.mjs';
import { CONNECTOR } from './manifest.mjs';
import { withSettings } from './settings.mjs';
import { createVerifier } from './verification.mjs';

/**
 * options: what `createConnector` takes. settings: `{ declared, apply }` of `overGateway` (gateway.mjs), or nothing.
 *
 * With no settings declared the connector answers from its first call. With some, it listens and answers 428 until
 * Clew has handed them over. The connector is built once either way: its source answers from the settings applied
 * last, so the decisions it remembers live through a change of settings, and one verifier takes the installation's
 * assertion on the settings route and every person's on the rest, so an assertion taken once stays taken.
 */
export function createService({ settings, ...options } = {}) {
  if (!settings?.declared.length) return createConnector(options);
  const verifier = createVerifier(
    { secret: options.secret, jwks: options.jwks, clewUrl: options.clewUrl, fetch: options.fetch },
    CONNECTOR,
  );
  const connector = createConnector({ ...options, verifier });
  const log = options.log ?? (() => {});
  return withSettings({
    secret: options.secret,
    verify: verifier,
    declared: settings.declared,
    manifest: connector.manifest,
    source: options.sourceLabel ?? 'Lön och pension',
    log: message => log({ event: 'settings', message }),
    async apply(values) {
      const { applied, problems } = await settings.apply(values);
      return applied ? { connector, problems } : { problems };
    },
  });
}
