import type { TSchema } from 'typebox';
import Ajv from 'ajv';
import addFormats from 'ajv-formats';
import type {
  ActionPath,
  Ask,
  Area,
  AreaFigure,
  AreaOverride,
  CapabilityOverride,
  ConnectorAudience,
  EntityKind,
  ConnectorState,
  EntityPage,
  MenuEntry,
  MenuHint,
  MenuIcon,
  PersonAccess,
  PersonRelation,
  Receipt,
  Relation,
  UnitAccess,
  UnitIdentifier,
  ReceiptRow,
  SearchKind,
  SessionUser,
  UserAssignment,
  AboutSubject,
  SystemMark,
  PanelViewSpec,
  StandaloneAction,
  ThreadAction,
  ThreadItem,
  View,
  ViewEntry,
  ViewOpen,
} from '@clew/contracts';
import type { Figure, ProtocolErrorCode } from './protocol';
import { menuEligible, menuRowOf } from './views';
import { viewOutputProblem } from './views';
import {
  CLEW_CONNECTOR,
  DocumentBundleSchema,
  ENTITY_KEY_MAX,
  ENTITY_KEYS_MAX,
  HoldingsInputSchema,
  HoldingsOutputSchema,
  MAX_DOCUMENT_BYTES,
  RELATION_GRANTS,
  STRICT_RELATIONS,
  SiteHeaderOutputSchema,
  AssistantAskEventSchema,
  SourceAssistantsOutputSchema,
  contractProblems,
  foldSourceKey,
  isEntityKind,
  type AssistantAsk,
  type AssistantAskEvent,
  type HandoverAssistant,
  type SourceAssistant,
  type DocumentDescriptor,
  type DocumentRequest,
  type DocumentContent,
  type HoldingsOutput,
  type SiteHeaderOutput,
  aboutEntity,
  aboutRecord,
  ledUnits,
  type EntityAbout,
  type RecordAbout,
} from '@clew/contracts';
import { Value } from 'typebox/value';
import {
  SourceToolsOutputSchema,
  TOOL_DOCUMENT_MEDIA,
  ToolFileClaimSchema,
  ToolRefSchema,
  ToolResultSchema,
  ToolRunRefSchema,
  ToolRunStartSchema,
  isToolDocuments,
  toolDeclarationProblems,
  toolFileFitProblem,
  toolFilesProblems,
  toolResultProblem,
  toolValueProblems,
  type ListedTool,
  type SourceTool,
  type ToolAnswer,
  type ToolDeclaration,
  type ToolField,
  type ToolFieldProblem,
  type ToolFileSlot,
  type ToolFileClaim,
  type ToolFileReference,
  type ToolResult,
  type ToolRunAnswer,
  type ToolRunStart,
  type ToolRunState,
  type ToolValues,
  type ToolFiles,
} from '@clew/contracts/tools';
import {
  WORKBENCH_BYTES_MAX,
  WORKBENCH_TABLE_MEDIA,
  WorkbenchChartInputSchema,
  WorkbenchChartSchema,
  WorkbenchInspectInputSchema,
  WorkbenchInspectionSchema,
  WorkbenchMaterialInputSchema,
  WorkbenchMaterialSchema,
  WorkbenchPutAnswerSchema,
  WorkbenchPutClaimSchema,
  WorkbenchQueryInputSchema,
  WorkbenchReleaseSchema,
  WorkbenchResultSchema,
  workbenchFileProblem,
  type WorkbenchChart,
  type WorkbenchChartInput,
  type WorkbenchInspectInput,
  type WorkbenchInspection,
  type WorkbenchItem,
  type WorkbenchKind,
  type WorkbenchMaterial,
  type WorkbenchPutClaim,
  type WorkbenchQueryInput,
  type WorkbenchRelease,
  type WorkbenchResult,
} from '@clew/contracts/workbench';
import { computableReads, connectorProblems, undoableExecutes, workbenchReads, type WorkbenchRead } from './validation';
export {
  computableReads,
  undoableExecutes,
  schemaCompiler,
  WORKBENCH_READS,
  type SchemaValidator,
  type WorkbenchRead,
} from './validation';
import { namedInputs, type NamedInputs } from './named';
import { asksFor, givenBy, pathOf, standsAlone, unfilledInput } from './asks';
export {
  answersOf,
  asksFor,
  givenBy,
  pathOf,
  pendingAsks,
  standaloneProblem,
  standsAlone,
  unfilledInput,
  type AskingCapability,
  type GivingAction,
  type StandingCapability,
} from './asks';
export {
  MENU_DEFAULT_ICON,
  fieldTone,
  markFields,
  menuEligible,
  menuProblem,
  menuRowOf,
  openRef,
  placesOf,
  readsSummary,
  rowsKey,
  viewProblem,
  viewRows,
  viewSummary,
} from './views';
export {
  READING_CHARS,
  READING_ROWS,
  dateWords,
  fieldWords,
  modelReading,
  tableLines,
  tableOf,
  type TableCell,
  type TableRow,
  type WorkbenchTable,
} from './reading';

/**
 * The capability layer (D1, D3). A connector owns a Clew contract: capabilities with a kind, a scope and an
 * input/output schema. Everything the UI and the model see is derived from these descriptors: REST routes,
 * tool definitions, standing actions in an area, and the action slots on a card. Connectors never draw cards.
 *
 * Connectors never import each other (D20). A capability that needs another connector calls it through the `Clew`
 * handle it receives, which re-applies the other connector's scope for the same actor and refuses `execute`.
 * Bundled connectors are in-process `Connector` objects; third-party connectors are separate services behind the
 * connector protocol in `protocol.ts`, turned into the same `Connector` shape by `remote.ts` (D21).
 */
export type CapabilityKind = 'read' | 'propose' | 'execute';
export type ConnectorKind = 'core' | 'passthrough' | 'derived';
/**
 * The caller as capabilities see it: identity and scope, never tokens. `userName` is the person's provisioned directory
 * user name, signed into a connector's actor (D44) as the key other systems know them by (D97); absent without one.
 */
export type Actor = Pick<SessionUser, 'id' | 'name' | 'unitId' | 'unitLabel' | 'role'> & {
  userName?: string;
  /** The units the person follows up (D117), when the call has them. */
  units?: Array<{ unitId: string; unitLabel: string }>;
  /**
   * The units the person leads (D149), as the published actor says them: set by `actorOf` for every manager,
   * empty for one people report to who leads no unit. Read through `leadsOf`, never by pairing `role` with `unitId`:
   * `role` says that the person is a manager, and `unitId` where they are employed.
   */
  leads?: Array<{ unitId: string; unitLabel: string }>;
  /** The person's units with the role on each (D135), when they say more than `unitId` and `role` (`SessionUser`). */
  assignments?: UserAssignment[];
  /** The person's work address and phone number from the directory (D165), for a connector that takes them. */
  email?: string;
  phone?: string;
};
/**
 * The units an actor leads (D149): what the published actor says, or, for an authenticated context that has not
 * been published, what its assignments say (`ledUnits`). The one way a capability asks "which units does this person
 * answer for".
 */
export const leadsOf = (actor: Actor): Array<{ unitId: string; unitLabel: string }> => actor.leads ?? ledUnits(actor);
/** An actor with the provisioned groups the authenticated context carries (D68); a bare actor has none. */
export type AudiencedActor = Actor & { groups?: readonly string[] };
/**
 * The published actor (the protocol's `ActorSchema`), cut from an authenticated context: identity and scope, never
 * tokens. It is what leaves the process: every body a remote connector is posted carries this and nothing more.
 */
export const actorOf = (persona: Actor): Actor => ({
  id: persona.id,
  name: persona.name,
  unitId: persona.unitId,
  unitLabel: persona.unitLabel,
  role: persona.role,
  ...(persona.userName ? { userName: persona.userName } : {}),
  ...(persona.units?.length ? { units: persona.units.map(u => ({ unitId: u.unitId, unitLabel: u.unitLabel })) } : {}),
  // D149: said of every manager, so nothing downstream has to work out what a manager leads; an empty list is
  // someone people report to who leads no unit. Worked out here, while the assignments are still at hand: a connector
  // that does not take them (D135) is told what the person leads all the same.
  ...(persona.role === 'manager' || leadsOf(persona).length
    ? { leads: leadsOf(persona).map(u => ({ unitId: u.unitId, unitLabel: u.unitLabel })) }
    : {}),
  ...(persona.assignments?.length
    ? { assignments: persona.assignments.map(a => ({ unitId: a.unitId, unitLabel: a.unitLabel, role: a.role })) }
    : {}),
  // D165: cut here with the rest, and left out again for a remote connector whose manifest does not take them.
  ...(persona.email ? { email: persona.email } : {}),
  ...(persona.phone ? { phone: persona.phone } : {}),
});
/**
 * The actor inside Clew's process: the published actor and the person's provisioned groups, which an audience's
 * `groups` match (D68). Every path that serves a person hands the registry this, and a nested `clew.call` keeps it, so
 * Clew's composites ask with it too. The groups never leave: a remote connector is posted `actorOf` of it.
 */
export const audiencedActorOf = (persona: AudiencedActor): AudiencedActor => ({
  ...actorOf(persona),
  ...(persona.groups ? { groups: persona.groups } : {}),
});
/**
 * Who may call a capability. Declarative so a remote manifest can carry it: no `roles` means every signed-in
 * person. A bundled connector may give a function instead. Either way `run` narrows further (unit, own records).
 */
export interface ScopeRule {
  roles?: Array<Actor['role']>;
}
export type Scope = ScopeRule | ((actor: Actor) => boolean);
export const inScope = (scope: Scope, actor: Actor) =>
  typeof scope === 'function' ? scope(actor) : !scope.roles || scope.roles.includes(actor.role);

/**
 * The people or the units a call names, and how the caller stands to each (D117), as the registry resolved them from
 * Clew's own directory before the call: every key exactly as the input carries it, in the directory's spelling. A
 * remote connector receives it as `about` in the request body, which the assertion binds.
 */
export interface AboutClaim {
  entity: EntityKind;
  relations: Record<string, Relation>;
  /**
   * For a capability about a unit that declares `unit.identifiers` (D148): what other systems know each unit by, of
   * the types it declared and no other, by the unit's key. A unit the directory sent none of those types for is absent,
   * and so is the whole map when no unit has any.
   */
  identifiers?: Record<string, UnitIdentifier[]>;
}
/**
 * How the caller stands to one key the input names (D117): `asked` as the input spelled it, `key` as the directory does.
 * `identifiers` is what other systems know a unit by (D148), when the capability reads any.
 */
export interface Related {
  asked: string;
  key: string;
  relation: Relation;
  identifiers?: UnitIdentifier[];
  /**
   * Clew's own key for the person (D122), their id, where the resolver knows it: what Clew records of whom a call was
   * about (`AboutSubject`). Never sent to a connector, which is told `key`. A unit's id is its key.
   */
  id?: string;
}
export type { AboutSubject };
/**
 * The core rule of who may be asked about (D97 item 8, D117), as the registry asks it: how `actor` stands to each of
 * these keys of `entity`, for the relations in `admits` only. A key the directory does not know, or that names someone
 * outside `admits`, is absent. With `ids` (a core capability of Clew's own domains only), the actor themself or a report
 * may be named by Clew's own id, answered by their user name in `key` where they have one. Throws when the directory
 * cannot be read: never an empty answer for an error.
 * Composition binds it to the entities module over the people directory.
 */
export type RelationResolver = (
  actor: Actor,
  entity: EntityKind,
  keys: readonly string[],
  admits: readonly Relation[],
  options?: { ids?: boolean; identifiers?: readonly string[] },
) => Promise<Related[]>;
/**
 * The directory could not say how the caller stands to someone (D117): a transient failure, never a refusal. A route
 * answers it as an error, and an approved write is left unsent as `source-unavailable`, not revoked.
 */
export class RelationsUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('Katalogen svarar inte just nu.', { cause });
    this.name = 'RelationsUnavailableError';
  }
}
export { namedInputs, plainStringProperty, type NamedInputs } from './named';
/** What a capability gets besides the actor and the input: the rest of Clew, as capabilities, for that actor. */
export interface Clew {
  signal?: AbortSignal;
  chain?: string[];
  /** Stable approved intent key for a direct source write; never propagated through nested calls. */
  operationId?: string;
  /**
   * The people or units this call's input names and how the caller stands to each (D117): set by the registry for the
   * capability it runs, never carried into a nested call and never taken from a caller.
   */
  about?: AboutClaim;
  /**
   * The assistant made this call for the person (D122 item 6), as `RunContext.caller` says; absent for every other
   * caller. In process only: a remote connector is never told. A source that logs reads of people records it.
   */
  caller?: RunCaller;
  /**
   * What this call answers goes to a model, now or later in the conversation (D122 item 4), as `RunContext.forModel`
   * says: a capability that lists
   * other connectors' sources (`clew.search`, `clew.errands`, `clew.requests`, `clew.news`) or their work items
   * (`clew.work`) leaves out every one the administrator has closed to the assistant. In process only.
   */
  forModel?: true;
  /** Run another connector's `read` or `propose` as the same actor. Scope applies; `execute` is refused. */
  call<O = unknown>(name: string, input?: unknown): Promise<O>;
  /**
   * The person's IdP token for an audience, by token exchange from the session behind this call (D26): the request's own,
   * or, for an approved write and a scan, the person's session that approved or asked for it while it is active. Missing
   * when no session is behind the run (a figure, a connector's callback, a scan no live session asked for); resolves
   * undefined under a session without IdP tokens. Never logged, never in an output.
   */
  delegate?: (audience: string) => Promise<string | undefined>;
}
/** What a caller with a session adds to a run. The registry carries it into every nested `clew.call`. */
export interface RunContext {
  signal?: AbortSignal;
  delegate?: Clew['delegate'];
  /** Revalidate the person's live authority before dispatch and before returning the result, including nested calls. */
  authorize?: () => Promise<unknown>;
  chain?: string[];
  operationId?: string;
  /**
   * Whom the input names, as `validate` resolved it just before (D117): an approved write's dispatch hands it on so the
   * directory is read once, and a failure to read it can only come before the dispatch is recorded. Used once, and only
   * for the same actor, capability and input it was issued for; anything else, or something not issued by this
   * registry, is ignored and the input resolved again. Never carried into a nested call.
   */
  resolution?: Resolution;
  /**
   * The person's own session asked for this read itself, directly (`/api/cap`): the one call on which a relation the
   * person holds by grant (`RELATION_GRANTS`, D121's `registrar`) is resolved, and then only for a capability of a core
   * connector. Never carried into a nested call, so a read reached through any connector (a callback, a `clew.call`, a
   * scan), a card, a tool, a job or a figure sees the person as the colleague they are.
   */
  direct?: boolean;
  /**
   * Who made the call when it was not the person themself (D122 item 6): `assistant`, a read the assistant made in a
   * conversation turn for the person. Carried into every nested in-process call, since the read is still the
   * assistant's, and handed to the capability as `clew.caller`; never sent to a remote connector. It grants nothing and
   * is never `direct`: a call the assistant makes resolves no relation held by grant (D122 item 5).
   */
  caller?: RunCaller;
  /**
   * What the call answers goes to a model, now or when a later turn of the conversation hears the answer: a read in a
   * conversation turn, the model's tool call or the router's (D122 item 4). A capability whose connector or own switch
   * keeps it from the assistant (`Registry.forModel`) is unknown to such a call, nested calls included, and the
   * capability is told (`Clew.forModel`) so a list of other connectors' sources leaves out the closed ones. Carried into
   * every nested in-process call; never sent to a remote connector. Set only beside `caller: 'assistant'`; a thing the
   * person pointed at is resolved without it, since what of it the model may have is decided where it is told.
   */
  forModel?: boolean;
  /**
   * Told whom the call was about once that is resolved (D150): each person or unit the input named that the caller may
   * ask about, by Clew's own key, with the relations the capability admits. A call that names nobody tells nothing.
   * Carried into every nested in-process call, so what a composite read in turn is told too; never sent to a remote
   * connector. The assistant keeps it with the answer it saves. It is told and grants nothing: whom a call may be
   * about is resolved from the directory, whatever a context carries.
   */
  subjects?: (subjects: readonly AboutSubject[]) => void;
}
/** Who made a call for the person, when it was not the person themself (D122 item 6). */
export type RunCaller = 'assistant';
/** How a composite asks for its sources: `forModel` when what it answers is handed to a model (`Clew.forModel`). */
export interface SourceOptions {
  forModel?: boolean;
}
/** A call as the registry narrowed it (D117): the input the connector gets, what it is told, and whom it was about (D150). */
interface Narrowed {
  input: unknown;
  about?: AboutClaim;
  subjects?: AboutSubject[];
}
/** What `Registry.validate` resolved about whom an input names (D117): opaque, issued and redeemed by one registry. */
export class Resolution {
  private constructor() {}
  /** @internal The registry's own constructor; a caller cannot make one the registry will accept. */
  static issue() {
    return new Resolution();
  }
}

export type WriteSafety =
  | { strategy: 'manual' }
  | { strategy: 'deduplicated'; retentionSeconds: number; lookup: string }
  | { strategy: 'conditional'; lookup: string };

export interface Capability<I = unknown, O = unknown> {
  review?: string;
  execution?: WriteSafety;
  /** `connector.verb`, stable, e.g. `finance.approveInvoices`. */
  name: string;
  kind: CapabilityKind;
  /** Swedish, shown as a button label. */
  title: string;
  /** Swedish, read by the model when `model` is true. */
  description: string;
  input: TSchema;
  output: TSchema;
  /**
   * Exposed as a tool to the model. `execute` defaults to false and should stay so (D8). What the model reads of the
   * output is derived from the declared view by `modelReading`, the same for every connector: nothing a capability runs
   * decides it.
   */
  model: boolean;
  /** Who may call it. Evaluated on every call; never trusts the browser. */
  scope: Scope;
  /** For a `<id>.search` capability (D26): what it can find, so the composite search skips sources that cannot hold the answer. */
  kinds?: SearchKind[];
  /** How Clew draws the output (D38). Absent means the generic panel rules. */
  view?: View;
  /** What the view's row is called and marked with when an administrator puts it in the menu (D40). */
  menu?: MenuHint;
  /** For a `propose` (D55): the fact kinds it answers for with step drafts of its own connector. Input is a fact envelope, output a follow response. */
  follows?: string[];
  /** The fact kind this capability brings about (D55); one of the connector's `facts`. */
  creates?: string;
  /**
   * What its rows concern (D97): a read asked with a batch of keys, or a propose or execute that takes one in `param`.
   * Only Clew's own connectors may add `page`, the owned domain's page where the person writes (D95, D96); a manifest
   * cannot carry it, so a remote connector never claims a page inside Clew. Or, on a propose or an execute, one record
   * of a read of the same connector, its input filled from the read's by `params` (D137).
   */
  about?: CapabilityAbout;
  /**
   * Who may be asked about through it (D117): the relations a caller may have to a person its input names, and on a
   * capability not about a person the input property that takes the key. The registry enforces it on every path. Only
   * Clew's own connectors may add `ids`: the caller themself or a report may then be named by Clew's own id, as the
   * talks domain names a person without a user name and Clew's own cards name anyone (D122), and the capability is
   * given the user name where the person has one; a manifest cannot carry it, since Clew's id is never sent to a
   * connector. Only they may admit `registrar` (D121): the protocol's relations are `PROTOCOL_PERSON_RELATIONS`, so a
   * manifest cannot carry it either, and a connector is never told it.
   */
  person?: Omit<PersonAccess, 'admits'> & { admits?: PersonRelation[]; ids?: true };
  /** On a capability about a unit (D117): the relations a caller may have to the unit, `manages` when absent. */
  unit?: UnitAccess;
  /** On a propose or execute (D112): what the person fills in before it runs, each naming one input property. */
  asks?: Ask[];
  /** On an execute (D112): a read of the same connector, same input, that says what the write will do where. */
  effect?: string;
  /**
   * On an execute (D176 item 8): the connector declares that what it writes can always be undone, by which other execute
   * of the same connector and for how many minutes. Only such an execute may be switched on by an administrator as
   * "Får utföras av assistenten" (`Registry.aloneRule`).
   */
  undo?: { capability: string; minutes: number };
  /**
   * On a read of Clew's own connectors only: Clew's own page where its rows are worked through, a path inside Clew
   * (`ViewEntry.page`). Whatever opens the read without input (a figure's `opens`, a card's read, an answer's "Visa
   * allt") leads there, and the read's own page stays for an address that names it. A manifest cannot carry it, so a
   * remote connector never claims a page inside Clew, as with `about.page`.
   */
  page?: string;
  run: (actor: Actor, input: I, clew: Clew) => Promise<O>;
}
/**
 * What `Capability.about` holds (D97, D137): the entity form with the page only Clew's own connectors may name, or the
 * record form. Each carries the other's fields as `never`, so a reader may ask any of them of either.
 */
