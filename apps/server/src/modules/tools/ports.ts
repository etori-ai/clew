import type { AuthenticatedContext, DocumentContent } from '@clew/contracts';
import type {
  ListedTool,
  ToolDeclaration,
  ToolResult,
  ToolRunAnswer,
  ToolRunState,
  ToolValues,
} from '@clew/contracts/tools';

/**
 * The ports of the tools module (D166, D25): the connected systems' tools as the person reaches them, and the store of
 * the one thing Clew keeps of a run, its audit row. The module never imports the registry: `connectors/tools.ts` binds
 * the sources to it and `composition/tools.ts` pairs them with the store.
 */

/**
 * The tools of connected systems, each call made as the person (their live authority before and after, their own token
 * where the connector delegates), through the registry's tools entry points, which never serve the model. A refusal or
 * a failure throws the registry's `CapabilityError` with the protocol's code: `ToolRunError` when a start's values are
 * refused, with the fields named, and `ToolChangedError` when the tool was published again since the form was drawn.
 */
export interface ToolSources {
  /** Every tool the person may run now, across connectors, and whether every source answered. */
  listed(persona: AuthenticatedContext): Promise<{ tools: ListedTool[]; complete: boolean }>;
  /** One tool's declaration as the person may run it, read now. */
  declaration(persona: AuthenticatedContext, connector: string, tool: string): Promise<ToolDeclaration>;
  /** The connector's system as cards name it, Swedish. */
  source(connector: string): string | undefined;
  /** Start a run as the person: the declaration the form was drawn from, their answers, and the id of their press. */
  start(
    persona: AuthenticatedContext,
    connector: string,
    start: { declaration: ToolDeclaration; values: ToolValues; operationId: string },
  ): Promise<ToolRunAnswer>;
  state(persona: AuthenticatedContext, connector: string, run: string): Promise<ToolRunState>;
  /** A run's result, checked against the declaration. */
  result(
    persona: AuthenticatedContext,
    connector: string,
    request: { run: string; declaration: ToolDeclaration },
  ): Promise<ToolResult>;
  /** The bytes of one document of a run's result, checked against its descriptor. */
  document(
    persona: AuthenticatedContext,
    connector: string,
    request: { run: string; revision: string; document: string; documentRevision: string },
    signal?: AbortSignal,
  ): Promise<DocumentContent>;
  /** Release a run: a run erased already is no error. */
  release(persona: AuthenticatedContext, connector: string, run: string): Promise<void>;
}

/**
 * How a start ended, as its audit row says it (D166 item 9): the run's state when the source answered one; `refused`
 * when the source refused the values, `changed` when the tool had been published again, `not-found` when the person
 * may not run it, `unavailable` when the source failed or did not answer, and `error` for anything else.
 */
export type ToolStartOutcome =
  'running' | 'done' | 'failed' | 'refused' | 'changed' | 'not-found' | 'unavailable' | 'error';
/**
 * The audit row of a start (D166 item 9): who, the connector, the tool, its version, the press's operation id, the run
 * when the source named one, and how it ended. Never a value, a file name or anything of the result.
 */
export interface ToolAuditEntry {
  actor: string;
  action: 'tool.run';
  /** `tool:<connector>:<ref>`. */
  subject: string;
  details: {
    connector: string;
    tool: string;
    version: string;
    operation: string;
    outcome: ToolStartOutcome;
    run?: string;
    /** The protocol's code of a failed run or of a refusal. */
    code?: string;
    /** How many fields a refusal of the values named; never which values. */
    fields?: number;
    /** How long the source took to answer the start, in milliseconds. */
    ms: number;
  };
}
/** The one thing the module stores: a start's audit row, each in a transaction of its own. */
export interface ToolStore {
  audit(entry: ToolAuditEntry): Promise<void>;
}
export interface ToolDeps {
  sources: ToolSources;
  store: ToolStore;
  clock: () => Date;
}
