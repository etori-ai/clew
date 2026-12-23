import type { Page } from '@playwright/test';
import { EntrancesAdminMock } from './entrances-admin';
import {
  SITE,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  openNav,
  openTools,
  pagesNav,
  phone,
  reflowProblems,
  test,
  type MockApi,
} from './support';
import { EntranceMock, MANAGERS_PATH, NOT_READ_ROWS, managersEntrance, readsRow } from './entrances';

/**
 * Ingångar (the product owner, 2026-12-05): every published entrance, for everyone signed in, at `/entrances`. Those the
 * person reads or keeps lead to their page; those they may not are named, reached by Tab, say why, and cannot be opened.
 * "Ny ingång" for whoever makes, "Hantera ingångar" for whoever keeps one; nothing published, the loading shape and a
 * failed read; the ways there: "Alla ingångar" under Verktyg and in the phone's Meny, an entrance's trail, and Start's
 * empty "Mina verktyg". Axe on each, and reflow at 320 px.
 */
const OVERVIEW = '/entrances';
const main = (page: Page) => page.getByRole('main');
const NO_ACCESS = 'Du har inte tillgång till den här ingången.';
/** A card that cannot be opened: no target, a group named by the entrance, with why in it. */
const shut = (page: Page, name: string) => main(page).getByRole('group', { name, exact: true });
/** The person reads the managers' entrance; two others are published that they do not read, one given first. */
const reader = (api: MockApi) => {
  const entrances = (api.entrances = new EntranceMock());
  entrances.overview = [NOT_READ_ROWS[0]!, readsRow(managersEntrance()), NOT_READ_ROWS[1]!];
  return entrances;
};
/** Keeps an entrance as its editor, which the session says. */
const keeper = (api: MockApi) => {
  api.entrancesAdmin = new EntrancesAdminMock();
  api.entrancesAdmin.keeps = ['communication'];
};

