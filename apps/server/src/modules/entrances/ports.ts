import type { AreaFigure, AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import type { EntranceDocument } from '@clew/contracts/entrances';

/**
 * The ports of the entrances module (D165, D25): the store of the documents, and the catalogue of what connected
 * systems declare, answered for one person. The module never imports the registry: `composition/entrances.ts` binds the
 * catalogue to it, and the unit tests to a catalogue of their own.
 */

/**
 * One entrance as stored: its address name, the draft and the published document, a revision of each, and who keeps
 * it. Nothing about a person (D165 item 9): editors are an audience of units, groups and roles, and no name of who
 * changed what is kept beside the audit rows.
 */
export interface EntranceRecord {
  id: string;
  /** The address name, `/entrances/<slug>`, unique. Set when the entrance is made. */
  slug: string;
  draft: EntranceDocument;
  /** Rises with every change of the draft; 1 when the entrance is made. */
  draftRevision: number;
  published: EntranceDocument | null;
  /** The draft revision that was published, or null while nothing is: the draft differs from it unless the two match. */
  publishedRevision: number | null;
  editors: ConnectorAudience;
  /** Publishing is kept to those who hold `admin.entrances` (D165 item 6). */
  publishKept: boolean;
  createdAt: string;
  updatedAt: string;
  publishedAt: string | null;
}
/** One audit row, written in the transaction of the change: ids, revisions, kinds and references, never a text. */
export interface EntranceAuditEntry {
  actor: string;
  action: string;
  subject: string;
  details: Record<string, unknown>;
}
export interface EntranceTx {
  /** The entrance by its address name, held for the rest of the transaction, so two changes of it run one after the other. */
  read(slug: string): Promise<EntranceRecord | undefined>;
  /** A new entrance; false, and nothing written, when its address name is taken. */
  insert(record: EntranceRecord): Promise<boolean>;
  /** The entrance with this record's id, replaced. */
  write(record: EntranceRecord): Promise<void>;
  remove(id: string): Promise<void>;
  audit(entry: EntranceAuditEntry): Promise<void>;
}
export interface EntranceStore {
  /** Every entrance, by address name. Tens of them, so an audience is tested by reading them (the system design, section 5). */
  list(): Promise<EntranceRecord[]>;
  read(slug: string): Promise<EntranceRecord | undefined>;
  transaction<T>(fn: (tx: EntranceTx) => Promise<T>): Promise<T>;
}

/** A read with a view that opens without input, which the person may call: what a view item points at. */
export interface CatalogueView {
  capability: string;
  /** The view's row in the menu, or the read's title. */
  name: string;
  description?: string;
  connector: string;
  source: string;
  /** Clew's own page for the read's rows, where it has one (`ViewEntry.page`). */
  page?: string;
}
/** An area's figure the person may be shown: what a figure item points at. */
export interface CatalogueFigure {
  connector: string;
  area: string;
  /** The area's title. */
  name: string;
  source: string;
}
/** A propose or an execute that stands by itself, which the person may start. */
export interface CatalogueAction {
  capability: string;
  name: string;
  description?: string;
  connector: string;
  source: string;
}
/** Another system's assistant the person may ask, `<connector>:<ref>`. */
export interface CatalogueAssistant {
  id: string;
  name: string;
  description?: string;
  connector: string;
  source: string;
}
/**
 * What connected systems declare, answered for one person by the same checks as everywhere else, so an entrance never
 * widens access and cannot be used to learn what exists (the system design, sections 4 and 7). `views`, `figures` and
 * `actions` are in memory; `figure` reads one connected system and `assistants` asks every source, within a budget.
 */
export interface EntranceCatalogue {
  views(persona: AuthenticatedContext): Promise<CatalogueView[]>;
  figures(persona: AuthenticatedContext): Promise<CatalogueFigure[]>;
  /**
   * One area's figure for the person: the connector's answer as Hem draws it, null when it answered none, undefined
   * when the area's figure is not one the person may be shown.
   */
  figure(persona: AuthenticatedContext, connector: string, area: string): Promise<AreaFigure | null | undefined>;
  actions(persona: AuthenticatedContext): Promise<CatalogueAction[]>;
  assistants(persona: AuthenticatedContext): Promise<CatalogueAssistant[]>;
  /** The one rule for audiences (D160): by role, by any unit the person belongs to or leads, or by group. */
  inAudience(audience: ConnectorAudience, persona: AuthenticatedContext): boolean;
}
/** The names of units and provisioned groups, by id, for the audiences an editor reads. */
export interface EntranceNamesPort {
  names(ids: { units: readonly string[]; groups: readonly string[] }): Promise<{
    units: Record<string, string>;
    groups: Record<string, string>;
  }>;
}
/** A line in the server's log (D91): a message in English and ids, never a name or a line. */
export type EntranceLog = (message: string, ...details: unknown[]) => void;
export interface EntranceDeps {
  store: EntranceStore;
  catalogue: EntranceCatalogue;
  names?: EntranceNamesPort;
  clock: () => Date;
  ids: () => string;
  log?: EntranceLog;
}
