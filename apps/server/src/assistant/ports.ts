import type {
  AskValues,
  StandaloneAction,
  AssistantNote,
  AssistantOwn,
  AssistantTask,
  Recurrence,
  StandingTask,
  AboutSubject,
  AssistantAsk,
  AssistantAskEvent,
  AuditEntryView,
  AuthenticatedContext,
  HandoverAssistant,
  ConnectorAudience,
  MaterialRef,
  ModelReasoning,
  ModelState,
  ProviderHealth,
} from '@clew/contracts';
import type { Registry, WorkbenchHolder, WorkbenchPut } from '@clew/connectors';
import type {
  WorkbenchChart,
  WorkbenchChartInput,
  WorkbenchInspectInput,
  WorkbenchInspection,
  WorkbenchItem,
  WorkbenchMaterial,
  WorkbenchQueryInput,
  WorkbenchRelease,
  WorkbenchResult,
} from '@clew/contracts/workbench';
import type { CalendarUsecases } from '../modules/calendar/usecases/samtal';
import type { ThreadStore } from '../threads/model';
import type { CatalogueListing } from './catalogue';
import type { PageKind, PageResolver } from './context';
import type { ModelGenerate } from './model';
import type { PreparableForm } from './tools';

/**
 * The ports of the assistant (D25). `ThreadStore` holds the conversations (question threads) and the drafts on cards.
 * The model behind the box is administered in the product (D24): `ModelStore` holds the providers, the models and each
 * person's pick, `ModelWire` is the one protocol (OpenAI-compatible), `KeySealer` keeps a provider's key sealed and
 * `ModelHealth` remembers which endpoints answer. With no model for a person the router answers (D8).
 * `adapters/postgres.ts` and `adapters/provider.ts` are what the server runs; `adapters/memory.ts` is what the tests run.
 */
export interface ProviderRecord {
  id: string;
  title: string;
  baseUrl: string;
  /** The sealed envelope, or null for an endpoint without a key. Opaque to the use case; never leaves the server. */
  apiKey: string | null;
  keyChangedAt: string | null;
  health: ProviderHealth;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}
export interface NewProvider {
  id: string;
  title: string;
  baseUrl: string;
  apiKey: string | null;
  health: ProviderHealth;
  createdBy: string;
  at: string;
}
export type ProviderPatch = Partial<Pick<ProviderRecord, 'title' | 'baseUrl' | 'apiKey' | 'keyChangedAt' | 'health'>>;
export interface ModelRecord {
  id: string;
  providerId: string;
  model: string;
  title: string;
  description: string;
  state: ModelState;
  audience: ConnectorAudience;
  isDefault: boolean;
  tools: boolean;
  reasoning: ModelReasoning;
  createdBy: string;
  updatedBy: string;
  createdAt: string;
  updatedAt: string;
  version: number;
}
/** A new model is off, for everyone, not the default: an administrator switches it on (nothing is live by accident). */
export interface NewModel {
  id: string;
  providerId: string;
  model: string;
  title: string;
  description: string;
  tools: boolean;
  createdBy: string;
  at: string;
}
export type ModelPatch = Partial<
  Pick<ModelRecord, 'model' | 'title' | 'description' | 'state' | 'audience' | 'isDefault' | 'tools' | 'reasoning'>
