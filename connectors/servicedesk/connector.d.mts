import type { FixtureState } from './state.mjs';

export declare const manifest: unknown;
export declare const FAULTS: readonly string[];
export declare const ADVANCES: readonly ['active', 'waiting-on-me', 'closed'];
export declare function createConnector(options?: {
  jwks?: object | (() => Promise<object>);
  secret?: string;
  clewUrl?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  state?: FixtureState;
  clock?: () => Date;
  fault?: string;
  /** Opens `POST /fixture/requests/<number>`, the fixture's own route that moves a request forward. */
  fixtureKey?: string;
  fresh?: boolean;
  /** The source port (desk.mjs); the fixture over `state` by default. */
  desk?: object;
  /** Turns on the check of the person's own token (D151 item 3): the identity provider it must come from. */
  identity?: {
    issuer?: string;
    jwksUrl?: string;
    jwks?: object | (() => Promise<object>);
    insecureHosts?: string[];
    fetch?: typeof fetch;
  };
  /** The audience the person's token must be bound to; `servicedesk` when left out. */
  audience?: string;
  /** The claim that carries the directory account; `preferred_username` when left out. */
  accountClaim?: string;
  /**
   * One line per capability call: the capability, how many keys, the outcome and the time. With `identity`, also the
   * account the identity provider vouched for and, for one case, its id: the desk's own log shows only one account.
   */
  log?: (line: Record<string, unknown>) => void;
  /** How long a page about several units waits for their cost centres before it says which are still read. */
  budgetMs?: number;
  /** How long an order is waited for before it is answered as not known yet; its cases go on being made. */
  orderAnswerMs?: number;
  /**
   * The verifier of a connector built before (`createVerifier` in verification.mjs), kept when the connector is built
   * again because its settings changed (D167), so an assertion taken once stays taken. One of its own when left out.
   */
  verifier?: object;
}): { manifest: unknown; handle(request: Request): Promise<Response>; close(): void };