test.describe('Ingångar', () => {
  test.use({ viewport: desktop });

  test('a reader: the entrances they read first and lead to their page, then those they may not, named with why, reached by Tab and not opened by Enter', async ({
    page,
    api,
  }) => {
    reader(api);
    await open(page, OVERVIEW);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(page).toHaveTitle(`Ingångar · ${SITE}`);
    await expect(main(page).getByText('3 ingångar', { exact: true })).toBeVisible();
    // Readable first, then those that cannot be opened, each in the order the server gave.
    const names = await main(page)
      .locator('a[aria-label], [role="group"][aria-label]')
      .evaluateAll(els => els.map(el => el.getAttribute('aria-label')));
    expect(names).toEqual(['Chef', 'Kommunikation', 'Skolsköterskor']);
    const chef = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(chef).toHaveAttribute('href', MANAGERS_PATH);
    await expect(
      main(page).getByText('Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.'),
    ).toBeVisible();
    // One that cannot be opened is named as a group and says why in words, in the card; it is no target and no link.
    const kommunikation = shut(page, 'Kommunikation');
    await expect(kommunikation.getByText(NO_ACCESS)).toBeVisible();
    await expect(kommunikation.getByText('För alla som kommunicerar i tjänsten.')).toBeVisible();
    await expect(kommunikation.locator('a, button')).toHaveCount(0);
    await expect(main(page).getByText(NO_ACCESS)).toHaveCount(2);
    // Nothing for a reader to make or keep.
    await expect(main(page).getByRole('link', { name: 'Ny ingång' })).toHaveCount(0);
    await expect(main(page).getByRole('link', { name: 'Hantera ingångar' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // The keyboard: from the card that leads in, Tab leaves the cards, since one that cannot be opened has nothing to
    // press; Enter on it is never possible.
    await chef.focus();
    await page.keyboard.press('Tab');
    await expect(main(page).locator(':focus')).toHaveCount(0);
    // The card that leads in does.
    await chef.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(MANAGERS_PATH);
    await expect(page.getByRole('heading', { level: 1, name: 'Chef', exact: true })).toBeVisible();
  });

  test('a keeper outside its audience: the entrance leads in and says it is theirs to keep, and Hantera ingångar leads to Administration', async ({
    page,
    api,
  }) => {
    keeper(api);
    const entrances = (api.entrances = new EntranceMock());
    entrances.overview = [
      readsRow(managersEntrance()),
      { name: 'Kommunikation', line: 'För alla som kommunicerar i tjänsten.', access: 'keeps', slug: 'kommunikation' },
    ];
    await open(page, OVERVIEW);
    const kept = main(page).getByRole('link', { name: 'Kommunikation', exact: true });
    await expect(kept).toHaveAttribute('href', '/entrances/kommunikation');
    await expect(main(page).getByText('Du håller den här ingången.')).toHaveCount(1);
    await expect(main(page).getByRole('link', { name: 'Hantera ingångar' })).toHaveAttribute(
      'href',
      '/admin/entrances',
    );
    await expect(main(page).getByRole('link', { name: 'Ny ingång' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a person outside every entrance: every one named, none to open, each saying why', async ({ page, api }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.readings = {};
    entrances.overview = NOT_READ_ROWS;
    await open(page, OVERVIEW);
    await expect(shut(page, 'Kommunikation')).toBeVisible();
    await expect(shut(page, 'Skolsköterskor')).toBeVisible();
    await expect(main(page).locator('a[href^="/entrances/"]')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('someone who makes entrances: Ny ingång on the title’s line, and Hantera ingångar beside it', async ({
    page,
    api,
  }) => {
    api.admin = true;
    api.capabilities = [...api.capabilities, 'admin.entrances'];
    api.entrancesAdmin = new EntrancesAdminMock();
    const entrances = reader(api);
    entrances.makes = true;
    await open(page, OVERVIEW);
    const make = main(page).getByRole('link', { name: 'Ny ingång' });
    await expect(make).toHaveAttribute('href', '/admin/entrances/new');
    await expect(main(page).getByRole('link', { name: 'Hantera ingångar' })).toHaveAttribute(
      'href',
      '/admin/entrances',
    );
    // On the title's line, after it.
    const [title, button] = [
      (await page.getByRole('heading', { level: 1, name: 'Ingångar' }).boundingBox())!,
      (await make.boundingBox())!,
    ];
    expect(button.x).toBeGreaterThan(title.x + title.width);
    await expectNoAxeViolations(page);
  });

  test('nothing published: one line, and for someone who makes, the way to make one', async ({ page, api }) => {
    const entrances = (api.entrances = new EntranceMock());
    entrances.overview = [];
    await open(page, OVERVIEW);
    await expect(main(page).getByText('Ingen ingång är publicerad ännu.', { exact: true })).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Skapa en ingång' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    entrances.makes = true;
    await open(page, OVERVIEW);
    await expect(main(page).getByRole('link', { name: 'Skapa en ingång' })).toHaveAttribute(
      'href',
      '/admin/entrances/new',
    );
    await expectNoAxeViolations(page);
  });

  test('while it is read the page keeps the loading shape and says so; a read that fails says so with Försök igen', async ({
    page,
    api,
  }) => {
    const entrances = reader(api);
    const release = entrances.holdOverview();
    // Not `open`: the held answer keeps the network busy.
    await page.goto(OVERVIEW);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(main(page).getByRole('status').filter({ hasText: 'Hämtar ingångarna …' })).toBeAttached();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveCount(0);
    release();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toBeVisible();

    entrances.overviewFails = true;
    await open(page, OVERVIEW);
    const alert = main(page).getByRole('alert').filter({ hasText: 'Något gick fel. Försök igen.' });
    await expect(alert).toBeVisible();
    await expectNoAxeViolations(page);
    entrances.overviewFails = false;
    await main(page).getByRole('button', { name: 'Försök igen' }).click();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toBeVisible();
    await expect(alert).toHaveCount(0);
  });

  test('the ways there: Alla ingångar under Verktyg for everyone, which names the menu’s button there; the trail of an entrance; Start’s empty Mina verktyg', async ({
    page,
    api,
  }) => {
    // Someone who reads no entrance still has the overview under Verktyg.
    await open(page, '/');
    const menu = await openTools(page);
    const all = menu.getByRole('group', { name: 'Ingångar' }).getByRole('menuitem', { name: 'Alla ingångar' });
    await expect(all).toHaveAttribute('href', OVERVIEW);
    await all.click();
    await expect(page).toHaveURL(OVERVIEW);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect(pagesNav(page).getByRole('button', { name: 'Alla ingångar', exact: true })).toBeVisible();
    await expect(main(page).getByText('Ingen ingång är publicerad ännu.', { exact: true })).toBeVisible();
    // Start's empty Mina verktyg leads there.
    reader(api);
    await open(page, '/');
    const mine = page.getByRole('region', { name: 'Mina verktyg', exact: true });
    await expect(
      mine.getByText('Stjärnmärk ett verktyg i en ingång, så står det här. Alla finns under Ingångar.'),
    ).toBeVisible();
    await mine.getByRole('link', { name: 'Ingångar', exact: true }).click();
    await expect(page).toHaveURL(OVERVIEW);
    // An entrance's trail: the site, Ingångar, the entrance.
    await open(page, MANAGERS_PATH);
    const trail = page.getByRole('navigation', { name: 'Du är här' });
    await expect(trail.getByRole('link')).toHaveText([SITE, 'Ingångar']);
    await expect(trail).toContainText('Chef');
    await trail.getByRole('link', { name: 'Ingångar' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(OVERVIEW);
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
  });

  test('on a phone Alla ingångar is a row of Meny, marked while its page is open', async ({ page, api }) => {
    await page.setViewportSize(phone);
    reader(api);
    await open(page, '/');
    const drawer = await openNav(page);
    const row = drawer.getByRole('link', { name: 'Alla ingångar', exact: true });
    await expect(row).toHaveAttribute('href', OVERVIEW);
    await row.click();
    await expect(page.getByRole('heading', { level: 1, name: 'Ingångar' })).toBeVisible();
    await expect((await openNav(page)).getByRole('link', { name: 'Alla ingångar', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
  });
});

test.describe('Ingångar on a narrow screen', () => {
  test('reflows at 320 px with every card whole, those that cannot be opened with their reason', async ({
    page,
    api,
  }) => {
    api.admin = true;
    api.capabilities = [...api.capabilities, 'admin.entrances'];
    api.entrancesAdmin = new EntrancesAdminMock();
    const entrances = reader(api);
    entrances.makes = true;
    await page.setViewportSize(narrow);
    await open(page, OVERVIEW);
    await expect(shut(page, 'Kommunikation')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
