import type { BillingSource } from './records.mjs';
import type { DeclaredSetting, SettingsProblem } from './settings.mjs';
/** The gateway's address and client credentials as the environment states them; what it lacks is a setting (D167). */
export interface GatewayGiven {
  url?: string;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
}
export declare function gatewaySettings(given?: GatewayGiven): DeclaredSetting[];
export declare function overGateway(options: {
  given?: GatewayGiven;
  municipalityId?: string;
  category?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  timeoutMs?: number;
  /** How long the gateway may take to answer the token check made while Clew waits for the settings to be applied. */
  checkMs?: number;
}): {
  declared: DeclaredSetting[];
  source: BillingSource;
  apply(values: Record<string, string>): Promise<{ applied?: true; problems: SettingsProblem[] }>;
};
