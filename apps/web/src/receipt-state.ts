import type { AssistantAct, Receipt, Thread } from '@clew/contracts';

/** A partial or uncertain answer is not a completed flow. Skipped rows were never submitted. */
export const receiptComplete = (receipt: Receipt | null | undefined): boolean =>
  !!receipt &&
  receipt.rows.some(row => row.outcome === 'done') &&
  receipt.rows.every(row => row.outcome === 'done' || row.outcome === 'skipped');

/**
 * Match the durable execution boundary: a receipt with no decision behind it is refused by the server until it has been
 * checked in the source (`undoReceipt`), and an unresolved original cannot be compensated.
 */
export const canUndoReceipt = (thread: Thread, now = Date.now()): boolean =>
  !!thread.receipt?.undoCapability &&
  !!thread.receipt.undoUntil &&
  Date.parse(thread.receipt.undoUntil) > now &&
  !!thread.execution &&
  !thread.execution.compensates &&
  ['succeeded', 'partial'].includes(thread.execution.state) &&
  thread.receipt.rows.some(row => row.outcome === 'done') &&
  !thread.receipt.rows.some(row => row.outcome === 'unknown');

/**
 * The work items an answer's receipt already says: those an action the assistant carried out alone was decided on
 * (D176 item 8). Its row is the item's name, where it stands and its Ångra, so the item is not drawn under the same
 * answer once more as a card or a row.
 */
export const actedItems = (acts: readonly AssistantAct[] | undefined): ReadonlySet<string> =>
  new Set((acts ?? []).flatMap(act => (act.kind === 'action' ? [act.thread] : [])));
