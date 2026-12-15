import type { Page } from '@playwright/test';
import type { AssistantAct, AssistantNote, AssistantTask, StandingTask, Thread } from '@clew/contracts';
import { NOW, conversation, thread } from './data';
import { menuRows } from './phonebook';
import {
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  focused,
  narrow,
  open,
  reflowProblems,
  test,
  type MockApi,
} from './support';

/**
 * What the assistant carried out alone in a turn (D176 item 8), as the receipt under its answer: a reminder it set, a
 * note it wrote, one it took away again, and an action of a connected system carried out under an administrator's rule,
 * one row each in the list "Gjort åt dig", wherever the answer is drawn. A reminder's "Ångra" and a note's "Ta bort"
 * stand while the person's own data (`GET /api/assistant/own`) still holds it and take it away at once; an action's
 * "Ångra" stands while its work item's own receipt can be undone and sends the item's own undo. The outcome is a toast,
 * the focus goes to the row's words when its button goes, and a failure leaves the row as it was. The person's own data
 * is read only where an answer has a reminder or a note, and again after a turn. Keyboard, focus, announcements, axe and
 * reflow at 320 px. The routes of the person's own data are mocked here.
 */
const REMINDER = {
  kind: 'reminder',
  id: 'paminnelse-1',
  text: 'Ring Anna om schemat',
  dueAt: '2026-11-06T08:00:00.000Z',
  every: 'week',
} as const satisfies AssistantAct;
const NOTE = {
  kind: 'note',
  id: 'anteckning-1',
  text: 'Föredrar möten på förmiddagen',
} as const satisfies AssistantAct;
const REMOVED = {
  kind: 'removed',
  of: 'reminder',
  id: 'paminnelse-0',
  text: 'Boka lokal till APT',
} as const satisfies AssistantAct;
const TASK = {
  kind: 'task',
  id: 'uppdrag-1',
  text: 'Sammanfatta veckans fakturor',
  system: 'Ekonomisystemet',
} as const satisfies AssistantAct;
const ACTION = {
  kind: 'action',
  thread: 'ledighet-anna',
  capability: 'hr.approveLeave',
  connector: 'hr',
} as const satisfies AssistantAct;
const REMINDER_WORDS = 'Påminnelse satt: fredag 6 november kl. 09:00, sedan varje vecka';
/** The work item the server decided for the assistant: read back, and its receipt can be undone for ten minutes. */
const LEAVE: Thread = thread({
  id: 'ledighet-anna',
  title: 'Ledighet för Anna Ek 10–12 november',
  connector: 'hr',
  area: 'personal',
  state: 'handled',
  handledAt: NOW,
  trigger: { reason: 'Ansökan om ledighet', source: 'Personalsystemet', at: NOW },
  summary: 'Tre dagar semester.',
  execution: {
    id: 'execution:ledighet-anna',
    decisionId: 'card:ledighet-anna:1',
    operation: 'hr.approveLeave',
    state: 'succeeded',
    reason: null,
    compensates: null,
  },
  receipt: {
    at: NOW,
    headline: 'Ledigheten är beviljad.',
    undoUntil: '2026-11-04T08:10:00.000Z',
    undoCapability: 'hr.revokeLeave',
    rows: [{ ref: 'hr:leave:1', label: 'Anna Ek', outcome: 'done', detail: 'Läst tillbaka från personalsystemet' }],
  },
});
const task = (act: typeof REMINDER): AssistantTask => ({
  id: act.id,
  kind: 'reminder',
  text: act.text,
  dueAt: act.dueAt,
  every: act.every,
  state: 'active',
  createdAt: NOW,
  conversation: 'fraga',
});
const kept = (act: typeof NOTE): AssistantNote => ({
  id: act.id,
  text: act.text,
  createdAt: NOW,
  conversation: 'fraga',
});

const standing = (act: typeof TASK): StandingTask => ({
  id: act.id,
  kind: 'task',
  text: act.text,
  on: { connector: 'finance', system: act.system },
  state: 'active',
  createdAt: NOW,
  conversation: 'fraga',
});

