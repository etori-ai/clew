import type { Locator, Page } from '@playwright/test';
import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  focused,
  narrow,
  open,
  openTools,
  pagesNav,
  phone,
  reflowProblems,
  tabTo,
  test,
  type MockApi,
} from './support';
import { hrAssistant } from './data';
import { MAILING_ON_ENTRANCE, ToolMock } from './source-tools';
import {
  EntranceMock,
  FAVOURITES_FULL,
  GUIDE_ASSISTANT,
  HR_ASSISTANT,
  MANAGERS_PATH,
  NEW_MANAGER_VIEW,
  ORDER,
  REPORT,
  SIX_VIEWS,
  UNKNOWN,
  sixViewsEntrance,
} from './entrances';

/**
 * An audience entrance as its reader meets it (D165 items 2, 5 and 8; canvas boards 10, 11 and 13, and 18 and 19 for
 * the managers' entrance, whose assumed content the mock holds): `/entrances/<slug>`, a board as Start is. The name and
 * its line, "Visa som" with the view that opens first for the reader chosen and the chosen view in the address, the
 * view's sections under their headings, and an item per card: a key figure read after the page's first answer, one
 * request per figure, a view that opens on its page with the entrance at the same view as its way back, a link out, an
 * action that opens the action dialog, and another system's assistant whose card comes when the assistants answer.
 * An address the reader may not read is the page's own "finns inte". Axe, keyboard and reflow at 320 px.
 */
const main = (page: Page) => page.getByRole('main');
const views = (page: Page) => page.getByRole('radiogroup', { name: 'Visa som' });
const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name });
/** A card's own target, by its name: the link or the button Astryx's clickable card holds. */
const card = (page: Page, role: 'link' | 'button', name: string) => main(page).getByRole(role, { name, exact: true });
/** Every card's own target, and none of the stars beside them (a star is a toggle, `aria-pressed`). */
const TARGETS = 'a[aria-label], button[aria-label]:not([aria-pressed])';
/** A thing's star (board 10), by the thing's name, whichever way it stands. */
const star = (page: Page, name: string) =>
  main(page).getByRole('button', { name: new RegExp(`^(Lägg till ${name} i|Ta bort ${name} från) Mina verktyg$`) });
const sectionHeadings = (page: Page) => main(page).getByRole('heading', { level: 2 });
/** The managers' entrance, given to the reader. */
const given = (api: MockApi) => (api.entrances = new EntranceMock());
/** A change notice on the page's open stream (D46), as the server sends one when something of the person's changed. */
async function changeNotice(page: Page, api: MockApi) {
  api.revision += 1;
  await page.evaluate(
    data => {
      const open = (window as unknown as { changeStreams?: Set<EventSource> }).changeStreams;
      for (const stream of open ?? []) stream.dispatchEvent(new MessageEvent('message', { data }));
    },
    JSON.stringify({ revision: String(api.revision), policy: '1:1' }),
  );
}
/** The cells of the first grid in `scope`, in their order: where each thing of a section stands. */
const cellsOf = (scope: Locator) =>
  scope.evaluate(el => {
    // The section's grid: of the grids in it, the one that holds the most (a card may hold a grid of its own).
    const grids = [...el.querySelectorAll('*')].filter(e => getComputedStyle(e).display === 'grid');
    const grid = grids.sort((a, b) => b.children.length - a.children.length)[0]!;
    return [...grid.children].map(c => c.getBoundingClientRect()).map(r => ({ x: r.x, y: r.y, width: r.width }));
  });
/** Opens a card's dialog as a keyboard does: its button takes the focus, and Enter presses it. */
async function pressCard(button: Locator) {
  await button.focus();
  await button.press('Enter');
}

