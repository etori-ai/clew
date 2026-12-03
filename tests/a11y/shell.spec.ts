import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  SITE,
  announcements,
  bell,
  desktop,
  expect,
  expectNoAxeViolations,
  goTo,
  hemLine,
  hiddenFocusStops,
  narrow,
  open,
  openSearch,
  openSettings,
  palette,
  personButton,
  reflowProblems,
  searchButton,
  searchHit,
  test,
  trail,
  FAILED,
} from './support';
import { NOW, user } from './data';

async function expectProfileRow(settings: Locator) {
  const link = settings.getByRole('link', { name: 'Min sida', exact: true });
  await expect(link.locator('svg')).toHaveCount(2);
  // Read all three positions in the same frame while the touch sheet is sliding into view.
  const { picture, label, chevron } = await link.getByText('Min sida', { exact: true }).evaluate(text => {
    const icons = text.closest('a')!.querySelectorAll('svg');
    const rect = (element: Element) => {
      const { x, y, width, height } = element.getBoundingClientRect();
      return { x, y, width, height };
    };
    return { picture: rect(icons[0]!), label: rect(text), chevron: rect(icons[1]!) };
  });
  expect(picture.x + picture.width).toBeLessThanOrEqual(label.x);
  expect(label.x + label.width).toBeLessThanOrEqual(chevron.x);
  const middle = label.y + label.height / 2;
  for (const icon of [picture, chevron]) {
    expect(icon.y).toBeLessThan(middle);
    expect(icon.y + icon.height).toBeGreaterThan(middle);
  }
}

/** Att göra's count on the bell (D167 item 3): the suite's work items that wait under "Att agera på". */
const WAITING = 7;
const bellName = (waiting: number) => `Påminnelser, ${waiting} att agera på`;

/**
 * The shell (D130, D167 item 3): no rail and no row of Clew's pages under the header. The shared header is the top bar
 * on every page, of one height on all of them: the band with the installation's name, the one field "Sök eller fråga",
 * the reminders' bell with Att göra's count and the person, whose menu leads to Administration for a person who may open
 * it. Below the header's breakpoint the field is the search's icon, and with no header connector there is no "Meny".
 * Clew's pages are found from the field, from Start's "Mina verktyg" and by each page's trail. With a header connector
 * the band also lists the connector's places (`header.spec.ts`).
 */
for (const viewport of [desktop, narrow])
  test(`Påminnelser is the band's bell, named by Att göra's count, not a place among the places, and works by keyboard at ${viewport.width}px`, async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(viewport);
    await open(page, '/');
    const banner = page.getByRole('banner');
    const home = banner.getByRole('link', { name: SITE });
    await expect(home).toBeVisible();
    await expect(home).toHaveAttribute('href', '/');
    await expect(home.locator('button')).toHaveCount(0);
    const reminders = bell(page);
    await expect(reminders).toHaveAccessibleName(bellName(WAITING));
    // The number is drawn as the bell's badge, and the name holds it (2.5.3).
    await expect(reminders).toContainText(String(WAITING));
    await reminders.focus();
    await page.keyboard.press('Enter');
    const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
    await expect(list).toBeVisible();
    // Where the number leads, said with the number.
    await expect(list.getByRole('link', { name: `${WAITING} att agera på i Att göra`, exact: true })).toHaveAttribute(
      'href',
      '/todo',
    );
    await page.keyboard.press('Escape');
    await expect(reminders).toBeFocused();
    // The places are found from the band's field, and the reminders are not one of them.
    const dialog = await openSearch(page);
    await expect(searchHit(page, 'Kalender')).toBeVisible();
    await expect(dialog.getByRole('option', { name: /Påminnelser/ })).toHaveCount(0);
  });

test('a person with several units: the band names both of two, or the first and how many more, and the settings list every one (D135)', async ({
  page,
  api,
}) => {
  const school = { unitId: 'unit-skola', unitLabel: 'Skönsmons skola', role: 'manager' as const };
  api.assignments = [school, { unitId: 'unit-haga', unitLabel: 'Hagaskolan', role: 'manager' }];
  await page.setViewportSize(desktop);
  await open(page, '/');
  await expect(personButton(page)).toHaveAccessibleName(
    'Testa Testsson, Skönsmons skola och Hagaskolan, inställningar',
  );
  api.assignments = [...api.assignments, { unitId: 'unit-forskola', unitLabel: 'Granlo förskola', role: 'employee' }];
  await open(page, '/');
  await expect(personButton(page)).toHaveAccessibleName(
    'Testa Testsson, Skönsmons skola och 2 enheter till, inställningar',
  );
  // The settings under the band's person name every unit, where the band says how many more.
  await personButton(page).click();
  const dialog = page.getByRole('dialog', { name: 'Testa Testsson', exact: true });
  await expect(dialog).toContainText('Skönsmons skola, Hagaskolan och Granlo förskola');
  await expectNoAxeViolations(page);
  await page.keyboard.press('Escape');
  await expect(personButton(page)).toBeFocused();
});

