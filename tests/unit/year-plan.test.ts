import { describe, expect, test } from 'bun:test';
import {
  YearPlanEntryInputSchema,
  checkContract,
  isYearPlanDay,
  yearPlanBetween,
  yearPlanByText,
  yearPlanDaysText,
  yearPlanInputOf,
  yearPlanInputProblem,
  yearPlanLinkOf,
  yearPlanNext,
  yearPlanOccurrences,
  yearPlanShows,
  yearPlanSpanText,
  yearPlanUntil,
  yearPlanWhenText,
  type YearPlanEntryInput,
  type YearPlanTime,
} from '@clew/contracts';

/**
 * The year plan's arithmetic (D168), which the server and the administration's form both run: when a time occurs, what
 * it shows on a day, what a link's address may be and what is wrong with an entry.
 */
const february: YearPlanTime = { kind: 'yearly', month: 2, day: 1, days: 28 };
const input = (overrides: Partial<YearPlanEntryInput> = {}): YearPlanEntryInput => ({
  title: 'Löneöversyn',
  time: february,
  showDaysBefore: 14,
  audience: { unitId: null },
  ...overrides,
});

describe('when a time occurs', () => {
  test('a date and a period have their one occurrence, whatever the year', () => {
    expect(yearPlanOccurrences({ kind: 'date', on: '2027-03-15' }, 1999)).toEqual([
      { from: '2027-03-15', to: '2027-03-15' },
    ]);
    expect(yearPlanOccurrences({ kind: 'period', from: '2026-12-15', to: '2027-01-15' }, 2030)).toEqual([
      { from: '2026-12-15', to: '2027-01-15' },
    ]);
  });
  test('a yearly time starts on its day of its month and lasts its days, the first counted', () => {
    expect(yearPlanOccurrences(february, 2027)).toEqual([{ from: '2027-02-01', to: '2027-02-28' }]);
    expect(yearPlanOccurrences({ kind: 'yearly', month: 12, day: 15, days: 32 }, 2026)).toEqual([
      { from: '2026-12-15', to: '2027-01-15' },
    ]);
  });
  test('a quarterly time starts in January, April, July and October', () => {
    expect(yearPlanOccurrences({ kind: 'quarterly', day: 1, days: 14 }, 2027).map(s => s.from)).toEqual([
      '2027-01-01',
      '2027-04-01',
      '2027-07-01',
      '2027-10-01',
    ]);
  });
  test('a day the month does not have is the last day of the month', () => {
    const starts = (year: number) => yearPlanOccurrences({ kind: 'monthly', day: 31, days: 1 }, year).map(s => s.from);
    expect(starts(2027).slice(0, 4)).toEqual(['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
    expect(starts(2028)[1]).toBe('2028-02-29');
    expect(starts(2027)).toHaveLength(12);
  });
});

describe('what a time shows on a day', () => {
  test('nothing before the days it shows from, then that it comes, then that it is on, then nothing', () => {
    expect(yearPlanShows(february, 14, '2027-01-17')).toBeUndefined();
    expect(yearPlanShows(february, 14, '2027-01-18')).toEqual({
      from: '2027-02-01',
      to: '2027-02-28',
      state: 'upcoming',
      days: 14,
    });
    expect(yearPlanShows(february, 14, '2027-01-31')).toMatchObject({ state: 'upcoming', days: 1 });
    expect(yearPlanShows(february, 14, '2027-02-01')).toMatchObject({ state: 'ongoing', days: 27 });
    expect(yearPlanShows(february, 14, '2027-02-28')).toMatchObject({ state: 'ongoing', days: 0 });
    expect(yearPlanShows(february, 14, '2027-03-01')).toBeUndefined();
  });
  test('with no days before, it shows from its first day', () => {
    expect(yearPlanShows(february, 0, '2027-01-31')).toBeUndefined();
    expect(yearPlanShows(february, 0, '2027-02-01')).toMatchObject({ state: 'ongoing' });
  });
  test('the turn of the year loses nothing: an occurrence from last year is on, and next year comes', () => {
    expect(yearPlanShows({ kind: 'yearly', month: 12, day: 15, days: 32 }, 0, '2027-01-10')).toEqual({
      from: '2026-12-15',
      to: '2027-01-15',
      state: 'ongoing',
      days: 5,
    });
    expect(yearPlanShows({ kind: 'yearly', month: 1, day: 5, days: 3 }, 10, '2026-12-28')).toEqual({
      from: '2027-01-05',
      to: '2027-01-07',
      state: 'upcoming',
      days: 8,
    });
  });
  test('a date that has passed shows nothing and has no next occurrence', () => {
    const passed: YearPlanTime = { kind: 'date', on: '2026-01-01' };
    expect(yearPlanShows(passed, 90, '2026-12-11')).toBeUndefined();
    expect(yearPlanNext(passed, '2026-12-11')).toBeUndefined();
    expect(yearPlanNext({ kind: 'date', on: '2026-12-11' }, '2026-12-11')).toEqual({
      from: '2026-12-11',
      to: '2026-12-11',
    });
  });
  test('the next occurrence is the one that is on, or else the next to start', () => {
    expect(yearPlanNext(february, '2027-02-10')).toEqual({ from: '2027-02-01', to: '2027-02-28' });
    expect(yearPlanNext(february, '2027-03-01')).toEqual({ from: '2028-02-01', to: '2028-02-28' });
  });
});

describe('the occurrences of a span', () => {
  test('every occurrence that lies wholly or partly in it, by first day', () => {
    expect(
      yearPlanBetween({ kind: 'quarterly', day: 1, days: 14 }, '2026-12-11', '2027-12-10').map(s => s.from),
    ).toEqual(['2027-01-01', '2027-04-01', '2027-07-01', '2027-10-01']);
    // One that began before the span and is still on is part of it; one that ended the day before is not.
    expect(yearPlanBetween({ kind: 'yearly', month: 12, day: 1, days: 20 }, '2026-12-20', '2027-12-19')).toEqual([
      { from: '2026-12-01', to: '2026-12-20' },
      { from: '2027-12-01', to: '2027-12-20' },
    ]);
    expect(yearPlanBetween({ kind: 'yearly', month: 12, day: 1, days: 19 }, '2026-12-20', '2027-11-30')).toEqual([]);
    expect(yearPlanBetween({ kind: 'date', on: '2027-03-15' }, '2026-12-11', '2027-12-10')).toHaveLength(1);
    expect(yearPlanBetween({ kind: 'date', on: '2027-12-11' }, '2026-12-11', '2027-12-10')).toEqual([]);
  });
  test('a person reads twelve months: to the day before the same date next year', () => {
    expect(yearPlanUntil('2026-12-11')).toBe('2027-12-10');
    expect(yearPlanUntil('2027-01-01')).toBe('2027-12-31');
    expect(yearPlanUntil('2028-02-29')).toBe('2029-02-27');
  });
});

describe("a link's address", () => {
  test('an absolute https address opens in a new tab, and a path from one slash is a page of Clew', () => {
    expect(yearPlanLinkOf('https://lon.example.org/oversyn?ar=2027')).toEqual({
      kind: 'external',
      href: 'https://lon.example.org/oversyn?ar=2027',
    });
    expect(yearPlanLinkOf('/talks')).toEqual({ kind: 'page', href: '/talks' });
  });
  test('anything else says nothing usable', () => {
    for (const href of [
      '',
      'http://lon.example.org',
      'javascript:alert(1)',
      '//evil.example.org',
      '/\\evil.example.org',
      'https://user:secret@lon.example.org',
      'https://lon.example.org/a b',
      'lon.example.org',
      'mailto:hr@example.org',
      '/talks\n',
    ])
      expect(yearPlanLinkOf(href)).toBeNull();
  });
});

describe('what is wrong with an entry', () => {
  test('an entry that holds has no problem', () => {
    expect(yearPlanInputProblem(input())).toBeUndefined();
    expect(
      yearPlanInputProblem(
        input({ text: 'Rad ett.\nRad två.', link: { label: 'Öppna', href: '/talks' }, audience: { unitId: 'vard' } }),
      ),
    ).toBeUndefined();
  });
  test('each thing the schema cannot say is named in Swedish', () => {
    expect(yearPlanInputProblem(input({ title: '   ' }))).toBe('Skriv en rubrik.');
    expect(yearPlanInputProblem(input({ title: 'Löne\u0000översyn' }))).toBe(
      'Texten innehåller tecken som inte kan sparas.',
    );
    expect(yearPlanInputProblem(input({ link: { label: 'Öppna', href: 'http://lon.example.org' } }))).toBe(
      'Länken ska vara en adress som börjar med https:// eller en sida i Clew som börjar med /.',
    );
    expect(yearPlanInputProblem(input({ link: { label: '  ', href: '/talks' } }))).toBe('Skriv länkens text.');
    expect(yearPlanInputProblem(input({ time: { kind: 'date', on: '2027-02-30' } }))).toBe('Datumet finns inte.');
    expect(yearPlanInputProblem(input({ time: { kind: 'period', from: '2027-03-10', to: '2027-03-01' } }))).toBe(
      'Sista dagen kan inte vara före första dagen.',
    );
    expect(yearPlanInputProblem(input({ time: { kind: 'period', from: '2027-01-01', to: '2028-01-02' } }))).toBe(
      'En period kan vara högst 366 dagar.',
    );
    expect(
      yearPlanInputProblem(input({ time: { kind: 'period', from: '2027-01-01', to: '2028-01-01' } })),
    ).toBeUndefined();
  });
  test('the schema refuses what it can: an occurrence longer than its interval, and a field it does not know', () => {
    expect(checkContract(YearPlanEntryInputSchema, input())).toBe(true);
    expect(checkContract(YearPlanEntryInputSchema, input({ time: { kind: 'monthly', day: 1, days: 29 } }))).toBe(false);
    expect(checkContract(YearPlanEntryInputSchema, input({ time: { kind: 'quarterly', day: 1, days: 90 } }))).toBe(
      false,
    );
    expect(checkContract(YearPlanEntryInputSchema, input({ showDaysBefore: 91 }))).toBe(false);
    expect(checkContract(YearPlanEntryInputSchema, { ...input(), role: 'employee' })).toBe(false);
    expect(checkContract(YearPlanEntryInputSchema, input({ title: 'x'.repeat(81) }))).toBe(false);
  });
  test('an entry is stored without surrounding spaces, and an empty text is left out', () => {
    expect(
      yearPlanInputOf(input({ title: '  Löneöversyn ', text: '  ', link: { label: ' Öppna ', href: '/talks' } })),
    ).toEqual(input({ link: { label: 'Öppna', href: '/talks' } }));
    expect(isYearPlanDay('2028-02-29')).toBe(true);
    expect(isYearPlanDay('2027-02-29')).toBe(false);
  });
});

describe('as a person reads it', () => {
  test('an occurrence', () => {
    expect(yearPlanSpanText({ from: '2027-02-01', to: '2027-02-28' })).toBe('1–28 februari 2027');
    expect(yearPlanSpanText({ from: '2027-01-25', to: '2027-03-19' })).toBe('25 januari–19 mars 2027');
    expect(yearPlanSpanText({ from: '2026-12-15', to: '2027-01-15' })).toBe('15 december 2026–15 januari 2027');
    expect(yearPlanSpanText({ from: '2027-03-15', to: '2027-03-15' })).toBe('15 mars 2027');
  });
  test('how often a time comes', () => {
    expect(yearPlanWhenText({ kind: 'monthly', day: 25, days: 3 })).toBe('Varje månad');
    expect(yearPlanWhenText({ kind: 'quarterly', day: 1, days: 14 })).toBe('Varje kvartal');
    expect(yearPlanWhenText(february)).toBe('Varje år i februari');
    expect(yearPlanWhenText({ kind: 'date', on: '2027-03-15' })).toBe('15 mars 2027');
  });
  test('how far off a showing is', () => {
    expect(yearPlanDaysText({ state: 'ongoing', days: 0 })).toBe('Sista dagen i dag');
    expect(yearPlanDaysText({ state: 'ongoing', days: 1 })).toBe('1 dag kvar');
    expect(yearPlanDaysText({ state: 'ongoing', days: 12 })).toBe('12 dagar kvar');
    expect(yearPlanDaysText({ state: 'upcoming', days: 1 })).toBe('Börjar i morgon');
    expect(yearPlanDaysText({ state: 'upcoming', days: 9 })).toBe('Börjar om 9 dagar');
  });
  test('the day a showing turns on: the last day of what is on, the first day of what has not begun', () => {
    expect(yearPlanByText({ state: 'ongoing', from: '2026-12-07', to: '2026-12-20' })).toBe('Senast 20 december');
    expect(yearPlanByText({ state: 'upcoming', from: '2027-01-01', to: '2027-01-14' })).toBe('Börjar 1 januari');
  });
});
