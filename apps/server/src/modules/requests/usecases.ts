import { collectWithinBudget, TIMEOUT, withinBudget } from '@clew/connectors/read-budget';
import { CapabilityError, type Actor, type SourceOptions } from '@clew/connectors';
import { RequestsOutputSchema, checkContract, openRef } from '@clew/contracts';
import { merge, systemReport, unanswered, type RequestList, type SystemOutcome } from './domain';
import { DEFAULT_BUDGET, type RequestCall, type RequestDeps, type RequestSourceRef } from './model';

/**
 * The combined request list (D123): one read to every service desk in the person's scope, all at the same time, each
 * under its own budget inside one budget for the whole. Every system answers for what the person ordered or reported
 * there; nothing here knows an account, a queue or an access rule. What has answered when the budget ends is listed and
 * the rest is named. Nothing of what came back is kept.
 */
export function requestUsecases(deps: RequestDeps) {
  const budget = { ...DEFAULT_BUDGET, ...deps.budget };
  async function askSystem(source: RequestSourceRef, call: RequestCall): Promise<SystemOutcome> {
    const base = { id: source.connectorId, source: source.source };
    try {
      const answer = await withinBudget(call(source.name, {}), budget.perSourceMs);
      if (answer === TIMEOUT) return { ...base, status: 'timeout' };
      // A row that is not a request row is a broken source, not a row to show: the label is the promise that no name is in it.
      if (!checkContract(RequestsOutputSchema, answer)) return { ...base, status: 'unavailable' };
      return { ...base, status: 'ok', rows: answer.rows };
    } catch {
      return { ...base, status: 'unavailable' };
    }
  }
  /** List as the actor: `call` is the registry handle for this run, so every system's scope applies to the same person. */
  async function list(actor: Actor, call: RequestCall, options: SourceOptions = {}): Promise<RequestList> {
    const sources = deps.sources(actor, options);
    const pending = sources.map(s => askSystem(s, call));
    const answers = await collectWithinBudget(pending, budget.totalMs);
    const outcomes: SystemOutcome[] = answers.map(
      (answer, i) => answer ?? { id: sources[i]!.connectorId, source: sources[i]!.source, status: 'timeout' },
    );
    // An empty list must mean "nothing ordered or reported", never "nobody answered".
    if (sources.length > 0 && outcomes.every(o => o.status !== 'ok'))
      throw new CapabilityError(
        sources.length === 1
          ? `${sources[0]!.source} svarar inte just nu.`
          : 'Inget av systemen för beställningar och felanmälningar svarar just nu.',
      );
    // A row opens in the system it came from: the view its connector declares for one request (D38), drawn by Clew.
    const opens = new Map(sources.filter(s => s.open).map(s => [s.connectorId, s]));
    const rows = merge(outcomes).map(row => {
      const source = opens.get(row.connector);
      const view = source?.open && openRef(source.open, row, source.source);
      return view ? { ...row, view } : row;
    });
    return { rows, systems: systemReport(outcomes), unanswered: unanswered(outcomes) };
  }
  return { list };
}
export type RequestUsecases = ReturnType<typeof requestUsecases>;
