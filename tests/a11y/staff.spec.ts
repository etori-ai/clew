import type { Locator, Page } from '@playwright/test';
import { resolve } from 'node:path';
import type { EntityRef } from '@clew/contracts';
import {
  SITE,
  type MockApi,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
  personButton,
  phone,
  reflowProblems,
  test,
} from './support';
import { PRESENCE_LENS, TALK_LENS } from './data';

/**
 * Personal as one register (D126 rule 8, board Personal; D94, D97): the title with the unit and the count, the search
 * at the end of its line, the views of the same people as tabs that are links with their own address (Medarbetare, a
 * tab per lens an administrator offers, Kompetens, Introduktion och avslut), then the table: the name as the link to the
 * person (avatar, name, title), the columns an administrator chose with their source under the label, "Just nu" and the
 * row's menu, which opens the action dialog; nothing is created before its last button (rule 4). Old addresses that
 * drew a person, their cards or a talk over the list lead to the person's page. Keyboard, structure, axe and reflow.
 *
 * The mock (`data.ts`): Bergsåkers skola with Anna, Erik, Johan, Karin and Maria; Närvaro from Personalsystemet and
 * Nästa samtal from Utvecklingssamtal (Clew's own) as columns; the lenses Utvecklingssamtal and Frånvaro; Boka samtal
 * and Registrera frånvaro as actions; a work item for Erik and for Johan to act on and a proposal for Karin.
 */
const LENS = `/staff?show=${TALK_LENS}`;
const row = (page: Page | Locator, name: string) => page.getByRole('row').filter({ hasText: name });
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Personal' });
/** A unit's pager: named for the unit where the reader has several, plainly where the register is one unit. */
const pager = (page: Page, unit?: string) =>
  page.getByRole('navigation', {
    name: unit ? `Sidor med medarbetare på ${unit}` : 'Sidor med medarbetare',
    exact: true,
  });
const rows = (within: Page | Locator) => within.locator('tbody tr');
/** `n` more people of a unit, named by the unit and their number: "Skolperson 07" is `skola-07`, `skola.07` to a source. */
const more = (unit: string, label: string, n: number): EntityRef[] =>
  Array.from({ length: n }, (_, i) => {
    const no = String(i + 1).padStart(2, '0');
    return {
      kind: 'person',
      key: `${unit}-${no}`,
      sourceKey: `${unit}.${no}`,
      name: `${label} ${no}`,
      detail: 'Lärare',
      id: `${unit}-${no}`,
    };
  });
/**
 * Two units that each hold more than a page (a page is twenty people unless the reader chooses otherwise): the school
 * with its five and twenty more, two pages, and forty-five at Fritids, three.
 */
function crowd(api: MockApi) {
  api.entityList.groups[0]!.entities.push(...more('skola', 'Skolperson', 20));
  api.entityList.groups.push({ id: 'unit-fritids', label: 'Fritids', entities: more('fritids', 'Fritidsperson', 45) });
}

