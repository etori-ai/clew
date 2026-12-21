import { yearPlanAddDays, yearPlanDaysBetween, type Thread, type YearPlanItem } from '@clew/contracts';

/**
 * What the year's page draws, worked out from the year the server answered (D168): the months as a list's sections and
 * the timeline as rows of bars. Pure functions: the day it is and the last day come in with the answer, nothing reads
 * the clock, and nothing here draws.
 */

/** One occurrence's key on the page: an entry comes once for each of its occurrences in the year. */
export const yearPlanKey = (item: Pick<YearPlanItem, 'id' | 'from'>) => `${item.id}-${item.from}`;

/** Under this many days left, what is on is marked as a warning: the week a work item's due mark warns in. */
export const YEAR_PLAN_SOON_DAYS = 7;
/**
 * The mark at the end of a row on Hem: how far off the showing is in a word or two, a warning in the last week of what
 * is on and quiet otherwise. The row's line says the day ("Senast 20 december"), so the mark says only the distance.
 */
export function yearPlanMark(showing: Pick<YearPlanItem, 'state' | 'days'>): {
  variant: 'warning' | 'neutral';
  label: string;
} {
  const { state, days } = showing;
  if (state === 'upcoming') return { variant: 'neutral', label: days === 1 ? 'I morgon' : `Om ${days} dagar` };
  return {
    variant: days < YEAR_PLAN_SOON_DAYS ? 'warning' : 'neutral',
    label: days === 0 ? 'Sista dagen' : days === 1 ? '1 dag kvar' : `${days} dagar kvar`,
  };
}

/** How many entries Hem lists: the first of what the server answered; the rest are on the year's page. */
export const YEAR_PLAN_ROWS_ON_HEM = 3;
/** A work item as the year plan's place on Hem reads it. */
export type YearPlanWork = Pick<Thread, 'id' | 'connector' | 'topic' | 'state'>;
/**
 * The work item the scan made of an occurrence (D168 item 14), among the person's own: the core connector's item whose
 * topic begins with the entry and the occurrence's first day, as the server names it (`taskCard`). One occurrence may
 * have had several, since a change of the person's authority closes the item and makes a new one: the open one is
 * the item, else one the person dismissed. An item that is handled is none: nothing on it lets the person say it is
 * done, so only the scan closed it, because the entry stopped asking for a while or the item was replaced, and that
 * says nothing of the person.
 */
export function yearPlanWorkItem(item: Pick<YearPlanItem, 'id' | 'from'>, work: readonly YearPlanWork[]) {
  const made = work.filter(t => t.connector === 'clew' && t.topic.startsWith(`yearplan:${item.id}:${item.from}:`));
  return made.find(t => t.state === 'open') ?? made.find(t => t.state === 'dismissed');
}
const asks = (i: YearPlanItem) => i.focus === true && i.state === 'ongoing';
const NO_ROWS: ReadonlySet<string> = new Set();
/**
 * The entry Hem lifts to its focus surface (D168): the first that asks the manager to do something and is on, unless
 * the person has closed that occurrence here, or has put its work item away in Att göra: dismissed it, set it aside
 * ("Inte nu") or handed it on. `needs` holds the work items that need the person now, as Hem reads them; without it
 * every open item counts. The surface holds one thing, the newest, as the reference's does: a focus news published
 * on `newsDay` goes before an occurrence that began that day or earlier, and after one that began later.
 * `liftedWork` is the lifted entry's own work item, which Hem leaves out from under "Behöver dig" for as long as the
 * entry has the surface.
 */
