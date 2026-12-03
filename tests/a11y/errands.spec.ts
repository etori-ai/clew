import type { Page } from '@playwright/test';
import type { Area, ErrandsResult } from '@clew/contracts';
import {
  desktop,
  expect,
  expectNoAxeViolations,
  heading,
  goTo,
  narrow,
  open,
  openSearch,
  palette,
  reflowProblems,
  searchHit,
  test,
  trail,
} from './support';
import { errandsOutput, errandsSpec } from './errands';
import { errandCapabilities } from '../../apps/server/src/modules/errands/capabilities';

/**
 * Mina ärenden (D90) is a tool since Start has no such block (D126 rule 8): for a person with a case system, the
 * combined errand list is a row under Verktyg in the band's search (D167 item 3) and a tile on Alla verktyg, named as the
 * capability names it for the menu, whether or not an administrator placed it (D40), and it leads to the list's own page
 * with its own choice between what is assigned and what the person reported. The mocked API answers with the view the
 * core connector really declares.
 */
const errandArea: Area = {
  id: 'arenden',
  title: 'Ärenden',
  connector: 'clew',
  source: 'Clew',
  icon: 'document',
  figure: null,
  needsYou: 0,
  waiting: 0,
  urgency: null,
  standing: [{ capability: 'clew.errands', label: 'Mina ärenden', kind: 'read' }],
  schedules: [],
};
/** The tool's name under Verktyg: the one the capability declares for the menu, so the suite cannot drift from it. */
const LABEL = errandCapabilities({ list: async () => errandsOutput }, () => true).capabilities[0]!.menu!.label;
const PAGE = '/tools/clew.errands';
const permit = (n: number): ErrandsResult['rows'][number] => ({
  ref: `errand:permits:2026-00040${n}`,
  label: `BYGG 2026-00040${n} · Bygglov, Ansökan`,
  state: 'active',
  status: 'Pågående',
  since: `2026-10-2${n}T09:00:00.000Z`,
  area: 'Bygglov',
  connector: 'permits',
  system: 'Bygglovssystemet',
  view: {
    capability: 'permits.errand',
    input: { ref: `errand:permits:2026-00040${n}` },
    title: 'Ärende',
    source: 'Bygglovssystemet',
  },
});
const seven: ErrandsResult = {
  ...errandsOutput,
  rows: [...errandsOutput.rows, permit(1), permit(2), permit(3), permit(4)],
};
/** The tool among the palette's Verktyg as it opens, before anything is typed (D167 item 3), the palette opened first. */
async function row(page: Page) {
  const dialog = await openSearch(page);
  return dialog.getByRole('group', { name: 'Verktyg', exact: true }).getByRole('option').filter({ hasText: LABEL });
}

/** The list's rows on its page, named by Clew, its source: not the steps of the page's trail (D167 item 3). */
const listRows = (page: Page) =>
  page.getByRole('main').getByRole('list', { name: 'Clew', exact: true }).getByRole('listitem');

test.describe('Mina ärenden as a tool', () => {
  test.use({ viewport: desktop });

  test('a tool under Verktyg in the band’s search, not a block on Start; its page lists the errands from every system, the missing system named', async ({
    page,
    api,
  }) => {
    api.areas.push(errandArea);
    await page.route('**/api/cap/clew.errands**', route =>
      route.fulfill({ json: { output: seven, source: 'Clew', view: errandsSpec } }),
    );
    await open(page, '/');
    await expect(page.getByRole('region', { name: 'Mina ärenden' })).toHaveCount(0);
    await (await row(page)).click();
    await expect(palette(page)).toBeHidden();
    await expect(page).toHaveURL(PAGE);
    await expect(heading(page, 1, 'Mina ärenden')).toBeVisible();
    // The page opens with its trail, Start and then the list (D167 item 3).
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Mina ärenden');
    const main = page.getByRole('main');
    const items = listRows(page);
    await expect(items).toHaveCount(7);
    // What waits on the person is the first row, and each row says which system it is in.
    await expect(items.first()).toContainText('IK-26110007 · Behörighet, Beställning');
    await expect(items.first()).toContainText('Dig');
    await expect(items.first()).toContainText('Ärendesystemet');
    await expect(main.getByText('Verksamhetssystemet svarade inte.')).toBeVisible();
    await expectNoAxeViolations(page);
    // A row's name leads to the errand's own page, read from the system it came from (D126 rule 1).
    const link = main.getByRole('link', { name: 'IK-26110007 · Behörighet, Beställning' });
    await expect(link).toHaveAttribute('href', /^\/tools\/sm\.errand\?/);
    await link.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/tools\/sm\.errand\?/);
    await expect(page.getByText('Ny medarbetare behöver konto i elevregistret')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
  });

  test('a person without a case system has no such tool', async ({ page, api: _ }) => {
    await open(page, '/');
    await expect(page.getByRole('heading', { name: 'Att agera på' })).toBeVisible();
    // No tool at all: the palette lists its places and no Verktyg, and nothing typed finds the list.
    const dialog = await openSearch(page);
    await expect(searchHit(page, 'Start')).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Verktyg', exact: true })).toHaveCount(0);
    await dialog.getByRole('combobox').fill(LABEL);
    await expect(dialog.getByRole('option').first()).toHaveText(`Fråga AI: «${LABEL}»`);
    await expect(searchHit(page, LABEL)).toHaveCount(0);
  });

  test('when no case system answers the list’s page says so and can be tried again, never "no errands"', async ({
    page,
    api,
  }) => {
    api.areas.push(errandArea);
    let down = true;
    await page.route('**/api/cap/clew.errands**', route =>
      down
        ? route.fulfill({ status: 400, json: { error: 'Inget av ärendesystemen svarar just nu.' } })
        : route.fulfill({ json: { output: errandsOutput, source: 'Clew', view: errandsSpec } }),
    );
    await open(page, PAGE);
    const main = page.getByRole('main');
    await expect(main.getByText('Inget av ärendesystemen svarar just nu.')).toBeVisible();
    await expect(listRows(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
    down = false;
    await main.getByRole('button', { name: 'Försök igen' }).click();
    await expect(listRows(page)).toHaveCount(3);
  });
});

test.describe('1.4.10: Mina ärenden at 320 px', () => {
  test('the tool is found from the band’s search icon, and the list’s page reflows', async ({ page, api }) => {
    api.areas.push(errandArea);
    await page.setViewportSize(narrow);
    await open(page, '/');
    await goTo(page, LABEL);
    await expect(page).toHaveURL(PAGE);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'IK-26110007 · Behörighet, Beställning' })).toBeVisible();
    await expect(main.getByText('Verksamhetssystemet svarade inte.')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