>;
export interface AuditEntry {
  actor: string;
  action: string;
  subject: string;
  at: string;
  details?: Record<string, unknown>;
}
/** Writes inside one transaction: the audit row commits or rolls back with the rest. */
export interface ModelTx {
  /**
   * The provider as it is now, its row held until the transaction ends: another transaction that locks the same row
   * waits until this one commits or rolls back, and then reads what it wrote. A change decided from the row (whether a
   * new address takes the key, whether a key is for the address the administrator saw) is decided from this read, so
   * two administrators saving at once cannot leave a key with a host it was not given for. Undefined when there is none.
   */
  lockProvider(id: string): Promise<ProviderRecord | undefined>;
  /** False when the id is taken. */
  insertProvider(record: NewProvider): Promise<boolean>;
  /** Bumps the version; false when the row does not exist. */
  updateProvider(id: string, patch: ProviderPatch, by: string, at: string): Promise<boolean>;
  removeProvider(id: string): Promise<void>;
  insertModel(record: NewModel): Promise<boolean>;
  updateModel(id: string, patch: ModelPatch, by: string, at: string): Promise<boolean>;
  /** Removes the model and every person's pick of it. */
  removeModel(id: string): Promise<void>;
  /** A person's pick in the composer; null removes it. */
  setChoice(personId: string, modelId: string | null, at: string): Promise<void>;
  writeAudit(entry: AuditEntry): Promise<void>;
}
export interface ModelStore {
  listProviders(): Promise<ProviderRecord[]>;
  readProvider(id: string): Promise<ProviderRecord | undefined>;
  /** In the order they were added. */
  listModels(): Promise<ModelRecord[]>;
  readModel(id: string): Promise<ModelRecord | undefined>;
  readChoice(personId: string): Promise<string | undefined>;
  /** A probe's or a test's result is not administration: no version bump, no audit. */
  recordHealth(providerId: string, health: ProviderHealth): Promise<void>;
  /** The audit rows about one subject (`provider:<id>`, `model:<id>`), oldest first. */
  history(subject: string): Promise<AuditEntryView[]>;
  transaction<T>(fn: (tx: ModelTx) => Promise<T>): Promise<T>;
}
/** Sealing is the composition root's business (the master key); the use case only hands envelopes around. */
export interface KeySealer {
  seal(value: string, providerId: string): string;
  open(sealed: string, providerId: string): string;
}
export interface Endpoint {
  baseUrl: string;
  apiKey?: string;
}
/**
 * How a call to an endpoint failed: no answer (network, timeout, 5xx), the key refused (401, 403), or an answer that is
 * not what was asked for. A turn's own requests are classed more narrowly (`turnError` in the live wire).
 */
export class WireError extends Error {
  constructor(
    readonly kind: 'unreachable' | 'key-rejected' | 'unsupported',
    message: string,
  ) {
    super(message);
    this.name = 'WireError';
  }
}
/** The OpenAI-compatible protocol, the only one (D24, CLAUDE.md). Every failure is a `WireError`. */
export interface ModelWire {
  /** `GET {base}/models`: the ids the endpoint lists. */
  listModels(endpoint: Endpoint): Promise<string[]>;
  /** One tiny completion shaped like a real turn: proves the model id, the key and that the model takes the call (D84). */
  ping(endpoint: Endpoint, model: string, call: Pick<ModelRecord, 'tools' | 'reasoning'>): Promise<void>;
  /** What the assistant calls for one turn with this model. */
  generator(endpoint: Endpoint, model: string, reasoning: ModelReasoning): ModelGenerate;
}
/**
 * Which endpoints answer, per provider, in this process. A generation the endpoint did not answer, or whose key it
 * refused (a `WireError` of kind `unreachable` or `key-rejected`), marks the provider down and the router answers until
 * a probe or a test brings it back (D8). A turn that failed for reasons of its own (it ran out of time, the endpoint
 * refused that one request, the model wrote no answer) marks nothing. A provider nobody has checked yet counts as worth
 * trying.
 */
export interface ModelHealth {
  available(providerId: string): boolean;
  checkedAt(providerId: string): string | null;
  mark(providerId: string, ok: boolean, at: string): void;
}
/** The model one turn uses, resolved for the person on the server (D24). */
export interface ResolvedModel {
  id: string;
  title: string;
  providerId: string;
  tools: boolean;
  generate: ModelGenerate;
}
export interface ModelResolver {
  /** The person's model for this turn: their pick, else the default, else the first they may use; none means the router (D8). */
  resolve(persona: AuthenticatedContext): Promise<ResolvedModel | undefined>;
  health: Pick<ModelHealth, 'available' | 'mark'>;
}
/**
 * A person the asker manages (D94, D99), as the people module lists them on Personal: Clew's key for them (their id,
 * which card rows and the index from entity to cards name them by, D122), the user name a read about them takes (the
 * registry resolves a person a read names by it, D117), their name and the unit they are on. Only people who can be
 * asked about (active, with a user name, D97) are listed, each once. The model is told the user name, never the key
 * (`managedPeople` binds the port).
 */
export interface ManagedPerson {
  key: string;
  userName: string;
  name: string;
  unit: string;
}
/** A unit the asker manages or follows up (D117), as Läget lists it for them: its id and its name. */
export interface FollowedUnit {
  id: string;
  name: string;
}
export type { PageKind, PageResolver, PageThing, PageThings } from './context';
export type TableSource = NonNullable<MaterialRef['origin']>;
/**
 * A person's workbench (D176 item 5), reached through the registry as the person, with their live authority and their
 * own token for the source: `holder` is the connector that is their workbench now, by the governance alone and without
 * asking it (none: no file can be handed in and no read is kept); `put` hands it one item; `material`, `inspect`,
 * `query` and `chart` ask it the profile's reads, a query that could not be run answered as `{ problem }`; `release`
 * erases an item or a space, at `releasable` when the workbench is no longer the holder; `mayCompute` is the administrator's switch "Svar får räknas på" on one read and that a
 * model may have its answers; `chartRead` is the read a chart of that kind is drawn again by, by name. Every call that
 * fails throws a `CapabilityError` with the protocol's code. A `signal` ends a call that has run out of time.
 */
