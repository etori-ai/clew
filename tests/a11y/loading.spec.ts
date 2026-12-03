import type { Page } from '@playwright/test';
import {
  composer,
  expect,
  expectNoAxeViolations,
  hemLine,
  narrow,
  open,
  reflowProblems,
  searchButton,
  test,
  trail,
} from './support';
import { menuRows } from './phonebook';

/** Release responses explicitly: slow-loading assertions must not race an arbitrary timeout. */
async function hold(page: Page, url: string) {
  let release!: () => void;
  const gate = new Promise<void>(resolve => {
    release = resolve;
  });
  await page.route(url, async route => {
    await gate;
    await route.fallback();
  });
  return release;
}

for (const viewport of [{ width: 1440, height: 1000 }, narrow]) {
  test(`a cold load and hard refresh reserve the home sections at ${viewport.width}px`, async ({ page, api: _ }) => {
    await page.setViewportSize(viewport);
    for (const refresh of [false, true]) {
      const threads = await hold(page, '**/api/threads');
      const areas = await hold(page, '**/api/areas');
      const day = await hold(page, '**/api/today');
      if (refresh) await page.reload();
      else await page.goto('/');
      await expect(page.getByRole('region', { name: 'I dag', exact: true })).toBeAttached();
      await expect(page.getByText('Hämtar det du har att agera på …')).toBeAttached();
      await expect(page.getByText('Lugnt läge', { exact: true })).toHaveCount(0);
      await composer(page).fill('En fråga medan sidan hämtas');
      const before = await composer(page).boundingBox();
      await page.screenshot({ path: `test-results/screens/loading-${viewport.width}.png` });
      threads();
      // Each block arrives with its own read (D112 item 2): the work items with the cards, while the figures keep their
      // shape until the areas have answered and the day until it has.
      await expect(page.getByText('Hämtar det du har att agera på …')).toHaveCount(0);
      // Läget is the manager's unit, named in its heading (board Hem): "Läget på <enhet>".
      await expect(page.getByRole('region', { name: /^Läget på / })).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByText('Hämtar i dag …')).toBeAttached();
      areas();
      await expect(page.getByRole('region', { name: /^Läget på / })).not.toHaveAttribute('aria-busy', 'true');
      day();
      await expect(page.getByText('Hämtar i dag …')).toHaveCount(0);
      // Hem's line is a plain field: what it holds is its value (D126 item 4).
      await expect(hemLine(page)).toHaveValue('En fråga medan sidan hämtas');
      await expect(composer(page)).toBeFocused();
      expect(Math.abs((await composer(page).boundingBox())!.y - before!.y)).toBeLessThan(2);
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      await page.screenshot({ path: `test-results/screens/loaded-${viewport.width}.png` });
    }
  });
}

for (const colorScheme of ['light', 'dark'] as const) {
  test(`the day's card has visible placeholders in ${colorScheme} appearance`, async ({ page, api: _ }) => {
    await page.emulateMedia({ colorScheme });
    const release = await hold(page, '**/api/threads');
    await page.goto('/');
    const card = page.getByRole('region', { name: 'I dag', exact: true });
    await expect(card.getByText('Hämtar i dag …')).toBeAttached();
    const colors = await card
      .locator('.astryx-skeleton')
      .first()
      .evaluate(el => ({
        skeleton: getComputedStyle(el).backgroundColor,
        card: getComputedStyle(el.closest('.astryx-card')!).backgroundColor,
      }));
    expect(colors.skeleton).not.toBe(colors.card);
    release();
    await expect(card.getByText('Hämtar i dag …')).toHaveCount(0);
  });
}

test('session verification has a named loading state without protected content', async ({ page, api: _ }) => {
  const release = await hold(page, '**/api/auth/session');
  await page.goto('/');
  await expect(page.getByRole('status').filter({ hasText: 'Hämtar sidan …' })).toBeAttached();
  await expect(composer(page)).toHaveCount(0);
  release();
  await expect(composer(page)).toBeVisible();
  await expect(page.getByText('Hämtar sidan …', { exact: true })).toHaveCount(0);
});

/**
 * The first paint before the session is known (D167 item 3): the band as it will stand, with no row of Clew's pages
 * under it, the field "Sök eller fråga" as a placeholder of its own size in the band's middle on a wide window, and the
 * page as placeholders; when the session comes nothing moves.
 */
