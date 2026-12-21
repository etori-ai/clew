export declare class SourceUnavailable extends Error {}
/** POB was reached and does not take the credential (401 or 403). */
export declare class CredentialRefused extends SourceUnavailable {}
/** A write was sent and POB did not say what became of it: the record may have been made. */
export declare class OutcomeUnknown extends SourceUnavailable {}
export declare class Ambiguous extends Error {}
export declare const DEFAULT_FIELDS: Record<string, string>;
export declare const PERIODS: Record<number, string | undefined>;
export declare function amount(value: unknown): number | undefined;
export declare function fieldMap(overrides?: Record<string, string>): Record<string, string>;
/** An instant from what POB wrote: with a zone as it stands, without one in `timeZone`. */
export declare function instantIn(value: unknown, timeZone: string): string | undefined;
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
  /** The case's reference to the item the agreement is for, written by the item's id. */
  itemField?: string;
  /** The case's reference to the place the equipment is fetched from, written by the place's id. */
  placeField?: string;
  /** The case fields that say an order ends a service: type, category, group, priority. */
  end: Record<string, string>;
  /** The same for an order that moves a service to another cost centre. */
  move: Record<string, string>;
}
export interface PobFaultFields {
  /** The installation's further case fields with their values: a priority, an urgency. */
  fields?: Record<string, string>;
  /** The field that holds Clew's reference, which a repeated create finds the case by. */
  referenceField?: string;
  /** The case's reference to a place, written by the place's id. */
  placeField?: string;
  /** The case's reference to an item, written by the item's id. */
  computerField?: string;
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
  /** How a reported fault is written as a case: without it no fault can be filed. */
  fault?: PobFaultFields;
  /** The most cases one question about a person's cases may answer with. */
  caseLimit?: number;
  /** What a person reads for a status value of a case. */
  statusLabels?: Record<string, string>;
  /** What a person reads for a case type, by the type's id, where the installation has a word of its own. */
  typeLabels?: Record<string, string>;
  /** The zone POB writes a time without a zone in. */
  timeZone?: string;
  fetch?: (input: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  today?: () => string;
  /** One line for the operator when POB does not answer or refuses: never a value of a record. */
  log?: (message: string) => void;
}): {
  /** The case port (cases.mjs), and which configured case fields POB's own description of a case lacks. */
  cases: import('./cases.mjs').CaseSource & { missingFields(): Promise<string[]> };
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
  /** Runs `read` with every call to POB it makes waiting behind the calls a person is waiting for. */
  background<T>(read: () => T): T;
  /** Whether an order can be sent: `order` was given. */
  orders: boolean;
  /** Whether an order's case refers to the item it is about and to the place it is fetched from. */
  orderLinks: { item: boolean; place: boolean };
  findOrder(reference: string): Promise<{ number: string } | undefined>;
  /** The cases filed under the references that begin as given, in the order of their numbers. */
  findOrders(prefix: string): Promise<Array<{ number: string; reference: string }>>;
  placeOrder(order: {
    kind: 'end' | 'move';
    reference: string;
    summary: string;
    text: string;
    requester?: string;
    itemId?: string;
    placeId?: string;
  }): Promise<{ number: string }>;
  places(): Promise<{
    places: Array<{
      id: string;
      name: string;
      numbered: boolean;
      description?: string;
      street?: string;
      town?: string;
    }>;
    complete: boolean;
  }>;
  check(): Promise<void>;
};
