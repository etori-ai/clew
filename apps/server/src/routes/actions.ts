import { Hono, type Context, type MiddlewareHandler } from 'hono';
import { failure, privateHeaders, protectedRoute, type Env } from '../context';
import type { EntityActions } from '../modules/entities/actions';
import { actionInput } from './entities';

/**
 * Actions that stand by themselves, about nobody (the system design for entrances, section 3): what the action dialog
 * draws one with, and starting, deciding and previewing one, beside the routes that do the same about an entity
 * (`routes/entities.ts`) and a record (`routes/records.ts`). Each parses the body as they do, `{ capability, values? }`,
 * calls one use case and answers what it returns. A capability that is not one the registry lists for the reader as
 * standing by itself (unknown, switched off, outside their audience or scope, about an entity or a record, or requiring
 * what it does not ask) answers the same 404 as an unknown address, so the answer never tells which.
 */
export interface ActionRouteDeps {
  actions: Pick<EntityActions, 'standalone' | 'startAlone' | 'effectAlone'> &
    Partial<Pick<EntityActions, 'decideAlone'>>;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
const notFound = (c: Context) => c.json({ error: 'Okänd adress.' }, 404, privateHeaders);

export function actionRoutes(deps: ActionRouteDeps) {
  const { actions } = deps;
  const routes = new Hono<Env>();
  routes.use('*', deps.guard ?? protectedRoute());
  const answer = <T>(c: Context<Env>, value: T | undefined) => (value === undefined ? notFound(c) : c.json(value));
  /** The actions the reader may start by themselves, each with what it asks (`StandaloneActions`). */
  routes.get('/', async c => c.json(await actions.standalone(c.get('session').context)));
  /** Start one: a propose with its answers becomes its card; an execute a card for a decision on it (`{ threadId }`). */
  routes.post('/', async c => {
    const { capability, values } = await actionInput(c.req.raw);
    return answer(c, await actions.startAlone(c.get('session').context, capability, values));
  });
  /**
   * An execute sent from the action dialog's last button (D126 item 7): its card and its human decision with the
   * person's answers, in that order; nothing of it exists before this request (`{ threadId }`).
   */
  if (actions.decideAlone) {
    const decide = actions.decideAlone;
    routes.post('/decide', async c => {
      const { capability, values } = await actionInput(c.req.raw);
      return answer(c, await decide(c.get('session').context, capability, values));
    });
  }
  /** "Det här händer" before the card exists (D112): what the action would write (`EffectPreview`); nothing is written. */
  routes.post('/effect', async c => {
    const { capability, values } = await actionInput(c.req.raw);
    return answer(c, await actions.effectAlone(c.get('session').context, capability, values));
  });
  routes.onError((error, c) => failure(c, error));
  return routes;
}
