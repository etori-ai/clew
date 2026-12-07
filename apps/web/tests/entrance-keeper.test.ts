import { describe, expect, test } from 'bun:test';
import { ENTRANCES_PART, entrancesCounterOf, entrancesMoved } from '../src/entrance-keeper';

/**
 * Whether the change stream says the audience entrances moved (D165 item 6), so the browser reads the session again
 * for `keepsEntrance`: only the entrances' counter, the sixth part of the revision as the server folds the shared
 * counters in, and never on the first revision a connection says.
 */
describe("the entrances' counter in the stream's revision", () => {
  test('is the sixth part, after the own counter and the four counters everyone sees', () => {
    expect(ENTRANCES_PART).toBe(5);
    expect(entrancesCounterOf('12:3:4:5:6:7:8')).toBe('7');
    expect(entrancesCounterOf('12')).toBeUndefined();
  });
  test('moves the session read only when it changes, not on another counter and not on the first revision', () => {
    expect(entrancesMoved(undefined, '1:0:0:0:0:1')).toBe(false);
    expect(entrancesMoved('1:0:0:0:0:1', '2:0:0:0:0:1')).toBe(false);
    expect(entrancesMoved('1:0:0:0:0:1', '1:0:3:0:0:1:9')).toBe(false);
    expect(entrancesMoved('1:0:0:0:0:1', '1:0:0:0:0:2')).toBe(true);
    expect(entrancesMoved('1', '2')).toBe(false);
  });
});
