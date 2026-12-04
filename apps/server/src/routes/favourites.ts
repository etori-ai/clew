import { Hono, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import { ENTRANCE_ITEM_REF_MAX, FavouriteInput, type FavouriteInputType } from '@clew/contracts/entrances';
import { InputError, failure, privateHeaders, protectedRoute, type Env } from '../context';
import { textOfAtMost } from '../bounded-body';
import { UnknownEntranceError, type EntranceUsecases } from '../modules/entrances/usecases';
import { UNKNOWN_ADDRESS } from './entrances';

/**
 * A person's stars on things of entrances, "Mina verktyg" on their Start, mounted at `/api/favourites` behind the session
 * guard, which asks a change for the session's origin and CSRF token: the starred things resolved for the person now,
 * answered without asking a source, the starred assistants and tools then asked of their sources, and one star added or
 * taken away. Thin: parse, validate, call one use case, which decides what may be starred and writes the audit row. A
 * thing the person may not star, in an entrance they may not read or that nobody made, answers the same 404 as an
 * address nobody made.
 */
export interface FavouriteRouteDeps {
  entrances: Pick<EntranceUsecases, 'favourites' | 'favouriteSources' | 'setFavourite'>;
  /** The session guard; a test passes its own. */
  guard?: MiddlewareHandler<Env>;
}
const ajv = new Ajv({ allErrors: false });
const validate = ajv.compile<FavouriteInputType>(FavouriteInput);
/** The longest body a star may be: its address name and its reference, with room for escaped characters. */
const BODY_MAX = 2 * ENTRANCE_ITEM_REF_MAX + 1000;
async function input(request: Request): Promise<FavouriteInputType> {
  const text = await textOfAtMost(request, BODY_MAX);
  if (text === undefined) throw new InputError('För stor förfrågan.');
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    throw new InputError('Ogiltig förfrågan.');
  }
  if (!validate(value)) throw new InputError('Ogiltig förfrågan.');
  return value;
}
export function favouriteRoutes({ entrances, guard = protectedRoute() }: FavouriteRouteDeps) {
  const routes = new Hono<Env>();
  routes.use('*', guard);
  routes.onError((error, c) =>
    error instanceof UnknownEntranceError ? c.json({ error: UNKNOWN_ADDRESS }, 404, privateHeaders) : failure(c, error),
  );
  // Answered at once, asking no source; what it leaves pending is read next, from the sources, by `/sources`.
  routes.get('/', async c => c.json(await entrances.favourites(c.get('session').context)));
  routes.get('/sources', async c => c.json(await entrances.favouriteSources(c.get('session').context)));
  routes.put('/', async c => c.json(await entrances.setFavourite(c.get('session').context, await input(c.req.raw))));
  return routes;
}
