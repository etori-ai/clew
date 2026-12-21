import { Hono, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import { Type } from 'typebox';
import {
  ENTRANCE_BODY_MAX,
  EntranceCreateInput,
  EntranceChangeInput,
  EntranceEditorsInput,
  EntrancePublishInput,
  type EntranceChangeInputType,
  type EntranceCreateInputType,
  type EntranceEditorsInputType,
  type EntrancePublishInputType,
} from '@clew/contracts/entrances';
import { ForbiddenError, InputError, failure, privateHeaders, type Env } from '../context';
import {
  ENTRANCES_CAPABILITY,
  EntranceConflictError,
  UnknownEntranceError,
  type EntranceUsecases,
} from '../modules/entrances/usecases';
import { textOfAtMost } from '../bounded-body';
import { UNKNOWN_ADDRESS } from './entrances';

/**
 * Administration › Ingångar (D178), mounted under `/api/admin/entrances` behind the administration's session guard,
 * which asks a change for the session's origin and CSRF token. Thin: parse, validate, call one use case, which decides
 * who may do what (`admin.entrances`, or being among an entrance's editors), asks the step-up and writes the audit row,
 * and map its refusals: an entrance the person does not keep is the 404 of a name nobody made, and a change made
 * against a draft saved since is a 409. A factory over the use cases, so the routes are tested without the composition
 * (`tests/unit/entrances-routes.test.ts`).
 */
const ajv = new Ajv({ allErrors: false });
/**
 * The envelope of a body that brings a document: its document is an object here, and is held to its contract and rules
 * once, by the use case's compiled checks, so a large document is validated once a request and not twice.
 */
const document = Type.Object({}, { additionalProperties: true });
const validators = {
  create: ajv.compile<EntranceCreateInputType>(
    Type.Object(
      { ...EntranceCreateInput.properties, document: Type.Optional(document) },
      { additionalProperties: false },
    ),
  ),
  change: ajv.compile<EntranceChangeInputType>(
    Type.Object({ ...EntranceChangeInput.properties, document }, { additionalProperties: false }),
  ),
  publish: ajv.compile<EntrancePublishInputType>(EntrancePublishInput),
  editors: ajv.compile<EntranceEditorsInputType>(EntranceEditorsInput),
};
async function body<T>(request: Request, validate: (value: unknown) => value is T, limit = 4000): Promise<T> {
  const text = await textOfAtMost(request, limit);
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
export function entranceAdminRoutes(
  entrances: Pick<
    EntranceUsecases,
    'list' | 'draft' | 'offers' | 'create' | 'change' | 'publish' | 'setEditors' | 'remove' | 'exported'
  >,
  /** Who is signed in, for a test: the administration mounts these routes behind its own session guard. */
  guard?: MiddlewareHandler<Env>,
) {
  const routes = new Hono<Env>();
  if (guard) routes.use('*', guard);
  routes.onError((error, c) => {
    if (error instanceof UnknownEntranceError) return c.json({ error: UNKNOWN_ADDRESS }, 404, privateHeaders);
    if (error instanceof EntranceConflictError) return c.json({ error: error.message }, 409, privateHeaders);
    return failure(c, error);
  });
  routes.get('/', async c => c.json(await entrances.list(c.get('session').context)));
  // A new entrance, or one taken in from a document (D178, answer 8), which may be as large as a draft: only whoever
  // holds `admin.entrances` may make one, so anyone else is refused before a body that large is read.
  routes.post('/', async c => {
    const persona = c.get('session').context;
    if (!persona.capabilities.includes(ENTRANCES_CAPABILITY)) throw new ForbiddenError();
    return c.json(await entrances.create(persona, await body(c.req.raw, validators.create, ENTRANCE_BODY_MAX)), 201);
  });
  routes.get('/:slug', async c => c.json(await entrances.draft(c.get('session').context, c.req.param('slug'))));
  routes.get('/:slug/offers', async c => c.json(await entrances.offers(c.get('session').context, c.req.param('slug'))));
  // The draft as a file to keep or hand to another installation, which `POST /` takes in as `document`.
  routes.get('/:slug/export', async c => {
    const slug = c.req.param('slug');
    const document = await entrances.exported(c.get('session').context, slug);
    return c.body(JSON.stringify(document, null, 2) + '\n', 200, {
      ...privateHeaders,
      'Content-Type': 'application/json; charset=utf-8',
      'Content-Disposition': `attachment; filename="${slug}.entrance.json"`,
    });
  });
  routes.put('/:slug/draft', async c =>
    c.json(
      await entrances.change(
        c.get('session').context,
        c.req.param('slug'),
        await body(c.req.raw, validators.change, ENTRANCE_BODY_MAX),
      ),
    ),
  );
  routes.post('/:slug/publish', async c =>
    c.json(
      await entrances.publish(c.get('session').context, c.req.param('slug'), await body(c.req.raw, validators.publish)),
    ),
  );
  routes.put('/:slug/editors', async c =>
    c.json(
      await entrances.setEditors(
        c.get('session').context,
        c.req.param('slug'),
        // Both the previous and the requested settings may hold a full audience, including escaped identifiers.
        await body(c.req.raw, validators.editors, ENTRANCE_BODY_MAX),
      ),
    ),
  );
  routes.delete('/:slug', async c => {
    const ids = c.req.queries('id');
    if (ids?.length !== 1 || !ids[0]) throw new InputError('Ogiltig förfrågan.');
    await entrances.remove(c.get('session').context, c.req.param('slug'), ids[0]);
    return c.body(null, 204);
  });
  return routes;
}
