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
 * refused, with the fields named, and `ToolChangedError` when the tool was published again since the form was drawn or
 * since a run was started. An error thrown after the source started a run carries the run as its own `run`.
 */
export interface ToolSources {
  /** Every tool the person may run now, across connectors, and whether every source answered. */
  listed(persona: AuthenticatedContext): Promise<{ tools: ListedTool[]; complete: boolean }>;
  /** One tool's declaration as the person may run it, read now. */
  declaration(persona: AuthenticatedContext, connector: string, tool: string): Promise<ToolDeclaration>;
  /** The connector's system as cards name it, Swedish. */
  source(connector: string): string | undefined;
  /**
   * Start a run as the person: the declaration the form was drawn from, their answers, and the id of their press.
   * `beforeDispatch` is awaited once every check has passed, immediately before the start is sent; when it throws,
   * nothing is sent and its error is thrown.
   */
  start(
    persona: AuthenticatedContext,
    connector: string,
    start: {
      declaration: ToolDeclaration;
      values: ToolValues;
      operationId: string;
      beforeDispatch?: () => Promise<void>;
    },
  ): Promise<ToolRunAnswer>;
  state(persona: AuthenticatedContext, connector: string, run: string): Promise<ToolRunState>;
  /**
   * A run's result, checked against the declaration as it is now; with `version`, the version the run was started
   * from, a result that does not fit a declaration of another version is `ToolChangedError`.
   */
  result(
    persona: AuthenticatedContext,
    connector: string,
    request: { run: string; declaration: ToolDeclaration; version?: string },
  ): Promise<ToolResult>;
  /**
   * The bytes of one document of a run's result, checked against its descriptor, and against the declaration's
   * `mediaTypes`; a tool whose declaration answers no document has none (`not-found`).
   */
  document(
    persona: AuthenticatedContext,
    connector: string,
    request: {
      run: string;
      revision: string;
      document: string;
      documentRevision: string;
      declaration: ToolDeclaration;
    },
    signal?: AbortSignal,
  ): Promise<DocumentContent>;
  /** Release a run: a run erased already is no error. */
  release(persona: AuthenticatedContext, connector: string, run: string): Promise<void>;
}

/**
 * How a start that was sent ended, as its second audit row says it (D166 item 9): the run's state when the source
 * answered one; `refused` when the source refused the values, `changed` when the tool had been published again,
 * `not-found` when the person may not run it, `unavailable` when the source failed, did not answer or answered what Clew
 * does not pass on, and `error` for anything else.
 */
export type ToolStartOutcome =
  'running' | 'done' | 'failed' | 'refused' | 'changed' | 'not-found' | 'unavailable' | 'error';
/** What both rows of a start name: the connector, the tool, its version and the press's operation id. */
export type ToolStartNames = {
  connector: string;
  tool: string;
  version: string;
  operation: string;
};
/**
 * The first audit row of a start (D166 item 9; written as a decision is recorded before it is dispatched, D45/D47):
 * the start is being sent. Written before anything leaves Clew, and once per person, tool and operation id, so a repeat
 * of a press finds it and writes none. Never a value or a file name.
 */
export interface ToolSentEntry {
  actor: string;
  action: 'tool.sent';
  /** `tool:<connector>:<ref>`. */
  subject: string;
  details: ToolStartNames;
}
/**
 * The second audit row of a start: how what was sent ended, with the run when the source named one. Never a value, a
 * file name or anything of the result.
 */
export interface ToolEndedEntry {
  actor: string;
  action: 'tool.ended';
  subject: string;
  details: ToolStartNames & {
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
/**
 * The one thing the module stores: a start's two audit rows (`tool.sent`, `tool.ended`), each in a transaction of its
 * own, the audit table being written to and never changed. Both are serialised by the person, the tool and the operation
 * id, so repeats of one press sent at once write one `tool.sent` and one `tool.ended` per way it ended.
 */
export interface ToolStore {
  /**
   * The start is being sent: true when this wrote its row, false when the person's operation id for this tool has one
   * already, and nothing is written.
   */
  sent(entry: ToolSentEntry): Promise<boolean>;
  /**
   * How the start ended: true when this wrote its row, false when the same ending (outcome, run and code) of the
   * person's operation id for this tool is written already, and nothing is written.
   */
  ended(entry: ToolEndedEntry): Promise<boolean>;
}
/** A line in the server's log (D91): a message in English and ids, never a value, a file name or a result. */
export type ToolLog = (message: string, ...details: unknown[]) => void;
export interface ToolDeps {
  sources: ToolSources;
  store: ToolStore;
  clock: () => Date;
  log?: ToolLog;
}
