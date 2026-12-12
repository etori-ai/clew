import { describe, expect, test } from 'bun:test';
import type { AssistantOwn, AssistantTask, ExecutionSummary, Receipt } from '@clew/contracts';
import {
  ACTS_LABEL,
  NOT_ANSWERED,
  OWN_STEPS,
  UNDONE,
  actKey,
  actionWords,
  everyWords,
  markRemoved,
  notRemovedWords,
  ownState,
  ownStateWords,
  ownUnreadable,
  reminderWords,
  removedWords,
  undoLabel,
  undoName,
  wasRemovedHere,
  withoutOwn,
  type NoteAct,
  type ReminderAct,
} from '../src/components/conversation/acts-state';

/**
 * What the assistant carried out alone in a turn (D176 item 8), as the receipt under its answer says it: the words of a
 * reminder, a note and an action, whether a reminder or a note still stands in the person's own data, and where an
 * action's work item stands.
 */
const AT = '2026-12-11T10:00:00.000Z';
const reminder = (id: string, change: Partial<ReminderAct> = {}): ReminderAct => ({
  kind: 'reminder',
  id,
  text: 'Ring Anna om schemat',
  dueAt: '2026-12-18T08:00:00.000Z',
  ...change,
});
const note = (id: string): NoteAct => ({ kind: 'note', id, text: 'Föredrar möten på förmiddagen' });
const task = (id: string, state: AssistantTask['state'] = 'active'): AssistantTask => ({
  id,
  kind: 'reminder',
  text: 'Ring Anna om schemat',
  dueAt: '2026-12-18T08:00:00.000Z',
  state,
  createdAt: AT,
});
const own = (reminders: AssistantTask[], notes: string[] = []): AssistantOwn => ({
  reminders,
  notes: notes.map(id => ({ id, text: 'Föredrar möten på förmiddagen', createdAt: AT })),
});
const execution = (change: Partial<ExecutionSummary> = {}): ExecutionSummary => ({
  id: 'execution:1',
  decisionId: 'decision:1',
  operation: 'hr.approveLeave',
  state: 'succeeded',
  reason: null,
  compensates: null,
  ...change,
});
const receipt: Receipt = {
  at: AT,
  headline: 'Ledigheten är beviljad.',
  rows: [{ ref: 'r1', label: 'Anna Ek', outcome: 'done', detail: '' }],
  undoUntil: '2026-12-11T10:10:00.000Z',
  undoCapability: 'hr.revokeLeave',
};

describe('a reminder in words', () => {
  test('when it comes, in Swedish time, as a date and never as a word for a day near today', () => {
    expect(reminderWords(reminder('r1'), '2026-12-12')).toBe('Påminnelse satt: fredag 18 december kl. 09:00');
    expect(reminderWords(reminder('r1'), '2026-12-17')).toBe('Påminnelse satt: fredag 18 december kl. 09:00');
  });
  test('the year when it is not this year, and how often it comes back', () => {
    expect(reminderWords(reminder('r1', { dueAt: '2027-01-08T08:00:00.000Z' }), '2026-12-12')).toBe(
      'Påminnelse satt: fredag 8 januari 2027 kl. 09:00',
    );
    expect(reminderWords(reminder('r1', { every: 'week' }), '2026-12-12')).toBe(
      'Påminnelse satt: fredag 18 december kl. 09:00, sedan varje vecka',
    );
    expect(['day', 'weekday', 'week', 'month'].map(e => everyWords(e as 'day'))).toEqual([
      'varje dag',
      'varje vardag',
      'varje vecka',
      'varje månad',
    ]);
  });
  test('summer time is said as the clock shows it', () => {
    expect(reminderWords(reminder('r1', { dueAt: '2027-06-04T07:30:00.000Z' }), '2027-01-01')).toBe(
      'Påminnelse satt: fredag 4 juni kl. 09:30',
    );
  });
});

