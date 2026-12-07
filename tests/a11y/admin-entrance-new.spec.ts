import type { Locator, Page } from '@playwright/test';
import type { EntranceDocument } from '@clew/contracts/entrances';
import { COMMUNICATION, EntrancesAdminMock, MANAGERS, RESERVED_ADDRESS } from './entrances-admin';
import {
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  phone,
  reflowProblems,
  test,
  type MockApi,
} from './support';

/**
 * Making an entrance (D165; canvas board 7) on a page of its own at `/admin/entrances/new`, and "Ändra redaktörer"
 * (board 9), the dialog over Administration › Ingångar that an entrance's Hantera opens: what each asks, by keyboard,
 * where the focus goes, what is said, a refusal at the field it concerns, a file taken in, axe in every state, and
 * reflow at 320 px.
 */
const LIST = '/admin/entrances';
const NEW = '/admin/entrances/new';
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
/** One of the page's three parts, by the words of its heading. */
const part = (page: Page, words: string) =>
  // The innermost section that holds the heading: a frame's own section around the parts holds them all.
  page
    .locator('section')
    .filter({ has: page.getByRole('heading', { level: 2, name: new RegExp(words) }) })
    .last();
const nameField = (page: Page) => page.getByRole('textbox', { name: /^Namn/ });
const addressField = (page: Page) => page.getByRole('textbox', { name: /^Adress/ });
const create = (page: Page) => page.getByRole('button', { name: 'Skapa och börja redigera' });
/** The file field's control, which takes the focus: named by its label. */
const fileField = (page: Page) => page.getByRole('button', { name: /^Från en exporterad fil/ });
/** Presses a control as the keyboard does: it takes the focus, and Enter presses it. */
async function press(control: Locator) {
  await control.focus();
  await control.press('Enter');
}
const administrator = (api: MockApi) => {
  api.admin = true;
  api.capabilities = [...api.capabilities, 'admin.entrances'];
  api.entrancesAdmin = new EntrancesAdminMock();
  return api.entrancesAdmin;
};
const file = (name: string, content: string | Buffer) => ({
  name,
  mimeType: 'application/json',
  buffer: typeof content === 'string' ? Buffer.from(content) : content,
});

