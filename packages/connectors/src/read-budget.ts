/** A slow connector may still finish. This bounds the caller's wait and leaves its failure policy to the module. */
export const TIMEOUT = Symbol('timeout');
export const withinBudget = <T>(work: Promise<T>, ms: number): Promise<T | typeof TIMEOUT> => {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const late = new Promise<typeof TIMEOUT>(resolve => {
    timer = setTimeout(() => resolve(TIMEOUT), ms);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
};

/** Preserve source order when the total budget expires. A late position remains explicit even when others answered. */
export async function collectWithinBudget<T>(pending: Promise<T>[], ms: number): Promise<Array<T | undefined>> {
  const settled = await withinBudget(Promise.all(pending), ms);
  if (settled !== TIMEOUT) return settled;
  // Already resolved promises settle before a zero-delay timer. Keep their results even after the total timeout.
  return Promise.all(pending.map(p => withinBudget(p, 0).then(outcome => (outcome === TIMEOUT ? undefined : outcome))));
}
