import { Hono, type Context } from 'hono';
import { companyAppearanceUnitId, type AppearanceResponse } from '@clew/contracts';
import { AuthError, authenticate, type Session } from '../auth';
import { privateHeaders, sessionCookie } from '../context';
import type { AppearanceUsecases } from '../modules/appearance/usecases';

/**
 * The installation's appearance (D98), public: the sign-in page is drawn with it, and so is the shared header on
 * another site, which is why any origin may read it. It carries colours, a name and the logo's address, nothing about
 * a person, and the browser asks again on every visit (`no-cache`) so a change by an administrator is seen at once.
 *
 * `/mine` is the same answer for whoever asks (D169): a signed-in person's company may have a theme and a logo of its
 * own. Without a live session it is the installation's, never a refusal, since the page is drawn before it knows
 * whether anyone is signed in. It depends on the person, so no other origin reads it and no cache keeps it. A company's
 * logo is as public as the installation's: an image in a page already drawn must not break when the session has ended.
 */
const open = { 'Access-Control-Allow-Origin': '*', 'X-Content-Type-Options': 'nosniff' };
export function appearanceRoutes(
  appearance: Pick<AppearanceUsecases, 'read' | 'mine' | 'logo' | 'themeFile'>,
  /** How the session is read: the database's `authenticate`, or a test's own. */
  session: (
    raw: string | undefined,
  ) => Promise<Pick<Session, 'context' | 'sessionKey' | 'policyVersion'>> = authenticate,
) {
  const routes = new Hono();
  routes.get('/', async c => c.json(await appearance.read(), 200, { ...open, 'Cache-Control': 'no-cache' }));
  /** Who asks, or null: a session that has ended is nobody, and anything else that goes wrong is the request's failure. */
  const asking = async (c: Context) => {
    const raw = sessionCookie(c);
    if (!raw) return null;
    try {
      return await session(raw);
    } catch (error) {
      if (error instanceof AuthError && (error.status === 401 || error.status === 403)) return null;
      throw error;
    }
  };
  routes.get('/mine', async c => {
    const reader = await asking(c);
    const look = await appearance.mine(reader?.context ?? null);
    // The session and appearance reads run in parallel. Only the two public identifiers from /auth/session
    // travel with a personal response so the browser can discard it if the session changed between reads.
    if (reader && look.personal) {
      const { sessionKey, policyVersion } = reader;
      return c.json(
        { ...look, personal: true, sessionKey, policyVersion } satisfies AppearanceResponse,
        200,
        privateHeaders,
      );
    }
    return c.json(look, 200, privateHeaders);
  });
  /** The saved theme as a `.tokens.json` file to keep or change, or a template when none is saved. */
  routes.get('/theme-file', async c =>
    c.body(JSON.stringify(await appearance.themeFile(), null, 2) + '\n', 200, {
      ...open,
      'Content-Type': 'application/design-tokens+json; charset=utf-8',
      'Content-Disposition': 'attachment; filename="clew-theme.tokens.json"',
      'Cache-Control': 'no-cache',
    }),
  );
  /**
   * One image of the logo. Its address carries the revision, so that address may be kept for a year; any other is asked
   * for again. An SVG opened on its own is a document, so it is served sandboxed with nothing allowed to load or run:
   * the header draws it through `img`, where it could not anyway, and the upload refused anything active (`domain.ts`).
   */
  const logo = async (c: Context, variant: string, company?: string) => {
    const image = variant === 'light' || variant === 'dark' ? await appearance.logo(variant, company) : null;
    if (!image) return c.json({ error: 'Logotypen finns inte.' }, 404, open);
    return c.body(new Uint8Array(image.bytes).buffer, 200, {
      ...open,
      // An SVG is served as the UTF-8 its upload was checked as, whatever it may say of itself.
      'Content-Type': image.mediaType === 'image/svg+xml' ? 'image/svg+xml; charset=utf-8' : image.mediaType,
      'Content-Security-Policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox",
      'Cache-Control': c.req.query('v') === String(image.revision) ? 'public, max-age=31536000, immutable' : 'no-cache',
    });
  };
  routes.get('/logo/:variant', c => logo(c, c.req.param('variant')));
  routes.get('/companies/:unitId/logo/:variant', c =>
    logo(c, c.req.param('variant'), companyAppearanceUnitId(c.req.param('unitId'))),
  );
  return routes;
}
