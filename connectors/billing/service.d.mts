import type { createConnector } from './connector.mjs';
import type { DeclaredSetting, SettingsProblem } from './settings.mjs';
/** The connector, or the connector waiting for the settings an administrator gives in Clew (D167). */
export declare function createService(
  options: Parameters<typeof createConnector>[0] & {
    /** `declared` and `apply` of `overGateway` (gateway.mjs); left out, or with nothing declared, nothing is waited for. */
    settings?: {
      declared: DeclaredSetting[];
      apply(values: Record<string, string>): Promise<{ applied?: true; problems: SettingsProblem[] }>;
    };
  },
): { manifest: unknown; handle(request: Request): Promise<Response> };