/** The person's own data as the server keeps it, what was read and taken away, and the next removal it refuses. */
class Own {
  reminders: AssistantTask[] = [];
  tasks: StandingTask[] = [];
  notes: AssistantNote[] = [];
  reads = 0;
  removed: string[] = [];
  refuse: { status: number; error: string } | null = null;
}
/** `GET /api/assistant/own` and the three removals, as Clew's server answers them: 204, or 404 with its sentence. */
async function mockOwn(page: Page, own: Own) {
  await page.route('**/api/assistant/own', route => {
    own.reads++;
    return route.fulfill({
      json: { reminders: own.reminders, tasks: own.tasks, notes: own.notes, memory: { on: true } },
    });
  });
  await page.route(/\/api\/assistant\/(reminders|tasks|notes)\/[^/?]+$/, route => {
    const request = route.request();
    if (request.method() !== 'DELETE') return route.fallback();
    const [, kind, raw] = /\/api\/assistant\/(reminders|tasks|notes)\/([^/?]+)$/.exec(request.url())!;
    const id = decodeURIComponent(raw!);
    if (own.refuse) {
      const { status, error } = own.refuse;
      own.refuse = null;
      return route.fulfill({ status, json: { error } });
    }
    const there =
      kind === 'reminders'
        ? own.reminders.some(r => r.id === id)
        : kind === 'tasks'
          ? own.tasks.some(t => t.id === id)
          : own.notes.some(n => n.id === id);
    if (!there)
      return route.fulfill({
        status: 404,
        json: { error: kind === 'reminders' ? 'Påminnelsen finns inte.' : 'Anteckningen finns inte.' },
      });
    if (kind === 'reminders') own.reminders = own.reminders.filter(r => r.id !== id);
    else if (kind === 'tasks') own.tasks = own.tasks.filter(t => t.id !== id);
    else own.notes = own.notes.filter(n => n.id !== id);
    own.removed.push(`${kind}/${id}`);
    return route.fulfill({ status: 204, body: '' });
  });
}
/** The conversation "fraga" as written, its answer with these acts. */
function answeredWith(api: MockApi, acts: AssistantAct[]) {
  api.threads = [
    ...api.threads.map(t =>
      t.id === 'fraga'
        ? { ...t, messages: [t.messages[0]!, { ...t.messages[1]!, meta: { ...t.messages[1]!.meta, acts } }] }
        : t,
    ),
    LEAVE,
  ];
}
const receipt = (page: Page) => page.getByRole('list', { name: 'Gjort åt dig', exact: true });
const rows = (page: Page) => receipt(page).getByRole('listitem');
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
const undoReminder = (page: Page) =>
  page.getByRole('button', { name: `Ångra påminnelsen: ${REMINDER.text}`, exact: true });
const removeNote = (page: Page) =>
  page.getByRole('button', { name: `Ta bort anteckningen: ${NOTE.text}`, exact: true });
const undoAction = (page: Page) => page.getByRole('button', { name: `Ångra: ${LEAVE.title}`, exact: true });

/**
 * A turn streamed by hand (D36), as in the material spec: the page's question is answered by a stream the test writes
 * one event at a time, so the steps the transcript draws while the turn runs can be read.
 */
async function streamByHand(page: Page) {
  await page.addInitScript(() => {
    const network = window.fetch.bind(window);
    const encoder = new TextEncoder();
    const turn = { asked: 0, push: (_data: string) => {}, end: () => {} };
    Object.assign(window, { handTurn: turn });
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
      if (url.pathname !== '/api/conversation/stream') return network(input, init);
      turn.asked++;
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          turn.push = data => controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          turn.end = () => {
            try {
              controller.close();
            } catch {
              /* already ended */
            }
          };
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }) as typeof fetch;
  });
  type Hand = { handTurn: { asked: number; push: (data: string) => void; end: () => void } };
  return {
    send: async (event: object) => {
      await page.waitForFunction(() => (window as unknown as Hand).handTurn.asked > 0);
      await page.evaluate(data => (window as unknown as Hand).handTurn.push(data), JSON.stringify(event));
    },
    end: () => page.evaluate(() => (window as unknown as Hand).handTurn.end()),
  };
}

