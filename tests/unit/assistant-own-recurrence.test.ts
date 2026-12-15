import { describe, expect, test } from 'bun:test';
import fc from 'fast-check';
import { nextOccurrence, taskFires } from '../../apps/server/src/threads/domain';
import type { Recurrence } from '../../packages/contracts/src/index';

/**
 * When a recurring reminder of the assistant's comes back (D176 item 9): `nextOccurrence` keeps the local wall time in
 * Stockholm across a change of daylight saving time, skips Saturday and Sunday for a working day, keeps the day of the
 * month or takes the month's last, and is always after the time it is asked from, however late a reminder fired.
 */
const local = (instant: string) =>
  new Intl.DateTimeFormat('sv-SE', {
    timeZone: 'Europe/Stockholm',
    dateStyle: 'short',
    timeStyle: 'short',
    hourCycle: 'h23',
  }).format(new Date(instant));
const weekday = (instant: string) =>
  new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Stockholm', weekday: 'short' }).format(new Date(instant));

describe('the next time a recurring reminder comes', () => {
  test('every day keeps 09:00 in Stockholm across the change to summer time and back', () => {
    // Friday 27 March 09:00 CET; the clocks go forward on Sunday 29 March.
    const first = '2026-03-27T08:00:00.000Z';
    expect(nextOccurrence(first, 'day', first)).toBe('2026-03-28T08:00:00.000Z');
    expect(nextOccurrence(first, 'day', '2026-03-28T08:00:00.000Z')).toBe('2026-03-29T07:00:00.000Z');
    expect(local('2026-03-29T07:00:00.000Z')).toBe('2026-03-29 09:00');
    // Saturday 24 October 09:00 CEST; the clocks go back on Sunday 25 October.
    const autumn = '2026-10-24T07:00:00.000Z';
    expect(nextOccurrence(autumn, 'day', autumn)).toBe('2026-10-25T08:00:00.000Z');
    expect(local('2026-10-25T08:00:00.000Z')).toBe('2026-10-25 09:00');
  });
  test('a time the change to summer time skips comes an hour later that day, and at its own time the day after', () => {
    // 02:30 on Saturday 28 March; on Sunday 29 March the clock goes from 02:00 to 03:00.
    const first = '2026-03-28T01:30:00.000Z';
    expect(local(first)).toBe('2026-03-28 02:30');
    expect(nextOccurrence(first, 'day', first)).toBe('2026-03-29T01:30:00.000Z');
    expect(local('2026-03-29T01:30:00.000Z')).toBe('2026-03-29 03:30');
    expect(nextOccurrence(first, 'day', '2026-03-29T01:30:00.000Z')).toBe('2026-03-30T00:30:00.000Z');
    expect(local('2026-03-30T00:30:00.000Z')).toBe('2026-03-30 02:30');
  });
  test('every working day skips Saturday and Sunday', () => {
    const friday = '2026-12-11T08:00:00.000Z';
    expect(nextOccurrence(friday, 'weekday', friday)).toBe('2026-12-14T08:00:00.000Z');
    expect(weekday('2026-12-14T08:00:00.000Z')).toBe('Mon');
    // Set for a Saturday, it comes that Saturday as asked, then on Monday.
    const saturday = '2026-12-12T08:00:00.000Z';
    expect(nextOccurrence(saturday, 'weekday', saturday)).toBe('2026-12-14T08:00:00.000Z');
    expect(nextOccurrence(friday, 'weekday', '2026-12-14T08:00:00.000Z')).toBe('2026-12-15T08:00:00.000Z');
  });
  test('every week is the same day of the week at the same local time, across a change of daylight saving time', () => {
    const thursday = '2026-12-10T13:30:00.000Z';
    expect(nextOccurrence(thursday, 'week', thursday)).toBe('2026-12-17T13:30:00.000Z');
    const monday = '2026-03-23T08:00:00.000Z';
    expect(nextOccurrence(monday, 'week', monday)).toBe('2026-03-30T07:00:00.000Z');
    expect(local('2026-03-30T07:00:00.000Z')).toBe('2026-03-30 09:00');
  });
  test('every month keeps the day of the month, the last day of a shorter month, and goes back to the 31st after it', () => {
    const first = '2026-01-31T08:00:00.000Z';
    expect(nextOccurrence(first, 'month', first)).toBe('2026-02-28T08:00:00.000Z');
    // From 28 February the next is 31 March, not 28 March, at 09:00 summer time.
    expect(nextOccurrence(first, 'month', '2026-02-28T08:00:00.000Z')).toBe('2026-03-31T07:00:00.000Z');
    expect(local('2026-03-31T07:00:00.000Z')).toBe('2026-03-31 09:00');
    expect(nextOccurrence(first, 'month', '2026-03-31T07:00:00.000Z')).toBe('2026-04-30T07:00:00.000Z');
    // A leap year's February has the 29th.
    expect(nextOccurrence('2028-01-31T08:00:00.000Z', 'month', '2028-01-31T08:00:00.000Z')).toBe(
      '2028-02-29T08:00:00.000Z',
    );
  });
  test('one fired late is not made up for: the next time is after now, however many times lie between', () => {
    const monday = '2026-12-07T08:00:00.000Z';
    expect(nextOccurrence(monday, 'day', '2026-12-10T12:00:00.000Z')).toBe('2026-12-11T08:00:00.000Z');
    expect(nextOccurrence(monday, 'week', '2026-12-30T12:00:00.000Z')).toBe('2027-01-04T08:00:00.000Z');
    expect(nextOccurrence('2026-01-15T08:00:00.000Z', 'month', '2026-05-20T10:00:00.000Z')).toBe(
      '2026-06-15T07:00:00.000Z',
    );
    // Asked at the very time of one, the next is the one after it.
    expect(nextOccurrence(monday, 'day', '2026-12-08T08:00:00.000Z')).toBe('2026-12-09T08:00:00.000Z');
  });
  test('whatever the recurrence and however late, the next time is after now, at the first time’s local time, on a day the recurrence allows', () => {
    const recurrence = fc.constantFrom<Recurrence>('day', 'weekday', 'week', 'month');
    // A first time at a whole quarter of an hour between 06:00 and 21:45 on a day of 2026, and a time after it.
    const draw = fc.record({
      every: recurrence,
      day: fc.integer({ min: 0, max: 364 }),
      quarter: fc.integer({ min: 24, max: 87 }),
      later: fc.integer({ min: 0, max: 3 * 365 * 24 * 60 }),
    });
    fc.assert(
      fc.property(draw, ({ every, day, quarter, later }) => {
        const date = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
        const wall = `${String(Math.floor(quarter / 4)).padStart(2, '0')}:${String((quarter % 4) * 15).padStart(2, '0')}`;
        // The instant of that wall time in Stockholm, by trying both offsets.
        const first = ['+01:00', '+02:00']
          .map(offset => new Date(`${date}T${wall}:00${offset}`).toISOString())
          .find(instant => local(instant) === `${date} ${wall}`)!;
        const after = new Date(Date.parse(first) + later * 60_000).toISOString();
        const next = nextOccurrence(first, every, after);
        expect(Date.parse(next)).toBeGreaterThan(Date.parse(after));
        expect(local(next).slice(11)).toBe(wall);
        if (every === 'weekday') expect(['Sat', 'Sun']).not.toContain(weekday(next));
        if (every === 'week') expect(weekday(next)).toBe(weekday(first));
        if (every === 'month') {
          const [y, m] = local(next).slice(0, 7).split('-').map(Number);
          const last = new Date(Date.UTC(y!, m!, 0)).getUTCDate();
          expect(Number(local(next).slice(8, 10))).toBe(Math.min(Number(date.slice(8, 10)), last));
        }
        // Never more than one period after `after`.
        const period = { day: 1, weekday: 3, week: 7, month: 31 }[every] * 86_400_000 + 3_600_000;
        expect(Date.parse(next) - Date.parse(after)).toBeLessThanOrEqual(period);
      }),
      { numRuns: 400 },
    );
  });
});

describe('the fence of a task’s scheduled job', () => {
  const task = { state: 'active' as const, generation: 2, dueAt: '2026-12-12T08:00:00.000Z' };
  test('fires only for an active task with the job’s generation that is due', () => {
    expect(taskFires(task, 2, '2026-12-12T08:00:00.000Z')).toBe(true);
    expect(taskFires(task, 1, '2026-12-12T09:00:00.000Z')).toBe(false);
    expect(taskFires(task, 2, '2026-12-12T07:59:59.999Z')).toBe(false);
    expect(taskFires({ ...task, state: 'cancelled' }, 2, '2026-12-12T09:00:00.000Z')).toBe(false);
    expect(taskFires(undefined, 2, '2026-12-12T09:00:00.000Z')).toBe(false);
  });
});
