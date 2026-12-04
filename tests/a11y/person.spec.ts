import type { Locator, Page } from '@playwright/test';
import {
  SITE,
  announcements,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
  reflowProblems,
  scrollPage,
  stopsUnderStuckRow,
  test,
} from './support';
import { PRESENCE_LENS, SILENT_SECTION, TALK_LENS, usersPeople } from './data';
import {
  CONTACT,
  FORSKOLA,
  FRITIDS,
  JOHAN_EMAIL,
  MELLANSTADIET,
  People,
  johanAbove,
  johanProfile,
} from './person-data';

/**
 * The person as a page (D126 rule 1, board Person; D97 item 5): the thing's page, with the way back, the avatar, the
 * name with the title and the unit, the actions at the end of the title's line (every one in the one menu "Åtgärder",
 * grouped by system, and none a button of its own, D126 rule 1 as amended 2026-11-21; no Fråga assistenten among them,
 * D138 item 1), the person's sections as tabs that are links
 * with their own address (`?section=`), and the facts (Anställning with whom each employment reports to, Kontakt,
 * Enhet, Leder) in the end panel, above the read where the window is narrow. Nothing opens over or beside the page (rule 3): a work item is its own page, the talk is
 * its tab, and a propose's dialog comes before anything is created (rule 4). `person-data.ts` answers the person and
 * their sections, with Johan's profile, Kontakt and the talk's action points beside the mock's sources and
 * Kompetenssystemet silent until a test lets it answer. Keyboard, focus, announcements, axe and reflow.
 */
const wide = { width: 1440, height: 900 };
const tablet = { width: 1024, height: 768 };
const phoneSize = { width: 390, height: 844 };
const said = async (page: Page, text: string) => (await announcements(page)).filter(t => t.includes(text)).length;
/** The main column's sections in the order a screen reader meets them, each by its heading. */
const sectionsOf = (page: Page) =>
  page
    .getByRole('main')
    .locator('section[aria-labelledby]')
    .evaluateAll(els =>
      els
        .filter(el => !el.closest('[role="complementary"], [role="dialog"], dialog'))
        .map(el => document.getElementById(el.getAttribute('aria-labelledby') ?? '')?.textContent?.trim() ?? ''),
    );
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
/**
 * The button over an employment's manager (D155) that shows the people above them, closed at first: "Visa 2 chefer
 * ovanför", and "Dölj 2 chefer ovanför" once it is open.
 */
const foldOf = (page: Page, people: string) =>
  page.getByRole('button', { name: new RegExp(`^(Visa|Dölj) ${people} ovanför$`) });
/** The people above a manager once their fold is open: a list named for the manager, the highest first. */
const higherOf = (page: Page, manager: string) =>
  page.getByRole('list', { name: `Chefer ovanför ${manager}, högsta först` });
/** The manager an employment names and, under them, the person of the page: the list that ends the line. */
const nearestOf = (page: Page, person: string) =>
  page.getByRole('list', { name: `Närmaste chef, och under ${person}` });
/** The lines of a list of the line, each from under the avatar of a row down to the row that reports to it; hidden from assistive technology. */
const linesOf = (list: Locator) => list.locator('[aria-hidden="true"] [data-orientation="vertical"]');
/** "Rapporterar till" among the facts: the label over the line of the manager an employment names. */
const chefOf = (facts: Locator) => facts.getByText('Rapporterar till', { exact: true });
/** How many report to a person, as Leder starts with it: one paragraph, the number large and the rest of the sentence under it. */
const reportsOf = (facts: Locator) => facts.locator('p').filter({ hasText: 'rapporterar till' });
const tabs = (page: Page, name = 'Johan Byström') => page.getByRole('navigation', { name: `Om ${name}` });
/** The way back at the top of the page's header (board Person: "← Personal"). */
const wayBack = (page: Page, name: string) => page.getByRole('main').getByRole('link', { name, exact: true });
const OVERVIEW = ['Behöver dig', 'Utvecklingssamtal', 'Frånvaro', 'Kontakt', 'Kompetenser'];
/** The tabs by their names, in order: Astryx draws a tab's label twice (once for its width), so its text is not its name. */
async function expectTabs(page: Page, names: Array<string | RegExp>, who?: string) {
  const links = tabs(page, who).getByRole('link');
  await expect(links).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(links.nth(i)).toHaveAccessibleName(name);
}

