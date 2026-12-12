import { describe, expect, test } from 'bun:test';
import type {
  AssistantActivity,
  AssistantOwn,
  AssistantTask,
  ExecutionSummary,
  Receipt,
  StandingTask,
} from '@clew/contracts';
import {
  ACTS_LABEL,
  NOT_ANSWERED,
  OWN_STEPS,
  TASK_WAITING,
  UNDONE,
  actKey,
  actionWords,
  activityWords,
  comesWords,
  everyWords,
  isTaskRunning,
  isTaskWaiting,
  lastRunWords,
  markRemoved,
  notRemovedWords,
  ownState,
  ownStateWords,
  ownUnreadable,
  reminderWords,
  removeName,
  removedWords,
  setOffWords,
  taskSetOff,
  timeWords,
  undoLabel,
  undoName,
  wasRemovedHere,
  withoutOwn,
  type NoteAct,
  type ReminderAct,
  type TaskAct,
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
const taskAct = (id: string, change: Partial<TaskAct> = {}): TaskAct => ({
  kind: 'task',
  id,
  text: 'Sammanfatta veckans fakturor',
  dueAt: '2026-12-14T07:00:00.000Z',
  every: 'week',
  ...change,
});
const standing = (id: string, change: Partial<StandingTask> = {}): StandingTask => ({
  id,
  kind: 'task',
  text: 'Sammanfatta veckans fakturor',
  dueAt: '2026-12-14T07:00:00.000Z',
  every: 'week',
  state: 'active',
  createdAt: AT,
  ...change,
});
const task = (id: string, state: AssistantTask['state'] = 'active'): AssistantTask => ({
  id,
  kind: 'reminder',
  text: 'Ring Anna om schemat',
  dueAt: '2026-12-18T08:00:00.000Z',
  state,
  createdAt: AT,
});
const own = (reminders: AssistantTask[], notes: string[] = [], tasks: StandingTask[] = []): AssistantOwn => ({
  reminders,
  tasks,
  notes: notes.map(id => ({ id, text: 'Föredrar möten på förmiddagen', createdAt: AT })),
  memory: { on: true },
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

describe('a standing task in words', () => {
  test('set off by a time: the time in the receipt’s words, after “Görs”; a reminder on Uppdrag after “Kommer”', () => {
    expect(timeWords({ dueAt: '2026-12-14T07:00:00.000Z', every: 'week' }, '2026-12-12')).toBe(
      'måndag 14 december kl. 08:00, sedan varje vecka',
    );
    expect(setOffWords(taskAct('u1'), '2026-12-12')).toBe('Görs måndag 14 december kl. 08:00, sedan varje vecka');
    expect(setOffWords(taskAct('u1', { every: undefined }), '2026-12-12')).toBe('Görs måndag 14 december kl. 08:00');
    expect(comesWords(task('r1'), '2026-12-12')).toBe('Kommer fredag 18 december kl. 09:00');
  });
  test('set off by a system: something new from it, named as the person knows it', () => {
    const fromSystem = standing('u2', {
      dueAt: undefined,
      every: undefined,
      on: { connector: 'finance', system: 'Ekonomisystemet' },
    });
    expect(taskSetOff(fromSystem)).toEqual({ system: 'Ekonomisystemet' });
    expect(setOffWords(taskSetOff(fromSystem))).toBe('Görs när något nytt kommer från Ekonomisystemet');
    expect(setOffWords({})).toBeNull();
  });
  test('it waits for the person while it was set off and not carried out, or set off while they were away', () => {
    expect(isTaskWaiting(standing('u1'))).toBe(false);
    expect(isTaskWaiting(standing('u1', { pendingSince: AT }))).toBe(false);
    expect(isTaskRunning(standing('u1', { pendingSince: AT }))).toBe(true);
    expect(isTaskRunning(standing('u1', { pendingSince: AT, waiting: true }))).toBe(false);
    expect(isTaskWaiting(standing('u1', { waiting: true }))).toBe(true);
    expect(TASK_WAITING).toBe('Väntar på att du är här');
  });
  test('when it last ran, and that it could not be done, beside today, at the clock the app says an instant with', () => {
    // `whenWord`'s clock is the browser's, Stockholm's in the product; the test runs wherever it runs.
    const clock = (at: string) => new Date(at).toLocaleTimeString('sv-SE', { timeStyle: 'short' });
    const today = '2026-12-12T07:00:00.000Z';
    const yesterday = '2026-12-11T07:00:00.000Z';
    expect(lastRunWords({ at: today, outcome: 'answered' }, '2026-12-12')).toBe(`Senast gjort i dag ${clock(today)}`);
    expect(lastRunWords({ at: yesterday, outcome: 'failed' }, '2026-12-12')).toBe(
      `Gick inte att göra i går ${clock(yesterday)}`,
    );
  });
  test('in the receipt it waits while it is among the active tasks, its button is Ångra, and it can be taken away', () => {
    const before = own([], [], [standing('u1'), standing('u2')]);
    expect(ownState(taskAct('u1'), before, false)).toBe('waiting');
    expect(undoLabel('task')).toBe('Ångra');
    expect(undoName(taskAct('u1'))).toBe('Ångra uppdraget: Sammanfatta veckans fakturor');
    expect(ownState(taskAct('u1'), own([], [], [standing('u1', { state: 'done' })]), false)).toBe('over');
    expect(ownStateWords('task', 'over')).toBe('Uppdraget väntar inte längre.');
    expect(ownState(taskAct('u1'), before, true)).toBe('removed');
    expect(ownStateWords('task', 'removed')).toBe('Uppdraget är borttaget.');
    expect(ownUnreadable('task')).toBe('Det går inte att se just nu om uppdraget väntar.');
    expect(removedWords('task')).toBe('Uppdraget är borttaget.');
    expect(notRemovedWords('task')).toBe('Uppdraget kunde inte tas bort. Försök igen.');
    expect(withoutOwn(before, { kind: 'task', id: 'u1' }).tasks.map(t => t.id)).toEqual(['u2']);
    expect(withoutOwn(before, { kind: 'task', id: 'u1' }).memory).toEqual({ on: true });
  });
  test('Min AI’s Ta bort is named with what it takes away', () => {
    expect(removeName('task', 'Sammanfatta veckans fakturor')).toBe('Ta bort uppdraget: Sammanfatta veckans fakturor');
    expect(removeName('reminder', 'Ring Anna')).toBe('Ta bort påminnelsen: Ring Anna');
    expect(removeName('note', 'Föredrar te')).toBe('Ta bort anteckningen: Föredrar te');
  });
});

describe('what the assistant did, as Aktivitet says it', () => {
  test('one phrase per kind, and an action by its rule’s action and system', () => {
    const kinds: AssistantActivity['kind'][] = [
      'reminder-set',
      'reminder-came',
      'reminder-blocked',
      'reminder-removed',
      'note-added',
      'note-removed',
      'task-set',
      'task-removed',
      'task-ran',
      'task-waiting',
      'task-failed',
      'task-blocked',
    ];
    expect(kinds.map(kind => activityWords({ kind }))).toEqual([
      'Satte en påminnelse',
      'Påminnelsen kom',
      'Kunde inte lämna påminnelsen',
      'Tog bort en påminnelse',
      'Sparade en anteckning',
      'Tog bort en anteckning',
      'Tog emot ett uppdrag',
      'Tog bort ett uppdrag',
      'Gjorde uppdraget',
      'Uppdraget väntar på att du är här',
      'Kunde inte göra uppdraget',
      'Uppdraget stoppades',
    ]);
    expect(activityWords({ kind: 'action', rule: { system: 'Personalsystemet', action: 'Bevilja ledighet' } })).toBe(
      'Utförde Bevilja ledighet i Personalsystemet',
    );
    expect(activityWords({ kind: 'action' })).toBe('Utförde en åtgärd');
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
      taskAct('u1'),
      { kind: 'removed' as const, of: 'reminder' as const, id: 'r1', text: 'x' },
      { kind: 'removed' as const, of: 'task' as const, id: 'u1', text: 'x' },
      { kind: 'action' as const, thread: 't1', capability: 'hr.approveLeave', connector: 'hr' },
    ].map(actKey);
    expect(new Set(keys).size).toBe(6);
    expect([...OWN_STEPS].sort()).toEqual(['clew.cancel', 'clew.note', 'clew.remind', 'clew.task']);
  });
});
