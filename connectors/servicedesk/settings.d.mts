export declare const SETTINGS_ROUTE: '/clew/settings';
export declare const REVISION_HEADER: 'x-clew-settings-revision';
export interface DeclaredSetting {
  key: string;
  kind: 'text' | 'url' | 'secret';
  label: string;
  description?: string;
  required?: boolean;
  belongsTo?: string;
}
export interface SettingsProblem {
  key?: string;
  message: string;
}
interface Handler {
  handle(request: Request): Promise<Response>;
  close?(): void;
}
/** The connector that answers with the values, with what could not be checked; or why the values are refused. */
type Applied = { connector: Handler; problems?: SettingsProblem[] } | { problems: SettingsProblem[] };
/**
 * A connector that waits for the settings Clew hands it (D167): serves the manifest with `settings`, takes them on
 * `POST /clew/settings` from the installation's assertion alone, and answers 428 to a call that names another revision
 * than the one applied, or any call before one is.
 */
export declare function withSettings(options: {
  secret?: string;
  /** The connector's verifier (verification.mjs); `verify.settings` is what the settings route asks. */
  verify: { settings(token: string, key: string | null | undefined, request: Request): Promise<boolean> };
  declared: DeclaredSetting[];
  manifest: object;
  apply(values: Record<string, string>): Applied | Promise<Applied>;
  source?: string;
  log?: (message: string) => void;
}): { manifest: unknown; revision(): string | undefined; handle(request: Request): Promise<Response>; close(): void };
