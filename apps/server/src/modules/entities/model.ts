import type { AboutAction, AboutRead, Actor } from '@clew/connectors';
import type {
  AuthenticatedContext,
  EntityCard,
  EntityKind,
  EntityList,
  EntitySelect,
  ManagerGap,
  PersonIdentity,
  PersonProfile,
  Subject,
  UnitIdentifier,
} from '@clew/contracts';

/**
 * The ports of the entities module (D25, D97). Access is checked against the directory and source governance on each read.
 */

/** A person as the directory holds them: Clew's id, the name, and the user name another system knows them by. */
export interface DirectoryPerson extends PersonIdentity {
  /** Null for a person provisioned without one; such a person cannot be asked about (D97). */
  userName: string | null;
  enabled: boolean;
  /**
   * The other units this person leads, for a report who leads units of their own (D147); absent for someone who leads
   * none. The unit they are listed under is not among them: their `role` says whether they lead that one.
   */
  below?: Array<DirectoryUnit & { role: 'manager' | 'employee' }>;
}
export interface DirectoryUnit {
  unitId: string;
  unitLabel: string;
}
/** A person on a unit the reader manages, as Personal lists them (D99). */
export interface ReachPerson extends DirectoryPerson {
  /** Their role on the unit they are listed under: `manager` where they lead it. Absent: unknown. */
  role?: 'manager' | 'employee';
}
/**
 * Where the reader stands: every unit they are assigned to, their reports under the unit of the employment that names
 * the reader as manager, a unit the reader leads being there whether or not it has any (D147), and `above`, who manages
 * the reader: the active managers their own employments name. Nothing of it is read from the tree.
 */
export interface Reach {
  units: Array<DirectoryUnit & { role: 'manager' | 'employee' }>;
  managed: Array<DirectoryUnit & { people: ReachPerson[] }>;
  above: readonly string[];
}
/** One person of a reporting line as the directory reads them: active, with the title their page shows. */
export interface LineStep extends PersonIdentity {
  userName: string | null;
  title?: string;
}
/**
 * A person's profile as the directory reads it (D114): the wire's, with whom each employment reports to as the people
 * the directory holds (`above`, D155): the manager the employment names first, alone, then a step for the people the
 * step before reports to. Absent on an employment that reports to nobody.
 */
export type DirectoryProfile = Omit<PersonProfile, 'employments'> & {
  employments: Array<Omit<PersonProfile['employments'][number], 'above'> & { above?: LineStep[][] }>;
};
/**
 * What the directory says of a person's reporting beside their employments (D147, D155): whom they name who names
 * them back and why they report to nobody, where that is so; the units they lead; and how many active people report
 * to them.
 */
export interface DirectoryLine {
  circle?: LineStep[];
  gap?: ManagerGap;
  leads: DirectoryUnit[];
  reports: number;
}
/**
 * The directory (composition: the people module's `staffUsecases`). `person` finds an active person of the reader's
 * organisation by Clew's key, their id (D122), with the unit they act in and, in their profile, whom each employment
 * reports to; undefined when there is no such active person. `line` is the rest of that person's reporting, undefined
 * for the same people.
 */
export interface Directory {
  reach(
    persona: AuthenticatedContext,
    filter?: { ids?: readonly string[]; names?: readonly string[]; leadersOnly?: boolean },
  ): Promise<Reach>;
  peoplePage(
    persona: AuthenticatedContext,
    select: EntitySelect,
    options?: {
      ranks?: ReadonlyMap<string, number>;
      fingerprint?: boolean;
      countsOnly?: boolean;
      includeLensMembers?: boolean;
    },
  ): Promise<{
    list: Pick<EntityList, 'people' | 'found' | 'groups' | 'allGroups'>;
    /** The group the selection is narrowed to, or null: one it names that is not the reader's narrows nothing. */
    group: string | null;
    /** What says who is in the groups drawn (asked for with `fingerprint`): two reads that say the same held the same people. */
    membership: string;
    members: Array<{ key: string; sourceKey: string }>;
  }>;
  person(
    persona: AuthenticatedContext,
    id: string,
    includeProfile: boolean,
  ): Promise<(DirectoryPerson & { unit: DirectoryUnit | null; profile?: DirectoryProfile }) | undefined>;
  line(persona: AuthenticatedContext, id: string): Promise<DirectoryLine | undefined>;
  /**
   * What other systems know these units by (D148), for the units of the reader's organisation among those named; a
   * unit that carries none is absent. Asked only for units the reader may be told about (D117).
   */
  unitIdentifiers(persona: AuthenticatedContext, unitIds: readonly string[]): Promise<Map<string, UnitIdentifier[]>>;
}
/**
 * What `people.reports` reads of the directory (composition: the people module's `staffUsecases`): where the reader
 * stands, and the titles of the people on their list, by id (someone without one is absent).
 */
