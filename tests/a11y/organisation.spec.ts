import { resolve } from 'node:path';
import type { Page } from '@playwright/test';
import { People } from './person-data';
import {
  SITE,
  desktop,
  expect,
  expectNoAxeViolations,
  hiddenFocusStops,
  narrow,
  open,
  phone,
  reflowProblems,
  test,
} from './support';

const overview = '/admin/organisation';
const unitUrl = (id: string) => overview + '?unit=' + id;
const h1 = (page: Page, name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const members = (page: Page, unit: string) => page.getByRole('list', { name: 'Medarbetare · ' + unit });
const reports = (page: Page, manager: string, unit: string) =>
  page.getByRole('list', { name: 'Rapporterar till ' + manager + ' · ' + unit });

test.describe('organisation', () => {
  test.beforeEach(({ api }) => {
    api.admin = true;
  });

  test('the chart shows employment titles on unit and person cards', async ({ page, api }) => {
    const title = 'Gruppchef/Styrkeledare Förordn, Samordnare för räddningsverksamhet och olycksförebyggande arbete';
    const school = api.organisation.units.find(unit => unit.unitId === 'unit-skola')!;
    school.managers = school.managers.map(manager =>
      manager.name === 'Hillevi Berg' ? { ...manager, title } : manager,
    );
    api.organisationPeople['unit-skola'] = api.organisationPeople['unit-skola']!.map(person => {
      if (person.id === 'hillevi') return { ...person, title };
      if (person.id === 'anna') return { ...person, title: 'Lärare' };
      return person;
    });

    await page.setViewportSize(narrow);
    await open(page, unitUrl('unit-grundskola'));
    const branches = region(page, 'Enheter under Grundskola');
    await expect(branches.getByText(title, { exact: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await branches.getByRole('link', { name: 'Bergsåkers skola', exact: true }).press('Enter');

    const leaders = region(page, 'Chefer för Bergsåkers skola');
    const manager = leaders.getByRole('link', { name: `Hillevi Berg · ${title}`, exact: true });
    await expect(manager).toBeVisible();
    await expect(leaders.getByText(title, { exact: true })).toBeVisible();
    await expect(leaders.getByRole('link', { name: 'Karin Åberg', exact: true })).toBeVisible();
    await expect(members(page, 'Bergsåkers skola').getByText('Lärare', { exact: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await manager.press('Enter');
    await expect(page).toHaveURL(/\/people\/hillevi\?/);
  });

  test('the directory’s separate roots, their leaders and immediate units are visible together', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, overview);
    await expect(h1(page, 'Organisation')).toBeVisible();
    await expect(page.getByText('11 enheter', { exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`Organisation · ${SITE}`);
    await expect(
      page.getByRole('navigation', { name: 'Administration', exact: true }).getByRole('link', {
        name: 'Organisation',
        exact: true,
      }),
    ).toHaveAttribute('aria-current', 'true');
    const chart = region(page, 'Organisationsschema');
    const municipality = chart.getByRole('region', { name: 'Kommunen', exact: true });
    await expect(municipality.getByRole('link', { name: 'Kommunen', exact: true })).toHaveAttribute(
      'href',
      unitUrl('unit-kommun'),
    );
    await expect(municipality.getByText('Yusuf Lundgren', { exact: true })).toBeVisible();
    await expect(municipality).toContainText('15 personer i hela grenen');
    const branches = region(page, 'Enheter under Kommunen');
    await expect(branches).toContainText('2 personer på enheten');
    await expect(branches).toContainText('9 personer i hela grenen');
    await expect(branches.getByRole('link', { name: 'Barn och utbildning' })).toHaveAttribute(
      'href',
      unitUrl('unit-utbildning'),
    );
    await expect(branches.getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
    const culture = chart.getByRole('region', { name: 'Kultur och fritid', exact: true });
    await expect(culture.getByRole('link', { name: 'Arkivet' })).toHaveAttribute('href', unitUrl('unit-arkiv'));
    await expect(culture).toContainText('Tom');
    const unknown = chart.getByRole('region', { name: 'unit-okand', exact: true });
    await expect(unknown).toContainText('Saknar enhetsgrupp');
    const [municipalityBox, cultureBox] = await Promise.all([municipality.boundingBox(), culture.boundingBox()]);
    expect(municipalityBox!.y).toBeCloseTo(cultureBox!.y, 0);
    expect(cultureBox!.x).toBeGreaterThan(municipalityBox!.x);

    await branches.getByRole('link', { name: 'Vård och omsorg' }).press('Enter');
    const care = region(page, 'Enheter under Vård och omsorg');
    await expect(care.getByRole('link', { name: 'Hemtjänst', exact: true })).toBeVisible();
    await expect(care.getByText('4 personer i hela grenen', { exact: true })).toBeVisible();
    await expect(care.getByText('1 underenhet', { exact: true })).toBeVisible();
    await expect(care).not.toContainText('0 personer på enheten');
    await expect(care).not.toContainText('Ingen chef');
  });

  test('unit links, the parent card, breadcrumbs, reload and Back follow the same path by keyboard', async ({
    page,
  }) => {
    await open(page, overview);
    await region(page, 'Enheter under Kommunen').getByRole('link', { name: 'Barn och utbildning' }).press('Enter');
    await expect(h1(page, 'Barn och utbildning')).toBeFocused();
    await region(page, 'Enheter under Barn och utbildning').getByRole('link', { name: 'Grundskola' }).press('Enter');
    await expect(h1(page, 'Grundskola')).toBeFocused();
    await expect(page).toHaveURL(unitUrl('unit-grundskola'));
    await region(page, 'Enheter under Grundskola').getByRole('link', { name: 'Bergsåkers skola' }).press('Enter');
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    await page.reload();
    await expect(h1(page, 'Bergsåkers skola')).toBeVisible();

    const trail = page.getByRole('navigation', { name: 'Plats i organisationen' });
    await expect(trail.getByRole('link')).toHaveText(['Organisation', 'Kommunen', 'Barn och utbildning', 'Grundskola']);
    await expect(trail).toContainText('Bergsåkers skola');
    await page.goBack();
    await expect(page).toHaveURL(unitUrl('unit-grundskola'));
    await expect(h1(page, 'Grundskola')).toBeFocused();
    await region(page, 'Överordnad enhet').getByRole('link', { name: 'Barn och utbildning' }).press('Enter');
    await expect(h1(page, 'Barn och utbildning')).toBeFocused();
    await trail.getByRole('link', { name: 'Organisation', exact: true }).press('Enter');
    await expect(page).toHaveURL(overview);
    await expect(h1(page, 'Organisation')).toBeVisible();
  });

  test('directory warnings distinguish unplaced people, missing managers, a leaderless unit and an unnamed unit', async ({
    page,
  }) => {
    await open(page, overview);
    const problems = region(page, 'Att rätta i katalogen');
    await expect(problems.getByRole('link', { name: 'Till Användare' })).toHaveAttribute(
      'href',
      '/admin/users?status=no-access',
    );
    await expect(problems.getByRole('listitem')).toHaveText([
      /^Ingen åtkomst\s*2 personer saknar enhet/,
      /^Utan chef\s*5 personer på 3 enheter har ingen chef: Hagaskolan, Kommunen och Kultur och fritid/,
      /^Saknar chef\s*2 enheter har personer men ingen chef: Hagaskolan och Kultur och fritid/,
      /^Saknar enhetsgrupp\s*1 enhet saknar enhetsgrupp: unit-okand/,
    ]);
    await problems
      .getByRole('listitem')
      .filter({ hasText: /^Utan chef/ })
      .getByRole('link', { name: 'Hagaskolan' })
      .press('Enter');
    await expect(h1(page, 'Hagaskolan')).toBeFocused();
    await expect(region(page, 'Överordnad enhet')).toContainText('Mattias Eriksson');
    await expect(region(page, 'Chef för Hagaskolan')).toContainText('Ingen chef');
    // The unit has no manager; the employments can still name one (D147).
    const school = members(page, 'Hagaskolan');
    await expect(school.getByRole('listitem').filter({ hasText: 'Omar Hosseini' })).toContainText(
      'Chef: Mattias Eriksson',
    );
    await expect(school.getByRole('listitem').filter({ hasText: 'Petra Holm' })).toContainText('Chefen är avstängd');
    await expect(school.getByRole('listitem').filter({ hasText: 'Rut Sand' })).toContainText('Ingen chef angiven');
    await page.goBack();
    await problems
      .getByRole('listitem')
      .filter({ hasText: /^Utan chef/ })
      .getByRole('link', { name: 'Kultur och fritid' })
      .click();
    const culture = members(page, 'Kultur och fritid');
    await expect(
      culture.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Dalia Nyström' }) }),
    ).toContainText('Rapporterar i cirkel med Ebbe Holm');
    await expect(
      culture.getByRole('listitem').filter({ has: page.getByRole('link', { name: 'Ebbe Holm' }) }),
    ).toContainText('Rapporterar i cirkel med Dalia Nyström');
  });

  test('a large directory warning shows its count and reveals links to every affected unit on request', async ({
    page,
    api,
  }) => {
    const unnamed = api.organisation.units.find(unit => !unit.pushed)!;
    const unitIds = [unnamed.unitId];
    for (const suffix of ['2', '3', '4', '5']) {
      const unitId = unnamed.unitId + '-' + suffix;
      api.organisation.units.push({ ...unnamed, unitId, unitLabel: unitId });
      unitIds.push(unitId);
    }
    await open(page, overview);
    const warning = region(page, 'Att rätta i katalogen')
      .getByRole('listitem')
      .filter({ hasText: /^Saknar enhetsgrupp/ });
    await expect(warning).toContainText('5 enheter saknar enhetsgrupp');
    const toggle = warning.getByRole('button', { name: 'Berörda enheter (5)', exact: true });
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(warning.getByRole('link')).toHaveCount(0);

    await toggle.press('Enter');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    const units = warning.getByRole('list', { name: 'Berörda enheter: Saknar enhetsgrupp', exact: true });
    await expect(units.getByRole('link')).toHaveText(unitIds);
    const last = unitIds.at(-1)!;
    const unit = units.getByRole('link', { name: last, exact: true });
    await expect(unit).toHaveAttribute('href', unitUrl(last));
    await unit.press('Enter');
    await expect(page).toHaveURL(unitUrl(last));
    await expect(h1(page, last)).toBeFocused();
  });

  test('a school separates its two managers from the team, links active people back to this unit and marks a disabled account', async ({
    page,
  }) => {
    await open(page, unitUrl('unit-skola'));
    const colleague = new People();
    colleague.colleague = true;
    await colleague.route(page);
    const leads = region(page, 'Chefer för Bergsåkers skola');
    await expect(leads).toContainText('Hillevi Berg');
    await expect(leads).toContainText('Karin Åberg');
    await expect(leads).toContainText('Mattias Eriksson');
    const rows = members(page, 'Bergsåkers skola').getByRole('listitem');
    await expect(rows).toHaveCount(2);
    const anna = rows.filter({ hasText: 'Anna Lindqvist' });
    await expect(anna).toContainText('Chefer: Hillevi Berg och Karin Åberg');
    await expect(anna.getByRole('link', { name: 'Anna Lindqvist' })).toHaveAttribute(
      'href',
      '/people/anna?from=%2Fadmin%2Forganisation%3Funit%3Dunit-skola',
    );
    const vera = rows.filter({ hasText: 'Vera Öst' });
    await expect(vera).toContainText('Avstängd');
    await expect(vera.getByRole('link')).toHaveCount(0);
    await expect(vera).not.toContainText('Hillevi Berg');
    await expect(page.getByText('3 personer på enheten och 1 avstängd', { exact: true })).toBeVisible();
    await anna.getByRole('link', { name: 'Anna Lindqvist' }).press('Enter');
    await expect(h1(page, 'Anna Lindqvist')).toBeVisible();
    await page.goBack();
    await expect(page).toHaveURL(unitUrl('unit-skola'));
    await expect(members(page, 'Bergsåkers skola')).toBeVisible();
  });

  test('the overview and a team load published portraits; people without a photo keep their initials', async ({
    page,
    api,
  }) => {
    const director = api.organisation.units.find(unit => unit.unitId === 'unit-kommun')!.managers[0]!;
    director.hasPhoto = true;
    api.organisationPeople['unit-skola'] = api.organisationPeople['unit-skola']!.map(person =>
      person.id === 'anna' ? { ...person, hasPhoto: true } : person,
    );
    const requested = new Set<string>();
    await page.route('**/api/people/*/photo', route => {
      requested.add(new URL(route.request().url()).pathname);
      return route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') });
    });
    await open(page, overview);
    const municipality = region(page, 'Kommunen');
    await expect(municipality.getByText('Yusuf Lundgren', { exact: true })).toBeVisible();
    const leaderPhoto = '/api/people/' + director.id + '/photo';
    await expect(municipality.locator(`img[src="${leaderPhoto}"]`)).toBeVisible();
    expect([...requested]).toEqual([leaderPhoto]);

    await open(page, unitUrl('unit-skola'));
    const team = members(page, 'Bergsåkers skola');
    const anna = team.getByRole('listitem').filter({ hasText: 'Anna Lindqvist' });
    const photo = anna.locator('img[src="/api/people/anna/photo"]');
    await expect(photo).toBeVisible();
    expect(await photo.evaluate(image => (image as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    await expect(
      team.getByRole('listitem').filter({ hasText: 'Vera Öst' }).locator('.astryx-avatar-fallback'),
    ).toBeVisible();
    expect([...requested].sort()).toEqual(['/api/people/anna/photo', leaderPhoto].sort());
  });

  test('a manager employed elsewhere leads the unit without increasing its placed count', async ({ page, api }) => {
    api.organisationPeople['unit-skola'] = [
      ...api.organisationPeople['unit-skola']!,
      {
        id: 'rut',
        name: 'Rut Öst',
        userName: 'rut.ost',
        email: null,
        role: 'manager',
        enabled: true,
        elsewhere: true,
        managers: [],
      },
      {
        id: 'ture',
        name: 'Ture Väst',
        userName: 'ture.vast',
        email: null,
        role: 'employee',
        enabled: false,
        managers: [],
      },
    ];
    await open(page, unitUrl('unit-skola'));
    const leads = region(page, 'Chefer för Bergsåkers skola');
    await expect(leads).toContainText('Rut Öst');
    await expect(leads).toContainText('Anställd på en annan enhet');
    await expect(page.getByText('3 personer på enheten och 2 avstängda', { exact: true })).toBeVisible();
  });

  test('reports come from employments and their unit links can cross a branch', async ({ page, api }) => {
    const omar = api.organisationReports['unit-grundskola']!.find(person => person.id === 'omar')!;
    api.organisationReports['unit-skola'] = [omar];
    await open(page, unitUrl('unit-grundskola'));
    const group = reports(page, 'Mattias Eriksson', 'Grundskola');
    await expect(group.getByRole('listitem')).toHaveCount(3);
    const hillevi = group.getByRole('listitem').filter({ hasText: 'Hillevi Berg' });
    await expect(hillevi).toContainText('Chef för Bergsåkers skola');
    await expect(group.getByRole('listitem').filter({ hasText: 'Omar Hosseini' })).toContainText(
      'Medarbetare på Hagaskolan',
    );
    await hillevi.getByRole('link', { name: 'Bergsåkers skola' }).press('Enter');
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    const sibling = reports(page, 'Hillevi Berg och Karin Åberg', 'Bergsåkers skola');
    await expect(sibling.getByRole('listitem')).toHaveCount(1);
    await sibling.getByRole('link', { name: 'Hagaskolan' }).press('Enter');
    await expect(h1(page, 'Hagaskolan')).toBeFocused();
  });

  test('an unstaffed intermediate unit remains navigable between an administration and a team', async ({ page }) => {
    await open(page, unitUrl('unit-omsorg'));
    await expect(
      reports(page, 'Amir Sjöberg', 'Vård och omsorg').getByRole('link', { name: 'Hemtjänst Centrum' }),
    ).toHaveAttribute('href', unitUrl('unit-omsorg-centrum'));
    // ClickableCard draws its visible title over the accessible link. Press where the unit is shown.
    await region(page, 'Enheter under Vård och omsorg').getByText('Hemtjänst', { exact: true }).click();
    await expect(h1(page, 'Hemtjänst')).toBeFocused();
    await expect(page.getByRole('heading', { name: 'Ingen är placerad på enheten' })).toBeVisible();
    await expect(region(page, 'Chef för Hemtjänst')).toContainText('Ingen chef');
    await expect(
      region(page, 'Enheter under Hemtjänst').getByRole('link', { name: 'Hemtjänst Centrum' }),
    ).toBeVisible();
  });

  test('a directory with no units is distinct from a refused overview', async ({ page, api }) => {
    api.organisation = { units: [], unplaced: 0, unmanaged: 0 };
    await open(page, overview);
    await expect(page.getByRole('heading', { name: 'Ingen organisation ännu' })).toBeVisible();
    await expect(region(page, 'Att rätta i katalogen')).toHaveCount(0);
    api.usersForbidden = true;
    await open(page, overview);
    await expect(page.getByRole('alert').filter({ hasText: 'behörighet' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ingen organisation ännu' })).toHaveCount(0);
  });

  test('an unknown unit says it is gone, but a failed unit read can be retried in place', async ({ page }) => {
    await open(page, unitUrl('finns-inte'));
    await expect(h1(page, 'Enheten')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Enheten finns inte.' })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Försök igen', exact: true })).toHaveCount(0);
    const unitRead = '**/api/admin/organisation/units/unit-skola';
    await page.route(unitRead, route =>
      route.fulfill({ status: 503, json: { error: 'Något gick fel. Försök igen.' } }),
    );
    await open(page, unitUrl('unit-skola'));
    await expect(h1(page, 'Bergsåkers skola')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Något gick fel. Försök igen.' })).toBeVisible();
    await page.unroute(unitRead);
    await page.getByRole('button', { name: 'Försök igen', exact: true }).click();
    await expect(members(page, 'Bergsåkers skola').getByText('Anna Lindqvist')).toBeVisible();
    await expect(page).toHaveURL(unitUrl('unit-skola'));
  });

  test('a bookmarked unit still names its people and leaders when only the overview failed', async ({ page }) => {
    const overviewRead = '**/api/admin/organisation';
    await page.route(overviewRead, route => route.fulfill({ status: 503, json: { error: 'Katalogen svarade inte.' } }));
    await open(page, unitUrl('unit-skola'));
    await expect(h1(page, 'Bergsåkers skola')).toBeVisible();
    await expect(page.getByRole('alert').filter({ hasText: 'Katalogen svarade inte.' })).toBeVisible();
    await expect(members(page, 'Bergsåkers skola').getByRole('link', { name: 'Anna Lindqvist' })).toBeVisible();
    const leaders = page.getByRole('list', { name: 'Chefer · Bergsåkers skola' });
    await expect(leaders.getByRole('link', { name: 'Karin Åberg' })).toBeVisible();
    await page.unroute(overviewRead);
    await page.getByRole('button', { name: 'Försök igen', exact: true }).click();
    await expect(region(page, 'Överordnad enhet')).toContainText('Grundskola');
    await expect(h1(page, 'Bergsåkers skola')).toBeVisible();
  });

  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const) {
    test.describe(layout, () => {
      test.use({ viewport });
      test('the overview and unit have accessible names, landmarks and visible keyboard focus', async ({ page }) => {
        await open(page, overview);
        await expect(region(page, 'Organisationsschema')).toBeVisible();
        await expectNoAxeViolations(page);
        expect((await hiddenFocusStops(page)).unmarked).toEqual([]);
        await open(page, unitUrl('unit-skola'));
        await expect(members(page, 'Bergsåkers skola')).toBeVisible();
        await expectNoAxeViolations(page);
      });
    });
  }

  test('the overview, personnel and reports reflow at 320 px', async ({ page }) => {
    await page.setViewportSize(narrow);
    await open(page, overview);
    await expect(region(page, 'Organisationsschema')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await open(page, unitUrl('unit-grundskola'));
    const group = reports(page, 'Mattias Eriksson', 'Grundskola');
    await expect(group).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await group.getByRole('link', { name: 'Bergsåkers skola' }).first().click();
    await expect(members(page, 'Bergsåkers skola')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
  });
});
