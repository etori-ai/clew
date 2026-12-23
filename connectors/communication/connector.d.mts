import type { FixtureState } from './state.mjs';

export declare const manifest: unknown;
export declare const FAULTS: readonly string[];
export declare function createConnector(options?: {
  jwks?: object | (() => Promise<object>);
  secret?: string;
  clewUrl?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  state?: FixtureState;
  clock?: () => Date;
  fault?: string;
  unitMap?: Record<string, string>;
  personMap?: Record<string, string>;
  fresh?: boolean;
  /** The clock a tool run's 15 minutes are measured by, in milliseconds; `Date.now` by default. */
  toolClock?: () => number;
  /** How long the summary tool takes to answer, in milliseconds; 8000 by default, so a person sees its steps. */
  summaryMs?: number;
}): { manifest: unknown; handle(request: Request): Promise<Response>; sweep(): void; close(): void };
