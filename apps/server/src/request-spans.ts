import type { Context } from 'hono';
import { matchedRoutes } from 'hono/route';
import type { Tracer } from '@opentelemetry/api';
import { httpInstrumentationMiddleware } from '@hono/otel';

/**
 * The address a request's span records as `url.full` (D91): the path alone, because the sign-in callback's query
 * carries the authorization code and a view's input may name a person, and with an entity's key, the segment after
 * `/api/entities/<kind>/` or `/api/people/`, as `:key`, because a person's key may be their user name, often their sign-in address. The
 * route template is on the span as `http.route`.
 */
export const spanAddress = (url: string) =>
  new URL(url).pathname.replace(/^(\/api\/(?:entities\/[^/]+|people)\/)[^/]+/i, '$1:key');

/**
 * Hono 5 restores the middleware's own route index after next(). Clew mounts guards on wildcard paths and
 * the first matching endpoint handles the request. Order matters for SCIM, where .search precedes /:id.
 * Keep the same template for a request rejected by a guard and never use the request path as a fallback.
 */
const requestRoute = (c: Context) => matchedRoutes(c).find(route => !route.path.endsWith('*'))?.path ?? '/*';

/**
 * One server span per request, mounted first when export is on (D91). An unexpected failure is recorded as `failure()`
 * leaves it in `c.error`, without the values of a failed statement. A test passes its own tracer.
 */
export const requestSpans = (options: { tracer?: Tracer } = {}) =>
  httpInstrumentationMiddleware({
    ...options,
    getUrlFull: c => spanAddress(c.req.url),
    getRoute: requestRoute,
    spanNameFactory: c => c.req.method + ' ' + requestRoute(c),
  });