test.describe('an audience entrance', () => {
  test.use({ viewport: desktop });

  test('the managers’ entrance: its name and line, the view that opens first, its sections and cards, the figures one read each, and no axe violations', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`Chef · ${SITE}`);
    await expect(
      main(page).getByText('Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.'),
    ).toBeVisible();
    // "Visa som" on the title's line, with the view that opens first for the reader chosen.
    await expect(views(page).getByRole('radio')).toHaveCount(2);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).not.toBeChecked();
    const [title, control] = [
      (await page.getByRole('heading', { level: 1, name: 'Chef', exact: true }).boundingBox())!,
      (await views(page).boundingBox())!,
    ];
    expect(control.x).toBeGreaterThan(title.x + title.width);
    // The sections in order, each a heading with the editor's line. The section that holds only an assistant the
    // reader may not ask, and the figure whose system answers none, are not drawn: nothing stands in their place.
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(main(page).getByText('Skönsmons skola, 34 medarbetare.')).toBeVisible();
    await expect(main(page).getByText('Bemanning')).toHaveCount(0);
    await expect(main(page).getByText('Fråga om ditt uppdrag')).toHaveCount(0);
    // The figures as Hem's tiles: a value with its status in words, the way to the view it counts where there is one.
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toHaveAttribute(
      'href',
      `/tools/qlik.sickLeaveByUnit?title=Sjukfr%C3%A5nvaro+per+enhet&from=${encodeURIComponent('/entrances/chef?view=chef')}`,
    );
    await expect(
      main(page).getByRole('group', { name: 'Utfall mot budget 98 %, Lugnt, Ingen tillgänglig detaljvy' }),
    ).toBeVisible();
    await expect(card(page, 'link', 'Öppna tillbud 2')).toBeVisible();
    // One request per figure, after the entrance's own answer.
    await expect
      .poll(() => entrances.reads.filter(r => r.includes('/figures/')).sort())
      .toEqual([
        '/entrances/chef/figures/budget',
        '/entrances/chef/figures/sjukfranvaro',
        '/entrances/chef/figures/tillbud',
        '/entrances/chef/figures/vikarier',
      ]);
    expect(entrances.reads.indexOf('/entrances/chef')).toBeLessThan(
      entrances.reads.findIndex(r => r.includes('/figures/')),
    );
    // A card says what it leads to and where it is from, and its name is its target.
    await expect(card(page, 'link', 'Telefonbok')).toHaveAttribute(
      'href',
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent('/entrances/chef?view=chef')}`,
    );
    await expect(main(page).getByText('Verktyg · Telefonboken')).toBeVisible();
    await expect(main(page).getByText('Kollegor, enheter och kontaktvägar.')).toBeVisible();
    await expect(card(page, 'button', ORDER.title)).toBeVisible();
    await expect(main(page).getByText('Verktyg · IT-tjänster')).toBeVisible();
    await expect(card(page, 'button', 'HR-assistenten')).toBeVisible();
    await expect(main(page).getByText('Assistent · Kunskapsbanken')).toBeVisible();
    const out = card(page, 'link', 'Ny som chef (öppnas i ny flik)');
    await expect(out).toHaveAttribute('href', 'https://kompetens.example.se/ny-som-chef');
    await expect(out).toHaveAttribute('target', '_blank');
    await expect(main(page).getByText('Länk · kompetens.example.se')).toBeVisible();
    // The menu under Verktyg is unchanged (D165 item 8), and nothing is marked in the row.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(desktop.width);
    await expectNoAxeViolations(page);
  });

  test('keyboard: one stop for the views, then Fråga AI, then the figures and the cards in their order, each followed by its star; an arrow chooses the other view, which is said, kept in the address and on a reload', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MANAGERS_PATH);
    const chosen = views(page).getByRole('radio', { name: 'Chef', exact: true });
    await tabTo(page, chosen);
    const stops: string[] = [];
    for (let i = 0; i < 16; i++) {
      await page.keyboard.press('Tab');
      stops.push((await focused(page)).text);
    }
    // A card's own target first, then its star (board 10); a figure without a page to open has its star alone. A
    // figure's star is named by what its tile is named once its value is read.
    expect(stops).toEqual([
      'Fråga AI',
      'Sjukfrånvaro 6,2 %, Bevaka',
      'Lägg till Sjukfrånvaro i Mina verktyg',
      'Lägg till Utfall mot budget i Mina verktyg',
      'Öppna tillbud 2',
      'Lägg till Öppna tillbud i Mina verktyg',
      'Telefonbok',
      'Lägg till Telefonbok i Mina verktyg',
      ORDER.title,
      `Lägg till ${ORDER.title} i Mina verktyg`,
      'HR-assistenten',
      'Lägg till HR-assistenten i Mina verktyg',
      REPORT.title,
      `Lägg till ${REPORT.title} i Mina verktyg`,
      'Ny som chef (öppnas i ny flik)',
      'Lägg till Ny som chef i Mina verktyg',
    ]);
    // Back to the views; the arrow chooses the next one in place, and the focus stays on the control.
    await chosen.focus();
    await page.keyboard.press('ArrowRight');
    const next = views(page).getByRole('radio', { name: 'Ny som chef' });
    await expect(next).toBeChecked();
    await expect(next).toBeFocused();
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Visar vyn Ny som chef.'));
    await expectNoAxeViolations(page);
    // The choice replaced the address, so a reload shows the same view, and one step back leaves the entrance.
    await page.reload();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
  });

  test('the way back from a view’s page leads to the same view of the entrance, named by it, with the focus on the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    const telefonbok = card(page, 'link', 'Telefonbok');
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent(`/entrances/chef?view=${NEW_MANAGER_VIEW}`)}`,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', `/entrances/chef?view=${NEW_MANAGER_VIEW}`);
    await back.click();
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(card(page, 'link', 'Telefonbok')).toBeFocused();
    // Back from the view's page by the browser does the same.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await page.goBack();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(card(page, 'link', 'Telefonbok')).toBeFocused();
  });

  test('a figure whose system fails costs its own tile: it says the system does not answer, and the rest of the page stands', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.figures.budget = 'fails';
    entrances.figures.sjukfranvaro = {
      label: 'Sjukfrånvaro',
      tone: 'none',
      unavailable: true,
      observedAt: '2026-11-04T08:00:00.000Z',
    };
    await open(page, MANAGERS_PATH);
    const budget = main(page).getByRole('group', { name: 'Budget: Ekonomisystemet svarar inte' });
    await expect(budget).toBeVisible();
    await expect(budget.getByText('Svarar inte', { exact: true })).toBeVisible();
    await expect(budget.getByText('Värdet kan inte visas just nu.')).toBeVisible();
    const sick = main(page).getByRole('group', { name: 'Sjukfrånvaro: Beslutsstödet svarar inte' });
    await expect(sick.getByText('Senast läst 09:00')).toBeVisible();
    // The figure that answered, and every card, are as they were.
    await expect(card(page, 'link', 'Öppna tillbud 2')).toBeVisible();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(card(page, 'link', 'Telefonbok')).toBeVisible();
    await expect(page.getByRole('alert')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('the page waits for the assistants before it draws its sections: the title stands, the loading is said, then every section comes at once with the assistant in its place, and the focus stays', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    api.handoverAssistants = [hrAssistant];
    entrances.assistants = [HR_ASSISTANT, GUIDE_ASSISTANT];
    const release = entrances.holdAssistants();
    // Not `open`: the held answer keeps the network busy.
    await page.goto(MANAGERS_PATH);
    // The title, its line and "Visa som" are the first answer's: drawn at once.
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    const chosen = views(page).getByRole('radio', { name: 'Chef', exact: true });
    await expect(chosen).toBeChecked();
    // No section yet, and no card: the sections' place is the app's loading shape, said once.
    await expect(sectionHeadings(page)).toHaveCount(0);
    await expect(card(page, 'button', REPORT.title)).toHaveCount(0);
    const loading = main(page).getByRole('status').filter({ hasText: 'Hämtar ingångens innehåll …' });
    // Said as every page's loading is (`ContentSkeleton`, as `loading.spec.ts` holds it): a status in the content's place.
    await expect(loading).toBeAttached();
    await expect(
      main(page)
        .locator('[aria-busy="true"]')
        .filter({ has: page.getByRole('status').filter({ hasText: 'Hämtar ingångens innehåll …' }) })
        .first(),
    ).toBeAttached();
    // A keyboard user in the title's line stays there when the sections come.
    await chosen.focus();
    release();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Fråga om ditt uppdrag', 'Vägledning']);
    await expect(loading).toHaveCount(0);
    await expect(chosen).toBeFocused();
    await expect(page).toHaveTitle(`Chef · ${SITE}`);
    // Every assistant in its place by its order, among the section's items (each card's own target, not its star).
    const verktyg = main(page).getByRole('region', { name: 'Verktyg' });
    const names = await verktyg.locator(TARGETS).evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    expect(names).toEqual(['Telefonbok', ORDER.title, 'HR-assistenten', REPORT.title]);
    await expectNoAxeViolations(page);
    // The card opens a new conversation with that assistant beside it, its own box with the focus; nothing is sent.
    await pressCard(card(page, 'button', 'HR-assistenten'));
    await expect(page).toHaveURL(/\/conversations\/new\?assistant=kunskap%3Ahr$/);
    await expect(page.getByRole('textbox', { name: 'Skriv till HR-assistenten i Kunskapsbanken' })).toBeFocused();
    expect(api.asked).toHaveLength(0);
  });

  test('when the assistants cannot be read, the sections come without them', async ({ page, api }) => {
    const entrances = given(api);
    entrances.assistantsFail = true;
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(card(page, 'button', 'HR-assistenten')).toHaveCount(0);
    await expect(card(page, 'button', REPORT.title)).toBeVisible();
    await expect(main(page).getByRole('status').filter({ hasText: 'Hämtar ingångens innehåll …' })).toHaveCount(0);
  });

  test('a tool of a connected system is a card in its place, its kind and system over its name, and opens its own page with the entrance as the way back', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.tools = [MAILING_ON_ENTRANCE];
    api.tools = new ToolMock();
    await open(page, MANAGERS_PATH);
    const utskick = card(page, 'link', 'Utskick');
    const tools = main(page).getByRole('region', { name: 'Verktyg' });
    // The card's own target is its name; what it is and the editor's line stand on it beside the target.
    await expect(tools.getByText('Verktyg\u00a0· Kommunikation', { exact: true })).toBeVisible();
    await expect(tools.getByText('Ett brev till hushållen i ett område.')).toBeVisible();
    // In its order: the last card of Verktyg, after the near miss.
    await expect(tools.locator(TARGETS).last()).toHaveAccessibleName('Utskick');
    await expectNoAxeViolations(page);
    await utskick.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/^[^?]*\/tools\/communication\/mailing\?from=%2Fentrances%2Fchef/);
    await expect(page.getByRole('heading', { level: 1, name: 'Utskick' })).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', /^\/entrances\/chef/);
    await back.click();
    await expect(card(page, 'link', 'Utskick')).toBeFocused();
  });

  test('when the tools cannot be read, the sections come without them', async ({ page, api }) => {
    const entrances = given(api);
    entrances.tools = [MAILING_ON_ENTRANCE];
    entrances.toolsFail = true;
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(card(page, 'button', 'HR-assistenten')).toBeVisible();
    await expect(card(page, 'link', 'Utskick')).toHaveCount(0);
    await expect(card(page, 'button', REPORT.title)).toBeVisible();
  });

  test('when the tools’ read hangs, the sections come without them once its bound has passed', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.tools = [MAILING_ON_ENTRANCE];
    entrances.holdTools();
    // Not `open`: the held answer keeps the network busy.
    await page.goto(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    await expect(sectionHeadings(page)).toHaveCount(0);
    // The read is bounded (six seconds, as the assistants' is): then the page is drawn, all at once, without the tool.
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning'], { timeout: 10_000 });
    await expect(card(page, 'button', 'HR-assistenten')).toBeVisible();
    await expect(card(page, 'link', 'Utskick')).toHaveCount(0);
    await expect(main(page).getByRole('status').filter({ hasText: 'Hämtar ingångens innehåll …' })).toHaveCount(0);
  });

  test('a row of figures with one slow figure keeps its loading shape and is drawn once, complete', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const release = entrances.holdFigure('budget');
    await page.goto(MANAGERS_PATH);
    const unit = main(page).getByRole('region', { name: 'Din enhet' });
    await expect(unit).toBeVisible();
    await expect(unit).toHaveAttribute('aria-busy', 'true');
    // No tile while one of the row's figures is read, though the others have answered.
    await expect.poll(() => entrances.reads.filter(r => r.includes('/figures/')).length).toBe(4);
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toHaveCount(0);
    await expect(card(page, 'link', 'Öppna tillbud 2')).toHaveCount(0);
    release();
    // Then the whole row at once: every figure with something to show, and none that answered nothing.
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toBeVisible();
    await expect(unit.getByRole('group', { name: /^Utfall mot budget 98 %/ })).toBeVisible();
    await expect(card(page, 'link', 'Öppna tillbud 2')).toBeVisible();
    await expect(unit.getByText('Bemanning')).toHaveCount(0);
    await expect(unit).not.toHaveAttribute('aria-busy', 'true');
    await expectNoAxeViolations(page);
  });

  test('a row whose figures all answer nothing is not drawn, nor its section', async ({ page, api }) => {
    const entrances = given(api);
    for (const key of Object.keys(entrances.figures)) entrances.figures[key] = null;
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Verktyg', 'Vägledning']);
    await expect(main(page).getByRole('region', { name: 'Din enhet' })).toHaveCount(0);
  });

  test('a figure that never answers ends as "Svarar inte" within the bound, and its row is drawn with it', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    // Never let go: the page's own bound ends the read.
    entrances.holdFigure('budget');
    await page.goto(MANAGERS_PATH);
    await expect(main(page).getByRole('region', { name: 'Din enhet' })).toHaveAttribute('aria-busy', 'true');
    const budget = main(page).getByRole('group', { name: 'Budget: Ekonomisystemet svarar inte' });
    await expect(budget).toBeVisible({ timeout: 9_000 });
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toBeVisible();
  });

  test('once drawn the page stays put: later answers and a change notice put in or take away nothing above or around the last card', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    const last = main(page).getByText('Kommunens introduktionsutbildning för nya chefer.');
    const before = (await last.boundingBox())!;
    // What would move the page if it were drawn again now: an assistant with a section of its own, and a figure that
    // answers nothing.
    entrances.assistants = [HR_ASSISTANT, GUIDE_ASSISTANT];
    entrances.figures.sjukfranvaro = null;
    const reread = page.waitForResponse(r => r.url().endsWith('/api/entrances/chef/assistants'));
    await changeNotice(page, api);
    await reread;
    await page.waitForLoadState('networkidle');
    expect((await last.boundingBox())!.y).toBe(before.y);
    await expect(main(page).getByRole('region', { name: 'Fråga om ditt uppdrag' })).toHaveCount(0);
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toBeVisible();
    // The later answer is the page's the next time it is drawn: another view and back.
    await views(page).getByRole('radio', { name: 'Ny som chef' }).click();
    await views(page).getByRole('radio', { name: 'Chef', exact: true }).click();
    await expect(main(page).getByRole('region', { name: 'Fråga om ditt uppdrag' })).toBeVisible();
  });

  test('from the menu to the entrance: Verktyg lists it under Ingångar, its page opens, and a view opened from it keeps it named as where the person is', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, '/');
    const menu = await openTools(page);
    await menu.getByRole('group', { name: 'Ingångar' }).getByRole('menuitem', { name: 'Chef' }).click();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    const button = pagesNav(page).getByRole('button', { name: 'Chef', exact: true });
    await expect(button).toBeVisible();
    // A view's page opened from the entrance stands on it, as one opened from a tool stands on the tool.
    const telefonbok = card(page, 'link', 'Telefonbok');
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await expect(button).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('a view the address names that is gone gives way to the one that opens first, in the address too', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, `${MANAGERS_PATH}?view=borttagen`);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    // The address no longer names a view that is not shown: the one that opens first needs none.
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
  });

  test('a link on the address Clew is served at says the site’s name, not the host every page has', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const guidance = entrances.readings.chef!.views[0]!.sections.find(s => s.key === 'vagledning')!;
    guidance.items.push({
      kind: 'link',
      key: 'chefsstod',
      ref: 'link:http://localhost:4173/intranat/chefsstod',
      order: 1,
      address: 'http://localhost:4173/intranat/chefsstod',
      name: 'Chefsstöd',
    });
    await open(page, MANAGERS_PATH);
    await expect(card(page, 'link', 'Chefsstöd (öppnas i ny flik)')).toBeVisible();
    await expect(main(page).getByText(`Länk · ${SITE}`)).toBeVisible();
    await expect(main(page).getByText('Länk · localhost')).toHaveCount(0);
    // A link out to another site still says its host.
    await expect(main(page).getByText('Länk · kompetens.example.se')).toBeVisible();
  });

  test('an address the reader may not read is the page’s own “finns inte”, which tells nothing of an entrance', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, '/entrances/kommunikation');
    await expect(page.getByRole('heading', { level: 1, name: 'Ingången finns inte' })).toBeVisible();
    await expect(page).toHaveTitle(`Ingången finns inte · ${SITE}`);
    await expect(
      main(page).getByText(
        'Det finns ingen sådan ingång som du kan läsa, eller så har du inte längre tillgång till den.',
      ),
    ).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Till startsidan' })).toHaveAttribute('href', '/');
    await expect(views(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('Fråga AI asks about the entrance with the entrance and the view shown standing open: the request names them and nothing the page shows', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await page.getByRole('button', { name: 'Fråga AI', exact: true }).click();
    const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
    const box = pane.getByRole('textbox', { name: 'Skriv din fråga om chef' });
    await expect(box).toBeFocused();
    // The view stays the one shown while the pane stands beside the page.
    await expect(page).toHaveURL(new RegExp(`\\?view=${NEW_MANAGER_VIEW}&ask=1$`));
    const standing = { kind: 'page', page: 'entrance:chef', part: NEW_MANAGER_VIEW };
    // What the pane may fill in is asked with the same: an entrance has nothing to fill in, and says so by no list.
    await expect.poll(() => api.reachAsked).toContainEqual({ thing: standing });
    await expect(pane.getByRole('list')).toHaveCount(0);
    await box.fill('Vad kan jag göra här?');
    await box.press('Enter');
    await expect.poll(() => api.asked.length).toBe(1);
    const asked = api.asked[0]!;
    // The entrance by its subject's key and the view by its key (D136 item 1): the server reads what is on it for the
    // reader. One conversation about the entrance, whichever view; Clew's own turn, never another system's assistant.
    expect(asked.thing).toEqual(standing);
    expect(asked.page).toEqual({ subject: 'entrance:chef', label: 'Om Chef' });
    expect(asked.own).toBe(true);
    expect(asked.chips ?? []).toEqual([]);
    expect(asked.beside).toBeUndefined();
    // Nothing the page shows goes with the question: no card's name, no line, no address.
    for (const shown of ['Telefonbok', 'Din första tid', 'kompetens.example.se'])
      expect(JSON.stringify(asked)).not.toContain(shown);
    await expectNoAxeViolations(page);
  });
});