test.describe('what the assistant carried out alone', () => {
  test.use({ viewport: desktop });

  test('an answer draws one row for each act, in order: a reminder and a note with their way back while they stand, one taken away, and an action with its item’s receipt', async ({
    page,
    api,
  }) => {
    const own = new Own();
    own.reminders = [task(REMINDER)];
    own.notes = [kept(NOTE)];
    await mockOwn(page, own);
    answeredWith(api, [REMINDER, NOTE, REMOVED, ACTION]);
    await open(page, '/conversations/fraga');
    const log = page.getByRole('log');
    await expect(log).toContainText('Tio personer är på plats.');
    await expect(rows(page)).toHaveCount(4);
    await expect(rows(page).nth(0)).toContainText(REMINDER_WORDS);
    await expect(rows(page).nth(0)).toContainText(REMINDER.text);
    await expect(rows(page).nth(1)).toContainText('Sparat i minnet:');
    await expect(rows(page).nth(1)).toContainText(NOTE.text);
    await expect(rows(page).nth(2)).toContainText('Borttaget:');
    await expect(rows(page).nth(2)).toContainText(REMOVED.text);
    await expect(rows(page).nth(3)).toContainText('Fråga AI gjorde det här åt dig:');
    await expect(rows(page).nth(3)).toContainText('Ledigheten är beviljad.');
    // Each way back says what it takes back; the visible word comes first in its name (2.5.3).
    await expect(undoReminder(page)).toHaveText('Ångra');
    await expect(removeNote(page)).toHaveText('Ta bort');
    await expect(undoAction(page)).toHaveText('Ångra');
    await expect(rows(page).nth(2).getByRole('button')).toHaveCount(0);
    // The work item's name leads to its one page, with the conversation as the way back (D126).
    await expect(rows(page).nth(3).getByRole('link', { name: LEAVE.title, exact: true })).toHaveAttribute(
      'href',
      '/items/ledighet-anna?from=%2Fconversations%2Ffraga',
    );
    expect(own.reads).toBeGreaterThanOrEqual(1);
    await expectNoAxeViolations(page);
  });

  test('Ångra on a reminder by keyboard takes it away at once: a toast says so, the row says it is removed, and the focus is on its words; Ta bort on a note the same', async ({
    page,
    api,
  }) => {
    const own = new Own();
    own.reminders = [task(REMINDER)];
    own.notes = [kept(NOTE)];
    await mockOwn(page, own);
    answeredWith(api, [REMINDER, NOTE]);
    await open(page, '/conversations/fraga');
    await undoReminder(page).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Påminnelsen är borttagen.', { exact: true })).toBeVisible();
    await expect(rows(page).nth(0)).toContainText('Påminnelsen är borttagen.');
    await expect(undoReminder(page)).toHaveCount(0);
    expect(own.removed).toEqual(['reminders/paminnelse-1']);
    // The button went with the press: the row's words have the focus, and say what became of it.
    await expect.poll(async () => (await focused(page)).text).toContain('Påminnelsen är borttagen.');
    await expectNoAxeViolations(page);
    await removeNote(page).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Anteckningen är borttagen.', { exact: true })).toBeVisible();
    await expect(rows(page).nth(1)).toContainText('Anteckningen är borttagen.');
    await expect(removeNote(page)).toHaveCount(0);
    expect(own.removed).toEqual(['reminders/paminnelse-1', 'notes/anteckning-1']);
    await expect.poll(async () => (await focused(page)).text).toContain('Anteckningen är borttagen.');
    await expectNoAxeViolations(page);
  });

  test('a standing task it took on says its text and what sets it off; Ångra takes it away at once, with a toast, and the row says so; one taken away again is said with its text', async ({
    page,
    api,
  }) => {
    const own = new Own();
    own.tasks = [standing(TASK)];
    await mockOwn(page, own);
    answeredWith(api, [TASK, { kind: 'removed', of: 'task', id: 'uppdrag-0', text: 'Bevaka nya ärenden' }]);
    await open(page, '/conversations/fraga');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toContainText(`Uppdrag: ${TASK.text}`);
    await expect(rows(page).nth(0)).toContainText('Görs när något nytt kommer från Ekonomisystemet');
    await expect(rows(page).nth(1)).toContainText('Borttaget:');
    await expect(rows(page).nth(1)).toContainText('Bevaka nya ärenden');
    await expect(rows(page).nth(1).getByRole('button')).toHaveCount(0);
    const undo = page.getByRole('button', { name: `Ångra uppdraget: ${TASK.text}`, exact: true });
    await expect(undo).toHaveText('Ångra');
    await expectNoAxeViolations(page);
    await undo.focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Uppdraget är borttaget.', { exact: true })).toBeVisible();
    await expect(rows(page).nth(0)).toContainText('Uppdraget är borttaget.');
    await expect(undo).toHaveCount(0);
    expect(own.removed).toEqual(['tasks/uppdrag-1']);
    await expect.poll(async () => (await focused(page)).text).toContain('Uppdraget är borttaget.');
    await expectNoAxeViolations(page);
  });

  test('a reminder no longer among the active ones no longer waits, a note no longer kept is removed, and neither has a button', async ({
    page,
    api,
  }) => {
    const own = new Own();
    await mockOwn(page, own);
    answeredWith(api, [REMINDER, NOTE]);
    await open(page, '/conversations/fraga');
    await expect(rows(page).nth(0)).toContainText('Påminnelsen väntar inte längre.');
    await expect(rows(page).nth(0)).not.toContainText('Påminnelsen är borttagen.');
    await expect(rows(page).nth(1)).toContainText('Anteckningen är borttagen.');
    await expect(receipt(page).getByRole('button')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a removal that fails says so in a toast and leaves the row as it was, the focus on its button; one the server no longer has is read again and said as what stands', async ({
    page,
    api,
  }) => {
    const own = new Own();
    own.reminders = [task(REMINDER)];
    await mockOwn(page, own);
    answeredWith(api, [REMINDER]);
    await open(page, '/conversations/fraga');
    own.refuse = { status: 503, error: 'Tjänsten svarar inte just nu. Försök igen.' };
    await undoReminder(page).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Tjänsten svarar inte just nu. Försök igen.', { exact: true })).toBeVisible();
    await expect(undoReminder(page)).toBeVisible();
    await expect(undoReminder(page)).toBeFocused();
    await expect(rows(page).nth(0)).not.toContainText('Påminnelsen är borttagen.');
    expect(own.removed).toEqual([]);
    await expectNoAxeViolations(page);
    // Meanwhile it came: the server no longer has it, and the receipt reads the person's data again.
    own.reminders = [];
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Påminnelsen finns inte.', { exact: true })).toBeVisible();
    await expect(rows(page).nth(0)).toContainText('Påminnelsen väntar inte längre.');
    await expect(undoReminder(page)).toHaveCount(0);
    await expect.poll(async () => (await focused(page)).text).toContain('Påminnelsen väntar inte längre.');
    await expectNoAxeViolations(page);
  });

  test('an action’s Ångra sends its work item’s own undo: the toast and the row say where it stands, and once the source answers, that it is undone', async ({
    page,
    api,
  }) => {
    await mockOwn(page, new Own());
    answeredWith(api, [ACTION]);
    api.holdSettle = true;
    await open(page, '/conversations/fraga');
    await undoAction(page).focus();
    await page.keyboard.press('Enter');
    const waiting = 'Din begäran att ångra är sparad och väntar på källan.';
    await expect(notices(page).getByText(waiting, { exact: true })).toBeVisible();
    await expect(rows(page).nth(0)).toContainText(waiting);
    await expect(undoAction(page)).toHaveCount(0);
    await expect.poll(async () => (await focused(page)).text).toContain(waiting);
    await expectNoAxeViolations(page);
    // The source answers, the change stream says so, and the row reads the item again.
    await api.settle();
    await expect(rows(page).nth(0)).toContainText('Ångrat.');
    expect(api.threads.find(t => t.id === LEAVE.id)?.execution?.compensates).toBe('execution:ledighet-anna');
    await expectNoAxeViolations(page);
  });

  test('the work item an action was carried out on is the receipt’s row alone, never a card under the same answer', async ({
    page,
    api,
  }) => {
    await mockOwn(page, new Own());
    answeredWith(api, [ACTION]);
    // The turn that started the item names it among its cards too (`MessageMeta.cards`).
    api.threads = api.threads.map(t =>
      t.id === 'fraga'
        ? {
            ...t,
            messages: [t.messages[0]!, { ...t.messages[1]!, meta: { ...t.messages[1]!.meta, cards: [LEAVE.id] } }],
          }
        : t,
    );
    await open(page, '/conversations/fraga');
    await expect(rows(page)).toHaveCount(1);
    await expect(undoAction(page)).toBeVisible();
    await expect(page.getByRole('log').getByText(LEAVE.title, { exact: true })).toHaveCount(1);
    await expectNoAxeViolations(page);
  });

  test('an action whose undo window has closed has no button, and one whose work item is gone is one line', async ({
    page,
    api,
  }) => {
    await mockOwn(page, new Own());
    answeredWith(api, [
      ACTION,
      { kind: 'action', thread: 'finns-inte', capability: 'hr.approveLeave', connector: 'hr' },
    ]);
    api.threads = api.threads.map(t =>
      t.id === LEAVE.id ? { ...t, receipt: { ...t.receipt!, undoUntil: '2026-11-04T07:50:00.000Z' } } : t,
    );
    await open(page, '/conversations/fraga');
    await expect(rows(page)).toHaveCount(2);
    await expect(rows(page).nth(0)).toContainText('Ledigheten är beviljad.');
    await expect(undoAction(page)).toHaveCount(0);
    await expect(rows(page).nth(1)).toContainText('Fråga AI gjorde något åt dig i ett ärende som inte finns kvar.');
    await expect(rows(page).nth(1).getByRole('link')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('the person’s own data is read only where an answer has a reminder or a note, and again after every turn', async ({
    page,
    api,
  }) => {
    const own = new Own();
    await mockOwn(page, own);
    await open(page, '/conversations/fraga');
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats.');
    expect(own.reads).toBe(0);
    // The assistant sets a reminder in the turn: the server keeps it, and the answer says so.
    own.reminders = [task(REMINDER)];
    api.answerActs = [REMINDER];
    await composer(page).fill('Påminn mig om att ringa Anna på fredag');
    await composer(page).press('Enter');
    await expect(undoReminder(page)).toBeVisible();
    await expect(rows(page)).toHaveCount(1);
    const read = own.reads;
    expect(read).toBeGreaterThanOrEqual(1);
    // The next turn takes it away again: the earlier receipt reads the person's data again and says it no longer waits.
    own.reminders = [];
    api.answerActs = [{ kind: 'removed', of: 'reminder', id: REMINDER.id, text: REMINDER.text }];
    await composer(page).fill('Ta bort påminnelsen');
    await composer(page).press('Enter');
    await expect(receipt(page)).toHaveCount(2);
    await expect(receipt(page).nth(1)).toContainText('Borttaget:');
    await expect(receipt(page).nth(1)).toContainText(REMINDER.text);
    await expect(receipt(page).nth(0)).toContainText('Påminnelsen väntar inte längre.');
    await expect(undoReminder(page)).toHaveCount(0);
    expect(own.reads).toBeGreaterThan(read);
    await expectNoAxeViolations(page);
  });

  test('while a turn runs, a step of the assistant’s own tools is its streamed sentence, never a read', async ({
    page,
    api,
  }) => {
    await mockOwn(page, new Own());
    const hand = await streamByHand(page);
    await open(page, '/conversations/fraga');
    await composer(page).fill('Påminn mig på fredag');
    await composer(page).press('Enter');
    const log = page.getByRole('log');
    const step = (title: string, status: 'running' | 'complete') =>
      hand.send({
        type: 'step',
        step: {
          id: 'steg-1',
          capability: 'clew.remind',
          title,
          source: 'Clew',
          status,
          ...(status === 'running' ? {} : { ms: 40 }),
        },
      });
    await step('Sätter en påminnelse', 'running');
    await expect(log.getByText('Sätter en påminnelse', { exact: true })).toBeVisible();
    await step('Satte en påminnelse', 'complete');
    await expect(log.getByText('Satte en påminnelse', { exact: true })).toBeVisible();
    await expect(log.getByText(/^(Läser|Läste|Kunde inte läsa)\b/)).toHaveCount(0);
    await expectNoAxeViolations(page);
    const written = conversation(api.threads, 'Påminn mig på fredag', 'fraga');
    api.threads = [...api.threads.filter(t => t.id !== 'fraga'), written.thread];
    await hand.send({ type: 'done', response: written });
    await hand.end();
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
  });
});

test.describe('what the assistant carried out alone, beside a page', () => {
  test.use({ viewport: { width: 1440, height: 900 } });

  test('the receipt is part of the answer in the pane beside a page, with its way back', async ({ page, api }) => {
    api.menu = menuRows;
    const own = new Own();
    own.reminders = [task(REMINDER)];
    await mockOwn(page, own);
    api.threads = [...api.threads, LEAVE];
    await open(page, '/tools/phonebook.directory');
    await page.getByRole('button', { name: /^(Fråga AI|Fråga om listan)$/ }).click();
    const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
    api.answerActs = [REMINDER, ACTION];
    const box = page.getByRole('textbox', { name: 'Fråga om telefonbok' });
    await box.fill('Påminn mig om att ringa Anna och bevilja hennes ledighet');
    await box.press('Enter');
    const list = pane.getByRole('list', { name: 'Gjort åt dig', exact: true });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    await expect(list).toContainText(REMINDER_WORDS);
    await expect(pane.getByRole('button', { name: `Ångra påminnelsen: ${REMINDER.text}`, exact: true })).toBeVisible();
    await expect(pane.getByRole('button', { name: `Ångra: ${LEAVE.title}`, exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe('an action the assistant carried out, taken back', () => {
  test('its work item is finished and says it was undone, with no decision to make again', async ({ page, api }) => {
    await mockOwn(page, new Own());
    api.threads = [
      ...api.threads,
      {
        ...LEAVE,
        receipt: null,
        execution: {
          id: 'execution:angra-ledighet-anna',
          decisionId: 'undo:execution:ledighet-anna',
          operation: 'hr.revokeLeave',
          state: 'succeeded',
          reason: null,
          compensates: 'execution:ledighet-anna',
        },
      },
    ];
    await open(page, `/items/${LEAVE.id}`);
    await expect(page.getByRole('heading', { name: LEAVE.title, exact: true })).toBeVisible();
    await expect(page.getByText('Åtgärden är ångrad', { exact: true })).toBeVisible();
    await expect(page.getByText(/Personalsystemet har tagit tillbaka den\.$/)).toBeVisible();
    await expect(page.getByText('Ärendet är klart', { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test.describe('what the assistant carried out alone at 320 px', () => {
  test.use({ viewport: narrow });

  test('the rows reflow, with their buttons and after one is used', async ({ page, api }) => {
    const own = new Own();
    own.reminders = [task(REMINDER)];
    own.notes = [kept(NOTE)];
    await mockOwn(page, own);
    answeredWith(api, [REMINDER, NOTE, REMOVED, ACTION]);
    await open(page, '/conversations/fraga');
    await expect(rows(page)).toHaveCount(4);
    await expect(undoReminder(page)).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await undoReminder(page).focus();
    await page.keyboard.press('Enter');
    await expect(rows(page).nth(0)).toContainText('Påminnelsen är borttagen.');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
