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
  openSearch,
  openSettings,
  palette,
  personButton,
  phone,
  trail,
  reflowProblems,
  tabTo,
  test,
  type MockApi,
} from './support';
import { hrAssistant, user } from './data';
import { MAILING_ON_ENTRANCE, ToolMock } from './source-tools';
import {
  EntranceMock,
  GUIDE_ASSISTANT,
  HR_ASSISTANT,
  MANAGERS_PATH,
  NEW_MANAGER_VIEW,
  ORDER,
  REPORT,
  SIX_VIEWS,
  managersEntrance,
  sixViewsEntrance,
} from './entrances';

/**
 * An audience entrance as its reader meets it (D165 items 2, 5 and 8; canvas boards 10, 11 and 13, and 18 and 19 for
 * the managers' entrance, whose assumed content the mock holds): `/entrances/<slug>`, a board as Start is. The name and
 * its line, "Vy" with the view shown chosen and a chosen view in the address, the view's sections under their headings,
 * and an item per card: a key figure read after the page's first answer, one request per figure, a view that opens on
 * its page with the entrance at the same view as its way back, a link out, an action that opens the action dialog, and
 * another system's assistant whose card comes when the assistants answer. "Visa som" is the person menu's, for a person
 * with two assignments or more, and decides which view opens first; "Vy" is the entrance's own choice of every view the
 * reader has, and a view named in the address wins (D167 item 6, the product owner 2026-12-04). An address the reader
 * may not read is the page's own "finns inte". Axe, keyboard and reflow at 320 px.
 */
const main = (page: Page) => page.getByRole('main');
/** "Vy", the entrance's own choice of its views, as segments. */
const views = (page: Page) => main(page).getByRole('radiogroup', { name: 'Vy', exact: true });
/** "Vy" as segments or as a selector, whichever the page draws. */
const anyViews = (page: Page) => views(page).or(main(page).getByRole('combobox', { name: 'Vy', exact: true }));
/** A control on the page named "Visa som", which is the person menu's name alone (D167 item 6). */
const visaSomOnPage = (page: Page) =>
  main(page)
    .getByRole('radiogroup', { name: 'Visa som' })
    .or(main(page).getByRole('combobox', { name: 'Visa som' }));
/** "Visa som" in the person menu (D167 item 6): the group in the settings the person on the band opens. */
const viewAs = (settings: Locator) => settings.getByRole('radiogroup', { name: 'Visa som' });
/** A second assignment of the test person, a manager of the school, as an employee of Hagaskolan (D135, D149). */
const HAGA = { unitId: 'unit-haga', unitLabel: 'Hagaskolan', role: 'employee' as const };
/**
 * The test person with two assignments, and the managers' entrance as the server answers it for them: for each of the
 * session's own assignments the view that opens first, "Chef" as the school's manager, "Ny som chef" as Hagaskolan's.
 */
