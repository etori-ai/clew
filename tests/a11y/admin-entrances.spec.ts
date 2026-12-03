import type { Page } from '@playwright/test';
import type { EntranceDocument } from '@clew/contracts/entrances';
import { COMMUNICATION, EntrancesAdminMock, MANAGERS } from './entrances-admin';
import {
  desktop,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
  openSettings,
  phone,
  reflowProblems,
  test,
  type MockApi,
} from './support';

/**
 * Administration › Ingångar (D165, boards 14, 15, 16 and 30; slices 1c and 1f): the list of the entrances the person
 * keeps; one entrance's Innehåll, its sections and items in order, moved by keyboard and removed with the focus kept;
 * its Inställningar, its name, readers, views and, for whoever holds `admin.entrances`, its editors and whether
 * publishing is kept; "Lägg till från anslutna system" on a page of its own with "Erbjuds"; publishing; a draft saved
 * by someone else since (the 409), which is never overwritten; an editor who holds no capability, and one who may not
 * publish. Axe on every page and state, the keyboard through making an entrance, and reflow at 320 px.
 */
const LIST = '/admin/entrances';
const CONTENT = `/admin/entrances/${MANAGERS}`;
const SETTINGS = `/admin/entrances/${MANAGERS}/settings`;
const OFFERS = `/admin/entrances/${MANAGERS}/add?view=view-chef&section=section-new`;
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
/** What a polite or assertive live region says now: a move's announcement is cleared a moment after it is spoken. */
const spoken = (page: Page, text: string | RegExp) => page.locator('[aria-live]').filter({ hasText: text });
const panel = (page: Page) => page.getByRole('navigation', { name: 'Administration', exact: true });
const section = (page: Page, heading: string) => page.getByRole('region', { name: heading, exact: true });

const administrator = (api: MockApi) => {
  api.admin = true;
  api.capabilities = [...api.capabilities, 'admin.entrances'];
  api.entrancesAdmin = new EntrancesAdminMock();
  return api.entrancesAdmin;
};
/**
 * The managers' draft with two guidance pages: "Kom igång som chef", with a card in Ny som chef, and "Rehabilitering",
 * which no view places.
 */
const withPages = (api: MockApi) => {
  const mock = administrator(api);
  const draft = mock.draft(MANAGERS);
  draft.pages = [
    { key: 'page-start', slug: 'kom-igang', title: 'Kom igång som chef', blocks: [] },
    { key: 'page-rehab', slug: 'rehabilitering', title: 'Rehabilitering', line: 'Steg för steg.', blocks: [] },
  ];
  draft.views[0]!.sections[2]!.items.push({ kind: 'page', key: 'item-start', page: 'page-start' });
  return mock;
};
/** An entrance's editor who holds no capability at all: the session says nothing of administration. */
const editorOnly = (api: MockApi, keeps: string[]) => {
  api.admin = false;
  api.entrancesAdmin = new EntrancesAdminMock();
  api.entrancesAdmin.keeps = keeps;
  return api.entrancesAdmin;
};

