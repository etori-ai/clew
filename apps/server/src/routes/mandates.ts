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

/** A grant as the store keeps it: a one-off grant carries the id of the work item it was given on. */
type Stored = MandateView & { threadId?: string };
type Item = { id: string; title: string };
interface Deps {
  mandates: {
    list(person: AuthenticatedContext): Promise<Stored[]>;
    offers(person: AuthenticatedContext): Promise<MandateOffer[]>;
    grant(person: AuthenticatedContext, input: MandateInput): Promise<Stored>;
    revoke(person: AuthenticatedContext, id: string): Promise<boolean>;
  };
  requestId(person: AuthenticatedContext, input: OnceMandateInput): Promise<string>;
  /** A work item as the person may read it now, the check its own page makes; undefined when they may not. */
  item(person: AuthenticatedContext, id: string): Promise<Item | undefined>;
  guard?: MiddlewareHandler<Env>;
}
const ajv = addFormats(new Ajv());
const valid = ajv.compile<MandateInput>(MandateInputSchema);
const once = ajv.compile<OnceMandateInput>(OnceMandateInputSchema);
const path = '/assistant/mandates';

export function mandateRoutes({ mandates, requestId, item, guard = protectedRoute() }: Deps) {
  /**
   * The grants as the person reads them: a one-off grant names its work item by its title while the person may read it,
   * and nothing of it otherwise. The item's id leaves only with its title; a read that fails names nothing.
   */
  async function shown(person: AuthenticatedContext, stored: Stored[]): Promise<MandateView[]> {
    const ids = [...new Set(stored.flatMap(g => (g.threadId ? [g.threadId] : [])))];
    const items = new Map(
      await Promise.all(ids.map(async id => [id, await item(person, id).catch(() => undefined)] as const)),
    );
    return stored.map(({ threadId, ...grant }) => {
      const found = threadId ? items.get(threadId) : undefined;
      return found && found.id === threadId ? { ...grant, item: { id: found.id, title: found.title } } : grant;
    });
  }
  const routes = new Hono<Env>();
  routes.onError((error, c) => failure(c, error));
  routes.use(path, guard);
  routes.use(path + '/:id', guard);
  routes.get(path, async c => {
    const person = c.get('session').context;
    const [grants, offers] = await Promise.all([mandates.list(person), mandates.offers(person)]);
    return c.json({ grants: await shown(person, grants), offers }, 200, privateHeaders);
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
      // The work item is kept with the grant so the list can name it; the digest binds the reviewed request.
      const { action: _action, ...scope } = body;
      input = { ...scope, requestId: await requestId(person, body) };
    } else if (valid(body) && body.kind !== 'once') input = body;
    else throw new InputError('Ogiltigt mandat.');
    if (!valid(input) || (input.kind === 'period' && input.from! >= input.until!))
      throw new InputError('Kontrollera mandatets giltighetstid och uppgifter.');
    const [saved] = await shown(person, [await mandates.grant(person, input)]);
    return c.json(saved, 201, privateHeaders);
  });
  routes.delete(path + '/:id', async c => {
    const id = c.req.param('id') ?? '';
    if (!/^[a-zA-Z0-9-]{1,80}$/.test(id) || !(await mandates.revoke(c.get('session').context, id)))
      return c.json({ error: 'Mandatet finns inte.' }, 404, privateHeaders);
    return c.body(null, 204, privateHeaders);
  });
  return routes;
}
