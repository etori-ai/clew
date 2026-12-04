import {
  bell,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  openSearch,
  openSettings,
  palette,
  phone,
  reflowProblems,
  searchButton,
  searchHit,
  test,
  trail,
} from './support';

/**
 * The band's one field (D167 item 3): "Sök eller fråga", on a wide window Astryx's `CommandPaletteInput` as the
 * trigger of Astryx's `CommandPalette`, on a phone the search's icon of the same name. The palette finds Clew's places,
 * the person's tools, the administration's pages and what the person works on, and as soon as something is typed its
 * first row, in a group of its own, hands the text to the assistant, which answers in a conversation and not in the
 * list. Ctrl+K or ⌘K opens it from anywhere but a conversation's page. Since the row under the header went, the header
 * has one height on every page, Administration is in the person menu and Att göra's count is on its card in "Mina verktyg" on Start.
 */
test.describe('the band’s field and its palette', () => {
  test('the field is a combobox whose popup is a dialog, opens the palette on a click and gives the focus back on Esc', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, '/calendar');
    const field = searchButton(page);
    await expect(field).toHaveRole('combobox');
    await expect(field).toHaveAttribute('aria-haspopup', 'dialog');
    await expect(field).toHaveAttribute('aria-expanded', 'false');
    await expect(field).toHaveAttribute('placeholder', 'Sök eller fråga');
    // The assistant answers here too: its mark and "AI" stand at the field's end, drawn and not read (the name says it).
    await expect(page.getByRole('banner').getByText('AI', { exact: true })).toBeVisible();
    await field.click();
    const dialog = palette(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await expectNoAxeViolations(page);
    // Before anything is typed it lists the places, Start first, and nothing is asked.
    await expect(dialog.getByRole('option').first()).toContainText('Start');
    await expect(dialog.getByText(/^Fråga AI/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-expanded', 'false');
  });

  test('Ctrl+K opens the palette from the page, and Esc gives the focus back where it was', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, '/todo');
    const heading = page.getByRole('heading', { level: 1 });
    await heading.focus();
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = palette(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toBeFocused();
    // Pressed again while it is open, it keeps what is typed.
    await page.keyboard.type('Kal');
    await page.keyboard.press('ControlOrMeta+k');
    await expect(dialog.getByRole('combobox')).toHaveValue('Kal');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(heading).toBeFocused();
  });

  test('what is typed in the field is asked first, in a group of its own, and Enter asks it in a conversation', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, '/calendar');
    const field = searchButton(page);
    await field.click();
    await expect(palette(page)).toBeVisible();
    await page.keyboard.press('Escape');
    // Typing in the band's field goes on in the palette's own field.
    await field.focus();
    await page.keyboard.type('V');
    const dialog = palette(page);
    await expect(dialog).toBeVisible();
    const input = dialog.getByRole('combobox');
    await expect(input).toHaveValue('V');
    await page.keyboard.type('em är på plats?');
    await expect(input).toHaveValue('Vem är på plats?');
    const first = dialog.getByRole('option').first();
    await expect(first).toHaveText('Fråga AI: «Vem är på plats?»');
    await expect(dialog.getByRole('group', { name: 'Assistenten' }).getByRole('option')).toHaveCount(1);
    // Highlighted, so Enter asks it: the palette's field points at it.
    await expect(input).toHaveAttribute('aria-activedescendant', (await first.getAttribute('id'))!);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    // As every question outside a conversation: the answer comes in a conversation, never in the list.
    await expect(page).toHaveURL('/conversations/konversation');
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    expect(api.asked.at(-1)).toMatchObject({ text: 'Vem är på plats?' });
  });

  test('a place is found and opened by keyboard alone, and its page opens with its trail', async ({ page, api: _ }) => {
    await page.setViewportSize(desktop);
    await open(page, '/');
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = palette(page);
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await page.keyboard.type('Att göra');
    // The assistant's row stands first: the arrow goes down to the place.
    await expect(dialog.getByRole('option').first()).toHaveText('Fråga AI: «Att göra»');
    await page.keyboard.press('ArrowDown');
    const hit = searchHit(page, 'Att göra');
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'aria-activedescendant',
      (await hit.getAttribute('id'))!,
    );
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/todo/);
    const crumbs = trail(page);
    await expect(crumbs.getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(crumbs).toContainText('Att göra');
  });

  test('an administrator finds the administration’s pages, and Administration is in the person menu', async ({
    page,
    api,
  }) => {
    api.admin = true;
    await page.setViewportSize(desktop);
    await open(page, '/calendar');
    const dialog = await openSearch(page);
    await dialog.getByRole('combobox').fill('Utseende');
    await searchHit(page, 'Utseende').click();
    await expect(page).toHaveURL('/admin/appearance');
    const settings = await openSettings(page);
    const admin = settings.getByRole('link', { name: 'Administration', exact: true });
    await expect(admin).toHaveAttribute('href', '/admin');
    await admin.click();
    await expect(page).toHaveURL(/\/admin/);
  });

  test('a person with no administration page has no Administration in the person menu or the palette', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, '/calendar');
    const settings = await openSettings(page);
    await expect(settings.getByRole('link', { name: 'Administration' })).toHaveCount(0);
    await page.keyboard.press('Escape');
    const dialog = await openSearch(page);
    await dialog.getByRole('combobox').fill('Utseende');
    await expect(searchHit(page, 'Utseende')).toHaveCount(0);
  });

  test('the bell counts the reminders that are due, and Att göra’s count stands on its card in Mina verktyg', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, '/');
    // The suite's work items wait in Att göra, and none is a reminder that is due (product owner, 2026-12-03).
    await expect(bell(page)).toHaveAccessibleName('Påminnelser: 0');
    await expect(
      page.getByRole('main').getByRole('list', { name: 'Mina verktyg', exact: true }).getByRole('link').first(),
    ).toHaveAccessibleName(/^Att göra, \d+ att agera på$/);
  });

  for (const colorScheme of ['light', 'dark'] as const)
    test(`the band and the open palette pass axe in the ${colorScheme} appearance`, async ({ page, api: _ }) => {
      await page.emulateMedia({ colorScheme });
      await page.setViewportSize(desktop);
      await open(page, '/todo');
      await expectNoAxeViolations(page);
      const dialog = await openSearch(page);
      await dialog.getByRole('combobox').fill('Kal');
      await expect(searchHit(page, 'Kalender')).toBeVisible();
      await expectNoAxeViolations(page);
    });

  test('the header has one height on every page', async ({ page, api: _ }) => {
    await page.setViewportSize(desktop);
    const heights: number[] = [];
    for (const path of ['/', '/todo', '/calendar', '/conversations']) {
      await open(page, path);
      heights.push(await page.getByRole('banner').evaluate(b => b.getBoundingClientRect().height));
    }
    expect(new Set(heights).size).toBe(1);
  });

  for (const viewport of [phone, narrow])
    test(`below the header’s breakpoint the field is the search’s icon, which opens the same palette, at ${viewport.width}px`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await open(page, '/todo');
      const banner = page.getByRole('banner');
      await expect(banner.getByRole('combobox', { name: 'Sök eller fråga' })).toHaveCount(0);
      const icon = banner.getByRole('button', { name: 'Sök eller fråga', exact: true });
      await expect(icon).toBeVisible();
      const box = await icon.boundingBox();
      expect(box!.width).toBeGreaterThanOrEqual(24);
      expect(box!.height).toBeGreaterThanOrEqual(24);
      // The band does not scroll sideways (1.4.10).
      expect(await reflowProblems(page)).toEqual([]);
      await icon.click();
      const dialog = palette(page);
      await expect(dialog.getByRole('combobox')).toBeFocused();
      await dialog.getByRole('combobox').fill('Kalender');
      await searchHit(page, 'Kalender').click();
      await expect(page).toHaveURL('/calendar');
    });
});