test.describe('a star on every card of an entrance (board 10), and "Redigera" for whoever keeps it (board 1)', () => {
  test.use({ viewport: desktop });

  test('a star is pressed from what the read says; Tab reaches a card and then its star, which acts on its own, is said and is kept', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.star('chef', 'view:phonebook.directory');
    await open(page, MANAGERS_PATH);
    // Pressed where the read says it is starred, and named for what a press does.
    const telefonbok = star(page, 'Telefonbok');
    await expect(telefonbok).toHaveAccessibleName('Ta bort Telefonbok från Mina verktyg');
    await expect(telefonbok).toHaveAttribute('aria-pressed', 'true');
    for (const name of [
      'Sjukfrånvaro',
      'Utfall mot budget',
      'Öppna tillbud',
      ORDER.title,
      'HR-assistenten',
      'Ny som chef',
    ])
      await expect(star(page, name)).toHaveAttribute('aria-pressed', 'false');
    // On a link out, the mark of a link out stands before the star.
    const out = main(page).getByRole('region', { name: 'Vägledning' });
    const [mark, outStar] = [
      (await out.locator('svg').first().boundingBox())!,
      (await star(page, 'Ny som chef').boundingBox())!,
    ];
    expect(mark.x).toBeLessThan(outStar.x);
    await expectNoAxeViolations(page);

    // The keyboard: the card's own target, then its star.
    const order = card(page, 'button', ORDER.title);
    await order.focus();
    await page.keyboard.press('Tab');
    const orderStar = star(page, ORDER.title);
    await expect(orderStar).toBeFocused();
    // Pressing the star stars the thing, says so, keeps the focus, and never follows the card (no dialog, no page).
    await page.keyboard.press('Space');
    await expect(orderStar).toHaveAttribute('aria-pressed', 'true');
    await expect(orderStar).toHaveAccessibleName(`Ta bort ${ORDER.title} från Mina verktyg`);
    await expect(orderStar).toBeFocused();
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Tillagd i Mina verktyg'));
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect
      .poll(() => entrances.starWrites)
      .toEqual([{ entrance: 'chef', ref: `action:${ORDER.capability}`, starred: true }]);
    // A figure's star, by a click on the tile that leads to a page: the tile is not followed.
    await star(page, 'Sjukfrånvaro').click();
    await expect(star(page, 'Sjukfrånvaro')).toHaveAttribute('aria-pressed', 'true');
    await expect(page).toHaveURL(MANAGERS_PATH);
    // Taken away with Enter: said, and the thing is no longer among the stars.
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(telefonbok).toHaveAttribute('aria-pressed', 'false');
    await expect(telefonbok).toHaveAccessibleName('Lägg till Telefonbok i Mina verktyg');
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Borttagen från Mina verktyg'));
    await expect
      .poll(() => entrances.stars.map(s => s.ref))
      .toEqual([`action:${ORDER.capability}`, 'figure:qlik/sick-leave']);
    await expectNoAxeViolations(page);
    // The server keeps them: a reload draws them pressed.
    await page.reload();
    await expect(star(page, ORDER.title)).toHaveAttribute('aria-pressed', 'true');
    await expect(star(page, 'Sjukfrånvaro')).toHaveAttribute('aria-pressed', 'true');
    await expect(star(page, 'Telefonbok')).toHaveAttribute('aria-pressed', 'false');
  });

  test('a star the server refuses is put back and why is said in its card; a thing gone is said in words', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    const verktyg = main(page).getByRole('region', { name: 'Verktyg' });
    // The 25th star.
    entrances.starRefusal = { status: 400, error: FAVOURITES_FULL };
    await star(page, 'Telefonbok').click();
    const refusal = verktyg.getByRole('alert').filter({ hasText: FAVOURITES_FULL });
    await expect(refusal).toBeVisible();
    await expect(star(page, 'Telefonbok')).toHaveAttribute('aria-pressed', 'false');
    await expect(star(page, 'Telefonbok')).toBeFocused();
    await expectNoAxeViolations(page);
    // Pressed again, the refusal goes; this time the thing is no longer the reader's to star.
    entrances.starRefusal = { status: 404, error: UNKNOWN };
    await star(page, 'Telefonbok').click();
    await expect(refusal).toHaveCount(0);
    await expect(verktyg.getByRole('alert').filter({ hasText: 'Det här finns inte längre i ingången.' })).toBeVisible();
    await expect(verktyg.getByText(UNKNOWN)).toHaveCount(0);
    await expect(star(page, 'Telefonbok')).toHaveAttribute('aria-pressed', 'false');
    // A figure's refusal is said under its tile.
    entrances.starRefusal = { status: 400, error: FAVOURITES_FULL };
    await star(page, 'Utfall mot budget').click();
    await expect(
      main(page).getByRole('region', { name: 'Din enhet' }).getByRole('alert').filter({ hasText: FAVOURITES_FULL }),
    ).toBeVisible();
    await expect(star(page, 'Utfall mot budget')).toHaveAttribute('aria-pressed', 'false');
    expect(entrances.stars).toEqual([]);
  });

  test('a starred figure whose system answers no figure is drawn with its star, in the words of a figure that did not answer, and stays when its star is taken away', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.star('chef', 'figure:hr/staffing');
    await open(page, MANAGERS_PATH);
    const tile = main(page).getByRole('group', { name: 'Bemanning: Bemanningssystemet svarar inte' });
    await expect(tile).toBeVisible();
    await expect(tile.getByText('Värdet kan inte visas just nu.')).toBeVisible();
    const kept = star(page, 'Bemanning');
    await expect(kept).toHaveAttribute('aria-pressed', 'true');
    await expectNoAxeViolations(page);
    await kept.focus();
    await page.keyboard.press('Enter');
    await expect(kept).toHaveAttribute('aria-pressed', 'false');
    // The page stays put: the tile and the focus on its star stay.
    await expect(tile).toBeVisible();
    await expect(kept).toBeFocused();
    await expect.poll(() => entrances.stars).toEqual([]);
  });

  test('one request per star at a time: a second press waits for the first, and the server’s stars are drawn once it has answered', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    const release = entrances.holdStars();
    const telefonbok = star(page, 'Telefonbok');
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('Enter');
    // Drawn as pressed and then not, at once; one request on its way.
    await expect(telefonbok).toHaveAttribute('aria-pressed', 'false');
    await expect.poll(() => entrances.starWrites.length).toBe(1);
    await page.waitForTimeout(300);
    expect(entrances.starWrites).toHaveLength(1);
    release();
    // Then the state last wanted.
    await expect.poll(() => entrances.starWrites.map(w => w.starred)).toEqual([true, false]);
    await expect.poll(() => entrances.stars).toEqual([]);
    await expect(telefonbok).toHaveAttribute('aria-pressed', 'false');
    // The answer's stars are the server's: one starred elsewhere since the page was read is drawn pressed too.
    entrances.stars.push({ entrance: 'chef', ref: `action:${ORDER.capability}` });
    await star(page, 'HR-assistenten').click();
    await expect(star(page, 'HR-assistenten')).toHaveAttribute('aria-pressed', 'true');
    await expect(star(page, ORDER.title)).toHaveAttribute('aria-pressed', 'true');
  });

  test('"Redigera" stands for whoever keeps the entrance, between "Visa som" and "Fråga AI", and leads to its workspace; a reader who keeps nothing has none', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    await expect(main(page).getByRole('link', { name: 'Redigera' })).toHaveCount(0);
    entrances.readings.chef!.keeps = true;
    await open(page, MANAGERS_PATH);
    const edit = main(page).getByRole('link', { name: 'Redigera' });
    await expect(edit).toHaveAttribute('href', '/admin/entrances/chef');
    const [control, button, ask] = [
      (await views(page).boundingBox())!,
      (await edit.boundingBox())!,
      (await main(page).getByRole('button', { name: 'Fråga AI', exact: true }).boundingBox())!,
    ];
    expect(button.x).toBeGreaterThan(control.x + control.width);
    expect(ask.x).toBeGreaterThan(button.x + button.width);
    expect(Math.abs(button.y + button.height / 2 - (control.y + control.height / 2))).toBeLessThan(4);
    // The keyboard: the views, then Redigera, then Fråga AI.
    await views(page).getByRole('radio', { name: 'Chef', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(edit).toBeFocused();
    await page.keyboard.press('Tab');
    expect((await focused(page)).text).toBe('Fråga AI');
    await expectNoAxeViolations(page);
  });
});

