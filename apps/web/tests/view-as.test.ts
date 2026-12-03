import { describe, expect, test } from 'bun:test';
import type { SessionUser } from '@clew/contracts';
import { viewAsOf, viewAsOptions } from '../src/view-as';

const one: SessionUser = { id: 'p', name: 'Sara', unitId: 'u-e', unitLabel: 'Ekonomi', role: 'manager' };
/** A manager employed on the archive who leads finance (D149): the archive is the unit she acts as. */
const ledElsewhere: SessionUser = {
  ...one,
  unitId: 'u-a',
  unitLabel: 'Arkivet',
  assignments: [
    { unitId: 'u-a', unitLabel: 'Arkivet', role: 'employee' },
    { unitId: 'u-e', unitLabel: 'Ekonomi', role: 'manager' },
  ],
};
/** A manager of two units, employed on the one she leads first by id. */
const twoLed: SessionUser = {
  ...one,
  assignments: [
    { unitId: 'u-e', unitLabel: 'Ekonomi', role: 'manager' },
    { unitId: 'u-h', unitLabel: 'HR', role: 'manager' },
  ],
};
/** An employee with two employments. */
const twoEmployed: SessionUser = {
  id: 'q',
  name: 'Ali',
  unitId: 'u-o',
  unitLabel: 'Omsorg',
  role: 'employee',
  assignments: [
    { unitId: 'u-k', unitLabel: 'Köket', role: 'employee' },
    { unitId: 'u-o', unitLabel: 'Omsorg', role: 'employee' },
  ],
};

describe('"Visa som" offers the assignments of a person who holds two or more (D167 item 6, D135)', () => {
  test('each assignment by its unit, with the role there under it, the unit the person acts as first', () => {
    expect(viewAsOptions(ledElsewhere)).toEqual([
      { value: 'u-a', label: 'Arkivet', description: 'Medarbetare' },
      { value: 'u-e', label: 'Ekonomi', description: 'Chef' },
    ]);
    expect(viewAsOptions(twoEmployed).map(o => o.value)).toEqual(['u-o', 'u-k']);
  });

  test('a person with one assignment, or one that says what the unit and role say, has none and no choice', () => {
    expect(viewAsOptions(one)).toEqual([]);
    expect(viewAsOptions({ ...one, assignments: [twoLed.assignments![0]!] })).toEqual([]);
    expect(viewAsOf(one, 'u-e')).toBeNull();
    expect(viewAsOf(one, null)).toBeNull();
  });
});

describe('the assignment shown as', () => {
  test('the one kept in the browser, while it is one of the session’s', () => {
    expect(viewAsOf(twoLed, 'u-h')).toBe('u-h');
    expect(viewAsOf(ledElsewhere, 'u-a')).toBe('u-a');
  });

  test('without a choice, the one Start’s Läget is about: a unit the person leads, not the one they only work on', () => {
    expect(viewAsOf(ledElsewhere, null)).toBe('u-e');
    expect(viewAsOf(twoLed, null)).toBe('u-e');
    // Someone who leads none: the unit they act as.
    expect(viewAsOf(twoEmployed, null)).toBe('u-o');
  });

  test('a kept unit that is no longer one of the session’s assignments is no choice: the default stands', () => {
    expect(viewAsOf(twoLed, 'u-gone')).toBe('u-e');
    // Another person's choice in the same browser, for a unit this person does not hold.
    expect(viewAsOf(twoEmployed, 'u-h')).toBe('u-o');
    expect(viewAsOf(twoEmployed, '')).toBe('u-o');
  });
});
