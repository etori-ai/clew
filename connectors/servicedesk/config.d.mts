export declare function readConfig(env?: Record<string, string | undefined>): {
  source: 'fixture' | 'pob';
  identity?: { issuer: string; jwksUrl: string; insecureHosts: string[] };
  audience: string;
  accountClaim: string;
  /** A unit's id to the responsibility numbers of its cost centres. */
  unitAccounts?: Record<string, string[]>;
  /** A unit's id to the numbers of the organisations POB has its people in. */
  unitOrganisations?: Record<string, string[]>;
  pob?: {
    url: string;
    authorization: string;
    fields: Record<string, string>;
    accountDomain?: string;
    listLimit: number;
    unitListLimit: number;
    timeoutMs: number;
    inFlight: number;
    trace: boolean;
    insecureHosts: string[];
    /** Whether orders to the desk are offered: not at all, walked without sending, or sent. */
    orders: 'off' | 'dry' | 'send';
    order?: import('./pob.mjs').PobOrderFields;
  };
};
