import type { Page } from '@playwright/test';
import type { MaterialItem, MessageMeta, Thread } from '@clew/contracts';
import { conversation } from './data';
import {
  announcements,
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  reflowProblems,
  test,
  type MockApi,
} from './support';

/**
 * Working material (D176 item 5): a file handed to the assistant in the box on Ny fråga and in a conversation's own
 * box, only when the server offers it. "Lägg till fil" opens the chooser; a file is checked before it leaves, sent one
 * at a time with a status a screen reader hears, and listed in the box's drawer with its rows, a button that takes it
 * away and when it goes by itself. The question takes the space the first file answered; the transcript shows the files
 * over the question and the tables an answer kept under it; what is gone is said once. Hem's line and the box beside a
 * page take no files. Keyboard, focus, announcements, axe and reflow at 320 px.
 */
const OFFER = { endings: ['.csv', '.tsv', '.xlsx'], maxBytes: 20 * 1024 * 1024 };
const SPACE = '00000000-0000-4000-8000-000000000001';
const handIn = (page: Page) => page.getByRole('button', { name: /^Lägg till fil/ });
const listed = (page: Page) => page.getByRole('list', { name: 'Arbetsmaterial' });
/** The drawer's button, named by what the folded drawer shows: what it holds and how many. */
const drawerToggle = (page: Page, does: 'Expandera' | 'Komprimera', count: number) =>
  page.getByRole('button', { name: `${does} Arbetsmaterial (${count})`, exact: true });
/**
 * A conversation that has material draws its drawer folded (product owner, 2026-12-13): one line that says what it
 * holds and how many, the rows out of reach. The person opens it from the keyboard.
 */
async function unfold(page: Page, count: number) {
  const folded = drawerToggle(page, 'Expandera', count);
  await expect(folded).toHaveAttribute('aria-expanded', 'false');
  await expect(folded).toHaveText(`Arbetsmaterial (${count})`);
  await expect(page.locator(`[id="${await folded.getAttribute('aria-controls')}"]`)).toHaveAttribute('inert', '');
  await folded.focus();
  await page.keyboard.press('Enter');
  await expect(drawerToggle(page, 'Komprimera', count)).toBeFocused();
  await expect(listed(page)).toBeVisible();
}
/** What is said at the field: the page's own words, not their copy in the live region. */
const atField = (page: Page, words: string) => page.getByRole('main').getByText(words, { exact: true });
const csv = (name: string, text = 'enhet,dagar\nSkönsmon,12\n') => ({
  name,
  mimeType: 'text/csv',
  buffer: Buffer.from(text),
});
/** Chooses files the way a person does: the field's button by keyboard, then the browser's chooser. */
async function choose(page: Page, file: { name: string; mimeType: string; buffer: Buffer }) {
  await handIn(page).focus();
  const chooser = page.waitForEvent('filechooser');
  await page.keyboard.press('Enter');
  await (await chooser).setFiles(file);
}
const said = async (page: Page, words: string) =>
  expect.poll(async () => (await announcements(page)).some(a => a.includes(words))).toBe(true);
const item = (ref: string, name: string, kind: 'file' | 'table' = 'file', rows = 1840): MaterialItem => ({
  ref,
  kind,
  name,
  size: 2048,
  rows,
  columns: 4,
  expires: '2026-11-04T21:15:00Z',
});
/** The conversation "fraga" with working material: what its messages brought, and what the space holds now. */
function withMaterial(api: MockApi, items: MaterialItem[]) {
  api.materialOffer = OFFER;
  api.spaces.set(SPACE, items);
  api.materialOf.set('fraga', SPACE);
}
/** The conversation "fraga" as written: its question brought budget.csv, and its answer has `meta` besides. */
const fragaWith = (threads: Thread[], meta: MessageMeta) =>
  threads.map(t =>
    t.id === 'fraga'
      ? {
          ...t,
          messages: [
            {
              ...t.messages[0]!,
              meta: {
                ...t.messages[0]!.meta,
                material: {
                  space: SPACE,
                  items: [{ ref: 'fil-1', kind: 'file' as const, name: 'budget.csv', rows: 120 }],
                },
              },
            },
            { ...t.messages[1]!, meta },
          ],
        }
      : t,
  );
/** Words that say a step was a read: a step of the working material is never one. */
const READ_WORDS = /^(Läser|Läste|Kunde inte läsa)\b/;

