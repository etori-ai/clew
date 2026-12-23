import type { AreaFigure, AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import type {
  EntranceContactPerson,
  EntranceContactRole,
  EntranceDocument,
  EntranceItemKind,
  EntrancePage,
  EntranceView,
} from '@clew/contracts/entrances';

/**
 * The ports of the entrances module (D178, D25): the store of the documents, the catalogue of what connected systems
 * declare, answered for one person, and the reach of a thing over the people of an audience, answered as sums. The
 * module never imports the registry: `composition/entrances.ts` binds the catalogue and the reach to it, and the unit
 * tests to ones of their own.
 */

/**
 * One entrance as stored: its address name, the draft and the published document, a revision of each, and who keeps
 * it. Nothing about a person (D178 item 9): editors are an audience of units, groups and roles, and no name of who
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
  /** Publishing is kept to those who hold `admin.entrances` (D178 item 6). */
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
/**
 * A star a person keeps on one thing of an entrance ("Mina verktyg"): the entrance, by id, and the thing's reference in
 * it (`entranceItemRef`), and nothing of the thing, which is resolved for the person whenever their stars are read. It
 * goes when an operator erases the person (`EntranceTx.eraseStars`), when the person's row is removed from the
 * installation, and when the entrance is removed.
 */
export interface EntranceStar {
  /** The person's id (`auth_person`). */
  person: string;
  /** The entrance's id. */
  entrance: string;
  ref: string;
  starredAt: string;
}
/** A star as it is read: with the address name of its entrance. */
export interface EntranceStarRead extends EntranceStar {
  slug: string;
}
export interface EntranceTx {
  /** The entrance by its address name, held for the rest of the transaction, so two changes of it run one after the other. */
  read(slug: string): Promise<EntranceRecord | undefined>;
  /** A new entrance; false, and nothing written, when its address name is taken. */
  insert(record: EntranceRecord): Promise<boolean>;
  /** The entrance with this record's id, replaced. */
  write(record: EntranceRecord): Promise<void>;
  /** The entrance gone, and every star on it. */
  remove(id: string): Promise<void>;
  /**
   * The person's stars, every entrance, in the order starred, held for the rest of the transaction: two changes of one
   * person's stars run one after the other, so the most a person keeps is never passed.
   */
  stars(person: string): Promise<EntranceStarRead[]>;
  /** The published outlines of those of these entrances that are published, by id: what a person's stars count by. */
  outlines(ids: readonly string[]): Promise<PublishedOutline[]>;
  /**
   * The entrance by id, held against its removal for the rest of the transaction, so a star added to it cannot be left
   * without its entrance; false when it is gone.
   */
  hold(entrance: string): Promise<boolean>;
  /** A star added after the person's others; false, and nothing written, when it is there already. */
  star(star: EntranceStar): Promise<boolean>;
  /** A star taken away; false when it was not there. */
  unstar(person: string, entrance: string, ref: string): Promise<boolean>;
  /**
   * Whether the person is active, held until the erasure commits (as every module's erasure holds it); undefined for an
   * id the installation does not hold.
   */
  lockPersonForErasure(person: string): Promise<boolean | undefined>;
  /** Every star of the person taken away, every entrance counted: how many there were. */
  eraseStars(person: string): Promise<number>;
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
   * Every entrance by address name with what a reader's list of entrances and the overview need of it: of its published
   * document its name, line and audience, and who keeps it, and nothing else, in one read: a document with its guidance
   * pages may weigh up to two megabytes, and the list is read wherever entrances are reached from. Null for one not
   * published.
   */
  listing(): Promise<
    Array<{
      id: string;
      slug: string;
      editors: ConnectorAudience;
      published: (EntranceListed & { revision: number }) | null;
    }>
  >;
  /**
   * The entrance a reader reads, by address name: its id, the published document and its revision, and nothing of the
   * draft. Undefined when nobody made it or nothing of it is published.
   */
  published(slug: string): Promise<PublishedEntrance | undefined>;
  /**
   * Every entrance as Administration › Ingångar lists it, by address name: who keeps it, its revisions and times, and of
   * its draft only the name, the line, the audiences and the kinds of its views' items, read in the database and not as
   * the documents, which may weigh two megabytes each.
   */
  summaries(): Promise<EntranceSummary[]>;
  read(slug: string): Promise<EntranceRecord | undefined>;
  /**
   * The person's stars in the order starred, each with its entrance's address name, at most `limit` of them, the first
   * starred: what Start and an entrance's page read, never more than a person may keep.
   */
  stars(person: string, limit: number): Promise<EntranceStarRead[]>;
  /**
   * The published outline of each of these entrances that is published, by id, in one read: what Start resolves stars
   * against, without the documents' guidance pages.
   */
  outlines(ids: readonly string[]): Promise<PublishedOutline[]>;
  /** One entrance's published outline, by address name: what a figure's value is read by. Undefined when unpublished. */
  outline(slug: string): Promise<PublishedOutline | undefined>;
  transaction<T>(fn: (tx: EntranceTx) => Promise<T>): Promise<T>;
}
/**
 * Of a published document, what resolves a placed thing and who may read it, read without the rest: its audience and
 * who keeps the entrance, its views with their items, and its guidance pages by key, address name and title, without their blocks (a document's
 * pages may weigh two megabytes). With the revision it was read at, which whether the document fits the contract is
 * known by.
 */
export interface PublishedOutline {
  id: string;
  slug: string;
  revision: number;
  /** The published entrance's name. */
  name: string;
  audience: ConnectorAudience;
  /** Who keeps it: they read its published page whatever its audience. */
  editors: ConnectorAudience;
  views: EntranceView[];
  pages: Array<Pick<EntrancePage, 'key' | 'slug' | 'title'>>;
}

/** What a reader's list of entrances reads of a published document. */
export type EntranceListed = Pick<EntranceDocument, 'name' | 'line' | 'audience'>;
/** A published entrance as a reader reads it. */
export interface PublishedEntrance {
  id: string;
  slug: string;
  /** The draft revision that was published: a published document at a revision never changes. */
  revision: number;
  document: EntranceDocument;
  /** Who keeps it: what tells a reader's page whether they may change it ("Redigera"). */
  editors: ConnectorAudience;
}
/** One entrance as its administration lists it, without its documents. */
export interface EntranceSummary extends Pick<
  EntranceRecord,
  'id' | 'slug' | 'editors' | 'publishKept' | 'draftRevision' | 'publishedRevision' | 'updatedAt' | 'publishedAt'
> {
  name: string;
  line?: string;
  audience: ConnectorAudience;
  /** The draft's views in order, by name and whom each opens first for. */
  views: Array<{ name: string; opensFirstFor: ConnectorAudience }>;
  /** The kind of every item of the draft's views, in no order. */
  kinds: EntranceItemKind[];
}
/** A node of a parsed Markdown text (mdast), as much of it as the rule reads. */
export interface MarkdownNode {
  type: string;
  children?: readonly MarkdownNode[];
  /** A link's, an autolink's or a definition's address, decoded: character references and escapes resolved. */
  url?: string;
  /** A heading's level. */
  depth?: number;
  /** A list item's box, with GitHub's task lists: true or false for a task, null or absent for none. */
  checked?: boolean | null;
}
/**
 * What a document must be, checked by code made for it: whether a value fits the document's contract, by a validator
 * compiled from `EntranceDocumentSchema` once, and a Markdown text parsed as CommonMark with GitHub's extensions to the
 * tree the module's rule judges (`markdownProblem` in the domain). Pure computation, no I/O: the server and the tests
 * bind the same adapter (`adapters/checks.ts`).
 */
export interface EntranceChecks {
  fits(document: unknown): document is EntranceDocument;
  parse(markdown: string): MarkdownNode;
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
 * The assistants the sources list for one person, and whether every source answered: one that failed or ran out of
 * time lists nothing, so an answer that is not `complete` may lack assistants the person has, and is not kept.
 */
export interface CatalogueAssistants {
  assistants: CatalogueAssistant[];
  complete: boolean;
  /**
   * The systems that did not answer, each by its connector and its label: only ones the person may have assistants
   * from (D23), so naming one tells them nothing they may not know. Empty or left out when every source answered.
   */
  silent?: CatalogueSilentSource[];
}
/** A connected system that was asked for the person and did not answer: it failed, answered out of shape or ran out of time. */
export interface CatalogueSilentSource {
  connector: string;
  source: string;
}
/**
 * A tool the person may run, `<connector>:<ref>` (D179): what its source's listing or its declaration says of it now,
 * read as the person. `personal` only where it came from the listing: a declaration does not say it.
 */
export interface CatalogueTool {
  id: string;
  connector: string;
  /** The tool's `ref` in its source. */
  tool: string;
  name: string;
  description?: string;
  model: boolean;
  kept: boolean;
  personal?: boolean;
  source: string;
}
/**
 * Tools answered for one person, and whether every source answered: one that failed or ran out of time answers
 * nothing, so an answer that is not `complete` may lack tools the person may run, and is not kept.
 */
export interface CatalogueTools {
  tools: CatalogueTool[];
  complete: boolean;
  /**
   * Of the tools asked for by id (`placedTools`), those whose source did not answer, each with its system's label:
   * only where the person may have tools from that system (D23). A tool its source refused for the person is never
   * here. Empty or left out when every source answered.
   */
  silent?: CatalogueSilentTool[];
}
/** A placed tool (`<connector>:<ref>`) whose source did not answer when its declaration was asked for the person. */
export interface CatalogueSilentTool {
  id: string;
  source: string;
}
/**
 * What connected systems declare, answered for one person by the same checks as everywhere else, so an entrance never
 * widens access and cannot be used to learn what exists (the system design, sections 4 and 7). `views`, `figures` and
 * `actions` are in memory; `figure` reads one connected system, and `assistants`, `tools` and `placedTools` ask the
 * sources, within a budget.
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
  /**
   * The tools the sources list for the person to run now (D179 items 1 and 2): what an editor is offered. Without it no
   * tool is offered.
   */
  tools?(persona: AuthenticatedContext): Promise<CatalogueTools>;
  /**
   * The tools of `ids` (`<connector>:<ref>`) the person may run, each checked with its declaration as the person, never
   * looked for in a listing (D179 item 2): a tool a source answers `not-found` or `denied` for is left out, and one whose
   * source failed or did not answer in time makes the answer not `complete`. Without it no placed tool resolves.
   */
  placedTools?(persona: AuthenticatedContext, ids: readonly string[]): Promise<CatalogueTools>;
  /** After refresh, the current source of this placed tool by identity, or undefined if the person cannot ask it. */
  toolSource?(persona: AuthenticatedContext, id: string): { readonly source: string } | undefined;
  /**
   * The name and the system of a view, an action or a figure that the person may not use, when they may know its
   * connector exists (D23: the connector switched on and the person in its audience) and its manifest still has the
   * capability or the area: what an editor's check names an item by that does not resolve for them. Undefined
   * otherwise, so nothing is said of a connector the person may not know of. Without it no such item is named.
   */
  named?(persona: AuthenticatedContext, target: ReachTarget): { name: string; source: string } | undefined;
  /** The one rule for audiences (D160): by role, by any unit the person belongs to or leads, or by group. */
  inAudience(audience: ConnectorAudience, persona: AuthenticatedContext): boolean;
}
/** What a count asks about: a view, an action or a figure, by what an item of it points at. */
export type ReachTarget =
  { kind: 'view' | 'action'; capability: string } | { kind: 'figure'; connector: string; area: string };
/**
 * How many people Clew would offer a thing (D178 item 7; the system design, section 6): of the enabled people the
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
 * The directory as a contact block reads it (D178 item 9): who holds a role for one reader now, as the directory gives
 * a colleague to them (name, title, unit, photo, how to reach them), or undefined when nobody does. Asked when a page is
 * read; nothing of the answer is kept in the entrance.
 */
export interface EntranceDirectory {
  /**
   * The directory as one reader's page asks it: what is shared by every contact block of the page (the tree, who leads
   * which unit, who holds a position) is read at most once however many blocks ask, and each block's person is read by
   * itself, so one that cannot be read fails alone.
   */
  forReader(persona: AuthenticatedContext): {
    contact(role: EntranceContactRole): Promise<EntranceContactPerson | undefined>;
  };
}
/** A line in the server's log (D91): a message in English and ids, never a name or a line. */
export type EntranceLog = (message: string, ...details: unknown[]) => void;
export interface EntranceDeps {
  store: EntranceStore;
  catalogue: EntranceCatalogue;
  checks: EntranceChecks;
  names?: EntranceNamesPort;
  /** The count under "Erbjuds" and an item that resolves for nobody; without it neither is said. */
  reach?: EntranceReach;
  /** Who holds a contact block's role for a reader; without it no contact person is drawn. */
  directory?: EntranceDirectory;
  clock: () => Date;
  ids: () => string;
  log?: EntranceLog;
}
