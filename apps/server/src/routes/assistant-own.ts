import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { failure, privateHeaders, protectedRoute, type Env } from '../context';
import type { OwnUsecases } from '../threads/usecases/own';

/**
 * The assistant's own data, which is the person's (D176 item 9), as the signed-in person reads and removes it, mounted
 * under `/api` behind the session guard (and its CSRF check for a change):
 *
 * - `GET /assistant/own`: `AssistantOwn`, the person's active reminders, the soonest first, and their notes, the newest
 *   first.
 * - `DELETE /assistant/reminders/:id`: 204 when the person's active reminder is taken away, 404 when they have none by
 *   that id.
 * - `DELETE /assistant/notes/:id`: 204 when the person's note is removed, 404 when they have none by that id.
 *
 * Thin: parse, call one use case of `ownUsecases`, map its refusals to Swedish `{ error }`. No route sets a reminder or
 * writes a note: the assistant does, in a turn. Every answer is `no-store`, and no text reaches a log line.
 */
export interface OwnRouteDeps {
  own: Pick<OwnUsecases, 'list' | 'removeReminder' | 'removeNote'>;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
/** An id as `ids()` draws one, as long as an id may be; anything else is no reminder or note of anyone's. */
const ID = /^[A-Za-z0-9-]{1,80}$/;
export function assistantOwnRoutes({ own, guard = protectedRoute() }: OwnRouteDeps) {
  const routes = new Hono<Env>();
  // Each path is guarded by itself: mounted under `/api`, a guard on every path would run again for every other route.
  for (const path of ['/assistant/own', '/assistant/reminders/:id', '/assistant/notes/:id']) routes.use(path, guard);
  routes.onError((error, c) => failure(c, error));
  const persona = (c: Context<Env>) => c.get('session').context;
  routes.get('/assistant/own', async c => c.json(await own.list(persona(c)), 200, privateHeaders));
  routes.delete('/assistant/reminders/:id', async c => {
    const id = c.req.param('id');
    const removed = ID.test(id) ? await own.removeReminder(persona(c), id) : undefined;
    return removed
      ? c.body(null, 204, privateHeaders)
      : c.json({ error: 'Påminnelsen finns inte.' }, 404, privateHeaders);
  });
  routes.delete('/assistant/notes/:id', async c => {
    const id = c.req.param('id');
    const removed = ID.test(id) ? await own.removeNote(persona(c), id) : undefined;
    return removed
      ? c.body(null, 204, privateHeaders)
      : c.json({ error: 'Anteckningen finns inte.' }, 404, privateHeaders);
  });
  return routes;
}