function twoAssignments(api: MockApi) {
  api.assignments = [{ unitId: user.unitId, unitLabel: user.unitLabel, role: 'manager' }, HAGA];
  const entrances = given(api);
  entrances.readings.chef = {
    ...managersEntrance(),
    opensFirstAs: [
      { unitId: user.unitId, view: 'chef' },
      { unitId: HAGA.unitId, view: NEW_MANAGER_VIEW },
    ],
  };
  return entrances;
}
/** Chooses under "Visa som" with a pointer, and closes the settings onto the person. */
async function chooseViewAs(page: Page, unit: string) {
  const settings = await openSettings(page);
  await viewAs(settings).getByRole('radio', { name: unit }).click();
  await page.keyboard.press('Escape');
  await expect(settings).toBeHidden();
}
const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name });
/** A card's own target, by its name: the link or the button Astryx's clickable card holds. */
const card = (page: Page, role: 'link' | 'button', name: string) => main(page).getByRole(role, { name, exact: true });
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
    // "Vy" on the title's line, with the view that opens first for the reader chosen; nothing on the page is named
    // "Visa som", which is the person menu's (D167 item 6).
    await expect(views(page).getByRole('radio')).toHaveCount(2);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).not.toBeChecked();
    await expect(visaSomOnPage(page)).toHaveCount(0);
    const [titleBox, control] = [
      (await page.getByRole('heading', { level: 1, name: 'Chef', exact: true }).boundingBox())!,
      (await views(page).boundingBox())!,
    ];
    expect(control.x).toBeGreaterThan(titleBox.x + titleBox.width);
    await expect(page).toHaveURL(MANAGERS_PATH);
    // The sections in order, each a heading with the editor's line. The section that holds only an assistant the
    // reader may not ask, and the figure whose system answers none, are not drawn: nothing stands in their place.
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(main(page).getByText('Skönsmons skola, 34 medarbetare.')).toBeVisible();
    await expect(main(page).getByText('Bemanning')).toHaveCount(0);
    await expect(main(page).getByText('Fråga om ditt uppdrag')).toHaveCount(0);
    // The figures as Hem's tiles: a value with its status in words, the way to the view it counts where there is one.
    await expect(card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka')).toHaveAttribute(
      'href',
      `/tools/qlik.sickLeaveByUnit?title=Sjukfr%C3%A5nvaro+per+enhet&from=${encodeURIComponent(MANAGERS_PATH)}`,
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
    // Every card is the one service card (D167 item 7): its name a heading under its section's, the editor's line, and
    // the whole card its one target, named by its name.
    await expect(card(page, 'link', 'Telefonbok')).toHaveAttribute(
      'href',
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent(MANAGERS_PATH)}`,
    );
    await expect(main(page).getByRole('heading', { level: 3, name: 'Telefonbok', exact: true })).toBeVisible();
    await expect(main(page).getByText('Kollegor, enheter och kontaktvägar.')).toBeVisible();
    await expect(card(page, 'button', ORDER.title)).toBeVisible();
    await expect(main(page).getByRole('heading', { level: 3, name: ORDER.title, exact: true })).toBeVisible();
    await expect(card(page, 'button', 'HR-assistenten')).toBeVisible();
    const out = card(page, 'link', 'Ny som chef (öppnas i ny flik)');
    await expect(out).toHaveAttribute('href', 'https://kompetens.example.se/ny-som-chef');
    await expect(out).toHaveAttribute('target', '_blank');
    // No owner or state is set on these cards: none has a rule or a badge under it.
    await expect(main(page).getByText(/^Ägs av /)).toHaveCount(0);
    // The menu under Verktyg is unchanged (D165 item 8), and nothing is marked in the row.
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(desktop.width);
    await expectNoAxeViolations(page);
  });

  test('keyboard: one stop for "Vy", then Fråga om sidan, then the figures and the cards in their order; an arrow chooses the other view, which is said, kept in the address and on a reload, with the focus kept on "Vy"', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MANAGERS_PATH);
    const chosen = views(page).getByRole('radio', { name: 'Chef', exact: true });
    await tabTo(page, chosen);
    const stops: string[] = [];
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press('Tab');
      stops.push((await focused(page)).text);
    }
    expect(stops).toEqual([
      'Fråga om sidan',
      'Sjukfrånvaro 6,2 %, Bevaka',
      'Öppna tillbud 2',
      'Telefonbok',
      ORDER.title,
      'HR-assistenten',
      REPORT.title,
      'Ny som chef (öppnas i ny flik)',
    ]);
    // Back to "Vy"; the arrow chooses the next view in place, and the focus stays on the control.
    await chosen.focus();
    await page.keyboard.press('ArrowRight');
    const next = views(page).getByRole('radio', { name: 'Ny som chef' });
    await expect(next).toBeChecked();
    await expect(next).toBeFocused();
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Visar vyn Ny som chef.'));
    await expectNoAxeViolations(page);
    // The choice replaced the address, so a reload shows the same view.
    await page.reload();
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    // Back to the view that opens first: the address names none again, and the view is said once.
    await views(page).getByRole('radio', { name: 'Ny som chef' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeFocused();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Visar vyn Chef.'));
    expect((await announcements(page)).filter(a => a.includes('Visar vyn Chef.'))).toHaveLength(1);
  });

  test('the way back from a view’s page leads to the entrance, named by it, at the view the choice under "Visa som" shows, with the focus on the card', async ({
    page,
    api,
  }) => {
    twoAssignments(api);
    await open(page, MANAGERS_PATH);
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    const telefonbok = card(page, 'link', 'Telefonbok');
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent(MANAGERS_PATH)}`,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', MANAGERS_PATH);
    await back.click();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(card(page, 'link', 'Telefonbok')).toBeFocused();
    // Back from the view's page by the browser does the same.
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await page.goBack();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(card(page, 'link', 'Telefonbok')).toBeFocused();
  });

  test('the way back from a view’s page leads to the view chosen under "Vy", named in the address, with the focus on the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MANAGERS_PATH);
    await views(page).getByRole('radio', { name: 'Ny som chef' }).click();
    const at = `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`;
    await expect(page).toHaveURL(at);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    const telefonbok = card(page, 'link', 'Telefonbok');
    await expect(telefonbok).toHaveAttribute(
      'href',
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent(at)}`,
    );
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', at);
    await back.click();
    await expect(page).toHaveURL(at);
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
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
    // The title, its line and "Vy" are the first answer's: drawn at once, with the door on the title's line.
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    const door = page.getByRole('button', { name: 'Fråga om sidan', exact: true });
    await expect(door).toBeVisible();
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
    await door.focus();
    release();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Fråga om ditt uppdrag', 'Vägledning']);
    await expect(loading).toHaveCount(0);
    await expect(door).toBeFocused();
    await expect(page).toHaveTitle(`Chef · ${SITE}`);
    // Every assistant in its place by its order, among the section's items.
    const verktyg = main(page).getByRole('region', { name: 'Verktyg' });
    const names = await verktyg
      .locator('a[aria-label], button[aria-label]')
      .evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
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

  test('a tool of a connected system is a card in its place, its name a heading with the editor’s line, and opens its own page with the entrance as the way back', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    entrances.tools = [MAILING_ON_ENTRANCE];
    api.tools = new ToolMock();
    await open(page, MANAGERS_PATH);
    const utskick = card(page, 'link', 'Utskick');
    const tools = main(page).getByRole('region', { name: 'Verktyg' });
    // The card's own target is its name; its name as a heading and the editor's line stand on it beside the target.
    await expect(tools.getByRole('heading', { level: 3, name: 'Utskick', exact: true })).toBeVisible();
    await expect(tools.getByText('Ett brev till hushållen i ett område.')).toBeVisible();
    // In its order: the last card of Verktyg, after the near miss.
    await expect(tools.getByRole('link').or(tools.getByRole('button')).last()).toHaveAccessibleName('Utskick');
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
    const entrances = twoAssignments(api);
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
    // The later answer is the page's the next time it is drawn: another view, by another choice under "Visa som", and
    // back.
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await chooseViewAs(page, user.unitLabel);
    await expect(main(page).getByRole('region', { name: 'Fråga om ditt uppdrag' })).toBeVisible();
  });

  test('from the palette to the entrance: it is listed under Ingångar, its page opens with its trail from Start, and a view opened from it names it as the way back (D167 item 3)', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, '/');
    await openSearch(page);
    await palette(page)
      .getByRole('group', { name: 'Ingångar', exact: true })
      .getByRole('option', { name: /^Chef/ })
      .click();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Chef');
    // A view's page opened from the entrance names it as its way back, as one opened from a tool names the tool.
    const telefonbok = card(page, 'link', 'Telefonbok');
    await telefonbok.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', MANAGERS_PATH);
    await expectNoAxeViolations(page);
  });

  test('an address that names a view the reader has opens at it; one that names none of theirs opens at the view that opens first, the name dropped in place', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    // A view that is gone: the page opens as it would without it, and the address no longer names it. The name is
    // replaced, not pushed: one step back leaves the entrance.
    await open(page, '/');
    await open(page, `${MANAGERS_PATH}?view=borttagen`);
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expectNoAxeViolations(page);
    await page.goBack();
    await expect(page).toHaveURL('/');
  });

  test('a card with an owner and a state says both under its rule, in its name too; a coming card is no link, skipped by Tab, and says "Kommer snart" (D167 item 7)', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const guidance = entrances.readings.chef!.views[0]!.sections.find(s => s.key === 'vagledning')!;
    guidance.items.push(
      {
        kind: 'view',
        key: 'kostnader',
        order: 1,
        capability: 'finance.itCosts',
        name: 'IT-kostnader',
        connector: 'finance',
        source: 'Ekonomisystemet',
        line: 'Vad enhetens datorer och licenser kostar.',
        owner: 'IT-avdelningen',
        state: 'new',
        path: '/tools/finance.itCosts',
      },
      {
        kind: 'link',
        key: 'medarbetarsamtal',
        order: 2,
        address: 'https://kompetens.example.se/samtal',
        name: 'Medarbetarsamtal',
        line: 'Boka och förbered samtalen med din personal.',
        owner: 'HR-avdelningen',
        state: 'coming',
      },
    );
    await open(page, MANAGERS_PATH);
    // Owned and new: one link, named by its name, its state and its owner; under its rule the badge "Ny" and the owner.
    const owned = card(page, 'link', 'IT-kostnader, Ny, Ägs av IT-avdelningen');
    await expect(owned).toHaveAttribute('href', /^\/tools\/finance\.itCosts\?/);
    // Astryx's clickable card holds its link as its first child, beside what the card draws.
    const ownedCard = owned.locator('..');
    await expect(ownedCard.getByRole('heading', { level: 3, name: 'IT-kostnader', exact: true })).toBeVisible();
    await expect(ownedCard.getByText('Ny', { exact: true })).toBeVisible();
    await expect(ownedCard.getByText('Ägs av IT-avdelningen', { exact: true })).toBeVisible();
    // Coming: drawn with its name as a heading, its line, the badge and the owner, and nothing to press.
    const coming = main(page).getByRole('heading', { level: 3, name: 'Medarbetarsamtal', exact: true });
    await expect(coming).toBeVisible();
    await expect(main(page).getByRole('link', { name: /^Medarbetarsamtal/ })).toHaveCount(0);
    await expect(main(page).getByRole('button', { name: /^Medarbetarsamtal/ })).toHaveCount(0);
    await expect(main(page).getByText('Kommer snart', { exact: true })).toBeVisible();
    await expect(main(page).getByText('Ägs av HR-avdelningen', { exact: true })).toBeVisible();
    // What a screen reader is given for the coming card: its heading, its line, "Kommer snart" and its owner; and nothing
    // in it takes the focus, so Tab goes from the card before it past it.
    const comingCard = coming.locator('xpath=ancestor::*[contains(., "Kommer snart")][1]');
    await expect(comingCard).toContainText('Boka och förbered samtalen med din personal.');
    await expect(comingCard).toContainText('Kommer snart');
    await expect(comingCard.locator('a, button, input, [tabindex]')).toHaveCount(0);
    await owned.focus();
    await page.keyboard.press('Tab');
    expect(await comingCard.evaluate(el => !el.contains(document.activeElement))).toBe(true);
    // Its edge is dashed (the theme's `coming`), beside the word that says it.
    expect(
      await coming.evaluate(el => {
        for (let at: Element | null = el; at; at = at.parentElement)
          if (getComputedStyle(at).borderTopStyle === 'dashed') return true;
        return false;
      }),
    ).toBe(true);
    for (const colorScheme of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme });
      await expectNoAxeViolations(page);
    }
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
    await expect(anyViews(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a reader whose entrance has one view has no "Vy": the title’s line holds the door alone', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const one = managersEntrance();
    entrances.readings.chef = { ...one, views: [one.views[0]!] };
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(anyViews(page)).toHaveCount(0);
    await expect(main(page).getByText('Vy', { exact: true })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fråga om sidan', exact: true })).toBeVisible();
    // An address that names a view the entrance does not have opens it all the same, the name dropped.
    await open(page, `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expectNoAxeViolations(page);
  });

  test('Fråga om sidan asks about the entrance with the entrance and the view shown standing open: the request names them and nothing the page shows', async ({
    page,
    api,
  }) => {
    twoAssignments(api);
    await open(page, MANAGERS_PATH);
    // The view shown is the one the choice under "Visa som" gives.
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await page.getByRole('button', { name: 'Fråga om sidan', exact: true }).click();
    const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
    const box = pane.getByRole('textbox', { name: 'Skriv din fråga om chef' });
    await expect(box).toBeFocused();
    // The view stays the one shown while the pane stands beside the page; the address names the pane alone.
    await expect(page).toHaveURL(`${MANAGERS_PATH}?ask=1`);
    await expect(main(page).getByRole('heading', { level: 2, name: 'Din första tid' })).toBeVisible();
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
    await open(page, MANAGERS_PATH);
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
    await expect(page).toHaveURL(`/items/action-incidents-reportNearMiss-1?from=${encodeURIComponent(MANAGERS_PATH)}`);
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
 * "Visa som" in the person menu (D167 item 6): for a person with two assignments or more, one choice of them in the
 * settings the person on the band opens. It steers which view of an entrance opens first, from the server's answer for
 * each of the session's own assignments, and never what a list holds (D135): Start and Att göra hold what they held. A
 * choice is kept in the browser, drawn at once with no reload, and said by the radio's checked state alone. A view named
 * in the address, as a choice under the entrance's own "Vy" names it, wins over it (the product owner, 2026-12-04).
 */
test.describe('"Visa som" in the person menu steers which view of an entrance opens', () => {
  test.use({ viewport: desktop });
  /**
   * What Start shows that is about the person's units or their work: the line under the greeting, "Läget" with its
   * figures, and the rows under "Att agera på", read once each has been drawn.
   */
  async function startShows(page: Page) {
    const lage = page.getByRole('region', { name: `Läget på ${user.unitLabel}` });
    const needs = page.getByRole('region', { name: 'Att agera på' }).getByRole('listitem');
    await expect(main(page).getByText(`${user.unitLabel} och ${HAGA.unitLabel}`)).toBeVisible();
    await expect(lage).toHaveAttribute('aria-busy', 'false');
    await expect(needs.first()).toBeVisible();
    return { lage: await lage.innerText(), needs: await needs.allInnerTexts() };
  }
  /** Att göra's rows under "Att agera på", each with its one link. */
  const todoRows = (page: Page) =>
    page
      .getByRole('table', { name: 'Att agera på' })
      .getByRole('row')
      .filter({ has: page.getByRole('link') });

  test('a person with two assignments chooses by keyboard: the entrance shows the other view at once, with no reload and the focus kept in the menu; Start and Att göra hold what they held', async ({
    page,
    api,
  }) => {
    twoAssignments(api);
    // Start and Att göra before any choice, for the comparison after it.
    await open(page, '/');
    const startBefore = await startShows(page);
    expect(startBefore.needs.length).toBeGreaterThan(1);
    await open(page, '/todo');
    await expect(todoRows(page).first()).toBeVisible();
    const todoBefore = await todoRows(page).allInnerTexts();
    expect(todoBefore.length).toBeGreaterThan(1);

    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    // A mark on the window that a reload would take away.
    await page.evaluate(() => ((window as unknown as { notReloaded?: boolean }).notReloaded = true));
    await personButton(page).focus();
    await page.keyboard.press('Enter');
    const settings = page.getByRole('dialog', { name: 'Testa Testsson', exact: true });
    await expect(settings).toBeVisible();
    const group = viewAs(settings);
    // One row per assignment, by its unit with the role there under it; the unit she leads and acts as is chosen.
    await expect(group.getByRole('radio')).toHaveCount(2);
    const school = group.getByRole('radio', { name: user.unitLabel });
    const haga = group.getByRole('radio', { name: HAGA.unitLabel });
    await expect(school).toBeChecked();
    await expect(haga).not.toBeChecked();
    await expect(group).toContainText('Chef');
    await expect(group).toContainText('Medarbetare');
    await tabTo(page, school, 12);
    await page.keyboard.press('ArrowDown');
    await expect(haga).toBeChecked();
    await expect(school).not.toBeChecked();
    // The focus stays on the radio and the settings stay open: the checked state is what is said.
    await expect(haga).toBeFocused();
    await expect(settings).toBeVisible();
    // The entrance behind follows at once: the view that opens first for Hagaskolan, with no reload and no new address.
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    expect(await page.evaluate(() => (window as unknown as { notReloaded?: boolean }).notReloaded)).toBe(true);
    await expect(page).toHaveURL(MANAGERS_PATH);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(personButton(page)).toBeFocused();

    // Start and Att göra are what they were: a list holds the work of every assignment whatever is chosen (D135).
    await open(page, '/');
    expect(await startShows(page)).toEqual(startBefore);
    await open(page, '/todo');
    await expect(todoRows(page).first()).toBeVisible();
    expect(await todoRows(page).allInnerTexts()).toEqual(todoBefore);

    // The choice is kept: the entrance opens at it again, and the menu says it.
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(viewAs(await openSettings(page)).getByRole('radio', { name: HAGA.unitLabel })).toBeChecked();
  });

  test('"Visa som" decides which view opens first while the address names none, and "Vy" says it; a view chosen under "Vy" stands in the address and wins over a later choice under "Visa som"', async ({
    page,
    api,
  }) => {
    twoAssignments(api);
    await open(page, MANAGERS_PATH);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    // No view in the address: "Visa som" moves what opens first, and "Vy" follows with the address untouched.
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(views(page).getByRole('radio', { name: 'Ny som chef' })).toBeChecked();
    await expect(page).toHaveURL(MANAGERS_PATH);
    // "Chef" is not what opens first for Hagaskolan, so choosing it under "Vy" names it in the address.
    await views(page).getByRole('radio', { name: 'Chef', exact: true }).click();
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=chef`);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    // The address wins: another choice under "Visa som" leaves the view and the address as they are.
    await chooseViewAs(page, user.unitLabel);
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=chef`);
    // Choosing the view that opens first for Hagaskolan clears the address, and "Visa som" decides again.
    await views(page).getByRole('radio', { name: 'Ny som chef' }).click();
    await expect(page).toHaveURL(MANAGERS_PATH);
    await chooseViewAs(page, user.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expectNoAxeViolations(page);
  });

  test('a view that none of the person’s assignments opens first is reached under "Vy"', async ({ page, api }) => {
    const entrances = twoAssignments(api);
    // Both assignments open "Chef" first: "Ny som chef" is no assignment's, and "Visa som" never shows it.
    entrances.readings.chef = {
      ...entrances.readings.chef!,
      opensFirstAs: [
        { unitId: user.unitId, view: 'chef' },
        { unitId: HAGA.unitId, view: 'chef' },
      ],
    };
    await open(page, MANAGERS_PATH);
    await chooseViewAs(page, HAGA.unitLabel);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await views(page).getByRole('radio', { name: 'Chef', exact: true }).focus();
    await page.keyboard.press('ArrowRight');
    const other = views(page).getByRole('radio', { name: 'Ny som chef' });
    await expect(other).toBeChecked();
    await expect(other).toBeFocused();
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    await expect(page).toHaveURL(`${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`);
  });

  for (const colorScheme of ['light', 'dark'] as const)
    test(`no axe violations with "Visa som" open over the entrance, in the ${colorScheme} appearance`, async ({
      page,
      api,
    }) => {
      twoAssignments(api);
      await page.emulateMedia({ colorScheme });
      await open(page, MANAGERS_PATH);
      const settings = await openSettings(page);
      await expect(viewAs(settings).getByRole('radio')).toHaveCount(2);
      await expectNoAxeViolations(page);
    });

  test('a person with one assignment has no "Visa som": the settings hold no such group, and the entrance shows what opens first for them', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    const settings = await openSettings(page);
    await expect(settings.getByRole('radiogroup', { name: 'Utseende' })).toBeVisible();
    await expect(viewAs(settings)).toHaveCount(0);
    await expect(settings.getByText('Visa som')).toHaveCount(0);
  });

  test('a choice kept in the browser for a unit the person no longer holds is no choice: the default stands', async ({
    page,
    api,
  }) => {
    twoAssignments(api);
    await page.addInitScript(() => localStorage.setItem('clew:view-as', 'unit-som-inte-finns'));
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    await expect(viewAs(await openSettings(page)).getByRole('radio', { name: user.unitLabel })).toBeChecked();
  });
});

test.describe('a service card with a long line (D167 item 7)', () => {
  /** The round surface of the card's arrow: the first element round its icon whose corners are fully rounded. */
  const arrowBox = (link: Locator) =>
    link.locator('..').evaluate(card => {
      const icon = [...card.querySelectorAll('svg')].at(-1)!;
      for (let at: Element | null = icon.parentElement; at && at !== card; at = at.parentElement) {
        const radius = parseFloat(getComputedStyle(at).borderTopLeftRadius);
        const { width, height } = at.getBoundingClientRect();
        if (radius >= Math.min(width, height) / 2 - 0.5) return { width, height };
      }
      return null;
    });

  test('keeps its arrow round, as wide as it is high, at 1280 and at 320 px, and its line at three rows', async ({
    page,
    api,
  }) => {
    const entrances = given(api);
    const long =
      'Skapa ett dokument ur en mall med enhetens uppgifter ifyllda: kallelser, protokoll, beslut och brev till medarbetare, vårdnadshavare och andra förvaltningar, med kommunens logotyp och rätt sidhuvud.';
    entrances.readings
      .chef!.views[0]!.sections.find(s => s.key === 'verktyg')!
      .items.push({
        kind: 'view',
        key: 'dokument',
        order: 4,
        capability: 'documents.create',
        name: 'Skapa dokument (exempel)',
        connector: 'documents',
        source: 'Dokumentsystemet',
        line: long,
        path: '/tools/documents.create',
      });
    for (const viewport of [desktop, narrow]) {
      await page.setViewportSize(viewport);
      await open(page, MANAGERS_PATH);
      const link = card(page, 'link', 'Skapa dokument (exempel)');
      await expect(link).toBeAttached();
      const box = await arrowBox(link);
      expect(box, `the arrow's surface at ${viewport.width} px`).not.toBeNull();
      expect(Math.abs(box!.width - box!.height), `${box!.width} × ${box!.height} at ${viewport.width} px`).toBeLessThan(
        1,
      );
      // The line is cut at three rows in view, and stays whole in the page.
      const line = link.locator('..').getByText(long);
      await expect(line).toHaveText(long);
      const rows = await line.evaluate(
        el => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
      );
      expect(rows).toBeLessThanOrEqual(3.1);
      expect(await reflowProblems(page)).toEqual([]);
    }
    await expectNoAxeViolations(page);
  });
});

/**
 * "Vy" with six views (the contract allows six of 40 letters): segments while every name fits whole, else a selector of
 * the same name, so no view's name is ever cut (1.4.10). The review of 2026-12-02 found the segments cut to "C… N… R…"
 * on a phone.
 */
test.describe('an entrance with six views', () => {
  const six = (api: MockApi) => {
    const entrances = given(api);
    entrances.readings.chefer = sixViewsEntrance();
    return entrances;
  };
  const path = '/entrances/chefer';

  test('at 1440 px "Vy" is segments on the title’s line, every name whole', async ({ page, api }) => {
    six(api);
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, path);
    await expect(views(page).getByRole('radio')).toHaveText(SIX_VIEWS);
    await expect(main(page).getByRole('combobox', { name: 'Vy' })).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  for (const size of [
    { width: 390, height: 844 },
    { width: narrow.width, height: narrow.height },
  ])
    test(`at ${size.width} px "Vy" is a selector under the title, every name whole, and a choice is said and kept in the address`, async ({
      page,
      api,
    }) => {
      six(api);
      await page.setViewportSize(size);
      await open(page, path);
      await expect(views(page)).toHaveCount(0);
      const selector = main(page).getByRole('combobox', { name: 'Vy', exact: true });
      await expect(selector).toBeVisible();
      await expect(selector).toContainText('Chef');
      await expect(main(page).getByText('Vy', { exact: true })).toBeVisible();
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
      await expect(selector).toBeFocused();
      expect(await reflowProblems(page)).toEqual([]);
    });
});

test.describe('an audience entrance on a narrow screen', () => {
  test('on a phone "Vy" stands under the title at the column’s width, and the cards are one column', async ({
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
      (await main(page).getByRole('heading', { level: 3, name: 'Telefonbok', exact: true }).boundingBox())!,
      (await main(page).getByRole('heading', { level: 3, name: ORDER.title, exact: true }).boundingBox())!,
    ];
    expect(b.y).toBeGreaterThan(a.y);
    expect(Math.abs(b.x - a.x)).toBeLessThan(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('reflows at 320 px with nothing cut, the figures one under the other, and the cards one column, an owned and a coming one too', async ({
    page,
    api,
  }) => {
    const entrances = twoAssignments(api);
    entrances.readings
      .chef!.views[0]!.sections.find(s => s.key === 'vagledning')!
      .items.push({
        kind: 'link',
        key: 'medarbetarsamtal',
        order: 1,
        address: 'https://kompetens.example.se/samtal',
        name: 'Medarbetarsamtal och lönesamtal för hela förvaltningen',
        owner: 'HR-avdelningen för barn- och utbildningsförvaltningen',
        state: 'coming',
      });
    Object.assign(entrances.readings.chef!.views[0]!.sections.find(s => s.key === 'verktyg')!.items[0]!, {
      owner: 'IT-avdelningen',
    });
    await page.setViewportSize(narrow);
    await open(page, MANAGERS_PATH);
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    // "Vy" under the title, both names whole in segments that share the column.
    await expect(views(page).getByRole('radio')).toHaveText(['Chef', 'Ny som chef']);
    expect(await reflowProblems(page)).toEqual([]);
    const cardHeadings = ['Telefonbok', ORDER.title, 'Medarbetarsamtal och lönesamtal för hela förvaltningen'];
    const boxes = await Promise.all(
      cardHeadings.map(
        async name => (await main(page).getByRole('heading', { level: 3, name, exact: true }).boundingBox())!,
      ),
    );
    for (const box of boxes.slice(1)) expect(Math.abs(box.x - boxes[0]!.x)).toBeLessThan(2);
    await expect(main(page).getByText('Ägs av HR-avdelningen för barn- och utbildningsförvaltningen')).toBeVisible();
    const [sick, budget] = [
      (await card(page, 'link', 'Sjukfrånvaro 6,2 %, Bevaka').locator('..').boundingBox())!,
      (await main(page)
        .getByRole('group', { name: /^Utfall mot budget/ })
        .boundingBox())!,
    ];
    expect(budget.y).toBeGreaterThan(sick.y);
    await expectNoAxeViolations(page);
    // "Visa som" in the settings reflows at 320 px too, every unit's name whole, and a choice draws the other view.
    const settings = await openSettings(page);
    await expect(viewAs(settings).getByRole('radio')).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
    await viewAs(settings).getByRole('radio', { name: HAGA.unitLabel }).click();
    await expect(viewAs(settings).getByRole('radio', { name: HAGA.unitLabel })).toBeChecked();
    await page.keyboard.press('Escape');
    await expect(sectionHeadings(page)).toHaveText(['Din första tid']);
    expect(await reflowProblems(page)).toEqual([]);
    // And "Vy" at 320 px: a choice there draws the other view with nothing cut.
    await views(page).getByRole('radio', { name: 'Chef', exact: true }).click();
    await expect(views(page).getByRole('radio', { name: 'Chef', exact: true })).toBeChecked();
    await expect(sectionHeadings(page)).toHaveText(['Din enhet', 'Verktyg', 'Vägledning']);
    expect(await reflowProblems(page)).toEqual([]);
  });
});
