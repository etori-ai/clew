import type { Page } from '@playwright/test';
import type { MenuEntry, Thread } from '@clew/contracts';
import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  goTo,
  narrow,
  open,
  openSearch,
  palette,
  phone,
  reflowProblems,
  searchButton,
  searchHit,
  test,
  trail,
} from './support';
import { menuRow, menuRows } from './phonebook';
import { EntranceMock, MANAGERS_PATH, managersEntrance } from './entrances';

/**
 * Clew's pages and its tools in the band's palette (D167 item 3, D126 rule 7): since the row "Mina sidor" under the
 * band and its "Verktyg" menu went, the field "Sök eller fråga" opens a palette that lists, before anything is typed,
 * Clew's pages under "Sidor" (Start, Att göra, Kalender, for a manager Personal and Läget, Organisation and Samtal), and
 * under "Verktyg" the views an administrator chose as tools (D40, D112 item 1), those moved to the row first (D152),
 * then "Alla verktyg", the page of every tool, and under "Ingångar" the audience entrances the person may read (D165 item
 * 8; the list stood under the row's "Verktyg" until D167 item 3 took the row away). A tool leads to its own page (D42),
 * as Kalender does, and an entrance to its own; the page opens
 * with its trail, Start and then the page, which says where the person is now that nothing in the header marks it. The
 * page itself and Alla verktyg are tested in `tools.spec.ts`, the field and the rest of its palette in `search.spec.ts`.
 * The test person is a manager; `staff.spec.ts` owns Personal. On a phone the search's icon opens the same palette.
 * The phone book's rows are named by its real manifest; they are among the tools only where a test puts them, as they
 * are in the product only where an administrator chose them.
 */
const tool = (label: string, n: number): MenuEntry => ({
  connector: 'verktyg-' + n,
  source: 'System ' + n,
  capability: `verktyg-${n}.open`,
  title: label,
  label,
  icon: (['book', 'document', 'chart', 'people', 'clock', 'link', 'search'] as const)[n % 7]!,
});
/** A group of the open palette by its heading: "Sidor", "Verktyg", "Administration", "Assistenten" and the rest. */
const group = (page: Page, name: string) => palette(page).getByRole('group', { name, exact: true });
/** The rows of a group of the open palette. A row says what it is under its name, so a row is matched by how it begins. */
const rows = (page: Page, name: string) => group(page, name).getByRole('option');
/** Clew's pages for the suite's manager, in the order the row under the header drew them. */
const PAGES = [/^Start/, /^Att göra/, /^Kalender/, /^Personal/, /^Läget/, /^Organisation/, /^Samtal/];

