import {
  ledUnits,
  yearPlanBetween,
  yearPlanDaysBetween,
  yearPlanNext,
  yearPlanShows,
  type SessionUser,
  type YearPlanAdminEntry,
  type YearPlanItem,
  type YearPlanShowing,
  type YearPlanSpan,
  type YearPlanUnit,
} from '@clew/contracts';
import type { EntryRecord, UnitNode } from './model';

/**
 * The year plan's rules (D168), pure: whom an entry reaches, and what a person reads on a day. When an entry is on is
 * `@clew/contracts`' (`yearPlanShows`, `yearPlanBetween`), which the administration's form runs too.
 */

/**
 * The units a manager is of, as an entry's audience reads them (D168): the units they lead (`ledUnits`, D149) and the
 * unit they are employed on. Empty for someone whose role is not `manager`: the year plan is for managers.
 */
export function managerUnits(user: Pick<SessionUser, 'unitId' | 'unitLabel' | 'role' | 'assignments'>): string[] {
  if (user.role !== 'manager') return [];
  return [...new Set([...ledUnits(user).map(u => u.unitId), user.unitId])].filter(Boolean);
}
/**
 * These units and every unit above them in the tree. A unit the tree does not hold counts as itself, so a manager of a
 * unit the directory has not pushed yet is still reached by an entry for that unit. A loop in the tree ends where it
 * meets itself.
 */
export function unitsUpward(tree: readonly UnitNode[], unitIds: readonly string[]): Set<string> {
  const parent = new Map(tree.map(u => [u.id, u.parentId]));
  const found = new Set<string>();
  for (const start of unitIds)
    for (let at: string | null | undefined = start; at && !found.has(at); at = parent.get(at)) found.add(at);
  return found;
}
/** Whom a reader of the year plan is: whether it is for them at all, and the units their entries may name. */
export interface Reader {
  applies: boolean;
  units: ReadonlySet<string>;
}
export const readerOf = (
  user: Pick<SessionUser, 'unitId' | 'unitLabel' | 'role' | 'assignments'>,
  tree: readonly UnitNode[],
): Reader => ({ applies: user.role === 'manager', units: unitsUpward(tree, managerUnits(user)) });
/** Whether an entry reaches a reader: every manager when it names no unit, otherwise the managers of that unit and below. */
export const reaches = (entry: Pick<EntryRecord, 'unitId'>, reader: Reader) =>
  reader.applies && (entry.unitId === null || reader.units.has(entry.unitId));

const item = (entry: EntryRecord, showing: YearPlanShowing, labels: ReadonlyMap<string, string>): YearPlanItem => {
  const unitLabel = entry.unitId === null ? undefined : labels.get(entry.unitId);
  return {
    id: entry.id,
    title: entry.title,
    ...(entry.text ? { text: entry.text } : {}),
    ...(entry.link ? { link: entry.link } : {}),
    time: entry.time,
    from: showing.from,
    to: showing.to,
    state: showing.state,
    days: showing.days,
    ...(unitLabel ? { unitLabel } : {}),
    ...(entry.focus ? { focus: true as const } : {}),
  };
};
const collator = new Intl.Collator('sv');
const inOrder = (a: YearPlanItem, b: YearPlanItem) =>
  (a.from < b.from ? -1 : a.from > b.from ? 1 : 0) || collator.compare(a.title, b.title) || (a.id < b.id ? -1 : 1);
const labelsOf = (tree: readonly UnitNode[]) => new Map(tree.map(u => [u.id, u.label]));

/**
 * What a reader's Hem shows on `today`: the entries that are on, by the day they end, then the ones that have begun
 * to show, by the day they start.
 */
export function itemsNow(
  entries: readonly EntryRecord[],
  reader: Reader,
  tree: readonly UnitNode[],
  today: string,
): YearPlanItem[] {
  const labels = labelsOf(tree);
  const shown = entries
    .filter(e => reaches(e, reader))
    .flatMap(e => {
      const showing = yearPlanShows(e.time, e.showDaysBefore, today);
      return showing ? [item(e, showing, labels)] : [];
    });
  const ends = (a: YearPlanItem, b: YearPlanItem) => (a.to < b.to ? -1 : a.to > b.to ? 1 : 0) || inOrder(a, b);
  return [
    ...shown.filter(i => i.state === 'ongoing').sort(ends),
    ...shown.filter(i => i.state === 'upcoming').sort(inOrder),
  ];
}
/**
 * What asks a reader to do something on `today` (D168 item 14): the entries an administrator marked `focus` that are
 * on, by the day they end. Each is a work item among what needs the manager for as long as it is on.
 */