describe('whether a reminder or a note still stands', () => {
  test('a reminder among the active ones waits, and its button is Ångra, named with its text', () => {
    expect(ownState(reminder('r1'), own([task('r1')]), false)).toBe('waiting');
    expect(ownStateWords('reminder', 'waiting')).toBeNull();
    expect(undoLabel('reminder')).toBe('Ångra');
    expect(undoName(reminder('r1'))).toBe('Ångra påminnelsen: Ring Anna om schemat');
  });
  test('taken away here it is removed; gone otherwise, or no longer active, it no longer waits', () => {
    expect(ownState(reminder('r1'), own([]), true)).toBe('removed');
    expect(ownStateWords('reminder', 'removed')).toBe('Påminnelsen är borttagen.');
    expect(ownState(reminder('r1'), own([]), false)).toBe('over');
    expect(ownState(reminder('r1'), own([task('r1', 'done')]), false)).toBe('over');
    expect(ownState(reminder('r1'), own([task('r2')]), false)).toBe('over');
    expect(ownStateWords('reminder', 'over')).toBe('Påminnelsen väntar inte längre.');
  });
  test('a note stands while it is among the notes, and is removed once it is not, whoever took it away', () => {
    expect(ownState(note('n1'), own([], ['n1']), false)).toBe('waiting');
    expect(undoLabel('note')).toBe('Ta bort');
    expect(undoName(note('n1'))).toBe('Ta bort anteckningen: Föredrar möten på förmiddagen');
    expect(ownState(note('n1'), own([], []), false)).toBe('removed');
    expect(ownStateWords('note', 'removed')).toBe('Anteckningen är borttagen.');
  });
  test('before the person’s own data is read nothing is said, and a failed read says what cannot be seen', () => {
    expect(ownState(reminder('r1'), undefined, false)).toBe('unknown');
    expect(ownStateWords('reminder', 'unknown')).toBeNull();
    expect(ownUnreadable('reminder')).toBe('Det går inte att se just nu om påminnelsen väntar.');
    expect(ownUnreadable('note')).toBe('Det går inte att se just nu om anteckningen finns kvar.');
  });
  test('the toast says what was taken away, or that it could not be', () => {
    expect(removedWords('reminder')).toBe('Påminnelsen är borttagen.');
    expect(removedWords('note')).toBe('Anteckningen är borttagen.');
    expect(notRemovedWords('note')).toBe('Anteckningen kunde inte tas bort. Försök igen.');
  });
  test('the data drawn at once without the one taken away, and the others kept', () => {
    const before = own([task('r1'), task('r2')], ['n1', 'n2']);
    expect(withoutOwn(before, reminder('r1')).reminders.map(r => r.id)).toEqual(['r2']);
    expect(withoutOwn(before, note('n2')).notes.map(n => n.id)).toEqual(['n1']);
    expect(withoutOwn(before, note('n2')).reminders).toHaveLength(2);
  });
  test('what was taken away here is remembered for the visit, one at a time', () => {
    expect(wasRemovedHere('r-here')).toBe(false);
    markRemoved('r-here');
    expect(wasRemovedHere('r-here')).toBe(true);
    expect(wasRemovedHere('r-other')).toBe(false);
  });
});

describe('an action the assistant carried out, as its work item says it', () => {
  test('the source’s headline once it answered; that it has not answered yet before', () => {
    expect(actionWords({ execution: execution(), receipt })).toBe('Ledigheten är beviljad.');
    expect(actionWords({ execution: execution({ state: 'pending' }), receipt: null })).toBe(NOT_ANSWERED);
    expect(actionWords({ execution: execution({ state: 'running' }), receipt: null })).toBe(NOT_ANSWERED);
    expect(actionWords({ execution: null, receipt: null })).toBe(NOT_ANSWERED);
  });
  test('an undo on its way, or done, comes before the receipt it takes back', () => {
    expect(actionWords({ execution: execution({ state: 'pending', compensates: 'execution:0' }), receipt })).toBe(
      'Din begäran att ångra är sparad och väntar på källan.',
    );
    expect(actionWords({ execution: execution({ compensates: 'execution:0' }), receipt: null })).toBe(UNDONE);
  });
  test('a decision that failed without a receipt says so in the item’s own words', () => {
    expect(actionWords({ execution: execution({ state: 'failed' }), receipt: null })).toBe(
      'Åtgärden kunde inte genomföras. Kontrollera beskedet innan du fattar ett nytt beslut.',
    );
  });
});

describe('the receipt as a whole', () => {
  test('its list has a name, every act a key of its own, and the assistant’s own steps say themselves', () => {
    expect(ACTS_LABEL).toBe('Gjort åt dig');
    const keys = [
      reminder('r1'),
      note('n1'),
      { kind: 'removed' as const, of: 'reminder' as const, id: 'r1', text: 'x' },
      { kind: 'action' as const, thread: 't1', capability: 'hr.approveLeave', connector: 'hr' },
    ].map(actKey);
    expect(new Set(keys).size).toBe(4);
    expect([...OWN_STEPS].sort()).toEqual(['clew.cancel', 'clew.note', 'clew.remind']);
  });
});
