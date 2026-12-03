import { checkContract, type AuthenticatedContext, type DocumentContent } from '@clew/contracts';
import {
  TOOL_REFUSAL_FIELDS_MAX,
  ToolRefSchema,
  ToolRunRefSchema,
  type ToolDeclaration,
  type ToolFieldProblem,
  type ToolResult,
} from '@clew/contracts/tools';
import type {
  ToolPage,
  ToolRunInput,
  ToolRunStarted,
  ToolRunStateAnswer,
  ToolsListing,
} from '@clew/contracts/tools-api';
import { CapabilityError, ToolChangedError, ToolRunError } from '@clew/connectors';
import { InputError } from '../../context';
import type { ToolEndedEntry, ToolDeps, ToolStartNames, ToolStartOutcome } from './ports';

/**
 * Tools of connected systems (D166, D164), as the signed-in person reaches them: what they may run, a tool's form,
 * a start, a run's state, its result and its documents, and the release of a run. Every use case takes the person
 * first; what they may reach is the source's and the registry's to say, asked as them on every call, so nothing here
 * widens access. A tool, a run or a connector the person may not reach is `UnknownToolError`, which the route answers
 * as an address nobody made.
 *
 * - Only a person's press starts a run (D166 item 6): these are never tools of Clew's model, and the registry refuses a
 *   model's call to any of them whoever makes it.
 * - A start reads the declaration now. When it is of another version than the form was drawn from, nothing is started
 *   and the new declaration is answered (`ToolChangedAnswer`); the person's answers are checked against it, and a
 *   refusal names the fields (`ToolRefusedError`), with nothing sent. Then the start goes to the source with the press's
 *   operation id, so a repeated press is the same run.
 * - Nothing of a run is kept in Clew (D166 item 9). What is written are a start's two audit rows, never a value, a file
 *   name or anything of the result. As a decision is recorded before it is dispatched (D45/D47) and a question to
 *   another system's assistant is reserved before the call (`claimHandover`), `tool.sent` (who, the connector, the
 *   tool, its version, the operation id) is written in a transaction of its own in the registry's `beforeDispatch`,
 *   once every check before the start is sent has passed and immediately before it is: when it cannot be written
 *   nothing is sent. It is written once per person, tool and operation id: a repeat of the press finds it and goes on
 *   to the source, which gives it the same run. After the source answered, `tool.ended` says how: the run's state with
 *   the run, a refusal, a changed tool, or a run Clew does not pass on, with the run the registry's error names. When
 *   that row cannot be written, the person still gets what Clew has for them and the log says so without a value.
 * - A start Clew refuses before anything is sent writes no row: a stale form here, and the registry's own checks
 *   (values or files that do not fit, with a Swedish line at each field, a start out of the profile's shape), which
 *   throw before `beforeDispatch` is reached.
 * - A run the source started that Clew does not pass on (its result out of the declaration's shape, or the person's
 *   access gone while it answered) reaches nobody, so for a tool that is not kept Clew releases it, by the run the
 *   registry's error names; the browser releases every other run (D166 item 9).
 * - A result read with the version the run was started from, of a tool published again since, whose result no longer
 *   fits, is `ToolChangedAnswer` with the new declaration, as a stale form's start is.
 */

/** A tool, a run or a connector the person may not reach, or that nobody made: the same answer for each. Route: 404. */
export class UnknownToolError extends Error {
  constructor() {
    super('Okänd adress.');
    this.name = 'UnknownToolError';
  }
}
/**
 * A start whose values were refused, by Clew's check or the source's: Swedish, with the fields it names, at most as many
 * as the browser's contract holds (`TOOL_REFUSAL_FIELDS_MAX`). Route: 400.
 */
export class ToolRefusedError extends Error {
  readonly fields: readonly ToolFieldProblem[];
  constructor(message: string, fields: readonly ToolFieldProblem[] = []) {
    super(message);
    this.name = 'ToolRefusedError';
    this.fields = fields.slice(0, TOOL_REFUSAL_FIELDS_MAX);
  }
}
/** The tool was published again since the form was drawn (D166 item 7): nothing ran, and this is the new form. Route: 409. */
export class ToolChangedAnswer extends Error {
  constructor(readonly declaration: ToolDeclaration) {
    super('Verktyget har ändrats sedan formuläret öppnades. Formuläret har lästs in på nytt.');
    this.name = 'ToolChangedAnswer';
  }
}
/** The source failed, or did not answer in time: in Clew's words, never the source's. Route: 503. */
export class ToolSourceError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ToolSourceError';
  }
}
export const FORM_NEEDS_FIXING = 'Formuläret behöver rättas.';
const CONNECTOR = /^[a-z][a-z0-9-]{0,39}$/;
/** The longest id of a document in a result, as a DocumentBundle bounds it. */
const DOCUMENT_ID_MAX = 200;
/** The longest refusal a person is shown, as the protocol bounds a message. */
const MESSAGE_MAX = 200;

