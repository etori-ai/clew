import { Hono, type Context, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import { AssistantMemoryInputSchema, type AssistantMemoryInput } from '@clew/contracts';
import { failure, InputError, privateHeaders, protectedRoute, type Env } from '../context';
import { textOfAtMost } from '../bounded-body';
import type { OwnUsecases } from '../threads/usecases/own';

/**
 * The assistant's own data, which is the person's (D176 item 9), and what it did for them (items 8 and 9), as the
 * signed-in person reads and changes it, mounted under `/api` behind the session guard (and its CSRF check for a
 * change):
 *
 * - `GET /assistant/own`: `AssistantOwn`, the person's active reminders, the soonest first, their active standing
 *   tasks, the ones set off first, their notes, the newest first, and whether new notes may be kept.
 * - `DELETE /assistant/reminders/:id`: 204 when the person's active reminder is taken away, 404 when they have none by
 *   that id.
 * - `DELETE /assistant/tasks/:id`: 204 when the person's active standing task is taken away, 404 when they have none by
 *   that id.
 * - `DELETE /assistant/notes/:id`: 204 when the person's note is removed, 404 when they have none by that id.
 * - `PUT /assistant/memory`: `AssistantMemoryInput`, whether the assistant may keep new notes; answers it as stored.
 * - `GET /assistant/activity?after=`: `AssistantActivityPage`, one page of what the assistant did for the person, the
 *   newest first; `after` is the last page's `next`.
 *
 * Thin: parse, call one use case of `ownUsecases`, map its refusals to Swedish `{ error }`. No route sets a reminder, a
 * standing task or a note: the assistant does, in a turn. Every answer is `no-store`, and no text reaches a log line.
 */
export interface OwnRouteDeps {
  own: Pick<OwnUsecases, 'list' | 'removeReminder' | 'removeTask' | 'removeNote' | 'setMemory' | 'activity'>;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
/** An id as `ids()` draws one, as long as an id may be; anything else is no reminder, task or note of anyone's. */
const ID = /^[A-Za-z0-9-]{1,80}$/;
const ajv = addFormats(new Ajv({ allErrors: false }));
const memoryInput = ajv.compile<AssistantMemoryInput>(AssistantMemoryInputSchema);
/** The body of a change, read no further than `max` and held to its contract. */
async function body<T>(request: Request, validate: (value: unknown) => value is T, max = 1000): Promise<T> {
  const text = await textOfAtMost(request, max);
  if (text === undefined) throw new InputError('För stor förfrågan.');
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new InputError('Ogiltig förfrågan.');
  }
  if (!validate(value)) throw new InputError('Ogiltig förfrågan.');
  return value;
}
export function assistantOwnRoutes({ own, guard = protectedRoute() }: OwnRouteDeps) {
  const routes = new Hono<Env>();
  // Each path is guarded by itself: mounted under `/api`, a guard on every path would run again for every other route.
  for (const path of [
    '/assistant/own',
    '/assistant/reminders/:id',
    '/assistant/tasks/:id',
    '/assistant/notes/:id',
    '/assistant/memory',
    '/assistant/activity',
  ])
    routes.use(path, guard);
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
  routes.delete('/assistant/tasks/:id', async c => {
    const id = c.req.param('id');
    const removed = ID.test(id) ? await own.removeTask(persona(c), id) : undefined;
    return removed
      ? c.body(null, 204, privateHeaders)
      : c.json({ error: 'Uppdraget finns inte.' }, 404, privateHeaders);
  });
  routes.delete('/assistant/notes/:id', async c => {
    const id = c.req.param('id');
    const removed = ID.test(id) ? await own.removeNote(persona(c), id) : undefined;
    return removed
      ? c.body(null, 204, privateHeaders)
      : c.json({ error: 'Anteckningen finns inte.' }, 404, privateHeaders);
  });
  routes.put('/assistant/memory', async c => {
    const input = await body(c.req.raw, memoryInput);
    return c.json(await own.setMemory(persona(c), input.on), 200, privateHeaders);
  });
  routes.get('/assistant/activity', async c =>
    c.json(await own.activity(persona(c), c.req.query('after')), 200, privateHeaders),
  );
  return routes;
}