test.describe('the person as a page', () => {
  test.use({ viewport: wide });

  test('the header holds the way back, the name with the title and unit, the actions under it and the tabs; the facts are the end panel; axe holds', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(page).toHaveTitle(`Johan Byström · ${SITE}`);
    const main = page.getByRole('main');
    await expect(page.getByRole('heading', { level: 1, name: 'Johan Byström' })).toBeVisible();
    await expect(wayBack(page, 'Personal')).toHaveAttribute('href', '/staff');
    await expect(main.getByText('Lärare 4–6 · Bergsåkers skola', { exact: true })).toBeVisible();
    // The avatar is decoration: the name beside it says who it is.
    await expect(main.locator('.astryx-avatar').first()).toHaveAttribute('aria-hidden', 'true');
    // The actions: one menu, "Åtgärder", beside "Fråga AI", and no action a button of its own (D126 rule 1 as amended
    // 2026-11-21); no way to ask the assistant stands among them (D138 item 1: the door is the frame's "Fråga AI").
    const actions = main.getByRole('button', { name: 'Åtgärder för Johan Byström', exact: true });
    await expect(actions).toBeVisible();
    await expect(actions).toHaveText('Åtgärder');
    await expect(main.getByRole('button', { name: 'Boka möte', exact: true })).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Registrera frånvaro', exact: true })).toHaveCount(0);
    await expect(main.getByRole('button', { name: /Fler åtgärder/ })).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Fråga assistenten' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fråga AI', exact: true })).toHaveCount(1);
    await actions.click();
    await expect(page.getByRole('menuitem')).toHaveText(['Boka möte', 'Registrera frånvaro', 'Boka samtal']);
    await page.keyboard.press('Escape');
    // The tabs, each a link with its own address; Översikt is the current one.
    const strip = tabs(page);
    await expectTabs(page, ['Översikt', 'Utvecklingssamtal', 'Frånvaro', 'Kontakt', 'Kompetenser', /^Ärenden\s*2/]);
    await expect(strip.getByRole('link', { name: 'Översikt' })).toHaveAttribute('aria-current', 'true');
    await expect(strip.getByRole('link', { name: 'Frånvaro' })).toHaveAttribute(
      'href',
      `/people/johan?section=${PRESENCE_LENS}&from=%2Fstaff`,
    );
    // Översikt: Behöver dig and each source in short, each with its way to its tab.
    expect(await sectionsOf(page)).toEqual(OVERVIEW);
    await expect(region(page, 'Frånvaro').getByRole('link', { name: 'Visa allt om frånvaro' })).toHaveAttribute(
      'href',
      `/people/johan?section=${PRESENCE_LENS}&from=%2Fstaff`,
    );
    await expect(region(page, 'Frånvaro').getByText('Personalsystemet', { exact: true })).toBeVisible();
    await expect(region(page, 'Kompetenser').getByText('Kompetenssystemet svarade inte.')).toBeVisible();
    // The facts: Anställning, Kontakt with the user name in code type, and the unit as a link with this page as the way back.
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    for (const heading of ['Anställning', 'Kontakt', 'Enhet'])
      await expect(facts.locator('[aria-level="2"]').filter({ hasText: new RegExp(`^${heading}$`) })).toBeVisible();
    // Whom Johan reports to (D155) stands under the employment that names them, in no part of its own: the reader is
    // his manager and is told so, which is what "Chef: Du" under Anställning said before. His second employment names
    // nobody and has no "Rapporterar till". Johan leads nothing and nobody reports to him, so no Leder.
    await expect(facts.locator('[aria-level="2"]').filter({ hasText: /^Rapporterar till$/ })).toHaveCount(0);
    await expect(chefOf(facts)).toHaveCount(1);
    await expect(facts).toContainText('Testa Testsson (du)');
    await expect(facts.locator('[aria-level="2"]').filter({ hasText: /^Leder$/ })).toHaveCount(0);
    // The line ends in the manager, marked as the nearest where anybody stands above, and under them Johan himself,
    // no link and, for an avatar, his initials in a ring of dashes: the page is about him. A line runs from under the
    // manager's avatar down to his row, and none leaves his.
    const nearest = nearestOf(page, 'Johan Byström');
    await expect(nearest.getByRole('listitem')).toHaveText([
      'Testa Testsson (du)Närmaste chefRektor',
      'JBJohan ByströmDen här sidan',
    ]);
    await expect(nearest.getByRole('link')).toHaveText(['Testa Testsson']);
    await expect(linesOf(nearest)).toHaveCount(1);
    await expect(linesOf(nearest.getByRole('listitem').last())).toHaveCount(0);
    await expect(nearest.getByRole('listitem').last().locator('[data-variant="line-end"]')).toHaveText('JB');
    await expect(nearest.getByRole('listitem').last().locator('[data-variant="line-end"]')).toHaveAttribute(
      'aria-hidden',
      'true',
    );
    await expect(nearest.getByRole('separator')).toHaveCount(0);
    // Everyone above the manager is behind the button that stands first, closed until asked for: the button says so.
    const fold = foldOf(page, '2 chefer'),
      higher = higherOf(page, 'Testa Testsson');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(higher).toBeHidden();
    await expectNoAxeViolations(page);
    await expect(facts.getByRole('link', { name: JOHAN_EMAIL })).toHaveAttribute('href', `mailto:${JOHAN_EMAIL}`);
    await expect(facts.locator('[data-type="code"]')).toHaveText('johan.bystrom');
    await expect(facts.getByRole('link', { name: 'Bergsåkers skola' })).toHaveAttribute(
      'href',
      '/units/unit-skola?from=%2Fpeople%2Fjohan',
    );
    await expectNoAxeViolations(page);
    const { unmarked, stops } = await hiddenFocusStops(page);
    expect(unmarked).toEqual([]);
    // The fold is a stop of the walk, with a ring of its own. It is opened after the walk, which starts at the top.
    expect(stops.some(stop => stop.includes('Visa 2 chefer ovanför'))).toBe(true);
    await fold.click();
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(fold).toHaveText('Dölj 2 chefer ovanför');
    // Opened, the highest first, between the button and the manager: the rows stand as an organisation is drawn,
    // whoever is reported to above whoever reports.
    await expect(higher.getByRole('listitem')).toHaveText(['Yusuf LundgrenKommundirektör', 'Elin LindqvistSkolchef']);
    expect(
      await higher.evaluate(
        (list, below) => !!(list.compareDocumentPosition(below!) & Node.DOCUMENT_POSITION_FOLLOWING),
        await nearest.elementHandle(),
      ),
    ).toBe(true);
    // A name is the way to that person's page, with this page as the way back; someone no source can be asked about
    // has no page.
    await expect(higher.getByRole('link')).toHaveText(['Elin Lindqvist']);
    await expect(higher.getByRole('link', { name: 'Elin Lindqvist' })).toHaveAttribute(
      'href',
      '/people/elin?from=%2Fpeople%2Fjohan',
    );
    await expect(facts.locator('[aria-current="true"]')).toHaveCount(0);
    // A line runs from under each avatar down to the row that reports to it, Elin's to the manager: for the eye,
    // and no part of what a screen reader is told, which has the order and the lists' names.
    await expect(linesOf(higher)).toHaveCount(2);
    await expect(higher.getByRole('separator')).toHaveCount(0);
    await expect(higher.getByRole('img')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a tab is a link with its own address: Back returns to the one before, a reload stays, and a source’s tab holds its fuller read', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const strip = tabs(page);
    await strip.getByRole('link', { name: 'Kontakt' }).click();
    await expect(page).toHaveURL(`/people/johan?section=${CONTACT}&from=%2Fstaff`);
    await expect(page).toHaveTitle(`Kontakt · Johan Byström · ${SITE}`);
    await expect(strip.getByRole('link', { name: 'Kontakt' })).toHaveAttribute('aria-current', 'true');
    expect(await sectionsOf(page)).toEqual(['Kontakt']);
    await page.reload();
    await expect(strip.getByRole('link', { name: 'Kontakt' })).toHaveAttribute('aria-current', 'true');
    await page.goBack();
    await expect(page).toHaveURL('/people/johan?from=%2Fstaff');
    expect(await sectionsOf(page)).toEqual(OVERVIEW);
    // A source that does not answer says so in its own tab, once aloud, and Försök igen asks it alone.
    await open(page, `/people/johan?section=${SILENT_SECTION}&from=%2Fstaff`);
    await expect(region(page, 'Kompetenser').getByText('Kompetenssystemet svarade inte.')).toBeVisible();
    await expect(
      region(page, 'Kompetenser').getByRole('button', { name: 'Försök igen med Kompetenser' }),
    ).toBeVisible();
    await expect.poll(() => said(page, 'Kompetenssystemet svarade inte.')).toBe(1);
    await expectNoAxeViolations(page);
  });

  test('Ärenden lists the work items about the person, each title a link to the item’s own page with this page as the way back', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/johan?section=needs-you&from=%2Fstaff');
    const rows = page.getByRole('main').getByRole('list', { name: 'Behöver dig' });
    await expect(rows.getByRole('listitem')).toHaveCount(2);
    const title = rows.getByRole('link').first();
    await expect(title).toHaveAttribute('href', /^\/items\/[^?]+\?from=%2Fpeople%2Fjohan%3Fsection%3Dneeds-you$/);
    await title.click();
    await expect(page).toHaveURL(/^http:\/\/[^/]+\/items\//);
    await page.goBack();
    await expect(page).toHaveURL('/people/johan?section=needs-you&from=%2Fstaff');
    await expect(rows.getByRole('link').first()).toBeFocused();
  });

  test('a propose from the header opens its dialog and nothing is started before its last button (D126 rule 4)', async ({
    page,
    api,
  }) => {
    await new People().route(page, api);
    const here = '/people/johan?from=%2Fstaff';
    await open(page, here);
    const button = page.getByRole('main').getByRole('button', { name: 'Åtgärder för Johan Byström', exact: true });
    const pick = () => page.getByRole('menuitem', { name: 'Registrera frånvaro' }).click();
    await button.click();
    await pick();
    const dialog = page.getByRole('dialog', { name: 'Registrera frånvaro' });
    await expect(dialog).toBeVisible();
    expect(api.entityStarts).toEqual([]);
    await expectNoAxeViolations(page);
    // Avbryt sends nothing, and the focus goes back to the menu's button.
    await dialog.getByRole('button', { name: 'Avbryt' }).click();
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    expect(api.entityStarts).toEqual([]);
    // The last button starts it, and its work item opens on its own page with this page as the way back.
    await button.click();
    await pick();
    await dialog.getByRole('button', { name: 'Registrera frånvaro' }).click();
    await expect(dialog).toBeHidden();
    expect(api.entityStarts).toEqual([{ key: 'johan', capability: 'hr.registerAbsence', values: {} }]);
    await expect(page).toHaveURL('/items/entity-hr-registerAbsence-johan?from=%2Fpeople%2Fjohan');
  });

  test('the one Åtgärder menu by keyboard: its actions stand under the system each acts in, Esc and a closed dialog give the focus back to its button (D126 rule 1 as amended 2026-11-21)', async ({
    page,
    api,
  }) => {
    await new People().route(page, api);
    await open(page, '/people/johan?from=%2Fstaff');
    const main = page.getByRole('main');
    const button = main.getByRole('button', { name: 'Åtgärder för Johan Byström', exact: true });
    // The menu stands beside "Fråga AI", on the title's line.
    const [menuBox, doorBox] = await Promise.all([
      button.boundingBox(),
      page.getByRole('button', { name: 'Fråga AI', exact: true }).boundingBox(),
    ]);
    expect(menuBox!.x + menuBox!.width).toBeLessThanOrEqual(doorBox!.x);
    expect(Math.abs(menuBox!.y - doorBox!.y)).toBeLessThan(menuBox!.height);
    await button.focus();
    await expect(button).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu', { name: 'Åtgärder för Johan Byström' });
    await expect(menu).toBeVisible();
    await expect(button).toHaveAttribute('aria-expanded', 'true');
    // One group per system, named by it, in the order the systems first appear.
    const groups = menu.getByRole('group');
    await expect(groups).toHaveCount(3);
    await expect(menu.getByRole('group', { name: 'Kalendern' }).getByRole('menuitem')).toHaveText(['Boka möte']);
    await expect(menu.getByRole('group', { name: 'Personalsystemet' }).getByRole('menuitem')).toHaveText([
      'Registrera frånvaro',
    ]);
    await expect(menu.getByRole('menuitem', { name: 'Boka möte' })).toBeFocused();
    await expectNoAxeViolations(page);
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Registrera frånvaro' })).toBeFocused();
    // Esc closes the menu, and the focus is on its button again.
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(button).toBeFocused();
    // Enter on a row opens that action's dialog; closed with Esc, the focus is on the menu's button (2.4.3).
    await page.keyboard.press('Enter');
    await expect(menu.getByRole('menuitem', { name: 'Boka möte' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(menu.getByRole('menuitem', { name: 'Registrera frånvaro' })).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Registrera frånvaro' });
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    expect(api.entityStarts).toEqual([]);
  });

  test('a source that refuses an action says why in the dialog once, and closing it returns to the action menu', async ({
    page,
    api,
  }) => {
    const refusal = 'Personalsystemet hittar ingen anställning för Johan Byström.';
    api.entityRefusals['hr.registerAbsence'] = refusal;
    await new People().route(page, api);
    const here = `/people/johan?from=%2Fstaff&section=${PRESENCE_LENS}`;
    await open(page, here);
    const main = page.getByRole('main');
    const button = main.getByRole('button', { name: 'Åtgärder för Johan Byström', exact: true });
    await button.click();
    await page.getByRole('menuitem', { name: 'Registrera frånvaro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Registrera frånvaro' });
    await dialog.getByRole('button', { name: 'Registrera frånvaro' }).click();
    // The dialog places the refusal; the page does not say it a second time, neither under the buttons nor aloud.
    await expect(dialog.getByText(refusal)).toBeVisible();
    await expect.poll(() => said(page, refusal)).toBe(1);
    await expect(page).toHaveURL(here);
    await expectNoAxeViolations(page);
    await expect(page.getByText(refusal).filter({ visible: true })).toHaveCount(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    await expect(page.getByText(refusal).filter({ visible: true })).toHaveCount(0);
    expect(await said(page, refusal)).toBe(1);
  });

  test('the talk is the person’s talk tab, and an address that laid it over the page leads there (D126 rule 3)', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/karin?from=%2Fstaff&talk=karin');
    await expect(page).toHaveURL(`/people/karin?section=${TALK_LENS}&from=%2Fstaff`);
    const talk = region(page, 'Utvecklingssamtal');
    await expect(talk.getByRole('heading', { name: 'Samtalet' })).toBeVisible();
    await expect(talk.getByRole('heading', { name: 'Åtgärdspunkter' })).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    // The talk's way in is the tab itself: no link leads over the page.
    await expect(talk.getByRole('link', { name: 'Öppna samtalet' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // From Personal too, with the register as the way back.
    await open(page, '/staff?talk=karin');
    await expect(page).toHaveURL(`/people/karin?section=${TALK_LENS}&from=%2Fstaff`);
  });

  test('a person the reader may not ask about is the page’s own “finns inte”', async ({ page, api: _ }) => {
    await new People().route(page);
    await open(page, '/people/okand');
    await expect(page.getByRole('heading', { level: 1, name: 'Personen finns inte' })).toBeVisible();
    await expect(page).toHaveTitle(`Personen finns inte · ${SITE}`);
    await expect(page.getByRole('complementary', { name: 'Uppgifter' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a colleague’s page has one tab of sources, no way back without an origin, the employment’s line without the reader on it, and the unit leading to its place in Organisation', async ({
    page,
    api: _,
  }) => {
    const people = new People();
    people.colleague = true;
    await people.route(page);
    await open(page, '/people/johan');
    await expect(wayBack(page, 'Personal')).toHaveCount(0);
    await expectTabs(page, ['Översikt', 'Kontakt']);
    // One action is still the menu: one rule at every count (D126 rule 1 as amended 2026-11-21).
    await page.getByRole('main').getByRole('button', { name: 'Åtgärder för Johan Byström', exact: true }).click();
    await expect(page.getByRole('menuitem')).toHaveText(['Boka möte']);
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button', { name: /Fler åtgärder/ })).toHaveCount(0);
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    // Whom the employment reports to is for whoever may open the page (D155): a colleague reads it, and no row of it
    // is theirs.
    await expect(facts).toContainText('Hillevi BergNärmaste chefRektor');
    await foldOf(page, '2 chefer').click();
    await expect(higherOf(page, 'Hillevi Berg').getByRole('listitem')).toHaveText([
      'Yusuf LundgrenKommundirektör',
      'Elin LindqvistSkolchef',
    ]);
    await expect(facts).not.toContainText('(du)');
    // The unit's own page does not open for a colleague (D117); its name leads to its place in Organisation, which
    // every reader may open (D158).
    const unit = facts.getByRole('link', { name: 'Bergsåkers skola', exact: true });
    await expect(unit).toHaveAttribute('href', '/organisation?unit=unit-skola');
    await expectNoAxeViolations(page);
    // The row around the name is the link's target too: a press on the unit's mark follows it, not only one on the
    // name (a row that showed the hand and led nowhere, product owner 2026-12-04).
    await facts
      .getByRole('listitem')
      .filter({ has: page.getByRole('link', { name: 'Bergsåkers skola', exact: true }) })
      .locator('svg')
      .first()
      .click();
    await expect(page).toHaveURL(/\/organisation\?unit=unit-skola$/);
  });

  test('someone who reports to the reader from below is placed on the unit they lead, which is a link where the reader follows it up (D99, D117)', async ({
    page,
    api: _,
  }) => {
    const below = new People();
    below.fromBelow = true;
    await below.route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(page.getByRole('main').getByText(`Lärare 4–6 · ${FRITIDS.label}`)).toBeVisible();
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    await expect(facts).toContainText('Testa Testsson (du)');
    // What he leads (D155): how many units at the heading, how many report to him with the number large and the
    // rest of the sentence under it, and each unit named, its row a link: to the unit's own page where the reader may
    // open it, else to the unit's place in Organisation, which every reader may open.
    await expect(facts.getByText('2 enheter', { exact: true })).toBeVisible();
    await expect(reportsOf(facts)).toHaveText('4personer rapporterar till Johan Byström');
    const leads = facts.getByRole('list', { name: 'Enheter som Johan Byström leder' });
    await expect(leads.getByRole('listitem')).toHaveText([FRITIDS.label, FORSKOLA.label]);
    await expect(leads.getByRole('link')).toHaveCount(2);
    await expect(leads.getByRole('link', { name: FRITIDS.label })).toHaveAttribute(
      'href',
      `/units/${FRITIDS.id}?from=%2Fpeople%2Fjohan`,
    );
    await expect(leads.getByRole('link', { name: FORSKOLA.label })).toHaveAttribute(
      'href',
      `/organisation?unit=${FORSKOLA.id}`,
    );
    await expect(facts.getByRole('link', { name: FRITIDS.label }).first()).toHaveAttribute(
      'href',
      `/units/${FRITIDS.id}?from=%2Fpeople%2Fjohan`,
    );
    await expectNoAxeViolations(page);
  });

  test('someone placed on a unit below without a manager of its own names it, a link to its place in Organisation (D99, D117, D158)', async ({
    page,
    api: _,
  }) => {
    const people = new People();
    people.placedBelow = true;
    await people.route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    await expect(facts.getByRole('link', { name: MELLANSTADIET.label, exact: true })).toHaveAttribute(
      'href',
      `/organisation?unit=${MELLANSTADIET.id}`,
    );
    await expectNoAxeViolations(page);
  });

  test('someone who reports to nobody has the reason under Anställning, and two employments under two managers have each manager with its own (D155, D147)', async ({
    page,
    api: _,
  }) => {
    const people = new People();
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    const part = (name: string) => facts.locator('[aria-level="2"]').filter({ hasText: new RegExp(`^${name}$`) });
    const nobody = johanProfile().employments.map(({ above: _above, ...employment }) => employment);
    // No employment names a manager: Anställning says so after the employments. How many report to the person
    // stands under Leder, which is drawn for the count alone when they lead no unit (D149).
    people.employments = nobody;
    people.line = { gap: 'none', leads: [], reports: 11 };
    await people.route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(facts.getByText('Ingen chef angiven.')).toBeVisible();
    await expect(chefOf(facts)).toHaveCount(0);
    await expect(part('Leder')).toBeVisible();
    await expect(reportsOf(facts)).toHaveText('11personer rapporterar till Johan Byström');
    await expect(facts.getByRole('list', { name: 'Enheter som Johan Byström leder' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // The manager named is deactivated; then the two name each other, and the page says whom with.
    people.line = { gap: 'inactive', leads: [], reports: 0 };
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(facts.getByText('Chefen är avstängd.')).toBeVisible();
    await expect(part('Leder')).toHaveCount(0);
    people.line = { gap: 'round', circle: [{ key: 'elin', name: 'Elin Lindqvist' }], leads: [], reports: 0 };
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(facts.getByText('Rapporterar i cirkel med Elin Lindqvist.')).toBeVisible();
    // Somebody the directory sent no employment for has the reason all the same, under the same heading.
    people.employments = [];
    people.line = { gap: 'none', leads: [], reports: 0 };
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(part('Anställning')).toBeVisible();
    await expect(facts.getByText('Ingen chef angiven.')).toBeVisible();
    // Two employments under two managers (D147 item 8): each manager stands under the employment that names them,
    // with a line of their own above them, so a reader sees which manager answers for which employment.
    people.line = { leads: [], reports: 0 };
    people.employments = [
      {
        unitId: 'unit-skola',
        unitLabel: 'Bergsåkers skola',
        title: 'Lärare',
        above: [[{ key: 'hillevi', name: 'Hillevi Berg', title: 'Rektor', opens: true }], ...johanAbove().slice(1)],
      },
      {
        unitId: FRITIDS.id,
        unitLabel: FRITIDS.label,
        title: 'Fritidsledare',
        above: [[{ key: 'omar', name: 'Omar Ali', opens: true }]],
      },
    ];
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(chefOf(facts)).toHaveCount(2);
    await expect(facts.getByText('Ingen chef angiven.')).toHaveCount(0);
    const read = (await facts.textContent()) ?? '';
    const order = ['Lärare', 'Hillevi Berg', 'Fritidsledare', 'Omar Ali'].map(text => read.indexOf(text));
    expect(order.every(at => at >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    // Hillevi has two people above her, folded under her; nobody stands above Omar, so he has no fold.
    await expect(page.getByRole('button', { name: /chefer ovanför$/ })).toHaveCount(1);
    await foldOf(page, '2 chefer').click();
    await expect(higherOf(page, 'Hillevi Berg').getByRole('listitem')).toHaveCount(2);
    await expectNoAxeViolations(page);
  });

  test('an employment’s line by keyboard: the fold, which Enter opens and closes with the focus kept, then each name above that has a page, then the manager’s name', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    const fold = foldOf(page, '2 chefer'),
      higher = higherOf(page, 'Testa Testsson');
    const manager = facts.getByRole('link', { name: 'Testa Testsson' });
    // Closed, the manager's name is the next stop after the fold.
    await fold.focus();
    await page.keyboard.press('Tab');
    await expect(manager).toBeFocused();
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(fold).toBeFocused();
    // Opened, the director at the top has no page, so the name is text: Elin is the one stop of the fold's rows, and
    // the manager under them the next.
    await page.keyboard.press('Tab');
    await expect(higher.getByRole('link', { name: 'Elin Lindqvist' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(manager).toBeFocused();
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await expect(fold).toBeFocused();
    await expect(higher).toBeHidden();
  });

  test('an administrator sees the username and no sign-in status in the person’s contact details', async ({
    page,
    api,
  }) => {
    await new People().route(page);
    api.admin = true;
    api.people = [{ ...usersPeople()[0]!, id: 'johan', bound: false }];
    await open(page, '/people/johan?from=%2Fstaff');
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    await expect(facts).toContainText('Användarnamn');
    await expect(facts.getByText('Inloggning', { exact: true })).toHaveCount(0);
    await expect(facts.getByText('Inte inloggad ännu', { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test.describe('the person’s page where the window is narrow', () => {
  test.use({ viewport: tablet });
  test('the facts stand above the read, in the column, and nothing opens over the page', async ({ page, api: _ }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(page.getByRole('complementary', { name: 'Uppgifter' })).toHaveCount(0);
    const facts = page.getByRole('main').getByRole('region', { name: 'Uppgifter' });
    await expect(facts).toContainText('Användarnamn');
    const [top, needs] = await Promise.all([
      facts.boundingBox(),
      page.getByRole('heading', { level: 2, name: 'Behöver dig' }).boundingBox(),
    ]);
    expect(top!.y).toBeLessThan(needs!.y);
    await expect(page.getByRole('button', { name: 'Visa detaljer' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test.describe('the person on a phone', () => {
  test.use({ viewport: phoneSize });
  test('Åtgärder holds every action, the way to the assistant is the corner’s Fråga AI, and the tabs scroll in their strip', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const main = page.getByRole('main');
    await main.getByRole('button', { name: 'Åtgärder för Johan Byström' }).click();
    const menu = page.getByRole('menu', { name: 'Åtgärder för Johan Byström' });
    await expect(menu.getByRole('menuitem')).toHaveText(['Boka möte', 'Registrera frånvaro', 'Boka samtal']);
    await page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished)));
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(main.getByRole('button', { name: 'Boka möte', exact: true })).toHaveCount(0);
    await expect(main.getByRole('button', { name: 'Fråga assistenten' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Fråga AI', exact: true })).toBeVisible();
    await expect(tabs(page).getByRole('link', { name: 'Översikt' })).toBeInViewport();
  });
});

/**
 * A person's page scrolls as one, and its tab row sticks (D130 item 8 as amended 2026-11-21): the way back, the name and
 * its buttons scroll away under the shell's header and the facts scroll with the page, and the tabs alone stay at the
 * top of the window, by the one sticky the frame writes by hand (D130, "Astryx gaps"). The keyboard's focus is never
 * under the row (2.4.11). While the assistant's pane stands beside the page it keeps its header, as before.
 */
test.describe('a long person’s page scrolls as one with its tabs sticking', () => {
  for (const [name, viewport] of [
    ['1280 px', { width: 1280, height: 720 }],
    ['320 px', narrow],
  ] as const)
    test(`at ${name} the title scrolls away, the tab row stays at the top, and no control the keyboard reaches is under it`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await new People().route(page);
      await open(page, '/people/johan?from=%2Fstaff');
      const title = page.getByRole('heading', { level: 1, name: 'Johan Byström' });
      const strip = tabs(page);
      const before = (await strip.boundingBox())!;
      const start = await scrollPage(page, 0);
      // The page itself scrolls: the shell's column has more than the window holds.
      expect(start.room).toBeGreaterThan(200);
      expect(before.y).toBeGreaterThan(start.top + 60);
      const at = await scrollPage(page, Math.min(start.room, 500));
      expect(at.scrolled).toBeGreaterThan(200);
      // The title is gone over the top edge; the tabs are still there, at the top of the column.
      const gone = (await title.boundingBox())!;
      expect(gone.y + gone.height).toBeLessThanOrEqual(at.top);
      await expect(strip.getByRole('link', { name: 'Översikt' })).toBeInViewport();
      const stuck = (await strip.boundingBox())!;
      expect(stuck.y - at.top).toBeGreaterThanOrEqual(0);
      expect(stuck.y - at.top).toBeLessThan(16);
      // Scrolled further the row does not move.
      await scrollPage(page, 120);
      expect(Math.round((await strip.boundingBox())!.y)).toBe(Math.round(stuck.y));
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      // From the foot of the page backwards, every control comes to rest under the row, never behind it.
      await scrollPage(page, 10_000);
      const walk = await stopsUnderStuckRow(page, strip);
      expect(walk.stops).toBeGreaterThan(3);
      expect(walk.under).toEqual([]);
    });

  test('the facts scroll with the page, and a tab pressed while the row sticks leads to its tab', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize({ width: 1280, height: 720 });
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const facts = page.getByRole('complementary', { name: 'Uppgifter' });
    const before = (await facts.boundingBox())!;
    const at = await scrollPage(page, 300);
    const after = (await facts.boundingBox())!;
    expect(Math.round(before.y - after.y)).toBe(at.scrolled);
    await tabs(page).getByRole('link', { name: 'Kontakt' }).click();
    await expect(page).toHaveURL(/section=directory\.contact/);
    await expect(tabs(page).getByRole('link', { name: 'Kontakt' })).toHaveAttribute('aria-current', 'true');
  });

  test('on a short screen nothing sticks: the tabs scroll away with the rest (1.4.10)', async ({ page, api: _ }) => {
    await page.setViewportSize({ width: 900, height: 440 });
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const start = await scrollPage(page, 0);
    await scrollPage(page, Math.min(start.room, 600));
    await expect(tabs(page).getByRole('link', { name: 'Översikt' })).not.toBeInViewport();
  });

  test('with the assistant’s pane beside it the page keeps its header and its column scrolls; closed, it scrolls as one again', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize({ width: 1440, height: 720 });
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    const door = page.getByRole('button', { name: 'Fråga AI', exact: true });
    await door.click();
    const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
    await expect(pane).toBeVisible();
    // Nothing of the page scrolls under the shell: the title, the tabs and the pane stay, and the read scrolls in its card.
    expect((await scrollPage(page, 400)).room).toBeLessThanOrEqual(1);
    await expect(page.getByRole('heading', { level: 1, name: 'Johan Byström' })).toBeInViewport();
    await expect(tabs(page).getByRole('link', { name: 'Översikt' })).toBeInViewport();
    const paneBox = (await pane.boundingBox())!;
    expect(paneBox.y + paneBox.height).toBeLessThanOrEqual(720);
    await expectNoAxeViolations(page);
    // Closed, the focus is on the button that opened it, on the title's line, and the page scrolls as one again.
    await pane.getByRole('button', { name: 'Stäng' }).click();
    await expect(door).toBeFocused();
    await expect(door).toBeInViewport();
    expect((await scrollPage(page, 0)).room).toBeGreaterThan(200);
  });
});

/**
 * One conversation per person, not one per tab (the product owner, 2026-11-14): "Öppna som samtal" in the assistant's pane
 * on any of a person's tabs (D136 item 9) lands on a conversation about the person, titled "Fråga om <name>" before
 * anything is written, with the person beside it drawn with the page's parts and tabs; the tab it came from is only the
 * pane's first tab. Changing the pane's tab changes its address and nothing else; Esc in the pane lets go of the person
 * and keeps the conversation.
 */
test.describe('a conversation about a person', () => {
  test.use({ viewport: wide });
  const box = (page: Page) => page.getByRole('combobox', { name: 'Svara i samtalet' });
  const pane = (page: Page) => page.getByRole('complementary', { name: 'Johan Byström' });

  test('one subject, two entry tabs: Frånvaro and Kontakt lead to the same person, each first in the pane', async ({
    page,
    api,
  }) => {
    await new People().route(page);
    for (const [section, label] of [
      [PRESENCE_LENS, 'Frånvaro'],
      [CONTACT, 'Kontakt'],
    ] as const) {
      await open(page, `/people/johan?section=${section}&from=%2Fstaff`);
      await page.getByRole('button', { name: 'Fråga AI', exact: true }).click();
      await page
        .getByRole('complementary', { name: 'Fråga AI', exact: true })
        .getByRole('link', { name: 'Öppna som samtal' })
        .click();
      // The address carries the person; the tab only says what the pane shows first.
      await expect(page).toHaveURL(`/conversations/new?person=johan&section=${section}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Fråga om Johan Byström' })).toBeVisible();
      await expect(page).toHaveTitle(`Fråga om Johan Byström · ${SITE}`);
      await expect(page.getByText('Samtal med assistenten', { exact: true })).toBeVisible();
      await expect(page.getByText('Fråga om Johan', { exact: true })).toBeVisible();
      await expect(box(page)).toBeFocused();
      // The pane is the person: the name as the link to their page at the same tab, the line under it, the tabs.
      await expect(pane(page).getByRole('link', { name: 'Johan Byström' })).toHaveAttribute(
        'href',
        new RegExp(`^/people/johan\\?section=${section.replace('.', '\\.')}&from=`),
      );
      await expect(pane(page).getByText('Lärare 4–6 · Bergsåkers skola', { exact: true })).toBeVisible();
      await expect(pane(page).getByRole('navigation', { name: 'Om Johan Byström' })).toBeVisible();
      await expect(pane(page).getByRole('region', { name: label, exact: true })).toBeVisible();
      // Only the reads: none of the page's actions.
      await expect(pane(page).getByRole('button', { name: 'Boka möte' })).toHaveCount(0);
      await expect(pane(page).getByRole('button', { name: 'Fråga assistenten' })).toHaveCount(0);
    }
    await expectNoAxeViolations(page);
    // The pane's Översikt is an address of the same conversation: the subject stays, nothing is asked.
    await pane(page).getByRole('link', { name: 'Översikt' }).click();
    await expect(page).toHaveURL('/conversations/new?person=johan');
    await expect(page.getByRole('heading', { level: 1, name: 'Fråga om Johan Byström' })).toBeVisible();
    await expect(pane(page).getByRole('region', { name: 'Frånvaro', exact: true })).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(`/conversations/new?person=johan&section=${CONTACT}`);
    await expect(pane(page).getByRole('region', { name: 'Kontakt', exact: true })).toBeVisible();
    expect(api.asked).toHaveLength(0);
    // Esc in the pane lets go of the person; the conversation stays and the box has the focus.
    await pane(page).getByRole('link', { name: 'Johan Byström' }).focus();
    await page.keyboard.press('Escape');
    await expect(page).toHaveURL('/conversations/new');
    await expect(page.getByRole('complementary', { name: 'Johan Byström' })).toHaveCount(0);
    // A conversation not asked yet that names nothing is Ny fråga's own page (D126 item 14).
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(/^God (morgon|förmiddag|eftermiddag|kväll), /);
    await expect(page.getByRole('combobox', { name: 'Vad vill du göra' })).toBeFocused();
  });

  test('an address from before, `?person=&section=`, opens the person with that tab first', async ({
    page,
    api: _,
  }) => {
    await new People().route(page);
    await open(page, `/conversations/new?person=johan&section=${PRESENCE_LENS}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Fråga om Johan Byström' })).toBeVisible();
    await expect(pane(page).getByRole('region', { name: 'Frånvaro', exact: true })).toBeVisible();
    // Tab reaches the pane's tabs from the box.
    await box(page).focus();
    const strip = pane(page).getByRole('navigation', { name: 'Om Johan Byström' });
    for (let i = 0; i < 12 && !(await strip.evaluate(el => el.contains(document.activeElement))); i++)
      await page.keyboard.press('Tab');
    expect(await strip.evaluate(el => el.contains(document.activeElement))).toBe(true);
  });
});

test.describe('1.4.10 reflow', () => {
  test.use({ viewport: narrow });
  test('the person as a page reflows at 320 px, at the overview and at a tab', async ({ page, api: _ }) => {
    await new People().route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await expect(page.getByRole('heading', { level: 1, name: 'Johan Byström' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await open(page, `/people/johan?from=%2Fstaff&section=${TALK_LENS}`);
    await expect(page.getByText('Skicka underlag om schemaläggning')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await open(page, `/people/karin?from=%2Fstaff&section=${TALK_LENS}`);
    await expect(page.getByRole('heading', { name: 'Åtgärdspunkter' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
  });
  test('an employment’s line, opened, and the units a person leads reflow at 320 px, long names and all (D155)', async ({
    page,
    api: _,
  }) => {
    const people = new People();
    const hillevi = 'Hillevi Wilhelmina Bergenstråhle-Lindqvist';
    people.employments = [
      {
        ...johanProfile().employments[0]!,
        above: [
          [
            {
              key: 'hillevi',
              name: hillevi,
              title: 'Biträdande rektor med ansvar för elevhälsan och fritidshemmet',
              opens: true,
            },
          ],
          [
            {
              key: 'elin',
              name: 'Elin Charlotta Lindqvist-Bergenstråhle',
              title: 'Skolchef för grundskolan, grundsärskolan och fritidshemmen',
              opens: true,
            },
          ],
          ...johanAbove().slice(2),
        ],
      },
      johanProfile().employments[1]!,
    ];
    people.line = {
      leads: [
        { ...FRITIDS, opens: true },
        FORSKOLA,
        { id: 'unit-lang', label: 'Individ- och arbetsmarknadsförvaltningens specialistenhet för anställningsstöd' },
      ],
      reports: 16,
    };
    await people.route(page);
    await open(page, '/people/johan?from=%2Fstaff');
    await foldOf(page, '2 chefer').click();
    await expect(higherOf(page, hillevi).getByRole('listitem')).toHaveCount(2);
    await expect(page.getByRole('list', { name: 'Enheter som Johan Byström leder' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