export type CapabilityAbout =
  | (EntityAbout & { page?: EntityPage; record?: never; params?: never })
  | (RecordAbout & { entity?: never; param?: never; page?: never });
/** A capability is a search source when it is named `<id>.search` and is a read (D26); the composite `clew.search` is never one itself. */
export const isSearchSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.search' && connectorId !== SEARCH_CONNECTOR;
/** The core connector that owns the composite search and the question area. */
export const SEARCH_CONNECTOR = CLEW_CONNECTOR;
/**
 * The source Clew names its own answers, capabilities and work items with: the product, as its own data is named on the
 * staff and unit pages, never an installation's name (D98), since a source is stored with what it labels and an
 * installation may be renamed.
 */
export const CLEW_SOURCE = 'Clew';
/** A capability is an errand source when it is named `<id>.errands` and is a read (D35, D89); the composite `clew.errands` is never one itself. */
export const isErrandSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.errands' && connectorId !== SEARCH_CONNECTOR;
/**
 * A capability is a request source when it is named `<id>.requests` and is a read (D123): what a person ordered or
 * reported in a service desk. Kept apart from the errand profile; the composite `clew.requests` is never one itself.
 */
export const isRequestSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.requests' && connectorId !== SEARCH_CONNECTOR;
/** A capability is a news source when it is named `<id>.news` and is a read (D112, amended 2026-11-11); the composite `clew.news` is never one itself. */
export const isNewsSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.news' && connectorId !== SEARCH_CONNECTOR;
/** The built-in connector of the talks domain (D96 item 9): Clew's own module, which answers the talks profile while it is enabled. */
export const TALKS_CONNECTOR = 'talks';
/** A capability answers the talks profile when it is named `<id>.talks` and is a read (D96 item 8); the composite `clew.talks` never does. */
export const isTalkSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.talks' && connectorId !== SEARCH_CONNECTOR;
/** A capability lists action points when it is named `<id>.commitments` and is a read (D96 item 8); the composite `clew.commitments` never does. */
export const isCommitmentSource = (c: Pick<Capability, 'name' | 'kind'>, connectorId: string) =>
  c.kind === 'read' && c.name === connectorId + '.commitments' && connectorId !== SEARCH_CONNECTOR;
/** The built-in connector of the competence domain (D108 item 13): Clew's own module, switched on by an administrator. */
export const COMPETENCE_CONNECTOR = 'competence';
/** The built-in connector of the follow-up dialogue (D118): Clew's own module, a manager's dialogue per unit. */
export const DIALOGUE_CONNECTOR = 'dialogue';
/** The built-in connector of introduction and leaving plans (D124): Clew's own module, switched on by an administrator. */
export const BOARDING_CONNECTOR = 'boarding';
const TALK_COMPOSITE = SEARCH_CONNECTOR + '.talks';
const COMMITMENT_COMPOSITE = SEARCH_CONNECTOR + '.commitments';
/**
 * The one source of the talks profile the model may be offered (D122 item 3, D141 rule 4): the built-in module's own
 * round, `talks.talks`, which says where each report stands and holds no text of a talk or an action point. Never
 * another system's round, which may say more than Clew's does.
 */
const isOwnRound = (connector: Pick<Connector, 'id' | 'kind'>) =>
  connector.id === TALKS_CONNECTOR && connector.kind === 'core';
/**
 * The one system that answers the talks profile for a person (D96 item 9), as `Registry.talkSource` names it. At least
 * one of `talks` and `commitments` is present: the round is usually a manager's read, the action points everyone's.
 */
export interface TalkSource {
  /** Clew's own module (`TALKS_CONNECTOR`) answers, so Clew's pages can write. */
  builtIn: boolean;
  connectorId: string;
  /** The answering system as a person reads it: the connector's `source`. */
  source: string;
  /** The connector's `<id>.talks` read, when it declares one the person may call. */
  talks?: string;
  /** The same connector's `<id>.commitments` read, when it declares one the person may call. */
  commitments?: string;
}
/**
 * A read about an entity kind as `Registry.aboutReads` names it for one person (D97): what the entities module needs to
 * offer it as a lens, a column or a section, and to call it.
 */
export interface AboutRead {
  name: string;
  connectorId: string;
  /** The source as a person reads it: the connector's `source`. */
  source: string;
  title: string;
  /** The declared table or list, with a row's `open` only when the person may call that read. */
  view: View;
  /** The page of Clew's own domain where the person writes about one entity (D95, D96), from a core connector. */
  page?: EntityPage;
  /**
   * The reads of the same connector the person may call that answer these rows without keys: their view names this
   * read as `byKey` (D127), so whatever opens one of them without input opens this read where it is placed.
   */
  overviews?: string[];
  /** The most keys one call takes: the read's own `maxItems`, never more than `ENTITY_KEYS_MAX`. */
  batch: number;
  /** The administrator offers it under Visa on the entity's list (D97 item 3). */
  lens: boolean;
  /** The field of its view the administrator shows as a column on "Alla" (D97 item 4). */
  column?: string;
  /** The connector is one of Clew's own (`kind: 'core'`): the source is Clew's own domain (D97). */
  core?: true;
  /** The relations it admits (D117): a key of anyone else is never sent, so the entities module does not ask. */
  admits: readonly Relation[];
}
/** A propose or execute about an entity kind as `Registry.aboutActions` names it for one person (D97). */
export interface AboutAction {
  name: string;
  connectorId: string;
  source: string;
  title: string;
  kind: 'propose' | 'execute';
  /** The input property that takes the entity's key. */
  param: string;
  /** What the person passes through before it runs (D112): the asks less the key, the effect and the description. */
  path: ActionPath;
  /** The connector is one of Clew's own (`kind: 'core'`). */
  core?: true;
  /** The relations it admits (D117): it is offered only on an entity the reader stands to so. */
  admits: readonly Relation[];
}
/**
 * A propose or execute about a record of a read (D137) as `Registry.recordActions` names it for one person: what the
 * record's page needs to offer it and to start it, the record's input filling `params`.
 */
export interface RecordAboutAction {
  name: string;
  connectorId: string;
  source: string;
  title: string;
  kind: 'propose' | 'execute';
  /** The action's input properties the record fills, each from the record's read input property it names. */
  params: Record<string, string>;
  /** What the person passes through before it runs (D112): the asks less what the record fills, the effect, the description. */
  path: ActionPath;
  /** The connector is one of Clew's own (`kind: 'core'`). */
  core?: true;
}
/** Plain ordering of ids and names, the same in every locale. */
const compare = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/** The longest key a card row may name an entity by (`SubjectSchema`). */
const SUBJECT_KEY_MAX = ENTITY_KEY_MAX;
/** What an execute capability returns: the source system's answer, row by row, read back. */
export interface ExecuteResult {
  headline: string;
  rows: ReceiptRow[];
  /** Name of the capability that reverses this within the undo window, if any. */
  undoCapability?: string;
  undoMinutes?: number;
  undoInput?: Record<string, unknown>;
}
/** A thread a connector wants to push. `topic` is the idempotency key per person. */
export interface ThreadDraft {
  occurrences?: Array<{ key: string; revision: string; period: string }>;
  topic: string;
  area: string;
  title: string;
  summary: string;
  reason: string;
  items?: ThreadItem[];
  actions: ThreadAction[];
  waitingOn?: string | null;
  deadline?: string | null;
  /**
   * An offer to the person to say that the next step, someone else's and taken outside Clew, is taken (D139): the
   * button's words and whom the card then waits on. Nothing is sent to the connector when it is pressed.
   */
  handOn?: { label: string; waitingOn: string };
  /** The units the card is about, by Clew's unit id (D135); a row names a person in its own `subject`. */
  subjects?: Array<{ entity: 'unit'; key: string }>;
}
/** A fact kind a connector creates (D55). The kind's name is its contract (D37): a breaking change is a new kind. */
export interface FactDeclaration {
  kind: string;
  title: string;
  attributes: TSchema | Record<string, unknown>;
}
/** The follower a binding names, as the job assembler sees it: `available` is the actor's visibility, switch and scope for it. */
export interface FollowerRef {
  name: string;
  connectorId: string;
  source: string;
  follows: string[];
  available: boolean;
}
export interface AreaDefinition {
  id: string;
  title: string;
  roles: Array<Actor['role']>;
  /** The area's figure (D54): the connector's answer, or null. The registry turns a throw into the warning figure and checks `opens`. */
  figure?: (actor: Actor, clew: Clew) => Promise<Figure | null>;
  /** Capability names the area offers: a propose or execute is suggested under "Menar du" on Hem; a read takes the area's mark. */
  standing: string[];
  schedules: Array<{ label: string; when: string }>;
  /** One of Clew's icons for the area's mark on its cards and views (D41, D71). */
  icon?: MenuIcon;
  /**
   * For Clew's own connectors only: whether the area exists for this person at all. The errand area is there only for
   * a person with a case system (D89). A connector outside Clew cannot declare it: a manifest carries no code.
   */
  offered?: (actor: Actor) => boolean;
}
export interface Connector {
  documents?: (actor: Actor, request: DocumentRequest, clew: Clew) => Promise<DocumentContent>;
  delegation?: { audience: string };
  id: string;
  kind: ConnectorKind;
  /** Swedish label of the source, shown on cards: "Personalsystemet", "Ekonomisystemet". */
  source: string;
  areas: AreaDefinition[];
  capabilities: Capability<any, any>[];
  /** Explicit dependencies for cross-connector calls. Core composition may use '*'; remote manifests cannot. */
  uses?: string[];
  /** The fact kinds this connector creates (D55), `<id>:<kind>`, each with the JSON Schema of its attributes. */
  facts?: FactDeclaration[];
  /** The connector's triggers: what it wants to push for this actor right now. Deterministic, no model. */
  scan?: (actor: Actor, clew: Clew) => Promise<ThreadDraft[] | ScanObservation>;
  /** The read capability that answers the shared header (D88), when this connector gives Clew one. */
  header?: string;
  /**
   * The assistants profile: `list` names the read that answers the assistants the person may ask, and `ask` sends one
   * question to one of them and yields its answer as it is written, ending with one `done` or `error`. Not a
   * capability: only `Registry.ask` calls it, so it is never a tool, a view, a card's action or a callback's target.
   */
  assistants?: {
    list: string;
    ask: (actor: Actor, ask: AssistantAsk, clew: Clew) => AsyncIterable<AssistantAskEvent>;
  };
  /**
   * The tools profile (D179): the three reads the manifest names, and a run's four routes as the person. Not
   * capabilities: only the registry's tools entry points (`toolsListed`, `toolDeclaration`, `startTool`, `toolState`,
   * `toolResult`, `releaseTool`, `sendToolFile`, `toolDocument`, and for a model `toolsForModel` and
   * `toolFormForModel`) call them, so a run is never a model tool, a view, a card's action or a callback's target. A
   * model is given a tool's listing and one tool's form, never a start, a state, a result, a release, a file or a
   * document (D176 item 3). Unrelated to `Registry.tools`, the model's tools.
   */
  tools?: ToolsProfile;
  /**
   * The workbench profile (D176 item 5): the five reads the manifest names, and the routes of a put and a release as
   * the person. Only the registry's workbench entry points (`workbenchFor`, `putMaterial`, `material`,
   * `inspectMaterial`, `queryMaterial`, `chartMaterial`, `releaseMaterial`) reach them, apart from a chart Clew drew
   * under an answer, which is read again through `bars` or `lines` by name as the person: none is ever in a menu, a
   * catalogue, a search, `Registry.tools` or a model's index, and no connector's callback reaches one.
   */
  workbench?: WorkbenchProfile;
  /** The protocol a remote connector's manifest is written to (D60); absent for Clew's own, which follow the current one. */
  protocol?: number;
  /**
   * The reads Clew makes as the installation itself (D119), apart from `capabilities`: no person's path reaches them.
   * Only `Registry.holdingsSources` and `Registry.readHoldings` call them.
   */
  installation?: InstallationRead<any, any>[];
}
/**
 * A read Clew makes as the installation itself, with no person behind the call (D119): no actor, nobody resolved, no
 * delegated token. Not a capability, so it is never in `capabilities`, never a tool, a view, a card's action or a
 * callback's target. Today only the holdings profile, `<id>.holdings` (D108 item 9).
 */
export interface InstallationRead<I = unknown, O = unknown> {
  /** `<connector id>.<profile>`, one of `INSTALLATION_PROFILES`. */
  name: string;
  /** Swedish, as an administrator reads it. */
  title: string;
  description: string;
  input: TSchema;
  output: TSchema;
  run: (input: I, context: { signal?: AbortSignal }) => Promise<O>;
}
/**
 * A connector's tools (D179): the reads its manifest names under `tools`, and a run's routes, each called as the
 * person, its assertion bound to the route and the body and carrying no callback grant. Each answers in the profile's
 * shape or throws a `CapabilityError` with the protocol's code (`ToolRunError` with the fields a refusal names), and an
 * answer out of shape is `unavailable`: nothing malformed is passed on.
 */
export interface ToolsProfile {
  /** The read that lists the tools the person may run now (a `SourceToolsOutput`). */
  list: string;
  /** The read that answers one tool's declaration, taking `{ tool }`. */
  describe: string;
  /** The read that answers a run's result, taking `{ run }`. */
  result: string;
  /** `POST /clew/tools/run`, carrying `operationId` in `X-Clew-Operation-Id` and the assertion's claim. */
  start: (actor: Actor, run: ToolRunStart, operationId: string, clew: Clew) => Promise<ToolRunAnswer>;
  /** `POST /clew/tools/run/state`. */
  state: (actor: Actor, run: string, clew: Clew) => Promise<ToolRunState>;
  /** `POST /clew/tools/run/release`. */
  release: (actor: Actor, run: string, clew: Clew) => Promise<void>;
  /** `POST /clew/tools/files`: the bytes as the body, the file named in the assertion's `file` claim alone. */
  file: (actor: Actor, claim: ToolFileClaim, bytes: Uint8Array, clew: Clew) => Promise<ToolFileReference>;
}
/**
 * A connector's workbench (D176 item 5): the five reads its manifest names under `workbench`, and the routes of a put
 * and a release, each called as the person, its assertion bound to the route and the body and carrying no callback
 * grant. A put answers what the source answered, as it answered it: the registry checks it against the profile and
 * against the bytes it sent (`Registry.putMaterial`). A refusal throws a `CapabilityError` with the protocol's code,
 * its message the source's Swedish words for the person.
 */
export interface WorkbenchProfile {
  /** The read that answers what a space holds now (`WorkbenchMaterial`), taking `{ space }`. */
  material: string;
  /** The read that answers what one item's table looks like (`WorkbenchInspection`). */
  inspect: string;
  /** The read that answers one SELECT over an item (`WorkbenchResult`). */
  query: string;
  /** The reads that draw a query as bars and as lines (`WorkbenchChart`), each with its `series` view. */
  bars: string;
  lines: string;
  /** `POST /clew/workbench/put`: the bytes as the body, the item named in the assertion's `material` claim alone. */
  put: (actor: Actor, claim: WorkbenchPutClaim, bytes: Uint8Array, clew: Clew) => Promise<unknown>;
  /** `POST /clew/workbench/release`: one item, or every item of the space. */
  release: (actor: Actor, release: WorkbenchRelease, clew: Clew) => Promise<void>;
}
/** What a caller hands the workbench (D176 item 5): the space, what kind of item it is, its name, its media type and its bytes. */
export interface WorkbenchPut {
  space: string;
  kind: WorkbenchKind;
  /** What the person reads: a file's name as they handed it in, or for a table the title of the read and its system. */
  name: string;
  /** A file's media type as the browser gave it; a table's is `WORKBENCH_TABLE_MEDIA`. */
  mediaType: string;
  bytes: Uint8Array;
}
/** The connector that is a person's workbench (`Registry.workbenchFor`): its id and its system's label. */
export interface WorkbenchHolder {
  connector: string;
  source: string;
}
/** How each of the workbench's reads is asked and answered (D176 item 5), and the name of its answer in a report. */
const WORKBENCH_SHAPES = {
  material: { input: WorkbenchMaterialInputSchema, output: WorkbenchMaterialSchema, answer: 'WorkbenchMaterial' },
  inspect: { input: WorkbenchInspectInputSchema, output: WorkbenchInspectionSchema, answer: 'WorkbenchInspection' },
  query: { input: WorkbenchQueryInputSchema, output: WorkbenchResultSchema, answer: 'WorkbenchResult' },
  bars: { input: WorkbenchChartInputSchema, output: WorkbenchChartSchema, answer: 'WorkbenchChart' },
  lines: { input: WorkbenchChartInputSchema, output: WorkbenchChartSchema, answer: 'WorkbenchChart' },
} satisfies Record<WorkbenchRead, { input: TSchema; output: TSchema; answer: string }>;
/**
 * Why an item may not be handed to the workbench (D176 item 5), in Swedish for the person, or nothing: a file by
 * `workbenchFileProblem`, which the browser checks alike; a table empty, over the bound or not JSON Lines; and then
 * the claim it is named by, out of the profile's shape (a space that is not one, a name that is a path).
 */
function workbenchPutProblem(put: WorkbenchPut, claim: WorkbenchPutClaim): string | undefined {
  const size = put.bytes.byteLength;
  if (put.kind === 'file') {
    const problem = workbenchFileProblem({ name: put.name, size });
    if (problem) return problem;
  } else if (put.kind === 'table') {
    if (size < 1) return 'Tabellen är tom.';
    if (size > WORKBENCH_BYTES_MAX) return 'Tabellen är för stor för att räknas på.';
    if (claim.mediaType !== WORKBENCH_TABLE_MEDIA) return 'Tabellen går inte att lämna över.';
  }
  if (!Value.Check(WorkbenchPutClaimSchema, claim))
    return put.kind === 'file' ? 'Filen går inte att lämna över.' : 'Arbetsmaterialet går inte att lämna över.';
  return undefined;
}

/**
 * A refusal or a failure of a capability, its message Swedish for the person. The code, when there is one, is the
 * protocol's (`ProtocolErrorSchema`): the registry's own refusals carry one, and so does what a remote connector answers
 * (`remote.ts`), so a caller can tell a refusal from a source that is down (`POST /api/connectors/call`) and a holder's
 * refusal of the person from its failure (`Registry.header`).
 */
export class CapabilityError extends Error {
  constructor(
    message: string,
    readonly code?: ProtocolErrorCode,
  ) {
    super(message);
    this.name = 'CapabilityError';
  }
}
/**
 * A start or a file refused (D179 item 7): the protocol's code, the Swedish message, and the fields or slots the
 * refusal is about, each with a Swedish line drawn at it. Clew's own check of the answers before anything is sent
 * refuses with it too, as `invalid`.
 */
export class ToolRunError extends CapabilityError {
  constructor(
    message: string,
    code: ProtocolErrorCode,
    readonly fields: readonly ToolFieldProblem[] = [],
  ) {
    super(message, code);
    this.name = 'ToolRunError';
  }
}
/**
 * A run's answer Clew withheld (D179 items 5 and 10): out of the profile's shape, or not what its declaration says. It
 * carries the run when its reference is known, so a caller can still release it; the reason went to `onRefused`.
 */