export const tasksNow = (entries: readonly EntryRecord[], reader: Reader, tree: readonly UnitNode[], today: string) =>
  itemsNow(entries, reader, tree, today).filter(i => i.focus === true && i.state === 'ongoing');
/**
 * The identity of such a work item (D47): one for each occurrence of an entry, so the next occurrence is a new item
 * and one the manager dismissed stays dismissed while its occurrence lasts. Its revision is the last day: a last day
 * the administrator moved is the one change that brings the item back to the manager, where a reworded title or text
 * only rewrites it.
 */
export const taskCard = (item: Pick<YearPlanItem, 'id' | 'from' | 'to'>) => ({
  topic: `yearplan:${item.id}:${item.from}`,
  key: `yearplan:${item.id}`,
  period: item.from,
  revision: item.to,
});
/** A reader's year: every occurrence that lies wholly or partly from `today` to `until`, by first day. */
export function itemsOfYear(
  entries: readonly EntryRecord[],
  reader: Reader,
  tree: readonly UnitNode[],
  today: string,
  until: string,
): YearPlanItem[] {
  const labels = labelsOf(tree);
  return entries
    .filter(e => reaches(e, reader))
    .flatMap(e =>
      yearPlanBetween(e.time, today, until).map(span =>
        item(
          e,
          span.from <= today
            ? { ...span, state: 'ongoing', days: yearPlanDaysBetween(today, span.to) }
            : { ...span, state: 'upcoming', days: yearPlanDaysBetween(today, span.from) },
          labels,
        ),
      ),
    )
    .sort(inOrder);
}
/** An entry as the administration lists it on `today`. */
export function adminEntry(entry: EntryRecord, tree: readonly UnitNode[], today: string): YearPlanAdminEntry {
  const label = entry.unitId === null ? undefined : tree.find(u => u.id === entry.unitId)?.label;
  const next: YearPlanSpan | undefined = yearPlanNext(entry.time, today);
  return {
    id: entry.id,
    revision: entry.revision,
    updatedAt: entry.updatedAt,
    title: entry.title,
    ...(entry.text ? { text: entry.text } : {}),
    ...(entry.link ? { link: entry.link } : {}),
    time: entry.time,
    showDaysBefore: entry.showDaysBefore,
    audience: { unitId: entry.unitId },
    ...(entry.focus ? { focus: true } : {}),
    unitLabel: label ?? null,
    unitMissing: entry.unitId !== null && label === undefined,
    next: next ?? null,
  };
}
/** The administration's list in order: by the next occurrence's first day, what has passed last, then by title. */
export function adminEntries(entries: readonly EntryRecord[], tree: readonly UnitNode[], today: string) {
  return entries
    .map(e => adminEntry(e, tree, today))
    .sort(
      (a, b) =>
        (a.next
          ? b.next
            ? a.next.from < b.next.from
              ? -1
              : a.next.from > b.next.from
                ? 1
                : 0
            : -1
          : b.next
            ? 1
            : 0) ||
        collator.compare(a.title, b.title) ||
        (a.id < b.id ? -1 : 1),
    );
}
/**
 * The units an entry may be for, as the form's choice lists them: each with the names of the units above it, outermost
 * first, in the tree's order (a unit, then the units below it), siblings by name in Swedish order. A unit whose parent
 * the tree does not hold stands at the top.
 */
export function unitChoices(tree: readonly UnitNode[]): YearPlanUnit[] {
  const known = new Set(tree.map(u => u.id));
  const below = new Map<string | null, UnitNode[]>();
  for (const unit of tree) {
    const parent =
      unit.parentId !== null && known.has(unit.parentId) && unit.parentId !== unit.id ? unit.parentId : null;
    below.set(parent, [...(below.get(parent) ?? []), unit]);
  }
  const listed: YearPlanUnit[] = [];
  const seen = new Set<string>();
  const walk = (parent: string | null, path: string[]) => {
    for (const unit of [...(below.get(parent) ?? [])].sort(
      (a, b) => collator.compare(a.label, b.label) || (a.id < b.id ? -1 : 1),
    )) {
      if (seen.has(unit.id)) continue;
      seen.add(unit.id);
      listed.push({ id: unit.id, label: unit.label, path });
      walk(unit.id, [...path, unit.label]);
    }
  };
  walk(null, []);
  // Units of a loop hang under nothing the walk reaches: listed last, each at the top.
  for (const unit of tree) if (!seen.has(unit.id)) listed.push({ id: unit.id, label: unit.label, path: [] });
  return listed;
}
