import { checkContract, type AuthenticatedContext, type DocumentContent } from '@clew/contracts';
import {
  ToolRefSchema,
  ToolRunRefSchema,
  toolValueProblems,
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
import type { ToolAuditEntry, ToolDeps, ToolStartOutcome } from './ports';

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
 * - Nothing of a run is kept in Clew (D166 item 9). The one thing written is the start's audit row (`tool.run`): who,
 *   the connector, the tool, its version, the operation id, the run and how the start ended, never a value, a file name
 *   or anything of the result. It is written after the source answered, in a transaction of its own, as a question to
 *   another system's assistant is audited once its answer is known (`conversation.handed`); the operation id stands in
 *   for that path's reservation, since the source gives the same run to a repeat of it. A start whose row is not
 *   written is answered as a failure and hands nothing on, so a retried press writes it; Clew's own refusals before
 *   anything is sent (a stale form, values that do not fit) and the reads write none.
 */

/** A tool, a run or a connector the person may not reach, or that nobody made: the same answer for each. Route: 404. */
export class UnknownToolError extends Error {
  constructor() {
    super('Okänd adress.');
    this.name = 'UnknownToolError';
  }
}
/** A start whose values were refused, by Clew's check or the source's: Swedish, with the fields it names. Route: 400. */
export class ToolRefusedError extends Error {
  constructor(
    message: string,
    readonly fields: readonly ToolFieldProblem[] = [],
  ) {
    super(message);
    this.name = 'ToolRefusedError';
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
  /** How a start that reached the source ended, for its audit row, from what the registry threw. */
  function outcomeOf(error: unknown): Pick<ToolAuditEntry['details'], 'outcome' | 'code' | 'fields'> {
    if (error instanceof ToolChangedError) return { outcome: 'changed' };
    if (!(error instanceof CapabilityError)) return { outcome: 'error' };
    const fields = error instanceof ToolRunError && error.fields.length ? { fields: error.fields.length } : {};
    const outcome: ToolStartOutcome =
      error.code === 'invalid'
        ? 'refused'
        : error.code === 'not-found' || error.code === 'denied'
          ? 'not-found'
          : 'unavailable';
    return { outcome, ...(error.code ? { code: error.code } : {}), ...fields };
  }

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
     * than the form's is `ToolChangedAnswer` and nothing is sent; answers that do not fit it are `ToolRefusedError`
     * with the fields, and nothing is sent. Otherwise the start goes to the source, and its audit row is written
     * however it ended, before anything of the answer is handed on.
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
      const problems = toolValueProblems(now, input.values);
      if (problems.length) throw new ToolRefusedError(FORM_NEEDS_FIXING, problems);
      const began = clock().getTime();
      const audit = (ended: Pick<ToolAuditEntry['details'], 'outcome' | 'code' | 'fields' | 'run'>) =>
        store.audit({
          actor: persona.principal.id,
          action: 'tool.run',
          subject: `tool:${connector}:${now.ref}`,
          details: {
            connector,
            tool: now.ref,
            version: now.version,
            operation: input.operationId,
            ...ended,
            ms: Math.max(0, clock().getTime() - began),
          },
        });
      let answer: ToolRunStarted;
      try {
        answer = await sources.start(persona, connector, {
          declaration: now,
          values: input.values,
          operationId: input.operationId,
        });
      } catch (error) {
        await audit(outcomeOf(error));
        throw translated(error, connector);
      }
      await audit({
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
    /** A run's result, checked against the tool's declaration as it is now (D166 items 5 and 10). */
    async result(persona: AuthenticatedContext, connector: string, tool: string, run: string): Promise<ToolResult> {
      named(connector, tool, run);
      const found = await declaration(persona, connector, tool);
      return reached(connector, () => sources.result(persona, connector, { run, declaration: found }));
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
      const [found, content] = await Promise.all([
        declaration(persona, connector, tool),
        reached(connector, () => sources.document(persona, connector, request, signal)),
      ]);
      if (found.answer.kind !== 'document') throw new UnknownToolError();
      return content;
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
