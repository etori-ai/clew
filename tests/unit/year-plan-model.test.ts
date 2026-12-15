import { describe, expect, test } from 'bun:test';
import type { YearPlanItem } from '@clew/contracts';
import {
  YEAR_PLAN_BAR_DAYS_MIN,
  yearPlanKey,
  yearPlanMark,
  yearPlanMonths,
  yearPlanOnHem,
  yearPlanTimeline,
} from '../../apps/web/src/pages/year-plan-model';

const TODAY = '2026-12-14';
const UNTIL = '2027-12-13';
const item = (id: string, from: string, to: string): YearPlanItem => ({
  id,
  title: id,
  time: { kind: 'period', from, to },
  from,
  to,
  state: from <= TODAY ? 'ongoing' : 'upcoming',
  days: 0,
});
const widthOf = (row: { days: number }[]) => row.reduce((sum, cell) => sum + cell.days, 0);

describe('the year plan page: the months of the list', () => {
  test('an occurrence stands in the month it starts in, one that started before today in today’s month, and an empty month is left out', () => {
    const months = yearPlanMonths(
      [
        item('bokslut', '2026-12-01', '2026-12-31'),
        item('jul', '2026-12-20', '2026-12-27'),
        item('kvartal', '2027-01-01', '2027-01-14'),
        item('lon', '2027-03-01', '2027-03-31'),
      ],
      TODAY,
    );
    expect(months.map(m => [m.id, m.name, m.year, m.items.map(i => i.id)])).toEqual([
      ['2026-12', 'December', '2026', ['bokslut', 'jul']],
      ['2027-01', 'Januari', '2027', ['kvartal']],
      ['2027-03', 'Mars', '2027', ['lon']],
    ]);
  });
  test('what started in an earlier month and is still on stands first, in today’s month', () => {
    const months = yearPlanMonths([item('lang', '2026-11-20', '2026-12-20')], TODAY);
    expect(months.map(m => m.id)).toEqual(['2026-12']);
  });
  test('an entry’s two occurrences in the year have keys of their own', () => {
    expect(yearPlanKey(item('plan', '2026-12-01', '2026-12-31'))).not.toBe(
      yearPlanKey(item('plan', '2027-12-01', '2027-12-31')),
    );
  });
});

describe('the year plan page: the timeline', () => {
  test('is a day a column from today to the last day, and every row is as wide as it', () => {
    const line = yearPlanTimeline(
      [
        item('bokslut', '2026-12-01', '2026-12-31'),
        item('kvartal', '2027-01-01', '2027-01-14'),
        item('lon', '2027-02-01', '2027-02-28'),
        item('samtal', '2027-02-15', '2027-03-15'),
      ],
      TODAY,
      UNTIL,
    );
    expect(line.days).toBe(365);
    expect(widthOf(line.ticks)).toBe(365);
    for (const row of line.rows) expect(widthOf(row)).toBe(365);
  });
  test('a bar is cut at today, lasts as long as its occurrence and has the days before it as an empty part', () => {
    const line = yearPlanTimeline(
      [item('bokslut', '2026-12-01', '2026-12-31'), item('lon', '2027-02-01', '2027-02-28')],
      TODAY,
      UNTIL,
    );
    expect(line.rows).toHaveLength(1);
    const row = line.rows[0]!;
    // 14–31 December is 18 days, then all of January, then February's 28 days.
    expect(row.map(cell => [cell.item?.id ?? null, cell.days])).toEqual([
      ['bokslut', 18],
      [null, 31],
      ['lon', 28],
      [null, 365 - 18 - 31 - 28],
    ]);
  });
  test('two occurrences that overlap stand in rows of their own; ones that do not share a row', () => {
    const line = yearPlanTimeline(
      [
        item('lon', '2027-02-01', '2027-02-28'),
        item('samtal', '2027-02-15', '2027-03-15'),
        item('rond', '2027-05-01', '2027-05-10'),
      ],
      TODAY,
      UNTIL,
    );
    expect(line.rows.map(row => row.flatMap(cell => (cell.item ? [cell.item.id] : [])))).toEqual([
      ['lon', 'rond'],
      ['samtal'],
    ]);
  });
  test('one day is drawn over the fewest days a bar has, also on the year’s last day, and a narrow bar is not named', () => {
    const line = yearPlanTimeline([item('dag', '2027-06-01', '2027-06-01'), item('sist', UNTIL, UNTIL)], TODAY, UNTIL);
    const bars = line.rows.flat().filter(cell => cell.item);
    expect(bars.map(cell => [cell.item!.id, cell.days, cell.named])).toEqual([
      ['dag', YEAR_PLAN_BAR_DAYS_MIN, false],
      ['sist', YEAR_PLAN_BAR_DAYS_MIN, false],
    ]);
    for (const row of line.rows) expect(widthOf(row)).toBe(365);
  });
  test('a bar from a share of the year’s width says its name', () => {
    const line = yearPlanTimeline([item('samtal', '2027-10-01', '2027-11-30')], TODAY, UNTIL);
    expect(line.rows[0]!.find(cell => cell.item)?.named).toBe(true);
  });
  test('the months over it: today’s month for the days it has left, the year after the first that has room and after January', () => {
    const line = yearPlanTimeline([], TODAY, UNTIL);
    expect(line.ticks.map(tick => [tick.label, tick.year ?? '', tick.days])).toEqual([
      ['dec', '', 18],
      ['jan', '2027', 31],
      ['feb', '', 28],
      ['mars', '', 31],
      ['apr', '', 30],
      ['maj', '', 31],
      ['juni', '', 30],
      ['juli', '', 31],
      ['aug', '', 31],
      ['sep', '', 30],
      ['okt', '', 31],
      ['nov', '', 30],
      ['dec', '', 13],
    ]);
    expect(line.rows).toEqual([]);
  });
  test('a month with only a few days left has no name, which would not fit over them', () => {
    const line = yearPlanTimeline([], '2026-12-28', '2027-12-27');
    expect(line.ticks[0]).toEqual({ id: '2026-12', days: 4, label: '' });
    expect(line.ticks[1]).toMatchObject({ label: 'jan', year: '2027' });
  });
});

