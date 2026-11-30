import { desktop, expect, expectNoAxeViolations, narrow, reflowProblems, test } from './support';

const personas = [
  { userName: 'hillevi', name: 'Hillevi Berg' },
  { userName: 'hassan', name: 'Hassan Ali' },
  { userName: 'mikael', name: 'Mikael Lund' },
];

test('without the development sign-in the page offers only the provider', async ({ page, api }) => {
  api.signedIn = false;
  await page.goto('/login');
  await expect(page.getByRole('link', { name: 'Logga in', exact: true })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Logga in som' })).toHaveCount(0);
});

for (const viewport of [desktop, narrow])
  test(`the development sign-in lists the personas as links at ${viewport.width}px`, async ({ page, api }) => {
    api.signedIn = false;
    api.devAccounts = personas;
    await page.setViewportSize(viewport);
    await page.goto('/calendar');
    const list = page.getByRole('list', { name: /Logga in som/ });
    await expect(list).toBeVisible();
    const hillevi = list.getByRole('link', { name: /Hillevi Berg/ });
    await expect(hillevi).toHaveAttribute('href', '/api/auth/dev/login?as=hillevi&returnTo=%2Fcalendar');
    await expect(list.getByRole('link')).toHaveCount(3);
    // The provider's sign-in stays first in tab order; the personas follow it.
    await page.getByRole('link', { name: 'Logga in', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(hillevi).toBeFocused();
    await expectNoAxeViolations(page);
    if (viewport === narrow) expect(await reflowProblems(page)).toEqual([]);
  });

const many = Array.from({ length: 21 }, (_, index) => ({
  userName: `person.${index + 1}`,
  name: index === 20 ? 'Åsa Öberg' : `Person ${index + 1}`,
  administrator: index === 20,
}));
for (const viewport of [desktop, narrow])
  test(`a long list of development accounts scrolls inside the card at ${viewport.width}px`, async ({ page, api }) => {
    api.signedIn = false;
    api.devAccounts = many;
    await page.setViewportSize(viewport);
    await page.goto('/login');
    const area = page.getByRole('group', { name: 'Konton i utvecklingsmiljön' });
    await expect(area).toBeVisible();
    const list = area.getByRole('list', { name: /Logga in som/ });
    await expect(list.getByRole('link')).toHaveCount(21);
    // The list is longer than its area, and the area is what scrolls: the card keeps its height.
    const sizes = await area.evaluate(element => ({ shown: element.clientHeight, whole: element.scrollHeight }));
    expect(sizes.whole).toBeGreaterThan(sizes.shown);
    expect(sizes.shown).toBeLessThanOrEqual(320);
    // A keyboard reaches the search field after the provider's sign-in, then the area and every account in it; the
    // last one scrolls into view.
    await page.getByRole('link', { name: 'Logga in', exact: true }).focus();
    await page.keyboard.press('Tab');
    await expect(page.getByRole('searchbox', { name: 'Sök bland kontona' })).toBeFocused();
    await page.keyboard.press('Tab');
    await expect(area).toBeFocused();
    const last = list.getByRole('link', { name: /Åsa Öberg/ });
    await last.focus();
    await expect(last).toBeInViewport();
    await expectNoAxeViolations(page);
    if (viewport === narrow) expect(await reflowProblems(page)).toEqual([]);
  });

for (const viewport of [desktop, narrow])
  test(`the development accounts are searched and say who administers at ${viewport.width}px`, async ({
    page,
    api,
  }) => {
    api.signedIn = false;
    api.devAccounts = many;
    await page.setViewportSize(viewport);
    await page.goto('/login');
    const list = page.getByRole('list', { name: /Logga in som/ });
    // The administrator is said in the row, in words.
    await expect(list.getByRole('listitem').filter({ hasText: 'Åsa Öberg' })).toContainText('Administratör');
    await expect(list.getByRole('listitem').filter({ hasText: 'person.20' })).not.toContainText('Administratör');
    // A search narrows the list by name, without regard to case or accents, and says how many are left.
    const search = page.getByRole('searchbox', { name: 'Sök bland kontona' });
    await search.fill('asa ob');
    await expect(list.getByRole('link')).toHaveCount(1);
    await expect(page.getByRole('status').filter({ hasText: '1 av 21 konton' })).toBeVisible();
    // The few that are left are drawn at full length: nothing scrolls.
    await expect(page.getByRole('group', { name: 'Konton i utvecklingsmiljön' })).toHaveCount(0);
    // By account name too.
    await search.fill('person.2');
    await expect(list.getByRole('link')).toHaveCount(3);
    await expectNoAxeViolations(page);
    // Nothing matches: the page says so, and clearing the field brings every account back.
    await search.fill('finns inte');
    await expect(page.getByRole('status').filter({ hasText: 'Inga konton matchar sökningen.' })).toBeVisible();
    await expect(page.getByRole('list', { name: /Logga in som/ })).toHaveCount(0);
    await search.fill('');
    await expect(list.getByRole('link')).toHaveCount(21);
    await expectNoAxeViolations(page);
    if (viewport === narrow) expect(await reflowProblems(page)).toEqual([]);
  });