export function toolUsecases(deps: ToolDeps) {
  const { sources, store, clock } = deps;
  const log = deps.log ?? (() => undefined);
  const down = (connector: string) =>
    new ToolSourceError(`${sources.source(connector) ?? 'Systemet'} svarar inte just nu.`);
  /**
   * A refusal or a failure from the registry, in the module's terms: what the person may not reach is unknown, a refusal
   * of what was asked (`invalid`) is said in the registry's or the source's Swedish words for the person, and a source
   * that failed, did not answer or answered out of shape is said in Clew's words.
   */
  function translated(error: unknown, connector: string): unknown {
    if (error instanceof ToolChangedError) return new ToolChangedAnswer(error.declaration);
    if (!(error instanceof CapabilityError)) return error;
    if (error.code === 'not-found' || error.code === 'denied') return new UnknownToolError();
    if (error.code === 'invalid') {
      const fields = error instanceof ToolRunError ? error.fields : [];
      return fields.length
        ? new ToolRefusedError(FORM_NEEDS_FIXING, fields)
        : new InputError(error.message.slice(0, MESSAGE_MAX) || 'Ogiltig förfrågan.');
    }
    return down(connector);
  }
  async function reached<T>(connector: string, call: () => Promise<T>): Promise<T> {
    try {
      return await call();
    } catch (error) {
      throw translated(error, connector);
    }
  }
  /** A connector and a tool as an address names them; anything else is an address nobody made. */
  function named(connector: string, tool?: string, run?: string) {
    if (!CONNECTOR.test(connector)) throw new UnknownToolError();
    if (tool !== undefined && !checkContract(ToolRefSchema, tool)) throw new UnknownToolError();
    if (run !== undefined && !checkContract(ToolRunRefSchema, run)) throw new UnknownToolError();
  }
  const declaration = (persona: AuthenticatedContext, connector: string, tool: string) =>
    reached(connector, () => sources.declaration(persona, connector, tool));
  /**
   * The run a registry's error names: every error thrown after the source started a run carries it as its own `run`
   * (`withToolRun`, `ToolAnswerRefusedError`); one thrown before carries none.
   */
  function runOf(error: unknown): string | undefined {
    const run = error && typeof error === 'object' ? (error as { run?: unknown }).run : undefined;
    return typeof run === 'string' && checkContract(ToolRunRefSchema, run) ? run : undefined;
  }
  /** How a start that was sent ended, for its second audit row, from what the registry threw. */
  function outcomeOf(error: unknown): Pick<ToolEndedEntry['details'], 'outcome' | 'code' | 'fields' | 'run'> {
    const run = runOf(error);
    const named = run ? { run } : {};
    if (error instanceof ToolChangedError) return { outcome: 'changed', ...named };
    if (!(error instanceof CapabilityError)) return { outcome: 'error', ...named };
    const fields = error instanceof ToolRunError && error.fields.length ? { fields: error.fields.length } : {};
    const outcome: ToolStartOutcome =
      error.code === 'invalid'
        ? 'refused'
        : error.code === 'not-found' || error.code === 'denied'
          ? 'not-found'
          : 'unavailable';
    return { outcome, ...(error.code ? { code: error.code } : {}), ...fields, ...named };
  }
  /** A failure of the log's own words and ids: an error by its name, never its message, which may hold a value. */
  const failureOf = (error: unknown) => (error instanceof Error ? error.name : typeof error);

  return {
    /** Every tool the person may run now, across connectors; `complete` false when a source did not answer. */
    async listed(persona: AuthenticatedContext): Promise<ToolsListing> {
      return sources.listed(persona);
    },
    /** One tool's form as the person may run it, read now, with its system's name. */
    async page(persona: AuthenticatedContext, connector: string, tool: string): Promise<ToolPage> {
      named(connector, tool);
      const found = await declaration(persona, connector, tool);
      const source = sources.source(connector);
      if (!source) throw new UnknownToolError();
      return { declaration: found, source };
    },
    /**
     * Start a run as the person who pressed the button (D166 items 6 to 8). Read the declaration now: another version
     * than the form's is `ToolChangedAnswer`, and nothing is sent or written. Otherwise the start goes to the registry,
     * whose checks refuse answers or files that do not fit with the fields, before anything is sent or written; once
     * they pass, `tool.sent` is written immediately before the start is sent (and nothing is sent when it cannot be),
     * and `tool.ended` says how it ended.
     */
    async start(
      persona: AuthenticatedContext,
      connector: string,
      tool: string,
      input: ToolRunInput,
    ): Promise<ToolRunStarted> {
      named(connector, tool);
      const now = await declaration(persona, connector, tool);
      if (now.version !== input.version) throw new ToolChangedAnswer(now);
      const names: ToolStartNames = {
        connector,
        tool: now.ref,
        version: now.version,
        operation: input.operationId,
      };
      const actor = persona.principal.id;
      const subject = `tool:${connector}:${now.ref}`;
      let sent = false;
      let began = 0;
      const ended = async (how: Pick<ToolEndedEntry['details'], 'outcome' | 'code' | 'fields' | 'run'>) => {
        try {
          await store.ended({
            actor,
            action: 'tool.ended',
            subject,
            details: { ...names, ...how, ms: Math.max(0, clock().getTime() - began) },
          });
        } catch (error) {
          log('how a tool start ended was not recorded', {
            connector,
            tool: now.ref,
            operation: input.operationId,
            outcome: how.outcome,
            error: failureOf(error),
          });
        }
      };
      let answer: ToolRunStarted;
      try {
        answer = await sources.start(persona, connector, {
          declaration: now,
          values: input.values,
          operationId: input.operationId,
          // Every check before the start is sent has passed, and nothing has left Clew: a repeat of the press finds its
          // row and goes on, and a row not written sends nothing.
          beforeDispatch: async () => {
            await store.sent({ actor, action: 'tool.sent', subject, details: names });
            sent = true;
            began = clock().getTime();
          },
        });
      } catch (error) {
        // Refused before anything was sent, or the sent row not written: nothing to record and nothing to release.
        if (!sent) throw translated(error, connector);
        const how = outcomeOf(error);
        await ended(how);
        // A run the source started that Clew does not pass on reaches nobody: one that is not kept is released.
        if (how.run && !now.kept)
          await sources.release(persona, connector, how.run).catch((failure: unknown) =>
            log('a tool run nobody will read was not released', {
              connector,
              tool: now.ref,
              operation: input.operationId,
              error: failureOf(failure),
            }),
          );
        throw translated(error, connector);
      }
      // The person gets their answer whether or not its row could be written; the log says when it could not.
      await ended({
        outcome: answer.state,
        run: answer.run,
        ...(answer.state === 'failed' ? { code: answer.code } : {}),
      });
      return answer;
    },
    /** The state of a run, asked as the person who started it (D166 item 8); anyone else is answered unknown. */
    async state(persona: AuthenticatedContext, connector: string, run: string): Promise<ToolRunStateAnswer> {
      named(connector, undefined, run);
      return reached(connector, () => sources.state(persona, connector, run));
    },
    /**
     * A run's result, checked against the tool's declaration as it is now (D166 items 5 and 10). With `version`, the
     * version the run was started from, a result that no longer fits a tool published again since is
     * `ToolChangedAnswer` with the new declaration.
     */
    async result(
      persona: AuthenticatedContext,
      connector: string,
      tool: string,
      run: string,
      version?: string,
    ): Promise<ToolResult> {
      named(connector, tool, run);
      const found = await declaration(persona, connector, tool);
      return reached(connector, () =>
        sources.result(persona, connector, { run, declaration: found, ...(version !== undefined ? { version } : {}) }),
      );
    },
    /**
     * The bytes of one document of a run's result (D166 item 10), through the document route that exists (D79): only
     * for a tool the person may run now whose declaration answers documents. A run erased meanwhile is unknown, which
     * the page says as erased; a result that changed since the person read it is a refusal.
     */
    async document(
      persona: AuthenticatedContext,
      connector: string,
      tool: string,
      request: { run: string; document: string; revision: string; documentRevision: string },
      signal?: AbortSignal,
    ): Promise<DocumentContent> {
      named(connector, tool, request.run);
      if (!request.document || request.document.length > DOCUMENT_ID_MAX) throw new UnknownToolError();
      // The declaration as it is now: a tool that answers no document has none, and a document is of its media types.
      const found = await declaration(persona, connector, tool);
      return reached(connector, () => sources.document(persona, connector, { ...request, declaration: found }, signal));
    },
    /**
     * Release a run (D166 item 9): the person has what they need of its result, and the source erases a run that is not
     * kept. Asked again, or of a run erased already, it is still done.
     */
    async release(persona: AuthenticatedContext, connector: string, run: string): Promise<void> {
      named(connector, undefined, run);
      await reached(connector, () => sources.release(persona, connector, run));
    },
  };
}
export type ToolUsecases = ReturnType<typeof toolUsecases>;
