import { expect, test } from 'bun:test';
import { photoOrigins, readDirectoryPortrait } from '../../apps/server/src/modules/people/adapters/photo-source';
import { personPhotoRoutes } from '../../apps/server/src/routes/person-photo';
import { AuthError } from '../../apps/server/src/auth';
import { protectedRoute } from '../../apps/server/src/context';

const origin = 'https://portraits.example';
const source = origin + '/p/123.png';
const signal = new AbortController().signal;
const png = Uint8Array.fromBase64(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+jRZkAAAAASUVORK5CYII=',
);

test('an organisation must have a dedicated HTTPS origin configured by the operator', () => {
  expect(photoOrigins(undefined).size).toBe(0);
  expect(photoOrigins(JSON.stringify({ town: origin })).get('town')).toBe(origin);
  for (const value of ['*', 'http://portraits.example', origin + '/directory', 'https://user@portraits.example'])
    expect(() => photoOrigins(JSON.stringify({ town: value }))).toThrow();
});

test('only an approved address is fetched, with no session credentials and no redirects', async () => {
  const read = (value: string) =>
    readDirectoryPortrait(value, origin, signal, async (url, init) => {
      expect(url.href).toBe(source);
      expect(init.redirect).toBe('error');
      expect(init.credentials).toBe('omit');
      expect(new Headers(init.headers).has('authorization')).toBe(false);
      return new Response(png, { headers: { 'Content-Type': 'image/png' } });
    });
  expect(await read(source)).toEqual({ mediaType: 'image/png', bytes: png });
  for (const value of [
    'https://another.example/p.png',
    'https://portraits.example:444/x',
    'https://user@portraits.example/x',
  ]) {
    let called = false;
    expect(
      await readDirectoryPortrait(value, origin, signal, async () => {
        called = true;
        return new Response();
      }),
    ).toBeUndefined();
    expect(called).toBe(false);
  }
});

test('unavailable, oversized, mislabelled or active content cannot become a portrait', async () => {
  for (const response of [
    new Response(null, { status: 404 }),
    new Response('<svg/>', { headers: { 'Content-Type': 'image/svg+xml' } }),
    new Response('<html/>', { headers: { 'Content-Type': 'image/png' } }),
    new Response(new Uint8Array(512 * 1024 + 1), { headers: { 'Content-Type': 'image/png' } }),
  ])
    expect(await readDirectoryPortrait(source, origin, signal, async () => response)).toBeUndefined();
  expect(
    await readDirectoryPortrait(source, origin, signal, async () => {
      throw new Error('offline');
    }),
  ).toBeUndefined();
});

test('anonymous photo requests are refused before looking up a person', async () => {
  let reads = 0;
  const guard = protectedRoute(async () => {
    throw new AuthError(401, 'expired');
  });
  const routes = personPhotoRoutes(async () => {
    reads++;
    return undefined;
  }, guard);
  const response = await routes.request('/person-id/photo');
  expect(response.status).toBe(401);
  expect(response.headers.get('cache-control')).toContain('no-store');
  expect(reads).toBe(0);
});
