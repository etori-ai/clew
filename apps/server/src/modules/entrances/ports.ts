import type { AreaFigure, AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import type { EntranceContactPerson, EntranceContactRole, EntranceDocument } from '@clew/contracts/entrances';

/**
 * The ports of the entrances module (D165, D25): the store of the documents, the catalogue of what connected systems
 * declare, answered for one person, and the reach of a thing over the people of an audience, answered as sums. The
 * module never imports the registry: `composition/entrances.ts` binds the catalogue and the reach to it, and the unit
 * tests to ones of their own.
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
  /**
   * Who keeps each entrance, by address name, and nothing of its documents: what tells whether a person keeps any, on
   * every session answer, without reading a draft.
   */
  editors(): Promise<Array<Pick<EntranceRecord, 'id' | 'slug' | 'editors'>>>;
  /**
   * Every entrance by address name with what a reader's list of entrances needs of its published document (its name,
   * line and audience), and nothing else of it: a document with its guidance pages may weigh up to two megabytes, and
   * the list is read wherever entrances are reached from. Null for one not published.
   */
  listing(): Promise<Array<{ id: string; slug: string; published: EntranceListed | null }>>;
  read(slug: string): Promise<EntranceRecord | undefined>;
  transaction<T>(fn: (tx: EntranceTx) => Promise<T>): Promise<T>;
}

/** What a reader's list of entrances reads of a published document. */
export type EntranceListed = Pick<EntranceDocument, 'name' | 'line' | 'audience'>;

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
 * The assistants the sources list for one person, and whether every source answered: one that failed or ran out of
 * time lists nothing, so an answer that is not `complete` may lack assistants the person has, and is not kept.
 */
export interface CatalogueAssistants {
  assistants: CatalogueAssistant[];
  complete: boolean;
}
/**
 * What connected systems declare, answered for one person by the same checks as everywhere else, so an entrance never
 * widens access and cannot be used to learn what exists (the system design, sections 4 and 7). `views`, `figures` and
 * `actions` are in memory; `figure` reads one connected system and `assistants` asks every source, within a budget.
 */
export interface EntranceCatalogue {
  /**
   * The governance read again (an administrator's switches and audiences), once before the reads of one answer, so
   * every card of it is resolved against the same, current state. Without it the reads are made as they stand.
   */
  refresh?(): Promise<void>;
  views(persona: AuthenticatedContext): Promise<CatalogueView[]>;
  figures(persona: AuthenticatedContext): Promise<CatalogueFigure[]>;
  /**
   * One area's figure for the person: the connector's answer as Hem draws it, null when it answered none, undefined
   * when the area's figure is not one the person may be shown.
   */
  figure(persona: AuthenticatedContext, connector: string, area: string): Promise<AreaFigure | null | undefined>;
  actions(persona: AuthenticatedContext): Promise<CatalogueAction[]>;
  assistants(persona: AuthenticatedContext): Promise<CatalogueAssistants>;
  /** The one rule for audiences (D160): by role, by any unit the person belongs to or leads, or by group. */
  inAudience(audience: ConnectorAudience, persona: AuthenticatedContext): boolean;
}
/** What a count asks about: a view, an action or a figure, by what an item of it points at. */
export type ReachTarget =
  { kind: 'view' | 'action'; capability: string } | { kind: 'figure'; connector: string; area: string };
/**
 * How many people Clew would offer a thing (D165 item 7; the system design, section 6): of the enabled people the
 * directory has pushed who are in an audience (the one rule for audiences, D160), how many there are and how many of
 * them each thing would be offered to, by the checks that resolve an item for a reader (the connector's audience and
 * state, the capability's switch and scope, an area's roles). It says who may be offered a thing, not who has access in
 * the source. Sums only: the answer names nobody, and nothing of who is kept, logged or audited. The use cases say a sum
 * only over an audience of at least `ENTRANCE_REACH_FLOOR` people.
 */
export interface EntranceReach {
  /** Of the people in `audience`, how many there are (`of`) and, for each target in order, how many it is offered to. */
  count(audience: ConnectorAudience, targets: readonly ReachTarget[]): Promise<{ of: number; counts: number[] }>;
  /**
   * Of the people in `audience`, how many there are (`of`) and, for each target in order, whether anybody is offered
   * it: `count` that stops at the first.
   */
  anyone(audience: ConnectorAudience, targets: readonly ReachTarget[]): Promise<{ of: number; anyone: boolean[] }>;
}
/** The names of units and provisioned groups, by id, for the audiences an editor reads. */
export interface EntranceNamesPort {
  names(ids: { units: readonly string[]; groups: readonly string[] }): Promise<{
    units: Record<string, string>;
    groups: Record<string, string>;
  }>;
}
/**
 * The directory as a contact block reads it (D165 item 9): who holds a role for one reader now, as the directory gives
 * a colleague to them (name, title, unit, photo, how to reach them), or undefined when nobody does. Asked when a page is
 * read; nothing of the answer is kept in the entrance.
 */
export interface EntranceDirectory {
  contact(persona: AuthenticatedContext, role: EntranceContactRole): Promise<EntranceContactPerson | undefined>;
}
/** A line in the server's log (D91): a message in English and ids, never a name or a line. */
export type EntranceLog = (message: string, ...details: unknown[]) => void;
export interface EntranceDeps {
  store: EntranceStore;
  catalogue: EntranceCatalogue;
  names?: EntranceNamesPort;
  /** The count under "Erbjuds" and an item that resolves for nobody; without it neither is said. */
  reach?: EntranceReach;
  /** Who holds a contact block's role for a reader; without it no contact person is drawn. */
  directory?: EntranceDirectory;
  clock: () => Date;
  ids: () => string;
  log?: EntranceLog;
}