export class ToolAnswerRefusedError extends CapabilityError {
  declare readonly run?: string;
  /** Why, in English and naming nothing of the run: for the registry's report (`onRefused`). */
  declare readonly reason?: string;
  constructor(run?: string, reason?: string) {
    super('Källans svar kunde inte verifieras.', 'unavailable');
    this.name = 'ToolAnswerRefusedError';
    // Its own property only when a run is known: a refusal before anything started has none.
    if (run !== undefined) Object.defineProperty(this, 'run', { value: run, enumerable: true });
    if (reason !== undefined) Object.defineProperty(this, 'reason', { value: reason });
  }
}
/**
 * An error of a start the source has already taken (D179 items 6 to 9), with the run's reference set on it as its own
 * `run`: whatever withheld the answer after dispatch (the person's authority or the governance read again, a result
 * Clew does not take), the caller can still record the run and release one that is not kept. Only the reference, never
 * a value or a result. A thrown value that is not an object is wrapped first. `run` already set is kept.
 */
export function withToolRun(error: unknown, run: string): Error & { run: string } {
  const thrown = error instanceof Error ? error : new CapabilityError(UNKNOWN, 'unknown');
  if (typeof (thrown as { run?: unknown }).run !== 'string')
    Object.defineProperty(thrown, 'run', { value: run, enumerable: true, configurable: true, writable: false });
  return thrown as Error & { run: string };
}
/**
 * The tool has been published again since its form was drawn (D179 item 7): the source refused the start as `invalid`
 * and ran nothing, and the declaration read again names another version; or a run's result does not fit the declaration
 * as it is now, which names another version than the run was started from (`toolResult` with `version`). It carries
 * that declaration, so the page can say that the tool has changed and that it is run again.
 */
export class ToolChangedError extends CapabilityError {
  constructor(readonly declaration: ToolDeclaration) {
    super('Verktyget har ändrats sedan formuläret öppnades.', 'invalid');
    this.name = 'ToolChangedError';
  }
}
/** What the person is told when a source's assistant did not answer: Clew's words, never the source's (D91). */
export function askRefusal(code: 'denied' | 'not-found' | 'unavailable' | 'unknown', source: string): string {
  if (code === 'denied') return `Du får inte fråga den här assistenten i ${source}.`;
  if (code === 'not-found') return `Assistenten eller samtalet finns inte längre i ${source}.`;
  return `${source} svarar inte just nu.`;
}
/** The protocol's error kinds (`ProtocolError.code`). */
export type SourceErrorCode = 'invalid' | 'denied' | 'not-found' | 'unavailable' | 'unknown';
/**
 * Why a read made as the installation gave no answer (D119), in the protocol's error kinds: `not-found` (no enabled
 * connector declares it for the installation), `invalid` (the input was refused, Clew's or the source's: a cursor the
 * source does not know), `denied` (the source refused Clew's assertion or its own credential: an operator's matter),
 * `unavailable` (no answer in time, or a source that is down), `unknown` (anything else, an answer outside the declared
 * shape or the profile among them). The message is Swedish and names no person.
 */
export class InstallationReadError extends CapabilityError {
  constructor(
    readonly code: SourceErrorCode,
    message: string,
  ) {
    super(message);
    this.name = 'InstallationReadError';
  }
}
/**
 * What each kind of failure of a read made as the installation says (D119), in Clew's words: a connector's own message
 * is never passed on, into a log, an audit row or an administrator's check, since nobody knows what it carries (D91).
 * `source` is the connector's name as the administration shows it.
 */
export function installationReadText(code: SourceErrorCode, source: string): string {
  switch (code) {
    case 'invalid':
      return `${source} godtog inte förfrågan.`;
    case 'denied':
      return `${source} godtar inte Clews intyg.`;
    case 'not-found':
      return UNKNOWN;
    case 'unavailable':
      return `${source} svarar inte just nu.`;
    default:
      return 'Källans svar kunde inte verifieras.';
  }
}
/** An enabled connector that answers the holdings profile for the installation (D119). */
export interface HoldingsSource {
  connectorId: string;
  /** The system as a person reads it: the connector's `source`. */
  source: string;
}
/**
 * The port Clew's competence register copies every source's holdings through (D108 item 9, D119). Only the core holds
 * it: composition binds it to the registry, and nothing a person, the model or a connector reaches can call it.
 * `readHoldings` reads one page as the installation, validated against the read's declaration and the profile, and
 * throws `InstallationReadError` with the protocol's error kind.
 */
export interface HoldingsReader {
  holdingsSources(): Promise<HoldingsSource[]>;
  readHoldings(connectorId: string, cursor?: string, options?: { signal?: AbortSignal }): Promise<HoldingsOutput>;
}
/** The schemas of each profile Clew reads as the installation (D119), checked on every call besides the declaration. */
const INSTALLATION_PROFILE_SCHEMAS: Record<string, { input: TSchema; output: TSchema }> = {
  holdings: { input: HoldingsInputSchema, output: HoldingsOutputSchema },
};

/**
 * What an administrator decided about a connector (D23): on or off, who sees it, whether it pushes cards and offers
 * tools, and per-capability switches. Missing governance denies access. Narrowing only: an override can switch a
 * capability or its tool off, never on. A view in the menu (D40) is the
 * one thing that is switched on (`menu: true` on the capability): it is a place in the menu, not access, and no connector
 * takes that place by itself. `row: true` beside it moves the view to the row under the header (D152).
 */
export interface Governance {
  state: ConnectorState;
  audience: ConnectorAudience;
  scanEnabled: boolean;
  toolsEnabled: boolean;
  capabilities: Record<string, CapabilityOverride>;
  /** Per area (D54): `figure: false` when the administrator switched the area's figure off on Hem. */
  areas?: Record<string, AreaOverride>;
  /** The row's place in the registration order (D71), for the hue of the system's mark; absent for Clew's own. */
  ordinal?: number;
  /** The connector that gives Clew its shared header (D88): an administrator's explicit choice, one row at a time. */
  header?: boolean;
}
export const openGovernance = (): Governance => ({
  state: 'enabled',
  audience: { mode: 'all' },
  scanEnabled: true,
  toolsEnabled: true,
  capabilities: {},
});
export const deniedGovernance = (): Governance => ({
  state: 'disabled',
  audience: { mode: 'all' },
  scanEnabled: false,
  toolsEnabled: false,
  capabilities: {},
});

export interface ScanObservation {
  drafts: ThreadDraft[];
  observation?: {
    scope: string;
    observedAt: string;
    version: string;
    completeness: 'complete' | 'delta' | 'partial' | 'unavailable' | 'authorization-required';
    exhausted: boolean;
    tombstones?: Array<{ key: string; period: string }>;
  };
}
/**
 * Every unit a person belongs to or leads (D160): the unit they act as and the units of their assignments, which the
 * grant holds whenever they say more than that one unit and its role (D135, D149). `leads` is read too, so that an
 * actor that was handed what it leads and not its assignments says the same.
 */
export const unitsOf = (actor: Pick<Actor, 'unitId' | 'assignments' | 'leads'>): string[] => [
  ...new Set([
    actor.unitId,
    ...(actor.assignments ?? []).map(a => a.unitId),
    ...(actor.leads ?? []).map(u => u.unitId),
  ]),
];
/**
 * A person is in the audience by role, by unit or by group (any of). By unit is by any unit they belong to or lead
 * (D160), not only the one they act as: an audience that names a unit reaches the people on it, their second
 * employment there and the manager who is employed elsewhere included. Groups are the provisioned groups' external
 * ids (D68). `organisationInAudiences` in `@clew/db/auth` asks the same of the stored grants.
 */
export const inAudience = (audience: ConnectorAudience, actor: AudiencedActor) =>
  audience.mode === 'all' ||
  !!audience.roles?.includes(actor.role) ||
  (!!audience.units?.length && unitsOf(actor).some(unit => audience.units!.includes(unit))) ||
  !!audience.groups?.some(g => actor.groups?.includes(g));
/**
 * Whether a capability of a connector is one a person may start by themselves, about nobody, as far as its declaration
 * goes (the system design for entrances, section 3): its declaration passes `standsAlone`, and it is not of Clew's own
 * search connector. Whether the person may call it is the registry's (`standaloneActions`, `standaloneAction`).
 */
const startsAlone = (connector: Pick<Connector, 'id'>, capability: Capability) =>
  connector.id !== SEARCH_CONNECTOR && standsAlone(capability);
/** The SHA-256 of some bytes, lower-case hex, as a document descriptor and a file's reference write it. */
const sha256Hex = async (bytes: Uint8Array) =>
  Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256', new Uint8Array(bytes))), b =>
    b.toString(16).padStart(2, '0'),
  ).join('');
/** The bytes a source sent for a document are the ones its descriptor names: size, media type, revision, SHA-256. */
async function verifiedContent(content: DocumentContent, document: DocumentDescriptor) {
  if (
    content.bytes.length !== document.size ||
    content.bytes.length > MAX_DOCUMENT_BYTES ||
    content.mediaType !== document.mediaType ||
    content.revision !== document.revision ||
    (await sha256Hex(content.bytes)) !== document.sha256
  )
    throw new CapabilityError('Dokumentet kunde inte verifieras.', 'unavailable');
}
/** An operation id a tool's start may carry (D179 item 7): what a header holds and the assertion's claim repeats. */
const OPERATION_ID = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,199}$/;
/**
 * What a caller starts a run with (D179 items 6 and 7): the declaration the form was drawn from (`toolDeclaration`,
 * read on the server), the person's answers, the files handed in by slot, and the id of this start, which the caller
 * keeps for a repeat: the same id gives the same run.
 */
export interface ToolStart {
  declaration: ToolDeclaration;
  values: ToolValues;
  files?: ToolFiles;
  operationId: string;
  /**
   * Awaited once every check of the registry's has passed and immediately before the start is sent: the caller's last
   * word, such as the audit row that says a start was sent. When it throws, nothing is sent and its error is thrown.
   */
  beforeDispatch?: () => Promise<void>;
}
/** One file a person hands in for a run (D179 item 11): its slot, its name and media type as given, and its bytes. */
export interface ToolUpload {
  tool: string;
  slot: string;
  name: string;
  mediaType: string;
  bytes: Uint8Array;
}
/** Everything the person may not reach reads like "unknown", so a hidden connector cannot be probed (D23). */
export const UNKNOWN = 'Okänd förmåga.';
/**
 * Whether a capability is one of the three reads its connector's tools profile names (D179): kept apart from every
 * other capability as the installation's reads are (D119), so that a run's result, a declaration and a listing are
 * read only where Clew checks them against the profile.
 */
const profileRead = ({ connector, capability }: { connector: Connector; capability: Capability }) =>
  (!!connector.tools &&
    (capability.name === connector.tools.list ||
      capability.name === connector.tools.describe ||
      capability.name === connector.tools.result)) ||
  // The workbench's three reads that are not drawn (D176 item 5): what a space holds, an inspection and a query.
  (!!connector.workbench &&
    (capability.name === connector.workbench.material ||
      capability.name === connector.workbench.inspect ||
      capability.name === connector.workbench.query));
/**
 * Whether a capability is one of the five reads its connector's workbench profile names (D176 item 5): never listed
 * where a person or a model finds reads (`capabilitiesFor`, `catalogueFor` and all that is drawn from them: the menu,
 * the views, the entrances' catalogue, a search, `Registry.tools`), and never reached by a connector's callback. Of
 * them `bars` and `lines` stay readable by name as the person, so a chart Clew drew under an answer is drawn again.
 */
const workbenchRead = ({ connector, capability }: { connector: Connector; capability: Capability }) =>
  !!connector.workbench && workbenchReads(connector.workbench).includes(capability.name);
/** A `bars` or `lines` answer that says the query could not be drawn (D176 item 5): `{ problem }`, which has no series. */
const chartProblem = ({ connector, capability }: { connector: Connector; capability: Capability }, output: unknown) =>
  !!connector.workbench &&
  (capability.name === connector.workbench.bars || capability.name === connector.workbench.lines) &&
  Value.Check(WorkbenchChartSchema, output) &&
  'problem' in output;
/** The refusal of a capability the person may not know of, the same as of one nobody registered: `not-found`. */
const unknownCapability = () => new CapabilityError(UNKNOWN, 'not-found');
/**
 * What `Registry.header` answers (D88): the holder's header; that the holder refused the person (the protocol's
 * `denied`, with its 403: the content system lists nothing for them); that the holder the person may have did not give
 * one (it threw otherwise, a 401 for Clew's key or assertion included, did not answer in time or answered out of
 * shape); or that no connector gives this person the header.
 */
export type HeaderAnswer =
  | { status: 'answered'; connector: Connector; output: SiteHeaderOutput }
  | { status: 'denied'; connector: Connector }
  | { status: 'failed'; connector: Connector }
  | { status: 'refused' };

export interface RegistryOptions {
  /** Bounded figure fan-out. One total budget includes queued sources; order remains the manifest order. */
  figures?: { concurrency?: number; totalMs?: number };
  /**
   * A draft the scan refused (D35), or a figure's `opens` the registry dropped (D54, topic `figure:<area>`): the server
   * logs it, the connector check fails on it. The other drafts still become cards, the figure is drawn without its link.
   */
  onRefused?: (connectorId: string, topic: string, problem: string) => void;
  /**
   * Who may be asked about (D117): how the caller stands to the people or units an input names. Without it nobody may
   * be asked about anyone: every key is left out and a call that names one is refused, so a registry built without the
   * rule fails closed.
   */
  relations?: RelationResolver;
  /**
   * Whether a reader still stands to the people and units a saved answer is about (D150), as one of the relations its
   * read admitted. Without it nobody stands to anybody, so a registry built without the rule shows no such answer
   * again: it fails closed, as `relations` does.
   */
  stands?: (actor: Actor, subjects: readonly AboutSubject[]) => Promise<boolean[]>;
}

