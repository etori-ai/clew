/**
 * The lifted year plan entries a person has closed on Hem (D168), kept in the browser: the keys of the occurrences
 * (`yearPlanKey`), so the next occurrence of the same entry is lifted again. Nothing about a person is stored on the
 * server for the year plan, so another browser shows the entry lifted until it is closed there too. A browser that
 * keeps nothing shows it again on the next visit.
 */
const PREFIX = 'clew:year-plan-closed:';
/** The most keys kept for one person: the oldest go first, long after their occurrences have passed. */
const KEEP = 40;

export function closedYearPlanKeys(userId: string): string[] {
  try {
    const kept: unknown = JSON.parse(localStorage.getItem(PREFIX + userId) ?? '[]');
    return Array.isArray(kept) ? kept.filter((key): key is string => typeof key === 'string') : [];
  } catch {
    return [];
  }
}
/** Keeps an occurrence closed for the person, and answers every key that is. */
export function keepYearPlanClosed(userId: string, key: string): string[] {
  const next = [...closedYearPlanKeys(userId).filter(k => k !== key), key].slice(-KEEP);
  try {
    localStorage.setItem(PREFIX + userId, JSON.stringify(next));
  } catch {
    /* Closed for this visit only. */
  }
  return next;
}