for (const viewport of [desktop, narrow])
  test(`the person on the band is named by what it shows and opens the settings, where "Min sida" leads to their own page, at ${viewport.width}px`, async ({
    page,
    api,
  }) => {
    api.admin = true;
    await page.setViewportSize(viewport);
    await open(page, '/');
    const person = personButton(page);
    // A wide window shows the name over the unit, so both are in the name (2.5.3); a phone shows just the avatar.
    await expect(person).toHaveAccessibleName(
      viewport === narrow ? 'Testa Testsson, inställningar' : 'Testa Testsson, Skönsmons skola, inställningar',
    );
    await person.focus();
    await page.keyboard.press('Enter');
    const settings = page.getByRole('dialog', { name: 'Testa Testsson', exact: true });
    await expect(settings).toBeVisible();
    await expect(settings.getByRole('radiogroup', { name: 'Utseende' })).toBeVisible();
    await expect(settings.getByRole('button', { name: 'Logga ut', exact: true })).toBeVisible();
    // The person's own page (D126 rule 1): with no rail, this is the shell's way to it.
    await expect(settings.getByRole('link', { name: 'Min sida', exact: true })).toHaveAttribute(
      'href',
      '/people/testperson',
    );
    // Administration is in the person menu, for a person who holds a section of it (D167 item 3).
    await expect(settings.getByRole('link', { name: 'Administration', exact: true })).toHaveAttribute('href', '/admin');
    await expectProfileRow(settings);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(person).toBeFocused();
    // The whole of the person is one button: a press on the avatar at its start opens the settings too, and they
    // open directly under the person, at the person's end of the band, never over the middle of the page.
    const target = (await person.boundingBox())!;
    await person.click({ position: { x: 14, y: target.height / 2 } });
    await expect(settings).toBeVisible();
    await expect(settings).toHaveCSS('opacity', '1');
    const under = (await settings.boundingBox())!;
    expect(under.y).toBeGreaterThanOrEqual(target.y + target.height);
    expect(under.y - (target.y + target.height)).toBeLessThanOrEqual(16);
    if (viewport === desktop)
      expect(Math.abs(under.x + under.width - (target.x + target.width))).toBeLessThanOrEqual(8);
    expect((await reflowProblems(page)).filter(problem => !problem.startsWith('clipped: '))).toEqual([]);
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    // Neither the person nor Administration is a link of the band's own: both are under the person.
    const banner = page.getByRole('banner');
    await expect(banner.getByRole('link', { name: 'Testa Testsson', exact: true })).toHaveCount(0);
    await expect(banner.getByRole('link', { name: 'Administration', exact: true })).toHaveCount(0);
  });

for (const viewport of [desktop, narrow])
  test(`the settings open from the person on any page, change the appearance and close by keyboard at ${viewport.width}px`, async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(viewport);
    await open(page, '/todo');
    const settings = await openSettings(page);
    await expect(settings.getByText('Skönsmons skola', { exact: true })).toBeVisible();
    await expect(settings).toHaveCSS('opacity', '1');
    // A control in them shows the keyboard's focus in the page's colours, not the band's (2.4.7, 1.4.11): on the band
    // the ring is the band's text colour, white, which on the settings' own light ground is not seen.
    const signOut = settings.getByRole('button', { name: 'Logga ut', exact: true });
    await signOut.focus();
    const ringOnGround = await signOut.evaluate(el => {
      const channels = (colour: string) => (colour.match(/[\d.]+/g) ?? []).slice(0, 3).map(Number);
      const luminance = (colour: string) =>
        channels(colour)
          .map(v => v / 255)
          .map(v => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4))
          .reduce((sum, v, i) => sum + v * [0.2126, 0.7152, 0.0722][i]!, 0);
      const [ring, ground] = [
        luminance(getComputedStyle(el).outlineColor),
        luminance(getComputedStyle(el.closest('.astryx-popover, dialog')!).backgroundColor),
      ];
      return (Math.max(ring, ground) + 0.05) / (Math.min(ring, ground) + 0.05);
    });
    expect(ringOnGround).toBeGreaterThanOrEqual(3);
    const profile = settings.getByRole('link', { name: 'Min sida', exact: true });
    const modes = settings.getByRole('radiogroup', { name: 'Utseende' });
    const system = modes.getByRole('radio', { name: 'Samma som datorn' });
    const light = modes.getByRole('radio', { name: 'Ljust', exact: true });
    const dark = modes.getByRole('radio', { name: 'Mörkt', exact: true });
    const box = async (control: Locator) => (await control.boundingBox())!;
    const [profileBox, systemBox, lightBox, darkBox, signOutBox] = await Promise.all([
      box(profile),
      box(system),
      box(light),
      box(dark),
      box(signOut),
    ]);
    expect(profileBox.y + profileBox.height).toBeLessThanOrEqual(systemBox.y);
    expect(systemBox.y).toBeCloseTo(lightBox.y, 0);
    expect(lightBox.y).toBeCloseTo(darkBox.y, 0);
    expect(darkBox.y + darkBox.height).toBeLessThanOrEqual(signOutBox.y);
    await system.focus();
    await page.keyboard.press('ArrowRight');
    await expect(light).toBeChecked();
    await page.keyboard.press('ArrowRight');
    await expect(dark).toBeChecked();
    // Choosing does not close them, and the ways on are still there.
    await expect(signOut).toBeVisible();
    expect((await reflowProblems(page)).filter(problem => !problem.startsWith('clipped: '))).toEqual([]);
    await expectNoAxeViolations(page);
    // The radio group is one Tab stop. The next stop is the separate account action.
    await page.keyboard.press('Tab');
    await expect(signOut).toBeFocused();
    // They are not part of the address: Esc closes them where the person is, and the focus is back on the person.
    await page.keyboard.press('Escape');
    await expect(settings).not.toBeVisible();
    await expect(page).toHaveURL('/todo');
    await expect(personButton(page)).toBeFocused();
  });