test.describe('Verktyg in the palette', () => {
  test.use({ viewport: desktop });

  // The suite's person is a manager, so Personal (D94) stands among the pages, after the calendar.
  test("the palette lists the chosen views of a connector in alphabetical order under Verktyg, after Clew's pages, then Alla verktyg, and has no axe violations", async ({
    page,
    api,
  }) => {
    api.menu = menuRows;
    await open(page, '/');
    const dialog = await openSearch(page);
    // Two groups before anything is typed: Clew's pages, then the tools.
    expect(await dialog.getByRole('group').evaluateAll(list => list.map(g => g.getAttribute('aria-label')))).toEqual([
      'Sidor',
      'Verktyg',
    ]);
    await expect(rows(page, 'Sidor')).toHaveText(PAGES);
    await expect(rows(page, 'Verktyg')).toHaveText([/^Mitt team/, /^Telefonbok/, /^Alla verktyg/]);
    // The tools are not among Clew's pages.
    await expect(rows(page, 'Sidor').filter({ hasText: 'Telefonbok' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // Esc closes the palette and gives the focus back to the field that opened it (2.4.3).
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(searchButton(page)).toBeFocused();
  });

  test('the palette lists the built-in pages under Sidor and has no Verktyg when there are no tools', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await openSearch(page);
    await expect(rows(page, 'Sidor')).toHaveText(PAGES);
    await expect(group(page, 'Verktyg')).toHaveCount(0);
    // Kompetens, Introduktion och avslut and Dialogstöd are tabs of Personal (D126), no pages of their own.
    for (const gone of ['Kompetens', 'Introduktion och avslut', 'Dialogstöd'])
      await expect(searchHit(page, gone)).toHaveCount(0);
    await expectNoAxeViolations(page);
    // Läget is the unit the manager follows up, or the list of them when there are several or none is known.
    await searchHit(page, 'Läget').click();
    await expect(page).toHaveURL('/units');
    await goTo(page, 'Personal');
    await expect(page).toHaveURL('/staff');
    await goTo(page, 'Samtal');
    await expect(page).toHaveURL('/conversations');
  });

  test('an employee has no Personal and no Läget', async ({ page, api }) => {
    api.employee = true;
    await open(page, '/');
    await openSearch(page);
    await expect(searchHit(page, 'Start')).toBeVisible();
    await expect(searchHit(page, 'Personal')).toHaveCount(0);
    await expect(searchHit(page, 'Läget')).toHaveCount(0);
  });

  test('the palette opens the tool as a page by keyboard, not in a panel, and the page opens with its trail', async ({
    page,
    api,
  }) => {
    api.menu = [menuRow];
    await open(page, '/');
    await searchButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = palette(page);
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('Telefonbok');
    // What is typed is asked first: the arrow goes down to the tool.
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'aria-activedescendant',
      (await searchHit(page, 'Telefonbok').getAttribute('id'))!,
    );
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/tools\/phonebook\.directory$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await expect(page.getByRole('searchbox', { name: 'Sök i telefonboken' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveTitle(`Telefonbok · ${SITE}`);
    // Nothing in the header marks the open page; the trail says where the person is (2.4.8, D167 item 3).
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Telefonbok');
    await expectNoAxeViolations(page);
    // Kalender is a page too: its trail names the page that is open, and no other.
    await goTo(page, 'Kalender');
    await expect(page).toHaveURL('/calendar');
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).not.toContainText('Telefonbok');
  });

  test('a view the administrator moved to the row stands first among the tools, and nothing in the header marks its page (D152)', async ({
    page,
    api,
  }) => {
    api.menu = menuRows.map(r => (r.capability === 'phonebook.directory' ? { ...r, row: true as const } : r));
    await open(page, '/');
    await openSearch(page);
    // Moved to the row, it comes before the tools that were not moved, and Alla verktyg ends the group.
    await expect(rows(page, 'Verktyg')).toHaveText([/^Telefonbok/, /^Mitt team/, /^Alla verktyg/]);
    await searchHit(page, 'Telefonbok').click();
    await expect(page).toHaveURL(/\/tools\/phonebook\.directory$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    // There is no row left to mark it: the header has no page of its own said to be open.
    await expect(page.getByRole('navigation', { name: 'Mina sidor' })).toHaveCount(0);
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
  test('on a phone a view of the row stands first among the tools of the same palette, with no sideways scrolling', async ({
    page,
    api,
  }) => {
    api.menu = menuRows.map(r => (r.capability === 'phonebook.directory' ? { ...r, row: true as const } : r));
    await page.setViewportSize(narrow);
    await open(page, '/');
    await openSearch(page);
    await expect(rows(page, 'Verktyg')).toHaveText([/^Telefonbok/, /^Mitt team/, /^Alla verktyg/]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expectNoAxeViolations(page);
    await searchHit(page, 'Telefonbok').click();
    await expect(page).toHaveURL(/\/tools\/phonebook\.directory$/);
  });
  test("from the calendar the palette leads to the tool's page too", async ({ page, api }) => {
    api.menu = [menuRow];
    await open(page, '/calendar');
    await goTo(page, 'Telefonbok');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('the search finds a tool by a part of its name and opens its page', async ({ page, api }) => {
    api.menu = [menuRow];
    await open(page, '/');
    const dialog = await openSearch(page);
    await dialog.getByRole('combobox').fill('telefon');
    await searchHit(page, 'Telefonbok').click();
    await expect(page).toHaveURL(/\/tools\/phonebook\.directory$/);
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
  });

  test('the entrances the person may read are a group of their own, Ingångar, after the tools and listed before anything is typed; one opens by keyboard, its page with its trail (D165 item 8, D167 item 3)', async ({
    page,
    api,
  }) => {
    api.menu = menuRows;
    api.entrances = new EntranceMock();
    api.entrances.readings.kommunikation = {
      ...managersEntrance(),
      slug: 'kommunikation',
      name: 'Kommunikation',
      line: 'Nyheter, utskick och den grafiska profilen.',
    };
    await open(page, '/');
    const dialog = await openSearch(page);
    expect(await dialog.getByRole('group').evaluateAll(list => list.map(g => g.getAttribute('aria-label')))).toEqual([
      'Sidor',
      'Verktyg',
      'Ingångar',
    ]);
    await expect(rows(page, 'Ingångar')).toHaveText([/^Chef/, /^Kommunikation/]);
    // Each says what it is in the entrance's own line.
    await expect(searchHit(page, 'Kommunikation')).toContainText('Nyheter, utskick och den grafiska profilen.');
    // The tools keep their group, and Alla verktyg ends it: the entrances are not tools.
    await expect(rows(page, 'Verktyg')).toHaveText([/^Mitt team/, /^Telefonbok/, /^Alla verktyg/]);
    await expectNoAxeViolations(page);
    // The arrows reach the entrance in the palette's own order, and Enter opens its page.
    const combobox = dialog.getByRole('combobox');
    const chef = searchHit(page, 'Chef');
    const id = (await chef.getAttribute('id'))!;
    for (let i = 0; i < 15 && (await combobox.getAttribute('aria-activedescendant')) !== id; i++)
      await page.keyboard.press('ArrowDown');
    await expect(combobox).toHaveAttribute('aria-activedescendant', id);
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    // Nothing in the header marks the open page; the trail says where the person is, Start first.
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Chef');
    await expectNoAxeViolations(page);
    // Typed, an entrance is found by its name.
    await openSearch(page);
    await palette(page).getByRole('combobox').fill('Kommun');
    await expect(rows(page, 'Ingångar')).toHaveText([/^Kommunikation/]);
  });

  test('a person outside an entrance’s audience does not find it, listed or typed; with none, the palette has no Ingångar at all', async ({
    page,
    api,
  }) => {
    api.menu = menuRows;
    // The server lists only the entrances the person may read: Kommunikation's audience leaves this person out.
    api.entrances = new EntranceMock();
    await open(page, '/');
    await openSearch(page);
    await expect(rows(page, 'Ingångar')).toHaveText([/^Chef/]);
    await palette(page).getByRole('combobox').fill('Kommunikation');
    await expect(group(page, 'Ingångar')).toHaveCount(0);
    await expect(searchHit(page, 'Kommunikation')).toHaveCount(0);
    await page.keyboard.press('Escape');
    // A person in no entrance's audience: no group and no heading of its own.
    api.entrances = null;
    await open(page, '/');
    const dialog = await openSearch(page);
    expect(await dialog.getByRole('group').evaluateAll(list => list.map(g => g.getAttribute('aria-label')))).toEqual([
      'Sidor',
      'Verktyg',
    ]);
    await expect(dialog.getByText('Ingångar', { exact: true })).toHaveCount(0);
    await dialog.getByRole('combobox').fill('Chef');
    await expect(group(page, 'Ingångar')).toHaveCount(0);
  });

  test('a person with entrances and no tool has Ingångar and no Verktyg, so no Alla verktyg', async ({ page, api }) => {
    api.entrances = new EntranceMock();
    await open(page, '/');
    const dialog = await openSearch(page);
    expect(await dialog.getByRole('group').evaluateAll(list => list.map(g => g.getAttribute('aria-label')))).toEqual([
      'Sidor',
      'Ingångar',
    ]);
    await expect(rows(page, 'Ingångar')).toHaveText([/^Chef/]);
    await expect(searchHit(page, 'Alla verktyg')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('with more than four tools every one is listed, then Alla verktyg, which leads by keyboard to the page of every tool, opened with its trail', async ({
    page,
    api,
  }) => {
    api.menu = [menuRow, ...['Avtal', 'Blanketter', 'Diarium', 'Fordon', 'Lokaler'].map(tool)].sort((a, b) =>
      a.label.localeCompare(b.label, 'sv'),
    );
    await open(page, '/');
    const dialog = await openSearch(page);
    await expect(rows(page, 'Verktyg')).toHaveText([
      /^Avtal/,
      /^Blanketter/,
      /^Diarium/,
      /^Fordon/,
      /^Lokaler/,
      /^Telefonbok/,
      /^Alla verktyg/,
    ]);
    await page.keyboard.type('Alla verktyg');
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'aria-activedescendant',
      (await searchHit(page, 'Alla verktyg').getAttribute('id'))!,
    );
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/tools');
    await expect(page.getByRole('heading', { level: 1, name: 'Alla verktyg' })).toBeVisible();
    await expect(trail(page)).toContainText('Alla verktyg');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Every tool is a tile.
    const main = page.getByRole('main');
    await expect(main.getByRole('heading', { level: 3 })).toHaveCount(6);
    await expectNoAxeViolations(page);
    // A tile is pressed where its name is drawn: ClickableCard lays its content over the card's own link.
    await main.getByRole('heading', { level: 3, name: 'Telefonbok' }).click();
    await expect(page).toHaveURL('/tools/phonebook.directory?from=%2Ftools');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    // The tool opened from the catalogue names it as its way back.
    await expect(main.getByRole('link', { name: 'Alla verktyg', exact: true })).toHaveAttribute('href', '/tools');
  });
});

/**
 * Samtal among the pages (D130, D167 item 3): the register of every conversation, where each title is the link to it.
 * The palette lists it among Clew's pages; the register opens with its trail, Start and Samtal, and a conversation's
 * own page with its own, Start and the conversation.
 */
test.describe('Samtal among the pages and the register', () => {
  const conversations = (base: Thread): Thread[] =>
    ['Första frågan', 'Andra frågan', 'Tredje frågan', 'Fjärde frågan'].map((title, i) => ({
      ...base,
      id: `samtal-${i + 1}`,
      title,
      topic: `samtal-${i + 1}`,
      updatedAt: `2026-11-0${4 - i}T07:00:00.000Z`,
    }));

  test('Samtal leads to the register, which lists every conversation, each title its link, with no axe violations; the register and a conversation’s page say where they are', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    const base = api.threads.find(t => t.kind === 'question')!;
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), ...conversations(base)];
    await open(page, '/');
    await openSearch(page);
    // The conversations themselves are not among the pages: the palette finds them by what is typed.
    await expect(searchHit(page, 'Samtal')).toBeVisible();
    await expect(searchHit(page, 'Första frågan')).toHaveCount(0);
    await searchHit(page, 'Samtal').click();
    await expect(page).toHaveURL('/conversations');
    await expect(page.getByRole('heading', { level: 1, name: 'Samtal' })).toBeVisible();
    await expect(page).toHaveTitle(`Samtal · ${SITE}`);
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Samtal');
    const main = page.getByRole('main');
    await expect(main.getByRole('row')).toHaveCount(5);
    const oldest = main.getByRole('link', { name: 'Fjärde frågan', exact: true });
    await expect(oldest).toHaveAttribute('href', '/conversations/samtal-4');
    await expectNoAxeViolations(page);
    await oldest.click();
    await expect(page).toHaveURL('/conversations/samtal-4');
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Fjärde frågan');
    // Typed, a conversation is found by its title.
    const dialog = await openSearch(page);
    await dialog.getByRole('combobox').fill('Första');
    await expect(dialog.getByRole('group', { name: 'Samtal', exact: true }).getByRole('option')).toHaveText(
      'Första frågan',
    );
  });

  test('a conversation asked beside a page and never opened as a conversation is in no header, and Samtal lists it with what it is about (D141 rule 6, D138 item 10)', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    const base = api.threads.find(t => t.kind === 'question')!;
    const [first, second, third, fourth] = conversations(base);
    const beside = {
      ...first!,
      id: 'samtal-bredvid',
      title: 'Vad väntar de på från mig?',
      updatedAt: '2026-11-05T07:00:00.000Z',
      askedBeside: { subject: 'view:clew.requests', label: 'Om Beställningar och felanmälningar', openedAt: null },
    };
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), beside, first!, second!, third!, fourth!];
    await open(page, '/');
    // The shell lists no latest conversations (D138 item 10): every one is found under Samtal.
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('group', { name: 'Fråga assistenten' })).toHaveCount(0);
    await expect(banner.locator('a[href^="/conversations/"]')).toHaveCount(0);
    await goTo(page, 'Samtal');
    await expect(page).toHaveURL('/conversations');
    const main = page.getByRole('main');
    await expect(main.getByRole('row')).toHaveCount(6);
    const row = main.getByRole('row').filter({ has: page.getByRole('link', { name: 'Vad väntar de på från mig?' }) });
    await expect(row.getByRole('cell').nth(1)).toHaveText('Beställningar och felanmälningar');
    await expectNoAxeViolations(page);
  });

  // WD-L1: the register reads the conversations alone, the latest activity first, a page at a time by the server's cursor.
  const fifth = (base: Thread): Thread => ({
    ...base,
    id: 'samtal-5',
    title: 'Femte frågan',
    topic: 'samtal-5',
    updatedAt: '2026-10-31T07:00:00.000Z',
  });
  test('the register steps through its conversations a page at a time: the pager keeps the focus, the page is in the address, and how many is said once every page is read', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    const base = api.threads.find(t => t.kind === 'question')!;
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), ...conversations(base), fifth(base)];
    api.conversationPage = 2;
    await open(page, '/conversations');
    const main = page.getByRole('main');
    const pager = main.getByRole('navigation', { name: 'Sidor med samtal' });
    await expect(main.getByRole('row')).toHaveCount(3);
    await expect(main.getByRole('link', { name: 'Första frågan', exact: true })).toBeVisible();
    // The total is not known until the last page is read: the pager has a way on and no numbers.
    await expect(main.getByText('5 samtal', { exact: true })).toHaveCount(0);
    await expect(pager.getByRole('button', { name: 'Gå till sida 1' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    const next = pager.getByRole('button', { name: 'Gå till nästa sida' });
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations?page=2');
    await expect(main.getByRole('link', { name: 'Tredje frågan', exact: true })).toBeVisible();
    await expect(main.getByRole('link', { name: 'Första frågan', exact: true })).toHaveCount(0);
    // The step is taken at the foot of the list and read from its head: the head is in view, the focus where it was.
    await expect(page.getByRole('heading', { level: 1, name: 'Samtal' })).toBeInViewport();
    await expect(next).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations?page=3');
    await expect(main.getByRole('link', { name: 'Femte frågan', exact: true })).toBeVisible();
    await expect(pager.getByRole('button', { name: 'Gå till sida 3' })).toHaveAttribute('aria-current', 'page');
    await expect(next).toBeFocused();
    await expect(main.getByText('5 samtal', { exact: true }).first()).toBeVisible();
    // Each page was read once, from where the last one ended.
    expect(api.conversationReads).toEqual([
      null,
      '2026-11-03T07:00:00.000Z~samtal-2',
      '2026-11-01T07:00:00.000Z~samtal-4',
    ]);
    await expectNoAxeViolations(page);
    // Back is a step back; a link to a page reads the pages before it in turn.
    await page.goBack();
    await expect(page).toHaveURL('/conversations?page=2');
    await expect(main.getByRole('link', { name: 'Tredje frågan', exact: true })).toBeVisible();
    await open(page, '/conversations?page=2');
    await expect(main.getByRole('link', { name: 'Fjärde frågan', exact: true })).toBeVisible();
    await expect(main.getByRole('row')).toHaveCount(3);
  });
  test('the pager says the page it went to; while that page is read its shape is drawn and said, and one that cannot be read says so with a way to try again', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    const base = api.threads.find(t => t.kind === 'question')!;
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), ...conversations(base), fifth(base)];
    api.conversationPage = 2;
    await open(page, '/conversations');
    const main = page.getByRole('main');
    const pager = main.getByRole('navigation', { name: 'Sidor med samtal' });
    await expect(main.getByRole('link', { name: 'Första frågan', exact: true })).toBeVisible();
    const release = api.holdConversations();
    const next = pager.getByRole('button', { name: 'Gå till nästa sida' });
    await next.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations?page=2');
    // The page is read: its shape stands in the list's place and says so, and the pager keeps the focus.
    await expect(main.getByText('Hämtar fler samtal …')).toBeAttached();
    await expect(main.getByRole('link', { name: 'Första frågan', exact: true })).toHaveCount(0);
    await expect(next).toBeFocused();
    await expectNoAxeViolations(page);
    release();
    await expect(main.getByRole('link', { name: 'Tredje frågan', exact: true })).toBeVisible();
    await expect(next).toBeFocused();
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringMatching(/^Sida 2/));
    // The next page cannot be read: an alert says so, the pager stays, and the person asks again.
    api.conversationsFail = true;
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations?page=3');
    const alert = main.getByRole('alert');
    await expect(alert).toHaveText('Något gick fel. Försök igen.');
    await expect(main.getByRole('link', { name: 'Tredje frågan', exact: true })).toHaveCount(0);
    await expect(pager).toBeVisible();
    await expectNoAxeViolations(page);
    api.conversationsFail = false;
    await main.getByRole('button', { name: 'Försök igen' }).click();
    await expect(main.getByRole('link', { name: 'Femte frågan', exact: true })).toBeVisible();
    await expect(main.getByRole('alert')).toHaveCount(0);
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringMatching(/^Sida 3/));
    // Every read of the third page, the failed ones and the one asked again, went on from where the second ended.
    expect(api.conversationReads.slice(0, 2)).toEqual([null, '2026-11-03T07:00:00.000Z~samtal-2']);
    expect(new Set(api.conversationReads.slice(2))).toEqual(new Set(['2026-11-01T07:00:00.000Z~samtal-4']));
  });
  test('at 320 px the register’s pages are a list of links with the pager under it, and nothing reflows past the edge', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    const base = api.threads.find(t => t.kind === 'question')!;
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), ...conversations(base), fifth(base)];
    api.conversationPage = 2;
    await open(page, '/conversations');
    const list = page.getByRole('main').getByRole('list', { name: 'Samtal' });
    await expect(list.getByRole('listitem')).toHaveCount(2);
    const pager = page.getByRole('main').getByRole('navigation', { name: 'Sidor med samtal' });
    await pager.getByRole('button', { name: 'Gå till nästa sida' }).click();
    await expect(list.getByRole('link', { name: 'Tredje frågan' })).toBeVisible();
    await expect(list.getByRole('listitem')).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
  test('at 320 px the register is a list of links and nothing reflows past the edge', async ({ page, api }) => {
    await page.setViewportSize(narrow);
    const base = api.threads.find(t => t.kind === 'question')!;
    api.threads = [...api.threads.filter(t => t.kind !== 'question'), ...conversations(base)];
    await open(page, '/conversations');
    const list = page.getByRole('main').getByRole('list', { name: 'Samtal' });
    await expect(list.getByRole('listitem')).toHaveCount(4);
    await expect(list.getByRole('link', { name: 'Första frågan' })).toHaveAttribute('href', '/conversations/samtal-1');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

/**
 * On a phone the band's field is the search's icon (D167 item 3), which opens the same palette: without a header
 * connector there is no "Meny" and no drawer of Clew's own pages.
 */
test.describe('Verktyg on a phone', () => {
  test("the search's icon opens the palette with Clew's pages and then the tools, and a tool opens as its page, its rows as a list", async ({
    page,
    api,
  }) => {
    await page.setViewportSize(phone);
    api.menu = [menuRow];
    await open(page, '/');
    await expect(page.getByRole('button', { name: 'Meny', exact: true })).toHaveCount(0);
    await openSearch(page);
    // Every page, then the tools.
    await expect(rows(page, 'Sidor')).toHaveText(PAGES);
    await expect(rows(page, 'Verktyg')).toHaveText([/^Telefonbok/, /^Alla verktyg/]);
    await expectNoAxeViolations(page);
    await searchHit(page, 'Telefonbok').click();
    await expect(palette(page)).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await expect(page.getByRole('list', { name: 'Telefonboken' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });
  test('the entrances the person may read follow the tools in the palette the search’s icon opens, and one opens as its page with its trail (D165 item 8)', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(phone);
    api.menu = [menuRow];
    api.entrances = new EntranceMock();
    await open(page, '/');
    await openSearch(page);
    await expect(rows(page, 'Sidor')).toHaveText(PAGES);
    await expect(rows(page, 'Verktyg')).toHaveText([/^Telefonbok/, /^Alla verktyg/]);
    await expect(rows(page, 'Ingångar')).toHaveText([/^Chef/]);
    await expectNoAxeViolations(page);
    await searchHit(page, 'Chef').click();
    await expect(palette(page)).toBeHidden();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
  });
  test('at 320 px an entrance shows its whole name in the palette and the page does not scroll sideways', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    api.entrances = new EntranceMock();
    await open(page, MANAGERS_PATH);
    await openSearch(page);
    const name = searchHit(page, 'Chef').getByText('Chef', { exact: true });
    await expect(name).toBeVisible();
    // Measured once the palette has come in.
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
    const right = await name.evaluate(el => el.getBoundingClientRect().right);
    expect(right).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expectNoAxeViolations(page);
  });
  test('at 320 px the tool shows its whole name in the palette and the page does not scroll sideways', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    api.menu = [menuRow];
    await open(page, '/');
    await openSearch(page);
    const name = searchHit(page, 'Telefonbok').getByText('Telefonbok', { exact: true });
    await expect(name).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
    const { width, needed, right } = await name.evaluate(el => {
      const probe = document.createElement('span');
      probe.textContent = el.textContent;
      probe.style.cssText = `position:absolute;visibility:hidden;white-space:nowrap;font:${getComputedStyle(el).font}`;
      document.body.append(probe);
      const needed = probe.getBoundingClientRect().width;
      probe.remove();
      return { width: el.getBoundingClientRect().width, needed, right: el.getBoundingClientRect().right };
    });
    expect(width).toBeGreaterThanOrEqual(needed);
    expect(right).toBeLessThanOrEqual(320);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
  });
});

test.describe('the administrator chooses which views are in the menu', () => {
  test.use({ viewport: desktop });
  test('every view that can be a tool has its own switch under Områden; choosing one is said aloud and shown on the overview', async ({
    page,
    api,
  }) => {
    api.admin = true;
    await open(page, '/admin/connectors/hello');
    await expect(page.getByText('Ingen vy vald')).toBeVisible();
    await page.getByRole('tab', { name: 'Områden' }).click();
    const tools = page.getByRole('list', { name: 'Verktyg i menyn' });
    await expect(tools.getByRole('listitem')).toHaveCount(2);
    await expect(tools.getByRole('switch')).toHaveCount(2);
    const second = tools.getByRole('switch', { name: 'Visa Saker att göra i menyn' });
    await expect(second).not.toBeChecked();
    await expectNoAxeViolations(page);
    await second.focus();
    await page.keyboard.press('Space');
    await expect(second).toBeChecked();
    await expect(tools.getByRole('switch', { name: 'Visa Hello i menyn' })).not.toBeChecked();
    await expect(
      page.getByRole('region', { name: 'Aviseringar' }).getByText('Saker att göra visas i menyn under Verktyg.'),
    ).toBeVisible();
    expect(api.menuOn).toEqual(['hello.openItems']);
    await tools.getByRole('switch', { name: 'Visa Hello i menyn' }).click();
    await expect.poll(() => api.menuOn).toEqual(['hello.openItems', 'hello.overview']);
    await page.getByRole('tab', { name: 'Översikt' }).click();
    await expect(page.getByText('Hello, Saker att göra')).toBeVisible();
  });
  test('a view in the menu has a choice of place: under Verktyg or as a page of the row under the header, said aloud (D152)', async ({
    page,
    api,
  }) => {
    api.admin = true;
    api.menuOn = ['hello.overview'];
    await open(page, '/admin/connectors/hello');
    await page.getByRole('tab', { name: 'Områden' }).click();
    const tools = page.getByRole('list', { name: 'Verktyg i menyn' });
    // Only a view that is in the menu has a place to choose.
    await expect(tools.getByRole('combobox')).toHaveCount(1);
    const place = tools.getByRole('combobox', { name: 'Plats för Hello' });
    await expect(place).toContainText('Under Verktyg');
    await place.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'Egen flik under sidhuvudet' }).click();
    await expect(
      page.getByRole('region', { name: 'Aviseringar' }).getByText('Hello står som egen flik under sidhuvudet.'),
    ).toBeVisible();
    await expect.poll(() => api.rowOn).toEqual(['hello.overview']);
    await expect(place).toContainText('Egen flik under sidhuvudet');
    await expectNoAxeViolations(page);
    await page.getByRole('tab', { name: 'Översikt' }).click();
    await expect(page.getByText('Hello (egen flik)')).toBeVisible();
    // Taken out of the menu, it has no place left to choose.
    await page.getByRole('tab', { name: 'Områden' }).click();
    await tools.getByRole('switch', { name: 'Visa Hello i menyn' }).click();
    await expect.poll(() => api.rowOn).toEqual([]);
    await expect(tools.getByRole('combobox')).toHaveCount(0);
  });
  test('the list of views is the same on a phone, with no sideways scrolling', async ({ page, api }) => {
    api.admin = true;
    await page.setViewportSize(narrow);
    await open(page, '/admin/connectors/hello');
    await page.getByRole('button', { name: /^Visa:/ }).click();
    await page.getByRole('menuitem', { name: 'Områden' }).click();
    const tools = page.getByRole('list', { name: 'Verktyg i menyn' });
    await expect(tools.getByRole('switch')).toHaveCount(2);
    await tools.getByRole('switch', { name: 'Visa Hello i menyn' }).click();
    await expect.poll(() => api.menuOn).toEqual(['hello.overview']);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
    await expectNoAxeViolations(page);
  });
  test('a connector with no view that can be a tool says so, and adding a connector does not ask about the menu', async ({
    page,
    api,
  }) => {
    api.admin = true;
    await open(page, '/admin/connectors/finance');
    await expect(page.getByText('Ingen vy kan ligga i menyn')).toBeVisible();
    await page.getByRole('tab', { name: 'Områden' }).click();
    await expect(page.getByText('Ingen av anslutningens vyer kan ligga i menyn.')).toBeVisible();
    await expect(page.getByRole('list', { name: 'Verktyg i menyn' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});