test.describe('an action on an entrance, about nobody', () => {
  test.use({ viewport: desktop });

  test('its card opens the action dialog: the action’s title, its system alone under it, the required asks marked; Esc and Avbryt send nothing and give the focus back to the card', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    const button = card(page, 'button', ORDER.title);
    await pressCard(button);
    const dialog = dialogOf(page, ORDER.title);
    await expect(dialog).toBeVisible();
    // About nobody: the line under the title is the system's name alone.
    await expect(dialog.getByText('IT-tjänster', { exact: true })).toBeVisible();
    await expect(dialog.getByText(/IT-tjänster ·/)).toHaveCount(0);
    await expect(dialog.getByRole('textbox', { name: /^Den nya medarbetarens namn/ })).toHaveAttribute(
      'aria-required',
      'true',
    );
    await expect(dialog.getByRole('radiogroup', { name: /^Utrustning/ })).toHaveAttribute('aria-required', 'true');
    await expect(dialog.getByRole('textbox', { name: /^Meddelande till IT/ })).not.toHaveAttribute(
      'aria-required',
      'true',
    );
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeVisible();
    await dialog.getByRole('button', { name: 'Avbryt' }).click();
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    // Nothing was read or sent, and the page stayed.
    expect(entrances.effects).toEqual([]);
    expect(entrances.decided).toEqual([]);
    expect(entrances.started).toEqual([]);
    await expect(page).toHaveURL(MANAGERS_PATH);
  });

  test('an execute: Nästa takes the focus to what happens, a refusal lands on its field, and the last button decides and opens the work item with the entrance as its way back', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, MANAGERS_PATH);
    await pressCard(card(page, 'button', ORDER.title));
    const dialog = dialogOf(page, ORDER.title);
    const name = dialog.getByRole('textbox', { name: /^Den nya medarbetarens namn/ });
    await name.fill('Lina Berg');
    await dialog.getByRole('radio', { name: 'Bärbar dator och telefon' }).check();
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    await expect(dialog.getByRole('heading', { name: `När du trycker ${ORDER.title}` })).toBeFocused();
    await expect(dialog.getByRole('list', { name: 'Det här händer' })).toContainText(
      'En beställning läggs i IT-tjänster',
    );
    await expect(dialog.getByRole('list', { name: 'Det här händer' })).toContainText(
      'Lina Berg, Bärbar dator och telefon',
    );
    expect(entrances.effects).toEqual([{ capability: ORDER.capability, values: { name: 'Lina Berg', kit: 'laptop' } }]);
    expect(entrances.decided).toEqual([]);
    await expectNoAxeViolations(page);
    // A refusal that names a field is placed on it, with the focus there.
    const refusal = 'Den nya medarbetarens namn: det finns redan en beställning för Lina Berg.';
    entrances.refusal = refusal;
    await dialog.getByRole('button', { name: ORDER.title, exact: true }).click();
    await expect.poll(() => entrances.decided.length).toBe(1);
    await expect(name).toBeFocused();
    await expect(dialog.getByText(refusal).first()).toBeVisible();
    await expectNoAxeViolations(page);
    // Again: the last button decides, and the work item opens on its page with the entrance as the way back.
    await name.fill('Lina Bergström');
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    await dialog.getByRole('button', { name: ORDER.title, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(entrances.decided.at(-1)).toEqual({
      capability: ORDER.capability,
      values: { name: 'Lina Bergström', kit: 'laptop' },
    });
    expect(entrances.started).toEqual([]);
    await expect(page).toHaveURL(`/items/action-servicedesk-newcomer-2?from=${encodeURIComponent(MANAGERS_PATH)}`);
    await expect(page.getByRole('heading', { level: 1, name: ORDER.title })).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', MANAGERS_PATH);
  });

  test('a propose: what it asks, then its description as what happens, and its last button starts its work item', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    await open(page, `${MANAGERS_PATH}?view=chef`);
    await pressCard(card(page, 'button', REPORT.title));
    const dialog = dialogOf(page, REPORT.title);
    await expect(dialog.getByText('Avvikelsesystemet', { exact: true })).toBeVisible();
    // Nästa with the required answer missing says so on its field.
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    const what = dialog.getByRole('textbox', { name: /^Vad hände/ });
    await expect(what).toBeFocused();
    await what.fill('En elev halkade i trappan.');
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    await expect(dialog.getByRole('heading', { name: `När du trycker ${REPORT.title}` })).toBeFocused();
    await expect(dialog.getByRole('list', { name: 'Det här händer' })).toContainText(REPORT.description);
    await dialog.getByRole('button', { name: REPORT.title, exact: true }).click();
    await expect(dialog).toBeHidden();
    expect(entrances.started).toEqual([
      { capability: REPORT.capability, values: { what: 'En elev halkade i trappan.' } },
    ]);
    expect(entrances.decided).toEqual([]);
    await expect(page).toHaveURL(
      `/items/action-incidents-reportNearMiss-1?from=${encodeURIComponent(`${MANAGERS_PATH}?view=chef`)}`,
    );
    await expect(page.getByRole('heading', { level: 1, name: REPORT.title })).toBeVisible();
  });
});

