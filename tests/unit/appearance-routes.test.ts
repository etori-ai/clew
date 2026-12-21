import { describe, expect, test } from 'bun:test';
import { parseThemeFile, themeFileOf, themeFromAccent, type AuthenticatedContext } from '@clew/contracts';
import { AuthError } from '../../apps/server/src/auth';
import {
  memoryAppearanceStore,
  memoryCompanyAppearances,
} from '../../apps/server/src/modules/appearance/adapters/memory';
import { appearanceUsecases } from '../../apps/server/src/modules/appearance/usecases';
import { appearanceRoutes } from '../../apps/server/src/routes/appearance';
import { companyDirectory } from '../company-directory';

/**
 * The public appearance routes (D98) over the memory store: what a browser that has not signed in is answered, and
 * the headers a stored logo is served under.
 */
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 8 8"><rect width="8" height="8"/></svg>';
const admin = {
  id: 'mikael',
  name: 'Mikael Lund',
  organisationId: 'poc',
  unitId: 'unit-elnat',
  capabilities: ['admin.appearance'],
  authorize: async () => ({ version: 'v' }),
} as unknown as AuthenticatedContext;
function stack() {
  const usecases = appearanceUsecases({
    store: memoryAppearanceStore(),
    companies: memoryCompanyAppearances(),
    directory: companyDirectory,
    clock: () => new Date('2026-11-10T08:00:00.000Z'),
  });
  // One live session, one that has ended, and a database that does not answer.
  const routes = appearanceRoutes(usecases, async raw => {
    if (raw === 'down') throw new Error('connection refused');
    if (raw !== 'live') throw new AuthError(401, 'expired');
    return { context: admin, sessionKey: 'live-key', policyVersion: 'active-policy' };
  });
  return {
    usecases,
    get: (path: string, session?: string) =>
      routes.request('http://clew.local' + path, {
        headers: session ? { cookie: `clew-session=${session}; __Host-clew-session=${session}` } : {},
      }),
  };
}

describe('public appearance routes', () => {
  test('anyone, from any origin, reads the appearance, and is asked to check again on every visit', async () => {
    const { usecases, get } = stack();
    const empty = await get('/');
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ revision: 0, name: 'Clew', theme: null, logo: null });
    expect(empty.headers.get('access-control-allow-origin')).toBe('*');
    expect(empty.headers.get('cache-control')).toBe('no-cache');
    const theme = themeFromAccent('#005595', '#daeff1', 'Exempelkommunen');
    await usecases.setTheme(admin, themeFileOf(theme));
    expect(await (await get('/')).json()).toEqual({ revision: 1, name: 'Clew', theme, logo: null });
    // The installation's name is public too: the sign-in page and every tab's title are drawn with it.
    await usecases.setName(admin, 'Medarbetarwebben');
    expect(await (await get('/')).json()).toEqual({ revision: 2, name: 'Medarbetarwebben', theme, logo: null });
  });

  test('the theme file is a download: a template that is itself a valid theme, then the saved theme', async () => {
    const { usecases, get } = stack();
    const template = await get('/theme-file');
    expect(template.headers.get('content-type')).toBe('application/design-tokens+json; charset=utf-8');
    expect(template.headers.get('content-disposition')).toBe('attachment; filename="clew-theme.tokens.json"');
    expect(parseThemeFile(await template.json()).ok).toBe(true);
    const theme = themeFromAccent('#5b1f78', '#d7dbf2', 'Exempelkommunen');
    await usecases.setTheme(admin, themeFileOf(theme));
    expect(parseThemeFile(await (await get('/theme-file')).json())).toEqual({ ok: true, theme });
  });

  test('a logo is served byte for byte, sandboxed, and cached only under the address of its own revision', async () => {
    const { usecases, get } = stack();
    expect((await get('/logo/light')).status).toBe(404);
    expect((await get('/logo/other')).status).toBe(404);
    await usecases.setLogo(admin, {
      alt: 'Exempelkommunen',
      light: { mediaType: 'image/svg+xml', data: Buffer.from(SVG).toString('base64') },
    });
    const current = await get('/logo/light?v=1');
    expect(current.status).toBe(200);
    expect(await current.text()).toBe(SVG);
    expect(current.headers.get('content-type')).toBe('image/svg+xml; charset=utf-8');
    expect(current.headers.get('x-content-type-options')).toBe('nosniff');
    expect(current.headers.get('content-security-policy')).toBe(
      "default-src 'none'; style-src 'unsafe-inline'; sandbox",
    );
    expect(current.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    // An address from before the last save, or with no revision, is never kept: it would show the old image.
    expect((await get('/logo/light?v=0')).headers.get('cache-control')).toBe('no-cache');
    expect((await get('/logo/light')).headers.get('cache-control')).toBe('no-cache');
    expect((await get('/logo/dark?v=1')).status).toBe(404);
  });

  test("a signed-in person is answered their company's look, anyone else the installation's, and nothing is kept", async () => {
    const { usecases, get } = stack();
    const theme = themeFromAccent('#005595', '#daeff1', 'Exempelkommunen'),
      own = themeFromAccent('#5b1f78', '#d7dbf2', 'Energibolaget');
    await usecases.setTheme(admin, themeFileOf(theme));
    await usecases.setCompanyTheme(admin, 'unit-energi', themeFileOf(own));
    const mine = await get('/mine', 'live');
    expect(await mine.json()).toEqual({
      theme: own,
      personal: true,
      sessionKey: 'live-key',
      policyVersion: 'active-policy',
      name: 'Clew',
      revision: 2,
      logo: null,
    });
    expect(mine.headers.get('cache-control')).toBe('no-store, private');
    expect(mine.headers.get('access-control-allow-origin')).toBeNull();
    // No session, or one that has ended: the sign-in page's look, never a refusal.
    for (const session of [undefined, 'ended']) {
      const answer = await get('/mine', session);
      expect(answer.status).toBe(200);
      const body = (await answer.json()) as Record<string, unknown>;
      expect(body.theme).toEqual(theme);
      expect(body).not.toHaveProperty('personal');
      expect(body).not.toHaveProperty('sessionKey');
      expect(body).not.toHaveProperty('policyVersion');
    }
    // The public read is the installation's whoever asks: it is what another site's header is drawn with.
    expect(((await (await get('/', 'live')).json()) as { theme: unknown }).theme).toEqual(theme);
    // A session that could not be read is an error, so the browser keeps the look it has.
    expect((await get('/mine', 'down')).status).toBe(500);
  });

  test("a company's logo is served under its own address, as the installation's is", async () => {
    const { usecases, get } = stack();
    await usecases.setCompanyLogo(admin, 'unit-energi', {
      alt: 'Energibolaget',
      light: { mediaType: 'image/svg+xml', data: Buffer.from(SVG).toString('base64') },
    });
    const image = await get('/companies/unit-energi/logo/light?v=1');
    expect(await image.text()).toBe(SVG);
    expect(image.headers.get('content-security-policy')).toContain('sandbox');
    expect(image.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect((await get('/companies/unit-energi/logo/dark')).status).toBe(404);
    expect((await get('/companies/unit-kommun/logo/light')).status).toBe(404);
    expect((await get('/companies/unit%00/logo/light')).status).toBe(404);
    expect((await get('/logo/light')).status).toBe(404);
  });
});