export class Registry implements HoldingsReader {
  private readonly ajv = addFormats(new Ajv({ allErrors: false, strict: false, addUsedSchema: false }));
  private validators = new WeakMap<object, ReturnType<Ajv['compile']>>();
  private refresh: () => Promise<void> = async () => {};
  private connectors = new Map<string, Connector>();
  private capabilities = new Map<string, { connector: Connector; capability: Capability<any, any> }>();
  /**
   * The reads Clew makes as the installation (D119), kept apart from `capabilities`: every person's path looks a name
   * up there, so a name here is as unknown to it as a name nobody declared.
   */
  private installationReads = new Map<string, { connector: Connector; read: InstallationRead<any, any> }>();
  private governed = new Map<string, Governance>();
  /** The inputs of each capability that name an entity (D117), drawn from the declarations at installation. */
  private named = new Map<string, NamedInputs>();
  /** The index from a read to the actions about its records (D137), by name, drawn from the declarations at installation. */
  private records = new Map<string, string[]>();
  /** What `validate` resolved, by the opaque handle it gave out (D117): redeemed once by `run`, for the same call only. */
  private resolutions = new WeakMap<Resolution, { actor: string; name: string; input: string; narrowed: Narrowed }>();
  constructor(private readonly options: RegistryOptions = {}) {}
  /** The inputs of a capability that name a person or a unit, and what it admits (D117); undefined when none does. */
  namedInputs(name: string): NamedInputs | undefined {
    return this.named.get(name);
  }
  /**
   * Who may be asked about, applied to one call (D97 item 8, D117). Every key the input names is resolved against the
   * caller's place in Clew's own directory: a key in `keys` the caller may not ask about is left out, a second spelling of
   * one person is left out, and a key that stays is written as the directory spells it. A single key (`about.param`,
   * `person.param` and the inputs that name a person without declaring it) that the caller may not ask about, or that is
   * not a string, refuses the call as an unknown capability is refused, so the answer never tells whether that person
   * exists; it is checked whether or not the input schema lists it. `about` is what the connector is told: each key sent
   * and its relation. A directory that cannot be read throws `RelationsUnavailableError`, never an empty answer.
   *
   * A relation held by grant (`RELATION_GRANTS`, D121) is admitted only where `granted` says so: the person's own session
   * asked a core connector's read directly (`RunContext.direct`). On any other call it is taken out of what the
   * capability admits before the resolver is asked, so a reader who holds it stands as they would without it.
   */
  private async narrow(
    actor: Actor,
    name: string,
    input: unknown,
    options: { granted?: boolean } = {},
  ): Promise<Narrowed> {
    const declared = this.named.get(name);
    if (!declared) return { input };
    const named = options.granted
      ? declared
      : { ...declared, admits: declared.admits.filter(r => !(RELATION_GRANTS as readonly string[]).includes(r)) };
    if (!input || typeof input !== 'object' || Array.isArray(input)) throw unknownCapability();
    const given = input as Record<string, unknown>;
    if (
      named.keys &&
      given.keys !== undefined &&
      (!Array.isArray(given.keys) || given.keys.some(k => typeof k !== 'string'))
    )
      throw unknownCapability();
    const keys = named.keys ? ((given.keys as string[] | undefined) ?? []) : [];
    const single = named.params.filter(p => given[p] !== undefined);
    if (single.some(p => typeof given[p] !== 'string')) throw unknownCapability();
    if (!named.keys && !single.length) return { input };
    const asked = [...new Set([...keys, ...single.map(p => given[p] as string)])];
    let related: Related[] = [];
    if (asked.length && this.options.relations)
      try {
        related = await this.options.relations(actor, named.entity, asked, named.admits, {
          ids: named.ids,
          ...(named.identifiers.length ? { identifiers: named.identifiers } : {}),
        });
      } catch (cause) {
        throw new RelationsUnavailableError(cause);
      }
    // The resolver answers for the relations admitted; anything else it says is not trusted.
    const found = new Map(related.filter(r => named.admits.includes(r.relation)).map(r => [r.asked, r]));
    // Both are keyed by what a directory calls a person or a unit, which may be any text: a unit whose id is
    // `__proto__` is a unit. On an ordinary object that key is the prototype's setter, so the entry would not be the
    // object's own and would be missing from the body the assertion binds, and its leader refused by the source. A
    // dictionary without a prototype holds every key as its own, and reads a key it lacks as undefined.
    const relations: Record<string, Relation> = Object.create(null);
    // D148: what the capability is told of each unit it is sent. The types it declared, whatever the resolver answered.
    const identifiers: Record<string, UnitIdentifier[]> = Object.create(null);
    // D150: the same people and units by Clew's own key, for whoever keeps what the call answered.
    const subjects = new Map<string, AboutSubject>();
    const tell = (r: Related) => {
      relations[r.key] = r.relation;
      const id = r.id ?? r.key;
      subjects.set(id, { entity: named.entity, id, admits: [...named.admits] });
      const known =
        named.entity === 'unit' ? (r.identifiers ?? []).filter(i => named.identifiers.includes(i.type)) : [];
      if (known.length) identifiers[r.key] = known.map(i => ({ type: i.type, value: i.value }));
    };
    const out: Record<string, unknown> = { ...given };
    if (named.keys) {
      const seen = new Set<string>();
      out.keys = keys.flatMap(k => {
        const r = found.get(k);
        const folded = r && foldSourceKey(named.entity, r.key);
        if (!r || seen.has(folded!)) return [];
        seen.add(folded!);
        tell(r);
        return [r.key];
      });
    }
    for (const p of single) {
      const r = found.get(given[p] as string);
      if (!r) throw unknownCapability();
      out[p] = r.key;
      tell(r);
    }
    return {
      input: out,
      about: { entity: named.entity, relations, ...(Object.keys(identifiers).length ? { identifiers } : {}) },
      ...(subjects.size ? { subjects: [...subjects.values()] } : {}),
    };
  }
  /**
   * Whether the actor stands today to each of these people and units as one of the relations a call about them was
   * made under (D150): what decides whether an answer saved from such a call is shown again. Read from the directory
   * each time, so a person who has another manager, or has left, counts from the next read on. One answer for each
   * subject, in their order. A directory that cannot be read throws, as it does for a call: never "nobody".
   */
  async stands(actor: Actor, subjects: readonly AboutSubject[]): Promise<boolean[]> {
    if (!subjects.length) return [];
    if (!this.options.stands) return subjects.map(() => false);
    try {
      const answers = await this.options.stands(actor, subjects);
      return subjects.map((_, index) => answers[index] === true);
    } catch (cause) {
      throw new RelationsUnavailableError(cause);
    }
  }
  /** What `validate` resolved for exactly this call, once (D117); undefined for anything else, which is resolved again. */
  private redeem(actor: Actor, name: string, input: unknown, resolution: Resolution | undefined) {
    const kept = resolution && this.resolutions.get(resolution);
    if (!kept) return undefined;
    this.resolutions.delete(resolution!);
    return kept.actor === actor.id && kept.name === name && kept.input === JSON.stringify(input)
      ? kept.narrowed
      : undefined;
  }
  private check(connector: Connector) {
    const problems = connectorProblems(connector, schema => this.validator(schema));
    if (problems.length) throw new Error(problems[0]);
    // One name space for both: a person's name and the installation's never collide, whichever connector declares them.
    for (const name of [...connector.capabilities, ...(connector.installation ?? [])].map(c => c.name)) {
      const existing = this.capabilities.get(name) ?? this.installationReads.get(name);
      if (existing && existing.connector.id !== connector.id)
        throw new Error(`Capability ${name} is already registered.`);
    }
  }
  private install(connector: Connector) {
    for (const c of connector.capabilities) this.capabilities.set(c.name, { connector, capability: c });
    for (const r of connector.installation ?? []) this.installationReads.set(r.name, { connector, read: r });
    for (const [name, inputs] of namedInputs(connector)) this.named.set(name, inputs);
    for (const c of connector.capabilities) {
      const record = c.kind === 'read' ? undefined : aboutRecord(c.about)?.record;
      if (record) this.records.set(record, [...(this.records.get(record) ?? []), c.name]);
    }
    this.connectors.set(connector.id, connector);
    return this;
  }
  register(connector: Connector) {
    if (this.connectors.has(connector.id)) throw new Error(`Connector ${connector.id} is already registered.`);
    this.check(connector);
    return this.install(connector);
  }
  /** Remove a connector and its capabilities; cards it pushed stay in the database. Its governance is forgotten too. */
  unregister(id: string) {
    const found = this.connectors.get(id);
    this.governed.delete(id);
    if (!found) return false;
    for (const c of found.capabilities) {
      this.capabilities.delete(c.name);
      this.named.delete(c.name);
      // An action is about a record of its own connector's read (D137): the read's entry goes with the connector.
      this.records.delete(c.name);
    }
    for (const r of found.installation ?? []) this.installationReads.delete(r.name);
    this.connectors.delete(id);
    return true;
  }
  /** Register, replacing an earlier registration with the same id (a refetched manifest, a changed secret). Governance survives. */
  replace(connector: Connector) {
    // Validate the entire replacement before removing the working registration.
    this.check(connector);
    const governance = this.governed.get(connector.id);
    this.unregister(connector.id);
    this.install(connector);
    if (governance) this.governed.set(connector.id, governance);
    return this;
  }
  /** Apply an administrator's decision. Takes effect on the next call; nothing is restarted. */
  govern(id: string, governance: Governance) {
    this.governed.set(id, governance);
    return this;
  }
  governance(id: string): Governance {
    return this.governed.get(id) ?? deniedGovernance();
  }
  /** Installed by composition; a failed refresh aborts the invocation before any source access. */
  setRefresh(refresh: () => Promise<void>) {
    this.refresh = refresh;
  }
  async refreshGovernance() {
    await this.refresh();
  }
  /**
   * Validate an approval without performing its source effect. `pending` names asked properties (D112) the person
   * answers later, when they decide: the input may lack them though the schema requires them, and nothing else.
   * `subjects: false` is for reading what was already decided (D117): who the input names is resolved for a new effect,
   * an approval or a dispatch, not for showing a decision that someone has since moved away from.
   */
  async validate(
    actor: Actor,
    name: string,
    input: unknown,
    pending: readonly string[] = [],
    options: { subjects?: boolean } = {},
  ) {
    await this.refresh();
    const found = this.allowed(actor, name);
    if (!found) throw unknownCapability();
    const asked = new Set((found.capability.asks ?? []).map(a => a.property));
    const waiting = pending.filter(p => asked.has(p));
    if (!this.validator(found.capability.input, waiting)(input))
      throw new CapabilityError('Ogiltig förfrågan till ' + name + '.', 'invalid');
    // A write about someone the person may not ask about is refused before it is approved (D117), as it is when it runs.
    if (options.subjects === false) return found;
    const narrowed = await this.narrow(actor, name, input);
    const resolution = Resolution.issue();
    this.resolutions.set(resolution, { actor: actor.id, name, input: JSON.stringify(input), narrowed });
    return { ...found, resolution };
  }
  private pendingValidators = new WeakMap<object, Map<string, ReturnType<Ajv['compile']>>>();
  private validator(schema: object, pending: readonly string[] = []) {
    if (pending.length) {
      const key = [...pending].sort().join(',');
      const forSchema = this.pendingValidators.get(schema) ?? new Map<string, ReturnType<Ajv['compile']>>();
      this.pendingValidators.set(schema, forSchema);
      let partial = forSchema.get(key);
      if (!partial) {
        const required = (schema as { required?: unknown }).required;
        partial = this.ajv.compile({
          ...JSON.parse(JSON.stringify(schema)),
          ...(Array.isArray(required) ? { required: required.filter(r => !pending.includes(r)) } : {}),
        });
        forSchema.set(key, partial);
      }
      return partial;
    }
    let validator = this.validators.get(schema);
    if (!validator) {
      validator = this.ajv.compile(schema);
      this.validators.set(schema, validator);
    }
    return validator;
  }
  /** Every registered connector, governed or not: for the loader and the administrator, never for a person's page. */
  list() {
    return [...this.connectors.values()];
  }
  connector(id: string) {
    return this.connectors.get(id);
  }
  /**
   * Lookup by name without any check, for validation and routing; `findFor` and `allowed` check it for a person. The
   * reads a connector's tools profile names, and its workbench's `material`, `inspect` and `query`, are not found here
   * (`profileRead`): they are reached only through the tools and the workbench entry points.
   */
  find(name: string) {
    const found = this.capabilities.get(name);
    return found && !profileRead(found) ? found : undefined;
  }
  /** A connector exists for this person: registered, switched on and the person is in its audience. */
  visible(actor: AudiencedActor, connectorId: string) {
    if (!this.connectors.has(connectorId)) return false;
    const g = this.governance(connectorId);
    return g.state === 'enabled' && inAudience(g.audience, actor);
  }
  /**
   * Whether the person is inside a connector's audience (D23), whatever its state: a connector switched off, or no
   * longer registered, is one they may be told is unavailable, where `visible` says it is there for them now. A
   * connector with no governance has the denied default's audience, everyone, as nothing narrows it.
   */
  inAudienceOf(actor: AudiencedActor, connectorId: string) {
    return inAudience(this.governance(connectorId).audience, actor);
  }
  /**
   * Lookup by name for one person: the capability when it exists for them, its connector visible to them and the
   * capability not switched off. Anything else is undefined, as a name nobody registered is, so a hidden capability
   * answers exactly as an unknown one does (D23). The scope is not asked: a person in a connector's audience may learn
   * that its capabilities exist (`catalogueFor` lists them with `inScope`), and `run` answers the scope itself.
   */
  findFor(actor: AudiencedActor, name: string) {
    return this.lookup(actor, name, false);
  }
  /** A capability the person may call: visible connector, capability not switched off, and the connector's own scope. */
  allowed(actor: Actor, name: string) {
    return this.callable(actor, name, false);
  }
  /**
   * `findFor`, with `profile` saying whether the reads a connector's tools profile names, and the three reads of its
   * workbench that are not drawn, are reachable (D179, D176 item 5): only the tools and the workbench entry points pass
   * it. Every other path, a person's own read, a view, the menu, the model, a connector's callback and a nested call,
   * finds them as it finds a name nobody registered. An administrator's switch on one of them still holds.
   */
  private lookup(actor: AudiencedActor, name: string, profile: boolean) {
    const found = this.capabilities.get(name);
    if (!found || (!profile && profileRead(found)) || !this.visible(actor, found.connector.id)) return undefined;
    return this.governance(found.connector.id).capabilities[name]?.enabled === false ? undefined : found;
  }
  private callable(actor: Actor, name: string, profile: boolean) {
    const found = this.lookup(actor, name, profile);
    return found && inScope(found.capability.scope, actor) ? found : undefined;
  }
  /**
   * A system's place in the registration order (D71), which gives its mark the hue; null for Clew's own: a core
   * connector, or one whose row carries no ordinal (a bundled row).
   */
  ordinal(id: string): number | null {
    const connector = this.connectors.get(id);
    if (!connector || connector.kind === 'core') return null;
    return this.governance(id).ordinal ?? null;
  }
  /** The systems a person can see with what their marks need (D71): the source's word and the ordinal, in registration order, Clew's own last. */
  systems(actor: Actor): SystemMark[] {
    return this.listFor(actor)
      .map(c => ({ connector: c.id, source: c.source, ordinal: this.ordinal(c.id) }))
      .sort((a, b) => (a.ordinal ?? Infinity) - (b.ordinal ?? Infinity) || a.connector.localeCompare(b.connector));
  }
  /** The connectors a person can see: what `catalogueFor`, search and the typeahead list. */
  listFor(actor: Actor) {
    return this.list().filter(c => this.visible(actor, c.id));
  }
  /**
   * The registry as a person may know it (`GET /api/connectors`, D23): every connector they can see, with the
   * capabilities that exist for them (`findFor`, so one switched off is left out, as from the tools, the menu and
   * `/api/cap`), each marked with whether its scope lets them call it. The reads of a workbench are not listed (D176
   * item 5): they are the workbench's own.
   */
  catalogueFor(actor: AudiencedActor) {
    return this.listFor(actor).map(connector => ({
      connector,
      capabilities: connector.capabilities
        .filter(c => this.findFor(actor, c.name) && !workbenchRead({ connector, capability: c }))
        .map(capability => ({ capability, inScope: !!this.allowed(actor, capability.name) })),
    }));
  }
  /**
   * The capabilities a person may call, as every list of them is drawn: the menu, the views, the actions that stand
   * alone, a search's sources, `tools` and the entrances' catalogue. The five reads of a workbench are left out (D176
   * item 5): a chart's read is still callable by name (`allowed`), so a chart drawn under an answer is read again.
   */
  capabilitiesFor(actor: Actor) {
    return [...this.capabilities.values()].filter(c => !workbenchRead(c) && this.allowed(actor, c.capability.name));
  }
  /**
   * The handle a connector gets to reach the rest of Clew as one actor: reads and proposals only, scope re-checked. The
   * call is run as a nested one, which refuses an execute on the capability it would run, looked up after its own read
   * of the governance: one that exists for the person then is refused as an execute, and one they may not know of is
   * answered as a name nobody registered (D23). So an execute switched on, let in or registered between the two reads
   * is refused too, and nothing runs.
   */
  clewFor(actor: Actor, context: RunContext = {}, origin?: string): Clew {
    return {
      chain: context.chain ?? [],
      ...(context.signal ? { signal: context.signal } : {}),
      ...(context.operationId ? { operationId: context.operationId } : {}),
      ...(context.caller ? { caller: context.caller } : {}),
      ...(context.forModel ? { forModel: true as const } : {}),
      call: async <O>(name: string, input: unknown = {}) => {
        await this.refresh();
        const owner = origin ? this.connectors.get(origin) : undefined;
        if (origin && (!this.visible(actor, origin) || !(owner?.uses?.includes(name) || owner?.uses?.includes('*'))))
          throw unknownCapability();
        if ((context.chain?.length ?? 0) >= 8 || context.chain?.includes(name))
          throw new CapabilityError('Anropet innehåller en cirkulär förfrågan.', 'invalid');
        const { output } = await this.invoke<O>(
          actor,
          name,
          input,
          {
            authorize: context.authorize,
            delegate: context.delegate,
            chain: context.chain,
            signal: context.signal,
            ...(context.caller ? { caller: context.caller } : {}),
            ...(context.forModel ? { forModel: true } : {}),
            // D150: what a composite read in turn is the outer answer's too.
            ...(context.subjects ? { subjects: context.subjects } : {}),
          },
          true,
        );
        return output;
      },
      ...(context.delegate ? { delegate: context.delegate } : {}),
    };
  }
  /**
   * Run a capability for an actor. Visibility, the capability switch and scope are checked here, so every path (REST,
   * tool, card action, connector callback) is equal. A hidden connector answers exactly as an unknown capability does.
   * Who may be asked about is checked here too (D117): an input that names a person or a unit reaches the connector
   * with only the keys the caller may ask about, and the connector is told how the caller stands to each.
   * The context (the session's delegate) travels into every nested call the capability makes.
   */
  async run<O = unknown>(actor: Actor, name: string, input: unknown, context: RunContext = {}): Promise<O> {
    return (await this.invoke<O>(actor, name, input, context, false)).output;
  }
  /**
   * `run`, with what the call was narrowed to (D117): the input the connector got and what it was told. With `nested`
   * it is a connector's `clew.call`, which reaches another connector's reads and proposals only. Only `clewFor` passes
   * `nested`, so the execution ledger, which runs an approved execute through `run`, never does.
   */
  private async invoke<O>(
    actor: Actor,
    name: string,
    input: unknown,
    context: RunContext,
    nested: boolean,
    profile = false,
  ): Promise<{ output: O; narrowed: Narrowed }> {
    await this.refresh();
    if (context.authorize) await context.authorize();
    const found = this.lookup(actor, name, profile);
    if (!found) throw unknownCapability();
    // What a model is handed (D122 item 4): a capability the administrator keeps from the assistant does not exist for
    // the model's call, nor for a call it makes in turn.
    if (context.forModel && !this.forModel(found.connector.id, name)) throw unknownCapability();
    // On the capability this call would run, by the governance just read: an execute the person may not know of is
    // unknown above, and one they can see is refused here, whenever it came into view.
    if (nested && found.capability.kind === 'execute')
      throw new CapabilityError('En anslutning kan inte utföra åtgärder i en annan anslutning.', 'denied');
    // A person's working material is theirs and the assistant's (D176 item 5): no other connector reads it, a drawn
    // chart's read included, which the person's own path still reaches by name.
    if (nested && workbenchRead(found)) throw unknownCapability();
    if (!inScope(found.capability.scope, actor))
      throw new CapabilityError('Du saknar behörighet för åtgärden.', 'denied');
    if (!this.validator(found.capability.input)(input))
      throw new CapabilityError('Ogiltig förfrågan till ' + name + '.', 'invalid');
    // A relation held by grant (D121) only on the person's own direct read of a core connector's capability, and never
    // for a read the assistant makes, whatever else the context says (D122 item 5).
    const granted = context.direct === true && context.caller === undefined && found.connector.kind === 'core';
    const narrowed =
      this.redeem(actor, name, input, context.resolution) ?? (await this.narrow(actor, name, input, { granted }));
    // D150: whoever keeps the answer is told whom it is about before the source is asked, so an answer that arrives is
    // never kept without them.
    if (typeof context.subjects === 'function' && narrowed.subjects?.length) context.subjects(narrowed.subjects);
    const { resolution: _resolution, direct: _direct, ...carried } = context;
    const clew = this.clewFor(actor, { ...carried, chain: [...(context.chain ?? []), name] }, found.connector.id);
    const output = await found.capability.run(
      actor,
      narrowed.input,
      narrowed.about ? { ...clew, about: narrowed.about } : clew,
    );
    // An answer Clew cannot verify is the source's failure, as if it had not answered.
    if (!this.validator(found.capability.output)(output))
      throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
    // A chart the workbench could not draw says why instead (D176 item 5): its `{ problem }` reaches the workbench's
    // entry point, which hands it back to whoever wrote the query. Read by name it is a view that cannot be drawn.
    const viewError =
      profile && chartProblem(found, output) ? undefined : viewOutputProblem(found.capability.view, output);
    if (viewError) throw new CapabilityError(viewError, 'unavailable');
    // Permission can change while a source is answering. Do not release the result under the old policy.
    await this.refresh();
    if (context.authorize) await context.authorize();
    if (!this.callable(actor, name, profile)) throw unknownCapability();
    if (context.forModel && !this.forModel(found.connector.id, name)) throw unknownCapability();
    return { output: output as O, narrowed };
  }
  /** One of a holder's tools reads (D179 item 2), made as the person by a tools entry point: the one way to reach it. */
  private async profileRun<O>(actor: Actor, name: string, input: unknown, context: RunContext) {
    return this.invoke<O>(actor, name, input, context, false, true);
  }
  /** Metadata and binary bytes share the read's scope and source, with a final descriptor/policy check. */
  async document(actor: Actor, request: DocumentRequest, context: RunContext = {}): Promise<DocumentContent> {
    await this.refresh();
    const initial = this.allowed(actor, request.capability);
    if (initial?.capability.kind !== 'read' || !initial.connector.documents) throw unknownCapability();
    const { output, narrowed } = await this.invoke<Record<string, unknown>>(
      actor,
      request.capability,
      request.input,
      context,
      false,
    );
    const found = this.allowed(actor, request.capability);
    if (found?.connector !== initial.connector) throw unknownCapability();
    const view = found?.capability.view;
    const key = view?.kind === 'document' ? view.body : view?.kind === 'record' ? view.document : undefined;
    const bundle = key ? output[key] : null;
    if (!found?.connector.documents || found.capability.kind !== 'read' || !Value.Check(DocumentBundleSchema, bundle))
      throw new CapabilityError('Dokumentet finns inte.', 'not-found');
    const document = bundle.documents.find(d => d.id === request.document);
    if (
      !document ||
      bundle.ref !== request.ref ||
      bundle.revision !== request.revision ||
      document.revision !== request.documentRevision
    )
      throw new CapabilityError('Underlaget har ändrats. Öppna dokumentet igen.', 'invalid');
    // The bytes are asked for with the input the metadata read was narrowed to, and told the same relations (D117).
    const clew = this.clewFor(actor, context, found.connector.id);
    const content = await found.connector.documents(
      actor,
      { ...request, input: narrowed.input as DocumentRequest['input'] },
      narrowed.about ? { ...clew, about: narrowed.about } : clew,
    );
    await verifiedContent(content, document);
    await this.refresh();
    if (this.allowed(actor, request.capability)?.connector !== found.connector) throw unknownCapability();
    return { ...content, filename: document.filename };
  }
  /**
   * Areas for one actor: one entry per area definition of a visible connector whose roles include the actor's role.
   * Counts are filled in by the caller. `figures: false` skips the figure calls (the administrator's structural preview).
   * `connector` keeps to one connector's areas and `area` to one area of it, so one tile is one read of its source.
   */
  async areas(
    actor: Actor,
    options: { figures?: boolean; connector?: string; area?: string; authorize?: () => Promise<unknown> } = {},
  ): Promise<Omit<Area, 'needsYou' | 'waiting' | 'urgency'>[]> {
    await this.refresh();
    const entries = [...this.connectors.values()].flatMap(connector =>
      (!options.connector || connector.id === options.connector) && this.visible(actor, connector.id)
        ? connector.areas
            .filter(area => area.roles.includes(actor.role) && (!options.area || area.id === options.area))
            .map(area => ({ connector, area }))
        : [],
    );
    const wantsFigure = ({ connector, area }: (typeof entries)[number]) =>
      !!area.figure && options.figures !== false && this.governance(connector.id).areas?.[area.id]?.figure !== false;
    const figures: Array<AreaFigure | null> = entries.map(entry =>
      wantsFigure(entry) ? this.unavailableFigure(entry.connector) : null,
    );
    const queue = entries.map((entry, i) => ({ ...entry, i })).filter(wantsFigure);
    if (queue.length) {
      const controller = new AbortController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const expired = new Promise<undefined>(resolve => {
        timer = setTimeout(() => {
          controller.abort();
          resolve(undefined);
        }, this.options.figures?.totalMs ?? 2000);
      });
      let next = 0;
      const worker = async () => {
        while (!controller.signal.aborted && next < queue.length) {
          const { connector, area, i } = queue[next++]!;
          const clew = this.clewFor(actor, { signal: controller.signal }, connector.id);
          const answer = await Promise.race([
            this.figureOf(actor, connector, area.id, () => area.figure!(actor, clew)),
            expired,
          ]);
          if (!controller.signal.aborted && answer !== undefined) figures[i] = answer;
        }
      };
      try {
        const concurrency = Math.max(1, Math.floor(this.options.figures?.concurrency ?? 4));
        await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker));
      } finally {
        clearTimeout(timer);
      }
    }
    // Recheck the person and every result AFTER the whole batch, including figures that answered early.
    await options.authorize?.();
    await this.refresh();
    return entries.flatMap(({ connector, area }, i) => {
      if (this.connectors.get(connector.id) !== connector || !this.areaOffered(actor, connector.id, area)) return [];
      const figure = wantsFigure({ connector, area }) ? figures[i]! : null;
      return [
        {
          id: area.id,
          title: area.title,
          connector: connector.id,
          source: connector.source,
          ...(area.icon ? { icon: area.icon } : {}),
          figure:
            figure?.opens && !this.allowed(actor, figure.opens.capability) ? { ...figure, opens: undefined } : figure,
          standing: area.standing.flatMap(name => {
            // A read of the workbench stands in no area (D176 item 5): it is the workbench's own.
            const found = this.allowed(actor, name);
            return found && !workbenchRead(found)
              ? [{ capability: name, label: found.capability.title, kind: found.capability.kind }]
              : [];
          }),
          schedules: area.schedules,
        },
      ];
    });
  }
  /** Whether an area exists for this person, the rule `areas` answers by: its connector visible to them, their role among the area's, and, for Clew's own, the area offered to them. */
  private areaOffered(actor: Actor, connectorId: string, area: AreaDefinition) {
    return (
      this.visible(actor, connectorId) && area.roles.includes(actor.role) && (!area.offered || area.offered(actor))
    );
  }
  /**
   * One area of a connector when it exists for this person, by the rule `areas` lists them by, without reading a figure
   * or the governance again: for a count over many people (an audience entrance's "Erbjuds", D178 item 7).
   */
  areaFor(actor: Actor, connectorId: string, areaId: string): AreaDefinition | undefined {
    const area = this.connectors.get(connectorId)?.areas.find(a => a.id === areaId);
    return area && this.areaOffered(actor, connectorId, area) ? area : undefined;
  }
  private unavailableFigure(connector: Connector): AreaFigure {
    return { label: `${connector.source} svarar inte.`, tone: 'warn', unavailable: true };
  }
  /**
   * Why a figure's `opens` may not be a link, or undefined when it may (D54): it names a read of the same connector whose
   * view opens without input, the rule a view in the menu follows (D40).
   */
  figureProblem(connectorId: string, opens: string): string | undefined {
    const found = this.capabilities.get(opens);
    if (!found || found.connector.id !== connectorId)
      return `figure opens ${opens}, which is not a capability of ${connectorId}`;
    if (!menuEligible(found.capability))
      return `figure opens ${opens}, which is not a read with a view that opens without input`;
    return undefined;
  }
  /**
   * One area's figure for one actor (D54): a connector that throws or does not answer is the one warning figure (D8);
   * `opens` stays only when it may be a link and the person may call it, and is resolved to the view's title.
   */
  private async figureOf(
    actor: Actor,
    connector: Connector,
    areaId: string,
    read: () => Promise<Figure | null>,
  ): Promise<AreaFigure | null> {
    let answer: Figure | null;
    try {
      answer = await read();
    } catch {
      return this.unavailableFigure(connector);
    }
    if (!answer) return null;
    const { opens, ...figure } = answer;
    if (!opens) return figure;
    const problem = this.figureProblem(connector.id, opens);
    if (problem) {
      this.options.onRefused?.(connector.id, 'figure:' + areaId, problem);
      return figure;
    }
    const target = this.allowed(actor, opens);
    return target ? { ...figure, opens: { capability: opens, title: target.capability.title } } : figure;
  }
  /**
   * Why a connector's draft may not become a card, or undefined when it may (D35). A card is one system's: every action on
   * it names a capability of the connector that pushed it, with that capability's own kind. Otherwise a connector could put
   * another system's execute on its card, or call an execute a read so the card would run it without a receipt or an audit row.
   */
  draftProblem(connectorId: string, draft: Pick<ThreadDraft, 'actions' | 'items'>): string | undefined {
    // A row may name the person or unit it is about (D97 item 6): a known kind and a key that fits. Clew does not check
    // that the key exists; the index from entity to cards only ever answers for an entity the reader may ask about.
    for (const item of draft.items ?? []) {
      const subject = item.subject as { entity?: unknown; key?: unknown } | undefined;
      if (subject === undefined) continue;
      if (typeof subject?.entity !== 'string' || !isEntityKind(subject.entity))
        return `row ${item.ref} names an entity of an unknown kind`;
      if (typeof subject.key !== 'string' || !subject.key.length || [...subject.key].length > SUBJECT_KEY_MAX)
        return `row ${item.ref} names a ${subject.entity} without a key of 1 to ${SUBJECT_KEY_MAX} characters`;
    }
    for (const a of draft.actions) {
      const found = this.capabilities.get(a.capability);
      if (!found || found.connector.id !== connectorId)
        return `action ${a.id} names ${a.capability}, which is not a capability of ${connectorId}`;
      if (found.capability.kind !== a.kind)
        return `action ${a.id} says ${a.kind}, but ${a.capability} is ${found.capability.kind}`;
      // A review one item at a time (D70) needs items to review and a document to show: a read of the same connector.
      if (a.review && (a.kind !== 'execute' || !a.usesItems))
        return `action ${a.id} asks for a review, which only an execute over the items can have`;
      if (a.preview) {
        const preview = this.capabilities.get(a.preview);
        if (!preview || preview.connector.id !== connectorId)
          return `action ${a.id} names ${a.preview} as preview, which is not a capability of ${connectorId}`;
        if (preview.capability.kind !== 'read')
          return `action ${a.id} names ${a.preview} as preview, which is not a read`;
      }
      if (a.review && !a.preview) return `action ${a.id} asks for a review but names no preview`;
      // A read receipt (D112, amended 2026-11-11) is a write the person makes, with the time of what they acknowledge.
      if (a.acknowledgement !== undefined) {
        if (a.kind !== 'execute') return `action ${a.id} is marked as a read receipt, which only an execute can be`;
        const published = (a.acknowledgement as { publishedAt?: unknown } | null)?.publishedAt;
        if (typeof published !== 'string' || Number.isNaN(Date.parse(published)))
          return `action ${a.id} is a read receipt without the instant it was published`;
      }
      // What the source suggests (D162) is for an ask the person meets on this action: one answer or several, never both.
      if (a.suggested !== undefined) {
        if (a.kind === 'read') return `action ${a.id} suggests answers, which only a propose or an execute asks for`;
        const asked = new Set(asksFor(found.capability, givenBy(found.capability, a)).map(ask => ask.property));
        for (const [property, suggestion] of Object.entries(a.suggested)) {
          if (!asked.has(property))
            return `action ${a.id} suggests an answer for ${property}, which ${a.capability} does not ask for here`;
          const one = suggestion.value !== undefined,
            several = suggestion.options !== undefined;
          if (one === several)
            return `action ${a.id} suggests for ${property} either one value or options, never both and never neither`;
          if (suggestion.more && !several)
            return `action ${a.id} says there are more answers for ${property} without suggesting any`;
          const values = (suggestion.options ?? []).map(option => option.value);
          if (new Set(values).size !== values.length)
            return `action ${a.id} suggests the same option for ${property} twice`;
        }
      }
      // Every property the input requires has someone to fill it (D112): the action's input, the rows, the review or an ask.
      const unfilled = a.kind === 'read' ? undefined : unfilledInput(found.capability, a);
      if (unfilled)
        return `action ${a.id} leaves ${unfilled}, which ${a.capability} requires, to nobody: give it in input, use the rows or ask for it`;
    }
    if (draft.actions.filter(a => a.acknowledgement !== undefined).length > 1)
      return 'more than one action is marked as the read receipt; a work item has one';
    return undefined;
  }
  /** Drafts from every visible connector whose scan is switched on. A draft that breaks the action rule (D35) is refused and reported. */
  async scan(actor: Actor): Promise<Array<ThreadDraft & { connector: string }>> {
    const drafts: Array<ThreadDraft & { connector: string }> = [];
    // A snapshot, as in `areas`: a connector replaced during a scan's await is not scanned twice.
    for (const m of [...this.connectors.values()]) {
      const clew = this.clewFor(actor, {}, m.id);
      if (!m.scan || !this.visible(actor, m.id) || !this.governance(m.id).scanEnabled) continue;
      const result = await m.scan(actor, clew);
      for (const d of Array.isArray(result) ? result : result.drafts) {
        const problem = this.draftProblem(m.id, d);
        if (problem) {
          this.options.onRefused?.(m.id, d.topic, problem);
          continue;
        }
        drafts.push({ ...d, connector: m.id });
      }
    }
    return drafts;
  }
  /**
   * One connector's scan for one actor. A connector that acts as the person (D26) is scanned only with a token from the
   * person's own session, obtained here first: without a delegate in `context`, or when the session yields no token, it
   * answers `authorization-required` and is never called. The delegate travels into the scan like any run's (`clewFor`).
   */
  async scanOne(actor: Actor, connectorId: string, context: RunContext = {}): Promise<ScanObservation> {
    await this.refresh();
    const m = this.connectors.get(connectorId);
    if (!m?.scan || !this.visible(actor, connectorId) || !this.governance(connectorId).scanEnabled)
      throw unknownCapability();
    if (m.delegation && !(context.delegate && (await context.delegate(m.delegation.audience))))
      return {
        drafts: [],
        observation: {
          scope: actor.unitId + ':' + actor.role,
          observedAt: new Date().toISOString(),
          version: '',
          completeness: 'authorization-required',
          exhausted: false,
        },
      };
    const value = await m.scan(actor, this.clewFor(actor, context, m.id));
    const result = Array.isArray(value) ? { drafts: value } : value;
    const drafts = result.drafts.filter(d => !this.draftProblem(m.id, d));
    return {
      ...result,
      drafts,
      ...(drafts.length !== result.drafts.length && result.observation
        ? { observation: { ...result.observation, completeness: 'partial' } }
        : {}),
    };
  }
  /**
   * Whether a composite's source may answer this call: every source the person may use, and for a call whose answer a
   * model is handed (`forModel`, D122 item 4) only one the administrator has not closed to the assistant, by its
   * connector's switch or its own. So what a model reads through `clew.search`, `clew.errands`, `clew.requests` and
   * `clew.news` holds nothing of a closed source: neither its hits or rows nor that it was asked.
   */
  private sourceFor(c: { connector: Connector; capability: Capability }, options: SourceOptions) {
    return !options.forModel || this.forModel(c.connector.id, c.capability.name);
  }
  /** The search sources a person may use (D26): every `<id>.search` read in scope, except the composite itself. */
  searchSources(actor: Actor, options: SourceOptions = {}) {
    return this.capabilitiesFor(actor)
      .filter(c => isSearchSource(c.capability, c.connector.id) && this.sourceFor(c, options))
      .map(c => ({
        name: c.capability.name,
        connectorId: c.connector.id,
        source: c.connector.source,
        ...(c.capability.kinds ? { kinds: c.capability.kinds } : {}),
        ...(this.opens(actor, c.capability) ? { open: this.opens(actor, c.capability)! } : {}),
      }));
  }
  /**
   * The errand sources a person may use (D35, D89): every `<id>.errands` read in scope, with the read a row of it opens.
   * The name is tested before the scope: `clew.errands` is in scope only for a person with a source, so its own scope
   * asks this, and must never be asked from here.
   */
  errandSources(actor: Actor, options: SourceOptions = {}) {
    return [...this.capabilities.values()]
      .filter(
        c =>
          isErrandSource(c.capability, c.connector.id) &&
          !!this.allowed(actor, c.capability.name) &&
          this.sourceFor(c, options),
      )
      .map(c => ({
        name: c.capability.name,
        connectorId: c.connector.id,
        source: c.connector.source,
        ...(this.opens(actor, c.capability) ? { open: this.opens(actor, c.capability)! } : {}),
      }));
  }
  /**
   * The request sources a person may use (D123): every `<id>.requests` read in scope, with the read a row of it opens.
   * As in `errandSources`, the name is tested before the scope: `clew.requests` is in scope only for a person with a
   * source, so its own scope asks this, and must never be asked from here.
   */
  requestSources(actor: Actor, options: SourceOptions = {}) {
    return [...this.capabilities.values()]
      .filter(
        c =>
          isRequestSource(c.capability, c.connector.id) &&
          !!this.allowed(actor, c.capability.name) &&
          this.sourceFor(c, options),
      )
      .map(c => ({
        name: c.capability.name,
        connectorId: c.connector.id,
        source: c.connector.source,
        ...(this.opens(actor, c.capability) ? { open: this.opens(actor, c.capability)! } : {}),
      }));
  }
  /**
   * The news sources a person may read (D112, amended 2026-11-11): every `<id>.news` read in scope, with the read a row
   * of it opens in Clew. As in `errandSources`, the name is tested before the scope: `clew.news` is in scope only for a
   * person with a source, so its own scope asks this, and must never be asked from here.
   */
  newsSources(actor: Actor, options: SourceOptions = {}) {
    return [...this.capabilities.values()]
      .filter(
        c =>
          isNewsSource(c.capability, c.connector.id) &&
          !!this.allowed(actor, c.capability.name) &&
          this.sourceFor(c, options),
      )
      .map(c => ({
        name: c.capability.name,
        connectorId: c.connector.id,
        source: c.connector.source,
        ...(this.opens(actor, c.capability) ? { open: this.opens(actor, c.capability)! } : {}),
      }));
  }
  /**
   * The reads about an entity kind a person may call (D97), connector by connector and by name within one, with what the
   * entities module places them by: the view as the person gets it (a row's `open` only when they may call that read),
   * how many keys one call takes, the administrator's lens and column (a column only while its field is in the view),
   * and the reads that answer its rows without keys (`byKey`, D127) the person may call. As in `errandSources`, `about`
   * is tested before the scope and Clew's core connector is skipped: a core
   * capability's scope may ask the registry, and must never be asked from here.
   */
  aboutReads(actor: Actor, entity: EntityKind): AboutRead[] {
    return this.aboutCapabilities(actor, entity, true).flatMap(({ connector, capability }) => {
      const view = capability.view;
      if (view?.kind !== 'table' && view?.kind !== 'list') return [];
      const { open: _open, ...rest } = view;
      const open = this.opens(actor, capability);
      const choice = this.governance(connector.id).capabilities[capability.name];
      const column = choice?.column && view.fields.some(f => f.key === choice.column) ? choice.column : undefined;
      const declared = (capability.input as { properties?: { keys?: { maxItems?: unknown } } }).properties?.keys
        ?.maxItems;
      // The connector's reads that answer the same rows without keys (D127), those the person may call.
      const overviews = connector.capabilities
        .filter(
          c =>
            (c.view?.kind === 'table' || c.view?.kind === 'list') &&
            c.view.byKey === capability.name &&
            !!this.allowed(actor, c.name),
        )
        .map(c => c.name);
      return [
        {
          name: capability.name,
          connectorId: connector.id,
          source: connector.source,
          title: capability.title,
          view: { ...rest, ...(open ? { open } : {}) } as View,
          ...(aboutEntity(capability.about)?.page ? { page: aboutEntity(capability.about)!.page! } : {}),
          ...(overviews.length ? { overviews } : {}),
          batch:
            typeof declared === 'number' && declared >= 1
              ? Math.min(ENTITY_KEYS_MAX, Math.floor(declared))
              : ENTITY_KEYS_MAX,
          lens: choice?.lens === true,
          ...(column ? { column } : {}),
          ...(connector.kind === 'core' ? { core: true as const } : {}),
          admits: this.named.get(capability.name)?.admits ?? [],
        },
      ];
    });
  }
  /** The proposes and executes about an entity kind a person may call (D97), in the order of `aboutReads`, each with the input property that takes the key. */
  aboutActions(actor: Actor, entity: EntityKind): AboutAction[] {
    return this.aboutCapabilities(actor, entity, false).flatMap(({ connector, capability }) => {
      const param = aboutEntity(capability.about)?.param;
      return capability.kind !== 'read' && param
        ? [
            {
              name: capability.name,
              connectorId: connector.id,
              source: connector.source,
              title: capability.title,
              kind: capability.kind,
              param,
              path: pathOf(capability, [param])!,
              ...(connector.kind === 'core' ? { core: true as const } : {}),
              admits: this.named.get(capability.name)?.admits ?? [],
            },
          ]
        : [];
    });
  }
  /**
   * The proposes and executes about the records of one read that a person may call (D137), by name: the index from the
   * read to the actions about its records, each kept only where the person may call it (its connector switched on and
   * visible to them, the capability not switched off, its scope) and only while they may call the read itself. Whether
   * they can make the read with a given record's input is the caller's to find out; this answers the same for every
   * record of the read. Clew's core connector is skipped, as in `aboutCapabilities`.
   */
  recordActions(actor: Actor, read: string): RecordAboutAction[] {
    const record = this.allowed(actor, read);
    if (!record || record.capability.kind !== 'read' || record.connector.id === SEARCH_CONNECTOR) return [];
    return (this.records.get(read) ?? [])
      .flatMap(name => {
        const found = this.capabilities.get(name);
        const about = aboutRecord(found?.capability.about);
        if (
          !found ||
          !about ||
          about.record !== read ||
          found.connector !== record.connector ||
          found.capability.kind === 'read' ||
          !this.allowed(actor, name)
        )
          return [];
        const { connector, capability } = found;
        return [
          {
            name,
            connectorId: connector.id,
            source: connector.source,
            title: capability.title,
            kind: capability.kind as 'propose' | 'execute',
            params: { ...about.params },
            path: pathOf(capability, Object.keys(about.params))!,
            ...(connector.kind === 'core' ? { core: true as const } : {}),
          },
        ];
      })
      .sort((a, b) => compare(a.name, b.name));
  }
  private aboutCapabilities(actor: Actor, entity: EntityKind, reads: boolean) {
    return [...this.capabilities.values()]
      .filter(
        c =>
          aboutEntity(c.capability.about)?.entity === entity &&
          (c.capability.kind === 'read') === reads &&
          c.connector.id !== SEARCH_CONNECTOR &&
          !!this.allowed(actor, c.capability.name),
      )
      .sort((a, b) => compare(a.connector.id, b.connector.id) || compare(a.capability.name, b.capability.name));
  }
  /**
   * The one system that answers the talks profile for this person (D96 item 9). A connector is a candidate when the
   * person may call its `<id>.talks` or its `<id>.commitments`: the round is often a manager's read while everyone reads
   * their own action points, so an employee gets the system through the second alone. Of the candidates the built-in
   * `TALKS_CONNECTOR` answers; otherwise the single other one does. When several others qualify none answers, and each
   * of them is reported through `onRefused` (topic `talks`), since an installation must choose one. The answer names
   * only the reads the person may call. As in `errandSources`, the name is tested before the scope, so the composites
   * `clew.talks` and `clew.commitments` may ask this from their own scope.
   */
  talkSource(actor: Actor): TalkSource | undefined {
    const reads = new Map<string, { connector: Connector; talks?: string; commitments?: string }>();
    for (const c of this.capabilities.values()) {
      const id = c.connector.id;
      const which = isTalkSource(c.capability, id)
        ? 'talks'
        : isCommitmentSource(c.capability, id)
          ? 'commitments'
          : undefined;
      if (!which || !this.allowed(actor, c.capability.name)) continue;
      reads.set(id, { connector: c.connector, ...reads.get(id), [which]: c.capability.name });
    }
    const builtIn = reads.get(TALKS_CONNECTOR);
    const others = [...reads.keys()].filter(id => id !== TALKS_CONNECTOR).sort();
    if (!builtIn && others.length > 1) {
      for (const id of others)
        this.options.onRefused?.(
          id,
          'talks',
          `several connectors answer the talks profile (${others.join(', ')}); none is used until one remains`,
        );
      return undefined;
    }
    const chosen = builtIn ?? (others[0] === undefined ? undefined : reads.get(others[0]));
    if (!chosen) return undefined;
    return {
      builtIn: chosen.connector.id === TALKS_CONNECTOR,
      connectorId: chosen.connector.id,
      source: chosen.connector.source,
      ...(chosen.talks ? { talks: chosen.talks } : {}),
      ...(chosen.commitments ? { commitments: chosen.commitments } : {}),
    };
  }
  /**
   * Every registered `propose` that follows a fact kind (D55) on a connector whose audience the person is inside
   * (`inAudienceOf`), whether or not they may call it now: the job assembler classifies an administrator's binding
   * against it, so a follower out of scope, switched off or on a connector switched off is named as unavailable, never
   * silently skipped. A follower of a connector whose audience leaves the person out is not answered, so its id, name
   * and capability never reach them (D23).
   */
  followers(actor: AudiencedActor, kind: string): FollowerRef[] {
    return [...this.capabilities.values()]
      .filter(
        c =>
          c.capability.kind === 'propose' &&
          c.capability.follows?.includes(kind) &&
          this.inAudienceOf(actor, c.connector.id),
      )
      .map(c => ({
        name: c.capability.name,
        connectorId: c.connector.id,
        source: c.connector.source,
        follows: c.capability.follows!,
        available: !!this.allowed(actor, c.capability.name),
      }));
  }
  /** Whether an enabled connector still creates this fact kind (D55). A binding on a kind nobody creates is degraded. */
  offered(kind: string) {
    return [...this.connectors.values()].some(
      c => this.governance(c.id).state === 'enabled' && c.facts?.some(f => f.kind === kind),
    );
  }
  /**
   * The connectors that answer the holdings profile for the installation (D108 item 9, D119): enabled, declaring
   * `<id>.holdings` under `installation`, the read not switched off. By connector id. The call itself names nobody,
   * so no audience narrows it; what it answers is about people, so the competence register keeps a row only for a
   * person inside the connector's audience (D23, composition's `admitted`).
   */
  async holdingsSources(): Promise<HoldingsSource[]> {
    await this.refresh();
    return [...this.installationReads.values()]
      .filter(
        ({ connector, read }) => read.name === connector.id + '.holdings' && this.answers(connector.id, read.name),
      )
      .map(({ connector }) => ({ connectorId: connector.id, source: connector.source }))
      .sort((a, b) => compare(a.connectorId, b.connectorId));
  }
  /**
   * One page of every holding one source has, read as the installation (D119): `{}` for the first page, `{ cursor }`
   * with the `next` of the page before. Validated against the read's declaration and the profile; refused with
   * `InstallationReadError` in the protocol's error kinds. The core's alone: no person's path leads here.
   */
  async readHoldings(
    connectorId: string,
    cursor?: string,
    options: { signal?: AbortSignal } = {},
  ): Promise<HoldingsOutput> {
    return this.asInstallation<HoldingsOutput>(
      connectorId + '.holdings',
      cursor === undefined ? {} : { cursor },
      options,
    );
  }
  /** Whether a connector answers one of its installation reads now: enabled, and the read not switched off (D23, D119). */
  private answers(connectorId: string, name: string) {
    const governance = this.governance(connectorId);
    return governance.state === 'enabled' && governance.capabilities[name]?.enabled !== false;
  }
  /**
   * Run a read the installation makes itself (D119). The one way into `installationReads`, and private: a person's path
   * (`run`, `validate`, `document`, `clewFor`, `scan`, `header`) never comes here, and this never takes an actor, so
   * nothing a person, the model or a connector sends can name such a read. The input and the answer are checked against
   * the declaration and the profile, and the governance again after the answer, as a person's call is.
   */
  private async asInstallation<O>(name: string, input: unknown, context: { signal?: AbortSignal }): Promise<O> {
    await this.refresh();
    const found = this.installationReads.get(name);
    if (!found || !this.answers(found.connector.id, name)) throw new InstallationReadError('not-found', UNKNOWN);
    const profile = INSTALLATION_PROFILE_SCHEMAS[name.slice(found.connector.id.length + 1)];
    if (!this.validator(found.read.input)(input) || (profile && !this.validator(profile.input)(input)))
      throw new InstallationReadError('invalid', 'Ogiltig förfrågan till ' + name + '.');
    let output: unknown;
    try {
      output = await found.read.run(input, context.signal ? { signal: context.signal } : {});
    } catch (error) {
      if (error instanceof InstallationReadError) throw error;
      throw new InstallationReadError('unavailable', `${found.connector.source} svarar inte just nu.`);
    }
    if (!this.validator(found.read.output)(output) || (profile && !this.validator(profile.output)(output)))
      throw new InstallationReadError('unknown', 'Källans svar kunde inte verifieras.');
    // An administrator can switch the connector off while it answers: nothing is released under the old decision.
    await this.refresh();
    if (this.installationReads.get(name)?.connector !== found.connector || !this.answers(found.connector.id, name))
      throw new InstallationReadError('not-found', UNKNOWN);
    return output as O;
  }
  /** The read a row of this capability's view opens (D38), when the person may call it. */
  private opens(actor: Actor, capability: Capability): ViewOpen | undefined {
    const view = capability.view;
    const open = view && (view.kind === 'table' || view.kind === 'list') ? view.open : undefined;
    return open && this.allowed(actor, open.capability) ? open : undefined;
  }
  /**
   * A capability's view as the browser draws it (D38): the declaration, whose it is, a row's `open` only when the person
   * may call that read, and whether a row can be chipped (the connector is a search source, so `<id>.fetch` reads a ref back).
   */
  viewFor(actor: Actor, name: string): PanelViewSpec | undefined {
    const found = this.allowed(actor, name);
    const view = found?.capability.view;
    if (!found || !view) return undefined;
    const rows = view.kind === 'table' || view.kind === 'list';
    const chip =
      rows &&
      !!view.ref &&
      !!this.allowed(actor, found.connector.id + '.fetch') &&
      this.searchSources(actor).some(s => s.connectorId === found.connector.id);
    const { open: _open, ...rest } = view as View & { open?: ViewOpen };
    const open = this.opens(actor, found.capability);
    return {
      ...rest,
      ...(open ? { open } : {}),
      capability: name,
      connector: found.connector.id,
      source: found.connector.source,
      chip,
      ...(rows && found.connector.kind === 'core' ? { rowViews: true } : {}),
      // Who owns the data (D3): anything but Clew's own domain lives in the system it was read from.
      ...(found.connector.kind !== 'core' ? { external: true } : {}),
    } as PanelViewSpec;
  }
  /** A connector whose assistants this person may list and ask, by the governance as it stands. */
  private assistantsHolder(actor: AudiencedActor, connectorId: string) {
    const connector = this.connectors.get(connectorId);
    return connector?.assistants && this.visible(actor, connectorId) && this.allowed(actor, connector.assistants.list)
      ? connector
      : undefined;
  }
  /** What one holder lists for the person now, read as the person; out of shape is the source's failure. */
  private async listedAssistants(actor: AudiencedActor, holder: Connector, context: RunContext) {
    const answer = await this.run<unknown>(actor, holder.assistants!.list, {}, context);
    if (!Value.Check(SourceAssistantsOutputSchema, answer)) {
      const problem = contractProblems(SourceAssistantsOutputSchema, answer, 1)[0];
      this.options.onRefused?.(
        holder.id,
        'assistants',
        `answer is not a SourceAssistantsOutput: ${problem?.path ?? '/'} ${problem?.message ?? ''}`.trim(),
      );
      throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
    }
    return answer.assistants;
  }
  /**
   * The assistants of other systems a person may hand a conversation to: every connector with the assistants profile
   * that is visible to them and whose listing read they may call, asked as the person, each within `budgetMs`. A source
   * that refuses, fails or does not answer in time contributes nothing, as a news source does; a failed live authority
   * check is the caller's and is thrown. `id` is `<connector id>:<the source's ref>`.
   */
  async assistantsFor(actor: AudiencedActor, context: RunContext = {}, budgetMs = 4000): Promise<HandoverAssistant[]> {
    return (await this.assistantsListed(actor, context, budgetMs)).assistants;
  }
  /**
   * `assistantsFor`, and whether every source answered: `complete` is false when a source failed, answered out of
   * shape or ran out of the budget and so listed nothing, so a caller that keeps the answer for a while knows not to.
   * `silent` names those sources, each one the person may have assistants from, so it tells them of no system they
   * may not know (D23).
   */
  async assistantsListed(
    actor: AudiencedActor,
    context: RunContext = {},
    budgetMs = 4000,
  ): Promise<{
    assistants: HandoverAssistant[];
    complete: boolean;
    silent: Array<{ connector: string; source: string }>;
  }> {
    await this.refresh();
    const silent: Array<{ connector: string; source: string }> = [];
    let authorityFailed = false;
    const authorize = context.authorize;
    const guarded: RunContext = {
      ...context,
      signal: AbortSignal.any([AbortSignal.timeout(budgetMs), ...(context.signal ? [context.signal] : [])]),
      authorize:
        authorize &&
        (async () => {
          try {
            return await authorize();
          } catch (error) {
            authorityFailed = true;
            throw error;
          }
        }),
    };
    const holders = this.list().filter(c => this.assistantsHolder(actor, c.id));
    const lists = await Promise.all(
      holders.map(async holder => {
        try {
          const listed = await this.listedAssistants(actor, holder, guarded);
          return listed.map((a: SourceAssistant): HandoverAssistant => ({
            id: `${holder.id}:${a.ref}`,
            name: a.name,
            ...(a.description ? { description: a.description } : {}),
            source: holder.source,
          }));
        } catch (error) {
          if (authorityFailed) throw error;
          silent.push({ connector: holder.id, source: holder.source });
          return [];
        }
      }),
    );
    return { assistants: lists.flat(), complete: silent.length === 0, silent };
  }
  /**
   * Send a person's question to one assistant of another system and yield its answer as it is written. Everything a
   * capability's run checks is checked here, since this is no capability: the connector is visible to the person and
   * its listing read switched on and in their scope; the person's live authority holds; and the assistant is one the
   * source lists for them now, read again for this question, so an assistant withdrawn in the source cannot be asked
   * by its old key. Events out of the profile's shape are the source's failure. The governance and the authority are
   * read again before the final event is released, so a turn whose permission ended while it was answered is refused
   * and its caller stores nothing. Yields `text` and `source` events and ends with exactly one `done` or `handback`
   * (the assistant returning the conversation, D125 item 12); an `error` event, or a stream that ends without one, is
   * thrown as a `CapabilityError` with the protocol's code.
   */
  async *ask(
    actor: AudiencedActor,
    assistant: string,
    ask: Omit<AssistantAsk, 'assistant'>,
    context: RunContext = {},
  ): AsyncGenerator<AssistantAskEvent, void, void> {
    await this.refresh();
    if (context.authorize) await context.authorize();
    const cut = assistant.indexOf(':');
    const ref = assistant.slice(cut + 1);
    const holder = cut > 0 ? this.assistantsHolder(actor, assistant.slice(0, cut)) : undefined;
    if (!holder) throw unknownCapability();
    const { resolution: _resolution, direct: _direct, caller: _caller, ...carried } = context;
    const listed = await this.listedAssistants(actor, holder, carried);
    if (!listed.some(a => a.ref === ref)) throw new CapabilityError('Assistenten finns inte längre.', 'not-found');
    const clew = this.clewFor(actor, carried, holder.id);
    let ended = false;
    for await (const event of holder.assistants!.ask(actor, { ...ask, assistant: ref }, clew)) {
      if (!Value.Check(AssistantAskEventSchema, event)) {
        this.options.onRefused?.(holder.id, 'ask', 'event is not an AssistantAskEvent');
        throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
      }
      if (event.type === 'error') throw new CapabilityError(askRefusal(event.code, holder.source), event.code);
      if (event.type === 'done' || event.type === 'handback') {
        await this.refresh();
        if (context.authorize) await context.authorize();
        if (this.assistantsHolder(actor, holder.id) !== holder) throw unknownCapability();
        ended = true;
      }
      yield event;
      if (ended) return;
    }
    throw new CapabilityError(`${holder.source} svarade inte färdigt.`, 'unavailable');
  }
  /**
   * A connector whose tools this person may list and run (D179 item 1): the connector visible to them and its listing
   * read switched on and in their scope. Who may call the `list` read is who has tools.
   */
  private toolsHolder(actor: AudiencedActor, connectorId: string) {
    const connector = this.connectors.get(connectorId);
    return connector?.tools && this.visible(actor, connectorId) && this.callable(actor, connector.tools.list, true)
      ? (connector as Connector & { tools: ToolsProfile })
      : undefined;
  }
  /**
   * The systems that give this person tools now (D179 item 1), by the governance as it stands, without asking them:
   * an installation where none does has no tools and says so where one would stand (D175 item 10). `forModel`: only
   * those whose tools a model may know of (`toolsOpenToModel`), as the assistant's index names them (D176 item 4).
   */
  toolSources(
    actor: AudiencedActor,
    options: { forModel?: boolean } = {},
  ): Array<{ connector: string; source: string }> {
    return this.list()
      .filter(c => this.toolsHolder(actor, c.id) && (!options.forModel || this.toolsOpenToModel(c.id)))
      .map(c => ({ connector: c.id, source: c.source }));
  }
  /**
   * Whether the administrator lets a model know of a connector's tools (D176 item 4, D122 item 4): the connector's
   * assistant switch and its listing read's own, since what a model is told of a tool is what that read lists. One
   * rule for every place a model hears of a tool: the index, a search of the catalogue and an entrance's page. A
   * connector without the tools profile has none to know of.
   */
  toolsOpenToModel(connectorId: string): boolean {
    const tools = this.connectors.get(connectorId)?.tools;
    return !!tools && this.forModel(connectorId, tools.list);
  }
  /**
   * Whether Clew's assistant may consult a connector's assistants in the middle of its turn without the person being
   * asked first (D177 item 9): the administrator's switch on the assistants profile's listing read (`consult: true`),
   * and the model may have what that connector's assistants answer, by the connector's assistant switch and the listing
   * read's own (D122 item 4), since a consulted answer is handed to Clew's model as material. A connector without the
   * profile, a manifest approved without it included, has none to consult.
   */
  consultsUnasked(connectorId: string): boolean {
    const assistants = this.connectors.get(connectorId)?.assistants;
    return (
      !!assistants &&
      this.governance(connectorId).capabilities[assistants.list]?.consult === true &&
      this.forModel(connectorId, assistants.list)
    );
  }
  /**
   * A run, its state, its result, a release, a file, a document and a declaration with its version are never the
   * model's (D179 item 6, as amended by D176), whoever calls: what a model is given of a tool's form is
   * `toolFormForModel`'s, and of the listing `toolsForModel`'s.
   */
  private notForModel(context: RunContext) {
    if (context.forModel || context.caller) throw unknownCapability();
  }
  /**
   * The holder of one tools call, with the governance and the person's live authority read first: a connector the
   * person may not have tools from answers as a name nobody registered does (D23).
   */
  private async toolsCall(actor: AudiencedActor, connectorId: string, context: RunContext) {
    await this.refresh();
    if (context.authorize) await context.authorize();
    const holder = this.toolsHolder(actor, connectorId);
    if (!holder) throw unknownCapability();
    const { resolution: _resolution, direct: _direct, subjects: _subjects, ...carried } = context;
    return { holder, carried, clew: this.clewFor(actor, carried, holder.id) };
  }
  /** Permission can change while a source answers: nothing is handed on under the old policy. */
  private async toolsStill(actor: AudiencedActor, holder: Connector, context: RunContext) {
    await this.refresh();
    if (context.authorize) await context.authorize();
    if (this.toolsHolder(actor, holder.id) !== holder) throw unknownCapability();
  }
  /** What one holder lists for the person now, read as the person; out of shape is the source's failure. */
  private async listedTools(actor: AudiencedActor, holder: Connector, context: RunContext): Promise<SourceTool[]> {
    const { output: answer } = await this.profileRun<unknown>(actor, holder.tools!.list, {}, context);
    if (!Value.Check(SourceToolsOutputSchema, answer)) {
      const problem = contractProblems(SourceToolsOutputSchema, answer, 1)[0];
      this.options.onRefused?.(
        holder.id,
        'tools',
        `listing is not a SourceToolsOutput: ${problem?.path ?? '/'} ${problem?.message ?? ''}`.trim(),
      );
      throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
    }
    return answer.tools;
  }
  /**
   * The tools a person may run now (D179 items 1 and 2): every connector with the tools profile that is visible to
   * them and whose listing read they may call, asked as the person, each within `budgetMs`. A source that refuses,
   * fails or does not answer in time contributes nothing and makes `complete` false, so a caller that keeps the answer
   * for a while knows not to; a failed live authority check is the caller's and is thrown. A tool placed somewhere is
   * checked with `toolDeclaration`, never looked for here.
   */
  async toolsListed(
    actor: AudiencedActor,
    context: RunContext = {},
    budgetMs = 4000,
    options: { forModel?: boolean } = {},
  ): Promise<{ tools: ListedTool[]; complete: boolean }> {
    await this.refresh();
    let complete = true;
    let authorityFailed = false;
    const authorize = context.authorize;
    const guarded: RunContext = {
      ...context,
      signal: AbortSignal.any([AbortSignal.timeout(budgetMs), ...(context.signal ? [context.signal] : [])]),
      authorize:
        authorize &&
        (async () => {
          try {
            return await authorize();
          } catch (error) {
            authorityFailed = true;
            throw error;
          }
        }),
    };
    // For a model (D176 item 4) a connector the administrator has closed to the assistant, by its switch or its
    // listing read's own, is not asked at all (D122 item 4).
    const holders = this.list().filter(
      c => this.toolsHolder(actor, c.id) && (!options.forModel || this.toolsOpenToModel(c.id)),
    );
    const lists = await Promise.all(
      holders.map(async holder => {
        try {
          return (await this.listedTools(actor, holder, guarded)).map((tool): ListedTool => ({
            connector: holder.id,
            source: holder.source,
            ...tool,
          }));
        } catch (error) {
          if (authorityFailed) throw error;
          complete = false;
          return [];
        }
      }),
    );
    return { tools: lists.flat(), complete };
  }
  /**
   * The tools a person may run as a model is told of them (D176 items 3 and 4, D179 as amended 2026-12-11): each by its
   * connector, its system's label, its `ref`, its name and its description, and nothing else of its listing. Only from
   * connectors the administrator has not closed to the assistant, which are the only ones asked. Of the tools profile a
   * model is given this and one tool's form for a prepared start (`toolFormForModel`); a declaration as the person's
   * page reads it, a run, its result and a file stay refused (`notForModel`).
   */
  async toolsForModel(
    actor: AudiencedActor,
    context: RunContext = {},
    budgetMs = 4000,
  ): Promise<{ tools: ModelListedTool[]; complete: boolean }> {
    // The listing is the assistant's call for the person (D122 item 6), whose answer goes to a model (D122 item 4): a
    // connector closed to the assistant while its source answers lists nothing, since the registry reads the switches
    // again before it hands an answer on (`invoke`).
    const { tools, complete } = await this.toolsListed(
      actor,
      { ...context, caller: 'assistant', forModel: true },
      budgetMs,
      { forModel: true },
    );
    return {
      tools: tools.map(t => ({
        connector: t.connector,
        source: t.source,
        ref: t.ref,
        name: t.name,
        ...(t.description ? { description: t.description } : {}),
      })),
      complete,
    };
  }
  /**
   * Whether a model may be given a connector's tool forms (D176 item 3): it may know of the connector's tools
   * (`toolsOpenToModel`) and the administrator has not closed its `describe` read to the assistant by that read's own
   * switch.
   */
  private formsOpenToModel(connectorId: string): boolean {
    const tools = this.connectors.get(connectorId)?.tools;
    return !!tools && this.toolsOpenToModel(connectorId) && this.forModel(connectorId, tools.describe);
  }
  /**
   * One tool's form as a model is given it to prepare a start (D176 item 3, D179 as amended 2026-12-11): the tool by
   * its connector, its system's label, its `ref`, its name and its description, the form's fields, the file slots by
   * name, label and whether one is required, and the kind of its answer. Not its version, which only a start sends
   * back: the person's page reads the declaration again, as the person, and the person presses Kör. Read as the
   * assistant for the person and for a model (`caller: 'assistant'`, `forModel`), from the `describe` read and nowhere
   * else, with the switches read again before the source is asked and before the answer is handed on; a connector
   * whose tools or forms a model may not have, a tool the person may not run and a ref that is not one answer as a
   * name nobody registered does (D23). A declaration Clew does not take is the source's failure (`unavailable`), as for
   * the person's own read.
   */
  async toolFormForModel(
    actor: AudiencedActor,
    connectorId: string,
    tool: string,
    context: RunContext = {},
  ): Promise<ModelToolForm> {
    const forModel: RunContext = { ...context, caller: 'assistant', forModel: true };
    const { holder, carried } = await this.toolsCall(actor, connectorId, forModel);
    if (!this.formsOpenToModel(holder.id)) throw unknownCapability();
    const declaration = await this.declared(actor, holder, tool, carried);
    await this.toolsStill(actor, holder, forModel);
    if (!this.formsOpenToModel(holder.id)) throw unknownCapability();
    return {
      connector: holder.id,
      source: holder.source,
      ref: declaration.ref,
      name: declaration.name,
      ...(declaration.description ? { description: declaration.description } : {}),
      fields: declaration.fields,
      files: declaration.files.map(slot => ({ name: slot.name, label: slot.label, required: slot.required })),
      answer: declaration.answer.kind,
    };
  }
  /**
   * What one connector lists for the person now (D179 item 2), read as the person and checked against the profile;
   * unlike `toolsListed`, a refusal or a failure is thrown with the protocol's code, so a caller can say which.
   */
  async toolListing(actor: AudiencedActor, connectorId: string, context: RunContext = {}): Promise<SourceTool[]> {
    const { holder } = await this.toolsCall(actor, connectorId, context);
    const tools = await this.listedTools(actor, holder, context);
    await this.toolsStill(actor, holder, context);
    return tools;
  }
  /** One tool's declaration from its holder, as the person; a declaration Clew does not take is the source's failure. */
  private async declared(
    actor: AudiencedActor,
    holder: Connector,
    tool: string,
    context: RunContext,
  ): Promise<ToolDeclaration> {
    if (!Value.Check(ToolRefSchema, tool)) throw new CapabilityError('Verktyget finns inte.', 'not-found');
    const { output: answer } = await this.profileRun<unknown>(actor, holder.tools!.describe, { tool }, context);
    const declaration = answer as ToolDeclaration;
    const problem =
      toolDeclarationProblems(answer)[0] ??
      (declaration.ref !== tool
        ? 'it names another tool than the one asked'
        : declaration.answer.kind === 'document' && !holder.documents
          ? 'it answers documents, and the manifest does not declare documents: true'
          : undefined);
    if (problem) {
      this.options.onRefused?.(holder.id, 'tools', `declaration of ${tool} refused: ${problem}`);
      throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
    }
    return declaration;
  }
  /**
   * One tool's declaration as the person may run it (D179 items 2 to 5), read now: the published version, the form,
   * the file slots and the answer. A declaration over the profile's bounds, one that names another tool, or one that
   * answers documents from a connector without the documents route is refused as the source failing (`unavailable`)
   * and reported through `onRefused`, never passed on.
   */
  async toolDeclaration(
    actor: AudiencedActor,
    connectorId: string,
    tool: string,
    context: RunContext = {},
  ): Promise<ToolDeclaration> {
    this.notForModel(context);
    const { holder, carried } = await this.toolsCall(actor, connectorId, context);
    const declaration = await this.declared(actor, holder, tool, carried);
    await this.toolsStill(actor, holder, context);
    return declaration;
  }
  /**
   * A result out of shape, or not what was declared: reported without a word of its content, and never passed on. The
   * run goes with the refusal when it is known, so the caller can still release it (`ToolAnswerRefusedError`).
   */
  private refusedResult(holder: Connector, problem: string, run?: string): never {
    this.options.onRefused?.(holder.id, 'tools', `result refused: ${problem}`);
    throw new ToolAnswerRefusedError(run);
  }
  /**
   * Why documents of a run's result may not be served: not the run's bundle, a document that is neither PDF nor Word,
   * or, with the declaration, of a media type it does not declare (D179 items 5 and 10). In English, naming no value.
   */
  private documentsProblem(result: ToolResult, run: string, declaration?: ToolDeclaration): string | undefined {
    if (!isToolDocuments(result)) return undefined;
    if (result.ref !== run) return "a run's DocumentBundle has the run as its ref";
    if (result.documents.some(d => !(TOOL_DOCUMENT_MEDIA as readonly string[]).includes(d.mediaType)))
      return 'a document is neither PDF nor Word';
    return declaration ? toolResultProblem(declaration, result, run) : undefined;
  }
  /**
   * Start a run as the person who pressed the button (D179 items 6 and 7): no approval step, never for the model. The
   * answers are checked against the declaration the form was drawn from first, and a refusal names the fields
   * (`ToolRunError`, `invalid`); then the start is sent with `operationId` as `X-Clew-Operation-Id` and the
   * assertion's claim, so the same id gives the same run. A source that answers `invalid` has its declaration read
   * again: another version is `ToolChangedError` with the new declaration, otherwise the source's refusal is thrown
   * with the fields it names. A run that ended within the source's wait carries its result, checked against the
   * declaration; one Clew does not take is `ToolAnswerRefusedError` with the run, so the caller can release it.
   * Nothing of the values or the result is logged or kept here.
   */
  async startTool(actor: AudiencedActor, connectorId: string, start: ToolStart, context: RunContext = {}) {
    this.notForModel(context);
    const { holder, carried, clew } = await this.toolsCall(actor, connectorId, context);
    const { declaration, values, files, operationId } = start;
    if (!OPERATION_ID.test(operationId)) throw new CapabilityError('Ogiltig förfrågan.', 'invalid');
    const problems = [...toolValueProblems(declaration, values), ...toolFilesProblems(declaration, files ?? {})];
    if (problems.length) throw new ToolRunError('Formuläret behöver rättas.', 'invalid', problems);
    const run: ToolRunStart = {
      tool: declaration.ref,
      version: declaration.version,
      values,
      ...(files && Object.keys(files).length ? { files } : {}),
    };
    if (!Value.Check(ToolRunStartSchema, run)) throw new ToolRunError('Formuläret behöver rättas.', 'invalid');
    if (start.beforeDispatch) await start.beforeDispatch();
    let answer: ToolRunAnswer;
    try {
      answer = await holder.tools.start(actor, run, operationId, clew);
    } catch (error) {
      // A run the source named in an answer Clew did not take carries its reference already (the transport's).
      if (error instanceof ToolAnswerRefusedError)
        this.options.onRefused?.(
          holder.id,
          'tools',
          `start refused: ${error.reason ?? 'the answer is not a ToolRunAnswer'}`,
        );
      if (error instanceof CapabilityError && error.code === 'invalid') {
        const now = await this.declared(actor, holder, declaration.ref, carried).catch(() => undefined);
        if (now && now.version !== declaration.version) throw new ToolChangedError(now);
      }
      throw error;
    }
    // From here the source has started the run: whatever withholds its answer carries its reference.
    try {
      if (answer.state === 'done') {
        const problem =
          this.documentsProblem(answer.result, answer.run) ?? toolResultProblem(declaration, answer.result, answer.run);
        if (problem) this.refusedResult(holder, problem, answer.run);
      }
      await this.toolsStill(actor, holder, context);
    } catch (error) {
      throw withToolRun(error, answer.run);
    }
    return answer;
  }
  /** The state of a run, asked as the person who started it (D179 item 8); anyone else is answered `not-found`. */
  async toolState(
    actor: AudiencedActor,
    connectorId: string,
    run: string,
    context: RunContext = {},
  ): Promise<ToolRunState> {
    this.notForModel(context);
    const { holder, clew } = await this.toolsCall(actor, connectorId, context);
    if (!Value.Check(ToolRunRefSchema, run)) throw new CapabilityError('Körningen finns inte.', 'not-found');
    let state: ToolRunState;
    try {
      state = await holder.tools.state(actor, run, clew);
    } catch (error) {
      // Out of shape, its progress included (D179, amended 2026-12-03): reported without a word of the run.
      if (error instanceof ToolAnswerRefusedError)
        this.options.onRefused?.(
          holder.id,
          'tools',
          `state refused: ${error.reason ?? 'the answer is not a ToolRunState'}`,
        );
      throw error;
    }
    await this.toolsStill(actor, holder, context);
    return state;
  }
  /**
   * A run's result, read as the person who started it through the `result` read (D179 items 2 and 10): checked
   * against the profile, a DocumentBundle's `ref` the run and its documents PDF or Word, and, with the declaration as
   * it is now, against what it declares. A result that does not fit the declaration is `ToolAnswerRefusedError`; when
   * `version`, the version the run was started from, is given and the declaration names another, it is
   * `ToolChangedError` instead: the tool was published again since, and the person runs it again. A run that is erased
   * answers `not-found`, which a page says as erased and not as an error.
   */
  async toolResult(
    actor: AudiencedActor,
    connectorId: string,
    request: { run: string; declaration?: ToolDeclaration; version?: string },
    context: RunContext = {},
  ): Promise<ToolResult> {
    this.notForModel(context);
    const { holder, carried } = await this.toolsCall(actor, connectorId, context);
    if (!Value.Check(ToolRunRefSchema, request.run)) throw new CapabilityError('Körningen finns inte.', 'not-found');
    const { output: answer } = await this.profileRun<unknown>(
      actor,
      holder.tools.result,
      { run: request.run },
      carried,
    );
    if (!Value.Check(ToolResultSchema, answer))
      this.refusedResult(holder, 'the answer is not a ToolResult', request.run);
    const result = answer as ToolResult;
    const problem = this.documentsProblem(result, request.run);
    if (problem) this.refusedResult(holder, problem, request.run);
    const declared = request.declaration && toolResultProblem(request.declaration, result, request.run);
    if (declared) {
      if (request.version !== undefined && request.version !== request.declaration!.version)
        throw new ToolChangedError(request.declaration!);
      this.refusedResult(holder, declared, request.run);
    }
    await this.toolsStill(actor, holder, context);
    return result;
  }
  /**
   * Release a run (D179 item 9): Clew has what it needs of its result, and the source erases a run that is not kept.
   * Sent as the person who started it. A run that answers `not-found` is erased already, which is what was asked, so it
   * is no error. Whether a run is kept, and so whether to release it at all, is the caller's: Clew sends no release for
   * a kept run.
   */
  async releaseTool(actor: AudiencedActor, connectorId: string, run: string, context: RunContext = {}) {
    this.notForModel(context);
    const { holder, clew } = await this.toolsCall(actor, connectorId, context);
    if (!Value.Check(ToolRunRefSchema, run)) return;
    try {
      await holder.tools.release(actor, run, clew);
    } catch (error) {
      if (error instanceof CapabilityError && error.code === 'not-found') return;
      throw error;
    }
  }
  /**
   * Hand one file in for a run of a tool (D179 items 4 and 11), as the person: the declaration is read again, the
   * file is checked against its slot (size, type, name; a refusal names the slot, `ToolRunError`), and the bytes are
   * sent as the body with the assertion's `file` claim naming the tool, the slot, the file's name and its media type.
   * The answer must name exactly the bytes sent, by size and SHA-256. The bytes are held for the call and kept nowhere.
   */
  async sendToolFile(
    actor: AudiencedActor,
    connectorId: string,
    upload: ToolUpload,
    context: RunContext = {},
  ): Promise<ToolFileReference> {
    this.notForModel(context);
    const { holder, carried, clew } = await this.toolsCall(actor, connectorId, context);
    const declaration = await this.declared(actor, holder, upload.tool, carried);
    const slot = declaration.files.find(s => s.name === upload.slot);
    if (!slot)
      throw new ToolRunError('Formuläret tar inte emot filer här.', 'invalid', [
        { name: upload.slot, message: 'Fältet finns inte i formuläret.' },
      ]);
    const misfit = toolFileFitProblem(slot, {
      name: upload.name,
      mediaType: upload.mediaType,
      size: upload.bytes.byteLength,
    });
    if (misfit) throw new ToolRunError(misfit, 'invalid', [{ name: slot.name, message: misfit }]);
    const claim: ToolFileClaim = {
      tool: declaration.ref,
      slot: slot.name,
      name: upload.name,
      mediaType: upload.mediaType.toLowerCase(),
    };
    if (!Value.Check(ToolFileClaimSchema, claim))
      throw new ToolRunError('Filen går inte att skicka.', 'invalid', [
        { name: slot.name, message: 'Filen går inte att skicka.' },
      ]);
    const file = await holder.tools.file(actor, claim, upload.bytes, clew);
    if (file.size !== upload.bytes.byteLength || file.sha256 !== (await sha256Hex(upload.bytes))) {
      this.options.onRefused?.(holder.id, 'tools', 'a file reference does not name the bytes sent');
      throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
    }
    await this.toolsStill(actor, holder, context);
    return file;
  }
  /**
   * The bytes of one document of a run's result (D179 item 10), through the document route that exists (D79): the
   * `result` read is made again as the same read, its DocumentBundle must have the run as its `ref`, its documents be
   * PDF or Word and, with the declaration, of the media types it declares, and hold the document at the revisions
   * asked; the bytes are fetched with that read as the request's capability and checked against the descriptor (size,
   * media type, revision, SHA-256). A run erased meanwhile answers `not-found`.
   */
  async toolDocument(
    actor: AudiencedActor,
    connectorId: string,
    request: {
      run: string;
      revision: string;
      document: string;
      documentRevision: string;
      declaration?: ToolDeclaration;
    },
    context: RunContext = {},
  ): Promise<DocumentContent> {
    this.notForModel(context);
    const { holder, carried } = await this.toolsCall(actor, connectorId, context);
    if (!holder.documents) throw unknownCapability();
    if (!Value.Check(ToolRunRefSchema, request.run)) throw new CapabilityError('Körningen finns inte.', 'not-found');
    const name = holder.tools.result;
    const { output, narrowed } = await this.profileRun<unknown>(actor, name, { run: request.run }, carried);
    if (!Value.Check(ToolResultSchema, output) || !isToolDocuments(output) || output.ref !== request.run)
      throw new CapabilityError('Dokumentet finns inte.', 'not-found');
    if (request.declaration && request.declaration.answer.kind !== 'document')
      throw new CapabilityError('Dokumentet finns inte.', 'not-found');
    const problem = this.documentsProblem(output, request.run, request.declaration);
    if (problem) this.refusedResult(holder, problem, request.run);
    const descriptor = output.documents.find(d => d.id === request.document);
    if (!descriptor || output.revision !== request.revision || descriptor.revision !== request.documentRevision)
      throw new CapabilityError('Underlaget har ändrats. Öppna dokumentet igen.', 'invalid');
    const clew = this.clewFor(actor, carried, holder.id);
    const content = await holder.documents(
      actor,
      {
        capability: name,
        input: narrowed.input as DocumentRequest['input'],
        ref: request.run,
        revision: request.revision,
        document: request.document,
        documentRevision: request.documentRevision,
      },
      narrowed.about ? { ...clew, about: narrowed.about } : clew,
    );
    await verifiedContent(content, descriptor);
    await this.toolsStill(actor, holder, context);
    return { ...content, filename: descriptor.filename };
  }
  /**
   * A connector that is this person's workbench (D176 item 5): one with the profile, switched on, the person in its
   * audience, its `query` read switched on and in their scope, and a model allowed its answers (`forModel` on the
   * `query` read). An administrator who closes the connector or that read to the assistant closes the workbench: what
   * is kept there is kept for the assistant to compute on.
   */
  private workbenchHolder(actor: AudiencedActor, connectorId: string) {
    const connector = this.connectors.get(connectorId);
    return connector?.workbench &&
      this.visible(actor, connectorId) &&
      this.callable(actor, connector.workbench.query, true) &&
      this.forModel(connectorId, connector.workbench.query)
      ? (connector as Connector & { workbench: WorkbenchProfile })
      : undefined;
  }
  /**
   * The connector that is this person's workbench now (D176 item 5), by the governance as it stands and without asking
   * it: of the connectors that are (`workbenchHolder`), the first by id, so two give one answer. Undefined when none
   * is: the person then has nothing to hand a file to, and a read too long for a model is cut as before.
   */
  workbenchFor(actor: AudiencedActor): WorkbenchHolder | undefined {
    const holder = this.list()
      .filter(c => this.workbenchHolder(actor, c.id))
      .sort((a, b) => compare(a.id, b.id))[0];
    return holder ? { connector: holder.id, source: holder.source } : undefined;
  }
  /**
   * The holder of one workbench call, with the governance and the person's live authority read first: a connector
   * that is not the person's workbench answers as a name nobody registered does (D23).
   */
  private async workbenchCall(actor: AudiencedActor, connectorId: string, context: RunContext) {
    await this.refresh();
    if (context.authorize) await context.authorize();
    const holder = this.workbenchHolder(actor, connectorId);
    if (!holder) throw unknownCapability();
    const { resolution: _resolution, direct: _direct, subjects: _subjects, ...carried } = context;
    return { holder, carried, clew: this.clewFor(actor, carried, holder.id) };
  }
  /** Permission can change while the workbench answers: nothing is handed on under the old policy. */
  private async workbenchStill(actor: AudiencedActor, holder: Connector, context: RunContext) {
    await this.refresh();
    if (context.authorize) await context.authorize();
    if (this.workbenchHolder(actor, holder.id) !== holder) throw unknownCapability();
  }
  /** An answer of the workbench out of the profile's shape: reported by its name alone, never with a value. */
  private refusedMaterial(holder: Connector, problem: string): never {
    this.options.onRefused?.(holder.id, 'workbench', problem);
    throw new CapabilityError('Källans svar kunde inte verifieras.', 'unavailable');
  }
  /**
   * Hand one item of working material to the workbench (D176 item 5), as the person: a file they handed in, or the
   * rows of a read as a table in JSON Lines. The item is checked first, a refusal in Swedish for the person (`invalid`):
   * a file by `workbenchFileProblem`, a table at most `WORKBENCH_BYTES_MAX` of `WORKBENCH_TABLE_MEDIA`, and the claim
   * it is named by in the profile's shape (`WorkbenchPutClaim`). The bytes are sent as the body with the assertion's
   * `material` claim naming the space, the kind, the name and the media type. The answer must be a
   * `WorkbenchPutAnswer` whose item names exactly the bytes sent, by size and SHA-256, and the kind and the name sent:
   * anything else is the source failing (`unavailable`), reported through `onRefused` without a word of the item. The
   * source's own refusal (a file it cannot read as a table, a full space) is thrown with its code and its words. The
   * bytes are held for the call and kept nowhere.
   */
  async putMaterial(
    actor: AudiencedActor,
    connectorId: string,
    put: WorkbenchPut,
    context: RunContext = {},
  ): Promise<WorkbenchItem> {
    const { holder, clew } = await this.workbenchCall(actor, connectorId, context);
    const claim: WorkbenchPutClaim = {
      space: put.space,
      kind: put.kind,
      name: put.name,
      mediaType: put.mediaType.toLowerCase(),
    };
    const misfit = workbenchPutProblem(put, claim);
    if (misfit) throw new CapabilityError(misfit, 'invalid');
    const answer = await holder.workbench.put(actor, claim, put.bytes, clew);
    if (!Value.Check(WorkbenchPutAnswerSchema, answer))
      this.refusedMaterial(holder, 'a put answer is not a WorkbenchPutAnswer');
    const { item } = answer as { item: WorkbenchItem };
    if (item.size !== put.bytes.byteLength || item.sha256 !== (await sha256Hex(put.bytes)))
      this.refusedMaterial(holder, 'an item does not name the bytes sent');
    if (item.kind !== put.kind || item.name !== put.name)
      this.refusedMaterial(holder, 'an item names another kind or name than the one sent');
    await this.workbenchStill(actor, holder, context);
    return item;
  }
  /**
   * One of the workbench's reads, as the person (D176 item 5), through the path a profile's read takes
   * (`profileRun`): the input checked against the profile's before the source is asked (`invalid` otherwise, nothing
   * sent), the answer against the profile's after (`unavailable` otherwise, reported through `onRefused` by its shape's
   * name alone). Unlike a run of the tools profile, the assistant may ask it for a model (`caller`, `forModel`): what it
   * answers is small, and the person's own.
   */
  private async workbenchRun<O>(
    actor: AudiencedActor,
    connectorId: string,
    which: WorkbenchRead,
    input: unknown,
    context: RunContext,
  ): Promise<O> {
    const { holder, carried } = await this.workbenchCall(actor, connectorId, context);
    const shape = WORKBENCH_SHAPES[which];
    if (!Value.Check(shape.input, input))
      throw new CapabilityError('Frågan om arbetsmaterialet går inte att ställa.', 'invalid');
    const { output } = await this.profileRun<unknown>(actor, holder.workbench[which], input, carried);
    if (!Value.Check(shape.output, output)) this.refusedMaterial(holder, `${which} answer is not a ${shape.answer}`);
    await this.workbenchStill(actor, holder, context);
    return output as O;
  }
  /** What a space holds now (D176 item 5): its items that still exist, oldest first. Another person's space holds none. */
  async material(
    actor: AudiencedActor,
    connectorId: string,
    space: string,
    context: RunContext = {},
  ): Promise<WorkbenchMaterial> {
    return this.workbenchRun<WorkbenchMaterial>(actor, connectorId, 'material', { space }, context);
  }
  /** What one item's table looks like (D176 item 5): its columns, their types and a short profile, and its first rows. */
  async inspectMaterial(
    actor: AudiencedActor,
    connectorId: string,
    input: WorkbenchInspectInput,
    context: RunContext = {},
  ): Promise<WorkbenchInspection> {
    return this.workbenchRun<WorkbenchInspection>(actor, connectorId, 'inspect', input, context);
  }
  /**
   * One SELECT over an item (D176 item 5), as the table `t`, with the items joined to it under their own names: at most
   * `WORKBENCH_ROWS_MAX` rows, or `{ problem }` in the engine's words for whoever wrote the query to mend it. A problem
   * may quote a value of the table: it is material, never logged and never in an audit row.
   */
  async queryMaterial(
    actor: AudiencedActor,
    connectorId: string,
    input: WorkbenchQueryInput,
    context: RunContext = {},
  ): Promise<WorkbenchResult> {
    return this.workbenchRun<WorkbenchResult>(actor, connectorId, 'query', input, context);
  }
  /**
   * The same query drawn as bars or as lines (D176 item 5): `{ series }`, which the read's own `series` view draws, or
   * `{ problem }`. What is drawn under an answer is read again by its read's name as the person (`run`, `/api/cap`).
   */
  async chartMaterial(
    actor: AudiencedActor,
    connectorId: string,
    chart: 'bars' | 'lines',
    input: WorkbenchChartInput,
    context: RunContext = {},
  ): Promise<WorkbenchChart> {
    if (chart !== 'bars' && chart !== 'lines') throw unknownCapability();
    return this.workbenchRun<WorkbenchChart>(actor, connectorId, chart, input, context);
  }
  /**
   * Erase one item now, or with no `item` the whole space (D176 item 5), as the person. Erasing is never closed to
   * them while the connector is there for them (switched on, in its audience): an administrator who closed the
   * workbench to the assistant has not taken the person's way to remove what they handed in. A space or an item that
   * is gone already, or that is not one, is what was asked, and no error.
   */
  async releaseMaterial(
    actor: AudiencedActor,
    connectorId: string,
    release: WorkbenchRelease,
    context: RunContext = {},
  ): Promise<void> {
    await this.refresh();
    if (context.authorize) await context.authorize();
    const holder = this.connectors.get(connectorId);
    if (!holder?.workbench || !this.visible(actor, connectorId)) throw unknownCapability();
    if (!Value.Check(WorkbenchReleaseSchema, release)) return;
    const { resolution: _resolution, direct: _direct, subjects: _subjects, ...carried } = context;
    try {
      await holder.workbench.release(
        actor,
        { space: release.space, ...(release.item !== undefined ? { item: release.item } : {}) },
        this.clewFor(actor, carried, holder.id),
      );
    } catch (error) {
      if (error instanceof CapabilityError && error.code === 'not-found') return;
      throw error;
    }
  }
  /**
   * Whether the answer of one read may be handed to the workbench as a table when it is too long to hand a model (D176
   * item 5): a read of that connector that answers rows, by a `table` or a `list` view and not one a profile gives a
   * shape of its own (`computableReads`), the administrator's switch "Svar får räknas på" on it (`compute: true`), and a
   * model allowed its answers (`forModel`). By the governance as it stands; no call.
   */
  mayCompute(connectorId: string, capability: string): boolean {
    const connector = this.connectors.get(connectorId);
    return (
      !!connector &&
      this.capabilities.get(capability)?.connector === connector &&
      computableReads(connector).includes(capability) &&
      this.governance(connectorId).capabilities[capability]?.compute === true &&
      this.forModel(connectorId, capability)
    );
  }
  /**
   * The administrator's rule under which Clew's assistant may carry out one action alone for the person who asked (D176
   * item 8, "Får utföras av assistenten"), or undefined when there is none: an `execute` of that connector, registered,
   * the connector switched on and neither the execute nor the execute that undoes it switched off; the execute declares
   * its `undo`; the administrator switched it on (`alone: true`); and the model is allowed what the connector holds
   * (`forModel`). `minutes` is the undo window the connector declares. By the governance as it stands; no call. It is
   * only an answer: it runs nothing, `execute` is never a tool of the model, and whoever acts on it still decides
   * through the execution ledger as the person, with the person's authorization checked at that moment. A stored switch
   * whose declaration a later manifest dropped answers undefined, since the declaration is asked for each time.
   */
  aloneRule(connectorId: string, capability: string): { minutes: number } | undefined {
    const connector = this.connectors.get(connectorId);
    const found = this.capabilities.get(capability);
    if (!connector || found?.connector !== connector || found.capability.kind !== 'execute') return undefined;
    const declared = undoableExecutes(connector).find(u => u.name === capability)?.undo;
    const g = this.governance(connectorId);
    return declared &&
      g.state === 'enabled' &&
      g.capabilities[capability]?.enabled !== false &&
      g.capabilities[declared.capability]?.enabled !== false &&
      g.capabilities[capability]?.alone === true &&
      this.forModel(connectorId, capability)
      ? { minutes: declared.minutes }
      : undefined;
  }
  /** The connector that gives this person the shared header (D88), by the governance as it stands, without asking it. */
  private holderFor(actor: AudiencedActor) {
    const holder = this.list().find(c => c.header && this.governance(c.id).header === true);
    return holder && this.visible(actor, holder.id) && this.allowed(actor, holder.header!) ? holder : undefined;
  }
  /**
   * The connector that gives this person the shared header now (D88), with the governance read again first, and
   * without asking the connector: undefined when no holder is chosen, when the holder is switched off or leaves the
   * person out of its audience, and when its header capability is switched off or outside the person's scope. A caller
   * that keeps a header asks this before it serves one, so a change of who may have the header takes effect at once.
   */
  async headerHolder(actor: AudiencedActor): Promise<Connector | undefined> {
    await this.refresh();
    return this.holderFor(actor);
  }
  /**
   * The shared header a person gets (D88): the answer of the one connector an administrator chose to give it
   * (`Governance.header`), when it is enabled, the person is in its audience and may call its header capability, checked
   * against the protocol's shape. Exclusive, never merged and never inferred. A refusal and a failure are told apart,
   * since a caller keeps a last good header through the one and never past the other: no holder for this person
   * (`headerHolder`), or a holder the person may no longer have once it was asked, is `refused`; the holder's own
   * refusal of the person (the protocol's `denied` with its 403, `remote.ts`) is `denied`, its answer that it lists
   * nothing for them; a holder that throws otherwise, its rejection of Clew's key or assertion included, does not answer
   * in time or answers out of shape is `failed`, and is reported through `onRefused`. The call is a read as the person:
   * the content system lists what they may see.
   */
  async header(actor: AudiencedActor, context: RunContext = {}): Promise<HeaderAnswer> {
    const holder = this.holderFor(actor);
    if (!holder) return { status: 'refused' };
    let output: SiteHeaderOutput | undefined;
    let denied = false;
    // A failed live authority check belongs to the caller. Only the holder's errors count as its answer.
    let authorityFailed = false;
    const authorize = context.authorize;
    try {
      const answer = await this.run<unknown>(
        actor,
        holder.header!,
        {},
        {
          ...context,
          authorize:
            authorize &&
            (async () => {
              try {
                return await authorize();
              } catch (error) {
                authorityFailed = true;
                throw error;
              }
            }),
        },
      );
      if (Value.Check(SiteHeaderOutputSchema, answer)) output = answer;
      else {
        const problem = contractProblems(SiteHeaderOutputSchema, answer, 1)[0];
        this.options.onRefused?.(
          holder.id,
          'header',
          `answer is not a SiteHeaderOutput: ${problem?.path ?? '/'} ${problem?.message ?? ''}`.trim(),
        );
      }
    } catch (error) {
      if (authorityFailed) throw error;
      denied = error instanceof CapabilityError && error.code === 'denied';
      if (!denied)
        this.options.onRefused?.(holder.id, 'header', error instanceof Error ? error.message : String(error));
      // `run` reads the governance again after a call that answered; after one that threw, it is read here, so who may
      // have the header is judged on the governance as it stands after the call either way. Unreadable, the call failed.
      try {
        await this.refresh();
      } catch {
        return { status: 'failed', connector: holder };
      }
    }
    // A holder this person may no longer have, switched off, narrowed or replaced by another while it was asked, is a
    // refusal whatever it answered; only the holder they still may have has answered, denied them or failed.
    if (this.holderFor(actor)?.id !== holder.id) return { status: 'refused' };
    if (output) return { status: 'answered', connector: holder, output };
    return { status: denied ? 'denied' : 'failed', connector: holder };
  }
  /**
   * The menu rows a person gets (D40): every view an administrator put in the menu, of a capability the person may call
   * and that can still be a tool. In Swedish alphabetical order, so no connector and no operator places a row. One the
   * administrator moved to the row under the header carries `row` (D152).
   */
  menu(actor: Actor): MenuEntry[] {
    const out: MenuEntry[] = [];
    for (const { connector, capability } of this.capabilitiesFor(actor)) {
      const chosen = this.governance(connector.id).capabilities[capability.name];
      if (chosen?.menu !== true) continue;
      const row = menuRowOf(capability);
      if (row)
        out.push({
          connector: connector.id,
          source: connector.source,
          capability: capability.name,
          title: capability.title,
          label: row.label,
          icon: row.icon,
          ...(chosen.row === true ? { row: true as const } : {}),
        });
    }
    return out.sort((a, b) => a.label.localeCompare(b.label, 'sv'));
  }
  /**
   * The reads a person may open as a view (D116): every read capability they may call, with its title, the kind of
   * view it declares (D38) and the input property it takes one person's key in, when it takes one, with the relations
   * to that person it admits (D117). Each has a page of its own; the browser opens one that answers with rows there and
   * anything else beside the page it was opened from. A read the person may not call is missing, as one that does not
   * exist is. A read the assistant may make for them is marked `assistant` (D141 rule 4): it is among `tools`, so the
   * same governance decides both, and the pane beside a page that shows an unmarked read says so before anything is
   * asked.
   */
  views(actor: Actor): ViewEntry[] {
    const offered = new Set(this.tools(actor).map(t => t.name));
    return this.capabilitiesFor(actor)
      .filter(({ capability }) => capability.kind === 'read')
      .map(({ capability, connector }) => ({
        capability: capability.name,
        title: capability.title,
        ...(capability.view ? { kind: capability.view.kind } : {}),
        // Clew's own page for the read's rows: only a core connector's read has one.
        ...(capability.page && connector.kind === 'core' ? { page: capability.page } : {}),
        // Where the read takes one person (D117), so a page can open it for the person it is about (D124), and whom
        // through it: what the registry resolves the key against on that page's own read (`narrow`, granted).
        ...(capability.person?.param
          ? {
              person: capability.person.param,
              admits: [...(this.named.get(capability.name)?.admits ?? STRICT_RELATIONS)],
            }
          : {}),
        ...(offered.has(capability.name) ? { assistant: true as const } : {}),
      }));
  }
  /**
   * The actions a person may start by themselves, about nobody (the system design for entrances, section 3): every
   * propose and execute whose declaration passes `standsAlone` and which they may call, narrowed as `views` narrows the
   * reads (its connector switched on and the person in its audience, the capability not switched off, its scope).
   * Clew's own search connector is skipped, as in `aboutCapabilities`. Each carries what an entrance's card and the
   * action dialog draw: its title and description, whose it is, and its path, every ask of its own. By connector, then
   * name. A start (`POST /api/actions`) asks this again, so nothing outside it is started.
   */
  standaloneActions(actor: Actor): StandaloneAction[] {
    return this.capabilitiesFor(actor)
      .filter(({ connector, capability }) => startsAlone(connector, capability))
      .sort((a, b) => compare(a.connector.id, b.connector.id) || compare(a.capability.name, b.capability.name))
      .map(({ connector, capability }) => ({
        capability: capability.name,
        connector: connector.id,
        source: connector.source,
        title: capability.title,
        description: capability.description,
        kind: capability.kind as StandaloneAction['kind'],
        path: pathOf(capability, [])!,
        ...(connector.kind === 'core' ? { own: true as const } : {}),
      }));
  }
  /**
   * Whether one capability is among `standaloneActions` for this person, by the same rule, without listing the rest: for
   * a count over many people (an audience entrance's "Erbjuds", D178 item 7).
   */
  standaloneAction(actor: Actor, name: string): boolean {
    const found = this.allowed(actor, name);
    return !!found && startsAlone(found.connector, found.capability);
  }
  /**
   * Whether the administrator lets the model have what a connector holds (D122 item 4): its assistant switch on
   * Administration › Anslutna system, and, with a read named, that read's own switch. `tools` asks it of every read, and
   * the assistant asks it of everything else it would hand the model from the connector: a work item pointed at or named,
   * a meeting, a passage, an earlier answer written from it. A connector the registry does not govern is closed.
   */
  forModel(connectorId: string, capability?: string): boolean {
    const g = this.governance(connectorId);
    return g.toolsEnabled && (capability === undefined || g.capabilities[capability]?.model !== false);
  }
  /**
   * Tool definitions for the model: `model: true` capabilities the person may call, from connectors whose tools are on (D8).
   * The per-connector search sources are left out while the composite search is registered, so the model sees one search tool (D26).
   * The per-connector errand lists are left out the same way while `clew.errands` is registered (D35 item 4), the
   * per-connector request lists while `clew.requests` is (D123), and the per-connector news lists while `clew.news` is
   * (D112, amended 2026-11-11).
   * The talks profile is opened as D122 item 3 decides and no further: the built-in module's round (`talks.talks`, where
   * each report stands, no text of a talk or an action point) is governed as any read (D141 rule 4); every system's
   * action points, another system's round and the composites `clew.talks` and `clew.commitments` are never tools,
   * registered or not (D96 item 6), since an action point is free text about a person and another system's round is
   * not Clew's to open.
   * A read about an entity is never a tool either (D97 item 7): the loader refuses `model: true` on one, and this holds
   * whatever a registration says. A record action is offered only through the draft for its open record (D137). Clew's own connectors are governed here as any other (D122 item 4): the connector's
   * assistant switch and each read's. What the model reads of a tool's output is `modelReading` of its view. A composite
   * is left out too when the person has sources for it and the administrator has closed every one of them to the
   * assistant: it would answer an empty list for a person who has rows, and the model would say there are none. The
   * router routes only to what this offers, so the same holds for it.
   */
  tools(actor: Actor) {
    const composite = this.capabilities.has(SEARCH_CONNECTOR + '.search');
    const errands = this.capabilities.has(SEARCH_CONNECTOR + '.errands');
    const requests = this.capabilities.has(SEARCH_CONNECTOR + '.requests');
    const news = this.capabilities.has(SEARCH_CONNECTOR + '.news');
    const listers: Record<string, (options: SourceOptions) => unknown[]> = {
      [SEARCH_CONNECTOR + '.search']: options => this.searchSources(actor, options),
      [SEARCH_CONNECTOR + '.errands']: options => this.errandSources(actor, options),
      [SEARCH_CONNECTOR + '.requests']: options => this.requestSources(actor, options),
      [SEARCH_CONNECTOR + '.news']: options => this.newsSources(actor, options),
    };
    const allClosed = (name: string) => {
      const lister = listers[name];
      return !!lister && lister({ forModel: true }).length === 0 && lister({}).length > 0;
    };
    // An execute's effect read (D112) says what a decision will write; the loader holds it to model: false, and this holds whatever a registration says.
    const effects = new Set(
      [...this.capabilities.values()].flatMap(c => (c.capability.effect ? [c.capability.effect] : [])),
    );
    return this.capabilitiesFor(actor)
      .filter(c => !effects.has(c.capability.name))
      .filter(c => c.capability.model && this.forModel(c.connector.id, c.capability.name))
      .filter(c => !(composite && isSearchSource(c.capability, c.connector.id)))
      .filter(c => !(errands && isErrandSource(c.capability, c.connector.id)))
      .filter(c => !(requests && isRequestSource(c.capability, c.connector.id)))
      .filter(c => !(news && isNewsSource(c.capability, c.connector.id)))
      .filter(c => !isCommitmentSource(c.capability, c.connector.id))
      .filter(c => !isTalkSource(c.capability, c.connector.id) || isOwnRound(c.connector))
      .filter(c => c.capability.name !== TALK_COMPOSITE && c.capability.name !== COMMITMENT_COMPOSITE)
      .filter(c => !(c.capability.kind === 'read' && c.capability.about))
      .filter(c => !aboutRecord(c.capability.about))
      .filter(c => !allClosed(c.capability.name))
      .map(c => ({
        name: c.capability.name,
        title: c.capability.title,
        description: c.capability.description,
        input: c.capability.input,
        kind: c.capability.kind,
        source: c.connector.source,
        connector: c.connector.id,
        // One of Clew's own, in the process (no protocol of a remote manifest): always among a turn's tools (D176 item 4).
        ...(c.connector.protocol === undefined ? { own: true as const } : {}),
        ...(c.capability.view ? { view: c.capability.view } : {}),
      }));
  }
}
/** A tool of the tools profile as a model is told of it (`Registry.toolsForModel`): where it is and what it is for. */
export type ModelListedTool = Pick<ListedTool, 'connector' | 'source' | 'ref' | 'name' | 'description'>;
/**
 * One tool's form as a model is given it to prepare a start (`Registry.toolFormForModel`, D176 item 3): the tool, its
 * fields, the file slots the person hands in themself, and the kind of its answer. Never its version, a run or a result.
 */
export interface ModelToolForm extends ModelListedTool {
  fields: ToolField[];
  files: Array<Pick<ToolFileSlot, 'name' | 'label' | 'required'>>;
  answer: ToolAnswer['kind'];
}
export const receipt = (result: ExecuteResult, at = new Date()): Receipt => ({
  at: at.toISOString(),
  headline: result.headline,
  rows: result.rows,
  undoUntil: result.undoCapability ? new Date(at.getTime() + (result.undoMinutes ?? 10) * 60_000).toISOString() : null,
  undoCapability: result.undoCapability ?? null,
  ...(result.undoInput ? { undoInput: result.undoInput } : {}),
});