test.describe('an action on an entrance whose list is read when it is pressed', () => {
  test.use({ viewport: desktop });

  test('an action switched off since the page was drawn says so where its card is, and the focus stays on the card', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    // The page lists the action (the entrance was read before it was switched off); the reader may no longer start it.
    entrances.actions = [REPORT];
    await open(page, MANAGERS_PATH);
    const button = card(page, 'button', ORDER.title);
    await pressCard(button);
    const refusal = main(page).getByRole('alert').filter({ hasText: 'Åtgärden går inte att starta längre.' });
    await expect(refusal).toBeVisible();
    await expect(button).toBeFocused();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // Said where the card is, and only there: no toast says it.
    await expect(
      page.getByRole('region', { name: 'Aviseringar' }).getByText('Åtgärden går inte att starta längre.'),
    ).toHaveCount(0);
    // It stays until the card is pressed again; another card is not touched.
    await expect(refusal).toBeVisible();
    await expect(main(page).getByRole('alert')).toHaveCount(1);
    await expectNoAxeViolations(page);
    expect(entrances.effects).toEqual([]);
    expect(entrances.decided).toEqual([]);
  });

  test('while the actions the reader may start are read, the pressed card says it is busy, and its dialog opens once they are', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const release = entrances.holdActions();
    // Not `open`: the held answer keeps the network busy.
    await page.goto(MANAGERS_PATH);
    const button = card(page, 'button', ORDER.title);
    await expect(button).toBeAttached();
    await pressCard(button);
    const busy = main(page).getByLabel('Öppnar åtgärden');
    await expect(busy).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // A second press meanwhile does nothing more.
    await button.press('Enter');
    release();
    await expect(dialogOf(page, ORDER.title)).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(1);
    await expect(busy).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(button).toBeFocused();
  });
});