for (const viewport of [desktop, narrow])
  test(`the band’s person leads to their own page, which has no second way to the settings, at ${viewport.width}px`, async ({
    page,
    api: _,
  }) => {
    // The reader's own page, as the server answers it (relation `self`), with nothing about them from a source.
    await page.route(
      url => url.pathname === `/api/entities/person/${user.id}`,
      route =>
        route.fulfill({
          json: {
            entity: { kind: 'person', key: user.id, sourceKey: 'testa', name: user.name, id: user.id },
            relation: 'self',
            actions: [],
            sections: [],
            cards: [],
          },
        }),
    );
    await page.setViewportSize(viewport);
    await open(page, '/');
    // The band's person leads to the person's own page (D126 rule 10).
    const fromBand = await openSettings(page);
    await fromBand.getByRole('link', { name: 'Min sida', exact: true }).click();
    await expect(page).toHaveURL(`/people/${user.id}`);
    await expect(fromBand).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: user.name })).toBeVisible();
    // The settings have one way in, the person on the band, which stands on this page as on every other (D39,
    // amended 2026-11-23): the page has no "Inställningar" of its own, and its buttons are drawn in full at 320 px.
    const main = page.getByRole('main');
    await expect(main.getByText('Inställningar', { exact: true })).toHaveCount(0);
    expect((await reflowProblems(page)).filter(problem => !problem.startsWith('clipped: '))).toEqual([]);
    await expectNoAxeViolations(page);
    const settings = await openSettings(page);
    await expect(settings.getByRole('radiogroup', { name: 'Utseende' })).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(page).toHaveURL(`/people/${user.id}`);
    await expect(personButton(page)).toBeFocused();
  });

test('the phone bar holds the name, the search, the bell and the person, no "Meny" without a header connector, and the search lists every page', async ({
  page,
  api: _,
}) => {
  await page.setViewportSize(narrow);
  await open(page, '/');
  const banner = page.getByRole('banner');
  await expect(banner.getByRole('link', { name: SITE })).toBeVisible();
  const search = searchButton(page);
  await expect(search).toHaveRole('button');
  await expect(bell(page)).toBeVisible();
  await expect(personButton(page)).toBeVisible();
  // No row of pages and, with no header connector to list places, no "Meny" and no drawer (D167 item 3).
  await expect(page.getByRole('navigation', { name: 'Mina sidor', exact: true })).toHaveCount(0);
  await expect(banner.getByRole('button', { name: 'Meny', exact: true })).toHaveCount(0);
  expect(await reflowProblems(page, banner)).toEqual([]);
  // One row at 320 px: the name and the three marks stand on one line, no mark under the name.
  const row = await Promise.all(
    [banner.getByRole('link', { name: SITE }), search, bell(page), personButton(page)].map(
      async control => (await control.boundingBox())!,
    ),
  );
  const [name, ...marks] = row;
  for (const mark of marks) expect(mark.y).toBeLessThan(name!.y + name!.height);
  // The marks are one height on one line; the bell is as wide as Att göra's count makes it.
  expect(new Set(marks.map(mark => Math.round(mark.y))).size).toBe(1);
  expect(new Set(marks.map(mark => Math.round(mark.height))).size).toBe(1);
  expect(Math.max(...row.map(box => box.x + box.width))).toBeLessThanOrEqual(narrow.width);
  // The search's icon opens the palette, which lists every page of Clew's in order; a manager has Personal and Läget.
  await search.focus();
  await page.keyboard.press('Enter');
  const dialog = palette(page);
  await expect(dialog.getByRole('combobox')).toBeFocused();
  await expect(dialog.getByRole('group', { name: 'Sidor' }).getByRole('option')).toHaveText([
    /^Start/,
    /^Att göra/,
    /^Kalender/,
    /^Personal/,
    /^Läget/,
    /^Organisation/,
    /^Samtal/,
  ]);
  await expectNoAxeViolations(page);
  expect(await reflowProblems(page, dialog)).toEqual([]);
  // Esc closes it and gives the focus back to the icon (2.4.3).
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(search).toBeFocused();
  // A page chosen opens, and the palette is gone.
  await search.click();
  await searchHit(page, 'Kalender').click();
  await expect(page).toHaveURL('/calendar');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1, name: 'Vecka' })).toBeVisible();
});

test('a reminder opens its work item in Att göra’s reading pane, with the focus on it', async ({ page, api }) => {
  api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, remindedAt: NOW } : t));
  await open(page, '/todo?area=budget');
  await page.getByRole('button', { name: bellName(WAITING), exact: true }).click();
  const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
  await expect(list).toBeVisible();
  await expectNoAxeViolations(page);
  await list.getByRole('link', { name: /Ledighetsansökan/ }).click();
  // On Att göra the card is the work item in the pane (D112), with the queue's own address kept around it.
  await expect(page).toHaveURL('/todo?area=budget&item=ledighet');
  await expect(list).not.toBeVisible();
  const pane = page.getByRole('complementary', { name: 'Valt ärende' });
  await expect(
    pane.getByRole('article', { name: 'Ärende: Ledighetsansökan från Johan Byström', exact: true }),
  ).toBeVisible();
  await expect.poll(() => pane.evaluate(el => el.contains(document.activeElement))).toBe(true);
  api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, state: 'handled' } : t));
  await page.reload();
  await expect(
    page
      .getByRole('complementary', { name: 'Valt ärende' })
      .getByRole('article', { name: 'Ärende: Ledighetsansökan från Johan Byström', exact: true }),
  ).toBeVisible();
  // Handled, it is no longer among what waits for the person, and the bell counts one fewer.
  await expect(page.getByRole('button', { name: bellName(WAITING - 1), exact: true })).toBeAttached();
});