test.describe('Administration › Ingångar', () => {
  test.use({ viewport: desktop });

  test('the list: each entrance by its name, its views, what it holds, who keeps it and its state', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, '/admin/connectors');
    await panel(page).getByRole('link', { name: 'Ingångar', exact: true }).click();
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(page.getByText('2 ingångar, 2 publicerade')).toBeVisible();
    const table = page.getByRole('table', { name: 'Ingångar' });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Ingång',
      'Vyer',
      'Innehåll',
      'Redaktörer',
      'Läge',
      'Ändrad',
    ]);
    const managers = table.getByRole('row', { name: /Chefer/ });
    await expect(managers).toContainText('/entrances/managers');
    await expect(managers).toContainText('Chef, Rektor');
    // The kinds as the reader's page says them: "Vy" is only ever the entrance's own view.
    await expect(managers).toContainText('2 verktyg, 1 siffra, 1 länk');
    await expect(managers).toContainText('IT och digitalisering');
    await expect(managers).toContainText('Ändringar är inte publicerade');
    await expect(table.getByRole('row', { name: /Kommunikation/ })).toContainText('Publicerad');
    // The row's name is the link that opens it.
    await expect(managers.getByRole('link', { name: 'Chefer' })).toHaveAttribute('href', CONTENT);
    await expectNoAxeViolations(page);
    const { hidden, unmarked } = await hiddenFocusStops(page);
    expect(hidden).toEqual([]);
    expect(unmarked).toEqual([]);
  });

  test('by keyboard: an entrance made, a view, a section, a thing of a connected system and a link added', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, LIST);
    const create = page.getByRole('link', { name: 'Ny ingång' });
    await create.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Ny ingång' });
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
    // The address is offered from the name, and said to be fixed once the entrance is made.
    await dialog.getByLabel('Namn').fill('Vård och omsorg');
    await expect(dialog.getByLabel('Adress')).toHaveValue('vard-och-omsorg');
    await expect(dialog.getByText(/går inte att ändra när ingången är skapad/)).toBeVisible();
    await dialog.getByRole('button', { name: 'Skapa ingången' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/admin/entrances/vard-och-omsorg');
    await expect(notices(page).getByText('Ingången Vård och omsorg är skapad.')).toBeAttached();
    await expect(page.getByRole('heading', { level: 1, name: 'Vård och omsorg' })).toBeVisible();
    await expect(page.getByText('Utkast', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Ingången har ingen vy ännu' })).toBeVisible();
    await expectNoAxeViolations(page);

    // A view, from Inställningar.
    await page.getByRole('link', { name: 'Ny vy' }).focus();
    await page.keyboard.press('Enter');
    const viewDialog = page.getByRole('dialog', { name: 'Ny vy' });
    await expect(viewDialog).toBeVisible();
    await viewDialog.getByLabel('Namn').fill('Undersköterska');
    await viewDialog.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    await expect(viewDialog).toBeHidden();
    await expect(notices(page).getByText('Vyn Undersköterska är tillagd.')).toBeAttached();
    await expect(page.getByRole('list', { name: 'Vyer' }).getByRole('link', { name: 'Undersköterska' })).toBeVisible();
    await expect(page).toHaveURL('/admin/entrances/vard-och-omsorg/settings');

    // A section, on Innehåll.
    await page.getByRole('navigation', { name: 'Om Vård och omsorg' }).getByRole('link', { name: 'Innehåll' }).click();
    await page.getByRole('link', { name: 'Nytt avsnitt' }).focus();
    await page.keyboard.press('Enter');
    const sectionDialog = page.getByRole('dialog', { name: 'Nytt avsnitt' });
    await sectionDialog.getByRole('textbox', { name: /^Rubrik/ }).fill('Ditt pass');
    await sectionDialog.getByLabel('Rad under rubriken').fill('Det du behöver i dag.');
    await page.keyboard.press('Enter');
    await expect(sectionDialog).toBeHidden();
    await expect(notices(page).getByText('Avsnittet Ditt pass är tillagt.')).toBeAttached();
    // The dialog gives the focus back to what opened it.
    await expect(page.getByRole('link', { name: 'Nytt avsnitt' })).toBeFocused();
    const pass = section(page, 'Ditt pass');
    await expect(pass.getByText('Det du behöver i dag.')).toBeVisible();

    // Something of a connected system, on its own page.
    await pass.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Något som redan finns' }).click();
    await expect(page).toHaveURL(
      /\/admin\/entrances\/vard-och-omsorg\/add\?view=view-[a-z0-9]{6}&section=section-[a-z0-9]{6}$/,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Lägg till från anslutna system' })).toBeVisible();
    await expect(page.getByText('Till Ditt pass i vyn Undersköterska. Du ser det du själv får använda.')).toBeVisible();
    const offers = page.getByRole('table', { name: 'Att lägga till' });
    await expect(offers.getByRole('columnheader')).toHaveText([
      'Namn',
      'Sort',
      'Från',
      'Erbjuds ingångens läsare',
      'I avsnittet',
    ]);
    // The count is a sum, every one of them, the source's to decide, or too few to count: never a blank.
    await expect(offers.getByRole('row', { name: /^Sjukfrånvaro Senaste/ })).toContainText('198 av 212');
    await expect(offers.getByRole('row', { name: /Beställ till ny medarbetare/ })).toContainText('Alla 212');
    await expect(offers.getByRole('row', { name: /HR-assistenten/ })).toContainText('Avgörs i Eneo');
    await expect(offers.getByRole('row', { name: /Öppna tillbud/ })).toContainText('För få läsare för att räknas');
    await expect(offers.getByRole('row', { name: /Beställ till ny medarbetare/ })).toContainText('Verktyg');
    await expectNoAxeViolations(page);
    const add = page.getByRole('button', { name: 'Lägg till Sjukfrånvaro', exact: true });
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Sjukfrånvaro är tillagd i Ditt pass.')).toBeAttached();
    // The button gives way to "Tillagd", which keeps the focus on the row.
    const placed = offers.getByRole('row', { name: /^Sjukfrånvaro Senaste/ });
    await expect(placed).toContainText('Tillagd');
    await expect(placed.getByText('Tillagd')).toBeVisible();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe('entrance-offer-figure_hr_sickLeave');
    // Narrowed by kind, in the address: a tool is a view or an action of a connected system.
    await page.getByRole('combobox', { name: 'Sort' }).click();
    await expect(page.getByRole('option')).toHaveText(['Verktyg', 'Siffra', 'Assistent']);
    await page.getByRole('option', { name: 'Verktyg' }).click();
    await expect(page).toHaveURL(/kind=tool/);
    await expect(offers.getByRole('row')).toHaveCount(5);
    await page.getByRole('link', { name: 'Klar' }).click();

    // A link, from the section's "Lägg till".
    await section(page, 'Ditt pass').getByRole('button', { name: 'Lägg till' }).click();
    await page.getByRole('menuitem', { name: 'Länk' }).click();
    const linkDialog = page.getByRole('dialog', { name: 'Ny länk' });
    await expect(linkDialog).toBeVisible();
    await linkDialog.getByRole('button', { name: 'Lägg till' }).click();
    await expect(linkDialog.getByText('Ge länken ett namn.', { exact: true })).toBeVisible();
    await linkDialog.getByRole('textbox', { name: /^Namn/ }).fill('Rutiner');
    await linkDialog.getByRole('textbox', { name: /^Adress/ }).fill('https://intranat.kommunen.se/rutiner');
    await linkDialog.getByRole('button', { name: 'Lägg till' }).click();
    await expect(linkDialog).toBeHidden();
    await expect(notices(page).getByText('Länken Rutiner är tillagd i Ditt pass.')).toBeAttached();
    const items = section(page, 'Ditt pass').getByRole('list', { name: 'Ditt pass' });
    // The focus goes to the new card's name, as it does for a page placed from the same menu.
    await expect(items.getByRole('link', { name: 'Rutiner' })).toBeFocused();
    await expect(items.getByRole('link')).toHaveText(['Sjukfrånvaro', 'Rutiner']);
    await expectNoAxeViolations(page);

    // The whole draft is what the server holds: the source's line under the thing, the link with its own name.
    const views = mock.draft('vard-och-omsorg').views;
    expect(views).toHaveLength(1);
    expect(views[0]!.name).toBe('Undersköterska');
    expect(views[0]!.sections[0]!.heading).toBe('Ditt pass');
    expect(views[0]!.sections[0]!.items.map(({ key: _key, ...rest }) => rest)).toEqual([
      { kind: 'figure', connector: 'hr', area: 'sickLeave', line: 'Senaste månadens sjukfrånvaro för läsarens enhet.' },
      { kind: 'link', name: 'Rutiner', address: 'https://intranat.kommunen.se/rutiner' },
    ]);
    for (const view of views) {
      expect(view.key).toMatch(/^view-[a-z0-9]{6}$/);
      for (const s of view.sections) expect(s.key).toMatch(/^section-[a-z0-9]{6}$/);
    }
  });

  test('items and sections move by keyboard, each move said, and a removal keeps the focus in the section', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    // An item: its handle, Enter for reorder mode, an arrow key a place, Escape to end.
    const handle = unit.getByRole('button', { name: 'Flytta Sjukfrånvaro' });
    await handle.focus();
    await page.keyboard.press('Enter');
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await page.keyboard.press('ArrowDown');
    await expect(spoken(page, /Sjukfrånvaro, plats 2 av 3/)).toBeAttached();
    await page.keyboard.press('Escape');
    await expect(unit.getByRole('list', { name: 'Din enhet' }).getByRole('link')).toHaveText([
      'hr.salaryReview',
      'Sjukfrånvaro',
      'Budgetuppföljning',
    ]);
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items.map(i => i.key))
      .toEqual(['item-salary', 'item-sick', 'item-budget']);
    // A section: its own buttons, the move said, the focus on the button pressed.
    const down = unit.getByRole('button', { name: 'Flytta ned Din enhet' });
    await down.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Din enhet, plats 2 av 3.')).toBeAttached();
    await expect(page.getByRole('region').getByRole('heading', { level: 2 })).toHaveText([
      'Ta hjälp av HR',
      'Din enhet',
      'Ny som chef',
    ]);
    await expect(page.getByRole('button', { name: 'Flytta ned Din enhet' })).toBeFocused();
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading))
      .toEqual(['Ta hjälp av HR', 'Din enhet', 'Ny som chef']);
    // A removed item gives the focus to the item after it, and the last one in a section to its heading.
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Sjukfrånvaro' }).click();
    await expect(page.getByRole('link', { name: 'Budgetuppföljning' })).toBeFocused();
    await expect(notices(page).getByText('Sjukfrånvaro är borttagen ur Din enhet.')).toBeAttached();
    await section(page, 'Ta hjälp av HR').getByRole('button', { name: 'Ta bort Chefshandboken' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Ta hjälp av HR' })).toBeFocused();
    await expect(section(page, 'Ta hjälp av HR').getByText('Inget i avsnittet ännu.')).toBeVisible();
    // A section that holds something is asked for first; cancelling gives the focus back to its button.
    const removeUnit = section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Din enhet' });
    await removeUnit.click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort Din enhet' });
    await expect(confirm).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(removeUnit).toBeFocused();
    await removeUnit.click();
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(page.getByRole('heading', { level: 2, name: 'Ny som chef' })).toBeFocused();
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading))
      .toEqual(['Ta hjälp av HR', 'Ny som chef']);
  });

  test('by keyboard: a page the entrance already has is placed in a section; one already there is shown, not offered', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withPages(api);
    await open(page, CONTENT);
    // "Sidor" says which page no view places: the state this resolves.
    const rehab = page
      .getByRole('region', { name: /^Sidor/ })
      .getByRole('listitem')
      .filter({ hasText: 'Rehabilitering' });
    await expect(rehab).toContainText('Står inte i någon vy, och inget kort leder hit.');
    const newcomer = section(page, 'Ny som chef');
    await newcomer.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    // The ways to a page read together: a new one, one the entrance has, something of a connected system.
    const items = page.getByRole('menuitem');
    await expect(items).toHaveText([/^Ny sida$/, /^Sida i ingången/, /^Något som redan finns/, /^Länk$/]);
    await expect(items.nth(1)).toContainText('En sida som ingången redan har');
    await expect(items.nth(2)).toContainText('Från ett anslutet system');
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef&place=section-new`);
    // The page editor's own chooser of a page, for a card in the section.
    const dialog = page.getByRole('dialog', { name: 'Kort till en sida' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('I avsnittet Ny som chef. En sida som ingången redan har.')).toBeVisible();
    await expectNoAxeViolations(page);
    const choice = dialog.getByRole('combobox', { name: /^Sida/ });
    await choice.focus();
    await page.keyboard.press('Enter');
    // A page the section already leads to is shown, says so, and is not offered again.
    const already = page.getByRole('option', { name: /^Kom igång som chef/ });
    await expect(already).toHaveAttribute('aria-disabled', 'true');
    await expect(already).toContainText('Finns redan i avsnittet.');
    await expect(page.getByRole('option', { name: /^Rehabilitering/ })).not.toHaveAttribute('aria-disabled', 'true');
    await expectNoAxeViolations(page);
    await page.keyboard.type('Reh');
    await page.keyboard.press('Enter');
    await expect(choice).toContainText('Rehabilitering');
    await dialog.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    // The card is in the section, the focus on its name, and it is said once.
    const placed = newcomer.getByRole('link', { name: 'Rehabilitering', exact: true });
    await expect(placed).toBeFocused();
    await expect(notices(page).getByText('Sidan Rehabilitering är tillagd i Ny som chef.')).toHaveCount(1);
    // Each row's name, the link that leads to the page's editor (a page's line is behind its pencil).
    await expect(newcomer.getByRole('list', { name: 'Ny som chef' }).locator('[id^="entrance-item-"]')).toHaveText([
      'Kom igång som chef',
      'Rehabilitering',
    ]);
    // What was sent: the whole draft with a card to the page, by its key, under a key of its own; its line empty.
    const puts = mock.writes.filter(w => w.method === 'PUT');
    expect(puts).toHaveLength(1);
    const sent = (puts[0]!.body as { document: EntranceDocument }).document;
    expect(sent.views[0]!.sections[2]!.items.at(-1)).toEqual({
      kind: 'page',
      key: expect.stringMatching(/^item-[a-z0-9]{6}$/),
      page: 'page-rehab',
    });
    expect(sent.pages).toEqual(mock.draft(MANAGERS).pages);
    await expect(rehab).toContainText('Kort till sidan finns i Chef › Ny som chef.');
    // With a card to every page here, the choice says why it offers nothing.
    await newcomer.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    const none = page.getByRole('menuitem', { name: /^Sida i ingången/ });
    await expect(none).toHaveAttribute('aria-disabled', 'true');
    await expect(none).toContainText('Avsnittet har redan ett kort till varje sida i ingången.');
    await page.keyboard.press('Escape');
    // The same page may stand in another section: there both are offered.
    await open(page, `${CONTENT}?view=view-chef&place=section-unit`);
    await page.getByRole('dialog', { name: 'Kort till en sida' }).getByRole('combobox', { name: /^Sida/ }).click();
    await expect(page.getByRole('option')).toHaveCount(2);
    for (const option of await page.getByRole('option').all())
      await expect(option).not.toHaveAttribute('aria-disabled', 'true');
  });

  test('"Sida i ingången" is disabled with its reason while the entrance has no page', async ({ page, api }) => {
    administrator(api);
    await open(page, CONTENT);
    await section(page, 'Din enhet').getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    const choice = page.getByRole('menuitem', { name: /^Sida i ingången/ });
    await expect(choice).toHaveAttribute('aria-disabled', 'true');
    await expect(choice).toContainText('Ingången har ingen sida ännu.');
    await expect(choice).not.toHaveAttribute('href');
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(section(page, 'Din enhet').getByRole('button', { name: 'Lägg till' })).toBeFocused();
  });

  test('an item that does not resolve for the editor is drawn by its title where they may know its system', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.knownLost = true;
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    const lost = unit.getByRole('listitem').filter({ hasText: 'Lönerevision' });
    await expect(lost.getByRole('link', { name: 'Lönerevision' })).toBeVisible();
    await expect(lost.getByText('Verktyg · Personalsystemet')).toBeVisible();
    await expect(lost.getByText('Visas inte för dig')).toBeVisible();
    await expect(unit.getByText('hr.salaryReview')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test("an item's dialog: the line under its name, and one that no longer resolves says so", async ({ page, api }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    const lost = unit.getByRole('listitem').filter({ hasText: 'hr.salaryReview' });
    await expect(lost.getByText('Visas inte för dig')).toBeVisible();
    const name = unit.getByRole('link', { name: 'hr.salaryReview' });
    await name.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'hr.salaryReview' });
    await expect(dialog.getByText('Det här visas inte för dig')).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(name).toBeFocused();
    // A thing's line is the editor's: first what the source declares, then what they write.
    await unit.getByRole('link', { name: 'Budgetuppföljning' }).click();
    const budget = page.getByRole('dialog', { name: 'Budgetuppföljning' });
    await expect(budget.getByText('Verktyg · Ekonomisystemet')).toBeVisible();
    await expect(budget.getByText(/Från början står systemets egen beskrivning här\./)).toBeVisible();
    await budget.getByLabel('Rad under namnet').fill('Följ upp varje månad.');
    await budget.getByRole('button', { name: 'Spara' }).click();
    await expect(budget).toBeHidden();
    await expect(unit.getByText('Följ upp varje månad.')).toBeVisible();
    await expect(unit.getByRole('link', { name: 'Budgetuppföljning' })).toBeFocused();
    await expect.poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items[2]!.line).toBe('Följ upp varje månad.');
  });

  test("by keyboard: a card's owner and state are set and cleared in its dialog, and its row shows them (D167 item 7)", async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    const name = unit.getByRole('link', { name: 'Budgetuppföljning' });
    await name.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Budgetuppföljning' });
    const owner = dialog.getByRole('textbox', { name: /^Ägare/ });
    const states = dialog.getByRole('radiogroup', { name: /^Tillstånd/ });
    await expect(owner).toHaveValue('');
    await expect(states.getByRole('radio')).toHaveCount(3);
    await expect(states.getByRole('radio', { name: 'Inget' })).toBeChecked();
    await expectNoAxeViolations(page);
    // From the line to the owner, typed; to the state, and an arrow chooses "Ny".
    await dialog.getByLabel('Rad under namnet').focus();
    await page.keyboard.press('Tab');
    await expect(owner).toBeFocused();
    await page.keyboard.type('  Ekonomiavdelningen ');
    await page.keyboard.press('Tab');
    await expect(states.getByRole('radio', { name: 'Inget' })).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(states.getByRole('radio', { name: 'Ny', exact: true })).toBeChecked();
    await dialog.getByRole('button', { name: 'Spara' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(name).toBeFocused();
    // The row says both, as the reader's card does.
    const row = unit.getByRole('listitem', { name: 'Budgetuppföljning', exact: true });
    await expect(row.getByText('Ny', { exact: true })).toBeVisible();
    await expect(row.getByText('Ägs av Ekonomiavdelningen', { exact: true })).toBeVisible();
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items[2])
      .toMatchObject({ owner: 'Ekonomiavdelningen', state: 'new' });
    // Opened again: the two as saved; the owner emptied and "Inget" chosen take them away.
    await page.keyboard.press('Enter');
    await expect(owner).toHaveValue('Ekonomiavdelningen');
    await expect(states.getByRole('radio', { name: 'Ny', exact: true })).toBeChecked();
    await owner.focus();
    await page.keyboard.press('ControlOrMeta+a');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Tab');
    await page.keyboard.press('ArrowUp');
    await expect(states.getByRole('radio', { name: 'Inget' })).toBeChecked();
    await dialog.getByRole('button', { name: 'Spara' }).focus();
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(row.getByText(/^Ägs av/)).toHaveCount(0);
    await expect(row.getByText('Ny', { exact: true })).toHaveCount(0);
    await expect.poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items[2]).not.toHaveProperty('owner');
    expect(mock.draft(MANAGERS).views[0]!.sections[0]!.items[2]).not.toHaveProperty('state');
    // A figure is a tile: its dialog has neither.
    const figure = unit
      .getByRole('listitem')
      .filter({ hasText: 'Senaste månadens sjukfrånvaro' })
      .locator('[id^="entrance-item-"]');
    await figure.click();
    const figureDialog = page.getByRole('dialog');
    await expect(figureDialog.getByLabel('Rad under namnet')).toBeVisible();
    await expect(figureDialog.getByRole('textbox', { name: /^Ägare/ })).toHaveCount(0);
    await expect(figureDialog.getByRole('radiogroup', { name: /^Tillstånd/ })).toHaveCount(0);
  });

  test('a draft saved by someone else since is never overwritten: said at once, and nothing looks usable until read in', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    mock.savedElsewhere = true;
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Budgetuppföljning' }).click();
    const sentence = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
    await expect(page.getByRole('main').getByText(sentence)).toBeVisible();
    // Spoken as it happens, and the focus on the one way on.
    await expect(spoken(page, sentence)).toBeAttached();
    const reload = page.getByRole('button', { name: 'Läs in igen' });
    await expect(reload).toBeFocused();
    // Nothing of the editor's was sent over it, and the page shows the draft as the server last answered.
    expect(mock.draft(MANAGERS).line).toBe('Ändrad av en annan redaktör');
    expect(mock.draft(MANAGERS).views[0]!.sections[0]!.items).toHaveLength(3);
    await expect(section(page, 'Din enhet').getByRole('link', { name: 'Budgetuppföljning' })).toBeVisible();
    await expectNoAxeViolations(page);
    // What changes the draft is disabled as Astryx disables, and says why; the handles are gone.
    const unit = section(page, 'Din enhet');
    for (const name of ['Ta bort Sjukfrånvaro', 'Flytta ned Din enhet', 'Ta bort Din enhet', 'Lägg till'])
      await expect(unit.getByRole('button', { name, exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(unit.getByRole('button', { name: 'Flytta Sjukfrånvaro' })).toHaveCount(0);
    await unit.getByRole('button', { name: 'Ta bort Sjukfrånvaro' }).click({ force: true });
    expect(mock.writes.filter(w => w.method === 'PUT')).toHaveLength(1);
    // A dialog refuses where the change is made: it stays, keeps what was written and says why.
    await unit.getByRole('link', { name: 'Sjukfrånvaro' }).click();
    const dialog = page.getByRole('dialog', { name: 'Sjukfrånvaro' });
    await dialog.getByLabel('Rad under namnet').fill('Mitt eget.');
    await dialog.getByRole('button', { name: 'Spara' }).click();
    await expect(
      dialog.getByText('Någon annan har ändrat ingången. Läs in den igen innan du ändrar något.'),
    ).toBeVisible();
    await expect(dialog.getByLabel('Rad under namnet')).toHaveValue('Mitt eget.');
    expect(mock.writes.filter(w => w.method === 'PUT')).toHaveLength(1);
    await page.keyboard.press('Escape');
    await reload.click();
    await expect(page.getByRole('main').getByText(sentence)).toBeHidden();
    await expect(page.getByText('Ändrad av en annan redaktör')).toBeVisible();
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Budgetuppföljning' }).click();
    await expect.poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items).toHaveLength(2);
    expect(mock.draft(MANAGERS).line).toBe('Ändrad av en annan redaktör');
  });

  test('a refusal partway through a run takes back what was not saved and says so; what was saved is still said', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.changeDelay = 600;
    mock.refuseOn = { put: 2, message: 'En vy kan visa högst 4 siffror.' };
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    await unit.getByRole('button', { name: 'Ta bort Sjukfrånvaro' }).click();
    // Made while the first save is on its way, so it goes in the second, which is refused.
    await unit.getByRole('button', { name: 'Ta bort Budgetuppföljning' }).click();
    const refused = 'En vy kan visa högst 4 siffror. Det som inte hann sparas är taget tillbaka.';
    await expect(page.getByRole('main').getByText(refused)).toBeVisible();
    await expect(spoken(page, refused)).toBeAttached();
    await expect(notices(page).getByText('Sjukfrånvaro är borttagen ur Din enhet.')).toBeAttached();
    await expect(unit.getByRole('list', { name: 'Din enhet' }).getByRole('link')).toHaveText([
      'hr.salaryReview',
      'Budgetuppföljning',
    ]);
    expect(mock.draft(MANAGERS).views[0]!.sections[0]!.items.map(i => i.key)).toEqual(['item-salary', 'item-budget']);
  });

  test("one saving per entrance: a change on Innehåll waits for the one the offers' page has on its way", async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    mock.changeDelay = 1500;
    await open(page, OFFERS);
    await page.getByRole('button', { name: 'Lägg till Sjukfrånvaro', exact: true }).click();
    await page.getByRole('link', { name: 'Klar' }).click();
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    // The thing added is drawn while its save is on its way, and a move made at once goes after it.
    await expect(section(page, 'Ny som chef').getByRole('link', { name: 'Sjukfrånvaro' })).toBeVisible();
    await section(page, 'Din enhet').getByRole('button', { name: 'Flytta ned Din enhet' }).click();
    // Both are saved, one revision after the other, and neither is taken for someone else's change.
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading), { timeout: 8000 })
      .toEqual(['Ta hjälp av HR', 'Din enhet', 'Ny som chef']);
    expect(mock.writes.filter(w => w.method === 'PUT').map(w => (w.body as { revision: number }).revision)).toEqual([
      4, 5,
    ]);
    await expect(page.getByText('Ingången har ändrats sedan du öppnade den.', { exact: false })).toHaveCount(0);
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items.map(i => i.kind)).toEqual(['figure']);
  });

  test('a tool of a connected system is offered as a tool whose readers its source decides, and placed it is checked as one', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.offers.push({
      kind: 'tool',
      ref: 'tool:communication:mailing',
      id: 'communication:mailing',
      tool: 'mailing',
      connector: 'communication',
      name: 'Utskick',
      description: 'Ett brev till hushållen i de områden du väljer.',
      source: 'Kommunikation',
      model: false,
      kept: false,
      personal: false,
      offered: 'source-decides',
    });
    await open(page, `${OFFERS}&kind=tool`);
    const offers = page.getByRole('table', { name: 'Att lägga till' });
    const row = offers.getByRole('row', { name: /^Utskick/ });
    await expect(row).toContainText('Verktyg');
    await expect(row).toContainText('Avgörs i Kommunikation');
    await expectNoAxeViolations(page);
    const add = page.getByRole('button', { name: 'Lägg till Utskick', exact: true });
    await add.focus();
    await page.keyboard.press('Enter');
    await expect(row).toContainText('Tillagd');
    // The item is the tool by its connector and key, its line the source's description, until the editor changes it.
    await expect
      .poll(() => mock.draft(MANAGERS).views[0]!.sections[2]!.items)
      .toEqual([
        {
          kind: 'tool',
          key: expect.stringMatching(/^item-[a-z0-9]{6}$/),
          id: 'communication:mailing',
          line: 'Ett brev till hushållen i de områden du väljer.',
        },
      ]);
    await page.getByRole('link', { name: 'Klar' }).click();
    const placed = section(page, 'Ny som chef');
    await expect(placed.getByRole('link', { name: 'Utskick' })).toBeVisible();
    await expect(placed.getByText('Verktyg · Kommunikation')).toBeVisible();
  });

  test('"Tillagd" is about the section added to: the same thing may stand in another; a refused add gives the focus back', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    // Sjukfrånvaro stands in Din enhet: there it is added, in Ny som chef it may be added too.
    await open(page, `/admin/entrances/${MANAGERS}/add?view=view-chef&section=section-unit`);
    const rowIn = (name: RegExp) => page.getByRole('table', { name: 'Att lägga till' }).getByRole('row', { name });
    await expect(rowIn(/^Sjukfrånvaro Senaste/)).toContainText('Tillagd');
    await open(page, OFFERS);
    await expect(rowIn(/^Sjukfrånvaro Senaste/).getByRole('button', { name: 'Lägg till Sjukfrånvaro' })).toBeVisible();
    // The server refuses it: "Tillagd" goes, the button is back, and so is the focus.
    mock.refuseOn = { put: 1, message: 'Du kan bara lägga till sådant som du själv får använda.' };
    const add = page.getByRole('button', { name: 'Lägg till Sjukfrånvaro', exact: true });
    await add.focus();
    await page.keyboard.press('Enter');
    // On the page: the same words are spoken in the live region for a moment, which is not what is checked here.
    await expect(
      page
        .getByRole('main')
        .getByText(
          'Du kan bara lägga till sådant som du själv får använda. Det som inte hann sparas är taget tillbaka.',
        ),
    ).toBeVisible();
    await expect(add).toBeFocused();
    await expect(notices(page).getByText('Sjukfrånvaro är tillagd i Ny som chef.')).toHaveCount(0);
  });

  test('an address that names what the draft no longer has loses that part', async ({ page, api }) => {
    administrator(api);
    await open(page, `${CONTENT}?view=view-chef&item=item-gone`);
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    await open(page, `${CONTENT}?view=view-chef&section=section-gone`);
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    await open(page, `${CONTENT}?view=view-gone`);
    await expect(page).toHaveURL(CONTENT);
    await expect(page.getByRole('combobox', { name: 'Vy' })).toContainText('Chef');
    await open(page, `${SETTINGS}?view=view-gone`);
    await expect(page).toHaveURL(SETTINGS);
  });

  test('publishing: the draft with changes becomes what readers get, and the head says so', async ({ page, api }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    await expect(page.getByText('Ändringar är inte publicerade')).toBeVisible();
    await page.getByRole('button', { name: 'Publicera' }).click();
    await expect(
      notices(page).getByText('Chefer är publicerad. Läsarna ser nu ingången så som den ser ut här.'),
    ).toBeAttached();
    await expect(page.getByText('Publicerad', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicera' })).toHaveCount(0);
    // The button went with what it published: the focus is on the entrance's name.
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer' })).toBeFocused();
    expect(mock.writes.at(-1)).toEqual({
      method: 'POST',
      path: '/admin/entrances/managers/publish',
      body: { revision: 4 },
    });
    await expect(page.getByRole('link', { name: 'Visa ingången' })).toHaveAttribute('href', '/entrances/managers');
    await expectNoAxeViolations(page);
  });

  test('Inställningar: the name and readers saved, the editors and whether an administrator publishes', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, SETTINGS);
    await expect(page).toHaveTitle(/^Inställningar · Chefer/);
    // The tabs are links, each with its own address (D126 rule 9); the current one is marked.
    await expect(
      page.getByRole('navigation', { name: 'Om Chefer' }).getByRole('link', { name: 'Inställningar' }),
    ).toHaveAttribute('aria-current', 'true');
    await expect(page.getByLabel('Adress')).toHaveValue(MANAGERS);
    await expect(page.getByText('Visas först för Rektorer. 1 avsnitt, 0 kort.')).toBeVisible();
    // The readers' audience is said as a colleague would say it.
    await expect(
      page.getByText('Den som inte är med ser inte att ingången finns, inte ens med adressen.'),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await page.getByLabel('Beskrivning').fill('För alla chefer i kommunen');
    await page.getByRole('button', { name: 'Spara', exact: true }).click();
    await expect(notices(page).getByText('Ingången är sparad i utkastet.')).toBeAttached();
    expect(mock.draft(MANAGERS).line).toBe('För alla chefer i kommunen');
    await expect(page.getByText('För alla chefer i kommunen').first()).toBeVisible();
    // A view moved by its handle.
    const handle = page.getByRole('button', { name: 'Flytta Rektor' });
    await handle.focus();
    await page.keyboard.press('Enter');
    await page.keyboard.press('ArrowUp');
    await expect(spoken(page, /Rektor, plats 1 av 2/)).toBeAttached();
    await page.keyboard.press('Escape');
    await expect.poll(() => mock.draft(MANAGERS).views.map(v => v.name)).toEqual(['Rektor', 'Chef']);
    // Editors: one removed, the focus to the way to add; publishing kept to an administrator, at once.
    const editors = section(page, 'Redaktörer');
    await editors.getByRole('button', { name: 'Ta bort IT och digitalisering' }).click();
    await expect(notices(page).getByText('IT och digitalisering är inte längre redaktör.')).toBeAttached();
    await expect(editors.getByRole('link', { name: 'Lägg till' })).toBeFocused();
    await expect(editors.getByText('Inga redaktörer.', { exact: false })).toBeVisible();
    await editors.getByRole('switch', { name: 'Bara en administratör publicerar' }).click();
    await expect(notices(page).getByText('Bara en administratör publicerar ingången.')).toBeAttached();
    expect(mock.records.find(r => r.slug === MANAGERS)!.publishKept).toBe(true);
    // No editor left is saved as nobody chosen, which the server takes: only an administrator keeps the entrance.
    expect(mock.records.find(r => r.slug === MANAGERS)!.editors).toEqual({
      mode: 'selected',
      roles: [],
      units: [],
      groups: [],
    });
    // The editors' dialog is the audience editor Anslutna system has, without "everyone": editors are always chosen.
    await editors.getByRole('link', { name: 'Lägg till' }).click();
    const dialog = page.getByRole('dialog', { name: 'Redaktörer' });
    await expect(dialog.getByText('Vilka får ändra ingången', { exact: true })).toBeVisible();
    await expect(dialog.getByRole('radio')).toHaveCount(0);
    await expect(dialog.getByText('Alla som är inloggade')).toHaveCount(0);
    await expect(dialog.getByRole('group', { name: 'Roller' })).toBeVisible();
    await expect(
      dialog.getByText('Ingen är vald. Då ändrar bara den som har behörigheten Administrera ingångar ingången.'),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(editors.getByRole('link', { name: 'Lägg till' })).toBeFocused();
  });

  test("a view's dialog and its removal say what they do in plain words, one section in the singular", async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, SETTINGS);
    // A view with one section is removed with it, in the singular.
    await page.getByRole('button', { name: 'Ta bort Rektor' }).click();
    await expect(
      page
        .getByRole('alertdialog', { name: 'Ta bort Rektor' })
        .getByText('Vyn tas bort ur utkastet med sitt avsnitt och allt i det.'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByRole('list', { name: 'Vyer' }).getByRole('link', { name: 'Chef' }).click();
    await expect(
      page
        .getByRole('dialog', { name: 'Ändra vyn' })
        .getByText('Vyn öppnas först för alla som inte är med i någon annan vy.'),
    ).toBeVisible();
    await page.keyboard.press('Escape');
  });

  test('an entrance removed behind a confirmation', async ({ page, api }) => {
    const mock = administrator(api);
    await open(page, `/admin/entrances/${COMMUNICATION}`);
    await page.getByRole('button', { name: 'Ta bort' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort Kommunikation' });
    await expect(confirm).toContainText('/entrances/communication');
    await expectNoAxeViolations(page);
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(page).toHaveURL(LIST);
    await expect(notices(page).getByText('Kommunikation är borttagen.')).toBeAttached();
    expect(mock.records.map(r => r.slug)).toEqual([MANAGERS]);
  });

  test('an editor who holds no capability reaches Ingångar, and of an entrance an administrator publishes', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = editorOnly(api, [COMMUNICATION]);
    await open(page, '/');
    // The session says they keep an entrance: Administration is in the person menu (D167 item 3), and the shell asked
    // nothing more for it.
    expect(mock.listReads).toBe(0);
    await (await openSettings(page)).getByRole('link', { name: 'Administration', exact: true }).click();
    // `/admin` leads them to the one section that is theirs.
    await expect(page).toHaveURL(LIST);
    await expect(panel(page).getByRole('link')).toHaveText(['Ingångar']);
    await expect(page.getByRole('link', { name: 'Ny ingång' })).toHaveCount(0);
    const table = page.getByRole('table', { name: 'Ingångar' });
    await expect(table.getByRole('row')).toHaveCount(2);
    await table.getByRole('link', { name: 'Kommunikation' }).click();
    await expect(page.getByText('Den här ingången publiceras av en administratör.')).toBeVisible();
    // Nothing they may not do is drawn.
    await expect(page.getByRole('button', { name: 'Publicera' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ta bort', exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
    await page
      .getByRole('navigation', { name: 'Om Kommunikation' })
      .getByRole('link', { name: 'Inställningar' })
      .click();
    await expect(page.getByRole('heading', { level: 2, name: 'Vyer' })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Redaktörer' })).toHaveCount(0);
    await expect(page.getByRole('switch', { name: 'Bara en administratör publicerar' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // An entrance they do not keep is an address nobody made.
    await open(page, CONTENT);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingången finns inte' })).toBeVisible();
  });

  test('an editor whose list cannot be read is told so, with a way to try again, never that they may not', async ({
    page,
    api,
  }) => {
    const mock = editorOnly(api, [COMMUNICATION]);
    mock.listFails = true;
    await open(page, LIST);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Något gick fel. Försök igen.' })).toBeVisible();
    await expect(page.getByText('Du saknar behörighet', { exact: false })).toHaveCount(0);
    await expect(page.getByText('Du är inte redaktör', { exact: false })).toHaveCount(0);
    mock.listFails = false;
    await page.getByRole('button', { name: 'Försök igen' }).click();
    await expect(
      page.getByRole('table', { name: 'Ingångar' }).getByRole('link', { name: 'Kommunikation' }),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('Back from an entrance just made returns to the list, not to the dialog that made it', async ({ page, api }) => {
    administrator(api);
    await open(page, LIST);
    await page.getByRole('link', { name: 'Ny ingång' }).click();
    const dialog = page.getByRole('dialog', { name: 'Ny ingång' });
    await dialog.getByLabel('Namn').fill('Vård och omsorg');
    await dialog.getByRole('button', { name: 'Skapa ingången' }).click();
    await expect(page).toHaveURL('/admin/entrances/vard-och-omsorg');
    await page.goBack();
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole('dialog', { name: 'Ny ingång' })).toHaveCount(0);
  });

  test('made an editor, Administration comes into the person menu with the session after the entrances change, without a reload', async ({
    page,
    api,
  }) => {
    const mock = editorOnly(api, []);
    await open(page, '/');
    const administration = async () =>
      (await openSettings(page)).getByRole('link', { name: 'Administration', exact: true });
    await expect(await administration()).toHaveCount(0);
    await page.keyboard.press('Escape');
    // A mark that a reload would wipe.
    await page.evaluate(() => ((window as unknown as { stayed: boolean }).stayed = true));
    // Someone else's entrance changes: the session is read again, and says nothing new for this person.
    const first = page.waitForResponse(r => r.url().endsWith('/api/auth/session'));
    await api.entrancesChanged();
    await first;
    await page.waitForTimeout(300);
    await expect(await administration()).toHaveCount(0);
    await page.keyboard.press('Escape');
    // Now they are made an editor: Administration comes, and the page was never loaded again.
    mock.keeps = [COMMUNICATION];
    const second = page.waitForResponse(r => r.url().endsWith('/api/auth/session'));
    await api.entrancesChanged();
    await second;
    await expect(async () => {
      const link = await administration();
      const seen = await link.isVisible();
      if (!seen) await page.keyboard.press('Escape');
      expect(seen).toBe(true);
    }).toPass();
    expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
    expect(mock.listReads).toBe(0);
  });

  test('a draft answered without its checks and names draws every item by what it points at, none as lost', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.bare = true;
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    await expect(unit.getByRole('list', { name: 'Din enhet' }).getByRole('link')).toHaveText([
      'hr/sickLeave',
      'hr.salaryReview',
      'finance.budget',
    ]);
    await expect(page.getByText('Visas inte för dig')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a person who keeps no entrance and holds no capability is told so', async ({ page, api }) => {
    editorOnly(api, []);
    await open(page, LIST);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Du saknar behörighet till administrationen' }),
    ).toBeVisible();
    await open(page, '/');
    await expect((await openSettings(page)).getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
  });
});

test.describe('Administration › Ingångar on small screens', () => {
  test.use({ viewport: narrow });
  for (const [name, path, landmark] of [
    ['the list', LIST, 'Ingångar'],
    ['Innehåll', CONTENT, 'Din enhet'],
    ['Inställningar', SETTINGS, 'Vyer'],
    ['the offers', OFFERS, 'Att lägga till'],
  ] as const)
    test(`${name} reflows at 320 px, a table as a list`, async ({ page, api }) => {
      administrator(api);
      await open(page, path);
      await expect(page.getByRole(path === CONTENT ? 'region' : 'list', { name: landmark }).first()).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });
  test("a section's dialog reflows at 320 px, on a phone the list is a list", async ({ page, api }) => {
    administrator(api);
    await open(page, `${CONTENT}?view=view-chef&section=section-unit`);
    await expect(page.getByRole('dialog', { name: 'Ändra avsnittet' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.setViewportSize(phone);
    await open(page, LIST);
    await expect(page.getByRole('list', { name: 'Ingångar' }).getByRole('link', { name: 'Chefer' })).toBeVisible();
  });
  test('"Sida i ingången" reflows at 320 px, its choice open', async ({ page, api }) => {
    withPages(api);
    await open(page, `${CONTENT}?view=view-chef&place=section-new`);
    const dialog = page.getByRole('dialog', { name: 'Kort till en sida' });
    await expect(dialog).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await dialog.getByRole('combobox', { name: /^Sida/ }).click();
    await expect(page.getByRole('option', { name: /^Kom igång som chef/ })).toContainText('Finns redan i avsnittet.');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
