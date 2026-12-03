/**
 * Whether the change stream's revision says the audience entrances moved (D165, D46): an entrance made, published,
 * given other editors or removed. The revision is the person's own counter, then each shared counter they may see, in
 * the order the server's `SHARED_CONTENT` folds them in (`apps/server/src/shared-content.ts`). The first five shared
 * counters need no capability, so every person's revision holds them, and `entrances` is always the sixth part.
 * When it moves, the browser reads the session again for `keepsEntrance`, so a person made an editor, or one no longer
 * one, finds Administration › Ingångar there or gone without a reload. This file imports nothing, so a unit test
 * loads it on its own.
 */
export const ENTRANCES_PART = 5;
/** The entrances' counter in a revision, or undefined where the revision does not hold it. */
export const entrancesCounterOf = (revision: string): string | undefined => revision.split(':')[ENTRANCES_PART];
/** Whether the entrances' counter differs between two revisions the stream said; never on the first one heard. */
export function entrancesMoved(before: string | undefined, after: string): boolean {
  if (before === undefined) return false;
  const was = entrancesCounterOf(before);
  const now = entrancesCounterOf(after);
  return was !== undefined && now !== undefined && was !== now;
}
