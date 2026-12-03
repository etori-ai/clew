import type { Page } from '@playwright/test';
import type { Area, RequestsResult } from '@clew/contracts';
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
import { requestsOutput, requestsSpec } from './requests';
import { requestCapabilities } from '../../apps/server/src/modules/requests/capabilities';
import { REQUEST_STATE_WORDS } from '../../apps/server/src/modules/requests/domain';

/**
 * Beställningar och felanmälningar (D123) is a tool since Start has no such block (D126 rule 8): for a person with a
 * service desk, Clew's own list is a row under Verktyg in the band's search (D167 item 3) and a tile on Alla verktyg,
 * named as the capability names it for the menu, whether or not an administrator placed it (D40), and it leads to the
 * list's own page, where every request is. A person without a service desk has no such tool. The mocked API answers
 * with the view the core connector really declares.
 */
const requestArea: Area = {
  id: 'requests',
  title: 'Beställningar och felanmälningar',
  connector: 'clew',
  source: 'Clew',
  icon: 'clock',
  figure: null,
  needsYou: 0,
  waiting: 0,
  urgency: null,
  standing: [{ capability: 'clew.requests', label: 'Beställningar och felanmälningar', kind: 'read' }],
  schedules: [],
};
/** The tool's name under Verktyg: the one the capability declares for the menu, so the suite cannot drift from it. */
const LABEL = requestCapabilities({ list: async () => ({ rows: [], systems: [], unanswered: [] }) }, () => true)
  .capabilities[0]!.menu!.label;
const PAGE = '/tools/clew.requests';
const closed = (n: number): RequestsResult['rows'][number] => ({
  ref: `request:servicedesk:SD-2610040${n}`,
  label: `SD-2610040${n} · Programvara, Beställning`,
  state: REQUEST_STATE_WORDS.closed,
  status: 'Levererad',
  since: `2026-10-0${n}T09:00:00.000Z`,
  connector: 'servicedesk',
  system: 'IT-servicedesken',
  view: {
    capability: 'servicedesk.request',
    input: { ref: `request:servicedesk:SD-2610040${n}` },
    title: 'Beställning eller felanmälan',
    source: 'IT-servicedesken',
  },
});
/** Seven, the closed ones newest first, as the server orders them. */
const seven: RequestsResult = {
  ...requestsOutput,
  rows: [...requestsOutput.rows, closed(4), closed(3), closed(2), closed(1)],
};
/** The tool among the open palette's Verktyg (D167 item 3). */
const row = (page: Page) =>
  palette(page).getByRole('group', { name: 'Verktyg', exact: true }).getByRole('option').filter({ hasText: LABEL });
/** The list's rows on its page, named by Clew, its source: not the steps of the page's trail (D167 item 3). */
const listRows = (page: Page) =>
  page.getByRole('main').getByRole('list', { name: 'Clew', exact: true }).getByRole('listitem');
const serve = (page: Page, output: RequestsResult = seven) =>
  page.route('**/api/cap/clew.requests**', route =>
    route.fulfill({ json: { output, source: 'Clew', view: requestsSpec } }),
  );

