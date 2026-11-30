export declare function readConfig(env?: Record<string, string | undefined>): {
  source: 'fixture' | 'pob';
  identity?: { issuer: string; jwksUrl: string; insecureHosts: string[] };
  audience: string;
  accountClaim: string;
  /** A unit's id to the responsibility numbers of its cost centres. */
  unitAccounts?: Record<string, string[]>;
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
  };
};
