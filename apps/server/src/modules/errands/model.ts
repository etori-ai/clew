import type { Actor, SourceOptions } from '@clew/connectors';
import type { ViewOpen } from '@clew/contracts';

/**
 * The ports of the combined errand list (D25, D35 item 4, D89). The sources come from the registry at call time, so a
 * case system an administrator enables is listed from the next read on; the call handle is the one the registry gives
 * the capability for this run, so scope and the person's delegated token travel with it.
 */
/** `open` is the read a row from this source opens as a view (D38), when the source declares one and the person may call it. */
export interface ErrandSourceRef {
  name: string;
  connectorId: string;
  source: string;
  open?: ViewOpen;
}
/**
 * The sources the person may use now; with `forModel` (the model's own read, D122 item 4) only those the administrator
 * has not closed to the assistant.
 */
export type ErrandSources = (actor: Actor, options?: SourceOptions) => ErrandSourceRef[];
export type ErrandCall = <O = unknown>(name: string, input?: unknown) => Promise<O>;
export interface ErrandBudget {
  /** Milliseconds one case system gets before it counts as `timeout`. */
  perSourceMs: number;
  /** Milliseconds the whole fan-out gets; what has answered by then is listed. */
  totalMs: number;
}
export interface ErrandDeps {
  sources: ErrandSources;
  budget?: Partial<ErrandBudget>;
}
/**
 * The list has a page of its own and no other page waits for it, so a slow case system is waited for: one that has
 * hundreds of a person's cases to read can take more than four seconds and be well. A system that hangs holds the list
 * for `perSourceMs`, and is then named under it.
 */
export const DEFAULT_BUDGET: ErrandBudget = { perSourceMs: 10_000, totalMs: 12_000 };
