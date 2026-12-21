import { Hono, type Context, type MiddlewareHandler } from 'hono';
import Ajv from 'ajv';
import {
  AppearanceLogoInput,
  companyAppearanceUnitId,
  type AppearanceLogoInputType,
  AppearanceNameInput,
  type AppearanceNameInputType,
  AppearanceThemeInput,
  type AppearanceThemeInputType,
  type ThemeRefusal,
  THEME_FILE_MAX_BYTES,
} from '@clew/contracts';
import { InputError, failure, type Env } from '../context';
import { ThemeFileError, type AppearanceUsecases } from '../modules/appearance/usecases';
import { textOfAtMost } from '../bounded-body';

/**
 * Administration › Utseende (D98), mounted under `/api/admin/appearance` behind the administration's session guard,
 * which asks a change for the session's origin and CSRF token: the installation's name, theme file and logo, behind
 * `admin.appearance`, and under `/companies/:unitId` the theme and the logo one company has of its own (D169). Thin:
 * parse, validate, call one use case, which checks the capability and the step-up and writes the audit row. A factory
 * over the use cases, so the routes are tested without the composition (`tests/unit/appearance-admin-routes.test.ts`).
 */
const ajv = new Ajv({ allErrors: false });
const validators = {
  name: ajv.compile(AppearanceNameInput),
  theme: ajv.compile(AppearanceThemeInput),
  logo: ajv.compile(AppearanceLogoInput),
};
async function body<T>(request: Request, validate: (value: unknown) => boolean, limit: number): Promise<T> {
  const text = await textOfAtMost(request, limit);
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
export function appearanceAdminRoutes(
  appearance: Pick<
    AppearanceUsecases,
    | 'adminRead'
    | 'setName'
    | 'clearName'
    | 'setTheme'
    | 'clearTheme'
    | 'setLogo'
    | 'clearLogo'
    | 'companies'
    | 'company'
    | 'companyThemeFile'
    | 'setCompanyTheme'
    | 'clearCompanyTheme'
    | 'setCompanyLogo'
    | 'clearCompanyLogo'
  >,
  /** Who is signed in, for a test: the administration mounts these routes behind its own session guard. */
  guard?: MiddlewareHandler<Env>,
) {
  const routes = new Hono<Env>();
  if (guard) routes.use('*', guard);
  // The same mapping the server gives every route, so a refusal reads the same wherever these are mounted.
  routes.onError((error, c) => failure(c, error));
  routes.get('/', async c => c.json(await appearance.adminRead(c.get('session').context)));
  routes.put('/name', async c =>
    c.json(
      await appearance.setName(
        c.get('session').context,
        // A name that can be saved is a body of a few hundred characters even with every character escaped: one far
        // longer is refused before it is parsed.
        (await body<AppearanceNameInputType>(c.req.raw, validators.name, 2000)).name,
      ),
    ),
  );
  routes.delete('/name', async c => c.json(await appearance.clearName(c.get('session').context)));
  const setTheme = async (c: Context<Env>, save: (file: unknown) => Promise<object>) => {
    const input = await body<AppearanceThemeInputType>(c.req.raw, validators.theme, THEME_FILE_MAX_BYTES + 1000);
    try {
      return c.json(await save(input.file));
    } catch (error) {
      // A refused file is answered with every problem it has, so the page can list them under the upload.
      if (error instanceof ThemeFileError)
        return c.json({ error: error.message, problems: error.problems } satisfies ThemeRefusal, 400);
      throw error;
    }
  };
  // Two images of at most 256 kB each, in base64, and the name.
  const logoInput = (c: Context<Env>) => body<AppearanceLogoInputType>(c.req.raw, validators.logo, 730_000);
  routes.put('/theme', c => setTheme(c, file => appearance.setTheme(c.get('session').context, file)));
  routes.delete('/theme', async c => c.json(await appearance.clearTheme(c.get('session').context)));
  routes.put('/logo', async c => c.json(await appearance.setLogo(c.get('session').context, await logoInput(c))));
  routes.delete('/logo', async c => c.json(await appearance.clearLogo(c.get('session').context)));
  routes.get('/companies', async c => c.json(await appearance.companies(c.get('session').context)));
  routes.get('/companies/:unitId', async c =>
    c.json(await appearance.company(c.get('session').context, companyAppearanceUnitId(c.req.param('unitId')))),
  );
  routes.get('/companies/:unitId/theme-file', async c =>
    c.body(
      JSON.stringify(
        await appearance.companyThemeFile(c.get('session').context, companyAppearanceUnitId(c.req.param('unitId'))),
        null,
        2,
      ) + '\n',
      200,
      {
        'Content-Type': 'application/design-tokens+json; charset=utf-8',
        'Content-Disposition': 'attachment; filename="clew-theme.tokens.json"',
      },
    ),
  );
  routes.put('/companies/:unitId/theme', c =>
    setTheme(c, file =>
      appearance.setCompanyTheme(c.get('session').context, companyAppearanceUnitId(c.req.param('unitId')), file),
    ),
  );
  routes.delete('/companies/:unitId/theme', async c =>
    c.json(
      await appearance.clearCompanyTheme(c.get('session').context, companyAppearanceUnitId(c.req.param('unitId'))),
    ),
  );
  routes.put('/companies/:unitId/logo', async c =>
    c.json(
      await appearance.setCompanyLogo(
        c.get('session').context,
        companyAppearanceUnitId(c.req.param('unitId')),
        await logoInput(c),
      ),
    ),
  );
  routes.delete('/companies/:unitId/logo', async c =>
    c.json(await appearance.clearCompanyLogo(c.get('session').context, companyAppearanceUnitId(c.req.param('unitId')))),
  );
  return routes;
}
