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

/** The administrator's page. It opens with the reporting chart (D158). */
const reportingView = '/admin/organisation';
/** The unit tree, the page's second view, and a unit opened in it. */
const overview = reportingView + '?view=units';
const unitUrl = (id: string) => overview + '&unit=' + id;
/** The unit tree as one surface, the page's third view where the window has the room for it (D162). */
const canvasView = reportingView + '?view=canvas';
/** A unit's card on the surface: a group named by the unit, the unit it is under and what the card says. */
const card = (page: Page, unit: string) => page.getByRole('group', { name: new RegExp('^' + unit + '[.,]') });
const shownUnits = (page: Page) => page.getByRole('status').filter({ hasText: 'visas' });
/** Whether the control with the keyboard focus is wholly inside the surface, and null where it is not on it at all. */
const focusOnSurface = (page: Page) =>
  page.evaluate(() => {
    const active = document.activeElement;
    const surface = active?.closest('[role="application"]');
    if (!active || !surface) return null;
    const a = active.getBoundingClientRect();
    const s = surface.getBoundingClientRect();
    return a.left >= s.left && a.right <= s.right && a.top >= s.top && a.bottom <= s.bottom;
  });
const h1 = (page: Page, name: string) => page.getByRole('heading', { name, exact: true, level: 1 });
const region = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
const members = (page: Page, unit: string) => page.getByRole('list', { name: 'Medarbetare · ' + unit });
const reports = (page: Page, manager: string, unit: string) =>
  page.getByRole('list', { name: 'Rapporterar till ' + manager + ' · ' + unit });

const reportingUnit = (unitId: string, managerUnitIds: string[]) => ({ unitId, managerUnitIds });

