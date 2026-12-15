import { Hono, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import {
  YearPlanEntryChangeSchema,
  YearPlanEntryInputSchema,
  YearPlanPreviewInputSchema,
  type YearPlanEntryChange,
  type YearPlanEntryInput,
  type YearPlanPreviewInput,
} from '@clew/contracts';
import { InputError, failure, privateHeaders, protectedRoute, type Env } from '../context';
import type { YearPlanUsecases } from '../modules/yearplan/usecases';
import { textOfAtMost } from '../bounded-body';

/**
 * The year plan's routes (D168). Thin: parse, validate, call one use case, which checks who asks and writes the audit
 * row. Two factories over the use cases, so the routes are tested without the composition
 * (`tests/unit/year-plan-routes.test.ts`):
 *
 * - `yearPlanRoutes`, mounted at `/api/year-plan`: what the signed-in person's Hem shows today (`/now`) and their year
 *   (`/`). Everyone may ask; someone the year plan is not for is answered with nothing.
 * - `yearPlanAdminRoutes`, mounted under `/api/admin/year-plan` behind the administration's session guard: the entries
 *   of Administration › Årshjul, behind `admin.yearplan`.
 */
const ajv = new Ajv({ allErrors: false });
const validators = {
  entry: ajv.compile(YearPlanEntryInputSchema),
  change: ajv.compile(YearPlanEntryChangeSchema),
  preview: ajv.compile(YearPlanPreviewInputSchema),
};
/** An entry is a few hundred characters of text and a link: a body far longer is refused before it is parsed. */
const BODY_MAX = 8000;
async function body<T>(request: Request, validate: (value: unknown) => boolean): Promise<T> {
  const text = await textOfAtMost(request, BODY_MAX);
  if (text === undefined) throw new InputError('För stor förfrågan.');
  let value: unknown;
  try {
    value = text ? JSON.parse(text) : {};
  } catch {
    throw new InputError('Ogiltig förfrågan.');
  }
  if (!validate(value)) throw new InputError('Ogiltig förfrågan.');
  return value as T;
}
export function yearPlanRoutes(
  yearPlan: Pick<YearPlanUsecases, 'now' | 'year'>,
  /** Who is signed in, for a test. */
  guard: MiddlewareHandler<Env> = protectedRoute(),
) {
  const routes = new Hono<Env>();
  routes.use('*', guard);
  routes.onError((error, c) => failure(c, error));
  routes.get('/', async c => c.json(await yearPlan.year(c.get('session').context), 200, privateHeaders));
  routes.get('/now', async c => c.json(await yearPlan.now(c.get('session').context), 200, privateHeaders));
  return routes;
}
export function yearPlanAdminRoutes(
  yearPlan: Pick<YearPlanUsecases, 'adminRead' | 'adminExport' | 'preview' | 'create' | 'change' | 'remove'>,
  /** Who is signed in, for a test: the administration mounts these routes behind its own session guard. */
  guard?: MiddlewareHandler<Env>,
) {
  const routes = new Hono<Env>();
  if (guard) routes.use('*', guard);
  routes.onError((error, c) => failure(c, error));
  routes.get('/', async c => c.json(await yearPlan.adminRead(c.get('session').context)));
  routes.get('/export', async c => c.json(await yearPlan.adminExport(c.get('session').context)));
  routes.post('/preview', async c =>
    c.json(
      await yearPlan.preview(c.get('session').context, await body<YearPlanPreviewInput>(c.req.raw, validators.preview)),
    ),
  );
  routes.post('/', async c =>
    c.json(
      await yearPlan.create(c.get('session').context, await body<YearPlanEntryInput>(c.req.raw, validators.entry)),
    ),
  );
  routes.put('/:id', async c => {
    const input = await body<YearPlanEntryChange>(c.req.raw, validators.change);
    return c.json(await yearPlan.change(c.get('session').context, c.req.param('id'), input.revision, input.entry));
  });
  // The revision the row was read at is in the address: a DELETE carries no body through every proxy.
  routes.delete('/:id', async c => {
    const revision = Number(c.req.query('revision'));
    if (!Number.isInteger(revision) || revision < 1) throw new InputError('Ogiltig förfrågan.');
    return c.json(await yearPlan.remove(c.get('session').context, c.req.param('id'), revision));
  });
  return routes;
}
