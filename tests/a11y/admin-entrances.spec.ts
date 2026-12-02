import type { Page } from '@playwright/test';
import { COMMUNICATION, EntrancesAdminMock, MANAGERS } from './entrances-admin';
import {
  desktop,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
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
    await expect(managers).toContainText('2 vyer, 1 siffra, 1 länk');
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
      'I ingången',
    ]);
    // The count is a sum, every one of them, the source's to decide, or nothing where it is not counted.
    await expect(offers.getByRole('row', { name: /^Sjukfrånvaro Senaste/ })).toContainText('198 av 212');
    await expect(offers.getByRole('row', { name: /Beställ till ny medarbetare/ })).toContainText('Alla 212');
    await expect(offers.getByRole('row', { name: /HR-assistenten/ })).toContainText('Avgörs i Eneo');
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
    // Narrowed by kind, in the address.
    await page.getByRole('combobox', { name: 'Sort' }).click();
    await page.getByRole('option', { name: 'Åtgärd' }).click();
    await expect(page).toHaveURL(/kind=action/);
    await expect(offers.getByRole('row')).toHaveCount(2);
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
    await expect(budget.getByText('Vy · Ekonomisystemet')).toBeVisible();
    await budget.getByLabel('Rad under namnet').fill('Följ upp varje månad.');
    await budget.getByRole('button', { name: 'Spara' }).click();
    await expect(budget).toBeHidden();
    await expect(unit.getByText('Följ upp varje månad.')).toBeVisible();
    await expect(unit.getByRole('link', { name: 'Budgetuppföljning' })).toBeFocused();
    await expect.poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items[2]!.line).toBe('Följ upp varje månad.');
  });

  test('a draft saved by someone else since is never overwritten: the editor is told and reads it in again', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    mock.savedElsewhere = true;
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Budgetuppföljning' }).click();
    const banner = page.getByText('Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.');
    await expect(banner).toBeVisible();
    // Nothing of the editor's was sent over it, and the page shows the draft as the server last answered.
    expect(mock.draft(MANAGERS).line).toBe('Ändrad av en annan redaktör');
    expect(mock.draft(MANAGERS).views[0]!.sections[0]!.items).toHaveLength(3);
    await expect(section(page, 'Din enhet').getByRole('link', { name: 'Budgetuppföljning' })).toBeVisible();
    await expectNoAxeViolations(page);
    // Further changes wait for the reading.
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Sjukfrånvaro' }).click();
    expect(mock.writes.filter(w => w.method === 'PUT')).toHaveLength(1);
    await page.getByRole('button', { name: 'Läs in igen' }).click();
    await expect(banner).toBeHidden();
    await expect(page.getByText('Ändrad av en annan redaktör')).toBeVisible();
    await section(page, 'Din enhet').getByRole('button', { name: 'Ta bort Budgetuppföljning' }).click();
    await expect.poll(() => mock.draft(MANAGERS).views[0]!.sections[0]!.items).toHaveLength(2);
    expect(mock.draft(MANAGERS).line).toBe('Ändrad av en annan redaktör');
  });

  test('publishing: the draft with changes becomes what readers get, and the head says so', async ({ page, api }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    await expect(page.getByText('Ändringar är inte publicerade')).toBeVisible();
    await page.getByRole('button', { name: 'Publicera' }).click();
    await expect(notices(page).getByText('Chefer är publicerad. Läsarna ser nu det här utkastet.')).toBeAttached();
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
    await expect(page.getByText('Visas först för Rektorer. 0 avsnitt, 0 kort.')).toBeVisible();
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
    // The editors' dialog is the audience editor Anslutna system has.
    await editors.getByRole('link', { name: 'Lägg till' }).click();
    const dialog = page.getByRole('dialog', { name: 'Redaktörer' });
    await expect(dialog.getByRole('radiogroup', { name: 'Vilka får ändra ingången' })).toBeVisible();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(editors.getByRole('link', { name: 'Lägg till' })).toBeFocused();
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
    editorOnly(api, [COMMUNICATION]);
    await open(page, '/');
    await page.getByRole('link', { name: 'Administration' }).first().click();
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

  test('a person who keeps no entrance and holds no capability is told so', async ({ page, api }) => {
    editorOnly(api, []);
    await open(page, LIST);
    await expect(
      page.getByRole('heading', { level: 1, name: 'Du saknar behörighet till administrationen' }),
    ).toBeVisible();
    await open(page, '/');
    await expect(page.getByRole('link', { name: 'Administration' })).toHaveCount(0);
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
});