test('while the session is checked the shell stands in its final shape: the band as it will be, the field’s place held and the page as placeholders', async ({
  page,
  api,
}) => {
  api.header = {
    menu: {
      version: 1,
      site: { name: 'Intranätet', href: '/' },
      items: [
        { id: 'start', label: 'Start', href: '/' },
        { id: 'organisation', label: 'Organisation', href: 'https://intranat.example.se/organisation' },
      ],
    },
    logo: null,
    footer: null,
    source: { id: 'intranet', label: 'Intranätet' },
  };
  await page.setViewportSize({ width: 1440, height: 900 });
  const release = await hold(page, '**/api/auth/session');
  await page.goto('/units');
  // The header is public, so the band stands with its name and places; no spinner on an empty page.
  const banner = page.getByRole('banner');
  await expect(banner.getByRole('link', { name: 'Organisation' })).toBeVisible();
  // No row of Clew's pages under the band, now or after (D167 item 3).
  await expect(page.getByRole('navigation', { name: 'Mina sidor', exact: true })).toHaveCount(0);
  // The field needs the session: until it comes, a placeholder of the field's size holds its place in the band's middle.
  await expect(searchButton(page)).toHaveCount(0);
  const held = (await banner.locator('.astryx-skeleton').first().boundingBox())!;
  expect(Math.round(held.width)).toBe(440);
  // Läget's own placeholder (D126 rule 10: the units the reader follows up, under Min enhet), where the page will be.
  await expect(page.getByRole('main').getByRole('status').filter({ hasText: 'Hämtar enheterna …' })).toBeAttached();
  await expect(page.getByRole('heading', { level: 1 })).toHaveCount(0);
  // Where the page will start and how tall the band is, before and after: nothing moves when the session arrives.
  const place = async () => ({
    band: Math.round((await banner.boundingBox())!.height),
    main: Math.round((await page.getByRole('main').boundingBox())!.x),
  });
  const before = await place();
  release();
  await expect(page.getByRole('heading', { level: 1, name: 'Läget' })).toBeVisible();
  expect(await place()).toEqual(before);
  // The field stands where its placeholder stood, as wide.
  const field = (await banner.getByRole('search', { name: 'Sök eller fråga', exact: true }).boundingBox())!;
  expect(Math.abs(field.x - held.x)).toBeLessThanOrEqual(1);
  expect(Math.abs(field.width - held.width)).toBeLessThanOrEqual(1);
  await expect(page.getByRole('navigation', { name: 'Mina sidor', exact: true })).toHaveCount(0);
  // The page says where it is in its trail, Start first.
  await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
  await expect(trail(page)).toContainText('Läget');
});

test('coming back to the window asks about the session without hiding a page confirmed moments ago', async ({
  page,
  api: _,
}) => {
  await open(page, '/');
  const opacity = () => page.evaluate(() => document.documentElement.style.opacity);
  // The answer is held, so a page hidden for the check would stay hidden until it is released.
  const release = await hold(page, '**/api/auth/session');
  const asked = page.waitForRequest('**/api/auth/session');
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  await asked;
  expect(await opacity()).toBe('');
  await expect(composer(page)).toBeVisible();
  // A page the browser brings back from its back/forward cache is hidden until the session has answered.
  await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pageshow', { persisted: true })));
  expect(await opacity()).toBe('0');
  release();
  await expect.poll(opacity).toBe('');
});