export function yearPlanLifted(
  items: readonly YearPlanItem[],
  {
    closed,
    newsDay,
    work = [],
    needs,
  }: {
    closed: ReadonlySet<string>;
    newsDay?: string | undefined;
    work?: readonly YearPlanWork[];
    needs?: ReadonlySet<string> | undefined;
  },
): { lifted: YearPlanItem | undefined; liftedWork?: string | undefined } {
  const waitsForThePerson = (i: YearPlanItem) => {
    const item = yearPlanWorkItem(i, work);
    return !item || (item.state === 'open' && (!needs || needs.has(item.id)));
  };
  const lifted = items.find(
    i => asks(i) && !closed.has(yearPlanKey(i)) && (newsDay === undefined || i.from > newsDay) && waitsForThePerson(i),
  );
  return { lifted, liftedWork: lifted && yearPlanWorkItem(lifted, work)?.id };
}
/**
 * The occurrences whose work item the person has dismissed and that this browser does not yet keep closed (D168 item
 * 14), by their keys. Hem keeps each closed as Stäng does, because the list of work items forgets a dismissed one a
 * week after it was dismissed while the occurrence may last longer: from then on the kept key is what says that the
 * person is done with it.
 */
export function yearPlanDismissed(
  items: readonly YearPlanItem[],
  { closed, work }: { closed: ReadonlySet<string>; work: readonly YearPlanWork[] },
): string[] {
  return items
    .filter(i => asks(i) && !closed.has(yearPlanKey(i)) && yearPlanWorkItem(i, work)?.state === 'dismissed')
    .map(yearPlanKey);
}
/**
 * The entries Hem lists beside the board (D168): every one but the lifted, so a closed or waiting entry is never lost,
 * except one whose work item is a row Hem draws under "Behöver dig" (`drawn`, those rows' ids), which is not said
 * twice. An entry whose work item is further down than Hem draws, set aside, handed on or dismissed is listed.
 */
export function yearPlanListed(
  items: readonly YearPlanItem[],
  {
    lifted,
    work = [],
    drawn = NO_ROWS,
  }: { lifted?: YearPlanItem | undefined; work?: readonly YearPlanWork[]; drawn?: ReadonlySet<string> },
): YearPlanItem[] {
  const isARow = (i: YearPlanItem) => {
    const item = asks(i) ? yearPlanWorkItem(i, work) : undefined;
    return !!item && drawn.has(item.id);
  };
  return items.filter(i => i !== lifted && !isARow(i)).slice(0, YEAR_PLAN_ROWS_ON_HEM);
}
/** What Hem draws of the year plan: `yearPlanLifted` and, for the rows Hem then draws, `yearPlanListed`. */
export function yearPlanOnHem(
  items: readonly YearPlanItem[],
  options: Parameters<typeof yearPlanLifted>[1] & { drawn?: ReadonlySet<string> },
): { lifted: YearPlanItem | undefined; listed: YearPlanItem[]; liftedWork?: string | undefined } {
  const { lifted, liftedWork } = yearPlanLifted(items, options);
  return {
    lifted,
    listed: yearPlanListed(items, {
      lifted,
      ...(options.work ? { work: options.work } : {}),
      ...(options.drawn ? { drawn: options.drawn } : {}),
    }),
    liftedWork,
  };
}

const monthWord = new Intl.DateTimeFormat('sv-SE', { month: 'long', timeZone: 'UTC' });
const shortMonthWord = new Intl.DateTimeFormat('sv-SE', { month: 'short', timeZone: 'UTC' });
const firstOf = (month: string) => new Date(month + '-01T00:00:00Z');
const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

/** A month of the list: its name, its year and the occurrences that stand in it. */
export interface YearPlanMonth {
  /** `2027-01`. */
  id: string;
  /** "Januari". */
  name: string;
  year: string;
  items: YearPlanItem[];
}
/**
 * The year month by month: an occurrence stands in the month it starts in, and one that started before today in
 * today's month, so what is on is first. A month with nothing in it is left out.
 */
export function yearPlanMonths(items: readonly YearPlanItem[], today: string): YearPlanMonth[] {
  const months: YearPlanMonth[] = [];
  for (const item of items) {
    const id = (item.from < today ? today : item.from).slice(0, 7);
    const last = months.at(-1);
    if (last?.id === id) last.items.push(item);
    else months.push({ id, name: capital(monthWord.format(firstOf(id))), year: id.slice(0, 4), items: [item] });
  }
  return months;
}

