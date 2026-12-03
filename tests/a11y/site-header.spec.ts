import { expect, test, type Page } from '@playwright/test';
import { execFile } from 'node:child_process';
import { resolve } from 'node:path';
import { promisify } from 'node:util';
import { desktop, expectNoAxeViolations, narrow } from './support';
import { brandingFixtures } from './branding-fixtures';

/**
 * The shared header as the intranet loads it (D87): `<site-header>` on the stand-in page the web app's dev server
 * serves at `/intranat/…`, whose own CSS is deliberately loud. Playwright's locators and axe both reach into the
 * element's open shadow root.
 */
const intranet = 'http://localhost:4175/intranat';

async function openIntranet(page: Page, path: string, theme = brandingFixtures.sundsvall.theme) {
  // The element asks the installation for its saved theme (D98).
  await page.route('**/api/appearance', route => route.fulfill({ json: { revision: 1, theme, logo: null } }));
  await page.goto(`${intranet}${path}`);
  await expect(page.getByRole('navigation', { name: 'Huvudmeny' })).toBeVisible();
  await page.waitForLoadState('networkidle');
}

test.describe('shared header on the intranet', () => {
  test('an anonymous visitor sees the public sections, the current one marked, and a way to sign in', async ({
    page,
  }) => {
    await page.setViewportSize(desktop);
    await openIntranet(page, '/organisation');
    const nav = page.getByRole('navigation', { name: 'Huvudmeny' });
    await expect(nav.getByRole('link', { name: 'Organisation' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Start', exact: true })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Anställning och arbetsmiljö' })).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Ekonomi och styrning' })).toHaveCount(0);
    await expect(page.getByRole('link', { name: 'Logga in' })).toBeVisible();
    // The page's own `* { font-family: Georgia }` stops at the shadow root.
    const font = await nav
      .getByRole('link', { name: 'Organisation' })
      .evaluate(link => getComputedStyle(link).fontFamily);
    expect(font).not.toContain('Georgia');
    await expectNoAxeViolations(page);
  });

  test('the published embed includes its heading fonts for Latin, Cyrillic and Vietnamese names', async ({ page }) => {
    const cwd = resolve(import.meta.dirname, '../../packages/site-header');
    await promisify(execFile)(process.execPath, ['node_modules/vite/bin/vite.js', 'build', '--logLevel', 'warn'], {
      cwd,
    });
    await page.setViewportSize(desktop);
    await openIntranet(page, '/organisation?built');
    await expect(page.locator('script[src="/shared/site-header/site-header.js"]')).toBeAttached();
    for (const glyph of ['Å', 'Ж', 'ệ']) {
      const faces = await page.evaluate(
        async text => (await document.fonts.load('800 1em "Raleway Variable"', text)).length,
        glyph,
      );
      expect(faces).toBeGreaterThan(0);
    }
  });

  test('a signed-in visitor gets the sections Sitevision lists for them', async ({ page, context }) => {
    await page.setViewportSize(desktop);
    await context.addCookies([{ name: 'site-header-demo', value: 'signed-in', url: 'http://localhost:4175' }]);
    await openIntranet(page, '/ekonomi-styrning');
    const nav = page.getByRole('navigation', { name: 'Huvudmeny' });
    await expect(nav.getByRole('link', { name: 'Ekonomi och styrning' })).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Kompetensförsörjning' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Kim Andersson, inställningar' })).toBeVisible();
    await expectNoAxeViolations(page);
  });

  test('an optional directory portrait follows the signed-in identity and falls back to initials', async ({
    page,
    context,
  }) => {
    await page.setViewportSize(desktop);
    await context.addCookies([{ name: 'site-header-demo', value: 'signed-in', url: 'http://localhost:4175' }]);
    const reads: string[] = [];
    let annaPublished = false;
    await page.route('**/api/people/*/photo', route => {
      const path = new URL(route.request().url()).pathname;
      reads.push(path);
      return path === '/api/people/kim/photo' || (path === '/api/people/anna/photo' && annaPublished)
        ? route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') })
        : route.fulfill({ status: 404 });
    });
    await openIntranet(page, '/organisation');
    const header = page.locator('site-header');
    const person = header.getByRole('button', { name: 'Kim Andersson, inställningar' });
    await expect(person.locator('.astryx-avatar-fallback')).toBeVisible();
    // Astryx paints initials as CSS content so screen readers announce only the name.
    await expect(person.locator('.astryx-avatar-fallback')).toHaveCSS('content', /"KA"/, { pseudo: 'before' });
    expect(reads).toEqual([]);

    // Hosts update the same element at sign-in. A failed portrait must recover when the host changes the person.
    await header.evaluate(el => {
      el.setAttribute('user-name', 'Anna Berg');
      el.setAttribute('user-photo-id', 'anna');
    });
    const anna = header.getByRole('button', { name: 'Anna Berg, inställningar' });
    await expect.poll(() => reads).toContain('/api/people/anna/photo');
    await expect(anna.locator('.astryx-avatar-fallback')).toHaveCSS('content', /"AB"/, { pseudo: 'before' });

    // The directory withdraws a broken photo and later publishes it again under the same person's address.
    await anna.focus();
    await header.evaluate(el => el.removeAttribute('user-photo-id'));
    await anna.press('Enter');
    const settings = page.getByRole('dialog', { name: 'Anna Berg' });
    await expect(settings).toBeVisible();
    await expect(settings.locator('img')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(anna).toBeFocused();
    annaPublished = true;
    await header.evaluate(el => el.setAttribute('user-photo-id', 'anna'));
    await expect(anna.locator('img[src="/api/people/anna/photo"]')).toBeVisible();
    await expect(anna).toBeFocused();

    await header.evaluate(el => {
      el.setAttribute('user-name', 'Kim Andersson');
      el.setAttribute('user-photo-id', 'kim');
    });
    await expect(person.locator('img')).toBeVisible();
    await expect
      .poll(() => person.locator('img').evaluate(img => img instanceof HTMLImageElement && img.naturalWidth))
      .toBeGreaterThan(0);
    await header.evaluate(el => el.removeAttribute('user-photo-id'));
    await expect(person.locator('.astryx-avatar-fallback')).toBeVisible();
    await expect(person.locator('img')).toHaveCount(0);
  });

  test('the same header reads its places from a WordPress site when the page says so', async ({ page }) => {
    await page.setViewportSize(desktop);
    await openIntranet(page, '/organisation?source=wordpress');
    const nav = page.getByRole('navigation', { name: 'Huvudmeny' });
    const current = nav.getByRole('link', { name: 'Organisation' });
    // WordPress's links are absolute with a trailing slash; the page without one is still the current section.
    await expect(current).toHaveAttribute('href', 'http://localhost:4175/intranat/organisation/');
    await expect(current).toHaveAttribute('aria-current', 'page');
    await expect(nav.getByRole('link', { name: 'Ekonomi och styrning' })).toHaveCount(0);
  });

  test('the header is drawn in the person’s colour choice from Clew, else the system’s, with the light logo on dark', async ({
    page,
  }) => {
    await page.setViewportSize(desktop);
    const header = page.locator('site-header');
    const look = () =>
      header.evaluate(el => {
        const root = el.shadowRoot!;
        return {
          logo: root.querySelector('img')!.getAttribute('src'),
          item: getComputedStyle(root.querySelector('.astryx-top-nav-item[data-selected="selected"]')!).color,
        };
      });
    await page.emulateMedia({ colorScheme: 'dark' });
    await openIntranet(page, '/organisation');
    // This band's dark ground calls for the white logo in both appearances: the theme's black band in the light one,
    // the cards' dark surface in the dark one (D167 item 2). The selected place is in the band's white words.
    expect(await look()).toEqual({ logo: '/intranat/logo-dark.svg', item: 'rgb(255, 255, 255)' });
    await expectNoAxeViolations(page);

    // A choice made in Clew wins over the system, and is followed when it changes.
    await page.emulateMedia({ colorScheme: 'light' });
    await page.evaluate(() => localStorage.setItem('clew:color-mode', 'dark'));
    await openIntranet(page, '/organisation');
    await expect(header).toHaveAttribute('data-site-header-mode', 'dark');
    expect((await look()).logo).toBe('/intranat/logo-dark.svg');
    await page.evaluate(() => {
      localStorage.setItem('clew:color-mode', 'light');
      window.dispatchEvent(new StorageEvent('storage', { key: 'clew:color-mode' }));
    });
    await expect(header).toHaveAttribute('data-site-header-mode', 'light');
    await expect.poll(look).toEqual({ logo: '/intranat/logo-dark.svg', item: 'rgb(255, 255, 255)' });
  });

  test('a light intranet band uses its light-ground logo, and the dark appearance’s band, the cards’ surface, the dark-ground one', async ({
    page,
  }) => {
    const theme = brandingFixtures.sundsvall.theme!;
    await page.setViewportSize(desktop);
    await openIntranet(page, '/organisation', {
      ...theme,
      colors: { ...theme.colors, 'background-inverted': ['#ffffff', '#000000'] },
    });
    const header = page.locator('site-header');
    for (const mode of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: mode });
      await expect(header.getByRole('img')).toHaveAttribute(
        'src',
        mode === 'light' ? '/intranat/logo.svg' : '/intranat/logo-dark.svg',
      );
      await expect(header.getByRole('link', { name: 'Organisation' })).toHaveCSS(
        'color',
        mode === 'light' ? 'rgb(0, 0, 0)' : 'rgb(255, 255, 255)',
      );
    }
  });

  test('a signed-in visitor changes the colour by keyboard in their settings, and the dialog stays open', async ({
    page,
    context,
  }) => {
    await page.setViewportSize(desktop);
    await page.emulateMedia({ colorScheme: 'light' });
    await context.addCookies([{ name: 'site-header-demo', value: 'signed-in', url: 'http://localhost:4175' }]);
    await openIntranet(page, '/organisation');
    const person = page.getByRole('button', { name: 'Kim Andersson, inställningar' });
    await person.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Kim Andersson' });
    const system = dialog.getByRole('radio', { name: 'Samma som datorn' });
    await expect(system).toBeChecked();
    await expect(dialog.getByRole('button', { name: 'Logga ut' })).toBeVisible();
    // Astryx fades the dialog in; contrast is measured once it is drawn in full.
    await expect(dialog).toHaveCSS('opacity', '1');
    await expectNoAxeViolations(page);
    await system.focus();
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('radio', { name: 'Mörkt' })).toBeChecked();
    await expect(page.locator('site-header')).toHaveAttribute('data-site-header-mode', 'dark');
    expect(await page.evaluate(() => localStorage.getItem('clew:color-mode'))).toBe('dark');
    await expect(dialog).toBeVisible();
    // The page behind the dialog has the dark mode's colours, not the light ones held over by a transition; the band's
    // own text is white in both modes (D88), so the dialog's text is what tells the modes apart.
    await expect
      .poll(() =>
        page
          .locator('site-header')
          .evaluate(
            el =>
              getComputedStyle(
                el.shadowRoot!.querySelector('[role="dialog"] h2, [role="dialog"] h3, dialog h2, dialog h3')!,
              ).color,
          ),
      )
      .toBe('rgb(255, 255, 255)');
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(person).toBeFocused();
  });

  test('at 320 px the places are behind Meny, in a dialog that Escape closes back to its button', async ({ page }) => {
    await page.setViewportSize(narrow);
    await openIntranet(page, '/organisation');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(narrow.width);
    const menu = page.getByRole('button', { name: 'Meny' });
    await menu.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('link', { name: 'Organisation' })).toHaveAttribute('aria-current', 'page');
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(menu).toBeFocused();
  });
});