for (const tab of ['waiting', 'done']) {
  test(`the ${tab} pile does not claim to be empty before its first response`, async ({ page, api: _ }) => {
    const release = await hold(page, '**/api/threads');
    await page.goto('/todo?tab=' + tab);
    await expect(page.getByText('Hämtar ärendena …')).toBeAttached();
    await expect(page.getByText('Tomt här', { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
    release();
    await expect(page.getByText('Hämtar ärendena …')).toHaveCount(0);
  });
}

for (const [path, endpoint, label] of [
  ['/calendar', '**/api/calendar?*', 'Hämtar kalendern …'],
  ['/tools/phonebook.directory', '**/api/cap/phonebook.directory', 'Hämtar innehåll …'],
  ['/admin/connectors', '**/api/admin/connectors', 'Hämtar innehåll …'],
  ['/admin/connectors/finance', '**/api/admin/connectors/finance', 'Hämtar innehåll …'],
  ['/admin/models', '**/api/admin/models', 'Hämtar innehåll …'],
] as const) {
  test(`${path} keeps a loading surface until its first response`, async ({ page, api }) => {
    api.admin = true;
    api.menu = menuRows;
    const release = await hold(page, endpoint);
    // The session shell can show the same label before the page starts its own request.
    await Promise.all([page.waitForRequest(endpoint), page.goto(path)]);
    const main = page.getByRole('main');
    const status = main.getByRole('status').filter({ hasText: label });
    await expect(status).toBeAttached();
    await expect(main.locator('.astryx-skeleton').nth(3)).toBeVisible();
    // A thing's page whose thing is not yet read is named by its kind: every page has its level-1 heading.
    await expect(main.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expectNoAxeViolations(page);
    release();
    await expect(status).toHaveCount(0);
    await expect(main.getByRole('heading', { level: 1 })).toBeVisible();
  });
}

test('loading finishes on failure, including the optional day', async ({ page, api: _ }) => {
  const release = await hold(page, '**/api/threads');
  await page.route('**/api/today', route => route.fulfill({ status: 500, json: { error: 'Otillgänglig' } }));
  await page.route('**/api/areas', route =>
    route.fulfill({ status: 400, json: { error: 'Områden kunde inte läsas.' } }),
  );
  await page.goto('/');
  await expect(page.getByText('Hämtar det du har att agera på …')).toBeAttached();
  release();
  await expect(page.getByText('Hämtar det du har att agera på …')).toHaveCount(0);
  await expect(page.getByText('Hämtar i dag …')).toHaveCount(0);
  await expect(page.getByText('Hämtar sedan i går …')).toHaveCount(0);
  await expect(page.getByRole('alert').filter({ hasText: 'Områden kunde inte läsas.' })).toBeVisible();
  await expectNoAxeViolations(page);
});

test('reduced motion disables the content entrance', async ({ page, api: _ }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  const release = await hold(page, '**/api/threads');
  await page.goto('/');
  await expect(page.getByText('Hämtar det du har att agera på …')).toBeAttached();
  release();
  await expect(page.getByText('Hämtar det du har att agera på …')).toHaveCount(0);
  // What arrived in the card: the box Astryx's entry motion is drawn on, around the rows.
  const content = page
    .getByRole('region', { name: 'Att agera på' })
    .getByRole('list', { name: 'Att agera på' })
    .locator('xpath=..');
  expect(await content.evaluate(el => getComputedStyle(el).animationName)).toBe('none');
});

test('a background refresh preserves content, focus and the composer draft', async ({ page, api: _ }) => {
  await page.addInitScript(() => {
    // The stand-in speaks as the server's stream does: a connection starts by saying the current revision, which
    // invalidates nothing, and a later revision is a change.
    class Changes {
      private listener: ((event: { data: string }) => void) | null = null;
      constructor() {
        (window as unknown as { refresh(): void }).refresh = () => this.say('new');
      }
      get onmessage() {
        return this.listener;
      }
      set onmessage(listener: ((event: { data: string }) => void) | null) {
        this.listener = listener;
        this.say('opened');
      }
      private say(revision: string) {
        this.listener?.({ data: JSON.stringify({ revision, policy: '1:1' }) });
      }
      close() {}
    }
    window.EventSource = Changes as unknown as typeof EventSource;
  });
  await open(page, '/');
  const content = page
    .getByRole('region', { name: 'Att agera på' })
    .getByRole('list', { name: 'Att agera på' })
    .locator('xpath=..');
  expect(await content.evaluate(el => getComputedStyle(el).animationName)).not.toBe('none');
  await content.evaluate(el => el.setAttribute('data-kept', 'yes'));
  await composer(page).fill('Behåll min fråga');
  const release = await hold(page, '**/api/threads');
  const request = page.waitForRequest('**/api/threads');
  await page.evaluate(() => (window as unknown as { refresh(): void }).refresh());
  await request;
  await expect(content).toHaveAttribute('data-kept', 'yes');
  await expect(page.getByText('Hämtar det du har att agera på …')).toHaveCount(0);
  await expect(composer(page)).toBeFocused();
  release();
  await page.waitForLoadState('networkidle');
  await expect(content).toHaveAttribute('data-kept', 'yes');
  await expect(hemLine(page)).toHaveValue('Behåll min fråga');
});