for (const [source, heading] of [['/calendar', 'Vecka']] as const)
  test(`a reminder from ${source} opens its work item's page, with ${source} as the way back`, async ({
    page,
    api,
  }) => {
    api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, remindedAt: NOW } : t));
    await open(page, source);
    const reminders = page.getByRole('button', { name: bellName(WAITING), exact: true });
    await reminders.click();
    const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
    await expect(list).toBeVisible();
    await expectNoAxeViolations(page);
    await list.getByRole('link', { name: /Ledighetsansökan/ }).click();
    // The work item's own page, with the page the person was on as the way back (D126 rules 1 and 3): nothing over it.
    await expect(page).toHaveURL(`/items/ledighet?from=${encodeURIComponent(source)}`);
    await expect(list).not.toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /^Ledighetsansökan från Johan Byström/ })).toBeVisible();
    await expect(page.getByRole('dialog', { name: 'Ärende', exact: true })).toHaveCount(0);
    // A handled card neither waits for the person nor is an outstanding reminder; the address still shows the item as
    // it is now.
    api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, state: 'handled' } : t));
    await page.reload();
    await expect(page.getByRole('heading', { level: 1, name: /^Ledighetsansökan från Johan Byström/ })).toBeVisible();
    await expect(page.getByRole('button', { name: bellName(WAITING - 1), exact: true })).toBeAttached();
    await page.goBack();
    await expect(page.getByRole('heading', { level: 1, name: heading })).toBeAttached();
  });

test('an empty list of reminders says what will appear, leads to the overview and restores focus on Escape', async ({
  page,
  api,
}) => {
  // Nothing waits for the person at all: the bell's number is nought and draws no badge.
  api.threads = [];
  await page.setViewportSize(narrow);
  await open(page, '/todo?area=personal');
  const reminders = bell(page);
  await expect(reminders).toHaveAccessibleName(bellName(0));
  await expect(reminders).toHaveText('');
  await reminders.click();
  const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
  await expect(list.getByText('Inga aktuella påminnelser')).toBeVisible();
  expect(await reflowProblems(page, list)).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(reminders).toBeFocused();
  await reminders.click();
  await list.getByRole('link', { name: 'Öppna Att göra', exact: true }).click();
  await expect(page).toHaveURL('/todo');
  await expect(list).not.toBeVisible();
});

test('the reminders open under the bell at the desktop and the count is part of the bell', async ({ page, api }) => {
  api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, remindedAt: NOW } : t));
  await page.setViewportSize(desktop);
  await open(page, '/calendar');
  const reminders = page.getByRole('button', { name: bellName(WAITING), exact: true });
  await expect(reminders).toContainText(String(WAITING));
  await reminders.click();
  const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
  await expect(list.and(page.locator('.astryx-popover'))).toBeVisible();
  const trigger = (await reminders.boundingBox())!;
  const surface = (await list.boundingBox())!;
  // Under the bell, never over it, and inside the window.
  expect(surface.y).toBeGreaterThanOrEqual(trigger.y + trigger.height - 1);
  expect(surface.x).toBeGreaterThanOrEqual(0);
  expect(surface.x + surface.width).toBeLessThanOrEqual(desktop.width);
  expect(surface.height).toBeLessThan(desktop.height / 2);
  expect(surface.width).toBeLessThanOrEqual(380);
  await expect(list.getByRole('link', { name: /Ledighetsansökan/ })).toBeVisible();
  await page.mouse.click(desktop.width - 40, desktop.height - 40);
  await expect(list).not.toBeVisible();
});