export interface WorkbenchPort {
  holder: (persona: AuthenticatedContext) => WorkbenchHolder | undefined;
  put: (
    persona: AuthenticatedContext,
    connector: string,
    put: WorkbenchPut,
    source?: TableSource,
    signal?: AbortSignal,
  ) => Promise<WorkbenchItem>;
  material: (
    persona: AuthenticatedContext,
    connector: string,
    space: string,
    signal?: AbortSignal,
  ) => Promise<WorkbenchMaterial>;
  inspect: (
    persona: AuthenticatedContext,
    connector: string,
    input: WorkbenchInspectInput,
    sources: readonly TableSource[],
    signal?: AbortSignal,
  ) => Promise<WorkbenchInspection>;
  query: (
    persona: AuthenticatedContext,
    connector: string,
    input: WorkbenchQueryInput,
    sources: readonly TableSource[],
    signal?: AbortSignal,
  ) => Promise<WorkbenchResult>;
  chart: (
    persona: AuthenticatedContext,
    connector: string,
    kind: 'bars' | 'lines',
    input: WorkbenchChartInput,
    sources: readonly TableSource[],
    signal?: AbortSignal,
  ) => Promise<WorkbenchChart>;
  release: (persona: AuthenticatedContext, connector: string, release: WorkbenchRelease) => Promise<void>;
  /**
   * The workbench a person may still erase at when it is no longer theirs to compute on (an administrator closed it to
   * the assistant): the first by id of the connectors with a workbench profile that are there for them.
   */
  releasable: (persona: AuthenticatedContext) => string | undefined;
  mayCompute: (connector: string, capability: string) => boolean;
  chartRead: (connector: string, kind: 'bars' | 'lines') => string | undefined;
}
export interface AssistantDeps {
  store: ThreadStore;
  registry: Pick<
    Registry,
    | 'tools'
    | 'areas'
    | 'list'
    | 'find'
    | 'allowed'
    | 'visible'
    | 'capabilitiesFor'
    | 'connector'
    | 'recordActions'
    | 'validate'
    | 'forModel'
    | 'toolsOpenToModel'
    | 'consultsUnasked'
    | 'stands'
  >;
  /**
   * The tools of the tools profile as the assistant reaches them (D176 items 3 and 4): `sources`, the labels of the
   * systems that give this person tools and that the administrator has not closed to the assistant, known without
   * asking them; `tools`, what those systems list for the person now, by name and description, and whether the
   * search was complete; and `form`, one tool's form for a prepared start (`clew.prepare`), asked
   * as the person when the model chooses the tool, which throws a `CapabilityError` as `not-found` for a tool the person
   * may not run or a system closed to the assistant. Never a declaration's version, a run or a result. Absent, the
   * assistant knows of no tool.
   */
  catalogue?: {
    sources: (persona: AuthenticatedContext) => string[];
    tools: (persona: AuthenticatedContext, signal?: AbortSignal) => Promise<CatalogueListing>;
    form: (
      persona: AuthenticatedContext,
      tool: { connector: string; ref: string },
      signal?: AbortSignal,
    ) => Promise<PreparableForm>;
  };
  /**
   * Run a read through the registry as the person, on the assistant's behalf: every call the assistant makes says so
   * (`caller: 'assistant'`, D122 item 6), so a source that logs reads of people records who made it, and none is the
   * person's own direct read (D121, D122 item 5). A read of a turn says too that its answer is the model's, now or
   * later in the conversation (`forModel`, D122 item 4): the registry refuses it a read the administrator has closed to
   * the assistant, nested reads included, and a list of other systems' sources (the composite search, errands,
   * requests, news, the person's work items) leaves the closed ones out. A chip the person pointed at is resolved
   * without it: what the model may not have of it is said to be there (`closedLine`). `runCapability` in the server.
   */
  run: <O = unknown>(
    persona: AuthenticatedContext,
    name: string,
    input: unknown,
    context: { caller: 'assistant'; forModel?: boolean; subjects?: (subjects: readonly AboutSubject[]) => void },
  ) => Promise<O>;
  calendar: Pick<CalendarUsecases, 'listWeek' | 'readToday' | 'samtalStatus' | 'ensureProposalThread' | 'replan'>;
  models: ModelResolver;
  clock: () => Date;
  ids: () => string;
  log: (message: string, ...details: unknown[]) => void;
  /**
   * The active trace's id (D91), written on a model turn's message and audit row so the record finds its trace, the
   * turns the model did not answer included; absent when nothing traces.
   */
  trace?: () => string | undefined;
  /**
   * The people the asker manages, read on every turn (D115): a name in a question is resolved among them and nobody
   * else. Absent, or empty for someone who manages nobody, and no name is resolved.
   */
  people?: (persona: AuthenticatedContext) => Promise<ManagedPerson[]>;
  /**
   * The units the asker manages or follows up (D117), read when a unit's page stands open beside the question (D136
   * item 5): only such a unit is told to the model, by its name and id. Absent, and no unit is told.
   */
  units?: (persona: AuthenticatedContext) => Promise<FollowedUnit[]>;
  /**
   * What a page that holds several things shows the asker, by the kind of page (D136 item 1): read when such a page
   * stands open beside the question, by the resolver of its kind, as the asker. A kind with none, and a page its
   * resolver answers nothing for, is told as nothing; a resolver that fails is logged by the kind and its error's name,
   * and told as nothing.
   */
  pages?: Partial<Record<PageKind, PageResolver>>;
  /**
   * The assistants of other systems (the assistants profile), reached through the registry as the person: `list` the
   * ones they may ask now, and `ask` one of them, which yields its answer as it is written and ends with one `done`, or
   * throws a `CapabilityError` when the source refuses or does not answer. The registry checks who may ask whom on every
   * call. Absent, and no conversation can be handed over.
   */
  handover?: {
    list: (persona: AuthenticatedContext) => Promise<HandoverAssistant[]>;
    ask: (
      persona: AuthenticatedContext,
      assistant: string,
      ask: Omit<AssistantAsk, 'assistant'>,
      signal?: AbortSignal,
    ) => AsyncIterable<AssistantAskEvent>;
  };
  /**
   * How long one consult of another system's assistant may take in the middle of a turn (D177 item 9): `CONSULT_MS`
   * unless a test says otherwise.
   */
  consultMs?: number;
  /**
   * The person's workbench (D176 item 5): what a conversation's working material is kept at and computed on. Absent,
   * or with no holder for the person, and no file is taken and a read too long for the model is cut as before.
   */
  workbench?: WorkbenchPort;
  /** How long the turn waits for what the working material holds at its start (`MATERIAL_READ_MS` unless a test says). */
  materialReadMs?: number;
  /**
   * Start a work item from a propose the person asked the assistant for: the stream's `startCard`, so the propose runs
   * as the person, its draft becomes the item, and the item and its audit row commit together. Nothing is sent to a
   * source: the item's execute runs only through the human decision. `same: 'topic'` makes the propose's own topic
   * the item's identity, so what the model happened to pass does not make a second item while the first is open.
   * `by` says the assistant started it, and with which model when a model's tool call did, for the item's audit row.
   * Absent, a propose the model calls is run as any capability and makes no work item.
   */
  start?: (
    persona: AuthenticatedContext,
    capability: string,
    input: Record<string, unknown>,
    context: { reason: string; same?: 'topic'; by: { assistant: true; model?: string } },
  ) => Promise<{ threadId: string }>;
  /**
   * The actions that stand by themselves which the person may start (D176 item 3, the `action` row): the same as an
   * entrance's card and the actions dialog list and start (`EntityActions.standalone` and `startAlone`). `list` is what
   * the registry lists for the person now, each with what it asks; the assistant keeps from the model those an
   * administrator has closed to it (`Registry.forModel`). `start` makes the work item as the person's own start does,
   * with `by` for its audit row: a propose runs with the answers it is given and its draft is the item; an execute is
   * the item's one button and is given nothing, so nothing is sent. Undefined when the person may not start it; throws
   * an `InputError` in Swedish when it is refused. Absent, the assistant reaches no such action.
   */
  actions?: {
    list: (persona: AuthenticatedContext) => Promise<StandaloneAction[]>;
    start: (
      persona: AuthenticatedContext,
      capability: string,
      values: AskValues,
      by: { assistant: true; model?: string },
    ) => Promise<{ threadId: string } | undefined>;
  };
  /**
   * The assistant's own data in Clew, which is the person's (D176 item 9): the reminders, standing tasks and notes it
   * keeps for them. Every write is the use case's (`threads/usecases/own.ts`): it checks the limits, commits the row,
   * its audit row and a reminder's or a task's durable start together, and with `by` the audit row says that the
   * assistant wrote it, in which conversation and with which model. Absent, and the assistant has no tools of its own
   * and is told nothing kept.
   */
  own?: OwnPort;
  /**
   * Carry out a started work item's one action for the person under an administrator's rule (D176 item 8): the server
   * decides it through the execution ledger as the person, never the model. `acted: false` says why not, and nothing
   * was decided: the item waits for the person as before. Absent, and every action waits for the person.
   */
  alone?: AlonePort;
  /**
   * Clew's model writes the title of a conversation a person's question starts (`title.ts`): a call of its own from the
   * question alone, beside the turn's, never for a standing task's turn or a turn that continues a conversation. Absent,
   * no such call is ever made and every conversation keeps the question, clipped, as its title. The running server
   * switches it on; a test that scripts its model's calls leaves it off unless it is about the title.
   */
  titles?: true;
}
/** Who wrote in the person's own data when it was not the person: the assistant, in a turn of this conversation. */
export interface OwnBy {
  conversation: string;
  model?: string;
}
export interface OwnPort {
  /**
   * The person's active reminders, the soonest first, their active standing tasks, the ones that wait first, their
   * notes, the newest first, and whether the assistant may keep new notes (`memory.on`).
   */
  list(persona: AuthenticatedContext): Promise<AssistantOwn>;
  /** Set a reminder: `dueAt` is an instant in the future. Throws an `InputError` in Swedish when a limit refuses it. */
  remind(
    persona: AuthenticatedContext,
    input: { text: string; dueAt: string; every?: Recurrence },
    by?: OwnBy,
  ): Promise<AssistantTask>;
  /**
   * Set a standing task (D176 item 9): set off by a time (`dueAt`, an instant in the future, again with `every`) or by a
   * connection (`on`, its connector id, one of `systems`). Throws an `InputError` in Swedish when the input is wrong or
   * a limit refuses it.
   */
  task(
    persona: AuthenticatedContext,
    input: { text: string; dueAt?: string; every?: Recurrence; on?: string },
    by?: OwnBy,
  ): Promise<StandingTask>;
  /** Write a note. Throws an `InputError` in Swedish when a limit refuses it, or while the person's memory is off. */
  note(persona: AuthenticatedContext, input: { text: string }, by?: OwnBy): Promise<AssistantNote>;
  /** Take an active reminder away; undefined when the person has none by that id. */
  removeReminder(persona: AuthenticatedContext, id: string, by?: OwnBy): Promise<AssistantTask | undefined>;
  /** Take an active standing task away; undefined when the person has none by that id. */
  removeTask(persona: AuthenticatedContext, id: string, by?: OwnBy): Promise<StandingTask | undefined>;
  /** Remove a note; undefined when the person has none by that id. */
  removeNote(persona: AuthenticatedContext, id: string, by?: OwnBy): Promise<AssistantNote | undefined>;
  /**
   * The connections a standing task may be set on for the person, each by its connector id and the system's name as
   * the person knows it. The model is told the names, never an id.
   */
  systems(persona: AuthenticatedContext): Promise<Array<{ connector: string; system: string }>>;
}
/**
 * Why the assistant did not carry an item's action out alone: the item has no single action that writes, the action is
 * not under a rule (not declared undoable, not switched on, or closed to the assistant), it still asks for something,
 * it needs the person's review of a document, or the decision was refused.
 */
export type AloneRefusal = 'no-single-action' | 'no-rule' | 'asks' | 'review' | 'refused';
export type AloneOutcome =
  | { acted: false; why: AloneRefusal }
  | {
      acted: true;
      capability: string;
      connector: string;
      /** How the source had answered when the wait ended: `pending` when it had not yet. */
      state: 'succeeded' | 'partial' | 'failed' | 'unknown' | 'pending';
      /** The receipt's headline, when the source has answered. */
      headline?: string;
      /** Until when the person can undo it, when the source's answer says it can be undone. */
      undoUntil?: string;
    };
export type AlonePort = (
  persona: AuthenticatedContext,
  /** The work item the assistant's propose became, and the answers it has for the action's asks. */
  item: { threadId: string; values: Record<string, string> },
  by: OwnBy,
) => Promise<AloneOutcome>;
