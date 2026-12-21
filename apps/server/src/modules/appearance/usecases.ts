import {
  SITE_NAME_DEFAULT,
  THEME_TEMPLATE,
  checkSiteName,
  companyAppearanceSegment,
  parseThemeFile,
  themeFileOf,
  type AppearanceAdminView,
  type AppearanceCompany,
  type AppearanceLogoInputType,
  type AuthenticatedContext,
  type Capability,
  type CompanyAppearanceView,
  type InstallationAppearance,
  type PersonalAppearance,
  type ThemeProblem,
} from '@clew/contracts';
import { ForbiddenError, InputError } from '../../context';
import { isLogoProblem, logoImageOf, lookOf } from './domain';
import type {
  AppearanceLook,
  AppearanceRecord,
  AppearanceStore,
  CompanyAppearances,
  CompanyDirectory,
  LogoImage,
} from './ports';

/**
 * The installation's appearance (D98): its name, the theme every page is drawn in and the logo in the header, chosen
 * by an administrator in the product and stored in Clew's own database, not in the build.
 *
 * `read`, `name` and `logo` are what any browser asks before a person has signed in, so they take no actor and answer
 * nothing but the appearance; `name` is also what the shared header calls the installation, and it reads the name
 * alone, never the logos (`AppearanceStore.readName`). The model is never given the name (D98 item 11). Every change
 * needs the grant capability `admin.appearance` and the step-up `authorize()`, and writes its audit row in the same
 * transaction (`appearance.name.set`, `appearance.name.cleared`, `appearance.theme.set`, `appearance.theme.cleared`,
 * `appearance.logo.set`, `appearance.logo.cleared`). An audit row names the name, the theme and the image's type and
 * size, never the colours' file or the image.
 *
 * A company, a root of the organisation's tree, may have a theme and a logo of its own (D169): `mine` is what a
 * signed-in person's pages are drawn with, their company's where it has one and the installation's where it has not.
 * The name is the installation's alone. The same capability, step-up and audit actions hold, with the company in the
 * subject (`companySubject`), and an administrator reaches the companies of their own organisation only.
 */
export const APPEARANCE_CAPABILITY: Capability = 'admin.appearance';
export const APPEARANCE_SUBJECT = 'installation:appearance';
export const companySubject = (unitId: string) => `unit:${unitId}:appearance`;
/** A refused theme file: the route answers 400 with every problem, for the page to list under the upload. */
export class ThemeFileError extends InputError {
  constructor(readonly problems: ThemeProblem[]) {
    super('Temafilen kan inte användas.');
    this.name = 'ThemeFileError';
  }
}
export type LogoVariant = 'light' | 'dark';
/** Who a change is recorded as: the audit row's actor, and the name the administration page shows beside the time. */
interface Author {
  actor: string;
  name: string;
}
const OPERATOR: Author = { actor: 'bootstrap:appearance', name: 'Kommandoraden' };
/** Where a logo is served from: the installation's, or one company's. */
const INSTALLATION_LOGO = '/api/appearance/logo';
const companyLogo = (unitId: string) => `/api/appearance/companies/${companyAppearanceSegment(unitId)}/logo`;
const logoView = (look: AppearanceLook, base: string): InstallationAppearance['logo'] =>
  look.logo
    ? {
        src: `${base}/light?v=${look.revision}`,
        ...(look.logo.dark ? { darkSrc: `${base}/dark?v=${look.revision}` } : {}),
        alt: look.logo.alt,
      }
    : null;
/** One record an author changes: where it is stored, what its audit rows are about and how it is answered. */
interface Target<View> {
  store: AppearanceStore;
  subject: string;
  view: (look: AppearanceLook) => View;
}