/**
 * "Visa som" with six views (the contract allows six of 40 letters): segments while every name fits whole, else a
 * selector of the same name, so no view's name is ever cut (1.4.10). The review of 2026-12-02 found the segments cut to
 * "C… N… R…" on a phone.
 */
test.describe('an entrance with six views', () => {
  const six = (api: MockApi) => {
    const entrances = given(api);
    entrances.readings.chefer = sixViewsEntrance();
    return entrances;
  };
  const path = '/entrances/chefer';

  test('at 1440 px the views are segments on the title’s line, every name whole', async ({ page, api }) => {
    six(api);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, path);
    await expect(views(page).getByRole('radio')).toHaveText(SIX_VIEWS);
    await expect(main(page).getByRole('combobox', { name: 'Visa som' })).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  for (const size of [
    { width: 390, height: 844 },
    { width: narrow.width, height: narrow.height },
  ])
    test(`at ${size.width} px "Visa som" is a selector under the title, every name whole, and a choice is said and kept in the address`, async ({
      page,
      api,
    }) => {
      six(api);
      await page.setViewportSize(size);
      await open(page, path);
      await expect(views(page)).toHaveCount(0);
      const selector = main(page).getByRole('combobox', { name: 'Visa som' });
      await expect(selector).toBeVisible();
      await expect(selector).toContainText('Chef');
      const title = (await page.getByRole('heading', { level: 1, name: 'Chefer' }).boundingBox())!;
      expect((await selector.boundingBox())!.y).toBeGreaterThan(title.y + title.height);
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      await selector.click();
      await page.getByRole('option', { name: 'Enhetschef i äldreomsorgen' }).click();
      await expect(page).toHaveURL(`${path}?view=v4`);
      await expect(sectionHeadings(page)).toHaveText(['Stöd för enhetschef i äldreomsorgen']);
      await expect
        .poll(() => announcements(page))
        .toContainEqual(expect.stringContaining('Visar vyn Enhetschef i äldreomsorgen.'));
      await expect(selector).toContainText('Enhetschef i äldreomsorgen');
      expect(await reflowProblems(page)).toEqual([]);
    });
});

test.describe('an audience entrance on a narrow screen', () => {
  test('on a phone the view control stands under the title at the column’s width, and the cards are one column', async ({
    page,
    api,
  }) => {
    given(api);
    await page.setViewportSize(phone);
    await open(page, MANAGERS_PATH);
    const title = (await page.getByRole('heading', { level: 1, name: 'Chef', exact: true }).boundingBox())!;
    const control = (await views(page).boundingBox())!;
    expect(control.y).toBeGreaterThan(title.y + title.height);
    const [a, b] = [
      (await main(page).getByText('Verktyg · Telefonboken').boundingBox())!,
      (await main(page).getByText('Verktyg · IT-tjänster').boundingBox())!,
    ];
    expect(b.y).toBeGreaterThan(a.y);
    expect(Math.abs(b.x - a.x)).toBeLessThan(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('at 320 px "Redigera" stands under the title with "Visa som", and the cards with their stars reflow with nothing cut', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.readings.chef!.keeps = true;
    entrances.star('chef', 'view:phonebook.directory', 'figure:qlik/sick-leave');
    await page.setViewportSize(narrow);
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    const title = (await page.getByRole('heading', { level: 1, name: 'Chef', exact: true }).boundingBox())!;
    const edit = (await main(page).getByRole('link', { name: 'Redigera' }).boundingBox())!;
    expect(edit.y).toBeGreaterThan(title.y + title.height);
    await expect(star(page, 'Telefonbok')).toHaveAttribute('aria-pressed', 'true');
    await expect(star(page, 'Sjukfrånvaro')).toHaveAttribute('aria-pressed', 'true');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // A star pressed on a phone's width is said as on a wide one, and the reflow holds with the change.
    await star(page, 'HR-assistenten').click();
    await expect(star(page, 'HR-assistenten')).toHaveAttribute('aria-pressed', 'true');
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('a tool placed among the figures stands as one cell in their row, as the workspace draws it, and reflows at 320 px', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    const entrances = given(api);
    const [unit, tools] = entrances.readings.chef!.views[0]!.sections;
    const phonebook = tools!.items.shift()!;
    unit!.items.splice(2, 0, { ...phonebook, order: 1.5 });
    await open(page, MANAGERS_PATH);
    const region = main(page).getByRole('region', { name: 'Din enhet', exact: true });
    await expect(region.getByRole('link', { name: 'Telefonbok', exact: true })).toBeVisible();
    await expect(region.getByRole('link', { name: 'Sjukfrånvaro 6,2 %, Bevaka' })).toBeVisible();
    // The figures that answer and the tool, one row: the tool third among them at a figure's width (a figure that
    // answered nothing is left out, as on every entrance).
    const cells = await cellsOf(region);
    expect(cells).toHaveLength(4);
    for (const cell of cells) {
      expect(Math.abs(cell.width - cells[0]!.width)).toBeLessThan(1);
      expect(Math.abs(cell.y - cells[0]!.y)).toBeLessThan(1);
    }
    const phonebookCell = await region
      .getByText('Kollegor, enheter och kontaktvägar.')
      .evaluate(el => el.getBoundingClientRect().x);
    expect(phonebookCell).toBeGreaterThan(cells[2]!.x);
    expect(phonebookCell).toBeLessThan(cells[3]!.x);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.setViewportSize(narrow);
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('reflows at 320 px with nothing cut, the figures one under the other', async ({ page, api }) => {
    given(api);
    await page.setViewportSize(narrow);
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    expect(await reflowProblems(page)).toEqual([]);
    const [sick, budget] = [
      (await card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka').locator('..').boundingBox())!,
      (await main(page)
        .getByRole('group', { name: /^Utfall mot budget/ })
        .boundingBox())!,
    ];
    expect(budget.y).toBeGreaterThan(sick.y);
    await expectNoAxeViolations(page);
    // A click, whose choice the router draws in a transition: the state is read once it has been drawn.
    await views(page).getByRole('radio', { name: 'Ny som chef' }).click();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    expect(await reflowProblems(page)).toEqual([]);
  });
});
