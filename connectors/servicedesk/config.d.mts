export declare function readConfig(env?: Record<string, string | undefined>): {
  source: 'fixture' | 'pob';
  identity?: { issuer: string; jwksUrl: string; insecureHosts: string[] };
  audience: string;
  accountClaim: string;
  /** A unit's id to the responsibility numbers of its cost centres. */
  unitAccounts?: Record<string, string[]>;
  /** A unit's id to the numbers of the organisations POB has its people in. */
  unitOrganisations?: Record<string, string[]>;
  /** How cases are read, where the installation says which case types Clew may read (`POB_CASE_TYPES`). */
  cases?: {
    statusKinds: Record<string, import('./cases.mjs').StatusKind>;
    caseTypes: string[];
    problemMemo: string;
    caseLink?: string;
    /** What a reported fault becomes at the desk, where the fault report is switched on (`POB_FAULT_TYPE`). */
    fault?: { caseType: string; typeLabel?: string; category?: string; groupId?: string };
    /** Whether a person may comment on a case they reported (`POB_COMMENTS`). */
    comments?: true;
  };
  /** Whether the place of a fault report is searched among POB's places (`POB_PLACES`). */
  places?: true;
  /** Whether the configured case fields are checked against POB's own description at start. */
  caseCheck?: 'strict' | 'warn' | 'off';
  pob?: {
    /** POB's address, when the environment gives it; else the setting `pob.url` is declared (D167). */
    url?: string;
    /** The credential, when the environment gives it; else the setting `pob.key` is declared (D167). */
    authorization?: string;
    /** What is left for an administrator to fill in on Clew's page (D167); empty when the environment gives both. */
    settings: Array<{
      key: string;
      kind: 'text' | 'url' | 'secret';
      label: string;
      description?: string;
      required?: boolean;
      belongsTo?: string;
    }>;
    fields: Record<string, string>;
    accountDomain?: string;
    listLimit: number;
    unitListLimit: number;
    caseLimit: number;
    statusLabels: Record<string, string>;
    typeLabels: Record<string, string>;
    timeZone: string;
    timeoutMs: number;
    inFlight: number;
    trace: boolean;
    insecureHosts: string[];
    /** Whether orders to the desk are offered: not at all, walked without sending, or sent. */
    orders: 'off' | 'dry' | 'send';
    order?: import('./pob.mjs').PobOrderFields;
    /** How a reported fault is written as a case, where the fault report is switched on. */
    fault?: import('./pob.mjs').PobFaultFields;
  };
};
/** POB's address as an administrator gave it (D167), without a trailing slash, or undefined when it cannot be one. */
export declare function pobAddress(value: string, insecureHosts: string[]): string | undefined;
