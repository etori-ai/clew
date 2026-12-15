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
  const answers = new Array<T | undefined>(pending.length).fill(undefined);
  const completed = pending.map(async (work, i) => {
    answers[i] = await work;
  });
  await withinBudget(Promise.all(completed), ms);
  // A late answer may still finish. Only return the positions already filled when the budget ended.
  return answers.slice();
}
