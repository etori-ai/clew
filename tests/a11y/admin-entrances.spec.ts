import type { Locator, Page } from '@playwright/test';
import type { EntranceDocument } from '@clew/contracts/entrances';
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
 * Administration › Ingångar (D178, D169): the list of the entrances the person keeps, making one, and the workspace one
 * entrance is edited in (canvas boards 2 to 6 and 8): the entrance drawn as its reader meets it, its cards selected,
 * written, moved and removed by keyboard with the focus kept, its sections and views, the offers of connected systems
 * in the panel with "Erbjuds", publishing, a draft saved by someone else since (the 409), which is never overwritten,
 * an editor who holds no capability, and one who may not publish. Axe on every page and state, and reflow at 320 px.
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

  test('the list (board 9): each entrance by its name with what it holds, who reads it, who keeps it, its state, and Hantera', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    // Read by managers and by everyone at one school: chosen roles and a unit.
    mock.draft(MANAGERS).audience = { mode: 'selected', roles: ['manager'], units: ['unit-skola'] };
    await open(page, '/admin/connectors');
    await panel(page).getByRole('link', { name: 'Ingångar', exact: true }).click();
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(page.getByText('2 ingångar, 2 publicerade')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ny ingång' })).toHaveAttribute('href', '/admin/entrances/new');
    const table = page.getByRole('table', { name: 'Ingångar' });
    await expect(table.getByRole('columnheader')).toHaveText([
      'Ingång',
      'Läsare',
      'Redaktörer',
      'Läge',
      'Ändrad',
      'Åtgärder',
    ]);
    const managers = table.getByRole('row', { name: /Chefer/ });
    // Läsare, between Ingång and Redaktörer: the roles and the unit by name, and everyone signed in in words.
    await expect(managers.getByRole('cell').nth(1)).toHaveText('Chefer, Bergsåkers skola');
    await expect(
      table
        .getByRole('row', { name: /Kommunikation/ })
        .getByRole('cell')
        .nth(1),
    ).toHaveText('Alla som är inloggade');
    // What it holds, under its name: its views, then the kinds as the reader's page says them.
    await expect(managers).toContainText('2 vyer, 2 verktyg, 1 siffra, 1 länk');
    await expect(managers).toContainText('IT och digitalisering');
    await expect(managers).toContainText('Ändringar är inte publicerade');
    await expect(table.getByRole('row', { name: /Kommunikation/ })).toContainText('Publicerad');
    // The row's name is the link to the workspace where the entrance is edited.
    await expect(managers.getByRole('link', { name: 'Chefer' })).toHaveAttribute('href', CONTENT);
    await expectNoAxeViolations(page);
    const { hidden, unmarked } = await hiddenFocusStops(page);
    expect(hidden).toEqual([]);
    expect(unmarked).toEqual([]);
    // "Hantera", named by the entrance, by keyboard: what an administrator does with it.
    const manage = managers.getByRole('button', { name: 'Hantera Chefer' });
    await expect(manage).toHaveText('Hantera');
    await manage.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitem')).toHaveText(['Ändra redaktörer för Chefer', 'Exportera', 'Ta bort']);
    await expect(menu.getByRole('menuitem').first()).toBeFocused();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(manage).toBeFocused();
    // Exportera downloads the draft as its document; the page stays where it is.
    await manage.click();
    const exporting = page.getByRole('menuitem', { name: 'Exportera' });
    await expect(exporting).toHaveAttribute('href', `/api/admin/entrances/${MANAGERS}/export`);
    const download = page.waitForEvent('download');
    await exporting.click();
    expect((await download).suggestedFilename()).toBe('managers.entrance.json');
    await expect(page).toHaveURL(LIST);
  });

  test('confirming removal after the address has been reused keeps the replacement and refreshes the list', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, LIST);
    await page.getByRole('button', { name: 'Hantera Kommunikation' }).click();
    await page.getByRole('menuitem', { name: 'Ta bort' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort Kommunikation' });
    await expect(confirm).toBeVisible();
    const replacement = mock.records.find(row => row.slug === COMMUNICATION)!;
    replacement.id = 'replacement';
    replacement.draft.name = 'Ny ingång på samma adress';
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(page.getByRole('link', { name: replacement.draft.name })).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Ingen ingång togs bort.' })).toBeVisible();
    expect(mock.records).toContain(replacement);
  });

  test('an entrance removed from its Hantera behind a confirmation: Avbryt gives the focus back, Ta bort takes the row and gives it to the heading', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, LIST);
    const manage = page.getByRole('button', { name: 'Hantera Kommunikation' });
    await manage.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Ta bort' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort Kommunikation' });
    await expect(confirm).toContainText('/entrances/communication');
    await expectNoAxeViolations(page);
    await confirm.getByRole('button', { name: 'Avbryt' }).click();
    await expect(confirm).toHaveCount(0);
    await expect(manage).toBeFocused();
    expect(mock.records).toHaveLength(2);
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Ta bort' }).click();
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(notices(page).getByText('Kommunikation är borttagen.')).toBeAttached();
    await expect(page.getByRole('table', { name: 'Ingångar' }).getByRole('row', { name: /Kommunikation/ })).toHaveCount(
      0,
    );
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeFocused();
    await expect(page).toHaveURL(LIST);
    expect(mock.records.map(r => r.slug)).toEqual([MANAGERS]);
  });

  test('an editor who holds no capability reaches Ingångar: the entrances they keep, no Ny ingång, and of Hantera only Exportera', async ({
    page,
    api,
  }) => {
    const mock = editorOnly(api, [COMMUNICATION]);
    await open(page, '/');
    // The session says they keep an entrance: the row is there, and the shell asked nothing more for it.
    expect(mock.listReads).toBe(0);
    await page.getByRole('link', { name: 'Administration' }).first().click();
    // `/admin` leads them to the one section that is theirs.
    await expect(page).toHaveURL(LIST);
    await expect(panel(page).getByRole('link')).toHaveText(['Ingångar']);
    await expect(page.getByRole('link', { name: 'Ny ingång' })).toHaveCount(0);
    const table = page.getByRole('table', { name: 'Ingångar' });
    await expect(table.getByRole('row')).toHaveCount(2);
    await expect(table.getByRole('link', { name: 'Kommunikation' })).toHaveAttribute(
      'href',
      `/admin/entrances/${COMMUNICATION}`,
    );
    // Nothing they may not do is offered: not the editors, not removal.
    await table.getByRole('button', { name: 'Hantera Kommunikation' }).click();
    await expect(page.getByRole('menu').getByRole('menuitem')).toHaveText(['Exportera']);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    // The address of the editors' dialog opens nothing for them, and is dropped.
    await open(page, `${LIST}?editors=${COMMUNICATION}`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    // Making one is not theirs either: the page says so.
    await open(page, '/admin/entrances/new');
    await expect(page.getByRole('heading', { level: 1, name: 'Du kan inte skapa en ingång' })).toBeVisible();
    await expectNoAxeViolations(page);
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

  test('made an editor, the Administration row comes with the session after the entrances change, without a reload', async ({
    page,
    api,
  }) => {
    const mock = editorOnly(api, []);
    await open(page, '/');
    const row = page.getByRole('link', { name: 'Administration' });
    await expect(row).toHaveCount(0);
    // A mark that a reload would wipe, and a watch for the row coming and going while nothing is the person's.
    await page.evaluate(() => {
      const w = window as unknown as { stayed: boolean; sawAdmin: boolean };
      w.stayed = true;
      w.sawAdmin = false;
      new MutationObserver(() => {
        if ([...document.querySelectorAll('a')].some(a => a.textContent?.trim() === 'Administration'))
          w.sawAdmin = true;
      }).observe(document.body, { subtree: true, childList: true });
    });
    // Someone else's entrance changes: the session is read again, and says nothing new for this person.
    const first = page.waitForResponse(r => r.url().endsWith('/api/auth/session'));
    await api.entrancesChanged();
    await first;
    await page.waitForTimeout(300);
    expect(await page.evaluate(() => (window as unknown as { sawAdmin: boolean }).sawAdmin)).toBe(false);
    // Now they are made an editor: the row comes, and the page was never loaded again.
    mock.keeps = [COMMUNICATION];
    await api.entrancesChanged();
    await expect(row.first()).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { stayed?: boolean }).stayed)).toBe(true);
    expect(mock.listReads).toBe(0);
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

/**
 * The workspace an entrance is edited in (D169; canvas boards 2 to 6 and 8): the entrance drawn as its reader meets it,
 * every card a selectable card with a handle it is dragged by; a section's heading and line written where they stand;
 * sections and cards sorted by dragging (dnd-kit's pointer and keyboard sensors) as well as by the buttons; the panel's
 * Innehåll and Egenskaper. Every change is held in the page and nothing is sent until "Spara ändringar" (the product
 * owner, 2026-12-04): the mock receives no draft before it and exactly one after. "Ångra ändringar" asks first; leaving
 * with something unsaved asks to save, let go or stay; a refusal is said where it stands with the work kept; a draft
 * saved by someone else since keeps what was written until it is read in again. Axe in every state, reflow at 320 px.
 */
const workspacePanel = (page: Page) => page.getByRole('complementary', { name: 'Redigera ingången' });
const board = (page: Page) => page.getByRole('group', { name: 'Ingången' });
/** A card on the canvas: its own control, a checkbox named by its kind, name and place. */
const card = (page: Page, name: string | RegExp) => board(page).getByRole('checkbox', { name });
const wsTab = (page: Page, name: 'Innehåll' | 'Egenskaper') => page.getByRole('tab', { name });
/** A section's heading, written where it stands. */
const headingField = (page: Page, name: string) => board(page).getByRole('textbox', { name, exact: true });
const save = (page: Page) => page.getByRole('button', { name: 'Spara ändringar' });
/** A card's cell on the canvas: the selectable card its checkbox is the control of. */
const cellOf = (page: Page, name: string | RegExp) =>
  card(page, name).locator('xpath=ancestor::*[contains(@class, "astryx-selectable-card")][1]');
const box = async (at: Locator) => (await at.boundingBox())!;
/** Drags what `from` is (a card's face or a handle) by the pointer to the middle of `to`, in steps, as a hand does. */
async function dragTo(page: Page, from: Locator, to: Locator) {
  await from.scrollIntoViewIfNeeded();
  const start = await box(from);
  const end = await box(to);
  await page.mouse.move(start.x + Math.min(40, start.width / 2), start.y + Math.min(30, start.height / 2));
  await page.mouse.down();
  await page.mouse.move(start.x + Math.min(40, start.width / 2) + 10, start.y + Math.min(30, start.height / 2) + 10, {
    steps: 4,
  });
  await page.mouse.move(end.x + end.width / 2, end.y + end.height / 2, { steps: 12 });
  await page.mouse.up();
}
const drafts = (mock: EntrancesAdminMock) => mock.writes.filter(w => w.method === 'PUT' && w.path.endsWith('/draft'));
const sentOf = (mock: EntrancesAdminMock) => (drafts(mock).at(-1)!.body as { document: EntranceDocument }).document;
/** Selects every character of a field the keyboard is in and types over them, then leaves it with Tab. */
async function typeOver(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Tab');
}
/** Presses "Spara ändringar" and waits until the page holds nothing unsaved. */
async function saveAll(page: Page) {
  await save(page).click();
  await expect(notices(page).getByText('Ändringarna är sparade i utkastet.')).toBeAttached();
  await expect(save(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
}
const SICK = 'Siffra, Sjukfrånvaro, 1 av 3 i Din enhet';
const BUDGET = 'Vy, Budgetuppföljning, 3 av 3 i Din enhet';
/** What everything that changes the draft says while a draft saved by someone else stops the page. */
const STOPPED_WORDS = 'Någon annan har ändrat ingången. Läs in den igen innan du ändrar något.';

test.describe('The workspace an entrance is edited in', () => {
  test.use({ viewport: desktop });

  test('the entrance as its reader meets it: every card selectable with its handle, each section written where it stands', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, CONTENT);
    await expect(page).toHaveTitle(/^Chefer/);
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer' })).toBeVisible();
    await expect(page.getByText('Ändringar är inte publicerade')).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    await expect(page.getByText('Du redigerar ingången. Läsarna ser det som publicerades 2 nov. 2026.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Till ingången' })).toHaveAttribute('href', `/entrances/${MANAGERS}`);
    // With nothing unsaved the head offers Publicera, and neither Spara nor Ångra.
    await expect(page.getByRole('button', { name: 'Publicera' })).not.toHaveAttribute('aria-disabled', 'true');
    await expect(save(page)).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ångra ändringar' })).toHaveCount(0);
    await expect(board(page).getByRole('checkbox')).toHaveCount(4);
    await expect(card(page, SICK)).not.toBeChecked();
    await expect(card(page, 'Länk, Chefshandboken, 1 av 1 i Ta hjälp av HR')).toBeVisible();
    await expect(section(page, 'Din enhet').getByText('Visas inte för dig')).toBeVisible();
    await expect(section(page, 'Din enhet').getByText('Erbjuds 187 av 212 läsare')).toBeVisible();
    // A section: its heading in the page's outline and in a field where it stands, its line in another, no pencil.
    const unit = section(page, 'Din enhet');
    await expect(page.getByRole('heading', { level: 2, name: 'Din enhet' })).toBeAttached();
    await expect(headingField(page, 'Rubrik för avsnittet Din enhet')).toHaveValue('Din enhet');
    await expect(unit.getByRole('textbox', { name: 'Rad under rubriken för avsnittet Din enhet' })).toHaveValue(
      'Siffror för den enhet du leder.',
    );
    await expect(unit.getByRole('link', { name: /^Ändra avsnittet/ })).toHaveCount(0);
    await expect(unit.getByRole('button', { name: 'Lägg till i Din enhet' })).toBeVisible();
    await expect(unit.getByRole('button', { name: 'Flytta avsnittet Din enhet' })).toBeVisible();
    await expect(unit.getByRole('button', { name: 'Flytta upp avsnittet Din enhet' })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    await expect(unit.getByRole('button', { name: 'Ta bort avsnittet Din enhet' })).toBeVisible();
    await expect(unit.getByRole('button', { name: 'Flytta Budgetuppföljning' })).toBeVisible();
    // A card is a picture: what it holds is inert; only its handle is a control of its own.
    expect(
      await board(page)
        .locator('.astryx-selectable-card')
        .locator('a, button')
        .evaluateAll(controls =>
          controls.every(c => !!c.closest('[inert]') || (c.getAttribute('aria-label') ?? '').startsWith('Flytta ')),
        ),
    ).toBe(true);
    await card(page, SICK).focus();
    await page.keyboard.press('Tab');
    await expect(unit.getByRole('button', { name: 'Flytta Sjukfrånvaro' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(card(page, 'Vy, hr.salaryReview, 2 av 3 i Din enhet')).toBeFocused();
    const panel = workspacePanel(page);
    await expect(panel.getByRole('tab', { name: 'Innehåll', selected: true })).toBeVisible();
    await expect(panel.getByRole('list', { name: 'Att lägga till' }).getByRole('listitem')).toHaveText([
      /^Avsnitt/,
      /^Från anslutna system/,
      /^Vägledningssida/,
      /^Länk/,
    ]);
    await expect(panel.getByRole('list', { name: 'Avsnitt i vyn Chef' }).getByRole('listitem')).toHaveCount(3);
    await expectNoAxeViolations(page);
  });

  test('a change is held and drawn at once: the head says so, Publicera goes, and one draft is sent on Spara ändringar', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    const heading = headingField(page, 'Rubrik för avsnittet Din enhet');
    await heading.focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' i dag');
    // Drawn at once, nothing sent, the head says it is unsaved and offers Spara and Ångra in place of Publicera.
    await expect(heading).toHaveValue('Din enhet i dag');
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicera' })).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Ångra ändringar' })).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    // Escape puts back what the field held when the focus came; Enter keeps what is written.
    await page.keyboard.type(' och i morgon');
    await page.keyboard.press('Escape');
    await expect(heading).toHaveValue('Din enhet');
    await expect(heading).toBeFocused();
    await page.keyboard.press('End');
    await page.keyboard.type(' just nu');
    await page.keyboard.press('Enter');
    await page.keyboard.press('Escape');
    await expect(heading).toHaveValue('Din enhet just nu');
    // The line too, and a card's line in Egenskaper.
    await typeOver(
      page,
      section(page, 'Din enhet just nu').getByRole('textbox', { name: /^Rad under rubriken/ }),
      'Fyra siffror.',
    );
    await card(page, BUDGET).focus();
    await page.keyboard.press('Space');
    await typeOver(
      page,
      workspacePanel(page).getByRole('textbox', { name: /^Rad under namnet/ }),
      'Följ upp varje månad.',
    );
    await expect(board(page).getByText('Följ upp varje månad.')).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await save(page).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Ändringarna är sparade i utkastet.')).toBeAttached();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer' })).toBeFocused();
    await expect(page.getByRole('button', { name: 'Publicera' })).toBeVisible();
    // Exactly one draft, tidied: what was written, and nothing else changed.
    expect(drafts(mock)).toHaveLength(1);
    const sent = sentOf(mock);
    expect(sent.views[0]!.sections[0]).toMatchObject({ heading: 'Din enhet just nu', line: 'Fyra siffror.' });
    expect(sent.views[0]!.sections[0]!.items[2]!.line).toBe('Följ upp varje månad.');
    expect((drafts(mock)[0]!.body as { revision: number }).revision).toBe(4);
  });

  test('"Ångra ändringar" asks first: Avbryt keeps the work, the answer lets it go and draws the saved draft', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    await section(page, 'Ny som chef').getByRole('button', { name: 'Ta bort avsnittet Ny som chef' }).click();
    await expect(section(page, 'Ny som chef')).toHaveCount(0);
    const undo = page.getByRole('button', { name: 'Ångra ändringar' });
    await undo.click();
    const confirm = page.getByRole('alertdialog', { name: 'Ångra ändringarna?' });
    await expect(confirm).toContainText('Det du har ändrat sedan du sparade senast tas bort');
    await expectNoAxeViolations(page);
    await confirm.getByRole('button', { name: 'Avbryt' }).click();
    await expect(undo).toBeFocused();
    await expect(section(page, 'Ny som chef')).toHaveCount(0);
    await undo.click();
    await confirm.getByRole('button', { name: 'Ångra ändringar' }).click();
    await expect(section(page, 'Ny som chef')).toBeVisible();
    await expect(spoken(page, 'Ändringarna är ångrade. Ingången visas som den är sparad.')).toBeAttached();
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer' })).toBeFocused();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    expect(drafts(mock)).toHaveLength(0);
  });

  test('leaving with something unsaved asks first: stay, go on without saving, or save and go on', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    await section(page, 'Ny som chef').getByRole('button', { name: 'Ta bort avsnittet Ny som chef' }).click();
    // Once said, the removal has given the focus to the section before it.
    await expect(spoken(page, 'Avsnittet Ny som chef är borttaget.')).toBeAttached();
    const back = page.getByRole('link', { name: 'Till ingången' });
    const question = page.getByRole('dialog', { name: 'Spara ändringarna?' });
    // Stay: the question closes, the page and its work stay, and the focus is back on the link.
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(question).toBeVisible();
    await expectNoAxeViolations(page);
    await question.getByRole('button', { name: 'Stanna kvar' }).click();
    await expect(question).toBeHidden();
    await expect(page).toHaveURL(CONTENT);
    await expect(back).toBeFocused();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    // Go on without saving (a place of the header's): nothing is sent.
    await page.getByRole('link', { name: 'Start', exact: true }).first().click();
    await question.getByRole('button', { name: 'Gå vidare utan att spara' }).click();
    await expect(page).toHaveURL('/');
    expect(drafts(mock)).toHaveLength(0);
    // Save and go on: one draft, then the place the link led to.
    await open(page, CONTENT);
    await section(page, 'Ny som chef').getByRole('button', { name: 'Ta bort avsnittet Ny som chef' }).click();
    await page.getByRole('link', { name: 'Start', exact: true }).first().click();
    await question.getByRole('button', { name: 'Spara och gå vidare' }).click();
    await expect(page).toHaveURL('/');
    expect(drafts(mock)).toHaveLength(1);
    expect(mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading)).toEqual(['Din enhet', 'Ta hjälp av HR']);
    // With nothing unsaved a link leaves at once.
    await open(page, CONTENT);
    await page.getByRole('link', { name: 'Start', exact: true }).first().click();
    await expect(page).toHaveURL('/');
  });

  test('by keyboard: a card selected, moved, moved to another section and removed, each said; nothing sent until saved', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    const budget = card(page, BUDGET);
    await budget.focus();
    await page.keyboard.press('Space');
    await expect(budget).toBeChecked();
    await expect(page).toHaveURL(`${CONTENT}?item=item-budget`);
    await expect(budget).toBeFocused();
    const panel = workspacePanel(page);
    await expect(wsTab(page, 'Egenskaper')).toHaveAttribute('aria-selected', 'true');
    await expect(panel.getByRole('heading', { name: 'Budgetuppföljning' })).toBeVisible();
    await expect(panel.getByText('Erbjuds 187 av 212 läsare')).toBeVisible();
    await expect(panel.getByText('Alla som får läsa ingången får också använda verktyget.')).toHaveCount(0);
    await expect(panel.getByText('Kort 3 av 3 i Din enhet')).toBeVisible();
    const earlier = panel.getByRole('button', { name: 'Flytta Budgetuppföljning tidigare' });
    await earlier.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Budgetuppföljning, plats 2 av 3 i Din enhet.')).toBeAttached();
    await expect(earlier).toBeFocused();
    await expect(card(page, 'Vy, Budgetuppföljning, 2 av 3 i Din enhet')).toBeChecked();
    const where = panel.getByRole('combobox', { name: /^Avsnitt/ });
    await where.focus();
    await page.keyboard.press('Enter');
    // The list opens before what is typed picks in it.
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.type('Ny');
    await page.keyboard.press('Enter');
    await expect(spoken(page, /Budgetuppföljning står nu sist i Ny som chef/)).toBeAttached();
    await expect(card(page, 'Vy, Budgetuppföljning, 1 av 1 i Ny som chef')).toBeChecked();
    const remove = panel.getByRole('button', { name: 'Ta bort Budgetuppföljning' });
    await remove.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Budgetuppföljning är borttagen ur Ny som chef.')).toBeAttached();
    await expect(headingField(page, 'Rubrik för avsnittet Ny som chef')).toBeFocused();
    await expect(page).toHaveURL(CONTENT);
    expect(drafts(mock)).toHaveLength(0);
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect(sentOf(mock).views[0]!.sections.map(s => s.items.map(i => i.key))).toEqual([
      ['item-sick', 'item-salary'],
      ['item-handbook'],
      [],
    ]);
  });

  test('sorted by the keyboard on the canvas: a section and a card picked up by their handles, said, and saved once', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    // A section: its handle picked up with Space, moved up with an arrow key, dropped with Space.
    const help = section(page, 'Ta hjälp av HR').getByRole('button', { name: 'Flytta avsnittet Ta hjälp av HR' });
    await help.focus();
    await page.keyboard.press('Space');
    await expect(spoken(page, /^Lyft: Avsnittet Ta hjälp av HR, plats 2 av 3\./)).toBeAttached();
    // Each place it is carried to is said; dropped there with Space.
    await page.keyboard.press('ArrowUp');
    await expect(spoken(page, 'Avsnittet Ta hjälp av HR, plats 1 av 3.')).toBeAttached();
    await page.keyboard.press('Space');
    await expect(board(page).getByRole('heading', { level: 2 })).toHaveText([
      'Ta hjälp av HR',
      'Din enhet',
      'Ny som chef',
    ]);
    // Escape puts what is carried back.
    const unitHandle = section(page, 'Din enhet').getByRole('button', { name: 'Flytta avsnittet Din enhet' });
    await unitHandle.focus();
    await page.keyboard.press('Space');
    await expect(spoken(page, /^Lyft: Avsnittet Din enhet/)).toBeAttached();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Escape');
    await expect(spoken(page, 'Avsnittet Din enhet står kvar där det stod.')).toBeAttached();
    await expect(board(page).getByRole('heading', { level: 2 })).toHaveText([
      'Ta hjälp av HR',
      'Din enhet',
      'Ny som chef',
    ]);
    // A card within its section: Budgetuppföljning moved a place earlier in the grid.
    const budget = section(page, 'Din enhet').getByRole('button', { name: 'Flytta Budgetuppföljning' });
    await budget.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, /^Lyft: Budgetuppföljning, plats 3 av 3 i Din enhet\./)).toBeAttached();
    await page.keyboard.press('ArrowLeft');
    await expect(spoken(page, 'Budgetuppföljning, plats 2 av 3 i Din enhet.')).toBeAttached();
    await page.keyboard.press('Enter');
    await expect(card(page, 'Vy, Budgetuppföljning, 2 av 3 i Din enhet')).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect(sentOf(mock).views[0]!.sections.map(s => s.heading)).toEqual(['Ta hjälp av HR', 'Din enhet', 'Ny som chef']);
    expect(sentOf(mock).views[0]!.sections[1]!.items.map(i => i.key)).toEqual([
      'item-sick',
      'item-budget',
      'item-salary',
    ]);
  });

  test('sorted by a pointer on the canvas: a card taken anywhere and dragged to another section, a section by its handle', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    // A press on a handle without moving selects nothing; a click on the card selects it, as before.
    await section(page, 'Din enhet').getByRole('button', { name: 'Flytta Sjukfrånvaro' }).click();
    await expect(card(page, SICK)).not.toBeChecked();
    await cellOf(page, SICK).click();
    await expect(card(page, SICK)).toBeChecked();
    // Chefshandboken taken by its face and dragged onto Budgetuppföljning in Din enhet: it stands there, in that
    // section; the drop selects nothing.
    await dragTo(page, cellOf(page, /^Länk, Chefshandboken/), cellOf(page, BUDGET));
    await expect(card(page, /^Länk, Chefshandboken, \d av 4 i Din enhet$/)).toBeVisible();
    await expect(card(page, /^Länk, Chefshandboken/)).not.toBeChecked();
    await expect(section(page, 'Ta hjälp av HR').getByText('Inget i avsnittet ännu.', { exact: false })).toBeVisible();
    // Ny som chef dragged above Din enhet, by its handle.
    await dragTo(
      page,
      section(page, 'Ny som chef').getByRole('button', { name: 'Flytta avsnittet Ny som chef' }),
      headingField(page, 'Rubrik för avsnittet Din enhet'),
    );
    await expect(board(page).getByRole('heading', { level: 2 }).first()).toHaveText('Ny som chef');
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await saveAll(page);
    const sent = sentOf(mock).views[0]!.sections;
    expect(sent[0]!.heading).toBe('Ny som chef');
    expect(sent.find(s => s.key === 'section-unit')!.items.map(i => i.key)).toContain('item-handbook');
    expect(sent.find(s => s.key === 'section-help')!.items).toEqual([]);
  });

  test("a tool carried into a section of figures takes a figure's cell as it enters, and lands as one cell in their row", async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, `${CONTENT}?view=view-chef&add=section-new`);
    await workspacePanel(page)
      .getByRole('button', { name: 'Lägg till Beställ till ny medarbetare', exact: true })
      .click();
    const tool = cellOf(page, /^Åtgärd, Beställ till ny medarbetare/);
    const figure = cellOf(page, /^Siffra, Sjukfrånvaro/);
    // In a section of cards it stands at a card's width, wider than a figure's.
    expect((await box(tool)).width).toBeGreaterThan((await box(figure)).width + 40);
    // Carried over Din enhet, the copy under the pointer takes the cell's width there before it is let go.
    await tool.scrollIntoViewIfNeeded();
    const from = await box(tool);
    await page.mouse.move(from.x + 40, from.y + 30);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + 40, { steps: 4 });
    const budget = await box(cellOf(page, BUDGET));
    await page.mouse.move(budget.x + budget.width / 2, budget.y + budget.height / 2, { steps: 16 });
    const copy = page.locator('.clew-sortable-overlay');
    await expect.poll(async () => Math.round((await box(copy)).width)).toBe(Math.round((await box(figure)).width));
    await page.mouse.up();
    await expect(spoken(page, 'Beställ till ny medarbetare står nu i Din enhet, plats 3 av 4.')).toBeAttached();
    // One row of four, unbroken: the same width and the same top for every cell.
    const row = await Promise.all(
      [
        /^Siffra, Sjukfrånvaro/,
        /^Vy, hr\.salaryReview/,
        /^Åtgärd, Beställ till ny medarbetare/,
        /^Vy, Budgetuppföljning/,
      ].map(name => box(cellOf(page, name))),
    );
    for (const cell of row) {
      expect(Math.abs(cell.width - row[0]!.width)).toBeLessThan(1);
      expect(Math.abs(cell.y - row[0]!.y)).toBeLessThan(1);
    }
    // Moved there with "Avsnitt" in Egenskaper, a card takes the section's cell as well.
    await cellOf(page, /^Länk, Chefshandboken/).click();
    const where = workspacePanel(page).getByRole('combobox', { name: /^Avsnitt/ });
    await where.focus();
    await page.keyboard.press('Enter');
    // The list opens before what is typed picks in it.
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.type('Din');
    await page.keyboard.press('Enter');
    await expect(card(page, 'Länk, Chefshandboken, 5 av 5 i Din enhet')).toBeChecked();
    expect(Math.abs((await box(cellOf(page, /^Länk, Chefshandboken/))).width - row[0]!.width)).toBeLessThan(1);
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await saveAll(page);
    expect(sentOf(mock).views[0]!.sections[0]!.items.map(i => i.key)).toEqual([
      'item-sick',
      'item-salary',
      expect.stringMatching(/^item-[a-z0-9]{6}$/),
      'item-budget',
      'item-handbook',
    ]);
  });

  test('a section added where it stands, its heading written in place; an empty heading is refused at its field on save', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    const add = page.getByRole('button', { name: 'Nytt avsnitt' });
    await add.focus();
    await page.keyboard.press('Enter');
    // No dialog: the new section stands last, its heading's field has the focus.
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const fresh = headingField(page, 'Rubrik för det nya avsnittet');
    await expect(fresh).toBeFocused();
    await expect(spoken(page, 'Ett nytt avsnitt står sist i vyn. Skriv dess rubrik.')).toBeAttached();
    // Saved with no heading: refused at its field, with the focus there and nothing sent.
    await save(page).click();
    await expect(fresh).toBeFocused();
    await expect(fresh).toHaveAttribute('aria-invalid', 'true');
    await expect(board(page).getByText('Ge avsnittet en rubrik.')).toBeVisible();
    await expect(spoken(page, 'Inte sparat. Ge avsnittet en rubrik.')).toBeAttached();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await page.keyboard.type('Ditt pass');
    await expect(board(page).getByText('Ge avsnittet en rubrik.')).toHaveCount(0);
    const pass = section(page, 'Ditt pass');
    // Named by what is saved, so a field's name does not change while it is written.
    await pass.getByRole('textbox', { name: 'Rad under rubriken för det nya avsnittet' }).fill('Det du behöver i dag.');
    // Moved up by its own button, said, the focus kept.
    const up = pass.getByRole('button', { name: 'Flytta upp avsnittet Ditt pass' });
    await up.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Avsnittet Ditt pass, plats 3 av 4.')).toBeAttached();
    await expect(up).toBeFocused();
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect(mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading)).toEqual([
      'Din enhet',
      'Ta hjälp av HR',
      'Ditt pass',
      'Ny som chef',
    ]);
    expect(mock.draft(MANAGERS).views[0]!.sections[2]).toMatchObject({ line: 'Det du behöver i dag.' });
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.key).toMatch(/^section-[a-z0-9]{6}$/);
  });

  test('by keyboard: a thing of a connected system and a link added; a link refused at its field on save, the work kept', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    await unit.getByRole('button', { name: 'Lägg till i Din enhet' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem')).toHaveText([
      /^Från anslutna system/,
      /^Vägledningssida/,
      /^Sida i ingången/,
      /^Länk/,
    ]);
    // The menu opens on its first item, in the frame after it opens.
    await expect(page.getByRole('menuitem', { name: /^Från anslutna system/ })).toBeFocused();
    await page.keyboard.press('Enter');
    const panel = workspacePanel(page);
    await expect(panel.getByRole('heading', { name: 'Lägg till i Din enhet' })).toBeVisible();
    await expect(panel.getByRole('searchbox', { name: 'Sök' })).toBeFocused();
    const offers = panel.getByRole('list', { name: 'Det du kan lägga till' });
    const row = offers.getByRole('listitem').filter({ hasText: 'Beställ till ny medarbetare' });
    await expect(row).toContainText('Åtgärd · IT-tjänster');
    await expect(row).toContainText('Erbjuds alla 212');
    await expect(panel.getByText('Dator, telefon och behörigheter inför första dagen.')).toHaveCount(0);
    await expectNoAxeViolations(page);
    await page.keyboard.type('beställ');
    await expect(panel.getByRole('status').filter({ hasText: '1 av 6 matchar' })).toBeAttached();
    const add = panel.getByRole('button', { name: 'Lägg till Beställ till ny medarbetare', exact: true });
    await add.focus();
    await page.keyboard.press('Enter');
    // In its section at once, selected, named by its offer until saved; the focus on its row, which says it is there.
    const added = card(page, 'Åtgärd, Beställ till ny medarbetare, 4 av 4 i Din enhet');
    await expect(added).toBeChecked();
    await expect(spoken(page, 'Beställ till ny medarbetare står nu i Din enhet.')).toBeAttached();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toMatch(/^entrance-panel-placed-/);
    await expect(row).toContainText('Tillagd');
    await panel.getByRole('button', { name: 'Tillbaka' }).click();
    await expect(unit.getByRole('button', { name: 'Lägg till i Din enhet' })).toBeFocused();
    // A link, from the panel: in the view's last section.
    await panel.getByRole('list', { name: 'Att lägga till' }).getByRole('button', { name: /^Länk/ }).click();
    const linkDialog = page.getByRole('dialog', { name: 'Ny länk' });
    await linkDialog.getByRole('textbox', { name: /^Namn/ }).fill('Rutiner');
    await linkDialog.getByRole('textbox', { name: /^Adress/ }).fill('https://intranat.kommunen.se/rutiner');
    await linkDialog.getByRole('button', { name: 'Lägg till' }).click();
    await expect(linkDialog).toBeHidden();
    const link = card(page, 'Länk, Rutiner, 1 av 1 i Ny som chef');
    await expect(link).toBeFocused();
    await expect(link).toBeChecked();
    // Its address written wrong in Egenskaper: refused at the field on save, the focus there, nothing sent.
    await typeOver(page, panel.getByRole('textbox', { name: /^Adress/ }), 'intranat');
    await card(page, /^Siffra, Sjukfrånvaro/).focus();
    await page.keyboard.press('Space');
    await save(page).click();
    const address = panel.getByRole('textbox', { name: /^Adress/ });
    await expect(address).toBeFocused();
    await expect(address).toHaveValue('intranat');
    await expect(panel.getByText('Skriv en adress som börjar med http:// eller https://.')).toBeVisible();
    await expect(board(page).getByText('Inte sparat')).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await typeOver(page, address, 'https://intranat.kommunen.se/rutin');
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect(mock.draft(MANAGERS).views[0]!.sections[0]!.items.at(-1)).toMatchObject({
      kind: 'action',
      capability: 'servicedesk.orderForNewcomer',
    });
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items.at(-1)).toMatchObject({
      kind: 'link',
      name: 'Rutiner',
      address: 'https://intranat.kommunen.se/rutin',
    });
  });

  test("a refusal of the server's on save is said under the head with the focus on it, and the work is kept", async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.refuseOn = { put: 1, message: 'Du kan bara lägga till sådant som du själv får använda.' };
    await open(page, `${CONTENT}?view=view-chef&add=section-new`);
    await workspacePanel(page).getByRole('button', { name: 'Lägg till Sjukfrånvaro', exact: true }).click();
    await save(page).click();
    const refused = page.getByText(
      'Ändringarna sparades inte. Du kan bara lägga till sådant som du själv får använda. Det du har ändrat står kvar.',
    );
    await expect(refused).toBeFocused();
    await expect(card(page, 'Siffra, Sjukfrånvaro, 1 av 1 i Ny som chef')).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expectNoAxeViolations(page);
    // Put right (the card taken away again) and saved: the draft sent is the saved one with nothing changed.
    // It is still the card selected: its Egenskaper.
    await wsTab(page, 'Egenskaper').click();
    await workspacePanel(page).getByRole('button', { name: 'Ta bort Sjukfrånvaro' }).click();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Publicera' })).toBeVisible();
  });

  test('a draft saved by someone else since keeps what was written until it is read in, and says so', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, `${CONTENT}?item=item-budget`);
    await section(page, 'Din enhet').getByRole('button', { name: 'Flytta ned avsnittet Din enhet' }).click();
    mock.savedElsewhere = true;
    await save(page).click();
    const sentence = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
    await expect(page.getByRole('main').getByText(sentence)).toBeVisible();
    const words = 'Dina ändringar är inte sparade och står kvar här tills du läser in ingången igen.';
    await expect(page.getByRole('main').getByText(words, { exact: false })).toBeVisible();
    await expect(spoken(page, sentence)).toBeAttached();
    const reload = page.getByRole('button', { name: 'Läs in igen' });
    await expect(reload).toBeFocused();
    // The work is still drawn, nothing of it was sent over the other editor's.
    await expect(board(page).getByRole('heading', { level: 2 })).toHaveText([
      'Ta hjälp av HR',
      'Din enhet',
      'Ny som chef',
    ]);
    expect(mock.draft(MANAGERS).views[0]!.sections.map(s => s.heading)).toEqual([
      'Din enhet',
      'Ta hjälp av HR',
      'Ny som chef',
    ]);
    await expectNoAxeViolations(page);
    // Everything that changes the draft waits, and says why.
    const unit = section(page, 'Din enhet');
    for (const name of ['Flytta ned avsnittet Din enhet', 'Ta bort avsnittet Din enhet', 'Lägg till i Din enhet'])
      await expect(unit.getByRole('button', { name, exact: true })).toHaveAttribute('aria-disabled', 'true');
    await expect(headingField(page, 'Rubrik för avsnittet Din enhet')).toHaveAttribute('aria-disabled', 'true');
    await expect(save(page)).toHaveAttribute('aria-disabled', 'true');
    const panel = workspacePanel(page);
    await expect(panel.getByRole('textbox', { name: /^Rad under namnet/ })).toHaveAttribute('aria-disabled', 'true');
    await card(page, BUDGET).focus();
    await page.keyboard.press('Space');
    await expect(panel.getByRole('textbox', { name: /^Namn/ })).toHaveAttribute('aria-disabled', 'true');
    for (const name of [/^Alla som är inloggade/, /^Endast valda/])
      await expect(panel.getByRole('radio', { name })).toHaveAttribute('aria-disabled', 'true');
    const views = panel.getByRole('list', { name: 'Vyer' });
    await expect(views.getByRole('button', { name: /^Chef/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(views.getByRole('listitem').first()).toContainText(STOPPED_WORDS);
    await wsTab(page, 'Innehåll').click();
    const additions = panel.getByRole('list', { name: 'Att lägga till' });
    await expect(additions.getByRole('button', { name: /^Avsnitt/ })).toHaveAttribute('aria-disabled', 'true');
    await expect(additions.getByRole('listitem').first()).toContainText(STOPPED_WORDS);
    expect(drafts(mock)).toHaveLength(1);
    // A failed reread keeps the conflict and the unsaved order until a fresh answer arrives.
    const unavailable = '**/api/admin/entrances/' + MANAGERS;
    await page.route(unavailable, route => route.fulfill({ status: 503, json: { error: 'Otillgänglig' } }));
    await reload.click();
    await expect(page.getByText('Ingången kunde inte läsas in. Dina ändringar står kvar. Försök igen.')).toBeVisible();
    await expect(board(page).getByRole('heading', { level: 2 })).toHaveText([
      'Ta hjälp av HR',
      'Din enhet',
      'Ny som chef',
    ]);
    await expect(save(page)).toHaveAttribute('aria-disabled', 'true');
    await page.unroute(unavailable);
    // Read in again: the work is let go, and the entrance is as the other editor saved it.
    await reload.click();
    await expect(page.getByRole('main').getByText(sentence)).toBeHidden();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    await expect(board(page).getByRole('heading', { level: 2 })).toHaveText([
      'Din enhet',
      'Ta hjälp av HR',
      'Ny som chef',
    ]);
  });

  test('Erbjuds follows a saved change of audience without leaving the workspace', async ({ page, api }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    const unit = section(page, 'Din enhet');
    await expect(unit.getByText('Erbjuds 187 av 212 läsare')).toBeVisible();
    await wsTab(page, 'Egenskaper').click();
    await workspacePanel(page)
      .getByRole('radio', { name: /^Endast valda/ })
      .focus();
    await page.keyboard.press('ArrowUp');
    mock.offers.find(offer => offer.ref === 'view:finance.budget')!.offered = { count: 259, of: 320 };
    await saveAll(page);
    expect(mock.draft(MANAGERS).audience).toEqual({ mode: 'all' });
    await expect(unit.getByText('Erbjuds 259 av 320 läsare')).toBeVisible();
    await expect(unit.getByText('Erbjuds 187 av 212 läsare')).toHaveCount(0);
  });

  test('Egenskaper of the entrance: its name, line, readers and views held, its editors shown; saved as one draft', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = administrator(api);
    await open(page, CONTENT);
    await wsTab(page, 'Egenskaper').focus();
    await page.keyboard.press('Enter');
    const panel = workspacePanel(page);
    await expect(panel.getByRole('heading', { name: 'Ingången' })).toBeVisible();
    await typeOver(page, panel.getByRole('textbox', { name: /^Beskrivning/ }), 'För alla chefer i kommunen');
    await typeOver(page, panel.getByRole('textbox', { name: /^Namn/ }), 'Chefer i kommunen');
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer i kommunen' })).toBeVisible();
    await panel.getByRole('radio', { name: /^Endast valda/ }).focus();
    await page.keyboard.press('ArrowUp');
    const newView = panel.getByRole('button', { name: 'Ny vy' });
    await newView.focus();
    await page.keyboard.press('Enter');
    const viewDialog = page.getByRole('dialog', { name: 'Ny vy' });
    await viewDialog.getByRole('textbox', { name: /^Namn/ }).fill('Undersköterska');
    await viewDialog.getByRole('button', { name: 'Lägg till' }).click();
    await expect(viewDialog).toBeHidden();
    await expect(spoken(page, 'Vyn Undersköterska är tillagd.')).toBeAttached();
    await expect(board(page).getByRole('radio', { name: 'Undersköterska' })).toBeChecked();
    const up = panel.getByRole('button', { name: 'Flytta upp vyn Rektor' });
    await up.focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Vyn Rektor, plats 1 av 3.')).toBeAttached();
    await expect(up).toBeFocused();
    await panel.getByRole('button', { name: 'Ta bort vyn Rektor' }).click();
    await page
      .getByRole('alertdialog', { name: 'Ta bort vyn Rektor' })
      .getByRole('button', { name: 'Ta bort' })
      .click();
    await expect(panel.getByRole('list', { name: 'Vyer' }).getByRole('button', { name: /^Chef/ })).toBeFocused();
    await expect(panel.getByText('IT och digitalisering')).toBeVisible();
    await expect(panel.getByRole('link', { name: 'Administration › Ingångar' })).toHaveAttribute('href', LIST);
    await expect(panel.getByRole('switch')).toHaveCount(0);
    // An empty name is refused at its field on save, and what was written stays.
    await typeOver(page, panel.getByRole('textbox', { name: /^Namn/ }), ' ');
    await save(page).click();
    await expect(panel.getByRole('textbox', { name: /^Namn/ })).toBeFocused();
    await expect(panel.getByText('Ge ingången ett namn.')).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await typeOver(page, panel.getByRole('textbox', { name: /^Namn/ }), 'Chefer i kommunen');
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    const kept = mock.draft(MANAGERS);
    expect(kept.name).toBe('Chefer i kommunen');
    expect(kept.line).toBe('För alla chefer i kommunen');
    expect(kept.audience).toEqual({ mode: 'all' });
    expect(kept.views.map(v => v.name)).toEqual(['Chef', 'Undersköterska']);
  });

  test('an entrance with no section yet says how to start, and a section added there is written in place', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    const record = mock.records.find(r => r.slug === COMMUNICATION)!;
    Object.assign(record, { published: null, publishedRevision: null, publishedAt: null });
    await open(page, `/admin/entrances/${COMMUNICATION}`);
    await expect(page.getByText('Utkast', { exact: true })).toBeVisible();
    await expect(
      page.getByText('Ingången är inte publicerad ännu. Den har vyn Medarbetare, som visas först för alla.'),
    ).toBeVisible();
    await expect(page.getByRole('link', { name: 'Ingångar', exact: true }).first()).toHaveAttribute('href', LIST);
    await expect(page.getByRole('heading', { level: 2, name: 'Ingången har inget innehåll ännu' })).toBeVisible();
    const panel = workspacePanel(page);
    const offersRow = panel
      .getByRole('list', { name: 'Att lägga till' })
      .getByRole('button', { name: /^Från anslutna system/ });
    await expect(offersRow).toHaveAttribute('aria-disabled', 'true');
    await expectNoAxeViolations(page);
    const start = page.getByRole('button', { name: 'Lägg till ett avsnitt', exact: true });
    await start.focus();
    await page.keyboard.press('Enter');
    await expect(headingField(page, 'Rubrik för det nya avsnittet')).toBeFocused();
    await page.keyboard.type('Nyheter');
    await expect(section(page, 'Nyheter')).toBeVisible();
    await expect(offersRow).not.toHaveAttribute('aria-disabled', 'true');
    await saveAll(page);
    expect(mock.draft(COMMUNICATION).views[0]!.sections.map(s => s.heading)).toEqual(['Nyheter']);
  });

  test('"Förhandsvisa" draws everything the view places as a reader with every right meets it, what the editor may not use marked and leading nowhere', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, CONTENT);
    await section(page, 'Ny som chef').getByRole('button', { name: 'Ta bort avsnittet Ny som chef' }).click();
    await expect(spoken(page, 'Avsnittet Ny som chef är borttaget.')).toBeAttached();
    const toggle = page.getByRole('button', { name: 'Förhandsvisa' });
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(toggle).toHaveAttribute('aria-pressed', 'true');
    await expect(workspacePanel(page)).toHaveCount(0);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const preview = page.getByRole('group', { name: 'Förhandsvisning' });
    // Once, at its top, what a preview cannot show.
    await expect(
      preview.getByText(
        'Varje läsare ser bara det som hen själv får använda. I siffrorna ser varje läsare sitt eget värde.',
      ),
    ).toBeVisible();
    // What is on the canvas now, unsaved changes too, with no editing tools.
    await expect(preview.getByRole('heading', { level: 2 })).toHaveText(['Din enhet', 'Ta hjälp av HR']);
    await expect(preview.getByRole('checkbox')).toHaveCount(0);
    await expect(preview.getByRole('textbox')).toHaveCount(0);
    await expect(preview.getByRole('button', { name: /^Flytta|^Ta bort|^Lägg till/ })).toHaveCount(0);
    await expect(preview.getByRole('link', { name: 'Budgetuppföljning' })).toHaveAttribute(
      'href',
      /^\/tools\/finance\.budget\?.*from=/,
    );
    await expect(preview.getByRole('link', { name: 'Chefshandboken (öppnas i ny flik)' })).toHaveAttribute(
      'target',
      '_blank',
    );
    // A figure without the editor's own value says each reader sees theirs.
    await expect(preview.getByText('Varje läsare ser sitt eget värde.')).toBeVisible();
    // The preview scrolls as one page with its head: nothing inside the card scrolls by itself.
    expect(
      await preview.evaluate(el => {
        for (let at = el.parentElement; at; at = at.parentElement)
          if (['auto', 'scroll'].includes(getComputedStyle(at).overflowY)) return at.getAttribute('role');
        return null;
      }),
    ).toBe('main');
    // What the editor may not use is drawn, marked, and leads nowhere: it says why when focused and when pressed.
    const salary = preview.getByRole('button', {
      name: 'hr.salaryReview. Du får inte använda det här själv, så kortet leder ingenstans i förhandsvisningen.',
      exact: true,
    });
    await expect(salary).toBeVisible();
    await expect(preview.getByText('Visas inte för dig')).toHaveCount(1);
    await expectNoAxeViolations(page);
    await salary.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(CONTENT);
    await expect(
      preview.getByText('Du får inte använda det här själv, så kortet leder ingenstans i förhandsvisningen.'),
    ).toBeVisible();
    await expect(
      spoken(page, 'Du får inte använda det här själv, så kortet leder ingenstans i förhandsvisningen.'),
    ).toBeAttached();
    await expect(salary).toBeFocused();
    await page.setViewportSize(narrow);
    expect(await reflowProblems(page)).toEqual([]);
    await page.setViewportSize(desktop);
    await toggle.focus();
    await page.keyboard.press('Enter');
    await expect(workspacePanel(page)).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
  });

  test('the panel stays in the window while the page scrolls by it: a card selected far down has its fields in reach, the offers scroll in the panel', async ({
    page,
    api,
  }) => {
    test.slow();
    await page.setViewportSize({ width: 1280, height: 640 });
    administrator(api);
    await open(page, CONTENT);
    const scroller = page.getByRole('main');
    const panel = workspacePanel(page);
    // The last section's card, reached by keyboard: the page scrolls to it, and the panel stays beside it.
    const handbook = card(page, /^Länk, Chefshandboken/);
    await handbook.focus();
    await page.keyboard.press('Space');
    await expect(handbook).toBeChecked();
    expect(await scroller.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    const address = panel.getByRole('textbox', { name: /^Adress/ });
    await expect(address).toBeInViewport();
    // Its tabs under the shell's header and its foot within the window (at the page's end it goes up with the card's
    // foot, so it never covers the closing line).
    const [room, held] = [await box(scroller), await box(panel)];
    expect((await box(wsTab(page, 'Egenskaper'))).y).toBeGreaterThanOrEqual(room.y - 1);
    expect(held.y + held.height).toBeLessThanOrEqual(room.y + room.height + 1);
    // No stop the keyboard reaches is hidden behind the panel or the shell's header (2.4.11).
    expect((await hiddenFocusStops(page)).hidden).toEqual([]);
    // The offers, longer than the window, scroll in the panel: its last one is reached there.
    await open(page, `${CONTENT}?view=view-chef&add=section-new`);
    expect(await panel.evaluate(e => e.scrollHeight > e.clientHeight)).toBe(true);
    expect((await box(panel)).height).toBeLessThanOrEqual((await box(scroller)).height + 1);
    const last = panel.getByRole('list', { name: 'Det du kan lägga till' }).getByRole('button').last();
    await last.focus();
    await expect(last).toBeInViewport();
    await expectNoAxeViolations(page);
    // A short window sticks nothing: the panel goes by with the page (1.4.10).
    await page.setViewportSize({ width: 1280, height: 480 });
    await open(page, CONTENT);
    await scroller.evaluate(e => e.scrollTo(0, e.scrollHeight));
    await expect
      .poll(async () => (await panel.boundingBox())?.y ?? Number.POSITIVE_INFINITY)
      .toBeLessThan((await box(scroller)).y - 40);
    expect(await reflowProblems(page)).toEqual([]);
    await page.setViewportSize(narrow);
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('publishing: the saved draft becomes what readers get; with nothing to publish the button says why', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, CONTENT);
    await page.getByRole('button', { name: 'Publicera' }).click();
    await expect(
      notices(page).getByText('Chefer är publicerad. Läsarna ser nu ingången så som den ser ut här.'),
    ).toBeAttached();
    await expect(page.getByText('Publicerad', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Chefer' })).toBeFocused();
    expect(mock.writes.at(-1)).toEqual({
      method: 'POST',
      path: '/admin/entrances/managers/publish',
      body: { id: 'e-managers', revision: 4 },
    });
    // Nothing left to publish: the button stands, disabled, and says why.
    const publish = page.getByRole('button', { name: 'Publicera' });
    await expect(publish).toHaveAttribute('aria-disabled', 'true');
    await expect(page.getByText('Det som är sparat är redan publicerat.')).toBeAttached();
    await expectNoAxeViolations(page);
  });

  test('a tool of a connected system is offered as a tool whose readers its source decides, and saved as one', async ({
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
    await open(page, `${CONTENT}?view=view-chef&add=section-new`);
    const panel = workspacePanel(page);
    const row = panel
      .getByRole('list', { name: 'Det du kan lägga till' })
      .getByRole('listitem')
      .filter({ hasText: 'Utskick' });
    await expect(row).toContainText('Verktyg · Kommunikation');
    await expect(row).toContainText('Avgörs i Kommunikation');
    await panel.getByRole('button', { name: 'Lägg till Utskick', exact: true }).click();
    await expect(row).toContainText('Tillagd');
    await expect(card(page, 'Verktyg, Utskick, 1 av 1 i Ny som chef')).toBeChecked();
    await wsTab(page, 'Egenskaper').click();
    await expect(panel.getByText('Avgörs i Kommunikation')).toBeVisible();
    await saveAll(page);
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items).toEqual([
      { kind: 'tool', key: expect.stringMatching(/^item-[a-z0-9]{6}$/), id: 'communication:mailing' },
    ]);
  });

  test('"Tillagd" is about the section added to: the same thing may stand in another', async ({ page, api }) => {
    administrator(api);
    await open(page, `${CONTENT}?view=view-chef&add=section-unit`);
    const rowIn = (name: string) =>
      workspacePanel(page)
        .getByRole('list', { name: 'Det du kan lägga till' })
        .getByRole('listitem')
        .filter({ hasText: name });
    await expect(rowIn('Sjukfrånvaro').first()).toContainText('Tillagd');
    await open(page, `${CONTENT}?view=view-chef&add=section-new`);
    await expect(
      workspacePanel(page).getByRole('button', { name: 'Lägg till Sjukfrånvaro', exact: true }),
    ).toBeVisible();
  });

  test('the views moved keep the view on the canvas and the offers in the panel, with no view in the address', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, `${CONTENT}?add=section-new`);
    const panel = workspacePanel(page);
    await expect(panel.getByRole('heading', { name: 'Lägg till i Ny som chef' })).toBeVisible();
    await wsTab(page, 'Egenskaper').click();
    await panel.getByRole('button', { name: 'Flytta upp vyn Rektor' }).click();
    await expect(page).toHaveURL(`${CONTENT}?add=section-new&view=view-chef`);
    await expect(board(page).getByRole('radio', { name: 'Chef' })).toBeChecked();
    await wsTab(page, 'Innehåll').click();
    await expect(panel.getByRole('heading', { name: 'Lägg till i Ny som chef' })).toBeVisible();
  });

  test('the addresses from before lead to the workspace, and one naming what the draft no longer has loses it', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, SETTINGS);
    await expect(page).toHaveURL(CONTENT);
    await open(page, OFFERS);
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef&add=section-new`);
    await open(page, `${CONTENT}?view=view-chef&item=item-gone`);
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    await open(page, `${CONTENT}?view=view-chef&section=section-unit`);
    await expect(page).toHaveURL(`${CONTENT}?view=view-chef`);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await open(page, `${CONTENT}?view=view-gone`);
    await expect(page).toHaveURL(CONTENT);
    await open(page, `${CONTENT}?item=item-handbook`);
    await expect(card(page, 'Länk, Chefshandboken, 1 av 1 i Ta hjälp av HR')).toBeChecked();
  });

  test('a card that does not resolve for the editor is drawn by its title where they may know its system', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.knownLost = true;
    await open(page, CONTENT);
    const lost = card(page, 'Vy, Lönerevision, 2 av 3 i Din enhet');
    await expect(lost).toBeVisible();
    await expect(section(page, 'Din enhet').getByText('Vy · Personalsystemet')).toBeVisible();
    await lost.focus();
    await page.keyboard.press('Space');
    await expect(workspacePanel(page).getByText('Visas inte för dig')).toBeVisible();
    await expect(
      workspacePanel(page).getByText(/^Verktyget kan vara avstängt eller borttaget i sitt system/),
    ).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('a tool whose system did not answer says so, by its kind and system, and never that it is not shown for the editor', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.draft(MANAGERS).views[0]!.sections[1]!.items.push({
      kind: 'tool',
      key: 'item-document',
      id: 'eneo:4b3d5b5d-2582-4d7b-b86f-f82e5b61bf31',
      line: 'Formaterar en text till ett dokument.',
    });
    mock.silent['tool:eneo:4b3d5b5d-2582-4d7b-b86f-f82e5b61bf31'] = 'Eneo';
    await open(page, CONTENT);
    const help = section(page, 'Ta hjälp av HR');
    const silent = card(page, 'Verktyg, Verktyg från Eneo, 2 av 2 i Ta hjälp av HR');
    await expect(silent).toBeVisible();
    await expect(help.getByText('Eneo svarar inte')).toBeVisible();
    await expect(help.getByText('Visas inte för dig')).toHaveCount(0);
    await expect(page.getByText(/4b3d5b5d/)).toHaveCount(0);
    await silent.focus();
    await page.keyboard.press('Space');
    const panel = workspacePanel(page);
    await expect(panel.getByRole('heading', { name: 'Verktyg från Eneo' })).toBeVisible();
    await expect(panel.getByText('Eneo svarar inte')).toBeVisible();
    await expect(panel.getByText('Namnet visas när Eneo svarar.')).toBeVisible();
    await expect(panel.getByText(/^Clew fick inget svar från Eneo just nu\./)).toBeVisible();
    await expectNoAxeViolations(page);
    // In the preview the card leads nowhere and says that its system is silent, not that the editor may not use it.
    await page.getByRole('button', { name: 'Förhandsvisa' }).click();
    const preview = page.getByRole('group', { name: 'Förhandsvisning' });
    await expect(
      preview.getByRole('button', {
        name: 'Verktyg från Eneo. Eneo svarar inte just nu, så kortet leder ingenstans i förhandsvisningen.',
        exact: true,
      }),
    ).toBeVisible();
    await expect(preview.getByText('Eneo svarar inte', { exact: true })).toHaveCount(1);
    await expectNoAxeViolations(page);
  });

  test('a draft answered without its checks and names draws every card by its offer or what it points at, none as lost', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    mock.bare = true;
    await open(page, CONTENT);
    for (const name of ['Siffra, Sjukfrånvaro, 1 av 3', 'Vy, hr.salaryReview, 2 av 3', 'Vy, Budgetuppföljning, 3 av 3'])
      await expect(card(page, new RegExp(`^${name.replace(/[./]/g, '\\$&')}`))).toBeVisible();
    await expect(page.getByText('Visas inte för dig')).toHaveCount(0);
  });

  test('a section\'s "Lägg till": "Sida i ingången" is disabled with its reason while the entrance has no page', async ({
    page,
    api,
  }) => {
    administrator(api);
    await open(page, CONTENT);
    await section(page, 'Din enhet').getByRole('button', { name: 'Lägg till i Din enhet' }).focus();
    await page.keyboard.press('Enter');
    const choice = page.getByRole('menuitem', { name: /^Sida i ingången/ });
    await expect(choice).toHaveAttribute('aria-disabled', 'true');
    await expect(choice).toContainText('Ingången har ingen sida ännu.');
    await expect(page.getByRole('menuitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(section(page, 'Din enhet').getByRole('button', { name: 'Lägg till i Din enhet' })).toBeFocused();
  });

  test('by keyboard: a page the entrance already has is placed in a section and saved; its pages lead to their editor', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withPages(api);
    await open(page, CONTENT);
    const pages = workspacePanel(page).getByRole('list', { name: 'Ingångens sidor' });
    const rehab = pages.getByRole('listitem').filter({ hasText: 'Rehabilitering' });
    await expect(rehab).toContainText('Står inte i någon vy, och inget kort leder hit.');
    await expect(pages.getByRole('link', { name: /^Kom igång som chef/ })).toHaveAttribute(
      'href',
      `/admin/entrances/${MANAGERS}/pages/kom-igang`,
    );
    const newcomer = section(page, 'Ny som chef');
    await newcomer.getByRole('button', { name: 'Lägg till i Ny som chef' }).focus();
    await page.keyboard.press('Enter');
    const items = page.getByRole('menuitem');
    await expect(items.nth(2)).toContainText('En sida som ingången redan har');
    // Astryx's menu takes the focus to its first item in the frame after it opens: keys pressed before that frame
    // would be undone by it, so each key waits for the focus it moves.
    await expect(items.first()).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(1)).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(items.nth(2)).toBeFocused();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Kort till en sida' });
    const choice = dialog.getByRole('combobox', { name: /^Sida/ });
    await choice.focus();
    await page.keyboard.press('Enter');
    // The list opens before what is typed picks in it.
    await expect(page.getByRole('listbox')).toBeVisible();
    await page.keyboard.type('Reh');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Lägg till' }).click();
    await expect(dialog).toBeHidden();
    const placed = card(page, 'Sida, Rehabilitering, 2 av 2 i Ny som chef');
    await expect(placed).toBeFocused();
    await expect(spoken(page, 'Sidan Rehabilitering står nu i Ny som chef.')).toBeAttached();
    expect(drafts(mock)).toHaveLength(0);
    await saveAll(page);
    expect(sentOf(mock).views[0]!.sections[2]!.items.at(-1)).toEqual({
      kind: 'page',
      key: expect.stringMatching(/^item-[a-z0-9]{6}$/),
      page: 'page-rehab',
    });
    await wsTab(page, 'Innehåll').click();
    await expect(rehab).toContainText('Kort till sidan finns i Chef › Ny som chef.');
  });

  test('an editor of an entrance an administrator publishes: Publicera says why it waits, the editors shown', async ({
    page,
    api,
  }) => {
    editorOnly(api, [COMMUNICATION]);
    await open(page, `/admin/entrances/${COMMUNICATION}`);
    await expect(page.getByText('Den här ingången publiceras av en administratör.').first()).toBeVisible();
    await expect(page.getByRole('button', { name: 'Publicera' })).toHaveAttribute('aria-disabled', 'true');
    await wsTab(page, 'Egenskaper').click();
    await expect(workspacePanel(page).getByText('Rektorer', { exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    await open(page, CONTENT);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingången finns inte' })).toBeVisible();
  });
});

test.describe('The workspace an entrance is edited in, on small screens', () => {
  test('on a phone the panel\'s tabs open from "Redigera ingången", and a card selected opens its fields there', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(phone);
    administrator(api);
    await open(page, CONTENT);
    await expect(workspacePanel(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
    const opener = page.getByRole('button', { name: 'Redigera ingången' });
    await opener.click();
    const fold = page.getByRole('dialog', { name: 'Redigera ingången' });
    await expect(fold.getByRole('tab', { name: 'Innehåll', selected: true })).toBeVisible();
    await fold
      .getByRole('list', { name: 'Att lägga till' })
      .getByRole('button', { name: /^Från anslutna system/ })
      .click();
    await expect(fold.getByRole('heading', { name: 'Lägg till i Ny som chef' })).toBeVisible();
    await fold.getByRole('button', { name: 'Lägg till Budgetuppföljning', exact: true }).click();
    await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toMatch(/^entrance-panel-placed-/);
    await fold.getByRole('button', { name: 'Stäng', exact: true }).click();
    await expect(fold).toBeHidden();
    await expect(opener).toBeFocused();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expectNoAxeViolations(page);
    const budget = card(page, BUDGET);
    await budget.focus();
    await page.keyboard.press('Space');
    await expect(fold.getByRole('tab', { name: 'Egenskaper', selected: true })).toBeVisible();
    await fold.getByRole('button', { name: 'Stäng', exact: true }).click();
    await expect(budget).toBeFocused();
  });

  test('at 320 px the workspace reflows: the canvas with its fields, unsaved, the fold and the offers', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(narrow);
    administrator(api);
    await open(page, `${CONTENT}?item=item-budget`);
    await headingField(page, 'Rubrik för avsnittet Din enhet').fill(
      'Din enhet med en rubrik som är lång nog att bryta',
    );
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Redigera ingången' }).click();
    const fold = page.getByRole('dialog', { name: 'Redigera ingången' });
    await expect(fold.getByRole('tab', { name: 'Egenskaper', selected: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await fold.getByRole('tab', { name: 'Innehåll' }).click();
    await fold
      .getByRole('list', { name: 'Att lägga till' })
      .getByRole('button', { name: /^Från anslutna system/ })
      .click();
    await expect(fold.getByRole('list', { name: 'Det du kan lägga till' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

test.describe('Administration › Ingångar on small screens', () => {
  test.use({ viewport: narrow });
  for (const [name, path, landmark] of [['the list', LIST, 'Ingångar']] as const)
    test(`${name} reflows at 320 px, a table as a list`, async ({ page, api }) => {
      administrator(api);
      await open(page, path);
      await expect(page.getByRole('list', { name: landmark }).first()).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });
  test('on a phone the list is a list', async ({ page, api }) => {
    administrator(api);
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
