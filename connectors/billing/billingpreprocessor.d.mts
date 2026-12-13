import { SourceUnavailable, type BillingSource } from './records.mjs';
export declare const ACCOUNT_PATTERN: RegExp;
/** The gateway answered the token call without a token; `reason` says why, `status` what it answered. */
export declare class NoToken extends SourceUnavailable {
  reason: 'credentials' | 'grant' | 'no-token' | 'status';
  status: number;
}
export declare function gatewayAddress(value: string): URL | undefined;
export declare function writable(record: Record<string, unknown>): Record<string, unknown>;
export declare function createBillingPreprocessor(options: {
  url?: string;
  tokenUrl?: string;
  clientId?: string;
  clientSecret?: string;
  municipalityId?: string;
  category?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  timeoutMs?: number;
  pageSize?: number;
  now?: () => number;
}): BillingSource & { check(): Promise<void> };