/** The fewest days a bar is drawn over, so that one day can still be seen in a year's width. */
export const YEAR_PLAN_BAR_DAYS_MIN = 4;
/** A bar says its name from this share of the year's width; a narrower one is named by the list alone. */
export const YEAR_PLAN_BAR_NAMED_FROM = 0.06;
/** A month's part of the timeline says its name from this many days; today's month may have fewer left. */
const MONTH_NAMED_FROM = 12;
/** A month's part has room for the year after its name from this many days. */
const YEAR_NAMED_FROM = 24;

/** A part of a timeline's row: so many days of nothing, or an occurrence's bar over so many days. */
export interface YearPlanCell {
  days: number;
  item?: YearPlanItem;
  /** The bar is wide enough to say its name. */
  named?: boolean;
}
/** A month's part of the timeline's head: so many days, and its name where it has room for it. */
export interface YearPlanTick {
  id: string;
  days: number;
  /** "dec", and the year after it in the first part and in each January. */
  label: string;
  year?: string;
}
export interface YearPlanTimeline {
  /** How many days the timeline is wide: from today to the last day, both counted. */
  days: number;
  ticks: YearPlanTick[];
  /** The rows, each as many days wide as the timeline: its bars in order with what lies between them. */
  rows: YearPlanCell[][];
}
/**
 * The year as a timeline from `today` to `until`: the occurrences as bars in as few rows as hold them without two
 * overlapping, each row cut into the days before, between and after its bars, so a grid of one column a day can draw
 * it. A bar is cut at today and at the last day, and is never fewer than `YEAR_PLAN_BAR_DAYS_MIN` days wide.
 */
export function yearPlanTimeline(items: readonly YearPlanItem[], today: string, until: string): YearPlanTimeline {
  const days = yearPlanDaysBetween(today, until) + 1;
  const bars = items
    .map(item => {
      const first = Math.max(0, yearPlanDaysBetween(today, item.from));
      const last = Math.min(days - 1, yearPlanDaysBetween(today, item.to));
      const width = Math.min(days, Math.max(last - first + 1, YEAR_PLAN_BAR_DAYS_MIN));
      const start = Math.min(first, days - width);
      return { item, start, end: start + width - 1 };
    })
    .filter(bar => bar.end >= 0 && bar.start < days)
    .sort((a, b) => a.start - b.start);
  const packed: (typeof bars)[] = [];
  for (const bar of bars) {
    const row = packed.find(r => r.at(-1)!.end < bar.start);
    if (row) row.push(bar);
    else packed.push([bar]);
  }
  const rows = packed.map(row => {
    const cells: YearPlanCell[] = [];
    let at = 0;
    for (const bar of row) {
      if (bar.start > at) cells.push({ days: bar.start - at });
      const width = bar.end - bar.start + 1;
      cells.push({ days: width, item: bar.item, named: width / days >= YEAR_PLAN_BAR_NAMED_FROM });
      at = bar.end + 1;
    }
    if (at < days) cells.push({ days: days - at });
    return cells;
  });
  const ticks: YearPlanTick[] = [];
  for (let day = today; day <= until;) {
    const id = day.slice(0, 7);
    const next = new Date(Date.UTC(Number(id.slice(0, 4)), Number(id.slice(5, 7)), 1)).toISOString().slice(0, 10);
    const end = next > until ? yearPlanAddDays(until, 1) : next;
    const width = yearPlanDaysBetween(day, end);
    const named = width >= MONTH_NAMED_FROM;
    // The year stands after the first month that has room for it and after each January.
    const year = (named && id.endsWith('-01')) || (width >= YEAR_NAMED_FROM && !ticks.some(t => t.year));
    ticks.push({
      id,
      days: width,
      label: named ? shortMonthWord.format(firstOf(id)).replace('.', '') : '',
      ...(year ? { year: id.slice(0, 4) } : {}),
    });
    day = end;
  }
  return { days, ticks, rows };
}
