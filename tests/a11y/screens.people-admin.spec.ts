import { resolve } from 'node:path';
import { open, test } from './support';

/**
 * On-demand captures of Administration › Organisation and Användare on the suite's routed data.
 * Set CLEW_SCREENS=1 to write the images to test-results/screens/.
 */
const out = (name: string) => `test-results/screens/${name}.png`;
const settled = (page: import('@playwright/test').Page) =>
  page.evaluate(() => Promise.all(document.getAnimations().map(a => a.finished.catch(() => undefined))));
test.describe('screens', () => {
  test.skip(!process.env.CLEW_SCREENS, 'screenshots are taken on demand: CLEW_SCREENS=1');
  test('organisation: its separate roots, unit leaders, reports and team', async ({ page, api }) => {
    api.admin = true;
    // The two team cards show a published portrait and initials side by side at desktop width.
    api.organisationPeople['unit-skola'] = api.organisationPeople['unit-skola']!.map(person =>
      person.id === 'anna' ? { ...person, hasPhoto: true } : person,
    );
    await page.route('**/api/people/anna/photo', route =>
      route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') }),
    );
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, '/admin/organisation?view=units');
    await page.getByRole('region', { name: 'Organisationsschema' }).waitFor();
    await page.screenshot({ path: out('organisation-overview-1440'), fullPage: true });
    for (const [unit, label, name] of [
      ['unit-skola', 'Bergsåkers skola', 'organisation-unit-1440'],
      ['unit-omsorg', 'Vård och omsorg', 'organisation-unit-steps-1440'],
      ['unit-kultur', 'Kultur och fritid', 'organisation-unit-no-manager-1440'],
      ['unit-hemtjanst', 'Hemtjänst', 'organisation-unit-nobody-1440'],
    ] as const) {
      await open(page, `/admin/organisation?view=units&unit=${unit}`);
      await page.getByRole('heading', { level: 1, name: label }).waitFor();
      if (unit === 'unit-skola') {
        const team = page.getByRole('list', { name: 'Medarbetare · Bergsåkers skola' });
        await team.locator('img[src="/api/people/anna/photo"]').waitFor();
        await team.getByRole('listitem').filter({ hasText: 'Vera Öst' }).locator('.astryx-avatar-fallback').waitFor();
      }
      await settled(page);
      await page.screenshot({ path: out(name), fullPage: true });
    }
  });
  test('organisation on a phone: the overview and a unit with reports', async ({ page, api }) => {
    api.admin = true;
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/admin/organisation?view=units');
    await page.getByRole('region', { name: 'Organisationsschema' }).waitFor();
    await page.screenshot({ path: out('organisation-overview-390'), fullPage: true });
    await open(page, '/admin/organisation?view=units&unit=unit-grundskola');
    await page.getByRole('list', { name: 'Rapporterar till Mattias Eriksson · Grundskola' }).waitFor();
    await settled(page);
    await page.screenshot({ path: out('organisation-unit-390'), fullPage: true });
  });
  test('users: the whole page, the add form with a field left empty, and a phone', async ({ page, api }) => {
    api.admin = true;
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, '/admin/users');
    await page.screenshot({ path: out('users-1440'), fullPage: true });
    await page
      .getByRole('form', { name: 'Lägg till behörighet från grupp' })
      .getByRole('button', { name: 'Lägg till' })
      .click();
    await page.getByText('Välj en grupp.').waitFor();
    await page.getByRole('form', { name: 'Lägg till behörighet från grupp' }).scrollIntoViewIfNeeded();
    await page.screenshot({ path: out('users-add-form-1440') });
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, '/admin/users');
    await page.screenshot({ path: out('users-1280') });
    await page.setViewportSize({ width: 390, height: 844 });
    await open(page, '/admin/users');
    await page.screenshot({ path: out('users-390'), fullPage: true });
  });
});