test.describe('on a touch phone', () => {
  test.use({ hasTouch: true, isMobile: true, viewport: narrow });
  test('the reminders rise as a sheet with the same content', async ({ page, api }) => {
    api.threads = api.threads.map(t => (t.id === 'ledighet' ? { ...t, remindedAt: NOW } : t));
    await open(page, '/calendar');
    await bell(page).click();
    const sheet = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
    await expect(sheet).toBeVisible();
    await expect(sheet.and(page.locator('dialog'))).toBeVisible();
    // A finger has a button that closes it, not only the grab bar.
    await expect(sheet.getByRole('button', { name: 'Stäng', exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    expect(await reflowProblems(page, sheet)).toEqual([]);
    await sheet.getByRole('link', { name: /Ledighetsansökan/ }).click();
    // The work item's page, as from a wide screen (D126 rule 1), and it reflows at 320 px.
    await expect(page).toHaveURL('/items/ledighet?from=%2Fcalendar');
    await expect(sheet).not.toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: /^Ledighetsansökan från Johan Byström/ })).toBeVisible();
    expect(await reflowProblems(page, page.getByRole('main'))).toEqual([]);
  });

  test('the account sheet puts its close beside the name and ends with sign-out', async ({ page, api }) => {
    api.hasPhoto = true;
    await page.route('**/api/people/testperson/photo', route =>
      route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') }),
    );
    await open(page, '/calendar');
    const account = personButton(page);
    const portrait = account.locator('img[src="/api/people/testperson/photo"]');
    await expect(portrait).toBeVisible();
    await expect(portrait).toHaveCSS('width', '20px');
    await account.tap();
    const settings = page.getByRole('dialog', { name: 'Testa Testsson', exact: true });
    const close = settings.getByRole('button', { name: 'Stäng kontomenyn', exact: true });
    await expect(settings.and(page.locator('dialog'))).toBeVisible();
    await expect(settings.getByRole('radiogroup', { name: 'Utseende' })).toBeVisible();
    await expectProfileRow(settings);
    // Wait until the sheet is stationary before comparing the close target with the name.
    await close.tap({ trial: true });
    const cross = (await close.boundingBox())!;
    const name = (await settings.getByRole('heading', { name: 'Testa Testsson' }).boundingBox())!;
    expect(cross.width).toBeGreaterThanOrEqual(44);
    expect(cross.height).toBeGreaterThanOrEqual(44);
    expect(cross.x).toBeGreaterThanOrEqual(name.x + name.width);
    expect(cross.y).toBeLessThan(name.y + name.height / 2);
    expect(cross.y + cross.height).toBeGreaterThan(name.y + name.height / 2);
    const profile = (await settings.getByRole('link', { name: 'Min sida' }).boundingBox())!;
    const logout = (await settings.getByRole('button', { name: 'Logga ut' }).boundingBox())!;
    for (const row of [profile, logout]) {
      expect(row.width).toBeGreaterThan(narrow.width - 48);
      expect(Math.round(row.height)).toBeGreaterThanOrEqual(44);
    }
    expect(profile.y).toBeLessThan(logout.y);
    expect(narrow.height - (logout.y + logout.height)).toBeLessThan(44);
    await expectNoAxeViolations(page);
    expect(await reflowProblems(page, settings)).toEqual([]);
    await close.tap();
    await expect(settings).toBeHidden();
    await expect(personButton(page)).toBeFocused();
  });

  test('the account sheet holds "Visa som" first for a person with two assignments: a finger chooses by the unit’s name, the sheet stays, and it reflows (D167 item 6)', async ({
    page,
    api,
  }) => {
    api.assignments = [
      { unitId: user.unitId, unitLabel: user.unitLabel, role: 'manager' },
      { unitId: 'unit-haga', unitLabel: 'Hagaskolan', role: 'employee' },
    ];
    await open(page, '/calendar');
    const settings = await openSettings(page);
    const group = settings.getByRole('radiogroup', { name: 'Visa som' });
    await expect(group).toBeVisible();
    // The unit she leads and acts as is chosen until she chooses; each row names the unit with the role under it.
    await expect(group.getByRole('radio', { name: user.unitLabel })).toBeChecked();
    await expect(group).toContainText('Chef');
    await expect(group).toContainText('Medarbetare');
    // First in the sheet, before "Min sida".
    const first = (await group.boundingBox())!;
    expect(first.y).toBeLessThan((await settings.getByRole('link', { name: 'Min sida' }).boundingBox())!.y);
    await settings.getByText('Hagaskolan', { exact: true }).tap();
    await expect(group.getByRole('radio', { name: 'Hagaskolan' })).toBeChecked();
    await expect(settings).toBeVisible();
    expect(await reflowProblems(page, settings)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('a backdrop tap, Escape and a downward swipe dismiss the account sheet', async ({ page, api: _ }) => {
    await open(page, '/calendar');
    const settings = await openSettings(page);
    const close = settings.getByRole('button', { name: 'Stäng kontomenyn' });
    await close.tap({ trial: true });
    await page.touchscreen.tap(8, 8);
    await expect(settings).toBeHidden();
    await expect(personButton(page)).toBeFocused();

    await openSettings(page);
    await close.focus();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(personButton(page)).toBeFocused();

    await openSettings(page);
    await close.tap({ trial: true });
    const title = (await settings.getByRole('heading', { name: 'Testa Testsson' }).boundingBox())!;
    const x = title.x + title.width / 2;
    const y = title.y + title.height / 2;
    const session = await page.context().newCDPSession(page);
    try {
      await session.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      for (const distance of [24, 72, 144]) {
        await session.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: y + distance }] });
      }
      await session.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    } finally {
      await session.detach();
    }
    await expect(settings).toBeHidden();
    await expect(personButton(page)).toBeFocused();
  });
});

test('a failed reminder read is explicit and can be retried', async ({ page, api: _ }) => {
  await page.route('**/api/threads', route => route.fulfill({ status: 503, json: { error: FAILED } }));
  await page.goto('/calendar');
  await page.getByRole('button', { name: 'Påminnelser – kunde inte uppdateras', exact: true }).click();
  const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
  await expect(list.getByText(FAILED, { exact: true })).toBeVisible();
  await page.unroute('**/api/threads');
  await list.getByRole('button', { name: 'Försök igen', exact: true }).click();
  await expect(list.getByText('Inga aktuella påminnelser')).toBeVisible();
});

test('a failed refresh keeps the visible count in the bell’s accessible name', async ({ page, api }) => {
  api.threads = api.threads.map(t => (t.id === 'ledighet' || t.id === 'fakturor' ? { ...t, remindedAt: NOW } : t));
  await open(page, '/calendar');
  const reminders = bell(page);
  await expect(reminders).toHaveAccessibleName(bellName(WAITING));
  await page.route('**/api/threads', route => route.fulfill({ status: 503, json: { error: FAILED } }));
  // Opening the queue after the cached read is stale refreshes it in the same session: moved to in the app, from the
  // band's field (D167 item 3).
  await page.clock.setFixedTime(new Date(Date.parse(NOW) + 60_000));
  await goTo(page, 'Att göra');
  await expect(page).toHaveURL('/todo');
  await expect(reminders).toHaveAccessibleName(`${bellName(WAITING)} – kunde inte uppdateras`);
  await expect(reminders).toContainText(String(WAITING));
  await reminders.click();
  const list = page.getByRole('dialog', { name: 'Påminnelser', exact: true });
  await expect(list.getByText(FAILED)).toBeVisible();
  await expect(list.getByRole('list', { name: 'Aktuella påminnelser' }).getByRole('link')).toHaveCount(2);
});