test.describe('organisation', () => {
  test.beforeEach(({ api }) => {
    api.admin = true;
  });

  test('follows department reporting across catalogue branches at 320 px and keeps the department when switching views', async ({
    page,
    api,
  }) => {
    api.organisationReporting = {
      units: [
        reportingUnit('unit-kommun', []),
        reportingUnit('unit-omsorg', ['unit-kommun']),
        reportingUnit('unit-skola', ['unit-omsorg', 'unit-kommun']),
        reportingUnit('unit-kultur', []),
      ],
    };
    await page.setViewportSize(narrow);
    await open(page, overview + '&company=unit-kommun');
    const views = page.getByRole('radiogroup', { name: 'Organisationsvy' });
    const units = views.getByRole('radio', { name: 'Enhetsträd' });
    const reporting = views.getByRole('radio', { name: 'Rapportering' });
    // Rapportering stands first, as the view the page opens with; from the unit tree it is one arrow back.
    await expect(views.getByRole('radio')).toHaveText(['Rapportering', 'Enhetsträd']);
    await expect(units).toBeChecked();
    await units.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(reporting).toBeFocused();
    await expect(reporting).toBeChecked();
    // The view the page opens with is not in the address.
    await expect(page).toHaveURL(reportingView + '?company=unit-kommun');
    await expect(page.getByRole('combobox', { name: 'Företag' })).toContainText('Kommunen');
    const chart = region(page, 'Rapporteringshierarki');
    await expect(chart.getByText('Yusuf Lundgren', { exact: true })).toBeVisible();
    await expect(chart).not.toContainText('Kultur och fritid');
    // The heading over a group of unit cards says that they are units, and how many: beside the people of a unit,
    // "Rapporterar till" alone could as well name a person.
    await expect(region(page, 'Rapporterar till Kommunen').getByRole('heading')).toHaveText(
      '2 enheter rapporterar till Kommunen',
    );
    await region(page, 'Rapporterar till Kommunen').getByRole('link', { name: 'Vård och omsorg' }).press('Enter');
    await expect(h1(page, 'Vård och omsorg')).toBeFocused();
    await region(page, 'Rapporterar till Vård och omsorg').getByText('Bergsåkers skola', { exact: true }).click();
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    await expect(page.getByRole('navigation', { name: 'Plats i organisationen' })).toBeVisible();
    await expect(region(page, 'Chefer för Bergsåkers skola').getByText('Hillevi Berg', { exact: true })).toBeVisible();
    await expect(members(page, 'Bergsåkers skola')).toBeVisible();
    const parents = region(page, 'Rapporterar till');
    await expect(parents.getByRole('link', { name: 'Kommunen' })).toBeVisible();
    await expect(parents.getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
    await expect(parents.getByRole('heading')).toHaveText('Rapporterar till 2 enheter');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.reload();
    await expect(h1(page, 'Bergsåkers skola')).toBeVisible();
    await units.click();
    await expect(page).toHaveURL(reportingView + '?unit=unit-skola&view=units');
    await expect(region(page, 'Överordnad enhet').getByRole('link', { name: 'Grundskola' })).toBeVisible();
    await reporting.click();
    await expect(parents.getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
  });

  test('reporting units in a cycle remain reachable without a top level', async ({ page, api }) => {
    api.organisationReporting = {
      units: [reportingUnit('unit-omsorg', ['unit-kommun']), reportingUnit('unit-kommun', ['unit-omsorg'])],
    };
    await open(page, reportingView);
    const withoutTop = region(page, 'Rapporteringslinjer utan toppnivå');
    await expect(withoutTop.getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
    await withoutTop.getByRole('link', { name: 'Kommunen' }).press('Enter');
    await expect(region(page, 'Rapporterar till').getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
    await expect(
      region(page, 'Rapporterar till Kommunen').getByRole('link', { name: 'Vård och omsorg' }),
    ).toBeVisible();
  });

  test('the selected department links to a manager department in another company and back', async ({ page, api }) => {
    api.organisationReporting = {
      units: [reportingUnit('unit-hagaskolan', ['unit-kultur']), reportingUnit('unit-kultur', [])],
    };
    await open(page, reportingView + '?unit=unit-hagaskolan');
    const manager = region(page, 'Rapporterar till i annat företag').getByRole('link', { name: 'Kultur och fritid' });
    await expect(region(page, 'Rapporterar till i annat företag').getByRole('heading')).toHaveText(
      'Rapporterar till 1 enhet i annat företag',
    );
    await manager.press('Enter');
    await expect(h1(page, 'Kultur och fritid')).toBeFocused();
    await expect(page.getByRole('combobox', { name: 'Företag' })).toContainText('Kultur och fritid');
    await expect(region(page, 'Rapporterar till Kultur och fritid från annat företag').getByRole('heading')).toHaveText(
      '1 enhet i annat företag rapporterar till Kultur och fritid',
    );
    await region(page, 'Rapporterar till Kultur och fritid från annat företag')
      .getByRole('link', { name: 'Hagaskolan' })
      .press('Enter');
    await expect(h1(page, 'Hagaskolan')).toBeFocused();
    await expect(page).toHaveURL(reportingView + '?unit=unit-hagaskolan');
  });

  test('a department card names everyone who leads it and nobody else placed there', async ({ page, api }) => {
    api.organisationReporting = {
      units: [reportingUnit('unit-kommun', []), reportingUnit('unit-skola', ['unit-kommun'])],
    };
    await page.setViewportSize(narrow);
    await open(page, reportingView + '?unit=unit-kommun');
    const child = region(page, 'Rapporterar till Kommunen');
    await expect(child.getByText('Hillevi Berg', { exact: true })).toBeVisible();
    await expect(child.getByText('Karin Åberg', { exact: true })).toBeVisible();
    await expect(child.getByText('3 personer på enheten')).toBeVisible();
    // The card is one link to the department; who else works there is on its page.
    await expect(child.getByRole('link')).toHaveCount(1);
    await expect(child.getByRole('button')).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await child.getByRole('link', { name: 'Bergsåkers skola' }).press('Enter');
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    await expect(members(page, 'Bergsåkers skola')).toBeVisible();
  });

  test('a department whose leaders and employees report to different people is laid out by whom they report to', async ({
    page,
    api,
  }) => {
    api.organisationReporting = {
      units: [reportingUnit('unit-kommun', []), reportingUnit('unit-skola', ['unit-kommun'])],
    };
    const karin = { id: 'karin', name: 'Karin Åberg' },
      hillevi = { id: 'hillevi', name: 'Hillevi Berg' },
      yusuf = { id: 'yusuf-lundgren', name: 'Yusuf Lundgren' };
    // Hillevi leads the school and reports to Karin, who leads it too and reports out of it, to the head of the
    // municipality. Siv, added below, has no manager, which the unit's row of the overview counts.
    api.organisation.units.find(unit => unit.unitId === 'unit-skola')!.unmanaged = 1;
    api.organisationPeople['unit-skola'] = [
      ...api.organisationPeople['unit-skola']!.map(person =>
        person.id === 'hillevi'
          ? { ...person, managers: [karin] }
          : person.id === 'karin'
            ? { ...person, managers: [yusuf] }
            : person.id === 'anna'
              ? { ...person, managers: [hillevi] }
              : person,
      ),
      { id: 'bo', name: 'Bo Ek', userName: 'bo.ek', email: null, role: 'employee', enabled: true, managers: [karin] },
      {
        id: 'siv',
        name: 'Siv Dal',
        userName: 'siv.dal',
        email: null,
        role: 'employee',
        enabled: true,
        managers: [],
        gap: 'none',
      },
    ];
    await page.setViewportSize(narrow);
    await open(page, reportingView + '?unit=unit-skola');
    const leads = region(page, 'Chefer för Bergsåkers skola');
    // Both lead the school and stand in its one list of leaders: Karin, who reports out of it, first, then Hillevi.
    // No heading of its own for a leader under another leader.
    const leaders = leads.getByRole('list', { name: 'Chefer för Bergsåkers skola' }).getByRole('listitem');
    await expect(leaders).toHaveText([/Karin Åberg/, /Hillevi Berg/]);
    await expect(leads.getByRole('heading')).toHaveCount(1);
    await expect(leads).not.toContainText('Chef:');
    // The chart draws whom each of them reports to: the card of the unit above names Yusuf, and the line leads from
    // Karin's level down to Hillevi's. So their cards do not draw the words, and keep them for a screen reader.
    for (const [row, words] of [
      [0, 'Rapporterar till Yusuf Lundgren'],
      [1, 'Rapporterar till Karin Åberg'],
    ] as const) {
      const line = leaders.nth(row).getByText(words, { exact: true });
      await expect(line).toHaveCount(1);
      expect(await line.evaluate(el => el.getBoundingClientRect().width)).toBeLessThanOrEqual(1);
    }
    // What the directory left wrong on the unit is said once, in words, above the chart; the leaders carry no count.
    const notice = page.getByText('1 person på enheten har ingen chef', { exact: true });
    await expect(notice).toBeVisible();
    await expect(page.getByText(/Personen är märkt ”Utan chef” här nedanför\./)).toBeVisible();
    expect(
      await notice.evaluate(
        el =>
          !!(
            el.compareDocumentPosition(document.querySelector('[aria-label="Rapporteringshierarki"]')!) &
            Node.DOCUMENT_POSITION_FOLLOWING
          ),
      ),
    ).toBe(true);
    await expect(leads).not.toContainText('utan chef');
    // A unit's card starts with the building that marks a unit, for the eye; a person's card starts with their
    // portrait and carries no such mark.
    await expect(region(page, 'Rapporterar till').locator('svg[aria-hidden="true"]')).toHaveCount(1);
    await expect(leads.locator('svg')).toHaveCount(0);
    // For the eye, the chart's line leads from Karin's level down to Hillevi's: under her, not beside her.
    const upper = leads.locator('.organisation-chart-parent');
    await expect(upper).toHaveCount(1);
    await expect(upper.getByRole('listitem')).toHaveText([/Karin Åberg/]);
    expect(await upper.evaluate(el => parseFloat(getComputedStyle(el, '::after').height))).toBeGreaterThan(0);
    // The employees stand under whom they report to, the leaders in the order above, and last those with nobody.
    const team = region(page, 'Medarbetare');
    await expect(team.getByRole('heading', { level: 4 })).toHaveText([
      'Rapporterar till Karin Åberg',
      'Rapporterar till Hillevi Berg',
      'Utan chef',
    ]);
    await expect(reports(page, 'Karin Åberg', 'Bergsåkers skola').getByRole('listitem')).toHaveText([/Bo Ek/]);
    await expect(reports(page, 'Hillevi Berg', 'Bergsåkers skola').getByRole('listitem')).toHaveText([
      /Anna Lindqvist/,
    ]);
    await expect(page.getByRole('list', { name: 'Utan chef · Bergsåkers skola' }).getByRole('listitem')).toHaveText([
      /Siv Dal/,
    ]);
    await expect(members(page, 'Bergsåkers skola')).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // The unit tree says who leads the unit and who is placed on it, as one list each.
    await page.getByRole('radio', { name: 'Enhetsträd' }).press('Enter');
    await expect(
      region(page, 'Chefer för Bergsåkers skola')
        .getByRole('list', { name: 'Chefer för Bergsåkers skola' })
        .getByRole('listitem'),
    ).toHaveCount(2);
    await expect(members(page, 'Bergsåkers skola').getByRole('listitem')).toHaveCount(4);
    // No line of the unit tree says whom a leader reports to, so there the card draws the words.
    const said = region(page, 'Chefer för Bergsåkers skola').getByText('Rapporterar till Karin Åberg', { exact: true });
    expect(await said.evaluate(el => el.getBoundingClientRect().width)).toBeGreaterThan(1);
    await expect(notice).toBeVisible();
  });

  test('every reader opens Organisation on the reporting chart: which units report into which and whom each person reports to, with none of the administrator’s warnings (D158)', async ({
    page,
    api,
  }) => {
    api.admin = false;
    api.organisationReporting = {
      units: [
        reportingUnit('unit-kommun', []),
        reportingUnit('unit-skola', ['unit-kommun']),
        // A unit the directory did not push is the administrator's to see: no reader is told of it or of a link to it.
        reportingUnit('unit-okand', ['unit-kommun']),
      ],
    };
    const karin = { id: 'karin', name: 'Karin Åberg' },
      yusuf = { id: 'yusuf-lundgren', name: 'Yusuf Lundgren' };
    // Hillevi reports to Karin, who reports out of the school to the head of the municipality; Siv has no manager.
    api.organisation.units.find(unit => unit.unitId === 'unit-skola')!.unmanaged = 1;
    api.organisationPeople['unit-skola'] = [
      ...api.organisationPeople['unit-skola']!.map(person =>
        person.id === 'hillevi'
          ? { ...person, managers: [karin] }
          : person.id === 'karin'
            ? { ...person, managers: [yusuf] }
            : person.id === 'anna'
              ? { ...person, managers: [karin] }
              : person,
      ),
      {
        id: 'siv',
        name: 'Siv Dal',
        userName: 'siv.dal',
        email: null,
        role: 'employee',
        enabled: true,
        managers: [],
        gap: 'none',
      },
    ];
    await page.setViewportSize(narrow);
    await open(page, '/organisation');
    const views = page.getByRole('radiogroup', { name: 'Organisationsvy' });
    await expect(views.getByRole('radio', { name: 'Rapportering' })).toBeChecked();
    const chart = region(page, 'Rapporteringshierarki');
    await expect(chart.getByText('Yusuf Lundgren', { exact: true })).toBeVisible();
    await expect(region(page, 'Rapporterar till Kommunen').getByRole('heading')).toHaveText(
      '1 enhet rapporterar till Kommunen',
    );
    await expect(chart).not.toContainText('unit-okand');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await region(page, 'Rapporterar till Kommunen').getByRole('link', { name: 'Bergsåkers skola' }).press('Enter');
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    await expect(page).toHaveURL('/organisation?unit=unit-skola');
    // The leaders by level, as the administrator sees them, and the employees under whom they report to.
    const leaders = region(page, 'Chefer för Bergsåkers skola').getByRole('listitem');
    await expect(leaders).toHaveText([/Karin Åberg/, /Hillevi Berg/]);
    await expect(region(page, 'Medarbetare').getByRole('heading', { level: 4 })).toHaveText([
      'Rapporterar till Karin Åberg',
      'Ingen chef angiven',
    ]);
    await expect(reports(page, 'Karin Åberg', 'Bergsåkers skola').getByRole('listitem')).toHaveText([/Anna Lindqvist/]);
    // Nothing of the administrator's read: no warning, no notice about the directory, no e-mail address, and nobody
    // who is deactivated.
    const main = page.getByRole('main');
    await expect(main).not.toContainText(/Utan chef|har ingen chef|rapporterar inte till någon|Att rätta|Avstängd/);
    await expect(main).not.toContainText('@clew.test');
    await expect(main).not.toContainText('Vera Öst');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // The unit tree is the second view, by its own address.
    await views.getByRole('radio', { name: 'Enhetsträd' }).press('Enter');
    await expect(page).toHaveURL('/organisation?unit=unit-skola&view=units');
    await expect(region(page, 'Överordnad enhet').getByRole('link', { name: 'Grundskola' })).toBeVisible();
  });

  test('employees can switch companies in Organisation and reload their choice', async ({ page, api }) => {
    api.admin = false;
    await page.setViewportSize(desktop);
    await open(page, '/organisation?view=units');
    const company = page.getByRole('combobox', { name: 'Företag' });
    await expect(company).toContainText('Kommunen');
    await company.press('Enter');
    await page.getByRole('option', { name: 'Kultur och fritid' }).click();
    await expect(page).toHaveURL('/organisation?view=units&company=unit-kultur');
    await expect(company).toBeFocused();
    const chart = region(page, 'Organisationsschema');
    await expect(chart.getByRole('link', { name: 'Arkivet' })).toBeVisible();
    await page.reload();
    await expect(company).toContainText('Kultur och fritid');
    await expect(chart.getByRole('link', { name: 'Arkivet' })).toBeVisible();
  });

  test('a reader whose own unit is in no company is asked to choose one, in either view', async ({ page, api }) => {
    api.admin = false;
    // The signed-in person's unit is not among the units the directory pushed, so neither company is theirs.
    api.organisation.units = api.organisation.units.filter(unit => unit.unitId !== 'unit-skola');
    await page.setViewportSize(desktop);
    await open(page, '/organisation');
    await expect(page.getByRole('heading', { name: 'Välj företag för att visa rapporteringen' })).toBeVisible();
    await open(page, '/organisation?view=units');
    await expect(page.getByRole('heading', { name: 'Välj företag för att visa enhetsträdet' })).toBeVisible();
    const company = page.getByRole('combobox', { name: 'Företag' });
    await company.press('Enter');
    await page.getByRole('option', { name: 'Kultur och fritid' }).click();
    await expect(page).toHaveURL('/organisation?view=units&company=unit-kultur');
    await expect(region(page, 'Organisationsschema').getByRole('link', { name: 'Arkivet' })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Välj företag för att visa enhetsträdet' })).toHaveCount(0);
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

  test('the overview opens the reader’s company and shows its units', async ({ page }) => {
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, overview);
    await expect(h1(page, 'Organisation')).toBeVisible();
    await expect(page.getByText('8 enheter', { exact: true })).toBeVisible();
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
    // The card says that he leads the unit, and that he is at the top of the reporting line, which is no warning.
    await expect(municipality.getByText('Chef', { exact: true }).first()).toBeVisible();
    await expect(municipality.getByText('1 person överst i rapporteringen', { exact: true })).toBeVisible();
    await expect(municipality.getByText('1 person rapporterar inte till någon', { exact: true })).toHaveCount(0);
    await expect(municipality).toContainText('15 personer i hela grenen');
    const branches = region(page, 'Enheter under Kommunen');
    await expect(branches).toContainText('2 personer på enheten');
    await expect(branches).toContainText('9 personer i hela grenen');
    await expect(branches.getByRole('link', { name: 'Barn och utbildning' })).toHaveAttribute(
      'href',
      unitUrl('unit-utbildning'),
    );
    await expect(branches.getByRole('link', { name: 'Vård och omsorg' })).toBeVisible();
    await expect(chart.getByRole('region', { name: 'Kultur och fritid', exact: true })).toHaveCount(0);
    await expect(chart.getByRole('region', { name: 'unit-okand', exact: true })).toHaveCount(0);

    await branches.getByRole('link', { name: 'Vård och omsorg' }).press('Enter');
    const care = region(page, 'Enheter under Vård och omsorg');
    await expect(care.getByRole('link', { name: 'Hemtjänst', exact: true })).toBeVisible();
    await expect(care.getByText('4 personer i hela grenen', { exact: true })).toBeVisible();
    await expect(care.getByText('1 direkt underenhet', { exact: true })).toBeVisible();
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
      /^Utan chef\s*4 personer på 2 enheter har ingen chef: Hagaskolan och Kultur och fritid/,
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
    // Two things are wrong on the unit: they are one notice above its chart, in words, and no marks under its leaders.
    await expect(page.getByText('Att rätta i katalogen för enheten', { exact: true })).toBeVisible();
    await expect(page.getByText('2 personer på enheten har ingen chef.', { exact: true })).toBeVisible();
    await expect(page.getByText('Enheten har personer men ingen chef.', { exact: true })).toBeVisible();
    await expect(region(page, 'Chef för Hagaskolan')).not.toContainText(/utan chef|Saknar chef/);
    // The unit has no manager; the employments can still name one (D147).
    const school = members(page, 'Hagaskolan');
    await expect(school.getByRole('listitem').filter({ hasText: 'Omar Hosseini' })).toContainText(
      'Rapporterar till Mattias Eriksson',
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
    await expect(anna).toContainText('Rapporterar till Hillevi Berg och Karin Åberg');
    await expect(anna.getByRole('link', { name: 'Anna Lindqvist' })).toHaveAttribute(
      'href',
      '/people/anna?from=' + encodeURIComponent(unitUrl('unit-skola')),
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

  test('a leader employed on another unit is said to be, on the unit’s card and on its page, and the head of a line is no warning', async ({
    page,
    api,
  }) => {
    const school = api.organisation.units.find(unit => unit.unitId === 'unit-skola')!;
    school.managers = [
      ...school.managers,
      { id: 'rut', name: 'Rut Öst', home: { unitId: 'unit-grundskola', unitLabel: 'Grundskola' } },
    ];
    // Rut is employed on Grundskola and leads the school: she is counted once, where she is employed.
    api.organisation.units.find(unit => unit.unitId === 'unit-grundskola')!.top = 1;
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
        gap: 'none',
        top: true,
      },
    ];
    await page.setViewportSize(narrow);
    await open(page, unitUrl('unit-grundskola'));
    const below = region(page, 'Enheter under Grundskola');
    await expect(below.getByText('Chefer', { exact: true })).toBeVisible();
    await expect(below.getByText('Rut Öst', { exact: true })).toBeVisible();
    await expect(below.getByText('Anställd på Grundskola', { exact: true })).toBeVisible();
    // Hagaskolan beside it: two of its people report to nobody, said so that it is not read as being about a leader.
    await expect(below.getByText('2 personer rapporterar inte till någon', { exact: true })).toBeVisible();
    // The school's card does not count her, and the opened unit says it on no count of its own.
    await expect(page.getByText('1 person överst i rapporteringen', { exact: true })).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await below.getByRole('link', { name: 'Bergsåkers skola' }).press('Enter');
    await expect(h1(page, 'Bergsåkers skola')).toBeFocused();
    const rut = region(page, 'Chefer för Bergsåkers skola').getByRole('listitem').filter({ hasText: 'Rut Öst' });
    await expect(rut).toContainText('Anställd på Grundskola');
    await expect(rut).toContainText('Överst i rapporteringen');
    await expect(rut).not.toContainText('Utan chef');
    await expect(rut).not.toContainText('Ingen chef angiven');
    // It is said twice on the school's page and no more: on her own card, and as the count of the unit above, where
    // she is employed.
    await expect(region(page, 'Överordnad enhet')).toContainText('1 person överst i rapporteringen');
    await expect(page.getByText(/verst i rapporteringen/)).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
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

  test('the canvas draws the company from the left, starts at the reader’s unit and shows all of a unit’s units or none (D162)', async ({
    page,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, canvasView);
    await expect(h1(page, 'Organisation')).toBeVisible();
    await expect(page.getByText('8 enheter', { exact: true })).toBeVisible();
    const views = page.getByRole('radiogroup', { name: 'Organisationsvy' });
    await expect(views.getByRole('radio')).toHaveText(['Rapportering', 'Enhetsträd', 'Karta']);
    await expect(views.getByRole('radio', { name: 'Karta' })).toBeChecked();
    const surface = page.getByRole('application', { name: 'Karta över Kommunen' });
    await expect(surface).toBeVisible();
    // The surface is the page's frame, as Kalender's grid is: it takes the height the window has left, beside the
    // administration's sections too, and the page does not scroll.
    const frame = await surface.evaluate(node => {
      const box = node.getBoundingClientRect();
      return {
        height: box.height,
        inWindow: box.bottom <= innerHeight,
        pageScrolls: document.documentElement.scrollHeight > innerHeight,
      };
    });
    expect(frame.height).toBeGreaterThan(300);
    expect(frame).toMatchObject({ inWindow: true, pageScrolls: false });

    // The way down to the reader's own unit is open, and every unit beside the way stands with it: nothing is left out.
    await expect(shownUnits(page)).toHaveText('6 av 8 enheter visas');
    await expect(card(page, 'Kommunen')).toHaveAccessibleName('Kommunen. Chef: Yusuf Lundgren. 1 person på enheten');
    await expect(card(page, 'Vård och omsorg')).toHaveAccessibleName(
      'Vård och omsorg, under Kommunen. Chef: Amir Sjöberg. 1 person på enheten',
    );
    const school = card(page, 'Bergsåkers skola');
    await expect(school).toHaveAccessibleName(
      'Bergsåkers skola, under Grundskola. Chefer: Hillevi Berg, Karin Åberg. 3 personer på enheten',
    );
    await expect(school.getByText('Din enhet', { exact: true })).toBeVisible();
    await expect(school.getByText('Chefer', { exact: true })).toBeVisible();
    await expect(card(page, 'Hagaskolan').getByText('Ingen chef', { exact: true })).toBeVisible();
    await expect(card(page, 'Hemtjänst')).toHaveCount(0);
    // A unit's name leads to its page in the unit tree.
    await expect(card(page, 'Grundskola').getByRole('link', { name: 'Grundskola', exact: true })).toHaveAttribute(
      'href',
      unitUrl('unit-grundskola'),
    );

    // A card's button says how many units it has and draws every one; the focus stays on it.
    const care = card(page, 'Vård och omsorg');
    await care.getByRole('button', { name: 'Visa 1 underenhet', exact: true }).press('Enter');
    await expect(care.getByRole('button', { name: 'Dölj 1 underenhet', exact: true })).toBeFocused();
    await expect(shownUnits(page)).toHaveText('7 av 8 enheter visas');
    // A unit that only holds other units names its branch, and is not said to lack a manager.
    const homeCare = card(page, 'Hemtjänst');
    await expect(homeCare).toHaveAccessibleName('Hemtjänst, under Vård och omsorg. 4 personer i hela grenen');
    await expect(homeCare).not.toContainText('Ingen chef');
    await expect(homeCare).not.toContainText('0 personer');
    await care.getByRole('button', { name: 'Dölj 1 underenhet', exact: true }).press('Enter');
    await expect(homeCare).toHaveCount(0);
    await expect(shownUnits(page)).toHaveText('6 av 8 enheter visas');

    const all = page.getByRole('button', { name: 'Visa alla enheter', exact: true });
    const fold = page.getByRole('button', { name: 'Fäll ihop alla', exact: true });
    await all.press('Enter');
    await expect(shownUnits(page)).toHaveText('8 av 8 enheter visas');
    await expect(all).toBeDisabled();
    await expect(all).toBeFocused();
    await expect(card(page, 'Hemtjänst Centrum')).toHaveAccessibleName(
      'Hemtjänst Centrum, under Hemtjänst. Chef: Sara Pettersson. 4 personer på enheten',
    );
    await expectNoAxeViolations(page);

    // Every card's link and button is reached with Tab, in reading order, and the surface follows the focus: the
    // whole company is wider than the window, and no stop is left outside what is seen (2.4.11).
    await fold.focus();
    const stops: string[] = [];
    for (let stop = 0; stop < 13; stop++) {
      await page.keyboard.press('Tab');
      await expect.poll(() => focusOnSurface(page)).toBe(true);
      stops.push(await page.evaluate(() => document.activeElement?.textContent ?? ''));
    }
    expect(stops).toEqual([
      'Kommunen',
      'Dölj 2 underenheter',
      'Barn och utbildning',
      'Dölj 1 underenhet',
      'Grundskola',
      'Dölj 2 underenheter',
      'Bergsåkers skola',
      'Hagaskolan',
      'Vård och omsorg',
      'Dölj 1 underenhet',
      'Hemtjänst',
      'Dölj 1 underenhet',
      'Hemtjänst Centrum',
    ]);
    // The surface's own buttons come after the cards.
    await page.keyboard.press('Tab');
    await expect(surface.getByRole('button', { name: 'Zooma in', exact: true })).toBeFocused();

    await fold.press('Enter');
    await expect(shownUnits(page)).toHaveText('3 av 8 enheter visas');
    await expect(fold).toBeDisabled();
    await expect(card(page, 'Grundskola')).toHaveCount(0);
  });

  test('the canvas goes to a unit asked for by name, moves the focus to its card and keeps the unit between the views', async ({
    page,
  }) => {
    await page.setViewportSize(desktop);
    await open(page, canvasView);
    await expect(shownUnits(page)).toHaveText('6 av 8 enheter visas');
    const go = page.getByRole('combobox', { name: 'Gå till enhet' });
    await go.fill('Hemtjänst C');
    await page.getByRole('option', { name: /Hemtjänst Centrum/ }).click();
    await expect(page).toHaveURL(canvasView + '&unit=unit-omsorg-centrum');
    // The page is the same one: the surface has moved, and the way down to the unit is open.
    await expect(h1(page, 'Organisation')).toBeVisible();
    await expect(shownUnits(page)).toHaveText('8 av 8 enheter visas');
    const chosen = card(page, 'Hemtjänst Centrum');
    await expect(chosen.getByRole('link', { name: 'Hemtjänst Centrum', exact: true })).toBeFocused();
    await expect.poll(() => focusOnSurface(page)).toBe(true);
    await expect(chosen.getByText('Vald', { exact: true })).toBeVisible();
    await expect(card(page, 'Bergsåkers skola').getByText('Din enhet', { exact: true })).toBeVisible();
    await expectNoAxeViolations(page);

    // The unit tree opens the same unit's page, and the canvas stands at it again.
    const views = page.getByRole('radiogroup', { name: 'Organisationsvy' });
    await views.getByRole('radio', { name: 'Karta' }).focus();
    await page.keyboard.press('ArrowLeft');
    await expect(page).toHaveURL(unitUrl('unit-omsorg-centrum'));
    await expect(h1(page, 'Hemtjänst Centrum')).toBeVisible();
    await page.keyboard.press('ArrowRight');
    await expect(page).toHaveURL(canvasView + '&unit=unit-omsorg-centrum');
    await expect(card(page, 'Hemtjänst Centrum').getByText('Vald', { exact: true })).toBeVisible();

    // A unit that is not in the organisation is said to be gone, and the surface starts at the reader's own.
    await open(page, canvasView + '&unit=unit-nedlagd');
    await expect(page.getByText('Enheten finns inte i organisationen.', { exact: true })).toBeVisible();
    await expect(card(page, 'Bergsåkers skola').getByText('Din enhet', { exact: true })).toBeVisible();
  });

  test('every reader has the canvas, and another company is another surface with the focus kept on the picker', async ({
    page,
    api,
  }) => {
    api.admin = false;
    await page.setViewportSize(desktop);
    await open(page, '/organisation?view=canvas');
    await expect(page.getByRole('application', { name: 'Karta över Kommunen' })).toBeVisible();
    await expect(card(page, 'Bergsåkers skola').getByText('Din enhet', { exact: true })).toBeVisible();
    await expect(card(page, 'Grundskola').getByRole('link', { name: 'Grundskola', exact: true })).toHaveAttribute(
      'href',
      '/organisation?view=units&unit=unit-grundskola',
    );
    await expectNoAxeViolations(page);

    const company = page.getByRole('combobox', { name: 'Företag' });
    await company.press('Enter');
    await page.getByRole('option', { name: 'Kultur och fritid' }).click();
    await expect(page).toHaveURL('/organisation?view=canvas&company=unit-kultur');
    await expect(company).toBeFocused();
    await expect(page.getByRole('application', { name: 'Karta över Kultur och fritid' })).toBeVisible();
    await expect(shownUnits(page)).toHaveText('2 av 2 enheter visas');
    await expect(card(page, 'Arkivet')).toBeVisible();
    await expect(card(page, 'Kommunen')).toHaveCount(0);
  });

  test('a reader whose own unit is in no company chooses one for the canvas', async ({ page, api }) => {
    api.admin = false;
    api.organisation.units = api.organisation.units.filter(unit => unit.unitId !== 'unit-skola');
    await page.setViewportSize(desktop);
    await open(page, '/organisation?view=canvas');
    await expect(page.getByRole('heading', { name: 'Välj företag för att visa kartan' })).toBeVisible();
    await expect(page.getByRole('application')).toHaveCount(0);
    await expectNoAxeViolations(page);
    const company = page.getByRole('combobox', { name: 'Företag' });
    await company.press('Enter');
    await page.getByRole('option', { name: 'Kommunen' }).click();
    await expect(company).toBeFocused();
    await expect(page.getByRole('application', { name: 'Karta över Kommunen' })).toBeVisible();
    // No unit is the reader's own here: the company stands with the units directly under it.
    await expect(shownUnits(page)).toHaveText('3 av 7 enheter visas');
  });

  test('on a phone the canvas is not offered and its address draws the unit tree’s cards', async ({ page }) => {
    await page.setViewportSize(phone);
    await open(page, canvasView);
    const views = page.getByRole('radiogroup', { name: 'Organisationsvy' });
    await expect(views.getByRole('radio')).toHaveText(['Rapportering', 'Enhetsträd']);
    await expect(views.getByRole('radio', { name: 'Enhetsträd' })).toBeChecked();
    await expect(page.getByRole('application')).toHaveCount(0);
    await expect(
      region(page, 'Organisationsschema').getByRole('link', { name: 'Kommunen', exact: true }),
    ).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // A unit in the address is that unit's page, as in the unit tree.
    await page.setViewportSize(narrow);
    await open(page, canvasView + '&unit=unit-grundskola');
    await expect(h1(page, 'Grundskola')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
  });
});