test.describe('Beställningar och felanmälningar as a tool', () => {
  test.use({ viewport: desktop });

  test('a row under Verktyg in the band’s search, not a block on Start; its page lists every request in Clew’s words, the missing system named', async ({
    page,
    api,
  }) => {
    api.areas.push(requestArea);
    await serve(page);
    await open(page, '/');
    await expect(page.getByRole('heading', { name: 'Beställningar och felanmälningar' })).toHaveCount(0);
    // Listed as the palette opens, and found and opened by keyboard: the assistant's row first, the arrow down to it.
    const dialog = await openSearch(page);
    await expect(row(page)).toBeVisible();
    await page.keyboard.type(LABEL);
    await expect(dialog.getByRole('option').first()).toHaveText(`Fråga AI: «${LABEL}»`);
    await page.keyboard.press('ArrowDown');
    await expect(dialog.getByRole('combobox')).toHaveAttribute(
      'aria-activedescendant',
      (await row(page).getAttribute('id'))!,
    );
    await page.keyboard.press('Enter');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(PAGE);
    await expect(heading(page, 1, 'Beställningar och felanmälningar')).toBeVisible();
    // The page opens with its trail, Start and then the list (D167 item 3).
    await expect(trail(page).getByRole('link', { name: 'Start', exact: true })).toHaveAttribute('href', '/');
    await expect(trail(page)).toContainText('Beställningar och felanmälningar');
    const main = page.getByRole('main');
    const items = listRows(page);
    await expect(items).toHaveCount(7);
    // What waits on the person is the first row, marked in Clew's words for the shared state, the only row so marked;
    // the system's own word and the system's name are on every row.
    await expect(items.first()).toContainText('SD-26110042 · Behörighet, Beställning');
    await expect(items.first().getByText(REQUEST_STATE_WORDS['waiting-on-me'], { exact: true })).toBeVisible();
    await expect(main.getByText(REQUEST_STATE_WORDS['waiting-on-me'], { exact: true })).toHaveCount(1);
    await expect(items.first()).toContainText('IT-servicedesken');
    await expect(main.getByText('HR-servicedesken svarade inte.')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expectNoAxeViolations(page);
    // A request's name leads to the request's own page in the system it came from (D126 rule 1), never beside the list.
    await expect(main.getByRole('link', { name: 'SD-26110042 · Behörighet, Beställning' })).toHaveAttribute(
      'href',
      /^\/tools\/servicedesk\.request\?/,
    );
  });

  test('a tile on Alla verktyg under Clew’s own system leads to the list’s page, and Back returns to the tile', async ({
    page,
    api,
  }) => {
    api.areas.push(requestArea);
    await serve(page);
    await open(page, '/tools');
    const own = page.getByRole('region', { name: 'Clew' });
    const tile = own.getByRole('link', { name: LABEL, exact: true });
    await expect(tile).toHaveAttribute('href', `${PAGE}?from=%2Ftools`);
    await expect(own.getByText('Beställningar och felanmälningar', { exact: true })).toBeVisible();
    await tile.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(`${PAGE}?from=%2Ftools`);
    await expect(heading(page, 1, 'Beställningar och felanmälningar')).toBeVisible();
    // The page's way back leads to the tiles it was opened from.
    await expect(page.getByRole('main').locator('a[href="/tools"]').first()).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL('/tools');
    await expect(page.getByRole('region', { name: 'Clew' }).getByRole('link', { name: LABEL })).toBeFocused();
  });

  test('a person without a service desk has no such tool, in the search or on Alla verktyg', async ({ page, api }) => {
    api.menu = [];
    await open(page, '/');
    // No tool at all: the palette lists its places and no Verktyg, and nothing typed finds the list.
    const dialog = await openSearch(page);
    await expect(searchHit(page, 'Start')).toBeVisible();
    await expect(dialog.getByRole('group', { name: 'Verktyg', exact: true })).toHaveCount(0);
    await dialog.getByRole('combobox').fill(LABEL);
    await expect(dialog.getByRole('option').first()).toHaveText(`Fråga AI: «${LABEL}»`);
    await expect(searchHit(page, LABEL)).toHaveCount(0);
    await open(page, '/tools');
    await expect(page.getByRole('main').getByRole('link', { name: LABEL })).toHaveCount(0);
  });

  test('when no system answers the list’s page says so and can be tried again, never that there is nothing', async ({
    page,
    api,
  }) => {
    api.areas.push(requestArea);
    let down = true;
    await page.route('**/api/cap/clew.requests**', route =>
      down
        ? route.fulfill({
            status: 400,
            json: { error: 'Inget av systemen för beställningar och felanmälningar svarar just nu.' },
          })
        : route.fulfill({ json: { output: requestsOutput, source: 'Clew', view: requestsSpec } }),
    );
    await open(page, PAGE);
    const main = page.getByRole('main');
    await expect(
      main.getByText('Inget av systemen för beställningar och felanmälningar svarar just nu.'),
    ).toBeVisible();
    await expect(listRows(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
    down = false;
    await main.getByRole('button', { name: 'Försök igen' }).click();
    await expect(listRows(page)).toHaveCount(3);
  });
});

test.describe('1.4.10: Beställningar och felanmälningar at 320 px', () => {
  test('the tool is found from the band’s search icon, and the list’s page reflows', async ({ page, api }) => {
    api.areas.push(requestArea);
    await serve(page);
    await page.setViewportSize(narrow);
    await open(page, '/');
    await goTo(page, LABEL);
    await expect(page).toHaveURL(PAGE);
    const main = page.getByRole('main');
    await expect(main.getByRole('link', { name: 'SD-26110042 · Behörighet, Beställning' })).toBeVisible();
    await expect(main.getByText('HR-servicedesken svarade inte.')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
