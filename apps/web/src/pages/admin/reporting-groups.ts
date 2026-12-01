/**
 * Who reports to whom inside one unit, for the reporting chart. The server says each person's managers (D147); here
 * the people of a unit are only laid out by them: its leaders in the order they report to each other, and its
 * employees under whom they report to, where they report to different people.
 */
type Named = { id: string; name: string };
/** A person as far as the grouping needs them. The directory's read for colleagues carries no managers. */
type Reporting = { id: string; managers?: readonly Named[]; top?: true };

export interface ReportingGroup<P> {
  key: string;
  /** The Swedish heading of the group, which is also what its list is named by. */
  label: string;
  people: P[];
}

const names = new Intl.ListFormat('sv', { type: 'conjunction' });
const swedish = new Intl.Collator('sv');
const LAST = Number.MAX_SAFE_INTEGER;
/** The keys of the two groups that name no manager: at the top of a reporting line, and reporting to nobody. */
const TOP = 'top',
  NONE = 'none';

/** People who name the same managers are one group, in the order they came; groups by `rank`, then by their label. */
function grouped<P extends Reporting>(
  people: readonly P[],
  managersOf: (person: P) => readonly Named[],
  rank: (group: { managers: readonly Named[]; people: readonly P[] }) => number,
  label: (managers: string) => string,
  none = 'Utan chef',
): ReportingGroup<P>[] {
  const groups = new Map<string, { managers: readonly Named[]; people: P[] }>();
  for (const person of people) {
    const managers = managersOf(person);
    const key =
      managers
        .map(manager => manager.id)
        .sort()
        .join('|') || (person.top ? TOP : NONE);
    const group = groups.get(key);
    if (group) group.people.push(person);
    else groups.set(key, { managers, people: [person] });
  }
  return [...groups]
    .map(([key, group]) => ({
      key,
      rank: key === NONE ? LAST : key === TOP ? LAST - 1 : rank(group),
      label: group.managers.length
        ? label(names.format(group.managers.map(manager => manager.name)))
        : key === TOP
          ? 'Överst i rapporteringen'
          : none,
      people: group.people,
    }))
    .sort((a, b) => a.rank - b.rank || swedish.compare(a.label, b.label) || (a.key < b.key ? -1 : 1))
    .map(({ key, label, people }) => ({ key, label, people }));
}

/**
 * The leaders of one unit by level, as their one list has them: first those who report to no other leader of the
 * unit, so their managers are elsewhere or nobody, then those who report to one of them, and so on down, each level in
 * the order given. Everybody given is on one level; leaders who report in a longer circle are cut where the walk meets
 * one of them again. They are one list under one heading with a line between two levels: each leader's card says whom
 * they report to, and a heading of its own for each level made "chef" mean three things on one page.
 */
export function leaderLevels<P extends Reporting>(leaders: readonly P[]): P[][] {
  const ids = new Set(leaders.map(leader => leader.id));
  const within = new Map(
    leaders.map(leader => [
      leader.id,
      (leader.managers ?? []).filter(manager => manager.id !== leader.id && ids.has(manager.id)),
    ]),
  );
  const depths = new Map<string, number>();
  const depthOf = (id: string, path: ReadonlySet<string>): number => {
    const known = depths.get(id);
    if (known !== undefined) return known;
    const walked = new Set(path).add(id);
    let depth = 0;
    for (const above of within.get(id) ?? [])
      if (!walked.has(above.id)) depth = Math.max(depth, depthOf(above.id, walked) + 1);
    depths.set(id, depth);
    return depth;
  };
  const levels: P[][] = [];
  for (const leader of leaders) (levels[depthOf(leader.id, new Set())] ??= []).push(leader);
  // A circle can leave a depth that nobody stands on.
  return levels.filter(level => level?.length);
}

/**
 * Whether the chart already draws whom a person reports to: everybody they report to stands right above them, and
 * nobody else does. `above` is who stands there: the leaders of the level above, or for the first level the leaders
 * named on the cards of the units the unit reports to. The card then leaves "Rapporterar till …" to a screen reader,
 * which has no line to read. Somebody above who is not their manager, or a manager who is not above, and the card
 * says it in words: the line would say something else.
 */
export function drawnAbove(person: Reporting, above: ReadonlySet<string>): boolean {
  const managers = person.managers ?? [];
  return managers.length > 0 && managers.length === above.size && managers.every(manager => above.has(manager.id));
}

/**
 * People by whom they report to: those under one of `leaders` first, in the order `leaders` gives, then those whose
 * managers are somebody else, by the managers' names, then those at the top of a reporting line and last those who
 * report to nobody.
 */
export function reportingGroups<P extends Reporting>(
  people: readonly P[],
  leaders: readonly string[] = [],
  /** The heading of those who report to nobody. */
  none = 'Utan chef',
): ReportingGroup<P>[] {
  const order = new Map(leaders.map((id, index) => [id, index]));
  return grouped(
    people,
    person => person.managers ?? [],
    ({ managers }) => Math.min(...managers.map(manager => order.get(manager.id) ?? LAST - 2)),
    managers => `Rapporterar till ${managers}`,
    none,
  );
}
