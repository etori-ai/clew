export interface WorkbenchConfig {
  port: number;
  secret: string;
  clewUrl: string;
  runtime: { url: string; token: string };
  fileOrigin: string;
  directory: string;
  lifetimeMinutes: number;
  personItems: number;
  personBytes: number;
  totalBytes: number;
}
/** The configuration in the environment, or an error that names the variable at fault. */
export declare function configOf(env: Record<string, string | undefined>): WorkbenchConfig;
