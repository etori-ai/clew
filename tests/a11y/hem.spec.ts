import type { Locator, Page } from '@playwright/test';
import type { Thread } from '@clew/contracts';
import {
  SITE,
  announcements,
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  heading,
  hemLine,
  narrow,
  open,
  openTools,
  pagesNav,
  personButton,
  phone,
  reflowProblems,
  silentSaidIn,
  test,
  workRowLines,
  type MockApi,
} from './support';
import {
  CERTIFICATE_TITLE,
  ENTITY_UNIT,
  NEWS_LINK,
  NOW,
  asNotice,
  expiredCertificate,
  newsMenuRow,
  newsOutput,
  user,
} from './data';
import { menuRows } from './phonebook';
import { Units } from './unit-data';
import { EntranceMock, ORDER, managersEntrance } from './entrances';

/**
 * Hem (D126, D130, boards Hem and HemFraga): the greeting and the day, one line to ask Clew, the item that asks for a
 * read receipt as one focus card, "Läget på <enhet>" for a manager, and then two columns: "Behöver dig" with the
 * person's action points under it, and beside them "I dag" with "Nyheter" under it. No tool tiles, no digest sentence,
 * no suggestion chips, nothing beside or over the page: every row and tile leads to the page of what it names, with
 * Hem as the way back.
 */
const rail = pagesNav;
const needs = (page: Page) => page.getByRole('region', { name: 'Behöver dig' });
const today = (page: Page) => page.getByRole('region', { name: 'I dag' });
const lage = (page: Page) => page.getByRole('region', { name: `Läget på ${user.unitLabel}` });
const news = (page: Page) => page.getByRole('region', { name: 'Nyheter' });
/** The focus card (D130 item 13): a region named by the item it lifts, its heading. */
const callout = (page: Page) => page.getByRole('main').locator('section[aria-labelledby="fokusnyhet"]');
const toasts = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
/** Hem's line's own button, beside the field. */
const askButton = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Fråga AI', exact: true });
/** The answer under Hem's line (D138 item 9): a region named by the question, its heading. */
const answerCard = (page: Page, question: string) =>
  page.getByRole('main').getByRole('region', { name: question, exact: true });
/** The suite's clock stands at 09:00 in Stockholm on Wednesday 4 November (`NOW`). */
const GREETING = 'God morgon, Testa';

/** "Ny rutin för läkemedelshantering" as the communication fixture pushes it now: a notice with its read receipt. */
const receiptItem = (api: MockApi, id = 'rutin', over: Partial<Thread> = {}): Thread =>
  asNotice(
    api.threads.find(t => t.id === 'rutin')!,
    id,
    over,
  );
/** Everything the board draws: a receipt to give, news from two sources, two tools in the menu. */
function everything(api: MockApi) {
  api.threads = api.threads.map(t => (t.id === 'rutin' ? receiptItem(api) : t));
  api.news = newsOutput();
  api.menu = menuRows;
}
/** The headings of the page's main column in reading order, each with the level assistive technology gets. */
const headingsOf = (page: Page) =>
  page
    .getByRole('main')
    .locator('h1, h2, h3, h4, h5, h6, [role="heading"]')
    .evaluateAll(list =>
      [...new Set(list)]
        .filter(el => (el as HTMLElement).checkVisibility())
        .map(el => ({
          level: Number(el.getAttribute('aria-level') ?? el.tagName.slice(1)),
          text: (el.textContent ?? '').trim(),
        })),
    );
const box = async (l: Locator) => (await l.boundingBox())!;

