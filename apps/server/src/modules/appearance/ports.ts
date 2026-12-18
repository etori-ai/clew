import type { InstallationTheme, LogoMediaType } from '@clew/contracts';

/** One stored image of the logo: what the browser is served, byte for byte. */
export interface LogoImage {
  mediaType: LogoMediaType;
  bytes: Uint8Array;
}
export interface StoredLogo {
  alt: string;
  light: LogoImage;
  dark: LogoImage | null;
}
/**
 * The installation's appearance as stored (D98): one record for the whole installation. An installation nobody has
 * configured has no row and reads as revision 0 with no name, no theme and no logo: Clew, in Astryx Neutral.
 */
export interface AppearanceRecord {
  revision: number;
  /** The name an administrator gave the installation, or null for none (`SITE_NAME_DEFAULT`). */
  name: string | null;
  theme: InstallationTheme | null;
  logo: StoredLogo | null;
  updatedAt: string | null;
  updatedBy: string | null;
}
/** A record without its images: what a page is drawn from, and whether the logo has a variant for dark ground. */
export interface AppearanceLook extends Omit<AppearanceRecord, 'logo'> {
  logo: { alt: string; dark: boolean } | null;
}
export interface AppearanceAuditEntry {
  actor: string;
  action: string;
  subject: string;
  details: Record<string, unknown>;
}
export interface AppearanceTx {
  /** The record, held for the rest of the transaction so two saves run one after the other and a revision is never reused. */
  read(): Promise<AppearanceRecord>;
  write(record: AppearanceRecord): Promise<void>;
  audit(entry: AppearanceAuditEntry): Promise<void>;
}
export interface AppearanceStore {
  read(): Promise<AppearanceRecord>;
  /** The record without the logos' bytes: what every page load asks, where `read` is for serving an image. */
  look(): Promise<AppearanceLook>;
  /** The saved name alone, or null for none: what the header asks on every read, without the logos' bytes. */
  readName(): Promise<string | null>;
  transaction<T>(fn: (tx: AppearanceTx) => Promise<T>): Promise<T>;
}
/**
 * What companies have of their own: a record each, in the installation's shape with no name. A company nobody has given
 * anything reads as `EMPTY_APPEARANCE`, as an installation nobody has configured does.
 */
export interface CompanyAppearances {
  of(unitId: string): AppearanceStore;
  /** The companies that have a theme or a logo of their own, and which of the two, without reading an image. */
  saved(): Promise<Array<{ unitId: string; theme: boolean; logo: boolean }>>;
}
/** The companies of an organisation, the roots of its unit tree (D99). Bound to the people module by the composition. */
export interface CompanyDirectory {
  companies(organisationId: string): Promise<Array<{ unitId: string; unitLabel: string }>>;
  /** The company a unit stands under, the unit itself when it is one, or null when the tree does not say. */
  companyOf(organisationId: string, unitId: string): Promise<string | null>;
}
export const EMPTY_APPEARANCE: AppearanceRecord = {
  revision: 0,
  name: null,
  theme: null,
  logo: null,
  updatedAt: null,
  updatedBy: null,
};