export interface ReportDirectory extends Pick<Directory, 'reach'> {
  titles(persona: AuthenticatedContext, ids: readonly string[]): Promise<ReadonlyMap<string, string>>;
}
/**
 * The person behind a call as the directory reads them (D117): their current grant, built for the actor the registry was
 * handed (composition: `systemContext`); undefined for somebody Clew does not know. Throws when it cannot be read.
 */
export type Reader = (actor: Actor) => Promise<AuthenticatedContext | undefined>;
/**
 * Who holds these user names now in the reader's organisation, active or not, keyed by the name as asked (composition:
 * the people module's `holders`, D122). A name nobody holds, or two people hold, is absent.
 */
export type Holders = (readerId: string, userNames: readonly string[]) => Promise<Map<string, string>>;
/** The ports of the rule of who may be asked about (`relations.ts`, D117). */
export interface RelationDeps {
  directory: Pick<Directory, 'reach' | 'person' | 'unitIdentifiers'>;
  reader: Reader;
  holders: Holders;
}
/** The reads and actions about an entity kind this person may call now (composition: `registry.aboutReads`/`aboutActions`). */
export interface Sources {
  reads(actor: Actor, kind: EntityKind): Promise<AboutRead[]>;
  actions(actor: Actor, kind: EntityKind): Promise<AboutAction[]>;
}
/**
 * One read of a source as the person, through the registry's call path: scope re-checked, input and output validated,
 * and `signal` cancels what still runs when the budget ends (D75).
 */
export type SourceRead = (
  persona: AuthenticatedContext,
  capability: string,
  input: { keys: string[] },
  signal: AbortSignal,
) => Promise<unknown>;
/** "Behöver dig" (D97 item 5): the reader's cards whose rows name this entity, by Clew's key (D122). */
export type Cards = (persona: AuthenticatedContext, subject: Subject) => Promise<EntityCard[]>;
/** A card of the reader's with the entities it names among those asked, by Clew's key. */
export type NamedCard = EntityCard & { subjects: Subject[] };
/**
 * "Just nu" on the list (D97 item 5): the reader's cards still asking for them whose rows name any of these entities,
 * by Clew's key, read once for the whole list (composition: the thread store's index from entity to cards).
 */
export type CardsNaming = (persona: AuthenticatedContext, subjects: Subject[]) => Promise<NamedCard[]>;
export interface EntityBudget {
  /** Milliseconds one source gets for all its calls on one request; what has not answered by then is `timeout`. */
  totalMs: number;
  /** How many calls of one source run at once when the keys are more than one call takes. */
  concurrency: number;
  /**
   * How many lens orders one process keeps (D161 item 6): one per reader, lens and unit drawn. Sized for an
   * installation where some hundreds of managers read Personal in the same half minute; an order kept is its people's
   * priorities, never a source's rows. Zero keeps none.
   */
  lensOrders: number;
  /** The most people a list holds for its order to be kept; a larger list's order is built on every read. */
  lensOrderPeople: number;
  /** The most priorities all kept orders hold together: what bounds the memory they take. */
  lensOrderPeopleInAll: number;
  /** Milliseconds an order is kept after it was built. */
  lensOrderMs: number;
}
export interface EntityDeps {
  directory: Directory;
  sources: Sources;
  read: SourceRead;
  cards: Cards;
  /** Absent: the list counts no cards (`attention` is empty). */
  cardsNaming?: CardsNaming;
  budget?: Partial<EntityBudget>;
  /** Changed content and connector policy invalidate a session's short-lived lens order. */
  lensRevision?: (persona: AuthenticatedContext) => Promise<string>;
  /** A source that failed or answered out of shape, by capability and outcome; never a key or a row. */
  log?: (message: string, ...details: unknown[]) => void;
}
export const DEFAULT_BUDGET: EntityBudget = {
  totalMs: 4_000,
  concurrency: 4,
  lensOrders: 512,
  lensOrderPeople: 25_000,
  lensOrderPeopleInAll: 250_000,
  lensOrderMs: 30_000,
};
