import addFormats from 'ajv-formats';
import { Hono, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import {
  MandateInputSchema,
  OnceMandateInputSchema,
  type AuthenticatedContext,
  type MandateInput,
  type MandateOffer,
  type MandateView,
  type OnceMandateInput,
} from '@clew/contracts';
import { failure, InputError, privateHeaders, protectedRoute, type Env } from '../context';
import { textOfAtMost } from '../bounded-body';

interface Deps {
  mandates: {
    list(person: AuthenticatedContext): Promise<MandateView[]>;
    offers(person: AuthenticatedContext): Promise<MandateOffer[]>;
    grant(person: AuthenticatedContext, input: MandateInput): Promise<MandateView>;
    revoke(person: AuthenticatedContext, id: string): Promise<boolean>;
  };
  requestId(person: AuthenticatedContext, input: OnceMandateInput): Promise<string>;
  guard?: MiddlewareHandler<Env>;
}
const ajv = addFormats(new Ajv());
const valid = ajv.compile<MandateInput>(MandateInputSchema);
const once = ajv.compile<OnceMandateInput>(OnceMandateInputSchema);
const path = '/assistant/mandates';

export function mandateRoutes({ mandates, requestId, guard = protectedRoute() }: Deps) {
  const routes = new Hono<Env>();
  routes.onError((error, c) => failure(c, error));
  routes.use(path, guard);
  routes.use(path + '/:id', guard);
  routes.get(path, async c => {
    const person = c.get('session').context;
    const [grants, offers] = await Promise.all([mandates.list(person), mandates.offers(person)]);
    return c.json({ grants, offers }, 200, privateHeaders);
  });
  routes.post(path, async c => {
    const person = c.get('session').context;
    const raw = await textOfAtMost(c.req.raw, 64 * 1024);
    if (!raw) throw new InputError('Tom eller för stor förfrågan.');
    let body: unknown;
    try {
      body = JSON.parse(raw);
    } catch {
      throw new InputError('Ogiltig förfrågan.');
    }
    let input: MandateInput;
    if (once(body)) {
      const { action: _action, threadId: _thread, ...scope } = body;
      input = { ...scope, requestId: await requestId(person, body) };
    } else if (valid(body) && body.kind !== 'once') input = body;
    else throw new InputError('Ogiltigt mandat.');
    if (!valid(input) || (input.kind === 'period' && input.from! >= input.until!))
      throw new InputError('Kontrollera mandatets giltighetstid och uppgifter.');
    return c.json(await mandates.grant(person, input), 201, privateHeaders);
  });
  routes.delete(path + '/:id', async c => {
    const id = c.req.param('id') ?? '';
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(id) || !(await mandates.revoke(c.get('session').context, id)))
      return c.json({ error: 'Mandatet finns inte.' }, 404, privateHeaders);
    return c.body(null, 204, privateHeaders);
  });
  return routes;
}