/**
 * A turn streamed by hand (D36), as in the handover spec: the page's question to `/api/conversation/stream` is answered
 * by a stream the test writes one event at a time, so the steps the transcript draws while the turn runs can be read.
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
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Avbruten', 'AbortError')));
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

test.describe('working material', () => {
  test.use({ viewport: desktop });

  test('without an offer nothing about files is drawn, on Ny fråga or in a conversation', async ({ page, api }) => {
    await open(page, '/conversations/new');
    await expect(composer(page)).toBeFocused();
    await expect(handIn(page)).toHaveCount(0);
    await open(page, '/conversations/fraga');
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats.');
    await expect(handIn(page)).toHaveCount(0);
    await expect(listed(page)).toHaveCount(0);
    expect(api.handedIn).toEqual([]);
  });

  test('on Ny fråga a file is chosen by keyboard, sent with a status a screen reader hears, listed, and its space goes with the question', async ({
    page,
    api,
  }) => {
    api.materialOffer = OFFER;
    await open(page, '/conversations/new');
    await expect(handIn(page)).toHaveAccessibleDescription('En tabell som .csv, .tsv eller .xlsx, högst 20 MB.');
    // Reached from the box with Shift+Tab: the field stands at the box's head.
    await expect(composer(page)).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await expect(handIn(page)).toBeFocused();
    // Held on its way: the field is busy and the question waits for it.
    const release = api.holdMaterial();
    await composer(page).fill('Hur många dagar?');
    await choose(page, csv('sjukfranvaro.csv'));
    await said(page, 'Skickar sjukfranvaro.csv');
    await expect(handIn(page)).toHaveAttribute('aria-busy', 'true');
    await expect(page.getByRole('button', { name: 'Skicka', exact: true })).toBeDisabled();
    await expectNoAxeViolations(page);
    release();
    await expect(listed(page).getByRole('listitem')).toHaveCount(1);
    await expect(listed(page)).toContainText('sjukfranvaro.csv');
    await expect(listed(page)).toContainText('1 840 rader');
    await expect(page.getByText('Tas bort automatiskt i kväll kl. 22:15', { exact: true })).toBeVisible();
    await said(page, 'sjukfranvaro.csv är tillagd i arbetsmaterialet.');
    expect(api.handedIn).toEqual([
      { name: 'sjukfranvaro.csv', type: 'text/csv', size: csv('sjukfranvaro.csv').buffer.length, space: null },
    ]);
    // A second file goes to the space the first answered.
    await choose(page, csv('personal.csv'));
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    expect(api.handedIn[1]?.space).toBe(SPACE);
    await expectNoAxeViolations(page);
    // The question goes with the space, and the files stand over it in the transcript.
    await composer(page).focus();
    await composer(page).press('Enter');
    await expect(page).toHaveURL(/\/conversations\/konversation$/);
    expect(api.asked.at(-1)).toMatchObject({
      text: 'Hur många dagar?',
      material: SPACE,
      materialRefs: ['fil-1', 'fil-2'],
    });
    const log = page.getByRole('log');
    await expect(log).toContainText('sjukfranvaro.csv');
    await expect(log).toContainText('personal.csv');
    // A file's row over the question: its icon at the size of its text, so the name has the row's width.
    const fileIcon = log.getByText('sjukfranvaro.csv', { exact: true }).locator('xpath=..').locator('svg');
    expect((await fileIcon.boundingBox())?.width).toBeLessThanOrEqual(20);
    // The conversation's material now: the same two, read from the conversation, folded now the question is sent.
    await expectNoAxeViolations(page);
    await unfold(page, 2);
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    await expectNoAxeViolations(page);
  });

  test('a file is refused before it leaves, by its kind, when empty or too large, and by the server: said at the field and announced', async ({
    page,
    api,
  }) => {
    api.materialOffer = { endings: ['.csv', '.tsv', '.xlsx'], maxBytes: 1024 };
    await open(page, '/conversations/new');
    // Another kind: the chooser offers the endings only; one chosen anyway is said at the field.
    await choose(page, { name: 'anteckningar.txt', mimeType: 'text/plain', buffer: Buffer.from('hej') });
    await expect(atField(page, '”anteckningar.txt” är inte en tillåten filtyp')).toBeVisible();
    // Empty, and larger than the installation takes.
    await choose(page, csv('tom.csv', ''));
    await expect(atField(page, 'Filen är tom.')).toBeVisible();
    await said(page, 'Filen är tom.');
    await choose(page, csv('stor.csv', 'x'.repeat(2048)));
    await expect(atField(page, 'Filen är för stor. Högst 1 kB.')).toBeVisible();
    await said(page, 'Filen är för stor. Högst 1 kB.');
    expect(api.handedIn).toEqual([]);
    await expect(handIn(page)).toHaveAttribute('aria-invalid', 'true');
    await expectNoAxeViolations(page);
    // The server's refusal, in its words.
    api.materialRefusal = 'Filen gick inte att läsa som en tabell.';
    await choose(page, csv('trasig.csv'));
    await expect(atField(page, 'Filen gick inte att läsa som en tabell.')).toBeVisible();
    await said(page, 'Filen gick inte att läsa som en tabell.');
    expect(api.handedIn.map(f => f.name)).toEqual(['trasig.csv']);
    await expect(listed(page)).toHaveCount(0);
    // A file that is taken clears what was said.
    await choose(page, csv('budget.csv'));
    await expect(listed(page)).toContainText('budget.csv');
    await expect(atField(page, 'Filen gick inte att läsa som en tabell.')).toHaveCount(0);
  });

  test('a conversation read again shows its material, a table the assistant kept, and what is gone; the transcript says what each message brought', async ({
    page,
    api,
  }) => {
    withMaterial(api, [item('fil-1', 'budget.xlsx'), item('tabell-1', 'Sjukfrånvaro per enhet', 'table', 220)]);
    api.materialGone.set('fraga', [{ ref: 'fil-0', kind: 'file', name: 'gammal.csv' }]);
    api.threads = api.threads.map(t =>
      t.id === 'fraga'
        ? {
            ...t,
            messages: [
              {
                ...t.messages[0]!,
                meta: {
                  ...t.messages[0]!.meta,
                  material: { space: SPACE, items: [{ ref: 'fil-1', kind: 'file', name: 'budget.xlsx', rows: 1840 }] },
                },
              },
              {
                ...t.messages[1]!,
                meta: {
                  material: {
                    space: SPACE,
                    items: [{ ref: 'tabell-1', kind: 'table', name: 'Sjukfrånvaro per enhet', rows: 220 }],
                  },
                },
              },
            ],
          }
        : t,
    );
    await open(page, '/conversations/fraga');
    const log = page.getByRole('log');
    await expect(log).toContainText('budget.xlsx');
    await expect(
      log.getByText('Sparat som arbetsmaterial: Sjukfrånvaro per enhet, 220 rader', { exact: true }),
    ).toBeVisible();
    // Read again, the drawer is folded: its one line, and the transcript has the room.
    await expectNoAxeViolations(page);
    await unfold(page, 2);
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    await expect(listed(page)).toContainText('Sparad av assistenten · 220 rader');
    await expect(
      page.getByText('gammal.csv finns inte kvar. Lägg till filen igen om du vill fortsätta räkna på den.', {
        exact: true,
      }),
    ).toBeVisible();
    // The drawer is the person's: it folds at their press and stays folded.
    const toggle = drawerToggle(page, 'Komprimera', 2);
    await toggle.focus();
    await page.keyboard.press('Enter');
    // Folded, the rows are out of reach (Astryx's drawer makes them inert); the toggle keeps the focus.
    const folded = drawerToggle(page, 'Expandera', 2);
    await expect(folded).toBeFocused();
    await expect(folded).toHaveAttribute('aria-expanded', 'false');
    await expect(page.locator(`[id="${await folded.getAttribute('aria-controls')}"]`)).toHaveAttribute('inert', '');
    await page.keyboard.press('Enter');
    await expect(listed(page)).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('while the conversation space is loading, neither the chooser nor a drop starts a separate upload', async ({
    page,
    api,
  }) => {
    withMaterial(api, [item('budget', 'budget.xlsx')]);
    const path = '**/api/conversations/fraga/material';
    let release!: () => void;
    const held = new Promise<void>(resolve => {
      release = resolve;
    });
    await page.route(path, async route => {
      await held;
      await route.fallback();
    });
    try {
      await Promise.all([page.waitForRequest(path), page.goto('/conversations/fraga')]);
      await expect(handIn(page)).toHaveAttribute('aria-disabled', 'true');
      await composer(page).evaluate(input => {
        const dataTransfer = new DataTransfer();
        dataTransfer.items.add(new File(['namn,antal\nA,2\n'], 'tidig.csv', { type: 'text/csv' }));
        input.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer }));
      });
      await composer(page).fill('Vad kostar detta?');
      expect(api.handedIn).toEqual([]);
    } finally {
      release();
    }
    await expect(drawerToggle(page, 'Expandera', 1)).toBeVisible();
    await choose(page, csv('ny.csv'));
    await expect(listed(page)).toContainText('ny.csv');
    expect(api.handedIn).toMatchObject([{ name: 'ny.csv', space: SPACE }]);
  });

  test('the drawer opens when a file is handed in and folds when the question is sent, the focus staying in the box', async ({
    page,
    api,
  }) => {
    withMaterial(api, [item('fil-1', 'budget.xlsx')]);
    await open(page, '/conversations/fraga');
    // Drawn folded: the conversation already has its material.
    await expect(drawerToggle(page, 'Expandera', 1)).toHaveAttribute('aria-expanded', 'false');
    // A file handed in opens it, so the person sees what the next question goes with.
    await choose(page, csv('ny.csv'));
    await expect(drawerToggle(page, 'Komprimera', 2)).toHaveAttribute('aria-expanded', 'true');
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    await expect(listed(page)).toBeVisible();
    // Sent, the drawer folds to its line and the box keeps the focus.
    await composer(page).fill('Vad kostar varje enhet?');
    await composer(page).press('Enter');
    await expect
      .poll(() => api.asked.at(-1))
      .toMatchObject({ conversationId: 'fraga', material: SPACE, materialRefs: ['fil-2'] });
    await expect(page.getByRole('log')).toContainText('ny.csv');
    await expect(page.getByRole('log')).not.toContainText('budget.xlsx');
    await expect(page.getByRole('button', { name: /^Expandera Arbetsmaterial \(\d+\)$/ })).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(composer(page)).toBeFocused();
    await expectNoAxeViolations(page);
  });

  test('an answer that keeps a table says so under it, and the drawer lists it', async ({ page, api }) => {
    withMaterial(api, [item('fil-1', 'budget.xlsx')]);
    api.keepTable = { name: 'Ärenden per enhet', rows: 3200 };
    await open(page, '/conversations/fraga');
    await expect(listed(page).getByRole('listitem')).toHaveCount(1);
    await composer(page).fill('Hur många ärenden per enhet?');
    await composer(page).press('Enter');
    const log = page.getByRole('log');
    await expect(
      log.getByText('Sparat som arbetsmaterial: Ärenden per enhet, 3 200 rader', { exact: true }),
    ).toBeVisible();
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    await expect(listed(page)).toContainText('Ärenden per enhet');
    // A question in a conversation with material sends no space: the conversation has it.
    expect(api.asked.at(-1)?.material).toBeUndefined();
    expect(api.asked.at(-1)?.materialRefs).toBeUndefined();
  });

  test('while the turn runs, each step of the working material is its streamed sentence, never a read', async ({
    page,
    api,
  }) => {
    // The steps are the transcript's, drawn whether or not the box takes files. Without an offer the box has no file
    // field, which Astryx dims while a turn runs and axe then reads as too faint (an inactive control, WCAG 1.4.3).
    const hand = await streamByHand(page);
    await open(page, '/conversations/fraga');
    await composer(page).fill('Vad kostar varje enhet?');
    await composer(page).press('Enter');
    const log = page.getByRole('log');
    const step = (
      id: string,
      capability: string,
      title: string,
      status: 'running' | 'complete' | 'error',
      source = 'Räknebordet',
    ) =>
      hand.send({
        type: 'step',
        step: { id, capability, title, source, status, ...(status === 'running' ? {} : { ms: 300 }) },
      });
    await step('steg-1', 'clew.inspect', 'Tittar på budget.csv', 'running');
    await expect(log.getByText('Tittar på budget.csv', { exact: true })).toBeVisible();
    await step('steg-1', 'clew.inspect', 'Tittade på budget.csv', 'complete');
    await expect(log.getByText('Tittade på budget.csv', { exact: true })).toBeVisible();
    await expect(log.getByText('Tittar på budget.csv', { exact: true })).toHaveCount(0);
    // A read too long for the model, kept as a table: one step, sent once, already done.
    await step(
      'steg-2',
      'clew.keep',
      'Sparade Fakturor från Ekonomisystemet som arbetsmaterial (1 840 rader)',
      'complete',
      'Ekonomisystemet',
    );
    await step('steg-3', 'clew.query', 'Räknar på budget.csv och Fakturor · Ekonomisystemet', 'running');
    await expect(log.getByText('Räknar på budget.csv och Fakturor · Ekonomisystemet', { exact: true })).toBeVisible();
    await step('steg-3', 'clew.query', 'Räknade på budget.csv och Fakturor · Ekonomisystemet', 'complete');
    await step('steg-4', 'clew.chart', 'Ritar ett diagram', 'running');
    await expect(log.getByText('Ritar ett diagram', { exact: true })).toBeVisible();
    await step('steg-4', 'clew.chart', 'Kunde inte rita diagrammet', 'error');
    for (const words of [
      'Tittade på budget.csv',
      'Sparade Fakturor från Ekonomisystemet som arbetsmaterial (1 840 rader)',
      'Räknade på budget.csv och Fakturor · Ekonomisystemet',
      'Kunde inte rita diagrammet',
    ])
      await expect(log.getByText(words, { exact: true })).toBeVisible();
    await expect(log.getByText(READ_WORDS)).toHaveCount(0);
    await expectNoAxeViolations(page);
    // The turn is written: its answer keeps the kinds of steps and the items' refs, and draws them in the same words.
    const written = conversation(api.threads, 'Vad kostar varje enhet?', 'fraga');
    // The question brought budget.csv; the answer kept a table.
    const asked = written.thread.messages.at(-2)!;
    asked.meta = {
      ...asked.meta,
      material: { space: SPACE, items: [{ ref: 'fil-1', kind: 'file', name: 'budget.csv', rows: 120 }] },
    };
    const answer = written.thread.messages.at(-1)!;
    answer.meta = {
      ...answer.meta,
      material: {
        space: SPACE,
        items: [{ ref: 'tabell-1', kind: 'table', name: 'Fakturor · Ekonomisystemet', rows: 1840 }],
      },
      materialSteps: [
        { kind: 'inspect', items: ['fil-1'] },
        { kind: 'keep', items: ['tabell-1'] },
        { kind: 'query', items: ['fil-1', 'tabell-1'] },
        { kind: 'chart', items: ['fil-1'], failed: true },
      ],
    };
    api.threads = [...api.threads.filter(t => t.id !== 'fraga'), written.thread];
    await hand.send({ type: 'done', response: written });
    await hand.end();
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(
      log.getByText('Sparat som arbetsmaterial: Fakturor · Ekonomisystemet, 1 840 rader', { exact: true }),
    ).toBeVisible();
    // The steps stay as the person left them, open, each in the words the written answer keeps.
    await expect(log.getByRole('button', { expanded: true })).toHaveCount(1);
    for (const words of [
      'Tittade på budget.csv',
      'Sparade Fakturor · Ekonomisystemet som arbetsmaterial (1 840 rader)',
      'Räknade på budget.csv och Fakturor · Ekonomisystemet',
      'Kunde inte rita diagrammet',
    ])
      await expect(log.getByText(words, { exact: true })).toBeVisible();
    await expect(log.getByText(READ_WORDS)).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('an answer read again draws its material steps from what it kept, each item by the name the conversation gave it', async ({
    page,
    api,
  }) => {
    withMaterial(api, [
      item('fil-1', 'budget.csv', 'file', 120),
      item('tabell-1', 'Fakturor · Ekonomisystemet', 'table'),
    ]);
    api.threads = fragaWith(api.threads, {
      material: {
        space: SPACE,
        items: [{ ref: 'tabell-1', kind: 'table', name: 'Fakturor · Ekonomisystemet', rows: 1840 }],
      },
      materialSteps: [
        { kind: 'keep', items: ['tabell-1'] },
        { kind: 'inspect', items: ['fil-1'] },
        { kind: 'query', items: ['fil-1', 'tabell-1'], failed: true },
        // An item no message names and the material no longer holds: the material as a whole.
        { kind: 'query', items: ['fil-9'] },
        { kind: 'chart', items: ['fil-1'], failed: true },
      ],
    });
    await open(page, '/conversations/fraga');
    const log = page.getByRole('log');
    // Folded, the last step stands for them all; opened from the keyboard, every step is read.
    const steps = log.getByRole('button', { name: /Kunde inte rita diagrammet/ });
    await expect(steps).toHaveAttribute('aria-expanded', 'false');
    await steps.focus();
    await page.keyboard.press('Enter');
    await expect(log.getByRole('button', { expanded: true })).toBeFocused();
    for (const words of [
      'Sparade Fakturor · Ekonomisystemet som arbetsmaterial (1 840 rader)',
      'Tittade på budget.csv',
      'Kunde inte räkna på budget.csv och Fakturor · Ekonomisystemet',
      'Räknade på arbetsmaterialet',
      'Kunde inte rita diagrammet',
    ])
      await expect(log.getByText(words, { exact: true })).toBeVisible();
    await expect(log.getByText(READ_WORDS)).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('an answer’s chart whose table is gone says so in its place, and nothing leads to a read that would be refused', async ({
    page,
    api,
  }) => {
    withMaterial(api, []);
    api.materialGone.set('fraga', [{ ref: 'fil-1', kind: 'file', name: 'budget.csv' }]);
    api.refusedReads.set('workbench.bars', 'Arbetsmaterialet finns inte.');
    api.threads = fragaWith(api.threads, {
      view: {
        capability: 'workbench.bars',
        input: {
          space: SPACE,
          item: 'fil-1',
          sql: 'select enhet, sum(belopp) from t group by 1',
          title: 'Kostnad per enhet',
        },
        title: 'Kostnad per enhet',
        source: 'Räknebordet',
        declared: true,
      },
      materialSteps: [{ kind: 'chart', items: ['fil-1'] }],
    });
    await open(page, '/conversations/fraga');
    const log = page.getByRole('log');
    await expect(
      log.getByText('Diagrammet går inte att rita igen: tabellen det räknades på finns inte kvar.', { exact: true }),
    ).toBeVisible();
    await expect(log.getByRole('button', { name: 'Visa allt' })).toHaveCount(0);
    await expect(log.getByRole('link', { name: 'Visa allt' })).toHaveCount(0);
    // The chart is the turn's step of the material, never a read of its own.
    await expect(log.getByText('Ritade ett diagram', { exact: true })).toBeVisible();
    await expect(log.getByText(READ_WORDS)).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('an item is taken away by keyboard at once: said, the focus on the next, then the field', async ({
    page,
    api,
  }) => {
    withMaterial(api, [item('fil-1', 'budget.xlsx'), item('fil-2', 'personal.csv')]);
    await open(page, '/conversations/fraga');
    await unfold(page, 2);
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    await page.getByRole('button', { name: 'Ta bort budget.xlsx', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(listed(page).getByRole('listitem')).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Ta bort personal.csv', exact: true })).toBeFocused();
    await said(page, 'budget.xlsx är borttagen ur arbetsmaterialet.');
    expect(api.removedMaterial).toEqual([{ space: SPACE, item: 'fil-1' }]);
    await page.keyboard.press('Enter');
    await expect(listed(page)).toHaveCount(0);
    await expect(handIn(page)).toBeFocused();
    await said(page, 'personal.csv är borttagen ur arbetsmaterialet.');
    // A file handed in now goes to the conversation's space.
    await choose(page, csv('ny.csv'));
    await expect(listed(page)).toContainText('ny.csv');
    expect(api.handedIn.at(-1)?.space).toBe(SPACE);
    await expectNoAxeViolations(page);
  });

  test('working material that cannot be read is said in one line, nothing is handed in meanwhile, and the conversation goes on', async ({
    page,
    api,
  }) => {
    api.materialOffer = OFFER;
    api.materialFails = true;
    await open(page, '/conversations/fraga');
    await expect(page.getByText('Arbetsmaterialet går inte att nå just nu.', { exact: true }).first()).toBeVisible();
    await expect(handIn(page)).toHaveAttribute('aria-disabled', 'true');
    await composer(page).fill('Och i morgon?');
    await composer(page).press('Enter');
    await expect(page.getByRole('log')).toContainText('Och i morgon?');
    expect(api.asked.at(-1)?.text).toBe('Och i morgon?');
    await expectNoAxeViolations(page);
  });

  test('Hem’s line takes no files', async ({ page, api }) => {
    api.materialOffer = OFFER;
    await open(page, '/');
    await expect(composer(page)).toBeVisible();
    await expect(handIn(page)).toHaveCount(0);
  });
});

test.describe('working material at 320 px', () => {
  test.use({ viewport: narrow });

  test('the field and the list reflow', async ({ page, api }) => {
    withMaterial(api, [item('fil-1', 'sjukfranvaro-per-enhet-och-manad-2026.xlsx'), item('fil-2', 'personal.csv')]);
    await open(page, '/conversations/fraga');
    await expect(handIn(page)).toBeAttached();
    // Folded, as the conversation is drawn, and then opened.
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await unfold(page, 2);
    await expect(listed(page).getByRole('listitem')).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
