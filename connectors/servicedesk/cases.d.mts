export type Relation = 'assigned' | 'group' | 'reported';
export type StatusKind = 'new' | 'open' | 'waiting-reporter' | 'waiting-other' | 'closed';
export interface SourceCase {
  id: string;
  number: string;
  caseType: string;
  type: string;
  status: string;
  statusLabel: string;
  closed: boolean;
  since: string;
  category?: string;
  handlerId?: string;
  groupId?: string;
  group?: string;
  customerId?: string;
  title?: string;
  suspendedTo?: string;
  /** When the case was reported, where the source says it. */
  created?: string;
}
export type Match = { status: 'none' } | { status: 'ambiguous' } | { status: 'one'; id: string; groups?: string[] };
export interface Found {
  handler: Match;
  customer: Match;
}
export interface Person {
  handler?: { id: string; groups: string[] };
  customer?: { id: string };
}
export interface Memo {
  text: string;
  extension?: string;
}
export interface Fault {
  customerId: string;
  title: string;
  description: string;
  caseType: string;
  category?: string;
  groupId?: string;
  /** The memo the person's own text is written as: the one it is read from again. */
  memoType?: string;
  /** The desk's id of the place and of the computer, where the port writes them (`faultLinks`). */
  placeId?: string;
  computerId?: string;
}
/** The case port: POB's API adapter answers it (pob.mjs `cases`), and a made-up POB in the tests. */
export interface CaseSource {
  person(account: string): Promise<Found>;
  list(person: Person, relation: Relation, caseTypes: string[]): Promise<{ cases: unknown[]; complete: boolean }>;
  one(id: string): Promise<unknown>;
  memo(id: string, type: string): Promise<Memo | null>;
  create?(fault: Fault, operationId?: string): Promise<unknown>;
  /** Adds one entry to a case's memo of that type; with it, and `comments`, a person may comment. */
  addToMemo?(id: string, memoType: string, note: string): Promise<void>;
  /** Whether `create` writes a reference to the place and to the computer. */
  faultLinks?: { place: boolean; computer: boolean };
}
/** How an installation's cases are read: the settings `pobDesk` takes as `cases`. */
export interface CaseSettings {
  /** The case port; POB's API when left out. */
  source?: CaseSource;
  /** What each status of the desk means. */
  statusKinds?: Record<string, StatusKind>;
  /** The case types Clew may read: a case of another type is not listed and not found. */
  caseTypes?: string[];
  /** The one memo type that is the reporter's own text. */
  problemMemo?: string;
  /** An address with `{id}` or `{number}` in it, for the link out. */
  caseLink?: string;
  /** What a reported fault becomes; with it, and a port that can create, the fault report is on. */
  fault?: { caseType: string; typeLabel?: string; category?: string; groupId?: string };
  /** Whether a person may comment on a case they reported; with a port that can add to a memo, it is on. */
  comments?: boolean;
}
export declare const RELATIONS: Relation[];
export declare const STATUS_KINDS: StatusKind[];
export declare function toSourceCase(raw: unknown): SourceCase | null;
export declare function resolved(found: Found): Person;
export declare function holds(errand: SourceCase, person: Person, relation: Relation): boolean;
export declare function relationOf(errand: SourceCase, person: Person): Relation | undefined;
export declare function plainText(memo: Memo | null | undefined): string | undefined;
export declare function memoEntries(memo: Memo | null | undefined): string[];
export declare function commentMark(reference: string): string;
export declare function commentText(options: {
  name: string;
  at: Date;
  text: string;
  mark?: string;
  timeZone?: string;
}): string;
export declare function readMemo(memo: Memo | null | undefined): {
  description: string;
  comments: { text: string; mark?: string }[];
};
export declare function caseDesk(options: CaseSettings & { cases: CaseSource; now?: () => number }): object;
