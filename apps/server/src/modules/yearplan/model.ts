import type { YearPlanLink, YearPlanTime } from '@clew/contracts';

/**
 * The ports of the year plan (D168), an owned domain of Clew's: the entries an administrator writes for what recurs
 * over the organisation's year. Everything a use case writes happens inside one `YearPlanStore` transaction together
 * with its audit row. `adapters/postgres.ts` runs in the server, `adapters/memory.ts` in the unit tests, both held to
 * `tests/year-plan-store-contract.ts`. The organisation's units come in through `YearPlanDirectory`, so the module
 * imports neither the people module nor the directory's tables.
 *
 * Every instant is an ISO string handed in by the use case from `clock`, and every id comes from `ids`. An entry is
 * template text an administrator wrote: it names nobody and nothing about a person is stored, so no person's erasure
 * touches the table. Who wrote an entry is in the audit trail alone.
 */

/** One entry of an organisation's year plan. `unitId` is null for every manager; `text` and `link` are null for none. */
export interface EntryRecord {
  id: string;
  organisationId: string;
  /** 1 when written, one more for every change: what a change names, so two administrators never overwrite each other. */
  revision: number;
  title: string;
  text: string | null;
  link: YearPlanLink | null;
  time: YearPlanTime;
  showDaysBefore: number;
  unitId: string | null;
  /** The entry asks the manager to do something: Hem lifts it while it is on. */
  focus: boolean;
  createdAt: string;
  updatedAt: string;
}
/** One audit row, written in the same transaction as the change. Metadata only: ids, days and counts, never a title. */
export interface YearPlanAudit {
  actor: string;
  action: string;
  subject: string;
  details?: Record<string, unknown>;
}
export interface YearPlanTx {
  /** Serialises the changes of one organisation's year plan: the first call in a transaction waits for any other. */
  lock(organisationId: string): Promise<void>;
  /** The organisation's entries, by when they were written and then by id. */
  entries(organisationId: string): Promise<EntryRecord[]>;
  /** One entry of the organisation; undefined for an unknown id and for another organisation's. */
  entry(organisationId: string, id: string): Promise<EntryRecord | undefined>;
  insert(entry: EntryRecord): Promise<void>;
  /** Replace what an entry says: everything but its id, its organisation and when it was written. */
  update(entry: EntryRecord): Promise<void>;
  remove(organisationId: string, id: string): Promise<void>;
  audit(entry: YearPlanAudit): Promise<void>;
}
export interface YearPlanStore {
  /** The organisation's entries, by when they were written and then by id. */
  entries(organisationId: string): Promise<EntryRecord[]>;
  transaction<T>(fn: (tx: YearPlanTx) => Promise<T>): Promise<T>;
}

/** A unit of the organisation's tree as the year plan reads it: its id, its name and the unit above it. */
export interface UnitNode {
  id: string;
  label: string;
  parentId: string | null;
}
/**
 * The directory as the year plan reads it (D68), as provisioned and never stored by this module:
 * `adapters/postgres.ts` over Clew's directory tables, `adapters/memory.ts` in the unit tests.
 */
export interface YearPlanDirectory {
  /** Every unit of the organisation. */
  units(organisationId: string): Promise<UnitNode[]>;
}
/** A line in the server's log (D91): a message in English and counts, never a title. */
export type YearPlanLog = (message: string, ...details: unknown[]) => void;
export interface YearPlanDeps {
  store: YearPlanStore;
  directory: YearPlanDirectory;
  clock: () => Date;
  ids: () => string;
  log?: YearPlanLog;
}
