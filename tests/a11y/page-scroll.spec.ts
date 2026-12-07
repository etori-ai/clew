import type { Locator, Page } from '@playwright/test';
import type { MockApi } from './support';
import {
  SITE,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
  phone,
  reflowProblems,
  scrollPage,
  test,
} from './support';

/**
 * Every page scrolls as one under the shell's header (D130 item 8 as amended 2026-12-04). The product owner, shown a
 * page whose head stayed while its content scrolled inside the white card: "hela contentdelen scrollar, det blir för
 * trångt att scrolla inuti den vita containern, detta är generellt". They chose the pages of one card, Att göra with
 * its reading pane, the review and the conversation, and left Kalender as it was. What must stay in reach sticks in
 * the page frame instead: Att göra's reading pane stays in the window beside the queue and scrolls in itself, the
 * review's decision stays at the window's foot and hides no control the keyboard reaches (2.4.11). On a short window
 * nothing sticks (1.4.10).
 */
const tall = { width: 1280, height: 720 };
/** Height 480 is the line under which nothing is pinned and nothing sticks (`shortQuery`). */
const low = { width: 1280, height: 480 };

/** A queue of thirty invoices to approve; the last of them holds 25 rows, so its read is longer than the window. */
const longQueue = (api: MockApi) => {
  const invoice = api.threads.find(t => t.id === 'fakturor')!;
  const many = Array.from({ length: 30 }, (_, n) => ({
    ...invoice,
    id: `faktura-${n + 1}`,
    title: `Faktura ${n + 1} att attestera`,
  }));
  const last = many.at(-1)!;
  last.items = Array.from({ length: 25 }, (_, n) => ({
    ...invoice.items[0]!,
    ref: `rad-${n + 1}`,
    label: `Leverantör ${n + 1} · 1 000 kr`,
  }));
  api.threads = [...many, ...api.threads.filter(t => t.id !== 'fakturor')];
  return last;
};
/** The invoice card as a connector that asks for a review one row at a time declares it (D70). */
const reviewed = (api: MockApi) => {
  const card = api.threads.find(t => t.id === 'fakturor')!;
  card.actions = card.actions.map(a =>
    a.id === 'approve' ? { ...a, review: 'each' as const, preview: 'finance.preview' } : a,
  );
};
const REVIEW = '/items/fakturor?from=%2Ftodo';
const INVOICES = 'Attestera 3 fakturor, 48 200 kr';
const pane = (page: Page) => page.getByRole('complementary', { name: 'Valt ärende' });
/** The review's decision at the page's foot, by its name. */
const foot = (page: Page) => page.getByRole('main').locator('[aria-label="Granskningens beslut"]');
const box = async (l: Locator) => (await l.boundingBox())!;
/** The line that closes every page (D130 item 12): the site's name, bold, after everything the page holds. */
const closing = (page: Page) => page.getByRole('main').getByText(SITE, { exact: true }).last();
/** What in the page sticks (the shell's header is outside it), and every region inside it that scrolls on its own. */
const held = (page: Page) =>
  page.evaluate(() => {
    const main = document.querySelector('main, [role="main"]')!;
    return [...main.querySelectorAll<HTMLElement>('*')]
      .filter(el => {
        const s = getComputedStyle(el);
        return (
          s.position === 'sticky' ||
          ((s.overflowY === 'auto' || s.overflowY === 'scroll') && el.scrollHeight > el.clientHeight + 1)
        );
      })
      .map(el => el.getAttribute('aria-label') ?? (el.className.toString().slice(0, 60) || el.tagName));
  });