test('a blocked browser preference stays usable without claiming it was saved', async ({ page, api: _ }) => {
  await page.addInitScript(() => {
    Object.defineProperty(window, 'localStorage', {
      get() {
        throw new DOMException('Blocked', 'SecurityError');
      },
    });
  });
  await open(page, '/');
  await openSettings(page);
  await page.getByRole('radio', { name: 'Mörkt', exact: true }).check();
  await expect(page.getByRole('dialog').getByText(/Webbläsaren tillåter inte att valet sparas/)).toBeVisible();
  await expect(page.getByRole('radio', { name: 'Mörkt', exact: true })).toBeChecked();
});

test('logout reports failure in Clew’s words, then ends the session after a successful retry', async ({
  page,
  api,
}) => {
  const FAILED_LOGOUT = 'Utloggningen kunde inte bekräftas. Försök igen.';
  const notices = page.getByRole('region', { name: 'Aviseringar' });
  await open(page, '/');
  const account = personButton(page);
  await expect(account).toBeVisible();
  // A dropped connection and a refused reply alike are said in Swedish, never in the browser's or the code's English
  // ("Failed to fetch", "The sign-out was not confirmed."), which the toast said before WA-L12.
  for (const [attempt, fail] of (['a dropped connection', 'a 503'] as const).entries()) {
    await page.unroute('**/api/auth/logout');
    await page.route('**/api/auth/logout', route =>
      fail === 'a 503' ? route.fulfill({ status: 503 }) : route.abort('failed'),
    );
    // The settings close with each attempt; each one opens them again from the person.
    await openSettings(page);
    await page.getByRole('button', { name: 'Logga ut', exact: true }).click();
    await expect(notices.getByText(FAILED_LOGOUT)).toHaveCount(attempt + 1);
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining(FAILED_LOGOUT));
    await expect(notices.getByText(/fetch|sign-out|confirmed/i)).toHaveCount(0);
    expect(await announcements(page)).not.toContainEqual(expect.stringMatching(/fetch|sign-out|confirmed/i));
    await expect(account).toBeVisible();
  }
  await openSettings(page);
  await page.unroute('**/api/auth/logout');
  await page.route('**/api/auth/logout', route => {
    expect(route.request().headers()['x-csrf-token']).toBe('test');
    api.signedIn = false;
    return route.fulfill({ json: { url: '/' } });
  });
  await page.getByRole('button', { name: 'Logga ut', exact: true }).click();
  await expect(page.getByRole('link', { name: 'Logga in', exact: true })).toBeVisible();
  await expect(account).toHaveCount(0);
});

/**
 * Nothing opens over a page (D126 rule 3): an address from before that opened a work item over a page (a saved link, a
 * toast in an older tab) leads to the item's own page, with the page it lay over as the way back, in its place in the
 * history; on Att göra it is the item in the reading pane.
 */
test.describe('an address that opened a thing over a page', () => {
  test.use({ viewport: desktop });
  test('leads to the thing’s own page, with the page as the way back', async ({ page, api: _ }) => {
    await open(page, '/calendar?card=omtanke');
    await expect(page).toHaveURL('/items/omtanke?from=%2Fcalendar');
    await expect(page.getByRole('heading', { level: 1, name: /^Omtankesamtal med Anna Lindqvist/ })).toBeVisible();
    await expect(page.getByRole('link', { name: 'Kalender', exact: true }).first()).toHaveAttribute(
      'href',
      '/calendar',
    );
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await open(page, '/todo?card=fakturor');
    await expect(page).toHaveURL('/todo?item=fakturor');
    await expect(page.getByRole('complementary', { name: 'Valt ärende' }).locator('#card-fakturor')).toBeVisible();
  });
});

/**
 * The band in place of the row under it (D167 item 3): the site's name, the one field "Sök eller fråga", the bell and
 * the person, in that order for the keyboard, and no row of Clew's pages and nothing marked as the page in the header.
 * A page says where it is in its own trail, Start first. The field opens Astryx's command palette over the page, which
 * finds every place and what the person works on (`search.spec.ts`).
 */
