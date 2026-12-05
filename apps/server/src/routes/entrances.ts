import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { failure, privateHeaders, protectedRoute, type Env } from '../context';
import { UnknownEntranceError, type EntranceUsecases } from '../modules/entrances/usecases';

/**
 * A reader's audience entrances (D165), mounted at `/api/entrances` behind the session guard: the published entrances
 * the reader is in the audience of, the overview of every published entrance with what the reader has of each, one
 * entrance's page resolved for them, and what is read after its first answer, one figure's value at a time, the
 * entrance's assistants and the tools the reader may run, and its guidance pages, one at a time. Thin: each route calls
 * one use case, which decides what the reader may see. An entrance the reader may not read, a draft, and a name nobody
 * made all answer the same 404.
 */
export interface EntranceRouteDeps {
  entrances: Pick<EntranceUsecases, 'entrances' | 'overview' | 'read' | 'figure' | 'assistants' | 'tools' | 'page'>;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
export const UNKNOWN_ADDRESS = 'Okänd adress.';
const unknown = (c: Context) => c.json({ error: UNKNOWN_ADDRESS }, 404, privateHeaders);
export function entranceRoutes({ entrances, guard = protectedRoute() }: EntranceRouteDeps) {
  const routes = new Hono<Env>();
  routes.use('*', guard);
  routes.onError((error, c) => (error instanceof UnknownEntranceError ? unknown(c) : failure(c, error)));
  routes.get('/', async c => c.json(await entrances.entrances(c.get('session').context)));
  // Before `/:slug`, which would take it for an entrance's address; no entrance may have it (`ENTRANCE_SLUGS_RESERVED`).
  routes.get('/overview', async c => c.json(await entrances.overview(c.get('session').context)));
  routes.get('/:slug', async c => {
    const reading = await entrances.read(c.get('session').context, c.req.param('slug'));
    return reading ? c.json(reading) : unknown(c);
  });
  routes.get('/:slug/figures/:key', async c => {
    const value = await entrances.figure(c.get('session').context, c.req.param('slug'), c.req.param('key'));
    return value ? c.json(value) : unknown(c);
  });
  routes.get('/:slug/assistants', async c => {
    const assistants = await entrances.assistants(c.get('session').context, c.req.param('slug'));
    return assistants ? c.json(assistants) : unknown(c);
  });
  routes.get('/:slug/tools', async c => {
    const tools = await entrances.tools(c.get('session').context, c.req.param('slug'));
    return tools ? c.json(tools) : unknown(c);
  });
  routes.get('/:slug/pages/:page', async c => {
    const page = await entrances.page(c.get('session').context, c.req.param('slug'), c.req.param('page'));
    return page ? c.json(page) : unknown(c);
  });
  return routes;
}
