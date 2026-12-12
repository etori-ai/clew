import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { CapabilityError } from '@clew/connectors';
import { WORKBENCH_BYTES_MAX, workbenchFileProblem } from '@clew/contracts/workbench';
import { InputError, failure, privateHeaders, protectedRoute, type Env } from '../context';
import { boundedBytes } from '../bounded-body';
import { isSpace, type WorkingSet } from '../assistant/workingset';

/**
 * A conversation's working material (D176 item 5), as the signed-in person reaches it outside a turn, mounted under
 * `/api` behind the session guard (and its CSRF check for a change):
 *
 * - `GET /conversation/material/offer`: `{ offer?: MaterialOffer }`, absent when the person has no workbench.
 * - `POST /conversation/material[?space=<uuid>]`: one file handed in, its bytes the body (`WORKBENCH_BYTES_MAX` at
 *   most, 413 above), its name in `X-File-Name` as `encodeURIComponent` gives it, its media type as `Content-Type`;
 *   answered `{ space, item }`, a new space made when none is named.
 * - `GET /conversation/material?space=<uuid>`: `ConversationMaterial`, what the space holds now.
 * - `GET /conversations/:id/material`: `{ material?: ConversationMaterial }`, absent for a conversation without any.
 * - `DELETE /conversation/material?space=<uuid>&item=<ref>`: 204.
 *
 * Thin: parse, validate, call one use case of `workingSet`, and map its refusals to Swedish `{ error }`: a request out
 * of shape and a file refused are 400, a file over the bound 413, a refusal of the person 403, a conversation that is
 * not theirs or no workbench 404, and a workbench that does not answer 503. A file's bytes are held for the request and
 * kept nowhere; no name, query or value reaches a log line, and every answer is `no-store`.
 */
export interface MaterialRouteDeps {
  material: WorkingSet;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
const noStore = privateHeaders;
const STATUS = { invalid: 400, denied: 403, 'not-found': 404, unavailable: 503, unknown: 503 } as const;
const REF = /^[A-Za-z0-9][A-Za-z0-9._-]{0,79}$/;
const tooLarge = () => workbenchFileProblem({ name: 'x.csv', size: WORKBENCH_BYTES_MAX + 1 })!;
/** The space a request names, when it names one; one out of shape is refused. */
function spaceOf(c: Context<Env>, required: true): string;
function spaceOf(c: Context<Env>, required: false): string | undefined;
function spaceOf(c: Context<Env>, required: boolean) {
  const space = c.req.query('space');
  if (space === undefined && !required) return undefined;
  if (!isSpace(space)) throw new InputError('Ogiltig förfrågan.');
  return space;
}
/** A file's name as the browser sent it, `encodeURIComponent`'s form decoded; one that cannot be read is refused. */
function fileName(c: Context<Env>): string {
  const sent = c.req.header('x-file-name');
  if (!sent || sent.length > 2_000) throw new InputError('Filnamnet går inte att använda.');
  try {
    return decodeURIComponent(sent);
  } catch {
    throw new InputError('Filnamnet går inte att använda.');
  }
}
export function conversationMaterialRoutes({ material, guard = protectedRoute() }: MaterialRouteDeps) {
  const routes = new Hono<Env>();
  // Each path is guarded by itself: mounted under `/api`, a guard on every path would run again for every other route.
  for (const path of ['/conversation/material', '/conversation/material/offer', '/conversations/:id/material'])
    routes.use(path, guard);
  routes.onError((error, c) => {
    if (error instanceof CapabilityError)
      return c.json({ error: error.message }, error.code ? STATUS[error.code] : 503, noStore);
    return failure(c, error);
  });
  const persona = (c: Context<Env>) => c.get('session').context;
  routes.get('/conversation/material/offer', c => {
    const offer = material.offer(persona(c));
    return c.json(offer ? { offer } : {}, 200, noStore);
  });
  routes.post('/conversation/material', async c => {
    const space = spaceOf(c, false);
    const name = fileName(c);
    // A name the workbench would refuse is refused before a byte of the file is read.
    const misnamed = workbenchFileProblem({ name, size: 1 });
    if (misnamed) throw new InputError(misnamed);
    const bytes = await boundedBytes(c.req.raw, WORKBENCH_BYTES_MAX);
    if (!bytes) return c.json({ error: tooLarge() }, 413, noStore);
    const mediaType = (c.req.header('content-type') ?? 'application/octet-stream').slice(0, 191);
    const handed = await material.handIn(persona(c), { ...(space ? { space } : {}), name, mediaType, bytes });
    return c.json(handed, 200, noStore);
  });
  routes.get('/conversation/material', async c =>
    c.json(await material.held(persona(c), spaceOf(c, true)), 200, noStore),
  );
  routes.delete('/conversation/material', async c => {
    const space = spaceOf(c, true);
    const item = c.req.query('item');
    if (!item || !REF.test(item)) throw new InputError('Ogiltig förfrågan.');
    await material.remove(persona(c), { space, item });
    return c.body(null, 204, noStore);
  });
  routes.get('/conversations/:id/material', async c => {
    const held = await material.ofConversation(persona(c), c.req.param('id'));
    return c.json(held ? { material: held } : {}, 200, noStore);
  });
  return routes;
}
