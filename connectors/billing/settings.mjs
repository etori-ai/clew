// The settings an administrator fills in for this connector in Clew (D167): the part of the protocol a connector
// serves when its manifest declares `settings`. Clew hands every value over on `POST /clew/settings`, signed as the
// installation; the values are kept in this process's memory and nowhere else, so after a restart the connector holds
// none, answers 428 to the next call and is handed them again. What the values mean is the caller's: `apply` builds
// the connector that answers with them, or says what is wrong with them. Nothing here knows the source system.
import { timingSafeEqual } from 'node:crypto';

export const SETTINGS_ROUTE = '/clew/settings';
/** The revision of the settings Clew holds, on every call it sends to a connector that declares any. */
export const REVISION_HEADER = 'x-clew-settings-revision';
const REVISION = /^[A-Za-z0-9._-]{1,64}$/;

const json = (body, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const fail = (code, message, status) => json({ error: { code, message } }, status);

/**
 * A connector that waits for its settings. `declared` is the manifest's `settings`; `manifest` is the manifest it
 * serves, which does not depend on any value. `apply(values)` answers `{ connector }`, whose `handle` then takes every
 * other call, or `{ problems }`, each `{ key?, message }` in Swedish for the administrator; a value never goes in a
 * message. A connector may come with problems too: what could not be checked, said as a warning beside settings that
 * are applied. `verify` is the connector's verifier (verification.mjs): `verify.settings` takes the installation's
 * assertion on the settings route and nothing else does. `source` is the system's name in the words a person reads.
 *
 * Until settings are applied, and whenever a call names another revision than the one held, the answer is 428: Clew
 * hands the settings over and sends the call again. The transport key is checked first, so only Clew is told; the
 * assertion is left unread, and the call that follows carries one of its own.
 */
export function withSettings({ secret, verify, declared, manifest, apply, source = 'Systemet', log = () => {} }) {
  /** What is applied now: the revision Clew named and the connector built from its values. */
  let held;
  const served = { ...manifest, settings: declared };
  const keyHolds = supplied => {
    const expected = Buffer.from(secret ?? ''),
      given = Buffer.from(supplied ?? '');
    return expected.length > 0 && expected.length === given.length && timingSafeEqual(expected, given);
  };
  async function settle(request) {
    const token = (request.headers.get('authorization') ?? '').replace(/^Bearer /, '');
    if (!(await verify.settings(token, request.headers.get('x-clew-connector-key'), request)))
      return fail('denied', 'Ogiltigt behörighetsbevis.', 401);
    let body;
    try {
      body = await request.json();
    } catch {
      return fail('invalid', 'Ogiltig förfrågan.', 400);
    }
    const revision = body?.revision,
      values = body?.values;
    if (
      typeof revision !== 'string' ||
      !REVISION.test(revision) ||
      !values ||
      typeof values !== 'object' ||
      Array.isArray(values) ||
      !Object.values(values).every(value => typeof value === 'string')
    )
      return fail('invalid', 'Ogiltig förfrågan.', 400);
    const refused = problems => {
      log(`settings ${revision} refused: ${problems.map(p => p.key ?? 'all').join(', ')}`);
      return json({ revision, state: 'refused', problems });
    };
    // Only what is declared is read, and a required one that is missing is said before anything is built.
    const given = Object.fromEntries(declared.filter(s => values[s.key]).map(s => [s.key, values[s.key]]));
    const missing = declared.filter(s => s.required && !given[s.key]);
    if (missing.length) return refused(missing.map(s => ({ key: s.key, message: `${s.label} saknas.` })));
    let built;
    try {
      built = await apply(given);
    } catch (error) {
      // Whatever went wrong while building, only its name is logged: a message may carry a value.
      log(`settings ${revision} could not be applied: ${error?.name}`);
      return refused([{ message: 'Inställningarna kunde inte användas.' }]);
    }
    if (!built?.connector)
      return refused(built?.problems?.length ? built.problems : [{ message: 'Inställningarna kunde inte användas.' }]);
    const before = held;
    held = { revision, connector: built.connector };
    before?.connector.close?.();
    log(`settings ${revision} applied: ${Object.keys(given).join(', ')}`);
    // What the connector could not check goes back with the applied settings, as a warning for the administrator.
    return json({ revision, state: 'applied', problems: built.problems ?? [] });
  }
  return {
    manifest: served,
    /** The revision applied now, or undefined while the connector waits. */
    revision: () => held?.revision,
    async handle(request) {
      const url = new URL(request.url);
      if (request.method === 'GET' && url.pathname === '/clew/manifest') return json(served);
      if (url.pathname === SETTINGS_ROUTE)
        return request.method === 'POST' ? settle(request) : fail('not-found', 'Okänd adress.', 404);
      if (request.method === 'POST' && url.pathname.startsWith('/clew/')) {
        if (!keyHolds(request.headers.get('x-clew-connector-key')))
          return fail('denied', 'Ogiltigt behörighetsbevis.', 401);
        if (!held || request.headers.get(REVISION_HEADER) !== held.revision)
          return fail('unavailable', `${source} väntar på sina inställningar från Clew.`, 428);
      }
      if (!held) return fail('not-found', 'Okänd adress.', 404);
      return held.connector.handle(request);
    },
    close: () => held?.connector.close?.(),
  };
}