test.describe('Hem', () => {
  test.use({ viewport: desktop });

  test('the header and board share the wider desktop frame and most of the extra room goes to Behöver dig', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const laptopMain = await box(needs(page));
    const laptopDay = await box(today(page));

    await page.setViewportSize({ width: 1920, height: desktop.height });
    const main = await box(needs(page));
    const day = await box(today(page));
    const account = await box(personButton(page));
    expect(day.width - laptopDay.width).toBeCloseTo(40, 0);
    expect(main.width - laptopMain.width).toBeGreaterThan(260);

    // A centred 1600 px frame leaves 160 px on each side, plus the page and header's own insets.
    for (const inset of [main.x, 1920 - (day.x + day.width), 1920 - (account.x + account.width)]) {
      expect(inset).toBeGreaterThanOrEqual(160);
      expect(inset).toBeLessThan(210);
    }
  });

  test('the greeting, the line to ask Clew, the focus card, Läget, then Behöver dig beside I dag with Nyheter under it, in one heading order and nothing else', async ({
    page,
    api,
  }) => {
    everything(api);
    await open(page, '/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
    await expect(
      page.getByRole('main').getByText(new RegExp(`^Onsdag 4 november\\s·\\s${user.unitLabel}$`)),
    ).toBeVisible();
    await expect(hemLine(page)).toHaveCount(1);
    await expect(callout(page)).toBeVisible();
    // The focus card under the line, Läget under it, then the two columns: Behöver dig, and beside it I dag with
    // Nyheter under it (D130 item 13).
    const b = await box(hemLine(page)),
      lifted = await box(callout(page)),
      n = await box(needs(page)),
      d = await box(today(page)),
      l = await box(lage(page)),
      w = await box(news(page));
    expect(lifted.y).toBeGreaterThan(b.y + b.height);
    expect(l.y).toBeGreaterThan(lifted.y + lifted.height);
    expect(n.y).toBeGreaterThan(l.y + l.height);
    expect(Math.abs(d.y - n.y)).toBeLessThan(2);
    expect(d.x).toBeGreaterThanOrEqual(n.x + n.width);
    expect(Math.abs(w.x - d.x)).toBeLessThan(2);
    expect(w.y).toBeGreaterThan(d.y + d.height);
    // One h1, then the blocks' h2s in the board's order, never a level skipped (the critique found h1 to h3).
    const headings = await headingsOf(page);
    expect(headings[0]).toEqual({ level: 1, text: GREETING });
    for (const [i, h] of headings.entries())
      if (i > 0)
        expect(h.level, `${h.text} after ${headings[i - 1]!.text}`).toBeLessThanOrEqual(headings[i - 1]!.level + 1);
    const at = (text: string | RegExp) =>
      headings.findIndex(h => (typeof text === 'string' ? h.text === text : text.test(h.text)));
    const order = [
      // Mina verktyg first in the column (boards 11 and 12), here with nothing starred.
      at('Mina verktyg'),
      at('Ny rutin för läkemedelshantering'),
      at(/^Läget på /),
      at('Behöver dig'),
      at(/^Mina åtgärdspunkter/),
      at('I dag'),
      at('Nyheter'),
    ];
    expect(order.every(i => i > 0)).toBe(true);
    expect([...order].sort((x, y) => x - y)).toEqual(order);
    // Gone from Hem (D126 rule 8): the tool tiles, the digest, the errands and what the person ordered (tools in the
    // menu), the chips, and anything beside the page.
    await expect(page.getByRole('region', { name: 'Verktygslådan' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Mina ärenden' })).toHaveCount(0);
    await expect(page.getByRole('region', { name: 'Sedan i går' })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Beställningar och felanmälningar' })).toHaveCount(0);
    await expect(page.getByText(/Anpassa startsidan/)).toHaveCount(0);
    await expect(page.getByRole('complementary')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('Behöver dig: the most urgent rows, each with one link to its item’s page with Hem as the way back, the count and Visa alla', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const block = needs(page);
    const rows = block.getByRole('listitem');
    await expect(rows).toHaveCount(4);
    for (const i of [0, 1, 2, 3]) await expect(rows.nth(i).getByRole('link')).toHaveCount(1);
    // How many need the person in all, beside the heading, and the way to all of them in Att göra.
    await expect(block.getByText(/^·\s*7\s*behöver dig$/)).toBeVisible();
    await expect(block.getByRole('link', { name: 'Visa alla' })).toHaveAttribute('href', '/todo');
    const fakturor = block.getByRole('link', { name: /^Öppna Attestera 3 fakturor/ });
    await expect(fakturor).toHaveAttribute('href', '/items/fakturor?from=%2F');
    await expectNoAxeViolations(page);
    // A row leads to the item's page, never beside Hem (D126 rule 1), and Back returns to Hem.
    await fakturor.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/items/fakturor?from=%2F');
    await expect(page.getByRole('heading', { level: 1, name: /^Attestera 3 fakturor/ })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Ärende', exact: true })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
  });

  test('Behöver dig: an item with nothing to decide says the source’s reason as its badge, once, and never Försenad (D139)', async ({
    page,
    api,
  }) => {
    api.threads.push(expiredCertificate());
    await open(page, '/');
    const row = needs(page).getByRole('listitem').filter({ hasText: CERTIFICATE_TITLE });
    await expect(row.getByRole('link', { name: `Öppna ${CERTIFICATE_TITLE}` })).toHaveAttribute(
      'href',
      '/items/intyg?from=%2F',
    );
    await expect(row.locator('.astryx-badge')).toHaveText('Har gått ut');
    await expect(row.getByText('Har gått ut', { exact: true })).toHaveCount(1);
    await expect(row).not.toContainText(/försenad/i);
    await expect(row).not.toContainText('Ska göras');
    await expectNoAxeViolations(page);
  });
  test('an address that opened something beside Hem before leads to that thing’s page', async ({ page, api: _ }) => {
    await open(page, '/?card=ledighet');
    await expect(page).toHaveURL('/items/ledighet?from=%2F');
    await expect(page.getByRole('heading', { level: 1, name: /^Ledighetsansökan från Johan Byström/ })).toBeVisible();
    await open(page, '/?open=finance.budget&open-title=Budget+mot+prognos');
    await expect(page).toHaveURL('/tools/finance.budget?title=Budget+mot+prognos&from=%2F');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('Nyheter: the three newest, each row one target, a link out marked as leaving, one in Clew to its page, and Alla nyheter', async ({
    page,
    api,
  }) => {
    api.news = newsOutput();
    await open(page, '/');
    const block = news(page);
    await expect(block.getByRole('heading', { name: 'Nyheter' })).toBeVisible();
    const rows = block.getByRole('listitem');
    await expect(rows).toHaveCount(3);
    // The headline is the row's one link; the sender and the day are its supporting line.
    await expect(rows.nth(0)).toContainText('Nytt lönesystem från årsskiftet');
    await expect(rows.nth(0)).toContainText('4 nov. · HR');
    await expect(rows.nth(1)).toContainText('3 nov. · Barn och utbildning');
    await expect(rows.nth(2)).toContainText('2 nov. · Kommunledningen');
    await expect(block.getByText('Enkät om matsalen')).toHaveCount(0);
    for (const i of [0, 1, 2]) await expect(rows.nth(i).getByRole('link')).toHaveCount(1);
    // A link out of Clew says so in its name and opens a new tab (D111 rule 8).
    const out = rows.nth(0).getByRole('link');
    await expect(out).toHaveAccessibleName(/^Nytt lönesystem från årsskiftet\s*\(öppnas i ny flik\)$/);
    await expect(out).toHaveAttribute('href', NEWS_LINK);
    await expect(out).toHaveAttribute('target', '_blank');
    // A row that opens in Clew is not marked, and a press anywhere on the row follows its link: the item's page.
    const inClew = rows.nth(1).getByRole('link');
    await expect(inClew).toHaveAccessibleName('Så fungerar vinterns skolskjuts');
    await expect(inClew).toHaveAttribute('href', /^\/tools\/communication\.newsItem\?.*from=%2F$/);
    await expectNoAxeViolations(page);
    await rows.nth(1).getByText('3 nov. · Barn och utbildning').click();
    await expect(page).toHaveURL(/\/tools\/communication\.newsItem\?.*from=%2F$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    // Alla nyheter: the joined list as a tool's page, there whether or not an administrator placed it in the menu.
    await open(page, '/');
    const all = news(page).getByRole('link', { name: 'Alla nyheter' });
    await expect(all).toHaveAttribute('href', '/tools/clew.news');
    await all.click();
    await expect(page).toHaveURL(/\/tools\/clew\.news$/);
    await expect(heading(page, 1, 'Nyheter')).toBeVisible();
    await expect(page.getByRole('main').getByText('Enkät om matsalen')).toBeVisible();
    await expect(rail(page).getByRole('link', { name: 'Nyheter' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('Alla nyheter placed in the menu by an administrator is a tool like any other, named by the menu’s button on its page', async ({
    page,
    api,
  }) => {
    api.news = newsOutput();
    api.menu = [newsMenuRow, ...menuRows];
    await open(page, '/');
    const row = (await openTools(page)).getByRole('menuitem', { name: 'Nyheter' });
    await expect(row).toHaveAttribute('href', '/tools/clew.news');
    await row.click();
    await expect(heading(page, 1, 'Nyheter')).toBeVisible();
    await expect(rail(page).getByRole('button', { name: 'Nyheter', exact: true })).toBeVisible();
  });

  test('without a news source there is no Nyheter block, no error, and I dag stands alone in its column', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await expect(news(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Nyheter' })).toHaveCount(0);
    const n = await box(needs(page)),
      d = await box(today(page));
    expect(Math.abs(d.y - n.y)).toBeLessThan(2);
    expect(d.x).toBeGreaterThanOrEqual(n.x + n.width);
    // Alla nyheter by its address says there is none, as a tool that is not the person's does.
    await open(page, '/tools/clew.news');
    await expect(heading(page, 1, 'Inga nyheter för dig')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Till startsidan' })).toHaveAttribute('href', '/');
    await expectNoAxeViolations(page);
  });

  test('Fokusnyhet leads to the notice, where the person can read before giving a receipt', async ({ page, api }) => {
    everything(api);
    await open(page, '/');
    const lifted = callout(page);
    await expect(lifted).toContainText('Ny rutin för läkemedelshantering');
    // What it is and when it was published over the headline, and under it who published it and what it asks.
    await expect(lifted).toContainText('Fokusnyhet · 3 november');
    await expect(lifted.getByRole('heading', { level: 2, name: 'Ny rutin för läkemedelshantering' })).toBeVisible();
    await expect(lifted).toContainText('Kommunikation · läskvitto krävs');
    // Läs leads to the item's page, as every row on Hem does (D126 rule 1).
    await expect(lifted.getByRole('link', { name: 'Läs', exact: true })).toHaveAttribute(
      'href',
      '/items/rutin?from=%2F',
    );
    // The lifted item is not a row under the blocks too.
    await expect(needs(page).locator('#work-rutin')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await expect(lifted.getByRole('button', { name: 'Jag har läst' })).toHaveCount(0);
    await lifted.getByRole('link', { name: 'Läs', exact: true }).click();
    const message = page.getByRole('region', { name: 'Meddelandet', exact: true });
    await expect(message.getByRole('button', { name: /^Läs hela nyheten/ })).toBeVisible();
    const ack = message.getByRole('button', { name: 'Jag har läst' });
    await ack.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.acted.map(a => [a.threadId, a.body.actionId])).toEqual([['rutin', 'ack']]);
    await expect(ack).toHaveCount(0);
    await page.goBack();
    await expect(callout(page)).toHaveCount(0, { timeout: 10_000 });
    await expect(needs(page).locator('#work-rutin')).toHaveCount(0);
  });

  test('a notice without its referenced document says so beside the receipt', async ({ page, api }) => {
    everything(api);
    const notice = api.threads.find(t => t.id === 'rutin')!;
    notice.summary = 'Läs rutinen och bekräfta att du har tagit del av den.';
    notice.actions = notice.actions.filter(action => action.target !== 'link');
    await open(page, '/items/rutin?from=%2F');
    const message = page.getByRole('region', { name: 'Meddelandet', exact: true });
    await expect(message).toContainText(notice.summary);
    await expect(message.getByText('Källan har inte skickat någon länk till ytterligare underlag.')).toBeVisible();
    await expect(message.getByRole('button', { name: 'Jag har läst' })).toBeVisible();
    expect(api.acted).toEqual([]);
  });

  test('Läs leads to the notice’s page, and Back returns to Hem', async ({ page, api }) => {
    everything(api);
    await open(page, '/');
    const read = callout(page).getByRole('link', { name: 'Läs', exact: true });
    await read.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/items/rutin?from=%2F');
    await expect(page.getByRole('heading', { level: 1, name: 'Ny rutin för läkemedelshantering' })).toBeVisible();
    await expect(page.getByRole('complementary', { name: 'Ärende', exact: true })).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(callout(page)).toBeVisible();
  });

  test('with several items that ask for a receipt the most urgent is the callout and the rest are rows; with none, nothing is drawn', async ({
    page,
    api,
  }) => {
    // Only the two receipts are open: the one due tomorrow is the more urgent.
    const open1 = receiptItem(api, 'rutin');
    const open2 = receiptItem(api, 'brandrutin', {
      title: 'Ny brandskyddsrutin',
      deadline: '2026-11-05',
      trigger: {
        reason: 'Nytt meddelande från förvaltningen',
        source: 'Kommunikation',
        at: '2026-11-04T07:00:00.000Z',
      },
    });
    api.threads = [...api.threads.filter(t => t.state !== 'open'), open1, open2];
    await open(page, '/');
    await expect(callout(page)).toContainText('Ny brandskyddsrutin');
    await expect(callout(page)).not.toContainText('Ny rutin för läkemedelshantering');
    await expect(needs(page).locator('#work-rutin')).toBeVisible();
    await expect(needs(page).locator('#work-brandrutin')).toHaveCount(0);
    await expect(callout(page).getByRole('link', { name: 'Läs', exact: true })).toBeVisible();

    // The same items without the mark are ordinary work items: no callout.
    api.threads = api.threads.map(t => ({ ...t, actions: t.actions.map(({ acknowledgement: _a, ...a }) => a) }));
    await open(page, '/');
    await expect(callout(page)).toHaveCount(0);
    await expect(needs(page).locator('#work-brandrutin')).toBeVisible();
  });
});

/**
 * Hem's line (D126 items 4 and 9, board HemFraga variant a): one field, labelled "Fråga assistenten", filling the row under the
 * greeting, and the button "Fråga AI" (D130). Enter or the button asks the question, and the answer's card takes the
 * line's place under the greeting while Hem stays, with the line at the card's foot for the follow-up, its focus with
 * it (D138 items 2 and 9; the product owner, 2026-12-18, board Svar variant a); with nothing written the button opens
 * Ny fråga and Enter does nothing. Whom to ask, the model and `@` are the conversation page's box's.
 */
test.describe('Hem’s line', () => {
  test.use({ viewport: desktop });

  test('a labelled field and Fråga AI side by side; Enter asks once, and the answer’s card takes the line’s place with the line at its foot while Hem stays', async ({
    page,
    api,
  }) => {
    const release = api.holdAnswer();
    await open(page, '/');
    const line = hemLine(page);
    await expect(line).toHaveAttribute('placeholder', 'Vad vill du göra?');
    // The field fills the row and the button stands at its end, on the same line (board HemFraga a).
    const f = await box(line),
      b = await box(askButton(page));
    expect(Math.abs(f.y + f.height / 2 - (b.y + b.height / 2))).toBeLessThan(2);
    expect(b.x).toBeGreaterThanOrEqual(f.x + f.width);
    expect(f.width).toBeGreaterThan(b.width * 3);
    // None of the box's controls on Hem: no recipient, no model, no `@` (the box on the conversation page has them).
    await expect(page.getByRole('button', { name: /^Till: / })).toHaveCount(0);
    await expect(page.getByRole('button', { name: /^Modell: / })).toHaveCount(0);
    await expect(page.getByRole('combobox', { name: 'Vad vill du göra' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // Enter with nothing written does nothing.
    await line.focus();
    await page.keyboard.press('Enter');
    await expect(line).toBeFocused();
    await expect(page).toHaveURL(/\/$/);
    expect(api.asked).toHaveLength(0);
    // Two Enters in the same moment send the question once.
    await line.fill('Vem är på plats?');
    await line.evaluate(el => {
      for (let i = 0; i < 2; i++) el.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });
    // The answer's card takes the line's place under the greeting, with the question as its heading (D138 item 9; the
    // product owner, 2026-12-18): Hem stays, with its greeting over the card and its board under it. The line is at the
    // card's foot, under the answer, where it asks the follow-up; it is the page's one field and has the focus.
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('heading', { level: 2, name: 'Vem är på plats?', exact: true })).toBeVisible();
    await expect(page).toHaveURL('/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
    await expect(line).toHaveCount(1);
    await expect(card.getByRole('textbox', { name: 'Fråga assistenten', exact: true })).toBeVisible();
    await expect(line).toHaveAttribute('placeholder', 'Ställ en följdfråga');
    await expect(line).toBeFocused();
    await expect(askButton(page)).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Skicka', exact: true })).toBeVisible();
    const log = card.getByRole('log');
    const [g, c, a, l, n] = [
      await box(heading(page, 1, GREETING)),
      await box(card),
      await box(log),
      await box(line),
      await box(needs(page)),
    ];
    expect(c.y).toBeGreaterThanOrEqual(g.y + g.height);
    expect(l.y).toBeGreaterThanOrEqual(a.y + a.height);
    expect(l.y + l.height).toBeLessThanOrEqual(c.y + c.height);
    expect(n.y).toBeGreaterThanOrEqual(c.y + c.height);
    // On its way the log is busy, the conversation has no page to open yet, and there is no new question to start.
    await expect(log).toHaveAttribute('aria-busy', 'true');
    await expect(card.getByRole('link', { name: 'Öppna i Min AI' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Ny fråga' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Stäng' })).toBeVisible();
    release();
    await expect(log).toContainText('Tio personer är på plats i dag.');
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(card.getByRole('button', { name: 'Ny fråga', exact: true })).toBeVisible();
    await expect(line).toBeFocused();
    await expect(page).toHaveURL('/');
    await expect(card.getByRole('link', { name: 'Öppna i Min AI' })).toHaveAttribute(
      'href',
      '/conversations/konversation',
    );
    expect(api.asked).toHaveLength(1);
    // Clew answers a question asked on the line itself (`own`), in a new conversation.
    expect(api.asked[0]).toMatchObject({ text: 'Vem är på plats?', chips: [], own: true });
    expect(api.asked[0]!.conversationId).toBeUndefined();
    await expectNoAxeViolations(page);
  });

  test('with nothing written the button opens Ny fråga, where the pages mark Min AI; a question half written stays through a visit elsewhere, and the button asks it with the focus following the line to the card’s foot', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    const ask = askButton(page);
    // It has a valid action with an empty field, so it is not drawn as disabled.
    await expect(ask).toBeEnabled();
    await expect(ask).not.toHaveAttribute('aria-disabled', 'true');
    await ask.click();
    await expect(page).toHaveURL(/\/conversations\/new$/);
    await expect(page.getByRole('combobox', { name: 'Vad vill du göra' })).toBeFocused();
    await expect(rail(page).getByRole('link', { name: 'Min AI', exact: true })).toHaveAttribute('aria-current', 'page');
    expect(api.asked).toHaveLength(0);
    await page.goBack();
    await expect(heading(page, 1, GREETING)).toBeVisible();
    // Either home link keeps the question half written while the person looks at another page.
    await hemLine(page).fill('Vem är på plats?');
    for (const home of [
      rail(page).getByRole('link', { name: 'Start', exact: true }),
      page.getByRole('banner').getByRole('link', { name: SITE }),
    ]) {
      await rail(page)
        .getByRole('link', { name: /^Att göra/ })
        .click();
      await expect(page.getByRole('heading', { level: 1, name: 'Att göra' })).toBeVisible();
      await home.click();
      await expect(hemLine(page)).toHaveValue('Vem är på plats?');
    }
    await askButton(page).click();
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    // Nothing navigates: the card stands in the line's place, and the line at its foot is empty for the follow-up and
    // has the focus the pressed button had (2.4.3).
    await expect(page).toHaveURL('/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
    await expect(card.getByRole('textbox', { name: 'Fråga assistenten', exact: true })).toBeFocused();
    await expect(hemLine(page)).toHaveValue('');
    expect(api.asked).toHaveLength(1);
    // Stäng takes the card away and the line, back under the greeting, has the focus.
    await card.getByRole('button', { name: 'Stäng' }).click();
    await expect(card).toHaveCount(0);
    await expect(hemLine(page)).toBeFocused();
    await expect(hemLine(page)).toHaveValue('');
    await expect(hemLine(page)).toHaveAttribute('placeholder', 'Vad vill du göra?');
    await expect(askButton(page)).toBeVisible();
  });

  test('at 320 px the field and the button fit without sideways scrolling, the button beside the field or under it', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/');
    const line = hemLine(page),
      ask = askButton(page);
    await expect(line).toBeInViewport({ ratio: 1 });
    await expect(ask).toBeInViewport({ ratio: 1 });
    const f = await box(line),
      b = await box(ask);
    expect(b.x >= f.x + f.width || b.y >= f.y + f.height).toBe(true);
    // Where the row is this narrow the button is its arrow alone (D130), still named and a target of its own size.
    await expect(ask).toHaveAccessibleName('Fråga AI');
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(24);
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });
});

/**
 * The answer to Hem's line (D138 items 2 and 9; the product owner, 2026-12-18, board Svar variant a): one card in the
 * line's place under the greeting, with the board below it. It shows the conversation's newest exchange, with the
 * question as its heading, the work items the answer names as the rows "Behöver dig" has, "Öppna i Min AI" and "Stäng",
 * and at its foot the line, where the follow-up is asked ("Ställ en följdfråga", "Skicka"), and "Ny fråga". The next
 * question goes on in the same conversation while the card stands, and the corner's "Fråga AI" still leads to the line.
 */
test.describe('the answer under Hem’s line', () => {
  test.use({ viewport: desktop });
  const askOnLine = async (page: Page, question: string) => {
    await hemLine(page).fill(question);
    await hemLine(page).press('Enter');
  };
  /** A read an answer kept with its input (`MessageMeta.evidence`). */
  const WHO_READ = { capability: 'hr.whoIsOn', input: {}, rows: 2 };
  /** The button beside the line at the card's foot. */
  const sendButton = (page: Page) => page.getByRole('main').getByRole('button', { name: 'Skicka', exact: true });

  test('a follow-up sent with Skicka at the card’s foot goes on in the same conversation and nothing navigates; with nothing written Skicka puts the focus in the field', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const first = answerCard(page, 'Vem är på plats?');
    await expect(first.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    const whole = await first.getByRole('link', { name: 'Öppna i Min AI' }).getAttribute('href');
    const id = whole!.split('/').at(-1);
    // With nothing written Skicka has nothing to send and nothing to open: it leads to the field.
    const send = sendButton(page);
    await expect(send).toBeEnabled();
    await send.focus();
    await page.keyboard.press('Enter');
    await expect(hemLine(page)).toBeFocused();
    await expect(page).toHaveURL('/');
    expect(api.asked).toHaveLength(1);
    await hemLine(page).fill('Hur många semesterdagar har jag?');
    await sendButton(page).click();
    const card = answerCard(page, 'Hur många semesterdagar har jag?');
    await expect(card.getByRole('log')).toContainText('Du har 18 semesterdagar kvar i år.');
    await expect(page).toHaveURL('/');
    expect(api.asked).toHaveLength(2);
    expect(api.asked[1]).toMatchObject({ text: 'Hur många semesterdagar har jag?', conversationId: id, own: true });
    // The line stays at the card's foot, empty for the next follow-up.
    await expect(card.getByRole('textbox', { name: 'Fråga assistenten', exact: true })).toHaveValue('');
    await expect(hemLine(page)).toHaveCount(1);
    await expectNoAxeViolations(page);
  });

  test('Ny fråga takes the card away and what was written at its foot; the line is back under the greeting, empty and with the focus, and the next question starts a new conversation', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    await hemLine(page).fill('Och i morgon?');
    await card.getByRole('button', { name: 'Ny fråga', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveCount(0);
    const line = hemLine(page);
    await expect(line).toBeFocused();
    await expect(line).toHaveValue('');
    await expect(line).toHaveAttribute('placeholder', 'Vad vill du göra?');
    await expect(askButton(page)).toBeVisible();
    const [g, l, n] = [await box(heading(page, 1, GREETING)), await box(line), await box(needs(page))];
    expect(l.y).toBeGreaterThanOrEqual(g.y + g.height);
    expect(n.y).toBeGreaterThanOrEqual(l.y + l.height);
    await expect(page).toHaveURL('/');
    await askOnLine(page, 'Hur många semesterdagar har jag?');
    await expect(answerCard(page, 'Hur många semesterdagar har jag?').getByRole('log')).toContainText(
      'Du har 18 semesterdagar kvar i år.',
    );
    expect(api.asked).toHaveLength(2);
    expect(api.asked[1]!.conversationId).toBeUndefined();
  });

  test('a second question goes on in the same conversation, and the card shows only the newest exchange', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    await expect(answerCard(page, 'Vem är på plats?').getByRole('log')).toContainText(
      'Tio personer är på plats i dag.',
    );
    await askOnLine(page, 'Hur många semesterdagar har jag?');
    const card = answerCard(page, 'Hur många semesterdagar har jag?');
    await expect(card.getByRole('log')).toContainText('Du har 18 semesterdagar kvar i år.');
    expect(api.asked).toHaveLength(2);
    expect(api.asked[1]).toMatchObject({ conversationId: 'konversation', own: true });
    // One card, the newest exchange: the earlier one is in the conversation.
    await expect(answerCard(page, 'Vem är på plats?')).toHaveCount(0);
    await expect(page.getByRole('main').getByText('Tio personer är på plats i dag.')).toHaveCount(0);
    await expect(page).toHaveURL('/');
    await expectNoAxeViolations(page);
  });

  test('after a follow-up the exchange right before stands folded over the newest question; opened by the person it is its words with their sources, and nothing in it can be sent', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const first = answerCard(page, 'Vem är på plats?');
    await expect(first.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    // The first question has nothing before it.
    await expect(first.getByRole('button', { name: /Förra frågan/ })).toHaveCount(0);
    // What the first answer also held, as the server keeps it: a cited source, a work item and a read with its input.
    api.threads = api.threads.map(t =>
      t.id !== 'konversation'
        ? t
        : {
            ...t,
            messages: t.messages.map(m =>
              m.role !== 'assistant'
                ? m
                : {
                    ...m,
                    body: `${m.body} Se rutinen [1].`,
                    meta: {
                      ...m.meta,
                      sources: [{ n: 1, ref: 'document:hr:rutin', label: 'Rutin för frånvaro' }],
                      cards: ['faktura'],
                      evidence: [WHO_READ],
                      prepared: {
                        kind: 'calendar.move',
                        event: { id: 'e1', title: 'Rektorsmöte', start: NOW, end: NOW },
                        start: NOW,
                        end: NOW,
                      },
                    } as unknown as NonNullable<typeof m.meta>,
                  },
            ),
          },
    );
    const release = api.holdAnswer();
    await askOnLine(page, 'Hur många semesterdagar har jag?');
    const card = answerCard(page, 'Hur många semesterdagar har jag?');
    const earlier = card.getByRole('button', { name: 'Vem är på plats? · Förra frågan', exact: true });
    // It stands there from the follow-up's sending, folded, over the question, and takes no focus.
    await expect(earlier).toHaveAttribute('aria-expanded', 'false');
    await expect(hemLine(page)).toBeFocused();
    release();
    await expect(card.getByRole('log')).toContainText('Du har 18 semesterdagar kvar i år.');
    await expect(earlier).toHaveAttribute('aria-expanded', 'false');
    await expect(hemLine(page)).toBeFocused();
    expect((await box(earlier)).y).toBeLessThan((await box(card.getByRole('heading', { level: 2 }))).y);
    await earlier.focus();
    await page.keyboard.press('Enter');
    await expect(earlier).toHaveAttribute('aria-expanded', 'true');
    await expect(earlier).toBeFocused();
    await expect(card.getByText(/Tio personer är på plats i dag\./)).toBeVisible();
    // Outside the log, which speaks the newest answer alone; no read, no item, no prepared decision, no way to send.
    await expect(card.getByRole('log')).not.toContainText('Tio personer');
    await expect(card.getByRole('region', { name: 'Underlag' })).toHaveCount(0);
    await expect(card.getByRole('list', { name: 'Ärenden i svaret' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Visa i kalendern' })).toHaveCount(0);
    const names = await card.getByRole('button').evaluateAll(all => all.map(b => b.textContent ?? ''));
    expect(names.filter(n => /Granska|Gör det|Bekräfta|Skicka in/.test(n))).toEqual([]);
    await expectNoAxeViolations(page);
    // A third question: only the one right before it is there, folded anew; the first is in the conversation.
    await askOnLine(page, 'Vem är på plats i dag?');
    const third = answerCard(page, 'Vem är på plats i dag?');
    await expect(
      third.getByRole('button', { name: 'Hur många semesterdagar har jag? · Förra frågan', exact: true }),
    ).toHaveAttribute('aria-expanded', 'false');
    await expect(third.getByRole('button', { name: /Förra frågan/ })).toHaveCount(1);
  });

  test('Stäng takes the card away and gives the focus to the line; the conversation is still under Min AI, and the next question starts a new one', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    await card.getByRole('button', { name: 'Stäng' }).focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveCount(0);
    await expect(hemLine(page)).toBeFocused();
    await askOnLine(page, 'Hur många semesterdagar har jag?');
    await expect(answerCard(page, 'Hur många semesterdagar har jag?').getByRole('log')).toContainText(
      'Du har 18 semesterdagar kvar i år.',
    );
    expect(api.asked[1]!.conversationId).toBeUndefined();
    // The conversation stays where conversations are found (D138 item 10).
    await rail(page).getByRole('link', { name: 'Min AI', exact: true }).click();
    await expect(page.getByRole('main').locator('a[href^="/conversations/konversation"]').first()).toBeVisible();
  });

  test('Stäng while the answer is on its way stops the turn, puts the question back in the line and says so', async ({
    page,
    api,
  }) => {
    const release = api.holdAnswer();
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    await card.getByRole('button', { name: 'Stäng' }).click();
    await expect(card).toHaveCount(0);
    await expect(hemLine(page)).toBeFocused();
    await expect(hemLine(page)).toHaveValue('Vem är på plats?');
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringMatching(/Frågan avbröts/));
    release();
    await expect(page).toHaveURL('/');
    await expect(answerCard(page, 'Vem är på plats?')).toHaveCount(0);
  });

  test('Öppna i Min AI leads to the conversation’s page with the whole conversation; Back shows the card again with the focus on the line, and a reload shows Hem without it', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    await expect(answerCard(page, 'Vem är på plats?').getByRole('log')).toContainText(
      'Tio personer är på plats i dag.',
    );
    await askOnLine(page, 'Hur många semesterdagar har jag?');
    const card = answerCard(page, 'Hur många semesterdagar har jag?');
    await expect(card.getByRole('log')).toContainText('Du har 18 semesterdagar kvar i år.');
    const whole = card.getByRole('link', { name: 'Öppna i Min AI' });
    await whole.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations/konversation');
    const log = page.getByRole('main').getByRole('log');
    await expect(log).toContainText('Tio personer är på plats i dag.');
    await expect(log).toContainText('Du har 18 semesterdagar kvar i år.');
    await expect(page.getByRole('combobox', { name: 'Svara i samtalet' })).toBeFocused();
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(card.getByRole('log')).toContainText('Du har 18 semesterdagar kvar i år.');
    await expect(hemLine(page)).toBeFocused();
    // The card is the moment's: Hem at rest is its board, and the conversation is under Min AI.
    await page.reload();
    await expect(heading(page, 1, GREETING)).toBeVisible();
    await expect(needs(page)).toBeVisible();
    await expect(card).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('log')).toHaveCount(0);
  });

  test('the work items an answer names are rows as Behöver dig has them, each a link to its item with Hem as the way back', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Attestera en faktura');
    const card = answerCard(page, 'Attestera en faktura');
    await expect(card.getByRole('log')).toContainText('Två matchar sina beställningar');
    const rows = card.getByRole('list', { name: 'Ärenden i svaret' });
    await expect(rows.getByRole('listitem')).toHaveCount(1);
    await expect(rows.getByRole('link', { name: /Attestera 3 fakturor/ }).first()).toHaveAttribute(
      'href',
      '/items/fakturor?from=%2F',
    );
    // The card's own article of the transcript is not drawn a second time.
    await expect(card.getByRole('article', { name: /^Ärende: / })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('the corner’s Fråga AI still leads to the line while the card stands', async ({ page, api: _ }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const card = answerCard(page, 'Vem är på plats?');
    await expect(card.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    const corner = page.getByRole('button', { name: 'Fråga AI: gå till frågefältet', exact: true });
    await hemLine(page).scrollIntoViewIfNeeded();
    await expect(corner).toHaveCount(0);
    await needs(page).scrollIntoViewIfNeeded();
    await expect(corner).toBeVisible();
    await corner.focus();
    await page.keyboard.press('Enter');
    await expect(hemLine(page)).toBeFocused();
    await expect(card).toBeVisible();
  });

  test('at 320 px the card with a named item and the line at its foot reflows with nothing cut, its buttons under its heading', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/');
    await askOnLine(page, 'Attestera en faktura');
    const card = answerCard(page, 'Attestera en faktura');
    await expect(card.getByRole('log')).toContainText('Två matchar sina beställningar');
    await expect(card.getByRole('list', { name: 'Ärenden i svaret' }).getByRole('listitem')).toHaveCount(1);
    await expect(card.getByRole('link', { name: 'Öppna i Min AI' })).toBeVisible();
    await expect(card.getByRole('button', { name: 'Stäng' })).toBeVisible();
    // The line at the card's foot: its button is its arrow alone, still named "Skicka" and a target of its own size,
    // and the field, the button and "Ny fråga" stand inside the card.
    const field = card.getByRole('textbox', { name: 'Fråga assistenten', exact: true }),
      send = card.getByRole('button', { name: 'Skicka', exact: true }),
      anew = card.getByRole('button', { name: 'Ny fråga', exact: true });
    await expect(field).toBeFocused();
    await expect(send).toHaveAccessibleName('Skicka');
    await expect(send).toHaveText('');
    await expect(anew).toBeVisible();
    const c = await box(card);
    for (const part of [await box(field), await box(send), await box(anew)]) {
      expect(part.x).toBeGreaterThanOrEqual(c.x);
      expect(part.x + part.width).toBeLessThanOrEqual(c.x + c.width);
    }
    expect(Math.min((await box(send)).width, (await box(send)).height)).toBeGreaterThanOrEqual(24);
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });
});

/**
 * What an answer on Start rests on (the product owner, 2026-12-18, board Svar variant a, review
 * `docs/reviews/2026-12-18-the-answer-on-start-and-the-way-to-min-ai.md`): the region "Underlag" in the answer, in place
 * of the calls over it and the pane's row "Visa i samtalet". The view the turn recorded is a fold open where it stands,
 * read as the person, with the way to its own page under its rows. Every other read the answer kept with its input
 * (`MessageMeta.evidence`; the product owner, 2026-12-21) is a fold too, folded and read only once the person unfolds
 * it; a read that failed, or of an answer written before the inputs were kept (the first tests here, `reads` alone), is
 * a row that names it, its system and its count, or that it could not be read. A proposal answer's week is drawn whole
 * in the card.
 */
test.describe('Underlag in the answer on Start', () => {
  test.use({ viewport: desktop });
  /** The fixture answers it with the phone book's declared view, read again as the person (D38). */
  const QUESTION = 'Sök lärare i telefonboken';
  const VIEW_READ = { capability: 'phonebook.directory', rows: 2 };
  const OTHER_READ = { capability: 'hr.whoIsOn', rows: 10 };
  const FAILED_READ = { capability: 'calendar.today', failed: true as const };
  const askOnLine = async (page: Page, question: string) => {
    await hemLine(page).fill(question);
    await hemLine(page).press('Enter');
  };
  const underlag = (card: Locator) => card.getByRole('region', { name: 'Underlag', exact: true });
  /** The fold of the view the answer recorded: its trigger says the read's name, its system and its count. */
  const fold = (card: Locator) => underlag(card).getByRole('button', { name: /^Sök i telefonboken · Telefonboken/ });
  /** A read under Underlag that is a row, by its name. */
  const readRow = (card: Locator, title: string) => underlag(card).getByRole('listitem').filter({ hasText: title });

  test('the view the answer recorded is open in a fold with its rows read, the other read is a row with its system and count, and nothing says calls or Visa i samtalet', async ({
    page,
    api,
  }) => {
    api.answerReads = [VIEW_READ, OTHER_READ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).toContainText('Sök i telefonboken: 2 rader.');
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    const grounds = underlag(card);
    await expect(grounds).toBeVisible();
    // The line over the question says that it is an answer, and no longer lists what it read.
    await expect(card.getByText('Svar', { exact: true })).toBeVisible();
    // The fold is open from the start: its line says the whole read's count in the list's own word, once it is read,
    // and its rows, with the names the answer's text does not hold, stand in it.
    const trigger = fold(card);
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(trigger).toHaveAccessibleName('Sök i telefonboken · Telefonboken · 2 kontakter');
    await expect(grounds.getByText('Anna Lindqvist').first()).toBeVisible();
    // Under the rows, the way to the list's own page with Start as the way back, named by the list it opens.
    const whole = grounds.getByRole('link', { name: 'Öppna hela listan: Sök i telefonboken', exact: true });
    await expect(whole).toHaveText('Öppna hela listan');
    await expect(whole).toHaveAttribute(
      'href',
      `/tools/phonebook.directory?${new URLSearchParams({
        input: JSON.stringify({ query: 'lärare' }),
        title: 'Sök i telefonboken',
        from: '/',
      })}`,
    );
    // The other read is a row that names it, its system and its count: an answer that kept its reads without their
    // inputs (`reads` alone, as before 2026-12-21) cannot read it again, so it does not unfold.
    const other = readRow(card, 'Vem är på plats i dag?');
    await expect(other).toHaveCount(1);
    await expect(other).toContainText('Personalsystemet');
    await expect(other).toContainText('10 rader');
    await expect(other.getByRole('button')).toHaveCount(0);
    await expect(other.getByRole('link')).toHaveCount(0);
    // No calls over the written answer, and no row that sends the person to the conversation for the view.
    await expect(card.getByText(/verktygsanrop/)).toHaveCount(0);
    await expect(card.getByText(/^Läste /)).toHaveCount(0);
    await expect(card.getByRole('link', { name: 'Visa i samtalet' })).toHaveCount(0);
    await expect(card.getByRole('button', { name: 'Visa i samtalet' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('the fold closes and opens again by keyboard where it stands, the read is made once, and nothing else moves the focus', async ({
    page,
    api,
  }) => {
    api.answerReads = [VIEW_READ, OTHER_READ];
    const reads: string[] = [];
    page.on('request', r => {
      if (new URL(r.url()).pathname === '/api/cap/phonebook.directory') reads.push(r.url());
    });
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    const trigger = fold(card);
    const row = underlag(card).getByText('Anna Lindqvist').first();
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toBeVisible();
    // The fold that stands open when the answer is written takes nothing from the line, where the follow-up is asked.
    await expect(hemLine(page)).toBeFocused();
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(trigger).toHaveAttribute('aria-expanded', 'false');
    await expect(row).toBeHidden();
    await expect(trigger).toBeFocused();
    await page.keyboard.press('Space');
    await expect(trigger).toHaveAttribute('aria-expanded', 'true');
    await expect(row).toBeVisible();
    await expect(trigger).toBeFocused();
    // Folding and unfolding again reads nothing more: the fold's read is the embed's own, by the same key.
    expect(reads).toHaveLength(1);
    await expect(page).toHaveURL('/');
  });

  test('a read that did not answer is a row that says so, with its system and no count', async ({ page, api }) => {
    api.answerReads = [VIEW_READ, FAILED_READ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).toContainText('Sök i telefonboken: 2 rader.');
    const failed = readRow(card, 'Dagens möten');
    await expect(failed).toHaveCount(1);
    await expect(failed).toContainText('Kalendern');
    await expect(failed.getByText('Kunde inte läsas', { exact: true })).toBeVisible();
    await expect(failed).not.toContainText(/\d/);
    await expectNoAxeViolations(page);
  });

  test('at 320 px the fold with its rows, a read’s row and a failed read reflow with nothing cut and no sideways scroll', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    api.answerReads = [VIEW_READ, OTHER_READ, FAILED_READ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    await expect(readRow(card, 'Vem är på plats i dag?')).toContainText('10 rader');
    await expect(readRow(card, 'Dagens möten').getByText('Kunde inte läsas', { exact: true })).toBeVisible();
    await expect(
      underlag(card).getByRole('link', { name: 'Öppna hela listan: Sök i telefonboken', exact: true }),
    ).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });

  /** The reads as the server keeps them with their inputs (`MessageMeta.evidence`): the phone book's is the view. */
  const VIEW_EVIDENCE = { capability: 'phonebook.directory', input: { query: 'lärare' }, rows: 2 };
  const WHO_EVIDENCE = { capability: 'hr.whoIsOn', input: {}, rows: 2 };
  /** A read that is folded: its trigger says its name, its system and the count the turn recorded. */
  const WHO = 'Vem är på plats i dag? · Personalsystemet · 2 rader';
  /** The same once the browser has read it and it is folded again: the count in the view's own word. */
  const WHO_KNOWN = 'Vem är på plats i dag? · Personalsystemet · 2 schemalagda';
  const readFold = (card: Locator, name: string | RegExp) =>
    underlag(card).getByRole('button', { name, exact: typeof name === 'string' });
  /** Every request for a read's view, by the read's name. */
  const readsOf = (page: Page, capability: string) => {
    const made: string[] = [];
    page.on('request', r => {
      if (new URL(r.url()).pathname === `/api/cap/${capability}`) made.push(r.postData() ?? '');
    });
    return made;
  };
  /**
   * A read of one day's absences, as a source that takes the day would answer it (a stand-in: none of the fixture
   * connectors' declared reads takes a day): its rows for the day the input names.
   */
  const DAYS = 'hr.absenceDay';
  const dayView = {
    kind: 'table' as const,
    capability: DAYS,
    connector: 'hr',
    source: 'Personalsystemet',
    chip: false,
    title: 'name',
    noun: { one: 'frånvarande', other: 'frånvarande' },
    // The list's page has a box to search in, which the fold has not: the way there leads to something more.
    input: { query: { key: 'query', label: 'Sök' } },
    fields: [
      { key: 'name', label: 'Namn' },
      { key: 'kind', label: 'Frånvaro' },
    ],
  };
  const ABSENT: Record<string, { name: string; kind: string }[]> = {
    '2026-11-03': [{ name: 'Sara Nyström', kind: 'Sjuk' }],
    '2026-11-04': [
      { name: 'Omar Haddad', kind: 'Vård av barn' },
      { name: 'Karin Lindqvist', kind: 'Sjuk' },
    ],
  };
  const serveDays = async (page: Page, api: MockApi) => {
    api.views = [...api.views, { capability: DAYS, title: 'Frånvaro en dag', kind: 'table' }];
    await page.route(`**/api/cap/${DAYS}`, route => {
      const day = (route.request().postDataJSON() as { date?: string }).date ?? '';
      return route.fulfill({
        json: { output: { rows: ABSENT[day] ?? [] }, source: 'Personalsystemet', view: dayView },
      });
    });
  };
  const DAY_EVIDENCE = [
    { capability: DAYS, input: { date: '2026-11-03' }, rows: 1 },
    { capability: DAYS, input: { date: '2026-11-04' }, rows: 2 },
  ];

  test('every read the answer kept with its input can be opened: the view open with its rows, another read folded and read only once unfolded, once, with no way to a page that shows no more', async ({
    page,
    api,
  }) => {
    api.answerReads = [VIEW_READ, { capability: 'hr.whoIsOn', rows: 2 }];
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE];
    const made = readsOf(page, 'hr.whoIsOn');
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).toContainText('Sök i telefonboken: 2 rader.');
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    const grounds = underlag(card);
    // The view the answer recorded is open as before, its rows read and the way to its page under them.
    await expect(fold(card)).toHaveAttribute('aria-expanded', 'true');
    await expect(fold(card)).toHaveAccessibleName('Sök i telefonboken · Telefonboken · 2 kontakter');
    await expect(grounds.getByText('Anna Lindqvist').first()).toBeVisible();
    // The other read is a fold of its own, folded, saying what the turn counted, and not read.
    const who = readFold(card, WHO);
    await expect(who).toHaveAttribute('aria-expanded', 'false');
    await expect(grounds.getByText('Omar Haddad')).toHaveCount(0);
    await expect(grounds.getByText('Kunde inte läsas')).toHaveCount(0);
    expect(made).toHaveLength(0);
    // Unfolded, it is read once as the person with its own input, its rows stand in it with the way to its own page.
    await who.click();
    await expect(who).toHaveAttribute('aria-expanded', 'true');
    await expect(grounds.getByText('Omar Haddad')).toBeVisible();
    expect(made).toEqual(['{}']);
    // Every row stands in the fold and the list has nothing to search or choose: no way to a page that shows no more.
    await expect(grounds.getByRole('link', { name: 'Öppna hela listan: Vem är på plats i dag?' })).toHaveCount(0);
    // Its name stays what it was while it is read: nothing is said of it again.
    await expect(who).toHaveAccessibleName(WHO);
    // Folding and unfolding again reads nothing more; folded, it counts in the view's own word.
    await who.click();
    const known = readFold(card, WHO_KNOWN);
    await expect(known).toHaveAttribute('aria-expanded', 'false');
    await expect(grounds.getByText('Omar Haddad')).toBeHidden();
    await known.click();
    await expect(grounds.getByText('Omar Haddad')).toBeVisible();
    expect(made).toHaveLength(1);
    await expect(page).toHaveURL('/');
    await expectNoAxeViolations(page);
  });

  test('two reads of one capability for two days are two folds told apart by their days, each reading its own day', async ({
    page,
    api,
  }) => {
    await serveDays(page, api);
    api.answerEvidence = [VIEW_EVIDENCE, ...DAY_EVIDENCE];
    const made = readsOf(page, DAYS);
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    const third = readFold(card, 'Frånvaro en dag · Personalsystemet · 3 nov. 2026 · 1 rad');
    const fourth = readFold(card, 'Frånvaro en dag · Personalsystemet · 4 nov. 2026 · 2 rader');
    await expect(third).toHaveAttribute('aria-expanded', 'false');
    await expect(fourth).toHaveAttribute('aria-expanded', 'false');
    // The phone book's view is one read of its capability, so its line says no day.
    await expect(fold(card)).toHaveAccessibleName('Sök i telefonboken · Telefonboken · 2 kontakter');
    expect(made).toHaveLength(0);
    // The fourth's fold reads the fourth, and its way to the whole read leads to that day's read.
    await fourth.click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(underlag(card).getByText('Sara Nyström')).toHaveCount(0);
    expect(made.map(body => JSON.parse(body))).toEqual([{ date: '2026-11-04' }]);
    await expect(
      underlag(card).getByRole('link', { name: 'Öppna hela listan: Frånvaro en dag', exact: true }),
    ).toHaveAttribute(
      'href',
      `/tools/${DAYS}?${new URLSearchParams({
        input: JSON.stringify({ date: '2026-11-04' }),
        title: 'Frånvaro en dag',
        from: '/',
      })}`,
    );
    // The other day is a read of the same view, so its word is known before that day is read.
    await expect(third).toHaveCount(0);
    await readFold(card, 'Frånvaro en dag · Personalsystemet · 3 nov. 2026 · 1 frånvarande').click();
    await expect(underlag(card).getByText('Sara Nyström')).toBeVisible();
    expect(made.map(body => JSON.parse(body))).toEqual([{ date: '2026-11-04' }, { date: '2026-11-03' }]);
    await expectNoAxeViolations(page);
  });

  test('a read that failed stays a row that says so beside the folds, with no count and nothing to open', async ({
    page,
    api,
  }) => {
    // The server keeps no input of a read that only failed, so there is nothing to read again from.
    api.answerEvidence = [VIEW_EVIDENCE, { capability: 'hr.whoIsOn', failed: true }];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    await expect(fold(card)).toHaveAttribute('aria-expanded', 'true');
    const failed = readRow(card, 'Vem är på plats i dag?');
    await expect(failed).toHaveCount(1);
    await expect(failed).toContainText('Personalsystemet');
    await expect(failed.getByText('Kunde inte läsas', { exact: true })).toBeVisible();
    await expect(failed).not.toContainText(/\d/);
    await expect(failed.getByRole('button')).toHaveCount(0);
    await expect(failed.getByRole('link')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a folded read opens and closes by keyboard where it stands, the focus stays on its trigger, and nothing else moves it', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    const who = readFold(card, WHO);
    await expect(who).toHaveAttribute('aria-expanded', 'false');
    // A folded read that stands under the answer takes nothing from the line, where the follow-up is asked.
    await expect(hemLine(page)).toBeFocused();
    await who.focus();
    await page.keyboard.press('Enter');
    await expect(who).toHaveAttribute('aria-expanded', 'true');
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(who).toBeFocused();
    await page.keyboard.press('Space');
    const known = readFold(card, WHO_KNOWN);
    await expect(known).toHaveAttribute('aria-expanded', 'false');
    await expect(underlag(card).getByText('Omar Haddad')).toBeHidden();
    await expect(known).toBeFocused();
    // Tab leaves the trigger for what follows it, and Shift+Tab returns to it.
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(known).toBeFocused();
    await expect(page).toHaveURL('/');
  });

  test('at 320 px the folds, one of them unfolded, two days of one read and a failed read reflow with nothing cut and no sideways scroll', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    await serveDays(page, api);
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE, ...DAY_EVIDENCE, { capability: 'calendar.today', failed: true }];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    const who = readFold(card, WHO);
    await who.click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(readFold(card, /4 nov\. 2026/)).toBeVisible();
    await expect(readRow(card, 'Dagens möten').getByText('Kunde inte läsas', { exact: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });

  /**
   * "Ändrat sedan svaret" (the product owner, 2026-12-21): a read drawn again under its answer that counts differently
   * now than the answer's own entry for it says so over its rows, with both counts and both times. The answer's words,
   * the fold's line and the rows stay as they are. The suite's clock stands still at 09:00 (`NOW`), so the read is made
   * at the minute the answer was written; each time is written as the transcript writes a message's time ("9:00").
   */
  const changedBadge = (card: Locator) => underlag(card).getByText('Ändrat sedan svaret', { exact: true });
  const changedLine = (card: Locator) => underlag(card).getByText(/^Lästes om /);
  /** The live regions the line stands in, itself included: the transcript's log alone, which says it with its rows. */
  const liveAround = (line: Locator) =>
    line.locator(
      'xpath=ancestor-or-self::*[@aria-live and @aria-live!="off" or @role="status" or @role="alert" or @role="log"]',
    );

  test('Ändrat sedan svaret: a read that counts differently now than the answer recorded says so over its rows, with both counts and both times', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [{ ...VIEW_EVIDENCE, rows: 3 }, WHO_EVIDENCE];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    const row = underlag(card).getByText('Anna Lindqvist').first();
    await expect(row).toBeVisible();
    await expect(changedBadge(card)).toBeVisible();
    await expect(changedLine(card)).toHaveText(
      'Lästes om kl. 9:00 och har 2 kontakter. När svaret skrevs kl. 9:00 var de 3.',
    );
    // Over the rows it explains, ordinary text in the log and in no live region of its own.
    expect((await box(changedBadge(card))).y).toBeLessThan((await box(row)).y);
    expect((await box(changedLine(card))).y).toBeLessThan((await box(row)).y);
    await expect(liveAround(changedLine(card))).toHaveCount(1);
    await expect(liveAround(changedLine(card))).toHaveAttribute('role', 'log');
    // Nothing else changes: the answer's words, the fold's line and the way to the whole list stand as they were.
    await expect(card.getByRole('log')).toContainText('Sök i telefonboken: 2 rader.');
    await expect(fold(card)).toHaveAccessibleName('Sök i telefonboken · Telefonboken · 2 kontakter');
    await expect(
      underlag(card).getByRole('link', { name: 'Öppna hela listan: Sök i telefonboken', exact: true }),
    ).toBeVisible();
    // The other read counts as the answer did once it is unfolded: the mark stands over the phone book's rows alone.
    await readFold(card, WHO).click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(changedBadge(card)).toHaveCount(1);
    await expect(page).toHaveURL('/');
    await expectNoAxeViolations(page);
  });

  test('Ändrat sedan svaret is not said where the counts are equal: an equal count proves nothing either way', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    await readFold(card, WHO).click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(changedBadge(card)).toHaveCount(0);
    await expect(changedLine(card)).toHaveCount(0);
  });

  test('Ändrat sedan svaret is not said where the answer’s count was of what the assistant may have, not of the person’s own read', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [{ ...VIEW_EVIDENCE, rows: 3, modelScope: true }];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    await expect(fold(card)).toHaveAccessibleName('Sök i telefonboken · Telefonboken · 2 kontakter');
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    await expect(changedBadge(card)).toHaveCount(0);
    await expect(changedLine(card)).toHaveCount(0);
  });

  test('Ändrat sedan svaret in a folded read stands over its rows once the person unfolds it, and the fold’s name stays what it was under the focus', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [VIEW_EVIDENCE, { ...WHO_EVIDENCE, rows: 3 }];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(card.getByRole('log')).not.toHaveAttribute('aria-busy', 'true');
    const named = 'Vem är på plats i dag? · Personalsystemet · 3 rader';
    const who = readFold(card, named);
    await expect(who).toHaveAttribute('aria-expanded', 'false');
    // Folded, nothing is read and nothing is said; the phone book's read counts as its answer did.
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    await expect(changedBadge(card)).toHaveCount(0);
    await who.focus();
    await page.keyboard.press('Enter');
    await expect(who).toHaveAttribute('aria-expanded', 'true');
    const row = underlag(card).getByText('Omar Haddad');
    await expect(row).toBeVisible();
    await expect(changedBadge(card)).toBeVisible();
    await expect(changedLine(card)).toHaveText(
      'Lästes om kl. 9:00 och har 2 schemalagda. När svaret skrevs kl. 9:00 var de 3.',
    );
    expect((await box(changedLine(card))).y).toBeLessThan((await box(row)).y);
    // The trigger keeps the focus and its name: the mark is in the fold, never in its line.
    await expect(who).toBeFocused();
    await expect(who).toHaveAccessibleName(named);
    await expect(page).toHaveURL('/');
  });

  test('at 320 px Ändrat sedan svaret over the open read and over an unfolded one reflows with nothing cut and no sideways scroll', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    api.answerEvidence = [
      { ...VIEW_EVIDENCE, rows: 3 },
      { ...WHO_EVIDENCE, rows: 3 },
    ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    await readFold(card, 'Vem är på plats i dag? · Personalsystemet · 3 rader').click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(changedBadge(card)).toHaveCount(2);
    for (const line of await changedLine(card).all()) await expect(line).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });

  test('a row that names a person by key says their name as the reader may see it, never the source’s own key; one the reader may not see is the neutral word, or the source’s own', async ({
    page,
    api,
  }) => {
    const PAYROLL = 'payroll.absences';
    api.views = [...api.views, { capability: PAYROLL, title: 'Frånvaro som nått lönesystemet', kind: 'table' }];
    await page.route(`**/api/cap/${PAYROLL}`, route =>
      route.fulfill({
        json: {
          output: {
            rows: [
              { ref: 'p:1', name: 'hr:emp:1003', person: 'maria.k' },
              { ref: 'p:2', name: 'hr:emp:1009', person: 'okand' },
              { ref: 'p:3', name: 'En kollega' },
            ],
          },
          source: 'Lönesystemet',
          view: {
            kind: 'table',
            capability: PAYROLL,
            connector: 'payroll',
            source: 'Lönesystemet',
            chip: false,
            title: 'name',
            ref: 'ref',
            subject: { entity: 'person', key: 'person' },
            people: { 'maria.k': 'maria' },
            fields: [{ key: 'name', label: 'Medarbetare' }],
          },
        },
      }),
    );
    api.answerEvidence = [VIEW_EVIDENCE, { capability: PAYROLL, input: {}, rows: 3 }];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await readFold(card, /^Frånvaro som nått lönesystemet/).click();
    const rows = underlag(card).getByRole('list', { name: 'Lönesystemet' }).getByRole('listitem');
    await expect(rows).toHaveText([/^Maria Källström/, /^Medarbetare/, /^En kollega/]);
    await expect(rows.first().getByRole('link', { name: 'Maria Källström', exact: true })).toHaveAttribute(
      'href',
      /^\/people\/maria/,
    );
    await expect(underlag(card)).not.toContainText('hr:emp:');
    // Only a key the view declares is ever asked about, and only one that is somebody to this reader.
    expect(api.entityNamesAsked).toEqual([[{ entity: 'person', key: 'maria' }]]);
  });

  test('Till följdfrågan stands near the top of a card with Underlag and moves the focus to the card’s own field; a short answer has none', async ({
    page,
    api,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vem är på plats?');
    const short = answerCard(page, 'Vem är på plats?');
    await expect(short.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    await expect(short.getByRole('button', { name: 'Till följdfrågan' })).toHaveCount(0);
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE];
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    const way = card.getByRole('button', { name: 'Till följdfrågan', exact: true });
    expect((await box(way)).y).toBeLessThan((await box(card.getByRole('log'))).y);
    await way.focus();
    await page.keyboard.press('Enter');
    await expect(hemLine(page)).toHaveCount(1);
    await expect(hemLine(page)).toBeFocused();
    await expect(hemLine(page)).toBeInViewport();
    await expect(page).toHaveURL('/');
  });

  for (const width of [390, 320])
    test(`at ${width} px the card’s buttons have a line of their own, a row’s values keep their labels, Till följdfrågan brings the field into the window and Skicka is named`, async ({
      page,
      api,
    }) => {
      await page.setViewportSize({ width, height: 640 });
      api.answerEvidence = [VIEW_EVIDENCE, { capability: 'hr.absenceSpan', input: {}, rows: 1 }];
      api.views = [...api.views, { capability: 'hr.absenceSpan', title: 'Frånvaro', kind: 'table' }];
      await page.route('**/api/cap/hr.absenceSpan', route =>
        route.fulfill({
          json: {
            output: { rows: [{ name: 'Omar Haddad', from: '2026-11-03', to: '2026-11-05', extent: 50 }] },
            source: 'Personalsystemet',
            view: {
              ...dayView,
              capability: 'hr.absenceSpan',
              fields: [
                { key: 'name', label: 'Namn' },
                { key: 'from', label: 'Från', format: 'date' },
                { key: 'to', label: 'Till', format: 'date' },
                { key: 'extent', label: 'Omfattning, procent', format: 'number' },
              ],
            },
          },
        }),
      );
      await open(page, '/');
      await askOnLine(page, QUESTION);
      const card = answerCard(page, QUESTION);
      await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
      await readFold(card, /^Frånvaro · /).click();
      for (const label of ['Från', 'Till', 'Omfattning, procent'])
        await expect(underlag(card).getByText(label, { exact: true })).toBeVisible();
      const title = await box(card.getByRole('heading', { level: 2 })),
        way = card.getByRole('button', { name: 'Till följdfrågan', exact: true });
      for (const control of [
        card.getByRole('link', { name: 'Öppna i Min AI' }),
        way,
        card.getByRole('button', { name: 'Stäng' }),
      ])
        expect((await box(control)).y).toBeGreaterThanOrEqual(title.y + title.height);
      await way.click();
      await expect(hemLine(page)).toBeFocused();
      await expect(hemLine(page)).toBeInViewport();
      const send = card.getByRole('button', { name: 'Skicka', exact: true });
      await expect(send).toHaveAccessibleName('Skicka');
      await expect(send).toBeInViewport();
      expect(await reflowProblems(page)).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
      await expectNoAxeViolations(page);
    });

  /** An answer resting on the phone book's view, which has changed since it was written. */
  const CHANGED = { ...VIEW_EVIDENCE, rows: 3 };
  const refresh = (card: Locator) => underlag(card).getByRole('button', { name: 'Uppdatera svaret', exact: true });

  test('Uppdatera svaret stands beside Ändrat sedan svaret alone; pressed, the same question is answered again as the newest exchange, the one before folded, once however often it is pressed', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [CHANGED, { ...WHO_EVIDENCE, rows: 2 }];
    api.refreshed = {
      body: 'Nu finns två kontakter.',
      meta: { evidence: [VIEW_EVIDENCE, WHO_EVIDENCE] } as NonNullable<Thread['messages'][number]['meta']>,
    };
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(changedBadge(card)).toBeVisible();
    await expect(refresh(card)).toHaveCount(1);
    // Opening a read never refreshes, and a read that counts as it did offers nothing.
    await readFold(card, WHO).click();
    await expect(underlag(card).getByText('Omar Haddad')).toBeVisible();
    await expect(refresh(card)).toHaveCount(1);
    expect(api.refreshes).toHaveLength(0);
    await expectNoAxeViolations(page);
    const release = api.holdAnswer();
    await refresh(card).focus();
    await refresh(card).evaluate((el: HTMLElement) => {
      el.click();
      el.click();
    });
    // On its way as any answer in the card: the answer before folded over it, the focus on the card's own field.
    const earlier = card.getByRole('button', { name: `${QUESTION} · Förra frågan`, exact: true });
    await expect(earlier).toHaveAttribute('aria-expanded', 'false');
    await expect(card.getByRole('log')).toHaveAttribute('aria-busy', 'true');
    await expect(hemLine(page)).toBeFocused();
    release();
    await expect(card.getByRole('log')).toContainText('Nu finns två kontakter.');
    await expect(card.getByRole('log')).not.toContainText('Ett utkast som');
    await expect(changedBadge(card)).toHaveCount(0);
    await expect(refresh(card)).toHaveCount(0);
    await expect(hemLine(page)).toBeFocused();
    expect(api.refreshes).toHaveLength(1);
    expect(api.refreshes[0]!.turn).toMatch(/^[A-Za-z0-9-]{8,64}$/);
    expect((await announcements(page)).filter(a => a.includes('Uppdaterar svaret'))).toHaveLength(1);
    // The earlier answer is what it was, in the fold and in the conversation.
    await earlier.click();
    await expect(card.getByText('Sök i telefonboken: 2 rader.', { exact: false })).toBeVisible();
    await expect(page).toHaveURL('/');
    await expectNoAxeViolations(page);
  });

  test('a refresh that fails says so where it was pressed, in the read the person had unfolded, and the earlier answer stands', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    api.answerEvidence = [VIEW_EVIDENCE, { ...WHO_EVIDENCE, rows: 3 }];
    api.refreshFails = 'Svaret kunde inte uppdateras. Det tidigare svaret står kvar. Försök igen om en stund.';
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    const who = readFold(card, /^Vem är på plats i dag\?/);
    await who.click();
    await refresh(card).click();
    await expect(underlag(card).getByText(api.refreshFails)).toBeVisible();
    await expect(who).toHaveAttribute('aria-expanded', 'true');
    await expect(who).toHaveAccessibleName('Vem är på plats i dag? · Personalsystemet · 3 schemalagda');
    await expect(card.getByRole('log')).toContainText('Sök i telefonboken: 2 rader.');
    await expect(card.getByRole('button', { name: /Förra frågan/ })).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // Pressed again it is tried again, and the message goes.
    api.refreshFails = null;
    await refresh(card).click();
    await expect(card.getByRole('log')).toContainText('Det uppdaterade svaret.');
    expect(api.refreshes).toHaveLength(2);
  });

  test('a refresh whose stream broke after it was written is drawn as written, and asked once', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [CHANGED];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(refresh(card)).toBeVisible();
    api.breakAfterWrite = true;
    await refresh(card).click();
    await expect(card.getByRole('log')).toContainText('Det uppdaterade svaret.');
    await expect(underlag(card).getByText(/kunde inte uppdateras/)).toHaveCount(0);
    expect(api.refreshes).toHaveLength(1);
  });

  test('two reads the person has opened say on a row that the other names the same person by key; a folded read is never read for it, and nobody unmarked is spoken of', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [
      { capability: 'timesheet.today', input: {}, rows: 3 },
      { capability: 'hr.absentToday', input: {}, rows: 2 },
    ];
    const absent = readsOf(page, 'hr.absentToday');
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    const shifts = card
      .getByRole('list', { name: 'Tidsystemet' })
      .or(card.getByRole('list', { name: /^Tid/ }))
      .first();
    await readFold(card, / · 3 rader$/).click();
    await expect(shifts.getByRole('listitem')).toHaveCount(3);
    await expect(underlag(card).getByText(/^Finns även i/)).toHaveCount(0);
    expect(absent).toHaveLength(0);
    await readFold(card, /^Frånvarande i dag/).click();
    const sara = shifts.getByRole('listitem').filter({ hasText: 'Sara Nyström' });
    await expect(sara.getByText('Finns även i ”Frånvarande i dag”', { exact: true })).toBeVisible();
    await expect(shifts.getByText(/^Finns även i/)).toHaveCount(1);
    const away = card.getByRole('list', { name: 'Personalsystemet' });
    await expect(away.getByText(/^Finns även i/)).toHaveCount(1);
    await expect(away.getByRole('listitem').filter({ hasText: 'Jonas Kask' })).not.toContainText('Finns även i');
    // None of it leaves the browser: a follow-up carries the words alone.
    await askOnLine(page, 'Och i morgon?');
    await expect.poll(() => api.asked.length).toBe(2);
    expect(JSON.stringify(api.asked[1])).not.toMatch(/Sara|sara|Finns även/);
    await expectNoAxeViolations(page);
  });

  test('a read with rows, one that holds nothing and one that could not be read are told apart without unfolding', async ({
    page,
    api,
  }) => {
    api.answerEvidence = [
      { capability: 'hr.whoIsOn', input: {}, rows: 2 },
      { capability: 'hr.absentToday', input: {}, rows: 0 },
      { capability: 'timesheet.today', failed: true },
    ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(readFold(card, WHO)).toHaveAttribute('aria-expanded', 'false');
    await expect(readFold(card, 'Frånvarande i dag · Personalsystemet · Inga rader')).toHaveAttribute(
      'aria-expanded',
      'false',
    );
    await expect(underlag(card).getByText('Kunde inte läsas', { exact: true })).toHaveCount(1);
    await expect(underlag(card)).not.toContainText(/träffar|källor/);
  });

  for (const kept of ['a read the turn could not make, kept with its input,', 'a fold the browser could not read'])
    test(`${kept} can be read again where it stands: a second failure says so and wipes nothing, and its rows come without a turn`, async ({
      page,
      api,
    }) => {
      const turnFailed = kept.startsWith('a read');
      // The contract allows an input beside `failed`; the server keeps none today.
      api.answerEvidence = [
        VIEW_EVIDENCE,
        { capability: 'hr.absentToday', input: {}, ...(turnFailed ? { failed: true as const } : { rows: 2 }) },
      ];
      api.refusedReads.set('hr.absentToday', 'Personalsystemet svarar inte.');
      await open(page, '/');
      await askOnLine(page, QUESTION);
      const card = answerCard(page, QUESTION);
      if (!turnFailed) await readFold(card, /^Frånvarande i dag/).click();
      const again = underlag(card).getByRole('button', { name: 'Läs igen: Frånvarande i dag', exact: true });
      const failed = underlag(card).getByText('Kunde inte läsas', { exact: true });
      await expect(failed).toBeVisible();
      await again.focus();
      await page.keyboard.press('Enter');
      await expect
        .poll(async () => (await announcements(page)).filter(a => a.includes('kunde inte läsas den här gången heller')))
        .toHaveLength(1);
      await expect(failed).toBeVisible();
      await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
      await expect(again).toBeFocused();
      api.refusedReads.delete('hr.absentToday');
      await page.keyboard.press('Enter');
      await expect(underlag(card).getByText('Jonas Kask')).toBeVisible();
      await expect(failed).toHaveCount(0);
      await expect(again).toBeFocused();
      expect(api.asked).toHaveLength(1);
      expect(api.refreshes).toHaveLength(0);
      await expectNoAxeViolations(page);
    });

  for (const size of [desktop, narrow])
    test(`the budget is one group of three key figures at ${size.width} px, with no rows counted and no change claimed`, async ({
      page,
      api,
    }) => {
      await page.setViewportSize(size);
      api.answerEvidence = [{ capability: 'finance.metrics', input: {} }];
      await open(page, '/');
      await askOnLine(page, QUESTION);
      const card = answerCard(page, QUESTION);
      const budget = readFold(card, 'Budget i siffror · Ekonomisystemet');
      await budget.click();
      const entry = underlag(card).getByRole('listitem').filter({ hasText: 'Budget i siffror' });
      for (const words of ['Budget', 'Prognos', 'Avvikelse'])
        await expect(entry.getByText(words, { exact: true })).toHaveCount(1);
      await expect(entry.getByText(/över budget \(1,9 %\)/)).toBeVisible();
      // What the three are about is said once, under them.
      await expect(entry.getByText(/Kostnadsställe KS-4410, helår 2026/)).toHaveCount(1);
      await expect(entry.getByRole('table')).toHaveCount(0);
      await expect(entry).not.toContainText(/\brad(er)?\b/);
      await expect(entry.getByRole('link', { name: /^Öppna/ })).toHaveCount(0);
      await expect(changedBadge(card)).toHaveCount(0);
      await expect(refresh(card)).toHaveCount(0);
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });

  test('the conversation’s page draws the same Underlag as the card, and each read is made once', async ({
    page,
    api,
  }) => {
    api.answerReads = [VIEW_READ, { capability: 'hr.whoIsOn', rows: 2 }, FAILED_READ];
    api.answerEvidence = [VIEW_EVIDENCE, WHO_EVIDENCE, FAILED_READ];
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    await expect(underlag(card).getByText('Anna Lindqvist').first()).toBeVisible();
    /** Each entry of the list as its first line says it. */
    const linesOf = (grounds: Locator) =>
      grounds
        .getByRole('list')
        .first()
        .evaluate(list =>
          [...list.children].map(item => (item.querySelector('button') ?? item).textContent?.replace(/\s+/g, ' ')),
        );
    const onStart = await linesOf(underlag(card));
    expect(onStart).toHaveLength(3);
    const made = readsOf(page, 'phonebook.directory');
    await card.getByRole('link', { name: 'Öppna i Min AI' }).click();
    const grounds = page.getByRole('log').getByRole('group', { name: 'Underlag', exact: true });
    await expect(grounds.getByText('Anna Lindqvist').first()).toBeVisible();
    expect(await linesOf(grounds)).toEqual(onStart);
    expect(made.length).toBeLessThanOrEqual(1);
    await expect(page.getByRole('log').getByRole('link', { name: 'Visa allt' })).toHaveCount(0);
    await expect(page.getByRole('log').getByText(/^Läste |verktygsanrop/)).toHaveCount(0);
  });

  test('a folded read counts in its view’s own word once that is known: on Start, on the conversation’s page and in the refreshed answer, with no read made for it', async ({
    page,
    api,
  }) => {
    const rests = [
      { ...VIEW_EVIDENCE, rows: 3 },
      { capability: 'timesheet.today', input: {}, rows: 3 },
      { capability: 'hr.absentToday', input: {}, rows: 2 },
    ];
    api.answerEvidence = rests;
    const shifts = readsOf(page, 'timesheet.today');
    const absent = readsOf(page, 'hr.absentToday');
    await open(page, '/');
    await askOnLine(page, QUESTION);
    const card = answerCard(page, QUESTION);
    // Not read yet, so its word is not known; it is learnt when read, and said once the fold is closed again.
    const unread = readFold(card, / · 3 rader$/);
    await expect(unread).toHaveAttribute('aria-expanded', 'false');
    await unread.click();
    await expect(underlag(card).getByText('Sara Nyström').first()).toBeVisible();
    await expect(unread).toHaveAttribute('aria-expanded', 'true');
    await unread.click();
    await expect(readFold(card, / · 3 pass$/)).toHaveAttribute('aria-expanded', 'false');
    await expect(readFold(card, / · 3 pass$/)).toBeFocused();
    // The conversation's page draws the same read folded, in the same word.
    await card.getByRole('link', { name: 'Öppna i Min AI' }).click();
    const grounds = page.getByRole('log').getByRole('group', { name: 'Underlag', exact: true });
    await expect(grounds.getByRole('button', { name: / · 3 pass$/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(grounds.getByRole('button', { name: /^Frånvarande i dag .* 2 rader$/ })).toHaveCount(1);
    // So does the answer that comes when it is refreshed.
    await grounds.getByRole('button', { name: 'Uppdatera svaret', exact: true }).click();
    await expect(grounds).toHaveCount(2);
    await expect(grounds.nth(1).getByRole('button', { name: / · 3 pass$/ })).toHaveAttribute('aria-expanded', 'false');
    await expect(grounds.nth(0).getByRole('button', { name: / · 3 pass$/ })).toHaveCount(1);
    expect(shifts).toHaveLength(1);
    expect(absent).toHaveLength(0);
    await expectNoAxeViolations(page);
  });

  test('a proposal answer’s week is drawn whole in the card, its days under the card’s heading, with no row that leads to the conversation for it', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await askOnLine(page, 'Vilka samtal har du ritat in?');
    const card = answerCard(page, 'Vilka samtal har du ritat in?');
    const week = card.getByRole('group', { name: 'Vecka 46 med förslagen' });
    await expect(week).toBeVisible();
    await expect(week.getByText('Utvecklingssamtal').first()).toBeVisible();
    await expect(card.getByRole('link', { name: 'Visa i samtalet' })).toHaveCount(0);
    // The card's question is its h2, so a day of the week under the answer is an h3.
    const levels = await week
      .locator('h1, h2, h3, h4, h5, h6, [role="heading"]')
      .evaluateAll(list => list.map(el => Number(el.getAttribute('aria-level') ?? el.tagName.slice(1))));
    expect(levels.length).toBeGreaterThan(0);
    expect(new Set(levels)).toEqual(new Set([3]));
    await expectNoAxeViolations(page);
  });
});

/**
 * Läget on Hem (D126, the product owner 2026-11-14): one row of at most four tiles, the worst status first, every tile
 * the same shape and a link to its figure's page; a figure with nothing to show is not drawn here, and the unit's page,
 * where every figure is, is "Visa alla (N)" when there are more.
 */
test.describe('Läget on Hem', () => {
  test.use({ viewport: desktop });
  const tile = (page: Page, name: string) => lage(page).getByRole('link', { name, exact: true });
  const TILES = [
    'Öppna tillbud 3, Behöver dig',
    'Sjukfrånvaro 4,2 %, Bevaka',
    'Utvecklingssamtal hållna 1 av 4',
    'Förbrukat av ramen 98 %, Lugnt',
  ];

  test('four tiles in one row, the worst first, each a link to its figure’s page; the empty figure is left out and Visa alla counts it', async ({
    page,
    api: _,
  }) => {
    await new Units().route(page);
    await open(page, '/');
    const block = lage(page);
    await expect(heading(page, 2, `Läget på ${user.unitLabel}`)).toBeVisible();
    // The heading is plain text; the way to the unit's page, where every figure is, ends the heading's line.
    await expect(block.getByRole('heading').getByRole('link')).toHaveCount(0);
    const all = block.getByRole('link', { name: 'Visa alla (5)', exact: true });
    await expect(all).toHaveAttribute('href', `/units/${user.unitId}?from=%2F`);
    await expect(block.getByRole('link', { name: 'Öppna dialogstödet' })).toHaveCount(0);
    // The sentence figure ("Inget nytt sedan i går.") is the unit page's, not Hem's.
    await expect(block.getByText('Inget nytt sedan i går.')).toHaveCount(0);
    const boxes = [];
    for (const name of TILES) boxes.push(await box(tile(page, name)));
    for (const [i, b] of boxes.entries()) {
      expect(Math.abs(b.y - boxes[0]!.y), TILES[i]).toBeLessThan(2);
      if (i > 0) expect(b.x, TILES[i]).toBeGreaterThan(boxes[i - 1]!.x);
    }
    // One shape: no bar; the status stands in words under the value.
    await expect(block.getByRole('progressbar')).toHaveCount(0);
    await expect(tile(page, TILES[1]!)).toHaveAttribute(
      'href',
      '/tools/hr.absenceOverview?title=Fr%C3%A5nvaro+per+person&from=%2F',
    );
    await expect(tile(page, TILES[3]!)).toHaveAttribute(
      'href',
      '/tools/finance.budget?title=Budget+mot+prognos&from=%2F',
    );
    await expectNoAxeViolations(page);
    await all.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(new RegExp(`/units/${user.unitId}\\?from=%2F$`));
    await expect(heading(page, 1, ENTITY_UNIT.label)).toBeVisible();
  });

  test('a figure stays visible without a link when its detail view is unavailable', async ({ page, api }) => {
    api.views = api.views.filter(view => view.capability !== 'incidents.deviations');
    api.menu = api.menu.filter(entry => entry.capability !== 'incidents.deviations');
    await open(page, '/');
    const block = lage(page);
    await expect(block.getByRole('group', { name: /Öppna tillbud 3.*Ingen tillgänglig detaljvy/ })).toBeVisible();
    await expect(block.getByRole('link', { name: /Öppna tillbud/ })).toHaveCount(0);
  });

  test('all figures shown: the link reads Enhetens sida', async ({ page, api }) => {
    api.areas = api.areas.filter(a => a.id !== 'viktigt-nu');
    await open(page, '/');
    await expect(lage(page).getByRole('link', { name: 'Enhetens sida', exact: true })).toHaveAttribute(
      'href',
      `/units/${user.unitId}?from=%2F`,
    );
  });

  test('an employee has no Läget on Hem', async ({ page, api }) => {
    api.employee = true;
    await open(page, '/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
    await expect(page.getByRole('heading', { name: /^Läget på/ })).toHaveCount(0);
  });
});

/**
 * D116, D126: a figure's view is its own page, a table and one thing alike; Back returns to Hem with the focus on the
 * tile that opened it.
 */
test.describe('Läget leads to a figure’s page', () => {
  test.use({ viewport: desktop });
  const talks = {
    kind: 'table' as const,
    capability: 'talks.talks',
    connector: 'talks',
    source: 'Utvecklingssamtal',
    chip: false,
    title: 'name',
    noun: { one: 'person', other: 'personer' },
    fields: [
      { key: 'name', label: 'Namn' },
      { key: 'state', label: 'Samtal', format: 'status' as const, tones: { Saknas: 'warn' as const } },
      { key: 'at', label: 'När' },
    ],
  };
  const rows = [
    { name: 'Anna Lindqvist', state: 'Bokat', at: 'mån 16 nov' },
    { name: 'Karin Lindqvist', state: 'Saknas' },
  ];
  const serve = (page: Page) =>
    page.route('**/api/cap/talks.talks*', route =>
      route.fulfill({ json: { source: 'Utvecklingssamtal', view: talks, output: { rows } } }),
    );
  const tileOf = (page: Page) => lage(page).getByRole('link', { name: 'Utvecklingssamtal hållna 1 av 4', exact: true });
  const PAGE = '/tools/talks.talks?title=Utvecklingssamtal&from=%2F';

  test('a tile whose view is a table leads to the view’s page, which names Hem as its way back; Back returns to Hem with the focus on the tile', async ({
    page,
    api: _,
  }) => {
    await serve(page);
    await open(page, '/');
    const tile = tileOf(page);
    await expect(tile).toHaveAttribute('href', PAGE);
    await tile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(PAGE);
    const main = page.getByRole('main');
    await expect(heading(page, 1, 'Utvecklingssamtal')).toBeFocused();
    await expect(main.getByRole('columnheader')).toHaveText(['Namn', 'Samtal', 'När']);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page.getByRole('complementary')).toHaveCount(0);
    // The way back names Hem, and the pages' row stands on the place it came from.
    await expect(main.getByRole('link', { name: 'Hem', exact: true })).toHaveAttribute('href', '/');
    await expect(rail(page).locator('a[aria-current="page"]')).toHaveText('Start');
    await expectNoAxeViolations(page);
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(tileOf(page)).toBeFocused();
    // A tile is pressed where its text is drawn: ClickableCard lays it over the card's own link.
    await lage(page).getByText('1 av 4', { exact: true }).click();
    await expect(page).toHaveURL(PAGE);
    await page.getByRole('main').getByRole('link', { name: 'Hem', exact: true }).click();
    await expect(page).toHaveURL('/');
    await expect(tileOf(page)).toBeFocused();
  });

  test('a tile whose view is one thing leads to its page too, never beside Hem', async ({ page, api: _ }) => {
    await open(page, '/');
    const tile = lage(page).getByRole('link', { name: 'Förbrukat av ramen 98 %, Lugnt', exact: true });
    await tile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/tools/finance.budget?title=Budget+mot+prognos&from=%2F');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the view’s page reached from a tile reflows at 320 px with no axe violations', async ({ page, api: _ }) => {
    await page.setViewportSize(narrow);
    await serve(page);
    await open(page, '/');
    await tileOf(page).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(PAGE);
    const main = page.getByRole('main');
    await expect(heading(page, 1, 'Utvecklingssamtal')).toBeVisible();
    // At 320 px the table is its list.
    await expect(main.getByRole('table')).toHaveCount(0);
    await expect(main.getByRole('listitem').filter({ hasText: 'Karin Lindqvist' })).toContainText('Saknas');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

test.describe('Hem, narrow', () => {
  test('at 320 px nothing reflows past the edge or is cut, and a row’s whole line is drawn', async ({ page, api }) => {
    everything(api);
    // The longest line a row has: the system, the reason and a reminder that waits to be scheduled.
    api.threads.find(t => t.id === 'ledighet')!.timers = [
      { kind: 'reminder', dueAt: '2026-11-05T10:00:00.000Z', state: 'queued' },
    ];
    await page.setViewportSize(narrow);
    await open(page, '/');
    await expect(callout(page)).toBeVisible();
    await expect(news(page)).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    // `reflowProblems` sees what is cut sideways, not what a line clamp cuts downwards: every row under Behöver dig
    // draws its whole line, the system first, the one with the queued reminder too, none of it behind an ellipsis.
    const lines = await workRowLines(needs(page).locator('[id^="work-"]'));
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(l => l.text)).toContainEqual(
      expect.stringMatching(/Ansökan väntar på beslut · påminnelsen väntar på schemaläggning$/),
    );
    for (const line of lines) expect(line, line.text).toMatchObject({ cut: false });
  });
});

/** D135: the session person holds two units, the school and a second one, and the leave request is about the second. */
const HAGA = { unitId: 'unit-haga', unitLabel: 'Hagaskolan', role: 'manager' as const };
function twoUnits(api: MockApi) {
  api.assignments = [{ unitId: user.unitId, unitLabel: user.unitLabel, role: 'manager' }, HAGA];
  api.threads = api.threads.map(t =>
    t.id === 'ledighet' ? { ...t, subjects: [{ entity: 'unit' as const, key: HAGA.unitId }] } : t,
  );
}
test.describe('Hem for a person with several units (D135)', () => {
  test('the line under the greeting names both units, and the row whose item is about one of them names it after its system', async ({
    page,
    api,
  }) => {
    twoUnits(api);
    await open(page, '/');
    await expect(page.getByRole('main').getByText(`${user.unitLabel} och ${HAGA.unitLabel}`)).toBeVisible();
    const ledighet = needs(page).locator('#work-ledighet');
    await expect(ledighet).toContainText(`Personalsystemet · ${HAGA.unitLabel} · `);
    // Only the item about a unit says one; the others are as they were.
    await expect(needs(page).locator('#work-fakturor')).not.toContainText(HAGA.unitLabel);
    await expect(needs(page).locator('#work-fakturor')).not.toContainText(user.unitLabel);
    await expectNoAxeViolations(page);
  });
  test('a person with one unit sees no unit on a row, even on an item that names one', async ({ page, api }) => {
    twoUnits(api);
    api.assignments = undefined;
    await open(page, '/');
    await expect(needs(page).locator('#work-ledighet')).not.toContainText(HAGA.unitLabel);
  });
  test('at 320 px the row with its unit reflows and draws its whole line', async ({ page, api }) => {
    twoUnits(api);
    await page.setViewportSize(narrow);
    await open(page, '/');
    expect(await reflowProblems(page)).toEqual([]);
    const lines = await workRowLines(needs(page).locator('#work-ledighet'));
    expect(lines.map(l => l.text)).toContainEqual(expect.stringContaining(HAGA.unitLabel));
    for (const line of lines) expect(line, line.text).toMatchObject({ cut: false });
  });
});

test.describe('Hem on a phone', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  test('the line under the greeting, the blocks one under the other, and a finger reaches the callout’s buttons and a news row', async ({
    page,
    api,
  }) => {
    everything(api);
    await open(page, '/');
    const h = await box(heading(page, 1, GREETING)),
      b = await box(hemLine(page)),
      n = await box(needs(page)),
      d = await box(today(page)),
      w = await box(news(page));
    // As the board's phone draws it: the line in the page under the greeting, not docked at the foot.
    expect(b.y).toBeGreaterThan(h.y + h.height);
    expect(n.y).toBeGreaterThan(b.y + b.height);
    expect(Math.abs(d.x - n.x)).toBeLessThan(2);
    expect(d.y).toBeGreaterThan(n.y + n.height);
    expect(Math.abs(w.x - n.x)).toBeLessThan(2);
    expect(w.y).toBeGreaterThan(d.y + d.height);
    const read = callout(page).getByRole('link', { name: 'Läs', exact: true });
    expect((await read.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    const row = news(page).getByRole('listitem').first();
    expect((await row.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await expectNoAxeViolations(page);
  });
});

/**
 * A system that does not answer is said where its content is missing (D116, amended 2026-11-12), never as a banner at
 * the top of the page: "I dag" stays and says that the calendar does not answer, with Försök igen; the first time in a
 * session it is said aloud once. A person with no calendar is told so in "I dag", with who connects one, and no warning.
 */
test.describe('I dag when the calendar does not answer, and for a person with no calendar', () => {
  test.use({ viewport: desktop });
  const day = today;
  const said = async (page: Page, words: string) =>
    (await announcements(page)).filter(text => text.includes(words)).length;

  test('I dag stays and says that the calendar does not answer, with Försök igen, which reads the day again; it is said once, and nothing tops the page', async ({
    page,
    api,
  }) => {
    api.calendar = 'silent';
    await open(page, '/');
    await expect(day(page).getByRole('heading', { name: 'I dag' })).toBeVisible();
    await expect(day(page).getByText('Kalendern svarar inte', { exact: true })).toBeVisible();
    // Said in the block where the day would be, and nowhere else: no banner above the page.
    expect(await silentSaidIn(page)).toEqual(['I dag']);
    await expect.poll(() => said(page, 'Kalendern svarar inte')).toBe(1);
    await expectNoAxeViolations(page);
    // To Att göra and back by the pages' row: the session has said it once, so it is not said again.
    await rail(page)
      .getByRole('link', { name: /^Att göra/ })
      .click();
    await expect(page).toHaveURL('/todo');
    await rail(page).getByRole('link', { name: 'Start', exact: true }).click();
    await expect(day(page).getByText('Kalendern svarar inte', { exact: true })).toBeVisible();
    expect(await said(page, 'Kalendern svarar inte')).toBe(1);
    // The calendar answers again: Försök igen reads the day, and the meetings stand where the sentence was.
    api.calendar = 'ok';
    await day(page).getByRole('button', { name: 'Försök igen' }).click();
    await expect(day(page).getByText('Rektorsmöte')).toBeVisible();
    await expect(day(page).getByText('Kalendern svarar inte', { exact: true })).toHaveCount(0);
    await expect(day(page).getByRole('link', { name: 'Kalender', exact: true })).toBeVisible();
  });

  test('when the calendar has not answered since a known time it says since when, and once aloud', async ({
    page,
    api,
  }) => {
    api.calendar = 'silent';
    api.sources = [
      { connector: 'calendar', state: 'idle', lastSuccess: '2026-11-04T05:00:00.000Z', error: 'unavailable' },
    ];
    await open(page, '/');
    await expect(day(page).getByText('Kalendern svarar inte sedan 06:00', { exact: true })).toBeVisible();
    // One system, said once, whether the cards' statuses or the day's own read noticed it first.
    await expect.poll(() => said(page, 'Kalendern svarar inte')).toBe(1);
    await expectNoAxeViolations(page);
  });

  test('a person whose calendar is not switched on for them: I dag says so and who connects one, with no warning, and the pages have no Kalender', async ({
    page,
    api,
  }) => {
    api.calendar = 'hidden';
    await open(page, '/');
    await expect(day(page).getByText('Ingen kalender är kopplad till dig.', { exact: true })).toBeVisible();
    await expect(
      day(page).getByText('En administratör kopplar kalendern under Anslutna system.', { exact: true }),
    ).toBeVisible();
    await expect(day(page).getByRole('button', { name: 'Försök igen' })).toHaveCount(0);
    await expect(day(page).getByRole('link', { name: 'Kalender', exact: true })).toHaveCount(0);
    expect(await silentSaidIn(page)).toEqual([]);
    expect(await said(page, 'svarar inte')).toBe(0);
    await expect(rail(page).getByRole('link', { name: 'Kalender', exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('an account with no calendar bound: I dag says so and who binds one, and the pages keep Kalender', async ({
    page,
    api,
  }) => {
    api.calendar = 'unbound';
    await open(page, '/');
    await expect(day(page).getByText('Ingen kalender är kopplad till dig.', { exact: true })).toBeVisible();
    await expect(day(page).getByText('En administratör kopplar ditt kalenderkonto.', { exact: true })).toBeVisible();
    expect(await silentSaidIn(page)).toEqual([]);
    expect(await said(page, 'svarar inte')).toBe(0);
    await expect(rail(page).getByRole('link', { name: 'Kalender', exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('a silent calendar and no calendar reflow at 320 px', async ({ page, api }) => {
    await page.setViewportSize(narrow);
    for (const state of ['silent', 'hidden'] as const) {
      api.calendar = state;
      await open(page, '/');
      await expect(day(page).getByRole('heading', { name: 'I dag' })).toBeVisible();
      expect(await reflowProblems(page, day(page)), state).toEqual([]);
    }
  });
});

test.describe('a row whose next press is the decision itself runs it from the row (D142, D70 item 1)', () => {
  test.use({ viewport: desktop });

  test('the button says the action, the title is the link to the item’s page, and one press writes and is said', async ({
    page,
    api,
  }) => {
    // The reference connector's ready-to-send action has its input and asks the person to choose no rows.
    const task: Thread = {
      ...api.threads.find(t => t.id === 'rutin')!,
      id: 'reference',
      topic: 'reference:item:1',
      title: 'Hantera testposten',
      connector: 'reference',
      area: 'reference',
      deadline: '2026-11-04',
      items: [],
      trigger: { source: 'Testkälla', reason: 'Testkällan har en öppen post.', at: NOW },
      actions: [
        {
          id: 'complete',
          label: 'Markera klar',
          capability: 'reference.complete',
          kind: 'execute',
          role: 'primary',
          input: { ref: 'reference:item:1', revision: 1 },
        },
      ],
    };
    api.threads = [task, ...api.threads];
    await open(page, '/');
    const row = needs(page).locator('#work-reference');
    // The button is not a link to the page here, so the item's name is (D142 item 7).
    await expect(row.getByRole('link', { name: 'Hantera testposten' })).toHaveAttribute(
      'href',
      '/items/reference?from=%2F',
    );
    await expect(row.getByRole('link', { name: /^Öppna/ })).toHaveCount(0);
    await expectNoAxeViolations(page);
    const complete = row.getByRole('button', { name: 'Markera klar: Hantera testposten' });
    await complete.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.acted.map(a => [a.threadId, a.body.actionId])).toEqual([['reference', 'complete']]);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(toasts(page).getByText(/^Bekräftat i testkällan\. Ärendet ligger under Klart\./)).toBeVisible();
  });
});

test.describe('the way back from Kalender (D126 rule 7)', () => {
  test.use({ viewport: desktop });
  /** Kalender reached without a link, as a search hit or a button leads there: the address changes, nothing is pressed. */
  const reachKalender = (page: Page) =>
    page.evaluate(() => {
      history.pushState(history.state, '', '/calendar');
      dispatchEvent(new PopStateEvent('popstate', { state: history.state }));
    });

  test('I dag’s Kalender, then Back: the focus is on the link pressed, not on the pages’ Kalender ahead of it; the pages’ own is given back as well', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const ours = today(page).getByRole('link', { name: 'Kalender', exact: true });
    const pages = rail(page).getByRole('link', { name: 'Kalender', exact: true });
    await expect(pages).toBeVisible();
    await ours.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/calendar');
    await expect(heading(page, 1, 'Vecka 45')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(ours).toBeFocused();
    await expect(pages).not.toBeFocused();
    // The pages' Kalender pressed: it has the focus back.
    await pages.click();
    await expect(heading(page, 1, 'Vecka 45')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(pages).toBeFocused();
  });

  test('Kalender reached without a link: Back gives the focus to a link to it in the page’s own content, never to the pages’ Kalender', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const ours = today(page).getByRole('link', { name: 'Kalender', exact: true });
    await expect(ours).toBeVisible();
    await reachKalender(page);
    await expect(heading(page, 1, 'Vecka 45')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/');
    await expect(ours).toBeFocused();
    // Att göra has no link to Kalender but the pages': the focus is left to the page.
    await open(page, '/todo');
    await expect(heading(page, 1, 'Att göra')).toBeVisible();
    await reachKalender(page);
    await expect(heading(page, 1, 'Vecka 45')).toBeVisible();
    await page.goBack();
    await expect(heading(page, 1, 'Att göra')).toBeVisible();
    await page.waitForTimeout(600);
    await expect(rail(page).getByRole('link', { name: 'Kalender', exact: true })).not.toBeFocused();
  });
});

/** The cells of the first grid in `scope`, in their order: where each thing of a section stands. */
const cellsOf = (scope: Locator) =>
  scope.evaluate(el => {
    const grid = [...el.querySelectorAll('*')].find(e => getComputedStyle(e).display === 'grid')!;
    return [...grid.children].map(c => c.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y, width: r.width }));
  });

test.describe('Mina verktyg on Start (boards 11 and 12)', () => {
  test.use({ viewport: desktop });
  const mine = (page: Page) => page.getByRole('region', { name: 'Mina verktyg', exact: true });
  const starsIn = (scope: Locator) => scope.getByRole('button', { name: /Mina verktyg$/ });
  /** The managers' entrance, with five of its things starred in this order, and one star whose thing is gone. */
  const starred = (api: MockApi) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.star(
      'chef',
      'view:phonebook.directory',
      `action:${ORDER.capability}`,
      'view:hr.gone',
      'assistant:kunskap:hr',
      'figure:qlik/sick-leave',
      'link:https://kompetens.example.se/ny-som-chef',
    );
    return entrances;
  };

  test('first in Start’s column: its heading and Alla verktyg, then the starred things as their entrance draws them, each with its star pressed', async ({
    page,
    api,
  }) => {
    const entrances = starred(api);
    await open(page, '/');
    const section = mine(page);
    await expect(section).toBeVisible();
    // Under the line to ask, over everything Start had (board 11).
    const [line, own, work] = [await box(hemLine(page)), await box(section), await box(needs(page))];
    expect(own.y).toBeGreaterThan(line.y + line.height);
    expect(work.y).toBeGreaterThan(own.y + own.height);
    const headings = await headingsOf(page);
    expect(headings[1]).toEqual({ level: 2, text: 'Mina verktyg' });
    await expect(section.getByRole('link', { name: 'Alla verktyg' })).toHaveAttribute('href', '/tools');
    // In the order starred; the star whose thing is no longer placed is not drawn.
    const names = await starsIn(section).evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    expect(names).toEqual([
      'Ta bort Telefonbok från Mina verktyg',
      `Ta bort ${ORDER.title} från Mina verktyg`,
      'Ta bort HR-assistenten från Mina verktyg',
      'Ta bort Sjukfrånvaro från Mina verktyg',
      'Ta bort Ny som chef från Mina verktyg',
    ]);
    for (const s of await starsIn(section).all()) await expect(s).toHaveAttribute('aria-pressed', 'true');
    // Each card leads where it leads on the entrance, with Start as the way back.
    await expect(section.getByRole('link', { name: 'Telefonbok', exact: true })).toHaveAttribute(
      'href',
      '/tools/phonebook.directory?title=Telefonbok&from=%2F',
    );
    await expect(section.getByText('Vy · Telefonboken')).toBeVisible();
    await expect(section.getByRole('button', { name: ORDER.title, exact: true })).toBeVisible();
    await expect(section.getByRole('button', { name: 'HR-assistenten', exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Ny som chef (öppnas i ny flik)' })).toHaveAttribute(
      'target',
      '_blank',
    );
    // A figure reads its value through its entrance, as the entrance's page does.
    await expect(section.getByRole('link', { name: 'Sjukfrånvaro 6,2 %, Bevaka' })).toBeVisible();
    expect(entrances.reads).toContain('/entrances/chef/figures/sjukfranvaro');
    // Tab reaches a card, then its star.
    await section.getByRole('link', { name: 'Telefonbok', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' })).toBeFocused();
    await expectNoAxeViolations(page);
  });

  test('a star taken away on Start leaves its card where it is, unstarred, with the focus on its star; pressed again it is starred; a read meanwhile changes nothing drawn', async ({
    page,
    api,
  }) => {
    const entrances = starred(api);
    await open(page, '/');
    const section = mine(page);
    const card = section.getByRole('link', { name: 'Telefonbok', exact: true });
    const before = await box(card);
    const others = await box(section.getByRole('button', { name: ORDER.title, exact: true }));
    await section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' }).focus();
    await page.keyboard.press('Enter');
    // The card stays in its place, its star unpressed and named for what a press does now, and keeps the focus.
    const unstarred = section.getByRole('button', { name: 'Lägg till Telefonbok i Mina verktyg' });
    await expect(unstarred).toHaveAttribute('aria-pressed', 'false');
    await expect(unstarred).toBeFocused();
    expect(await box(card)).toEqual(before);
    expect(await box(section.getByRole('button', { name: ORDER.title, exact: true }))).toEqual(others);
    await expect(card).toHaveAttribute('href', '/tools/phonebook.directory?title=Telefonbok&from=%2F');
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Borttagen från Mina verktyg'));
    await expect.poll(() => entrances.stars.map(s => s.ref)).not.toContain('view:phonebook.directory');
    // Read again while the person stays (a change notice): nothing drawn changes.
    const reads = entrances.favouritesReads;
    await api.entrancesChanged();
    await expect.poll(() => entrances.favouritesReads).toBeGreaterThan(reads);
    await page.waitForTimeout(300);
    expect(await box(card)).toEqual(before);
    await expect(unstarred).toHaveAttribute('aria-pressed', 'false');
    await expectNoAxeViolations(page);
    // Pressed again: starred, said, and the server saw the star taken away and given back.
    await page.keyboard.press('Enter');
    const again = section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' });
    await expect(again).toHaveAttribute('aria-pressed', 'true');
    await expect(again).toBeFocused();
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Tillagd i Mina verktyg'));
    await expect
      .poll(() => entrances.starWrites.map(w => [w.ref, w.starred]))
      .toEqual([
        ['view:phonebook.directory', false],
        ['view:phonebook.directory', true],
      ]);
    expect(await box(card)).toEqual(before);
    // A refusal of a star given back is said in its card, and the star stays unpressed.
    await section.getByRole('button', { name: 'Ta bort HR-assistenten från Mina verktyg' }).click();
    entrances.starRefusal = { status: 400, error: 'Du kan ha högst 24 saker i Mina verktyg.' };
    await section.getByRole('button', { name: 'Lägg till HR-assistenten i Mina verktyg' }).click();
    await expect(
      section.getByRole('alert').filter({ hasText: 'Du kan ha högst 24 saker i Mina verktyg.' }),
    ).toBeVisible();
    await expect(section.getByRole('button', { name: 'Lägg till HR-assistenten i Mina verktyg' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
    // The entrance's page says the same stars.
    await open(page, '/entrances/chef');
    const entrance = page.getByRole('main');
    await expect(entrance.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await expect(entrance.getByRole('button', { name: 'Lägg till HR-assistenten i Mina verktyg' })).toHaveAttribute(
      'aria-pressed',
      'false',
    );
  });

  test('a card whose star was taken away is gone the next time Start is drawn: after another page, and after a reload', async ({
    page,
    api,
  }) => {
    starred(api);
    await open(page, '/');
    const section = mine(page);
    await section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' }).click();
    await expect(section.getByRole('button', { name: 'Lägg till Telefonbok i Mina verktyg' })).toBeVisible();
    // Another page, then back to Start within the app.
    await pagesNav(page)
      .getByRole('link', { name: /^Att göra/ })
      .click();
    await expect(page.getByRole('heading', { level: 1, name: 'Att göra' })).toBeVisible();
    await page.goBack();
    await expect(section.getByRole('button', { name: `Ta bort ${ORDER.title} från Mina verktyg` })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Telefonbok', exact: true })).toHaveCount(0);
    // Another taken away, then a reload.
    await section.getByRole('button', { name: `Ta bort ${ORDER.title} från Mina verktyg` }).click();
    await expect(section.getByRole('button', { name: `Lägg till ${ORDER.title} i Mina verktyg` })).toBeVisible();
    await page.reload();
    await expect(section.getByRole('button', { name: 'Ta bort HR-assistenten från Mina verktyg' })).toBeVisible();
    await expect(section.getByRole('button', { name: ORDER.title, exact: true })).toHaveCount(0);
  });

  test('a card withdrawn by its entrance disappears on Start at the next change notice', async ({ page, api }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.star('chef', 'view:phonebook.directory');
    await open(page, '/');
    const link = mine(page).getByRole('link', { name: 'Telefonbok', exact: true });
    await expect(link).toBeVisible();
    delete entrances.readings.chef;
    await api.entrancesChanged();
    await expect(link).toHaveCount(0);
    await expect(mine(page).getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toBeVisible();
  });

  test('a star of an entrance the person may no longer read is taken away all the same; every card taken away stays, and the line comes on the next visit', async ({
    page,
    api,
  }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.star('chef', 'view:phonebook.directory');
    await open(page, '/');
    const section = mine(page);
    // The entrance is no longer theirs to read once Start was drawn: taking the star away succeeds, as the server does.
    delete entrances.readings.chef;
    await section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' }).click();
    await expect(section.getByRole('button', { name: 'Lägg till Telefonbok i Mina verktyg' })).toBeFocused();
    await expect(section.getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toHaveCount(0);
    await expect(section.getByRole('alert')).toHaveCount(0);
    await expect.poll(() => entrances.stars).toEqual([]);
    await open(page, '/');
    await expect(section.getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toBeVisible();
  });

  test('starred figures with nothing to show are drawn with their stars, in the words of a figure that did not answer; taken away they stay, tile and all', async ({
    page,
    api,
  }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.figures.tillbud = null;
    entrances.star('chef', 'figure:hr/staffing', 'figure:incidents/incidents', 'figure:qlik/sick-leave');
    await open(page, '/');
    const section = mine(page);
    await expect(section.getByRole('group', { name: 'Bemanning: Bemanningssystemet svarar inte' })).toBeVisible();
    await expect(section.getByRole('group', { name: 'Avvikelser: Avvikelsesystemet svarar inte' })).toBeVisible();
    await expect(section.getByText('Värdet kan inte visas just nu.')).toHaveCount(2);
    await expect(starsIn(section)).toHaveCount(3);
    await expectNoAxeViolations(page);
    for (const name of ['Bemanning', 'Avvikelser', 'Sjukfrånvaro'])
      await section.getByRole('button', { name: `Ta bort ${name} från Mina verktyg` }).click();
    // Every one stays, its star unpressed, the figure with its value too; no line while the person stays.
    await expect(section.getByRole('button', { name: /^Lägg till .* i Mina verktyg$/ })).toHaveCount(3);
    await expect(section.getByRole('link', { name: 'Sjukfrånvaro 6,2 %, Bevaka' })).toBeVisible();
    await expect(section.getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('one thing starred in two entrances stands twice, each named with the entrance it is from, its star too, the names kept while one is unstarred', async ({
    page,
    api,
  }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.readings.rektor = { ...managersEntrance(), slug: 'rektor', name: 'Rektor' };
    entrances.star('chef', 'view:phonebook.directory', 'assistant:kunskap:hr');
    entrances.star('rektor', 'view:phonebook.directory');
    await open(page, '/');
    const section = mine(page);
    await expect(section.getByRole('link', { name: 'Telefonbok (Chef)', exact: true })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Telefonbok (Rektor)', exact: true })).toBeVisible();
    await expect(section.getByText('Telefonbok (Rektor)', { exact: true })).toBeVisible();
    // A name that is alone keeps it as it is.
    await expect(section.getByRole('button', { name: 'HR-assistenten', exact: true })).toBeVisible();
    const names = await starsIn(section).evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    expect(names).toEqual([
      'Ta bort Telefonbok (Chef) från Mina verktyg',
      'Ta bort HR-assistenten från Mina verktyg',
      'Ta bort Telefonbok (Rektor) från Mina verktyg',
    ]);
    await expectNoAxeViolations(page);
    await section.getByRole('button', { name: 'Ta bort Telefonbok (Rektor) från Mina verktyg' }).click();
    await expect
      .poll(() => entrances.starWrites)
      .toEqual([{ entrance: 'rektor', ref: 'view:phonebook.directory', starred: false }]);
    // Still drawn, so no name changes under the person.
    await expect(section.getByRole('button', { name: 'Lägg till Telefonbok (Rektor) i Mina verktyg' })).toBeVisible();
    await expect(section.getByRole('link', { name: 'Telefonbok (Chef)', exact: true })).toBeVisible();
  });

  test('nothing starred: the one line, and Start otherwise as before', async ({ page, api: _ }) => {
    await open(page, '/');
    const section = mine(page);
    await expect(section.getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toBeVisible();
    await expect(starsIn(section)).toHaveCount(0);
    await expect(section.getByRole('link', { name: 'Alla verktyg' })).toHaveAttribute('href', '/tools');
    await expect(needs(page)).toBeVisible();
    await expect(today(page)).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('while the stars are read the section keeps the loading shape; a read that fails says so in the section with Försök igen, and nothing else on Start is touched', async ({
    page,
    api,
  }) => {
    const entrances = starred(api);
    const release = entrances.holdFavourites();
    // Not `open`: the held answer keeps the network busy.
    await page.goto('/');
    await expect(heading(page, 1, GREETING)).toBeVisible();
    const section = mine(page);
    await expect(section).toHaveAttribute('aria-busy', 'true');
    await expect(starsIn(section)).toHaveCount(0);
    await expect(section.getByText('Stjärnmärk ett verktyg', { exact: false })).toHaveCount(0);
    release();
    await expect(starsIn(section)).toHaveCount(5);
    await expect(section).not.toHaveAttribute('aria-busy', 'true');

    entrances.favouritesFail = true;
    await open(page, '/');
    const alert = section.getByRole('alert').filter({ hasText: 'Mina verktyg kunde inte läsas. Försök igen.' });
    await expect(alert).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(1);
    await expect(needs(page).getByRole('listitem')).toHaveCount(4);
    await expect(today(page)).toBeVisible();
    await expectNoAxeViolations(page);
    entrances.favouritesFail = false;
    await section.getByRole('button', { name: 'Försök igen' }).click();
    await expect(starsIn(section)).toHaveCount(5);
    await expect(alert).toHaveCount(0);
  });
});

test.describe('Mina verktyg drawn at once, its assistants and tools asked after (the split of 2026-12-04)', () => {
  test.use({ viewport: desktop });
  const mine = (page: Page) => page.getByRole('region', { name: 'Mina verktyg', exact: true });
  const starsIn = (scope: Locator) => scope.getByRole('button', { name: /Mina verktyg$/ });
  const reading = 'Hämtar dina verktyg från deras system …';
  /** Telefonbok, the HR assistant and Sjukfrånvaro starred, the assistant's source not yet answered for the person. */
  const unkept = (api: MockApi) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.sourcesUnkept = true;
    entrances.star('chef', 'view:phonebook.directory', 'assistant:kunskap:hr', 'figure:qlik/sick-leave');
    return entrances;
  };
  const named = (scope: Locator) => starsIn(scope).evaluateAll(els => els.map(el => el.getAttribute('aria-label')));

  test('a pending assistant is a loading tile in its place, said once for the section, and becomes its card with nothing else moving', async ({
    page,
    api,
  }) => {
    const entrances = unkept(api);
    const release = entrances.holdSources();
    // Not `open`: the held answer keeps the network busy.
    await page.goto('/');
    const section = mine(page);
    const telefonbok = section.getByRole('link', { name: 'Telefonbok', exact: true });
    const sick = section.getByRole('link', { name: 'Sjukfrånvaro 6,2 %, Bevaka' });
    await expect(telefonbok).toBeVisible();
    await expect(sick).toBeVisible();
    await expect(section).toHaveAttribute('aria-busy', 'true');
    await expect(section.getByRole('status').filter({ hasText: reading })).toBeAttached();
    expect(await named(section)).toEqual([
      'Ta bort Telefonbok från Mina verktyg',
      'Ta bort Sjukfrånvaro från Mina verktyg',
    ]);
    await expectNoAxeViolations(page);
    // A star pressed while the sources are asked is not held up by them; its card stays, unstarred.
    await section.getByRole('button', { name: 'Ta bort Telefonbok från Mina verktyg' }).click();
    await expect.poll(() => entrances.starWrites.length).toBe(1);
    await expect(section.getByRole('button', { name: 'Lägg till Telefonbok i Mina verktyg' })).toBeVisible();
    const [first, before] = [await box(telefonbok), await box(sick)];
    release();
    const hr = section.getByRole('button', { name: 'HR-assistenten', exact: true });
    await expect(hr).toBeVisible();
    // In its place, between the two, and neither of them has moved.
    expect(await box(sick)).toEqual(before);
    expect(await box(telefonbok)).toEqual(first);
    expect((await box(hr)).x).toBeLessThan(before.x);
    expect((await box(hr)).x).toBeGreaterThan(first.x);
    await expect(section).not.toHaveAttribute('aria-busy', 'true');
    expect(await named(section)).toEqual([
      'Lägg till Telefonbok i Mina verktyg',
      'Ta bort HR-assistenten från Mina verktyg',
      'Ta bort Sjukfrånvaro från Mina verktyg',
    ]);
    expect((await announcements(page)).filter(a => a === reading)).toHaveLength(1);
    expect(entrances.sourcesReads).toBe(1);
    await expectNoAxeViolations(page);
  });

  test('a pending assistant its source does not answer leaves its place, and nothing is said of it', async ({
    page,
    api,
  }) => {
    const entrances = unkept(api);
    entrances.sourcesWithout.add('assistant:kunskap:hr');
    await open(page, '/');
    const section = mine(page);
    await expect(section).not.toHaveAttribute('aria-busy', 'true');
    expect(await named(section)).toEqual([
      'Ta bort Telefonbok från Mina verktyg',
      'Ta bort Sjukfrånvaro från Mina verktyg',
    ]);
    await expect(section.getByRole('alert')).toHaveCount(0);
    expect(await announcements(page)).toContainEqual(reading);
    await expectNoAxeViolations(page);
  });

  test('when the sources cannot be read the loading tiles go, the cards stay, and the section says so once with Försök igen', async ({
    page,
    api,
  }) => {
    const entrances = unkept(api);
    entrances.sourcesFail = true;
    await open(page, '/');
    const section = mine(page);
    const alert = section
      .getByRole('alert')
      .filter({ hasText: 'Några av dina verktyg kunde inte läsas. Försök igen.' });
    await expect(alert).toBeVisible();
    await expect(section.getByRole('alert')).toHaveCount(1);
    expect(await named(section)).toEqual([
      'Ta bort Telefonbok från Mina verktyg',
      'Ta bort Sjukfrånvaro från Mina verktyg',
    ]);
    await expect(section).not.toHaveAttribute('aria-busy', 'true');
    await expectNoAxeViolations(page);
    entrances.sourcesFail = false;
    await section.getByRole('button', { name: 'Försök igen' }).click();
    await expect(section.getByRole('button', { name: 'HR-assistenten', exact: true })).toBeVisible();
    await expect(alert).toHaveCount(0);
    // Nothing pending, nothing asked: a person whose first answer has every card never asks the sources.
    entrances.sourcesUnkept = false;
    const reads = entrances.sourcesReads;
    await open(page, '/');
    await expect(section.getByRole('button', { name: 'HR-assistenten', exact: true })).toBeVisible();
    expect(entrances.sourcesReads).toBe(reads);
  });
});

test.describe('Mina verktyg on a narrow screen', () => {
  test('a starred figure and a starred tool stand in one grid, a cell each in one row, as an entrance draws its section', async ({
    page,
    api,
  }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.star('chef', 'view:phonebook.directory', 'figure:qlik/sick-leave');
    await open(page, '/');
    const section = page.getByRole('region', { name: 'Mina verktyg', exact: true });
    await expect(section.getByRole('link', { name: 'Telefonbok', exact: true })).toBeVisible();
    await expect(section.getByRole('button', { name: 'Ta bort Sjukfrånvaro från Mina verktyg' })).toBeVisible();
    const [tool, figure] = await cellsOf(section);
    expect(Math.abs(tool!.width - figure!.width)).toBeLessThan(1);
    expect(Math.abs(tool!.y - figure!.y)).toBeLessThan(1);
    await expectNoAxeViolations(page);
  });

  test('at 320 px the starred cards reflow with nothing cut, and so does the line with nothing starred', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/');
    const section = page.getByRole('region', { name: 'Mina verktyg', exact: true });
    await expect(section.getByText('Stjärnmärk ett verktyg i en ingång, så står det här.')).toBeVisible();
    expect(await reflowProblems(page, section)).toEqual([]);
    const entrances = (api.entrances = new EntranceMock());
    entrances.star('chef', 'view:phonebook.directory', 'figure:qlik/sick-leave', 'assistant:kunskap:hr');
    await open(page, '/');
    await expect(section.getByRole('button', { name: /Mina verktyg$/ })).toHaveCount(3);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
