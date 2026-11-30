export declare class SourceUnavailable extends Error {}
export declare class Ambiguous extends Error {}
export declare const DEFAULT_FIELDS: Record<string, string>;
export declare const PERIODS: Record<number, string | undefined>;
export declare function amount(value: unknown): number | undefined;
export declare function fieldMap(overrides?: Record<string, string>): Record<string, string>;
export interface PobAgreement {
  id: string;
  service: string;
  type?: string;
  item?: string;
  price: number;
  period?: string;
  since: string;
  ends?: string;
  /** The id of the customer record the agreement is for, where it has one. */
  customer?: string;
  /** The name of the person on that customer record, as POB has it. */
  holder?: string;
}
export declare function createPobServices(options?: {
  url?: string;
  authorization?: string;
  fields?: Record<string, string>;
  accountDomain?: string;
  listLimit?: number;
  unitListLimit?: number;
  timeoutMs?: number;
  inFlight?: number;
  maxWaiting?: number;
  /** Log every call to POB: its path, how many rows and how long. */
  trace?: boolean;
  insecureHosts?: string[];
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  today?: () => string;
  /** One line for the operator when POB does not answer or refuses: never a value of a record. */
  log?: (message: string) => void;
}): {
  person(account: string): Promise<{ status: 'one'; id: string } | { status: 'none' }>;
  services(customerId: string): Promise<{ agreements: PobAgreement[]; complete: boolean }>;
  people(
    accounts: readonly string[],
  ): Promise<Map<string, { status: 'one'; id: string } | { status: 'none' } | { status: 'ambiguous' }>>;
  servicesOf(customerIds: readonly string[]): Promise<Map<string, { agreements: PobAgreement[]; complete: boolean }>>;
  customers(customerIds: readonly string[]): Promise<Map<string, { account?: string; inactive: boolean }>>;
  items(
    itemIds: readonly string[],
  ): Promise<Map<string, { kind?: string; article?: string; serial?: string; designation?: string; shared?: boolean }>>;
  unitServices(account: string): Promise<{ agreements: PobAgreement[]; complete: boolean }>;
  check(): Promise<void>;
};