test.describe('the band in place of the pages’ row', () => {
  test.use({ viewport: desktop });

  test('the keyboard meets the name, the field, the bell and the person in turn, nothing in the header marks the page, and a page chosen opens with its trail', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const banner = page.getByRole('banner');
    const order = [banner.getByRole('link', { name: SITE }), searchButton(page), bell(page), personButton(page)];
    for (const control of order) await expect(control).toBeVisible();
    await order[0]!.focus();
    for (const next of order.slice(1)) {
      await page.keyboard.press('Tab');
      await expect(next).toBeFocused();
    }
    // No row of Clew's pages (D167 item 3), so nothing in the header says which page is open.
    await expect(page.getByRole('navigation', { name: 'Mina sidor', exact: true })).toHaveCount(0);
    await expect(banner.locator('[aria-current="page"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
    // A page chosen from the field opens in the app and says where it is, Start first.
    await goTo(page, 'Samtal');
    await expect(page).toHaveURL('/conversations');
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Samtal');
    await expect(banner.locator('[aria-current="page"]')).toHaveCount(0);
  });

  test('the band’s controls are all drawn and nothing is cut at the narrowest wide window (1.4.10)', async ({
    page,
    api: _,
  }) => {
    // Above the header's breakpoint and as narrow as the field is ever drawn: the field narrows, and what does not fit
    // beside it wraps rather than scroll sideways or be cut.
    await page.setViewportSize({ width: 768, height: 800 });
    await open(page, '/');
    const banner = page.getByRole('banner');
    await expect(searchButton(page)).toHaveRole('combobox');
    for (const control of [
      banner.getByRole('link', { name: SITE }),
      searchButton(page),
      bell(page),
      personButton(page),
    ])
      await expect(control).toBeInViewport({ ratio: 1 });
    expect(await reflowProblems(page, banner)).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(768);
  });

  test('the field opens the palette over the page by keyboard, its own field takes the focus, and a pick opens what was found', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    await searchButton(page).focus();
    await page.keyboard.press('Enter');
    const dialog = palette(page);
    const field = dialog.getByRole('combobox', { name: 'Sök eller fråga', exact: true });
    await expect(field).toBeFocused();
    await expectNoAxeViolations(page);
    await field.fill('fakturor');
    await dialog.getByRole('option', { name: /Attestera 3 fakturor/ }).click();
    // Picked on Start, the work item opens on its own page with Start as the way back (D126 rule 1).
    await expect(page).toHaveURL('/items/fakturor?from=%2F');
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { level: 1, name: /^Attestera 3 fakturor/ })).toBeVisible();
  });

  for (const viewport of [desktop, narrow])
    test(`Esc closes the palette and gives the focus back to the field, or the phone's icon, at ${viewport.width}px`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await open(page, '/');
      const field = searchButton(page);
      await field.click();
      const dialog = palette(page);
      await expect(dialog).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(field).toBeFocused();
    });
});

/**
 * The assistant's door (D167 item 5, D138 as amended): "Fråga om sidan" at the end of the title's line, drawn only on a
 * page with a subject while a model is configured, or the page's own words for it ("Fråga om listan" on Samtal). It
 * opens the assistant's pane about the page (`ask-pane.spec.ts`), on a phone the conversation's page; on a phone it is
 * the mark alone, named by the same words. A page with no subject (Start, Administration, Ny fråga, a conversation) has
 * no door: a new question is asked from the band's field on every page, and on Start from its line. The floating "Fråga
 * AI" that stood over Hem is gone, and nothing stands over a page.
 */
test.describe('the way to the assistant', () => {
  /** The door on a page's title line (D167 item 5). */
  const door = (page: Page) => page.getByRole('button', { name: 'Fråga om sidan', exact: true });
  /** What used to float over Hem's corner (D138), on any page. */
  const floating = (page: Page) =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('a, button')]
        .filter(el => /^Fråga/.test((el.getAttribute('aria-label') ?? el.textContent ?? '').trim()))
        .filter(el => {
          for (let node: HTMLElement | null = el; node; node = node.parentElement)
            if (getComputedStyle(node).position === 'fixed') return true;
          return false;
        })
        .map(el => (el.getAttribute('aria-label') ?? el.textContent ?? '').trim()),
    );

  for (const viewport of [desktop, narrow])
    test(`Start has no door and nothing of the assistant's stands over it, its line being the way to ask, at ${viewport.width}px`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await open(page, '/');
      await expect(hemLine(page)).toBeInViewport();
      await expect(door(page)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Fråga AI', exact: true })).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Fråga AI: gå till frågefältet', exact: true })).toHaveCount(0);
      // Not at the top and not at the end of the page.
      expect(await floating(page)).toEqual([]);
      await page.evaluate(() => {
        for (const el of document.querySelectorAll('*'))
          if (el.scrollHeight > el.clientHeight) el.scrollTop = el.scrollHeight;
      });
      expect(await floating(page)).toEqual([]);
    });

  for (const viewport of [desktop, narrow])
    test(`on a page with a subject "Fråga om sidan" opens the assistant’s pane, or on a phone the conversation’s page, by keyboard, at ${viewport.width}px`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await open(page, '/todo');
      // A button, not a link: the page stays and the pane opens beside it (D138 item 3).
      const button = door(page);
      await expect(button).toBeInViewport({ ratio: 1 });
      await expect(page.getByRole('link', { name: 'Fråga om sidan', exact: true })).toHaveCount(0);
      // On a phone the mark alone, named by the words it no longer draws.
      await expect(button).toHaveText(viewport === narrow ? '' : 'Fråga om sidan');
      // On the page, by its title, and not floating over it: above the page's content, in the header.
      expect(await floating(page)).toEqual([]);
      const [title, at] = await Promise.all([
        page.getByRole('heading', { level: 1, name: 'Att göra' }).boundingBox(),
        button.boundingBox(),
      ]);
      if (viewport === desktop) {
        expect(at!.x).toBeGreaterThan(title!.x + title!.width);
        expect(at!.y).toBeLessThan(title!.y + title!.height);
      } else expect(at!.y).toBeGreaterThanOrEqual(title!.y);
      await expectNoAxeViolations(page);
      await button.focus();
      await page.keyboard.press('Enter');
      if (viewport === desktop) {
        await expect(page).toHaveURL('/todo?ask=1');
        // The pane itself is still the assistant's, "Fråga AI".
        const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
        await expect(pane.getByRole('textbox', { name: 'Fråga om ärendena' })).toBeFocused();
        // The box is on the page now, so the door is not drawn (item 5); closing the pane gives it the focus back.
        await expect(door(page)).toHaveCount(0);
        await page.keyboard.press('Escape');
        await expect(pane).toHaveCount(0);
        await expect(door(page)).toBeFocused();
        return;
      }
      // A phone has no pane (item 11): the conversation's page, which has its own box, so no door there.
      await expect(page).toHaveURL(/\/conversations\/new/);
      await expect(page.getByRole('combobox', { name: 'Vad vill du göra' })).toBeVisible();
      await expect(door(page)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Fråga AI', exact: true })).toHaveCount(0);
    });

  test('a page with no subject has no door, nor a page with one while no model is configured; the band’s field is there on all of them', async ({
    page,
    api,
  }) => {
    api.admin = true;
    for (const path of ['/admin', '/conversations/new']) {
      await open(page, path);
      await expect(page.getByRole('heading', { level: 1 }).first()).toBeVisible();
      await expect(door(page)).toHaveCount(0);
      await expect(page.getByRole('link', { name: 'Fråga AI', exact: true })).toHaveCount(0);
      expect(await floating(page)).toEqual([]);
      await expect(searchButton(page)).toBeVisible();
    }
    // Without a model the pane is never drawn (D8), so a page with a subject has no door either.
    api.modelChoices = 0;
    await open(page, '/todo');
    await expect(page.getByRole('heading', { level: 1, name: 'Att göra' })).toBeVisible();
    await expect(door(page)).toHaveCount(0);
    await expect(searchButton(page)).toBeVisible();
  });

  test('the conversation register offers a question about the list, and Start shows one way to ask while its field is visible', async ({
    page,
    api,
  }) => {
    await open(page, '/conversations');
    // The page's own words for its door (D167 item 5).
    await expect(page.getByRole('button', { name: 'Fråga om listan', exact: true })).toBeInViewport({ ratio: 1 });
    await expect(door(page)).toHaveCount(0);
    await goTo(page, 'Start');
    await expect(page).toHaveURL('/');
    const line = hemLine(page);
    const release = api.holdAnswer();
    await line.fill('Vem är på plats?');
    await line.press('Enter');
    // The answer stands under the line (D138 item 9): the address is Start's, and no door or corner is drawn.
    await expect(page.getByRole('heading', { level: 2, name: 'Vem är på plats?' })).toBeVisible();
    await expect(page).toHaveURL('/');
    await line.scrollIntoViewIfNeeded();
    await expect(door(page)).toHaveCount(0);
    expect(await floating(page)).toEqual([]);
    release();
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    await expect(page).toHaveURL('/');
    await line.scrollIntoViewIfNeeded();
    await expect(door(page)).toHaveCount(0);
    expect(await floating(page)).toEqual([]);
  });

  for (const viewport of [desktop, narrow])
    test(`no focus stop of Start lies entirely under anything that stands over the page at ${viewport.width}px (2.4.11)`, async ({
      page,
      api: _,
    }) => {
      await page.setViewportSize(viewport);
      await open(page, '/');
      const { hidden } = await hiddenFocusStops(page);
      expect(hidden).toEqual([]);
    });
});