describe('the mark at the end of a row on Hem', () => {
  test('what is on warns in its last week and is quiet before it', () => {
    expect(yearPlanMark({ state: 'ongoing', days: 17 })).toEqual({ variant: 'neutral', label: '17 dagar kvar' });
    expect(yearPlanMark({ state: 'ongoing', days: 7 })).toEqual({ variant: 'neutral', label: '7 dagar kvar' });
    expect(yearPlanMark({ state: 'ongoing', days: 6 })).toEqual({ variant: 'warning', label: '6 dagar kvar' });
    expect(yearPlanMark({ state: 'ongoing', days: 1 })).toEqual({ variant: 'warning', label: '1 dag kvar' });
    expect(yearPlanMark({ state: 'ongoing', days: 0 })).toEqual({ variant: 'warning', label: 'Sista dagen' });
  });
  test('what has not begun is quiet however near it is', () => {
    expect(yearPlanMark({ state: 'upcoming', days: 6 })).toEqual({ variant: 'neutral', label: 'Om 6 dagar' });
    expect(yearPlanMark({ state: 'upcoming', days: 1 })).toEqual({ variant: 'neutral', label: 'I morgon' });
  });
});

describe('what Hem lifts and what it lists', () => {
  const plain = item('bokslut', '2026-12-01', '2026-12-31');
  const toDo: YearPlanItem = { ...item('betyg', '2026-12-07', '2026-12-20'), focus: true };
  const coming: YearPlanItem = { ...item('lon', '2026-12-21', '2027-01-10'), focus: true };
  const none = new Set<string>();
  test('the first entry that asks the manager to do something and is on is lifted, and is not listed too', () => {
    expect(yearPlanOnHem([plain, toDo, coming], { closed: none })).toEqual({ lifted: toDo, listed: [plain, coming] });
  });
  test('nothing is lifted that asks nothing, or that has not begun', () => {
    expect(yearPlanOnHem([plain, coming], { closed: none })).toEqual({ lifted: undefined, listed: [plain, coming] });
  });
  test('an occurrence the person closed is listed, and the next one of the same entry is lifted again', () => {
    const closed = new Set([yearPlanKey(toDo)]);
    expect(yearPlanOnHem([plain, toDo], { closed })).toEqual({ lifted: undefined, listed: [plain, toDo] });
    const next: YearPlanItem = { ...toDo, from: '2027-12-07', to: '2027-12-20' };
    expect(yearPlanOnHem([next], { closed }).lifted).toBe(next);
  });
  test('the newer of the entry and the focus news has the surface: a news from the day it began or later goes first', () => {
    expect(yearPlanOnHem([toDo], { closed: none, newsDay: '2026-12-06' }).lifted).toBe(toDo);
    expect(yearPlanOnHem([toDo], { closed: none, newsDay: '2026-12-07' })).toEqual({
      lifted: undefined,
      listed: [toDo],
    });
    expect(yearPlanOnHem([toDo], { closed: none, newsDay: '2026-12-10' }).lifted).toBeUndefined();
  });
  test('the list holds three rows, whatever is lifted', () => {
    const rows = ['a', 'b', 'c', 'd'].map(id => item(id, '2026-12-01', '2026-12-31'));
    expect(yearPlanOnHem([toDo, ...rows], { closed: none }).listed).toEqual(rows.slice(0, 3));
    expect(yearPlanOnHem(rows, { closed: none }).listed).toEqual(rows.slice(0, 3));
  });
});