test.describe('Making an entrance (board 7)', () => {
  test.use({ viewport: desktop });

  test('by keyboard: Ny ingång leads to the page; its name, the address offered from it, who reads it and who keeps it; it is made with one view and opens in its workspace, and Back is the list', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, LIST);
    await press(page.getByRole('link', { name: 'Ny ingång' }));
    await expect(page).toHaveURL(NEW);
    await expect(page.getByRole('heading', { level: 1, name: 'Ny ingång' })).toBeVisible();
    await expect(
      page.getByText('Ingången skapas som ett utkast. Ingen läser den förrän den är publicerad.'),
    ).toBeVisible();
    await expect(page.getByRole('main').getByRole('link', { name: 'Ingångar', exact: true }).first()).toHaveAttribute(
      'href',
      LIST,
    );
    for (const name of ['1 · Vad den heter', '2 · Vem den är för', '3 · Vem som håller den'])
      await expect(page.getByRole('heading', { level: 2, name })).toBeVisible();
    await expectNoAxeViolations(page);
    // The address follows the name, and says where the page is reached and that it is fixed.
    await nameField(page).focus();
    await page.keyboard.type('Vård och omsorg');
    await expect(addressField(page)).toHaveValue('vard-och-omsorg');
    await expect(
      page.getByText(/Sidan nås på \/entrances\/vard-och-omsorg\. Adressen går inte att ändra senare\./),
    ).toBeVisible();
    // Who reads it, in board 7's words: everyone signed in until chosen; here the managers.
    const readers = part(page, 'Vem den är för');
    await expect(readers.getByRole('radio', { name: 'Alla som är inloggade' })).toBeChecked();
    await expect(readers.getByText('Alla kan öppna ingången när den är publicerad.')).toBeVisible();
    await expect(
      readers.getByText(
        'Välj roller, enheter eller grupper. Andra ser ingångens namn under Ingångar men kan inte öppna den.',
      ),
    ).toBeVisible();
    await readers.getByRole('radio', { name: 'Endast valda' }).focus();
    await page.keyboard.press('Space');
    await readers.getByRole('checkbox', { name: 'Chefer' }).focus();
    await page.keyboard.press('Space');
    // Who keeps it, "Redaktörer" with board 7's line: nobody chosen is said, then a unit.
    const keepers = part(page, 'Vem som håller den');
    await expect(keepers.getByText('Redaktörer', { exact: true })).toBeVisible();
    await expect(
      keepers.getByText('En enhet, en grupp eller en roll. De fyller ingången, skriver dess sidor och publicerar.'),
    ).toBeVisible();
    await expect(
      keepers.getByText('Ingen är vald. Då ändrar bara den som har behörigheten Administrera ingångar ingången.'),
    ).toBeVisible();
    await keepers.getByRole('combobox', { name: 'Enheter' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('option', { name: 'IT och digitalisering' }).click();
    await page.keyboard.press('Escape');
    await expect(keepers.getByRole('combobox', { name: 'Enheter' })).toContainText('IT och digitalisering');
    await expectNoAxeViolations(page);
    await press(create(page));
    // In place of the page: the workspace, with what was made said.
    await expect(page).toHaveURL('/admin/entrances/vard-och-omsorg');
    await expect(notices(page).getByText('Ingången Vård och omsorg är skapad.')).toBeAttached();
    expect(mock.created).toEqual([
      {
        slug: 'vard-och-omsorg',
        name: 'Vård och omsorg',
        audience: { mode: 'selected', roles: ['manager'], units: [], groups: [] },
        editors: { mode: 'selected', roles: [], units: ['unit-it'], groups: [] },
      },
    ]);
    // Made with one view, named as the entrance and first for everyone, so it never stands without one.
    expect(mock.draft('vard-och-omsorg').views.map(v => [v.name, v.opensFirstFor])).toEqual([
      ['Vård och omsorg', { mode: 'all' }],
    ]);
    await page.goBack();
    await expect(page).toHaveURL(LIST);
  });

  test('nobody chosen to keep it is left out of what is sent; Avbryt makes nothing and leads back to Ingångar', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, NEW);
    await nameField(page).fill('Kultur');
    await press(create(page));
    await expect(page).toHaveURL('/admin/entrances/kultur');
    expect(mock.created).toEqual([{ slug: 'kultur', name: 'Kultur', audience: { mode: 'all' } }]);
    await open(page, NEW);
    await nameField(page).fill('Fritid');
    await press(page.getByRole('link', { name: 'Avbryt' }));
    await expect(page).toHaveURL(LIST);
    expect(mock.created).toHaveLength(1);
  });

  test('what the browser can say is said at its field with the focus there; the server’s refusal at the field it concerns', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, NEW);
    await press(create(page));
    await expect(page.getByText('Ge ingången ett namn.').first()).toBeVisible();
    await expect(nameField(page)).toBeFocused();
    await expect(nameField(page)).toHaveAttribute('aria-invalid', 'true');
    await nameField(page).fill('Ny');
    // An address of Clew's own is said before anything is sent.
    await addressField(page).fill('new');
    await press(create(page));
    await expect(page.getByText(RESERVED_ADDRESS).first()).toBeVisible();
    await expect(addressField(page)).toBeFocused();
    expect(mock.created).toHaveLength(0);
    // An address another entrance has: the server's words, at the address, with the focus there.
    await addressField(page).fill(COMMUNICATION);
    await press(create(page));
    await expect(page.getByText('Adressen används redan av en annan ingång.').first()).toBeVisible();
    await expect(addressField(page)).toBeFocused();
    await expect(addressField(page)).toHaveAttribute('aria-invalid', 'true');
    await expectNoAxeViolations(page);
    // Written over, the refusal goes.
    await addressField(page).fill('ny-ingang');
    await expect(page.getByText('Adressen används redan av en annan ingång.')).toHaveCount(0);
  });

  test('a file taken in: one that cannot be read is said where it was chosen; one the server refuses says why at the file; one it takes offers its name and readers and is made from it', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, NEW);
    const input = page.locator('input[type="file"]');
    await input.setInputFiles(file('anteckningar.json', 'inte json'));
    await expect(
      page.getByText('Filen går inte att läsa som en exporterad ingång.', { exact: false }).first(),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    const exported: EntranceDocument = {
      ...structuredClone(mock.draft(MANAGERS)),
      name: 'Chefer i Sundsvall',
      pages: [
        {
          key: 'page-start',
          slug: 'kom-igang',
          title: 'Kom igång',
          blocks: [{ kind: 'files', id: 'files-a', files: [{ id: 'file-a', name: 'Mall', file: 'mall.docx' }] }],
        },
      ],
    };
    await input.setInputFiles(file('chefer.entrance.json', JSON.stringify(exported)));
    await expect(page.getByText('2 vyer och 1 sida tas in.').first()).toBeVisible();
    await expect(nameField(page)).toHaveValue('Chefer i Sundsvall');
    await expect(addressField(page)).toHaveValue('chefer-i-sundsvall');
    // The file's readers are offered: the managers' entrance is read by managers.
    const readers = part(page, 'Vem den är för');
    await expect(readers.getByRole('radio', { name: 'Endast valda' })).toBeChecked();
    await expect(readers.getByRole('checkbox', { name: 'Chefer' })).toBeChecked();
    await press(create(page));
    const refused = 'Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.';
    await expect(part(page, 'Vem som håller den').getByText(refused).first()).toBeVisible();
    expect(mock.records.map(r => r.slug)).not.toContain('chefer-i-sundsvall');
    await expectNoAxeViolations(page);
    // One it takes: made under the name given, with the file's readers.
    await input.setInputFiles(
      file('chefer.entrance.json', JSON.stringify({ ...exported, pages: [{ ...exported.pages![0]!, blocks: [] }] })),
    );
    await press(create(page));
    await expect(page).toHaveURL('/admin/entrances/chefer-i-sundsvall');
    await expect(notices(page).getByText('Ingången Chefer i Sundsvall är skapad från filen.')).toBeAttached();
    const made = mock.records.find(r => r.slug === 'chefer-i-sundsvall')!;
    expect(made.draft.views).toHaveLength(2);
    expect(made.draft.audience).toEqual({ mode: 'selected', roles: ['manager'] });
  });

  test('a file too large is said where it was chosen, and never leaves an entrance named after another file', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, NEW);
    const input = page.locator('input[type="file"]');
    await input.setInputFiles(
      file('chefer.json', JSON.stringify({ ...structuredClone(mock.draft(MANAGERS)), name: 'Chefer i Sundsvall' })),
    );
    await expect(nameField(page)).toHaveValue('Chefer i Sundsvall');
    await input.setInputFiles(file('stor.json', Buffer.alloc(3_000_001, 32)));
    await expect(page.getByText('Filen är för stor: en exporterad ingång är högst 3 MB.').first()).toBeVisible();
    await expect(nameField(page)).toHaveValue('');
    await nameField(page).fill('Mitt namn');
    await press(create(page));
    // Why nothing is made is said at the file, which takes the focus.
    await expect(fileField(page)).toBeFocused();
    await expect(fileField(page)).toHaveAccessibleDescription(/Filen är för stor/);
    await page.waitForTimeout(300);
    expect(mock.created).toHaveLength(0);
    await expect(page).toHaveURL(NEW);
  });

  test('a file that cannot be read stops Skapa: why is said at the file, which takes the focus, and nothing is made', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, NEW);
    await nameField(page).fill('Kultur');
    await page.locator('input[type="file"]').setInputFiles(file('anteckningar.json', 'inte json'));
    await press(create(page));
    await expect(fileField(page)).toBeFocused();
    await expect(fileField(page)).toHaveAttribute('aria-invalid', 'true');
    await expect(fileField(page)).toHaveAccessibleDescription(/Filen går inte att läsa som en exporterad ingång/);
    expect(mock.created).toHaveLength(0);
    await expectNoAxeViolations(page);
  });

  test('an entrance removed and made again at its address in the same session opens with its own draft, and a change to it is saved', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, LIST);
    // A change saved in the workspace leaves the entrance's saving with its answer.
    await page.getByRole('link', { name: 'Kommunikation', exact: true }).click();
    await page.getByRole('tab', { name: 'Egenskaper' }).click();
    const panel = page.getByRole('complementary', { name: 'Redigera ingången' });
    const line = panel.getByRole('textbox', { name: /^Beskrivning/ });
    await line.fill('Ändrad i arbetsytan');
    await page.keyboard.press('Tab');
    await page.getByRole('button', { name: 'Spara ändringar' }).click();
    await expect.poll(() => mock.draft(COMMUNICATION).line).toBe('Ändrad i arbetsytan');
    await expect(page.getByRole('button', { name: 'Spara ändringar' })).toHaveCount(0);
    // Back to the list in the same session; removed, then made again at the same address.
    await page.goBack();
    await expect(page).toHaveURL(LIST);
    await press(page.getByRole('button', { name: 'Hantera Kommunikation' }));
    await page.getByRole('menuitem', { name: 'Ta bort' }).click();
    await page
      .getByRole('alertdialog', { name: 'Ta bort Kommunikation' })
      .getByRole('button', { name: 'Ta bort' })
      .click();
    await expect(page.getByRole('row', { name: /Kommunikation/ })).toHaveCount(0);
    await press(page.getByRole('link', { name: 'Ny ingång' }));
    await nameField(page).fill('Kommunikation 2027');
    await addressField(page).fill(COMMUNICATION);
    await press(create(page));
    await expect(page).toHaveURL(`/admin/entrances/${COMMUNICATION}`);
    // The new entrance's own draft, never the one removed.
    await expect(page.getByRole('heading', { level: 1, name: 'Kommunikation 2027' })).toBeVisible();
    await page.getByRole('tab', { name: 'Egenskaper' }).click();
    await expect(line).toHaveValue('');
    await line.fill('Ny rad');
    await page.keyboard.press('Tab');
    // Saved against the new entrance's own revision: no conflict with the one removed.
    await page.getByRole('button', { name: 'Spara ändringar' }).click();
    await expect.poll(() => mock.draft(COMMUNICATION).line).toBe('Ny rad');
    await expect(page.getByText('Någon annan har ändrat ingången', { exact: false })).toHaveCount(0);
  });
});