test.describe('Personal', () => {
  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const)
    test.describe(layout, () => {
      test.use({ viewport });
      for (const [what, path] of [
        ['Medarbetare', '/staff'],
        ['a lens', LENS],
      ] as const)
        test(`${what} has no axe violations and every focus stop is marked`, async ({ page, api: _ }) => {
          await open(page, path);
          await expect(page.getByRole('heading', { level: 1, name: 'Personal' })).toBeVisible();
          await expect(page.getByRole('link', { name: 'Johan Byström' })).toBeVisible();
          await expectNoAxeViolations(page);
          const { unmarked } = await hiddenFocusStops(page);
          expect(unmarked).toEqual([]);
        });
    });

  test.describe('desktop', () => {
    test.use({ viewport: desktop });
    test('a published portrait appears in the register and on the person’s page alongside their name', async ({
      page,
      api,
    }) => {
      api.hasPhoto = true;
      const johan = api.entityList.groups.flatMap(g => g.entities).find(p => p.key === 'johan')!;
      johan.hasPhoto = true;
      await page.route('**/api/people/*/photo', route =>
        route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') }),
      );
      await open(page, '/staff');
      const headerImage = personButton(page).locator('img[src="/api/people/testperson/photo"]');
      await expect(headerImage).toBeVisible();
      await expect(row(page, 'Anna Lindqvist').locator('.astryx-avatar-fallback')).toBeVisible();
      const personRow = row(page, 'Johan Byström');
      await expect(personRow.locator('img[src="/api/people/johan/photo"]')).toBeVisible();
      await personRow.getByRole('link', { name: 'Johan Byström' }).click();
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { name: 'Johan Byström', level: 1 })).toBeVisible();
      await expect(main.locator('img[src="/api/people/johan/photo"]')).toBeVisible();
    });

    test('a manager reaches it from the rail and sees the register: the line under the title, the tabs, the columns, the name as the link', async ({
      page,
      api: _,
    }) => {
      await open(page, '/');
      await page.getByRole('link', { name: 'Personal', exact: true }).click();
      await expect(page).toHaveURL(/\/staff$/);
      await expect(page).toHaveTitle(`Personal · ${SITE}`);
      await expect(page.getByRole('link', { name: 'Personal', exact: true })).toHaveAttribute('aria-current', 'page');
      await expect(page.getByText('Bergsåkers skola · 5 medarbetare', { exact: true })).toBeVisible();
      // The views of the same people as tabs, each a link; Medarbetare is the current one.
      const strip = tabs(page);
      await expect(strip.getByRole('link', { name: 'Medarbetare', exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expect(strip.getByRole('link', { name: /^Utvecklingssamtal/ })).toHaveAttribute('href', LENS);
      await expect(strip.getByRole('link', { name: 'Frånvaro' })).toHaveAttribute(
        'href',
        `/staff?show=${PRESENCE_LENS}`,
      );
      const table = page.getByRole('table');
      await expect(table.getByRole('columnheader')).toHaveText([
        'Namn',
        'NärvaroPersonalsystemet',
        'Nästa samtalUtvecklingssamtal',
        'Just nu',
        'Åtgärder',
      ]);
      // The name is the link to the person (board Personal), the title under it without the unit the page names.
      await expect(page.getByRole('link', { name: 'Johan Byström' })).toHaveAttribute(
        'href',
        '/people/johan?from=%2Fstaff',
      );
      await expect(row(page, 'Johan Byström').getByText('Lärare 4–6', { exact: true })).toBeVisible();
      await expect(row(page, 'Johan Byström').locator('.astryx-avatar')).toHaveAttribute('aria-hidden', 'true');
      await expect(row(page, 'Erik Sandström').getByText('Sjuk · dag 1', { exact: true })).toBeVisible();
      // "Just nu": the one work item about the person is a link to the item's own page, with the register as its way back.
      await expect(row(page, 'Johan Byström').getByRole('link', { name: '1 att agera på' })).toHaveAttribute(
        'href',
        '/items/samtal-svar?from=%2Fstaff',
      );
      await expect(row(page, 'Johan Byström').getByText('2 försenade', { exact: true })).toBeVisible();
      // Five people are one page: there is nothing to step through.
      await expect(pager(page)).toHaveCount(0);
    });

    test('a lens is a tab with its own address: Back returns to Medarbetare, and the list is its view, sorted by need', async ({
      page,
      api: _,
    }) => {
      await open(page, '/staff');
      const strip = tabs(page);
      const lens = strip.getByRole('link', { name: /^Utvecklingssamtal/ });
      // What needs the reader under the lens is counted on its tab.
      await expect(lens.locator('.astryx-badge')).toBeVisible();
      await lens.click();
      await expect(page).toHaveURL(LENS);
      await expect(page).toHaveTitle(`Utvecklingssamtal · Personal · ${SITE}`);
      await expect(lens).toHaveAttribute('aria-current', 'true');
      await expect(lens).toBeFocused();
      // The person whose talk is missing comes first.
      await expect(page.getByRole('row').nth(1)).toContainText('Karin Lindqvist');
      await page.goBack();
      await expect(page).toHaveURL('/staff');
      await expect(strip.getByRole('link', { name: 'Medarbetare', exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
    });

    test('a figure on Hem that opens a lens leads to Personal’s tab for it, a name there to the person’s tab, Personal marked throughout (D126 rules 1 and 8)', async ({
      page,
      api,
    }) => {
      api.views.push({ capability: PRESENCE_LENS, title: 'Frånvaro', kind: 'list' });
      api.areas.push({
        id: 'presence',
        title: 'Frånvaro',
        connector: 'hr',
        source: 'Personalsystemet',
        figure: {
          label: 'Frånvaro i dag',
          value: '2',
          tone: 'alert',
          opens: { capability: PRESENCE_LENS, title: 'Frånvaro' },
        },
        needsYou: 0,
        waiting: 0,
        urgency: null,
        standing: [],
        schedules: [],
      });
      await open(page, '/');
      const rail = page
        .getByRole('navigation', { name: 'Mina sidor', exact: true })
        .getByRole('link', { name: 'Personal', exact: true });
      const tile = page.getByRole('region', { name: /^Läget/ }).getByRole('link', { name: /Frånvaro i dag/ });
      await tile.focus();
      await page.keyboard.press('Enter');
      // The lens's read is Personal's tab for it, never a page of its own (D126 rule 8).
      await expect(page).toHaveURL(`/staff?show=${PRESENCE_LENS}`);
      await expect(rail).toHaveAttribute('aria-current', 'page');
      await expect(tabs(page).getByRole('link', { name: 'Frånvaro', exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
      // A name under the lens leads to the person's tab for that lens, with the lens as the way back.
      const name = page.getByRole('link', { name: 'Johan Byström', exact: true });
      await expect(name).toHaveAttribute(
        'href',
        `/people/johan?section=${PRESENCE_LENS}&from=${encodeURIComponent(`/staff?show=${PRESENCE_LENS}`)}`,
      );
      await name.click();
      await expect(
        page.getByRole('navigation', { name: 'Om Johan Byström' }).getByRole('link', { name: 'Frånvaro', exact: true }),
      ).toHaveAttribute('aria-current', 'true');
      await expect(page.getByRole('main').getByRole('region', { name: 'Frånvaro', exact: true })).toBeVisible();
      await expect(rail).toHaveAttribute('aria-current', 'page');
      await expectNoAxeViolations(page);
    });

    test('the search narrows the rows by name, never in the address or a way back, and says when nobody is found', async ({
      page,
      api: _,
    }) => {
      await open(page, '/staff');
      const search = page.getByRole('searchbox', { name: 'Sök medarbetare' });
      await search.fill('karin');
      await expect(page.getByText('Ingen medarbetare på enheten', { exact: true })).toHaveCount(0);
      await expect(search).toBeFocused();
      // The words are a person's name: they stay with the page, never in its address, which access logs and the
      // browser's history keep, nor in the way back the person's page is given (D100 item 5; WD-M4).
      await expect(page.getByRole('row')).toHaveCount(2);
      await expect(page).toHaveURL('/staff');
      await expect(row(page, 'Karin Lindqvist')).toBeVisible();
      await expect(page.getByRole('link', { name: 'Karin Lindqvist', exact: true })).toHaveAttribute(
        'href',
        /from=%2Fstaff$/,
      );
      await search.press('End');
      await page.keyboard.type('x');
      await expect(page.getByRole('heading', { level: 2, name: 'Ingen medarbetare heter så' })).toBeVisible();
      await expect(search).toBeFocused();
      await page.keyboard.press('Backspace');
      await expect(row(page, 'Karin Lindqvist')).toBeVisible();
      await expect(search).toBeFocused();
      await search.fill('zzz');
      await expectNoAxeViolations(page);
      await page.getByRole('button', { name: 'Visa alla' }).click();
      await expect(page).toHaveURL('/staff');
      await expect(page.getByRole('row')).toHaveCount(6);
      await expect(search).toBeFocused();
    });

    test('the overview counts overlapping memberships once and includes each configured lens', async ({
      page,
      api,
    }) => {
      const [school] = api.entityList.groups;
      const anna = school!.entities.find(person => person.key === 'anna')!;
      api.entityList.groups.push({ id: 'unit-fritids', label: 'Fritids', entities: [anna] });
      const talks = api.entityList.lenses.find(lens => lens.capability === TALK_LENS)!;
      for (const [capability, title] of [
        ['followup.plans', 'Planer'],
        ['followup.meetings', 'Uppföljningar'],
      ] as const) {
        api.entityList.lenses.push({ ...talks, capability, title });
        api.entityRows[capability] = { capability, status: 'ok', rows: [{ key: anna.sourceKey, state: 'Saknas' }] };
      }
      await open(page, '/staff');
      await expect(page.getByText('2 enheter · 5 medarbetare', { exact: true })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Medarbetare 5', exact: true })).toBeVisible();
      await expect(
        page.getByRole('link', { name: /Uppföljningar, 1 med varningsmarkering, Uppgifter för \d av 5/ }),
      ).toHaveAttribute('href', '/staff?show=followup.meetings');
    });

    test('the unit filter scopes the register, figures and lens tabs and combines with name search', async ({
      page,
      api,
    }) => {
      const [school] = api.entityList.groups;
      const anna = school!.entities.find(person => person.key === 'anna')!;
      api.entityList.groups.push({ id: 'unit-fritids', label: 'Fritids', entities: [anna] });
      await open(page, '/staff');
      const unit = page.getByRole('combobox', { name: 'Enhet' });
      const schoolCard = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });

      await expect(unit).toContainText('Alla enheter');
      await expect(schoolCard).toBeVisible();
      await expect(fritids.getByText('1 medarbetare', { exact: true })).toBeVisible();
      await unit.press('Enter');
      await expect(page.getByRole('option', { name: 'Fritids', exact: true })).toBeVisible();
      await page.keyboard.press('End');
      await page.keyboard.press('Enter');
      await expect(unit).toBeFocused();
      await expect(page).toHaveURL('/staff?unit=unit-fritids');
      await expect(schoolCard).toHaveCount(0);
      await expect(fritids.getByRole('link', { name: anna.name, exact: true })).toBeVisible();
      await expect(page.getByRole('group', { name: 'Medarbetare 1', exact: true })).toBeVisible();
      await expectNoAxeViolations(page);

      await page.getByRole('searchbox', { name: 'Sök medarbetare' }).fill('karin');
      await expect(page.getByRole('heading', { name: 'Ingen medarbetare heter så' })).toBeVisible();
      await page.getByRole('button', { name: 'Rensa sökning' }).click();
      await expect(fritids).toBeVisible();
      await tabs(page)
        .getByRole('link', { name: /^Utvecklingssamtal/ })
        .click();
      await expect(page).toHaveURL(`${LENS}&unit=unit-fritids`);
      await expect(schoolCard).toHaveCount(0);
      await expect(fritids).toBeVisible();
      await page.reload();
      await expect(unit).toContainText('Fritids');
      await tabs(page).getByRole('link', { name: 'Medarbetare', exact: true }).click();

      await unit.click();
      await page.getByRole('option', { name: 'Alla enheter', exact: true }).click();
      await expect(page).toHaveURL('/staff');
      await expect(unit).toContainText('Alla enheter');
      await expect(schoolCard).toBeVisible();
      await expect(fritids).toBeVisible();
    });

    test('each unit comes twenty people at a time under its own pager, so every unit stands on the page, and the page size is chosen', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      await expect(page.getByText('2 enheter · 70 medarbetare', { exact: true })).toBeVisible();
      // Both units are on the page with their first twenty, each card counting everybody on its unit.
      await expect(rows(school)).toHaveCount(20);
      await expect(rows(fritids)).toHaveCount(20);
      await expect(school.getByText('25 medarbetare', { exact: true })).toBeVisible();
      await expect(fritids.getByText('45 medarbetare', { exact: true })).toBeVisible();
      // Each unit's pager stands in its card, named for the unit.
      const fritidsPages = fritids.getByRole('navigation', { name: 'Sidor med medarbetare på Fritids', exact: true });
      await expect(fritidsPages.getByRole('button', { name: 'Gå till sida 1' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(pager(page, 'Bergsåkers skola').getByRole('button', { name: 'Gå till sida 2' })).toBeVisible();
      await expect(pager(page, 'Bergsåkers skola').getByRole('button', { name: 'Gå till sida 3' })).toHaveCount(0);
      // A step in one unit moves that unit alone.
      const next = fritidsPages.getByRole('button', { name: 'Gå till nästa sida' });
      await next.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/staff?page=unit-fritids%3A2');
      await expect(fritidsPages.getByRole('button', { name: 'Gå till sida 2' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(rows(fritids)).toHaveCount(20);
      await expect(rows(fritids).first()).toContainText('Fritidsperson 21');
      await expect(rows(school)).toHaveCount(20);
      await expect(rows(school).first()).toContainText('Anna Lindqvist');
      // Each row says where it stands in its unit, not on the page.
      await expect(fritids.getByRole('table')).toHaveAttribute('aria-rowcount', '45');
      await expect(rows(fritids).first()).toHaveAttribute('aria-rowindex', '21');
      await expect(school.getByRole('table')).toHaveAttribute('aria-rowcount', '25');
      await expect(rows(school).first()).toHaveAttribute('aria-rowindex', '1');
      // The step is taken at the foot of the unit and read from its head: its heading is in view, the focus where it was.
      await expect(fritids.getByRole('heading', { name: 'Fritids', exact: true })).toBeInViewport();
      await expect(next).toBeFocused();
      await expectNoAxeViolations(page);
      // The other unit keeps its own page beside it, and a person's way back holds both.
      await pager(page, 'Bergsåkers skola').getByRole('button', { name: 'Gå till sida 2' }).click();
      const both = '/staff?page=unit-fritids%3A2&page=unit-skola%3A2';
      await expect(page).toHaveURL(both);
      await expect(rows(school)).toHaveCount(5);
      await expect(rows(school).first()).toContainText('Skolperson 16');
      await expect(rows(fritids).first()).toContainText('Fritidsperson 21');
      await expect(page.getByRole('link', { name: 'Fritidsperson 21', exact: true })).toHaveAttribute(
        'href',
        `/people/fritids-21?from=${encodeURIComponent(both)}`,
      );
      // More on a page, by choice: the size is the register's, in the address, every unit from its first page, and the
      // tabs keep it. A unit that now fits one page keeps its pager, where the size is chosen back.
      const size = fritidsPages.getByRole('combobox', { name: 'Objekt per sida' });
      await size.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('option', { name: '50', exact: true }).click();
      await expect(page).toHaveURL('/staff?size=50');
      await expect(rows(school)).toHaveCount(25);
      await expect(rows(fritids)).toHaveCount(45);
      await expect(fritidsPages.getByRole('button', { name: 'Gå till sida 2' })).toHaveCount(0);
      await expect(pager(page, 'Bergsåkers skola').getByRole('combobox', { name: 'Objekt per sida' })).toBeVisible();
      await expect(tabs(page).getByRole('link', { name: /^Utvecklingssamtal/ })).toHaveAttribute(
        'href',
        `${LENS}&size=50`,
      );
      // One choice is one step back, though the pager asks for the first page as well.
      await page.goBack();
      await expect(page).toHaveURL(both);
      await expect(rows(school)).toHaveCount(5);
      // A unit chosen in the filter is another list, from its first page, and its page is the number alone.
      await page.getByRole('combobox', { name: 'Enhet' }).click();
      await page.getByRole('option', { name: 'Fritids', exact: true }).click();
      await expect(page).toHaveURL('/staff?unit=unit-fritids');
      await expect(school).toHaveCount(0);
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
      await fritidsPages.getByRole('button', { name: 'Gå till sida 3' }).click();
      await expect(page).toHaveURL('/staff?unit=unit-fritids&page=3');
      await expect(rows(fritids)).toHaveCount(5);
      // A page past the end, which an old link may name, shows the unit's last one; an address that means nothing,
      // the first of every unit.
      await open(page, '/staff?page=unit-fritids%3A9');
      await expect(rows(fritids)).toHaveCount(5);
      await expect(fritidsPages.getByRole('button', { name: 'Gå till sida 3' })).toHaveAttribute(
        'aria-current',
        'page',
      );
      await expect(rows(school)).toHaveCount(20);
      await open(page, '/staff?page=x&page=9&size=7');
      await expect(rows(school)).toHaveCount(20);
      await expect(rows(fritids)).toHaveCount(20);
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
    });

    test('turning Fritids fetches only Fritids and changing the unit hides the old unit actions while waiting', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      await expect(rows(school)).toHaveCount(20);
      const initialKeys = api.entityList.groups.flatMap(g => g.entities.slice(0, 20).map(e => e.key));
      expect(api.entityRowsAsked.map(q => q.keys)).toEqual([initialKeys, initialKeys]);
      const before = api.entityRowsAsked.length;
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till nästa sida' }).click();
      await expect(rows(fritids).first()).toContainText('Fritidsperson 21');
      expect(api.entitySelects).toEqual([{ pageUnit: 'unit-fritids', pages: [{ group: 'unit-fritids', page: 2 }] }]);
      expect(api.entityRowsAsked.slice(before).map(q => q.keys)).toEqual(
        [1, 2].map(() => api.entityList.groups[1]!.entities.slice(20, 40).map(e => e.key)),
      );
      let release!: () => void;
      api.entityListHold = new Promise<void>(resolve => {
        release = resolve;
      });
      try {
        await page.getByRole('combobox', { name: 'Enhet' }).click();
        await page.getByRole('option', { name: 'Fritids', exact: true }).click();
        await expect.poll(() => api.entitySelects.at(-1)?.group).toBe('unit-fritids');
        await expect(school).toHaveCount(0);
        await expect(page.getByRole('combobox', { name: 'Enhet' })).toContainText('Fritids');
      } finally {
        release();
      }
      await expect(rows(fritids)).toHaveCount(20);
    });
    test('a step to another page shows at once while its people are on their way: the pager stands on the page stepped to, the unit says it is busy, and the page before stands', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      const pages = pager(page, 'Fritids');
      await expect(rows(fritids)).toHaveCount(20);
      await expect(fritids).not.toHaveAttribute('aria-busy', 'true');
      let release!: () => void;
      api.entityListHold = new Promise<void>(resolve => (release = resolve));
      const next = pages.getByRole('button', { name: 'Gå till nästa sida' });
      await next.click();
      await expect
        .poll(() => api.entitySelects.at(-1))
        .toEqual({ pageUnit: 'unit-fritids', pages: [{ group: 'unit-fritids', page: 2 }] });
      // The step is taken and said (Astryx's pager says the page aloud): the pager is on the second page, the unit is
      // busy, and its first people stand until the next are there. The other unit waits for nothing.
      await expect(pages.getByRole('button', { name: 'Gå till sida 2' })).toHaveAttribute('aria-current', 'page');
      await expect(pages.getByRole('button', { name: 'Gå till sida 1' })).not.toHaveAttribute('aria-current', 'page');
      await expect(fritids).toHaveAttribute('aria-busy', 'true');
      await expect(school).not.toHaveAttribute('aria-busy', 'true');
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
      await expect(rows(fritids)).toHaveCount(20);
      await expect.poll(() => announcements(page)).toContain('Sida 2 av 3');
      await expect(next).toBeFocused();
      await expectNoAxeViolations(page);
      // A second step before the answer builds on the first: the pager is on the third page, the last.
      await next.click();
      await expect(pages.getByRole('button', { name: 'Gå till sida 3' })).toHaveAttribute('aria-current', 'page');
      await expect(page).toHaveURL('/staff?page=unit-fritids%3A3');
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
      release();
      await expect(rows(fritids).first()).toContainText('Fritidsperson 41');
      await expect(rows(fritids)).toHaveCount(5);
      await expect(fritids).not.toHaveAttribute('aria-busy', 'true');
      await expect(pages.getByRole('button', { name: 'Gå till sida 3' })).toHaveAttribute('aria-current', 'page');
    });
    test('a bookmark reads the requested unit pages directly and can turn one back to its first page', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff?page=unit-fritids:2&page=unit-skola:2');
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      await expect(rows(fritids).first()).toContainText('Fritidsperson 21');
      await expect(rows(school)).toHaveCount(5);
      expect(api.entitySelects).toEqual([
        {
          pages: [
            { group: 'unit-fritids', page: 2 },
            { group: 'unit-skola', page: 2 },
          ],
        },
      ]);
      expect(api.entityRowsAsked.map(r => r.keys.length)).toEqual([25, 25]);
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till föregående sida' }).click();
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
      expect(api.entitySelects.at(-1)).toEqual({
        pageUnit: 'unit-fritids',
        pages: [{ group: 'unit-fritids', page: 1 }],
      });
      await expect(rows(school)).toHaveCount(5);
    });
    test('a membership change between unit requests refreshes the counts and visible rows together', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const removed = api.entityList.groups[0]!.entities[0]!;
      await expect(row(school, removed.name)).toBeVisible();
      api.entityList.groups[0]!.entities.shift();
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till nästa sida' }).click();
      await expect(page.getByText('2 enheter · 69 medarbetare', { exact: true })).toBeVisible();
      await expect(row(school, removed.name)).toHaveCount(0);
      await expect(rows(page.getByRole('region', { name: 'Fritids', exact: true })).first()).toContainText(
        'Fritidsperson 21',
      );
      expect(api.entitySelects.at(-1)).toEqual({ pages: [{ group: 'unit-fritids', page: 2 }] });
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till föregående sida' }).click();
      await expect(rows(page.getByRole('region', { name: 'Fritids', exact: true })).first()).toContainText(
        'Fritidsperson 01',
      );
      await expect(row(school, removed.name)).toHaveCount(0);
      await expect(page.getByText('2 enheter · 69 medarbetare', { exact: true })).toBeVisible();
    });
    test('the search looks through everybody, never one page, and what it finds starts from the first page', async ({
      page,
      api,
    }) => {
      // One unit, where the search field stands in the unit's card: forty-five people, three pages.
      api.entityList.groups[0]!.entities.push(...more('skola', 'Skolperson', 40));
      await open(page, '/staff?page=3');
      await expect(page.getByText('Bergsåkers skola · 45 medarbetare', { exact: true })).toBeVisible();
      await expect(rows(page)).toHaveCount(5);
      // Karin is on the first page. The words find her from the third, and the address forgets the page, never holds them.
      await expect(row(page, 'Karin Lindqvist')).toHaveCount(0);
      const search = page.getByRole('searchbox', { name: 'Sök medarbetare' });
      // The answer to the words is held back. Until it is there the third page stands: the first page without the
      // words is neither asked for nor drawn in between.
      let release!: () => void;
      api.entityListHold = new Promise<void>(resolve => (release = resolve));
      const unsearched = () => api.entityReads.filter(read => read === '/entities/person').length;
      const before = unsearched();
      await search.pressSequentially('karin');
      await expect.poll(() => api.entitySelects.at(-1)).toEqual({ words: 'karin' });
      await expect(page).toHaveURL('/staff');
      await expect(rows(page)).toHaveCount(5);
      await expect(row(page, 'Karin Lindqvist')).toHaveCount(0);
      expect(unsearched()).toBe(before);
      expect(api.entitySelects.filter(select => !select.words && !select.page)).toEqual([]);
      release();
      await expect(row(page, 'Karin Lindqvist')).toBeVisible();
      await expect(rows(page)).toHaveCount(1);
      await expect(page).toHaveURL('/staff');
      await expect(search).toBeFocused();
      // What fits one page has no pager.
      await expect(pager(page)).toHaveCount(0);
      // Words that leave more than a page are paged themselves, and a step to the next page keeps them.
      await search.fill('skolperson');
      await expect(rows(page)).toHaveCount(20);
      await expect(pager(page).getByRole('button', { name: 'Gå till sida 3' })).toHaveCount(0);
      await pager(page).getByRole('button', { name: 'Gå till sida 2' }).click();
      await expect(page).toHaveURL('/staff?page=2');
      await expect(search).toHaveValue('skolperson');
      await expect(rows(page)).toHaveCount(20);
      await expect(row(page, 'Skolperson 40')).toBeVisible();
      // New words on a later page are read from the first one.
      await search.fill('skolperson 0');
      await expect(page).toHaveURL('/staff');
      await expect(rows(page)).toHaveCount(13);
      // Nobody found: the unit's card says so, with nothing to step through.
      await search.fill('zzz');
      await expect(page.getByRole('heading', { level: 2, name: 'Ingen medarbetare heter så' })).toBeVisible();
      await expect(pager(page)).toHaveCount(0);
      await expectNoAxeViolations(page);
      await page.getByRole('button', { name: 'Visa alla' }).click();
      await expect(rows(page)).toHaveCount(20);
      await expect(pager(page).getByRole('button', { name: 'Gå till sida 3' })).toBeVisible();
      await expect(search).toBeFocused();
    });

    test('among several units the words look through every unit, and each starts from its first page', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff?page=unit-fritids%3A3&page=unit-skola%3A2');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      await expect(rows(fritids)).toHaveCount(5);
      await expect(rows(school)).toHaveCount(5);
      // The words are on both units and on pages that are not drawn: two at the school, four at Fritids.
      const search = page.getByRole('searchbox', { name: 'Sök medarbetare' });
      await search.pressSequentially('person 9');
      await expect(page).toHaveURL('/staff');
      await expect(rows(school)).toHaveText([/Skolperson 09/, /Skolperson 19/]);
      await expect(rows(fritids)).toHaveText([
        /Fritidsperson 09/,
        /Fritidsperson 19/,
        /Fritidsperson 29/,
        /Fritidsperson 39/,
      ]);
      await expect(school.getByText('2 medarbetare', { exact: true })).toBeVisible();
      // What a unit holds of them fits a page: neither has anything to step through.
      await expect(pager(page, 'Bergsåkers skola')).toHaveCount(0);
      await expect(pager(page, 'Fritids')).toHaveCount(0);
      // Words that only one unit answers leave that unit's card alone.
      await search.fill('fritidsperson');
      await expect(school).toHaveCount(0);
      await expect(rows(fritids)).toHaveCount(20);
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till sida 3' }).click();
      await expect(page).toHaveURL('/staff?page=unit-fritids%3A3');
      await expect(search).toHaveValue('fritidsperson');
      await expect(rows(fritids)).toHaveCount(5);
    });

    test('the server searches and cuts the pages: the words reach it once and stand in no address, each source is asked about the people drawn alone, and the list before stands until the answer is there and is said', async ({
      page,
      api,
    }) => {
      // One unit of forty-five: three pages of the directory's order.
      api.entityList.groups[0]!.entities.push(...more('skola', 'Skolperson', 40));
      await open(page, '/staff');
      await expect(rows(page)).toHaveCount(20);
      // Each chosen source was asked about the twenty people drawn, by Clew's key, and never about the forty-five.
      const firstPage = api.entityList.groups[0]!.entities.slice(0, 20).map(e => e.key);
      await expect
        .poll(() => api.entityRowsAsked.map(a => a.capability).sort())
        .toEqual([PRESENCE_LENS, TALK_LENS].sort());
      for (const asked of api.entityRowsAsked) expect(asked.keys).toEqual(firstPage);
      // The answer to the search is held back: the list before stands, and the field says that it waits.
      let release!: () => void;
      api.entityListHold = new Promise<void>(resolve => (release = resolve));
      const search = page.getByRole('searchbox', { name: 'Sök medarbetare' });
      await search.fill('Skolperson  4');
      await expect(search).toHaveAttribute('aria-busy', 'true');
      await expect.poll(() => api.entitySelects).toEqual([{ words: 'Skolperson 4' }]);
      await expect(rows(page)).toHaveCount(20);
      await expect(row(page, 'Anna Lindqvist')).toBeVisible();
      release();
      // Five of the forty-five hold both words, on all three pages of the directory's order; none was in the browser.
      await expect(rows(page)).toHaveText([
        /Skolperson 04/,
        /Skolperson 14/,
        /Skolperson 24/,
        /Skolperson 34/,
        /Skolperson 40/,
      ]);
      await expect(search).not.toHaveAttribute('aria-busy', 'true');
      await expect(search).toBeFocused();
      await expect.poll(() => announcements(page)).toContain('5 träffar bland medarbetarna');
      // The words are a person's name: asked once, in the request's body, and in no address the mock was read at.
      expect(api.entitySelects).toEqual([{ words: 'Skolperson 4' }]);
      await expect(page).toHaveURL('/staff');
      expect(api.entityReads.filter(read => /skolperson/i.test(read))).toEqual([]);
      // The sources are asked again about the five that are drawn, and nobody else.
      const found = ['skola-04', 'skola-14', 'skola-24', 'skola-34', 'skola-40'];
      expect(api.entityRowsAsked.slice(-2).map(a => a.keys)).toEqual([found, found]);
      // Nobody found is said too, by the empty state in the rows' place, once.
      await search.fill('zzz');
      await expect(page.getByRole('heading', { level: 2, name: 'Ingen medarbetare heter så' })).toBeVisible();
      await expect
        .poll(async () => (await announcements(page)).filter(said => said.includes('Ingen medarbetare heter så')))
        .toEqual(['Ingen medarbetare heter så Sök på en del av förnamnet eller efternamnet.']);
    });

    test('someone on two of the reader’s units stands under both and is one hit of a search', async ({ page, api }) => {
      const anna = api.entityList.groups[0]!.entities.find(person => person.key === 'anna')!;
      api.entityList.groups.push({
        id: 'unit-fritids',
        label: 'Fritids',
        entities: [anna, ...more('fritids', 'Fritidsperson', 3)],
      });
      await open(page, '/staff');
      await expect(page.getByText('2 enheter · 8 medarbetare', { exact: true })).toBeVisible();
      await page.getByRole('searchbox', { name: 'Sök medarbetare' }).fill('anna');
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      await expect(rows(school)).toHaveText([/Anna Lindqvist/]);
      await expect(rows(fritids)).toHaveText([/Anna Lindqvist/]);
      await expect.poll(() => announcements(page)).toContain('1 träff bland medarbetarna');
    });

    test('a lens orders a whole unit by need before its pages are cut, and a tab opens every unit at its first page', async ({
      page,
      api,
    }) => {
      crowd(api);
      // The school's last person in the directory's order has no talk booked: by need they stand beside Karin.
      api.entityRows[TALK_LENS]!.rows.push({ key: 'skola.20', state: 'Saknas', next: 'Inte bokat', open: 'Inga' });
      await open(page, LENS);
      const school = page.getByRole('region', { name: 'Bergsåkers skola', exact: true });
      const fritids = page.getByRole('region', { name: 'Fritids', exact: true });
      await expect(rows(school)).toHaveCount(20);
      await expect(rows(fritids)).toHaveCount(20);
      await expect(rows(school).nth(0)).toContainText('Karin Lindqvist');
      await expect(rows(school).nth(1)).toContainText('Skolperson 20');
      // Those the source has no row for come last, so the school's nineteenth is on its next page.
      await expect(row(page, 'Skolperson 19')).toHaveCount(0);
      await pager(page, 'Bergsåkers skola').getByRole('button', { name: 'Gå till nästa sida' }).click();
      await expect(page).toHaveURL(`${LENS}&page=unit-skola%3A2`);
      await expect(row(page, 'Skolperson 19')).toBeVisible();
      await expect(rows(fritids).first()).toContainText('Fritidsperson 01');
      await expectNoAxeViolations(page);
      await tabs(page).getByRole('link', { name: 'Medarbetare', exact: true }).click();
      await expect(page).toHaveURL('/staff');
      await expect(rows(school).first()).toContainText('Anna Lindqvist');
      await expect(pager(page, 'Bergsåkers skola').getByRole('button', { name: 'Gå till sida 1' })).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    test("the row's menu is named for the person and grouped by source, and its talk leads to the person's talk tab", async ({
      page,
      api: _,
    }) => {
      await open(page, LENS);
      await page.getByRole('button', { name: 'Åtgärder för Karin Lindqvist' }).click();
      const menu = page.getByRole('menu', { name: 'Åtgärder för Karin Lindqvist' });
      await expect(menu.getByRole('menuitem', { name: 'Registrera frånvaro' })).toBeVisible();
      await expect(menu.getByRole('menuitem', { name: 'Öppna samtalet' })).toHaveAttribute(
        'href',
        `/people/karin?section=${TALK_LENS}&from=${encodeURIComponent(LENS)}`,
      );
      await page.keyboard.press('Escape');
    });

    test('a propose from a row’s menu opens the action dialog, and nothing is started before its last button (D126 rule 4)', async ({
      page,
      api,
    }) => {
      await open(page, '/staff');
      const menuButton = page.getByRole('button', { name: 'Åtgärder för Karin Lindqvist' });
      await menuButton.click();
      await page.getByRole('menuitem', { name: 'Registrera frånvaro' }).click();
      const dialog = page.getByRole('dialog', { name: 'Registrera frånvaro' });
      await expect(dialog).toBeVisible();
      await expect(dialog.getByText('Personalsystemet · Karin Lindqvist')).toBeVisible();
      expect(api.entityStarts).toEqual([]);
      await expect(page).toHaveURL('/staff');
      await expectNoAxeViolations(page);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(menuButton).toBeFocused();
      expect(api.entityStarts).toEqual([]);
      await menuButton.click();
      await page.getByRole('menuitem', { name: 'Registrera frånvaro' }).click();
      await dialog.getByRole('button', { name: 'Registrera frånvaro' }).click();
      await expect(dialog).toBeHidden();
      expect(api.entityStarts).toEqual([{ key: 'karin', capability: 'hr.registerAbsence', values: {} }]);
      await expect(page).toHaveURL('/items/entity-hr-registerAbsence-karin?from=%2Fstaff');
    });

    test('a source that refuses an action says why in the dialog, once and aloud, the list nowhere, and nothing opens', async ({
      page,
      api,
    }) => {
      const refusal = 'Personalsystemet hittar ingen anställning för Karin Lindqvist.';
      api.entityRefusals['hr.registerAbsence'] = refusal;
      await open(page, '/staff');
      const menu = page.getByRole('button', { name: 'Åtgärder för Karin Lindqvist' });
      await menu.click();
      await page.getByRole('menuitem', { name: 'Registrera frånvaro' }).click();
      const dialog = page.getByRole('dialog', { name: 'Registrera frånvaro' });
      await dialog.getByRole('button', { name: 'Registrera frånvaro' }).click();
      await expect(dialog.getByText(refusal)).toBeVisible();
      await expect.poll(async () => (await announcements(page)).filter(a => a.includes(refusal))).toHaveLength(1);
      await expect(page).toHaveURL('/staff');
      await expectNoAxeViolations(page);
      // Said once while the dialog is open, and by nothing on the list once it is closed.
      await expect(page.getByText(refusal).filter({ visible: true })).toHaveCount(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(menu).toBeFocused();
      await expect(page.getByText(refusal).filter({ visible: true })).toHaveCount(0);
      expect((await announcements(page)).filter(a => a.includes(refusal))).toHaveLength(1);
    });

    test('a source that does not answer is said once, its column stays empty, and Försök igen asks again', async ({
      page,
      api,
    }) => {
      api.entitySilent[PRESENCE_LENS] = 'timeout';
      await open(page, '/staff');
      const said = page.getByText('Personalsystemet svarade inte i tid.', { exact: true });
      await expect(said).toHaveCount(1);
      await expect(row(page, 'Erik Sandström').getByRole('cell').nth(1)).toHaveText('');
      await expect(row(page, 'Johan Byström').getByText('2 försenade', { exact: true })).toBeVisible();
      await expect
        .poll(async () => (await announcements(page)).filter(a => a.includes('Personalsystemet svarade inte')))
        .toHaveLength(1);
      await expectNoAxeViolations(page);
      delete api.entitySilent[PRESENCE_LENS];
      await page.getByRole('button', { name: 'Försök igen' }).click();
      await expect(said).toHaveCount(0);
      await expect(row(page, 'Erik Sandström').getByText('Sjuk · dag 1', { exact: true })).toBeVisible();
    });

    test('under a lens whose source does not answer the sentence takes the table’s place', async ({ page, api }) => {
      api.entitySilent[PRESENCE_LENS] = 'unavailable';
      await open(page, `/staff?show=${PRESENCE_LENS}`);
      await expect(page.getByText('Personalsystemet svarade inte.', { exact: true })).toHaveCount(1);
      await expect(page.getByRole('table')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Försök igen' })).toBeVisible();
      await expectNoAxeViolations(page);
    });

    test('addresses that drew a person, their cards or a talk over the list lead to the person’s page, the list as the way back', async ({
      page,
      api: _,
    }) => {
      await open(page, `${LENS}&person=johan`);
      await expect(page).toHaveURL(`/people/johan?from=${encodeURIComponent(LENS)}`);
      await expect(page.getByRole('main').getByRole('link', { name: 'Personal', exact: true })).toHaveAttribute(
        'href',
        LENS,
      );
      await open(page, '/staff?cards=johan');
      await expect(page).toHaveURL('/people/johan?section=needs-you&from=%2Fstaff');
      await open(page, '/staff?talk=karin');
      await expect(page).toHaveURL(`/people/karin?section=${TALK_LENS}&from=%2Fstaff`);
    });

    test('someone who manages nobody gets the page’s empty state and the way back', async ({ page, api }) => {
      api.entitiesEmpty = true;
      await open(page, '/staff');
      await expect(page.getByRole('heading', { level: 2, name: 'Inga medarbetare att visa' })).toBeVisible();
      await expect(page.getByRole('link', { name: 'Till startsidan' })).toBeVisible();
      await expect(page.getByRole('table')).toHaveCount(0);
      await expect(page.getByRole('searchbox', { name: 'Sök medarbetare' })).toHaveCount(0);
      await expectNoAxeViolations(page);
    });
  });

  test.describe('phone', () => {
    test.use({ viewport: phone });
    test('each unit is a list: the name, the columns’ words, the marks and the menu', async ({ page, api: _ }) => {
      await open(page, '/staff');
      const school = page.getByRole('list', { name: 'Bergsåkers skola' });
      const johan = school.getByRole('listitem').filter({ hasText: 'Johan Byström' });
      await expect(johan.getByRole('link', { name: 'Johan Byström' })).toHaveAttribute(
        'href',
        '/people/johan?from=%2Fstaff',
      );
      await expect(johan.getByText('2 försenade', { exact: true })).toBeVisible();
      await expect(johan.getByRole('link', { name: '1 att agera på' })).toHaveAttribute(
        'href',
        '/items/samtal-svar?from=%2Fstaff',
      );
      await expect(johan.getByRole('button', { name: 'Åtgärder för Johan Byström' })).toBeVisible();
      await expect(pager(page)).toHaveCount(0);
    });

    test('each unit is stepped through with its own compact pager, which says where the unit stands', async ({
      page,
      api,
    }) => {
      crowd(api);
      await open(page, '/staff');
      const people = (unit: string) =>
        page.getByRole('list', { name: unit }).getByRole('link', { name: /person \d\d$/ });
      // Both units are on the page: the school's five and its first fifteen more, and the first twenty at Fritids.
      await expect(people('Bergsåkers skola')).toHaveCount(15);
      await expect(people('Fritids')).toHaveCount(20);
      // The numbered pages and the page size do not fit the width: each pager says the page in words.
      await expect(pager(page, 'Bergsåkers skola')).toContainText('Sida 1 av 2');
      await expect(pager(page, 'Fritids')).toContainText('Sida 1 av 3');
      await expect(pager(page, 'Fritids').getByRole('combobox', { name: 'Objekt per sida' })).toHaveCount(0);
      await pager(page, 'Fritids').getByRole('button', { name: 'Gå till nästa sida' }).click();
      await expect(page).toHaveURL('/staff?page=unit-fritids%3A2');
      await expect(pager(page, 'Fritids')).toContainText('Sida 2 av 3');
      await expect(pager(page, 'Bergsåkers skola')).toContainText('Sida 1 av 2');
      await expect(page.getByRole('link', { name: 'Fritidsperson 21', exact: true })).toBeVisible();
      await expect(people('Bergsåkers skola')).toHaveCount(15);
      await expectNoAxeViolations(page);
    });
  });

  test.describe('1.4.10 reflow', () => {
    for (const [what, path] of [
      ['Medarbetare', '/staff'],
      ['a lens', LENS],
    ] as const)
      test(`${what} reflows at 320 px`, async ({ page, api: _ }) => {
        await page.setViewportSize(narrow);
        await open(page, path);
        await expect(page.getByRole('list', { name: 'Bergsåkers skola' })).toBeVisible();
        expect(await reflowProblems(page)).toEqual([]);
      });
    test('units with their pagers reflow at 320 px', async ({ page, api }) => {
      crowd(api);
      await page.setViewportSize(narrow);
      await open(page, '/staff?page=unit-fritids%3A2');
      await expect(page.getByRole('list', { name: 'Fritids' })).toBeVisible();
      await expect(pager(page, 'Fritids')).toContainText('Sida 2 av 3');
      await expect(pager(page, 'Bergsåkers skola')).toContainText('Sida 1 av 2');
      expect(await reflowProblems(page)).toEqual([]);
    });
  });
});
