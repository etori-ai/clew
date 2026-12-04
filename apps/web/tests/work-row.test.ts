import { describe, expect, test } from 'bun:test';
import type { Thread } from '@clew/contracts';
import { isOverdue, openDeadline, reasonMark, rowFacts, rowLine, whyOf } from '../src/work-items';

const NOW = '2026-11-10T09:00:00.000Z';
const TODAY = '2026-11-10';
/** A work item as the server sends it: an event without a day or a button, so its state is "Till kännedom". */
const thread = (values: Partial<Thread> = {}): Thread => ({
  id: 'a',
  title: 'a',
  kind: 'pushed',
  topic: 'a',
  state: 'open',
  trigger: { reason: 'Ansökan kom 10 november kl. 16:40.', source: 'HR', at: NOW },
  createdAt: NOW,
  updatedAt: NOW,
  handledAt: null,
  messages: [],
  proposals: [],
  week: null,
  connector: 'hr',
  area: 'leave',
  summary: '',
  items: [],
  actions: [],
  waitingOn: null,
  deadline: null,
  receipt: null,
  remindedAt: null,
  snoozedUntil: null,
  ...values,
});
const line = (values: Partial<Thread>) => rowLine(rowFacts(thread(values), NOW, TODAY));

describe("a work item's row says its state in words (WCAG 1.4.1)", () => {
  test('a deadline is overdue only before today and while the item is open', () => {
    for (const [date, days] of [
      ['2026-11-09', -1],
      [TODAY, 0],
      ['2026-11-11', 1],
    ] as const) {
      expect(openDeadline(thread({ deadline: date }), TODAY)).toEqual({ date, days });
    }
    expect(openDeadline(thread({ deadline: '2026-11-09', state: 'handled' }), TODAY)).toBeNull();
    expect(openDeadline(thread({ deadline: null, remindedAt: NOW }), TODAY)).toBeNull();
  });
  test('the state begins the supporting line, held to its separator by a no-break space, then why the item is here', () => {
    expect(
      rowLine({
        state: { variant: 'error', label: 'Ska göras i dag' },
        due: null,
        why: 'Ansökan kom 10 november kl. 16:40',
      }),
    ).toBe('Ska göras i dag\u00a0· Ansökan kom 10 november kl. 16:40');
    // Two states that differed by the dot's colour alone now differ in words.
    expect(
      rowLine({ state: { variant: 'warning', label: 'Ska göras' }, due: null, why: 'Ansökan väntar på beslut' }),
    ).toBe('Ska göras\u00a0· Ansökan väntar på beslut');
  });
  test('an item that waits on someone says so once, with whom', () => {
    expect(
      rowLine({ state: { variant: 'neutral', label: 'Väntar på andra' }, due: null, why: 'Väntar på skyddsombudet' }),
    ).toBe('Väntar på skyddsombudet');
    // Set aside, it waits on nobody: the state and when it comes back are two things.
    expect(rowLine({ state: { variant: 'neutral', label: 'Inte nu' }, due: null, why: 'Tillbaka i morgon' })).toBe(
      'Inte nu\u00a0· Tillbaka i morgon',
    );
  });
  test('without a reason the state stands alone', () => {
    expect(rowLine({ state: { variant: 'success', label: 'Klart' }, due: null, why: '' })).toBe('Klart');
  });
  test('from the thread itself, an item that waits says what it waits on once: someone, or its source', () => {
    expect(line({ waitingOn: 'skyddsombudet' })).toBe('Väntar på skyddsombudet');
    // A decision that was approved and waits for its source, with the words the server's projection writes after the
    // status vocabulary's word for it (D126 item 13), the same word the item's notice and the queue's mark say.
    expect(
      line({
        waitingOn: 'källans besked',
        execution: {
          id: 'e',
          decisionId: 'd',
          operation: 'hr.approve',
          state: 'pending',
          reason: null,
          compensates: null,
        },
      }),
    ).toBe('Skickas\u00a0· Väntar på källans besked');
  });
  test('an item reminded today that has no day says Påminnelse once: the state, and no badge that repeats it', () => {
    const reminded = rowFacts(thread({ remindedAt: NOW }), NOW, TODAY);
    expect(reminded.state.label).toBe('Påminnelse');
    expect(reminded.due).toBeNull();
    // With a day the badge says something the state does not, and stays.
    expect(rowFacts(thread({ remindedAt: NOW, deadline: TODAY }), NOW, TODAY).due).toEqual({
      variant: 'error',
      label: 'I dag',
    });
  });
  test('an item with nothing to decide says the source’s reason once, as its badge, and never that an answer is late', () => {
    const read = { id: 'open', label: 'Visa', capability: 'x.read', kind: 'read', role: 'primary' } as const;
    const expired = (values: Partial<Thread> = {}) =>
      thread({
        deadline: '2026-11-01',
        trigger: { reason: 'Har gått ut.', source: 'Kompetens', at: NOW },
        actions: [read],
        ...values,
      });
    // The badge is the reason in the day's colour, the state is the pile's word, and the line does not say it again.
    expect(rowFacts(expired(), NOW, TODAY)).toEqual({
      state: { variant: 'warning', label: 'Att agera på' },
      due: { variant: 'error', label: 'Har gått ut' },
      why: '',
    });
    expect(rowLine(rowFacts(expired(), NOW, TODAY))).toBe('Att agera på');
    // Without a day the badge has the colour of Att agera på; a day far off is grey, as any day is.
    const missing = { reason: 'Saknas', source: 'Kompetens', at: NOW };
    expect(rowFacts(expired({ deadline: null, trigger: missing }), NOW, TODAY).due).toEqual({
      variant: 'warning',
      label: 'Saknas',
    });
    expect(reasonMark(expired({ deadline: '2027-01-10' }), TODAY)).toEqual({
      variant: 'neutral',
      label: 'Har gått ut',
    });
    // A reason that is a sentence is no badge: it stays in the line.
    const long = { reason: 'Intyget gick ut för mer än en månad sedan.', source: 'Kompetens', at: NOW };
    expect(rowFacts(expired({ trigger: long }), NOW, TODAY)).toMatchObject({
      due: null,
      why: 'Intyget gick ut för mer än en månad sedan',
    });
    // With a decision to make, the row is as it was.
    const approve = { id: 'a', label: 'Förnya', capability: 'x.renew', kind: 'execute', role: 'primary' } as const;
    expect(rowFacts(expired({ actions: [approve] }), NOW, TODAY)).toEqual({
      state: { variant: 'error', label: 'Ska göras i dag' },
      due: { variant: 'error', label: 'Försenad' },
      why: 'Har gått ut',
    });
    // Waiting on someone it says so as any other item, and its badge is still the reason, never the day.
    expect(rowFacts(expired({ waitingOn: 'din chef' }), NOW, TODAY)).toEqual({
      state: { variant: 'neutral', label: 'Väntar på andra' },
      due: { variant: 'error', label: 'Har gått ut' },
      why: 'Väntar på din chef',
    });
    // Its day is a last day and never an answer's: it is not counted as late, where an item with a decision is.
    expect(isOverdue(expired(), TODAY)).toBe(false);
    expect(isOverdue(expired({ waitingOn: 'din chef' }), TODAY)).toBe(false);
    expect(isOverdue(expired({ actions: [approve] }), TODAY)).toBe(true);
    expect(isOverdue(expired({ actions: [approve], deadline: TODAY }), TODAY)).toBe(false);
  });
  test('a reason of only spaces, or none where a reminder waits to be scheduled, leaves no separator alone', () => {
    const queued: Thread['timers'] = [{ kind: 'reminder', dueAt: '2026-11-11T09:00:00.000Z', state: 'queued' }];
    const blank = thread({ trigger: { reason: '   ', source: 'HR', at: NOW } });
    expect(whyOf(blank, NOW)).toBe('');
    expect(rowLine(rowFacts(blank, NOW, TODAY))).toBe('Till kännedom');
    const none = thread({ trigger: { reason: '', source: 'HR', at: NOW }, timers: queued });
    expect(whyOf(none, NOW)).toBe('påminnelsen väntar på schemaläggning');
    expect(rowLine(rowFacts(none, NOW, TODAY))).toBe('Till kännedom\u00a0· påminnelsen väntar på schemaläggning');
    // With a reason the two are joined as before.
    expect(line({ timers: queued })).toBe(
      'Till kännedom\u00a0· Ansökan kom 10 november kl. 16:40\u00a0· påminnelsen väntar på schemaläggning',
    );
  });
});
