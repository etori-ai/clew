import { Hono, type MiddlewareHandler } from 'hono';
import { failure, type Env } from '../context';
import type { connectorUsecases } from '../connectors/usecases/admin';

/**
 * The units and the provisioned groups an audience can name, for the audience editor (D23, D68), mounted under
 * `/api/admin` behind the administration's session guard. Read by whoever holds `admin.connectors`, and by whoever keeps
 * an audience entrance (D165 item 6), who chooses its audience, its views' audiences and its editors from them. Thin:
 * each route calls one use case, which decides who may read it. A factory over the use cases, so the routes are tested
 * without the composition (`tests/unit/admin-audiences-routes.test.ts`).
 */
export function audienceListRoutes(
  admin: Pick<ReturnType<typeof connectorUsecases>, 'listUnits' | 'listGroups'>,
  /** Who is signed in, for a test: the administration mounts these routes behind its own session guard. */
  guard?: MiddlewareHandler<Env>,
) {
  const routes = new Hono<Env>();
  if (guard) routes.use('*', guard);
  routes.onError((error, c) => failure(c, error));
  routes.get('/units', async c => c.json({ units: await admin.listUnits(c.get('session').context) }));
  routes.get('/groups', async c => c.json({ groups: await admin.listGroups(c.get('session').context) }));
  return routes;
}