test.describe('Att göra scrolls as one page with its reading pane', () => {
  test.use({ viewport: tall });

  test('a long queue scrolls the page; a row opened far down puts its item in a pane that stays in the window beside the queue and scrolls in itself', async ({
    page,
    api,
  }) => {
    const last = longQueue(api);
    await open(page, '/todo');
    const title = page.getByRole('heading', { level: 1, name: 'Att göra' });
    // The queue scrolls the page itself, not a region inside the card.
    const start = await scrollPage(page, 0);
    expect(start.room).toBeGreaterThan(600);
    const row = page.locator(`#work-${last.id}`).getByRole('link');
    await row.scrollIntoViewIfNeeded();
    await row.click();
    await expect(page).toHaveURL(`/todo?item=${last.id}`);
    const heading = pane(page).getByRole('heading', { level: 2, name: last.title });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    const at = await scrollPage(page, 0);
    expect(at.scrolled).toBeGreaterThan(300);
    await expect(title).not.toBeInViewport();
    // The pane stands at the top of the window, no higher than the window, and its read scrolls in itself.
    const stuck = await box(pane(page));
    expect(stuck.y).toBeGreaterThanOrEqual(at.top - 1);
    expect(stuck.y).toBeLessThan(at.top + 4);
    expect(stuck.y + stuck.height).toBeLessThanOrEqual(tall.height + 1);
    const read = pane(page).getByRole('group', { name: 'Ärendet' });
    expect(await read.evaluate(el => el.scrollHeight > el.clientHeight + 1)).toBe(true);
    await expect(pane(page).getByRole('button', { name: 'Stäng ärendet' })).toBeInViewport();
    // The box to ask about the item stands at the pane's foot, in the window with the item's head.
    await expect(pane(page).getByRole('textbox', { name: 'Fråga om ärendet' })).toBeInViewport();
    // The queue goes by beside it: scrolled further either way, the pane does not move.
    await scrollPage(page, -300);
    expect(Math.round((await box(pane(page))).y)).toBe(Math.round(stuck.y));
    // At the very end of the page the pane still has its head in the window, over the page's closing line.
    const end = await scrollPage(page, 100_000);
    expect(end.scrolled).toBe(end.room);
    const there = await box(pane(page));
    expect(there.y).toBeGreaterThanOrEqual(end.top - 1);
    await expect(heading).toBeInViewport();
    await expect(closing(page)).toBeInViewport();
    expect((await box(closing(page))).y).toBeGreaterThanOrEqual(there.y + there.height);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // Closed, the focus goes back to the row that opened it, in the page that still scrolls as one.
    await pane(page).getByRole('button', { name: 'Stäng ärendet' }).click();
    await expect(page).toHaveURL('/todo');
    await expect(row).toBeFocused();
    await expect(row).toBeInViewport();
  });

  test('on a short window nothing sticks: the pane goes by with the queue (1.4.10)', async ({ page, api }) => {
    const last = longQueue(api);
    await page.setViewportSize(low);
    await open(page, `/todo?item=${last.id}`);
    await expect(pane(page).getByRole('heading', { level: 2, name: last.title })).toBeVisible();
    const end = await scrollPage(page, 100_000);
    expect(end.scrolled).toBeGreaterThan(300);
    await expect(pane(page).getByRole('heading', { level: 2, name: last.title })).not.toBeInViewport();
    expect(await pane(page).evaluate(el => getComputedStyle(el.parentElement!).position)).not.toBe('sticky');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

test.describe('the review scrolls as one page with its decision at the window’s foot', () => {
  test('at 1280 px the title scrolls away, the decision stays at the foot of the window and hides no stop of the keyboard, and at the end it closes the card', async ({
    page,
    api,
  }) => {
    reviewed(api);
    await page.setViewportSize({ width: 1280, height: 560 });
    await open(page, REVIEW);
    const title = page.getByRole('heading', { level: 1, name: INVOICES });
    const verb = foot(page).getByRole('button', { name: 'Attestera', exact: true });
    // The page opens on its verb, at the top: the verb is in reach where it stands, so nothing scrolls to it.
    await expect(verb).toBeFocused();
    await expect(title).toBeInViewport();
    const start = await scrollPage(page, 0);
    expect(start.scrolled).toBe(0);
    expect(start.room).toBeGreaterThan(100);
    expect(Math.round((await box(foot(page))).y + (await box(foot(page))).height)).toBe(560);
    // Scrolled, the title is gone and the decision is still at the window's foot.
    const at = await scrollPage(page, 200);
    expect(at.scrolled).toBe(200);
    await expect(title).not.toBeInViewport();
    await expect(verb).toBeInViewport();
    expect(Math.round((await box(foot(page))).y + (await box(foot(page))).height)).toBe(560);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // Every stop of the keyboard, from the top and back from the foot, stands over the foot, never under it (2.4.11).
    const walk = await hiddenFocusStops(page);
    expect(walk.hidden).toEqual([]);
    expect(walk.unmarked).toEqual([]);
    await scrollPage(page, -10_000);
    await foot(page).getByRole('button', { name: 'Hoppa över' }).focus();
    for (let stop = 0; stop < 4; stop++) {
      await page.keyboard.press('Shift+Tab');
      const [focused, edge] = await Promise.all([
        page.evaluate(() => document.activeElement!.getBoundingClientRect().toJSON() as DOMRect),
        box(foot(page)),
      ]);
      expect(focused.bottom).toBeLessThanOrEqual(edge.y + 1);
    }
    // At the end of the page the decision closes the card, and the page's closing line follows it.
    await scrollPage(page, 10_000);
    const last = await box(foot(page));
    expect(last.y + last.height).toBeLessThan(560 - 20);
    expect((await box(closing(page))).y).toBeGreaterThanOrEqual(last.y + last.height);
  });

  for (const [name, viewport] of [
    ['a phone', phone],
    ['320 px', narrow],
  ] as const)
    test(`on ${name} the decision stays at the window’s foot under the document, then ends the page over its closing line, and nothing scrolls sideways`, async ({
      page,
      api,
    }) => {
      reviewed(api);
      await page.setViewportSize(viewport);
      await open(page, REVIEW);
      const verb = foot(page).getByRole('button', { name: 'Attestera', exact: true });
      await expect(verb).toBeInViewport();
      // A step opens on its document on a phone, which may scroll the page to it; from the top, then.
      await scrollPage(page, -10_000);
      const at = await scrollPage(page, 150);
      expect(at.scrolled).toBe(150);
      await expect(verb).toBeInViewport();
      expect(Math.round((await box(foot(page))).y + (await box(foot(page))).height)).toBe(viewport.height);
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      await scrollPage(page, 10_000);
      const last = await box(foot(page));
      expect((await box(closing(page))).y).toBeGreaterThanOrEqual(last.y + last.height);
    });

  test('on a short window the decision is not held at the foot: it waits at the end of the page (1.4.10)', async ({
    page,
    api,
  }) => {
    reviewed(api);
    await page.setViewportSize(low);
    await open(page, REVIEW);
    await page.getByRole('heading', { level: 1, name: INVOICES }).focus();
    await scrollPage(page, -10_000);
    await expect(foot(page)).not.toBeInViewport();
    expect(await foot(page).evaluate(el => getComputedStyle(el.parentElement!).position)).not.toBe('sticky');
    await scrollPage(page, 10_000);
    await expect(foot(page)).toBeInViewport();
    expect(await reflowProblems(page)).toEqual([]);
  });
});

test.describe('a page of one card scrolls as one', () => {
  test.use({ viewport: tall });

  test('a list: the title scrolls away, nothing in the card scrolls by itself or sticks, and the card ends with its rows over the closing line', async ({
    page,
    api: _,
  }) => {
    await open(page, '/tools/phonebook.directory');
    const title = page.getByRole('heading', { level: 1 });
    await expect(title).toBeVisible();
    const start = await scrollPage(page, 0);
    expect(start.room).toBeGreaterThan(100);
    const at = await scrollPage(page, start.room);
    expect(at.scrolled).toBe(start.room);
    await expect(title).not.toBeInViewport();
    expect(await held(page)).toEqual([]);
    await expect(closing(page)).toBeInViewport();
    const rows = page.getByRole('main').getByRole('table');
    expect((await box(closing(page))).y).toBeGreaterThan((await box(rows)).y + (await box(rows)).height);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('a page that is not there fits the window: the card ends with what it says and the closing line stands at the window’s foot', async ({
    page,
    api: _,
  }) => {
    await open(page, '/items/finns-inte');
    await expect(page.getByRole('heading', { level: 1, name: 'Ärendet finns inte' })).toBeVisible();
    expect((await scrollPage(page, 0)).room).toBeLessThanOrEqual(1);
    const line = await box(closing(page));
    expect(line.y + line.height).toBeLessThanOrEqual(tall.height);
    expect(line.y + line.height).toBeGreaterThan(tall.height - 48);
    expect(await held(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