export function appearanceUsecases(deps: {
  store: AppearanceStore;
  companies: CompanyAppearances;
  directory: CompanyDirectory;
  clock: () => Date;
}) {
  const require = (persona: AuthenticatedContext) => {
    if (!persona.capabilities.includes(APPEARANCE_CAPABILITY)) throw new ForbiddenError();
  };
  const publicView = (record: AppearanceLook): InstallationAppearance => ({
    revision: record.revision,
    name: record.name ?? SITE_NAME_DEFAULT,
    theme: record.theme,
    logo: logoView(record, INSTALLATION_LOGO),
  });
  const adminView = (record: AppearanceLook): AppearanceAdminView => ({
    ...publicView(record),
    updatedAt: record.updatedAt,
    updatedBy: record.updatedBy,
  });
  const installation: Target<AppearanceAdminView> = {
    store: deps.store,
    subject: APPEARANCE_SUBJECT,
    view: adminView,
  };
  /** One company of the administrator's own organisation; a unit that is not one of its roots does not exist here. */
  async function companyTarget(persona: AuthenticatedContext, unitId: string): Promise<Target<CompanyAppearanceView>> {
    require(persona);
    const company = (await deps.directory.companies(persona.organisationId)).find(c => c.unitId === unitId);
    if (!company) throw new InputError('Företaget finns inte.');
    return {
      store: deps.companies.of(unitId),
      subject: companySubject(unitId),
      view: record => ({
        ...company,
        revision: record.revision,
        theme: record.theme,
        logo: logoView(record, companyLogo(unitId)),
        updatedAt: record.updatedAt,
        updatedBy: record.updatedBy,
      }),
    };
  }
  /** One audited change: the next record from the stored one, or null when nothing would change and nothing is written. */
  async function change<View>(
    target: Target<View>,
    author: Author,
    action: string,
    next: (current: AppearanceRecord) => {
      record: Partial<Pick<AppearanceRecord, 'name' | 'theme' | 'logo'>>;
      details: Record<string, unknown>;
    } | null,
  ): Promise<View> {
    return target.store.transaction(async tx => {
      const current = await tx.read();
      const changed = next(current);
      if (!changed) return target.view(lookOf(current));
      const record: AppearanceRecord = {
        ...current,
        ...changed.record,
        revision: current.revision + 1,
        updatedAt: deps.clock().toISOString(),
        updatedBy: author.name,
      };
      await tx.write(record);
      await tx.audit({
        actor: author.actor,
        action,
        subject: target.subject,
        details: { ...changed.details, revision: record.revision },
      });
      return target.view(lookOf(record));
    });
  }
  const describe = (image: LogoImage) => ({ mediaType: image.mediaType, bytes: image.bytes.length });
  /**
   * The changes of a theme and a logo, the installation's or a company's, for one author. `allowed` refuses before
   * anything is read; `author` is asked only once the input holds, so a person's step-up is not spent on a file that is
   * refused.
   */
  function changes<View>(target: Target<View>, allowed: () => void, author: () => Promise<Author>) {
    return {
      /** Replaces the theme with an uploaded file's, refused whole with every problem named when it does not hold. */
      async setTheme(file: unknown): Promise<View> {
        allowed();
        const parsed = parseThemeFile(file);
        if (!parsed.ok) throw new ThemeFileError(parsed.problems);
        return change(target, await author(), 'appearance.theme.set', current => ({
          record: { theme: parsed.theme, logo: current.logo },
          details: { name: parsed.theme.name, tokens: Object.keys(parsed.theme.colors).length },
        }));
      },
      /** Back to Astryx Neutral, or for a company to the installation's theme. */
      async clearTheme(): Promise<View> {
        allowed();
        return change(target, await author(), 'appearance.theme.cleared', current =>
          current.theme ? { record: { theme: null, logo: current.logo }, details: { name: current.theme.name } } : null,
        );
      },
      async setLogo(input: AppearanceLogoInputType): Promise<View> {
        allowed();
        const light = input.light ? logoImageOf(input.light, 'Logotypen') : undefined;
        if (light && isLogoProblem(light)) throw new InputError(light.problem);
        const dark = input.dark ? logoImageOf(input.dark, 'Logotypen för mörkt läge') : input.dark;
        if (dark && isLogoProblem(dark)) throw new InputError(dark.problem);
        return change(target, await author(), 'appearance.logo.set', current => {
          const image = light ?? current.logo?.light;
          if (!image) throw new InputError('Välj en bild för logotypen.');
          const night = dark === undefined ? (current.logo?.dark ?? null) : dark;
          return {
            record: { theme: current.theme, logo: { alt: input.alt.trim(), light: image, dark: night } },
            details: { alt: input.alt.trim(), light: describe(image), dark: night ? describe(night) : null },
          };
        });
      },
      async clearLogo(): Promise<View> {
        allowed();
        return change(target, await author(), 'appearance.logo.cleared', current =>
          current.logo ? { record: { theme: current.theme, logo: null }, details: { alt: current.logo.alt } } : null,
        );
      },
    };
  }
  /** The installation's changes: the theme, the logo and the name, which is its alone. */
  function installationChanges(allowed: () => void, author: () => Promise<Author>) {
    return {
      ...changes(installation, allowed, author),
      /** Names the installation; the name it already has is no change and writes nothing. */
      async setName(value: string): Promise<AppearanceAdminView> {
        allowed();
        const checked = checkSiteName(value);
        if ('problem' in checked) throw new InputError(checked.problem);
        return change(installation, await author(), 'appearance.name.set', current =>
          current.name === checked.name
            ? null
            : { record: { name: checked.name }, details: { from: current.name, to: checked.name } },
        );
      },
      /** Back to the name an installation nobody has named has (`SITE_NAME_DEFAULT`). */
      async clearName(): Promise<AppearanceAdminView> {
        allowed();
        return change(installation, await author(), 'appearance.name.cleared', current =>
          current.name === null ? null : { record: { name: null }, details: { from: current.name } },
        );
      },
    };
  }
  const authorOf = (persona: AuthenticatedContext) => async () => {
    await persona.authorize();
    return { actor: 'person:' + persona.id, name: persona.name };
  };
  const by = (persona: AuthenticatedContext) => installationChanges(() => require(persona), authorOf(persona));
  /** The company is found, and the capability with it, before the input is looked at. */
  const byFor = async (persona: AuthenticatedContext, unitId: string) =>
    changes(await companyTarget(persona, unitId), () => undefined, authorOf(persona));
  return {
    /** Public: what every page is drawn with, the sign-in page included. */
    async read(): Promise<InstallationAppearance> {
      return publicView(await deps.store.look());
    },
    /**
     * What a signed-in person's pages are drawn with (D169): the theme and the logo of the company their unit stands
     * under, each the installation's where the company has none. The unit is the one they act as, that of their main
     * employment, so a person employed in two companies has one look. The tree is not asked while no company has
     * anything of its own. With nobody signed in (null) it is the installation's, as on the sign-in page, and says
     * nothing of a person; for a person, `personal` says whether anything in the answer is a company's.
     */
    async mine(persona: Pick<AuthenticatedContext, 'organisationId' | 'unitId'> | null): Promise<PersonalAppearance> {
      const installation = publicView(await deps.store.look());
      if (!persona) return installation;
      const shared = { ...installation, personal: false };
      const saved = await deps.companies.saved();
      const unitId = saved.length ? await deps.directory.companyOf(persona.organisationId, persona.unitId) : null;
      if (unitId === null || !saved.some(company => company.unitId === unitId)) return shared;
      const own = await deps.companies.of(unitId).look();
      const logo = logoView(own, companyLogo(unitId));
      return {
        revision: shared.revision + own.revision,
        name: shared.name,
        theme: own.theme ?? shared.theme,
        logo: logo ?? shared.logo,
        personal: own.theme !== null || logo !== null,
      };
    },
    /** Public: what the installation is called, its default until an administrator names it. */
    async name(): Promise<string> {
      return (await deps.store.readName()) ?? SITE_NAME_DEFAULT;
    },
    /**
     * Public: one image of the installation's logo or of a company's, or null when it has none. A company's is served
     * for as long as its record holds one, whatever the tree says of the unit now: the address is in pages already
     * drawn, and nothing in it is a person's.
     */
    async logo(variant: LogoVariant, company?: string): Promise<(LogoImage & { revision: number }) | null> {
      // A unit id never holds a NUL, which PostgreSQL would refuse to compare.
      if (company?.includes('\u0000')) return null;
      const record = await (company === undefined ? deps.store : deps.companies.of(company)).read();
      const image = variant === 'dark' ? record.logo?.dark : record.logo?.light;
      return image ? { ...image, revision: record.revision } : null;
    },
    /**
     * Public: the saved theme as a file again, or with none saved the template (`THEME_TEMPLATE`): Clew's own base colours
     * for the roles a contrast pair names, which is a valid theme file and the place to start writing one.
     */
    async themeFile(): Promise<Record<string, unknown>> {
      const { theme } = await deps.store.look();
      return themeFileOf(theme ?? THEME_TEMPLATE);
    },
    async adminRead(persona: AuthenticatedContext): Promise<AppearanceAdminView> {
      require(persona);
      return adminView(await deps.store.look());
    },
    /** The companies of the administrator's organisation, and what each has of its own. */
    async companies(persona: AuthenticatedContext): Promise<AppearanceCompany[]> {
      require(persona);
      const saved = new Map((await deps.companies.saved()).map(({ unitId, ...own }) => [unitId, own]));
      return (await deps.directory.companies(persona.organisationId)).map(company => ({
        ...company,
        ...(saved.get(company.unitId) ?? { theme: false, logo: false }),
      }));
    },
    async company(persona: AuthenticatedContext, unitId: string): Promise<CompanyAppearanceView> {
      const target = await companyTarget(persona, unitId);
      return target.view(await target.store.look());
    },
    /** The theme the company's people have as a file: its own, else the installation's, else the template. */
    async companyThemeFile(persona: AuthenticatedContext, unitId: string): Promise<Record<string, unknown>> {
      const { store } = await companyTarget(persona, unitId);
      return themeFileOf((await store.look()).theme ?? (await deps.store.look()).theme ?? THEME_TEMPLATE);
    },
    setCompanyTheme: async (persona: AuthenticatedContext, unitId: string, file: unknown) =>
      (await byFor(persona, unitId)).setTheme(file),
    clearCompanyTheme: async (persona: AuthenticatedContext, unitId: string) =>
      (await byFor(persona, unitId)).clearTheme(),
    setCompanyLogo: async (persona: AuthenticatedContext, unitId: string, input: AppearanceLogoInputType) =>
      (await byFor(persona, unitId)).setLogo(input),
    clearCompanyLogo: async (persona: AuthenticatedContext, unitId: string) =>
      (await byFor(persona, unitId)).clearLogo(),
    setName: (persona: AuthenticatedContext, name: string) => by(persona).setName(name),
    clearName: (persona: AuthenticatedContext) => by(persona).clearName(),
    setTheme: (persona: AuthenticatedContext, file: unknown) => by(persona).setTheme(file),
    clearTheme: (persona: AuthenticatedContext) => by(persona).clearTheme(),
    setLogo: (persona: AuthenticatedContext, input: AppearanceLogoInputType) => by(persona).setLogo(input),
    clearLogo: (persona: AuthenticatedContext) => by(persona).clearLogo(),
    /**
     * The same six changes for the operator at the command line (`scripts/appearance-set.ts`), who has the database
     * and no session: the same checks of the name, the file and the image, the same audit rows, with
     * `bootstrap:appearance` as the actor, as `bootstrap:connector` is for a connector registered from there (D23). No
     * route reaches this.
     */
    operator: installationChanges(
      () => undefined,
      async () => OPERATOR,
    ),
  };
}
export type AppearanceUsecases = ReturnType<typeof appearanceUsecases>;