test.describe('Ändra redaktörer (board 9)', () => {
  test.use({ viewport: desktop });

  test('a second administrator changing the editors keeps the first administrator’s publishing rule', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    const address = LIST + '?editors=' + MANAGERS;
    await open(page, address);
    const dialog = page.getByRole('dialog', { name: 'Redaktörer för Chefer' });
    const rule = dialog.getByRole('switch', { name: 'Bara en administratör publicerar' });
    await expect(rule).not.toBeChecked();
    const record = mock.records.find(row => row.slug === MANAGERS)!;
    record.publishKept = true;
    await dialog.getByRole('checkbox', { name: 'Chefer' }).check();
    await dialog.getByRole('button', { name: 'Spara' }).click();
    await expect(dialog.getByText('Inställningarna har ändrats.', { exact: false })).toBeVisible();
    expect(record.publishKept).toBe(true);
    await dialog.getByRole('button', { name: 'Avbryt' }).click();
    await page.getByRole('button', { name: 'Hantera Chefer' }).click();
    await page.getByRole('menuitem', { name: 'Ändra redaktörer för Chefer' }).click();
    await expect(rule).toBeChecked();
    await dialog.getByRole('checkbox', { name: 'Chefer' }).check();
    await dialog.getByRole('button', { name: 'Spara' }).click();
    await expect(dialog).toHaveCount(0);
    expect(record.publishKept).toBe(true);
  });

  test('from Hantera: the editors and whether an administrator publishes, saved together with Spara, said, and the focus back on Hantera', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, LIST);
    const manage = page.getByRole('button', { name: 'Hantera Chefer' });
    await press(manage);
    await page.getByRole('menuitem', { name: 'Ändra redaktörer för Chefer' }).click();
    await expect(page).toHaveURL(`${LIST}?editors=${MANAGERS}`);
    const dialog = page.getByRole('dialog', { name: 'Redaktörer för Chefer' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox', { name: 'Enheter' })).toContainText('IT och digitalisering');
    const kept = dialog.getByRole('switch', { name: 'Bara en administratör publicerar' });
    await expect(kept).not.toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Spara' })).toBeDisabled();
    await expectNoAxeViolations(page);
    await kept.focus();
    await page.keyboard.press('Space');
    await dialog.getByRole('checkbox', { name: 'Chefer' }).focus();
    await page.keyboard.press('Space');
    await press(dialog.getByRole('button', { name: 'Spara' }));
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    await expect(notices(page).getByText('Redaktörerna för Chefer är sparade.')).toBeAttached();
    await expect(manage).toBeFocused();
    expect(mock.writes.filter(w => w.method === 'PUT')).toEqual([
      {
        method: 'PUT',
        path: `/admin/entrances/${MANAGERS}/editors`,
        body: {
          expected: { id: 'e-managers', editors: { mode: 'selected', units: ['unit-it'] }, publishKept: false },
          editors: { mode: 'selected', roles: ['manager'], units: ['unit-it'], groups: [] },
          publishKept: true,
        },
      },
    ]);
    await expect(page.getByRole('row', { name: /Chefer/ })).toContainText('Chefer, IT och digitalisering');
  });

  test('opened by its address it shows the entrance as it is; Esc and Avbryt save nothing and give the focus to its Hantera; Back never opens it again', async ({
    page,
    api,
  }) => {
    const mock = administrator(api);
    await open(page, `${LIST}?editors=${COMMUNICATION}`);
    const dialog = page.getByRole('dialog', { name: 'Redaktörer för Kommunikation' });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('switch', { name: 'Bara en administratör publicerar' })).toBeChecked();
    await expect(dialog.getByRole('combobox', { name: 'Grupper' })).toContainText('Rektorer');
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await expect(page).toHaveURL(LIST);
    await expect(page.getByRole('button', { name: 'Hantera Kommunikation' })).toBeFocused();
    await press(page.getByRole('button', { name: 'Hantera Kommunikation' }));
    await page.getByRole('menuitem', { name: 'Ändra redaktörer för Kommunikation' }).click();
    await press(dialog.getByRole('button', { name: 'Avbryt' }));
    await expect(dialog).toHaveCount(0);
    await expect(page.getByRole('button', { name: 'Hantera Kommunikation' })).toBeFocused();
    expect(mock.writes.filter(w => w.method === 'PUT')).toEqual([]);
    await page.goBack();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await announcements(page)).not.toContainEqual(expect.stringContaining('sparade'));
  });
});