/**
 * Administration in the person menu (D167 item 3, D126 rule 7): one link, to the administration, drawn for a person who
 * holds any of its sections (D85), Kompetens counting only while the module is switched on (D108 item 13). The palette
 * of the band's field lists each section the person may open, under "Administration"; the administration lists them
 * itself (`admin.spec.ts`).
 */
test.describe('Administration in the person menu and the palette, by what the person may open', () => {
  test.use({ viewport: desktop });
  /** The person menu's link to the administration, read with the menu open and the menu closed again. */
  async function menuLink(page: Page) {
    const settings = await openSettings(page);
    const links = await settings
      .getByRole('link', { name: 'Administration', exact: true })
      .evaluateAll(found => found.map(link => link.getAttribute('href')));
    const sections = await settings.getByRole('link', { name: 'Modeller', exact: true }).count();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    return { links, sections };
  }
  /** The administration's pages the palette lists before anything is typed. */
  async function paletteSections(page: Page) {
    const dialog = await openSearch(page);
    const group = dialog.getByRole('group', { name: 'Administration', exact: true });
    const names = (await group.count()) ? await group.getByRole('option').allInnerTexts() : [];
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    return names.map(name => name.split('\n')[0]!.trim());
  }

  test('every capability: one link to the administration in the person menu, its sections in the palette, and the trail on its pages', async ({
    page,
    api,
  }) => {
    api.admin = true;
    await open(page, '/');
    // One link, and the sections are not the person menu's: the administration and the palette list them.
    expect(await menuLink(page)).toEqual({ links: ['/admin'], sections: 0 });
    const sections = await paletteSections(page);
    expect(sections).toEqual(expect.arrayContaining(['Anslutna system', 'Modeller', 'Användare', 'Utseende']));
    // Nothing in the header marks the administration; its pages say where they are in their trail.
    await goTo(page, 'Anslutna system');
    await expect(page).toHaveURL('/admin/connectors');
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Anslutna system');
  });

  test('only admin.appearance: the link is there, and the palette lists Utseende alone', async ({ page, api }) => {
    api.admin = true;
    api.capabilities = ['admin.appearance'];
    await open(page, '/');
    expect((await menuLink(page)).links).toEqual(['/admin']);
    expect(await paletteSections(page)).toEqual(['Utseende']);
    await openSettings(page);
    await expectNoAxeViolations(page);
  });

  test('only admin.competence while the module is off: no Administration at all', async ({ page, api }) => {
    api.admin = true;
    api.capabilities = ['admin.competence'];
    await open(page, '/');
    expect((await menuLink(page)).links).toEqual([]);
    expect(await paletteSections(page)).toEqual([]);
  });
});
