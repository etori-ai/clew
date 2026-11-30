import { Hono, type MiddlewareHandler } from 'hono';
import { privateHeaders, protectedRoute, type Env } from '../context';
import type { directoryPhotoUsecase } from '../modules/people/usecases';

export function personPhotoRoutes(
  read: ReturnType<typeof directoryPhotoUsecase>,
  guard: MiddlewareHandler<Env> = protectedRoute(),
) {
  const routes = new Hono<Env>();
  routes.use('*', guard);
  routes.get('/:id/photo', async c => {
    const image = await read(c.get('session').context, c.req.param('id'), c.req.raw.signal);
    if (!image) return c.body(null, 404, privateHeaders);
    return c.body(image.bytes, 200, {
      ...privateHeaders,
      'Content-Type': image.mediaType,
      'Cross-Origin-Resource-Policy': 'same-origin',
      'Content-Security-Policy': "default-src 'none'; sandbox",
    });
  });
  return routes;
}
