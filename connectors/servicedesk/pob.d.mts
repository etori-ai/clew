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
/** The case fields of an installation's POB that an order is written with. */
export interface PobOrderFields {
  /** The field that holds Clew's reference, which the case is found by again. */
  referenceField: string;
  /** The field that holds what the order is about. */
  descriptionField: string;
  /** The field that links the person who asked, by their customer record. */
  contactField?: string;
  /** The memo the full text goes in; without it the text follows the description. */
  memoType?: string;
  /** The case fields that say an order ends services: type, category, group. */
  end: Record<string, string>;
  /** The same for an order that moves services to another cost centre. */
  move: Record<string, string>;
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
  /** How an order to the desk is written as a case: without it no order can be sent. */
  order?: PobOrderFields;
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
  customers(
    customerIds: readonly string[],
  ): Promise<Map<string, { account?: string; inactive: boolean; organisation?: { id: string; name?: string } }>>;
  items(
    itemIds: readonly string[],
  ): Promise<Map<string, { kind?: string; article?: string; serial?: string; designation?: string; shared?: boolean }>>;
  unitServices(account: string): Promise<{ agreements: PobAgreement[]; complete: boolean }>;
  /** Whether an order can be sent: `order` was given. */
  orders: boolean;
  findOrder(reference: string): Promise<{ number: string } | undefined>;
  placeOrder(order: {
    kind: 'end' | 'move';
    reference: string;
    summary: string;
    text: string;
    requester?: string;
  }): Promise<{ number: string }>;
  check(): Promise<void>;
};
