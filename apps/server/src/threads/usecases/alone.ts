import { cardDecisionVersion, type AuthenticatedContext, type Thread } from '@clew/contracts';
import { answersOf, asksFor, CapabilityError, givenBy, pendingAsks, type Registry } from '@clew/connectors';
import { InputError } from '../../context';
import { ExecutionError } from '../../modules/executions/model';
import type { AloneOutcome, AlonePort, AloneRefusal } from '../../assistant/ports';
import type { cardDecisions } from './decisions';

/** How long the turn waits for the source's answer to a decision made under the rule before it says it is on its way. */
export const ALONE_WAIT_MS = 4_000;
/** How often the item is read again while it waits. */
export const ALONE_POLL_MS = 250;

export interface AloneDeps {
  /** The work item as the person reads it (`threadFor`): undefined when it is not theirs. */
  read(persona: AuthenticatedContext, id: string): Promise<Thread | undefined>;
  registry: Pick<Registry, 'allowed'>;
  /**
   * The administrator's rule for an execute of a connector (`Registry.aloneRule`, D176 item 8): undefined when the
   * assistant may not carry it out alone, because it is not declared undoable, not switched on, or closed to it.
   */
  rule(connectorId: string, capability: string): { minutes: number } | undefined;
  /** The decision on a work item's action (`cardDecisions().act`), the same as the person's press. */
  act: ReturnType<typeof cardDecisions>['act'];
  clock: () => Date;
  /** Waits `ms` between two reads of the item; a test passes one that lets the ledger move instead. */
  pause(ms: number): Promise<void>;
  /** How long to wait for the source's answer (`ALONE_WAIT_MS`). */
  waitMs?: number;
}

const refused = (why: AloneRefusal): AloneOutcome => ({ acted: false, why });
const SETTLED = ['succeeded', 'partial', 'failed', 'unknown'] as const;
type Settled = (typeof SETTLED)[number];
const settled = (state: string | undefined): state is Settled => SETTLED.includes(state as Settled);

/**
 * Clew's assistant carries out a work item's one action for the person under the administrator's rule (D176 item 8).
 * The model never decides: a propose it called became the item (`startCard`), and the server decides the item's action
 * here, as the person, through the same human decision path and execution ledger as a press of the button
 * (`cardDecisions().act`), with every check it makes. Only the approval's audit row differs: its actor is the assistant,
 * and it names the rule, the conversation and the model (`ApproveInput.by`). What happens next is the item's own: its
 * receipt, its Ångra while the window lasts (`undoReceipt`, the person's), its events.
 *
 * Nothing is decided, and the item waits for the person as before, unless all of these hold: the item is an open work
 * item of the person's whose actions are exactly one execute and otherwise reads (`no-single-action`); that execute is
 * under the rule (`no-rule`); it needs no review of documents (`review`); and every ask it requires is answered by the
 * values the assistant has for it (`asks`). A decision the path refuses is `refused`, and nothing was decided.
 *
 * Decided, the source's answer is waited for a few seconds (`ALONE_WAIT_MS`), reading the item again; the outcome says
 * how the source had answered by then, or `pending`.
 */
export function aloneUsecase(deps: AloneDeps): AlonePort {
  const { read, registry, rule, act, clock, pause } = deps;
  const waitMs = deps.waitMs ?? ALONE_WAIT_MS;
  return async (persona, item, by) => {
    const t = await read(persona, item.threadId);
    if (!t || t.kind !== 'pushed' || t.state !== 'open') return refused('no-single-action');
    // Exactly one action writes, and every other one only reads: the assistant never chooses between two writes.
    const actions = t.actions.map(action => ({ action, found: registry.allowed(persona, action.capability) }));
    const writes = actions.filter(a => a.found?.capability.kind === 'execute');
    if (writes.length !== 1 || actions.some(a => !a.found || !['execute', 'read'].includes(a.found.capability.kind)))
      return refused('no-single-action');
    const { action, found } = writes[0]!;
    if (!found || found.connector.id !== t.connector) return refused('no-single-action');
    if (!rule(t.connector, action.capability)) return refused('no-rule');
    if (found.capability.review) return refused('review');
    // The asks come from the registered declaration, as the decision reads them (D112); the values are what the
    // assistant has for them, and only those it asks are given.
    const given = givenBy(found.capability, action);
    const asks = asksFor(found.capability, given);
    const values = Object.fromEntries(
      Object.entries(item.values).filter(([property]) => asks.some(a => a.property === property)),
    );
    const answered = answersOf(asks, values, clock().toISOString(), found.capability.input);
    if ('problem' in answered || pendingAsks(found.capability, given).some(p => !(p in answered.answers)))
      return refused('asks');
    // A decision already on its way is the person's or an earlier one's: it is never made again, nor claimed.
    if (t.execution && !t.execution.compensates && !settled(t.execution.state)) return refused('refused');
    let decided: Thread | undefined;
    try {
      const result = await act(persona, t.id, action.id, undefined, undefined, values, cardDecisionVersion(t), {
        rule: `${t.connector}/${action.capability}`,
        conversation: by.conversation,
        ...(by.model ? { model: by.model } : {}),
      });
      decided = 'thread' in result ? result.thread : undefined;
    } catch (error) {
      if (error instanceof InputError || error instanceof ExecutionError || error instanceof CapabilityError)
        return refused('refused');
      throw error;
    }
    const execution = decided?.execution?.id;
    // The source's answer, waited for a few seconds: the item read again until its execution has settled. A read that
    // fails ends the wait; the decision stands, and is said to be on its way.
    let now = decided;
    try {
      for (
        let waited = 0;
        waited < waitMs && !(now?.execution && settled(now.execution.state));
        waited += ALONE_POLL_MS
      ) {
        await pause(ALONE_POLL_MS);
        now = await read(persona, t.id);
      }
    } catch {
      now = undefined;
    }
    const ours = now?.execution?.id === execution ? now?.execution : undefined;
    const state = ours && settled(ours.state) ? ours.state : 'pending';
    const receipt = state === 'succeeded' || state === 'partial' ? now?.receipt : undefined;
    return {
      acted: true,
      capability: action.capability,
      connector: t.connector,
      state,
      ...(receipt?.headline ? { headline: receipt.headline } : {}),
      ...(receipt?.undoUntil && receipt.undoCapability ? { undoUntil: receipt.undoUntil } : {}),
    };
  };
}