test.describe('Making an entrance and its editors on small screens', () => {
  test('the page reflows at 320 px, with a refusal at its field', async ({ page, api }) => {
    administrator(api);
    await page.setViewportSize(narrow);
    await open(page, NEW);
    await nameField(page).fill('Ny');
    await addressField(page).fill(COMMUNICATION);
    await create(page).click();
    await expect(page.getByText('Adressen används redan av en annan ingång.').first()).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('on a phone the list holds Hantera on each row, and its menu and the editors’ dialog reflow at 320 px', async ({
    page,
    api,
  }) => {
    administrator(api);
    await page.setViewportSize(phone);
    await open(page, LIST);
    const list = page.getByRole('list', { name: 'Ingångar' });
    await expect(list.getByRole('link', { name: 'Chefer' })).toBeVisible();
    // Who reads it and who keeps it, each named, under the name.
    await expect(list.getByText('Läsare: Chefer', { exact: true })).toBeVisible();
    await expect(list.getByText('Läsare: Alla som är inloggade', { exact: true })).toBeVisible();
    await page.setViewportSize(narrow);
    await list.getByRole('button', { name: 'Hantera Chefer' }).click();
    await expect(page.getByRole('menuitem', { name: 'Exportera' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.getByRole('menuitem', { name: 'Ändra redaktörer för Chefer' }).click();
    const dialog = page.getByRole('dialog', { name: 'Redaktörer för Chefer' });
    await expect(dialog).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
