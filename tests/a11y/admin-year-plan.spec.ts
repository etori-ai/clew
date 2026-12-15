import type { Locator, Page } from '@playwright/test';
import { yearPlanEntries } from './year-plan';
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

/**
 * Administration › Årshjul (D168): the year plan as its administrator keeps it, on the suite's day, 4 November 2026.
 * The list by the next occurrence, with what has passed and an entry for a unit that is gone marked in words; an entry
 * added in a dialog by keyboard, with what is missing said on its field and the next occurrence said before it is
 * saved; an entry changed, sent with the revision it was read at, and the server's refusal as an alert that keeps what
 * was typed; an entry removed only on the second press; what Hem shows a manager on a chosen day; and the page's own
 * answer without the capability. Keyboard, focus, structure, axe and reflow, at desktop, phone and 320 px.
 */
const ALL = ['admin.connectors', 'admin.users', 'admin.appearance', 'admin.competence', 'admin.yearplan'] as const;
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
const dialogOf = (page: Page, name: string) => page.getByRole('dialog', { name });
/** An entry's title in the list, which is its way in: a link to its dialog. */
const entryLink = (page: Page, name: string) =>
  page.getByRole('main').getByRole('link', { name, exact: true }).and(page.locator('[href*="entry="]'));
/**
 * The line under the dialog's fields, a status region: the next occurrence, or what a removal does. The dialog's
 * buttons each hold an empty status region of their own, which this leaves out.
 */
const line = (dialog: Locator) =>
  dialog.getByRole('status').filter({ hasText: /Nästa tillfälle|Dagen har passerat|Posten tas bort/ });
/**
 * A field's error as it is drawn under the field. The dialog also speaks it once, in its own assertive region, so the
 * words are in the dialog twice.
 */
const problem = (dialog: Locator, words: string) => dialog.getByText(words, { exact: true }).first();
/** The dialog fades in: contrast is measured once every finite animation has run, not in the instant it opens. */
const settled = (page: Page) =>
  page.evaluate(() =>
    Promise.all(
      document
        .getAnimations()
        .filter(a => a.effect?.getComputedTiming().iterations !== Infinity)
        .map(a => a.finished.catch(() => undefined)),
    ).then(() => undefined),
  );

test.describe('Administration › Årshjul', () => {
  test.beforeEach(({ api }) => {
    api.admin = true;
    api.capabilities = [...ALL];
    api.yearPlan = yearPlanEntries();
  });
  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['phone', phone],
  ] as const)
    test.describe(layout, () => {
      test.use({ viewport });
      test('the list and the dialog have no axe violations and every focus stop is marked', async ({ page }) => {
        await open(page, '/admin/year-plan');
        await expect(page.getByRole('heading', { level: 1, name: 'Årshjul' })).toBeVisible();
        await expect(entryLink(page, 'Medarbetarenkät')).toBeVisible();
        await expectNoAxeViolations(page);
        const { unmarked } = await hiddenFocusStops(page);
        expect(unmarked).toEqual([]);
        await entryLink(page, 'Medarbetarenkät').click();
        await expect(dialogOf(page, 'Ändra post')).toBeVisible();
        await settled(page);
        await expectNoAxeViolations(page);
      });
    });
  test.describe('desktop', () => {
    test.use({ viewport: desktop });
    test('an administrator reaches it from the rail and reads each entry with when it is on, from when Hem shows it and whom it is for', async ({
      page,
    }) => {
      await open(page, '/admin/connectors');
      const sections = page.getByRole('navigation', { name: 'Administration', exact: true });
      await sections.getByRole('link', { name: 'Årshjul', exact: true }).click();
      await expect(page).toHaveURL(/\/admin\/year-plan$/);
      await expect(page).toHaveTitle(`Årshjul · ${SITE}`);
      // Astryx marks the current row on its link, which takes the focus.
      await expect(sections.getByRole('link', { name: 'Årshjul', exact: true })).toHaveAttribute(
        'aria-current',
        'true',
      );
      await expect(page.getByRole('status').filter({ hasText: 'poster' }).first()).toHaveText('6 poster');
      const table = page.getByRole('table', { name: 'Årshjulets poster' });
      await expect(table.getByRole('columnheader')).toHaveText(['Post', 'När', 'Visas på Hem', 'Gäller']);
      // By the next occurrence; what has passed stands last. A title opens its entry, so a row has no button.
      await expect(table.getByRole('link')).toHaveText([
        'Verksamhetsplan för nästa år',
        'Medarbetarenkät',
        'Årsbokslut och inventering',
        'Kvartalsuppföljning',
        'Löneöversyn',
        'Arbetsmiljörond',
      ]);
      await expect(table.getByRole('button')).toHaveCount(0);
      const plan = table.getByRole('row', { name: /Verksamhetsplan för nästa år/ });
      await expect(plan.getByRole('link')).toHaveAttribute('href', '/admin/year-plan?entry=yp-plan');
      await expect(plan).toContainText('Varje år i november');
      await expect(plan).toContainText('Nästa: 1–30 november 2026');
      await expect(plan).toContainText('14 dagar före start');
      await expect(plan).toContainText('Alla chefer');
      await expect(table.getByRole('row', { name: /Medarbetarenkät/ })).toContainText('10–24 november 2026');
      const pay = table.getByRole('row', { name: /Löneöversyn/ });
      await expect(pay).toContainText('Från första dagen');
      await expect(pay).toContainText('Chefer i Vård och omsorg');
      // Said in words, not by colour alone: the day has passed, and the unit is gone.
      const round = table.getByRole('row', { name: /Arbetsmiljörond/ });
      await expect(round).toContainText('Har passerat');
      await expect(round).toContainText('En enhet som inte finns kvar');
    });
    test('the rail draws Årshjul only for the one who holds admin.yearplan; an old link still gets the page’s answer', async ({
      page,
      api,
    }) => {
      api.capabilities = ['admin.connectors', 'admin.users'];
      await open(page, '/admin/connectors');
      const sections = page.getByRole('navigation', { name: 'Administration', exact: true });
      await expect(sections.getByRole('link', { name: 'Anslutna system' })).toBeVisible();
      await expect(sections.getByRole('link', { name: 'Årshjul', exact: true })).toHaveCount(0);
      await open(page, '/admin/year-plan');
      await expect(
        page.getByRole('heading', { level: 2, name: 'Årshjulet är inte tillgängligt för dig' }),
      ).toBeVisible();
      await expect(page.getByRole('main')).toContainText('Årshjulet kräver behörigheten Administrera årshjulet.');
      await expect(page.getByRole('link', { name: 'Lägg till post' })).toHaveCount(0);
      await expect(page.getByRole('table')).toHaveCount(0);
      await expectNoAxeViolations(page);
    });
    test('an empty year plan says what to do', async ({ page, api }) => {
      api.yearPlan = [];
      await open(page, '/admin/year-plan');
      await expect(page.getByRole('heading', { level: 2, name: 'Årshjulet är tomt' })).toBeVisible();
      await expect(page.getByRole('status').filter({ hasText: 'poster' })).toHaveText('Inga poster ännu');
      await expect(page.getByRole('main').getByRole('link', { name: 'Lägg till post' })).toHaveCount(2);
      await expectNoAxeViolations(page);
    });
    test('an entry is added by keyboard: what is missing is said on its field, the next occurrence is said, then it is saved and listed', async ({
      page,
      api,
    }) => {
      await open(page, '/admin/year-plan');
      const add = page.getByRole('link', { name: 'Lägg till post' });
      await add.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/admin/year-plan?entry=new');
      const dialog = dialogOf(page, 'Lägg till post');
      await expect(dialog).toBeVisible();
      await settled(page);
      await expectNoAxeViolations(page);

      const save = dialog.getByRole('button', { name: 'Spara', exact: true });
      await save.focus();
      await page.keyboard.press('Enter');
      const title = dialog.getByRole('textbox', { name: /Rubrik/ });
      await expect(problem(dialog, 'Skriv en rubrik.')).toBeVisible();
      await expect(title).toBeFocused();
      await expect(title).toHaveAttribute('aria-invalid', 'true');
      await expect(title).toHaveAccessibleDescription(/Skriv en rubrik\./);
      expect(api.yearPlanBodies).toEqual([]);

      await page.keyboard.type('Sommarsemester');
      // A link text without an address is said on the address, where the focus goes.
      await dialog.getByRole('textbox', { name: /Länkens text/ }).fill('Öppna semesterplanen');
      await save.focus();
      await page.keyboard.press('Enter');
      const address = dialog.getByRole('textbox', { name: /Länkens adress/ });
      await expect(problem(dialog, 'Skriv länkens adress.')).toBeVisible();
      await expect(address).toBeFocused();
      await expect(address).toHaveAccessibleDescription(/Skriv länkens adress\./);
      await page.keyboard.type('ftp://semester');
      await expect(problem(dialog, 'Adressen ska börja med https:// eller, för en sida i Clew, med /.')).toBeVisible();
      await address.fill('https://semester.example.org');

      // Every year, in March, from the 1st, for 31 days; shown 21 days before.
      const month = dialog.getByRole('combobox', { name: 'Månad' });
      await month.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('option', { name: 'Mars', exact: true }).click();
      await dialog.getByRole('spinbutton', { name: /Pågår i/ }).fill('31');
      await dialog.getByRole('spinbutton', { name: /Visas på Hem/ }).fill('21');
      await page.keyboard.press('Tab');
      // The next occurrence and the day Hem starts to show it, said in a status region before anything is saved.
      await expect(line(dialog)).toHaveText('Nästa tillfälle: 1–31 mars 2027. Hem visar posten från 8 februari 2027.');
      // Something the manager is to do: Hem lifts it while it is on, which the same line says before anything is saved.
      const weight = dialog.getByRole('combobox', { name: 'Posten är' });
      await expect(weight).toContainText('Något att känna till');
      await weight.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('option', { name: 'Något chefen ska göra', exact: true }).click();
      await expect(line(dialog)).toHaveText(
        'Nästa tillfälle: 1–31 mars 2027. Hem visar posten från 8 februari 2027. Medan den pågår lyfts den överst på Hem.',
      );
      // For one department's managers: the unit is asked for only then.
      await expect(dialog.getByRole('combobox', { name: /Enhet/ })).toHaveCount(0);
      const scope = dialog.getByRole('combobox', { name: 'Gäller' });
      await scope.focus();
      await page.keyboard.press('Enter');
      await page.getByRole('option', { name: 'Chefer i en förvaltning eller enhet', exact: true }).click();
      await save.focus();
      await page.keyboard.press('Enter');
      const unit = dialog.getByRole('combobox', { name: /Enhet/ });
      await expect(problem(dialog, 'Välj en enhet.')).toBeVisible();
      await expect(unit).toBeFocused();
      await page.keyboard.type('Vård');
      await page.getByRole('option', { name: /Vård och omsorg/ }).click();
      // The chosen unit takes the focus a moment after the press, and Enter on it would take the choice away: Spara is
      // next only once the focus has landed.
      await expect(problem(dialog, 'Välj en enhet.')).toBeHidden();
      await expect(dialog.getByRole('button', { name: /Vård och omsorg/ })).toBeFocused();
      await save.focus();
      await page.keyboard.press('Enter');

      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL('/admin/year-plan');
      expect(api.yearPlanBodies).toEqual([
        {
          method: 'POST',
          id: null,
          body: {
            title: 'Sommarsemester',
            link: { label: 'Öppna semesterplanen', href: 'https://semester.example.org' },
            time: { kind: 'yearly', month: 3, day: 1, days: 31 },
            showDaysBefore: 21,
            audience: { unitId: 'unit-omsorg' },
            focus: true,
          },
        },
      ]);
      await expect(notices(page).getByText('Sommarsemester finns nu i årshjulet.')).toBeAttached();
      const row = page.getByRole('table', { name: 'Årshjulets poster' }).getByRole('row', { name: /Sommarsemester/ });
      await expect(row).toContainText('Varje år i mars');
      await expect(row).toContainText('21 dagar före start');
      await expect(row).toContainText('Lyfts överst medan den pågår');
      await expect(row).toContainText('Chefer i Vård och omsorg');
    });
    test('the kind of time decides which fields are asked: a date, a period with its days in order, a month’s day', async ({
      page,
    }) => {
      await open(page, '/admin/year-plan?entry=new');
      const dialog = dialogOf(page, 'Lägg till post');
      const kind = dialog.getByRole('combobox', { name: 'När' });
      const choose = async (name: string) => {
        await kind.focus();
        await page.keyboard.press('Enter');
        await page.getByRole('option', { name, exact: true }).click();
      };
      await expect(dialog.getByRole('combobox', { name: 'Månad' })).toBeVisible();
      await choose('Varje månad');
      await expect(dialog.getByRole('combobox', { name: 'Månad' })).toHaveCount(0);
      await expect(dialog.getByRole('spinbutton', { name: /Dag i månaden/ })).toBeVisible();
      await choose('Varje kvartal');
      await expect(dialog.getByRole('spinbutton', { name: /Dag i kvartalets första månad/ })).toBeVisible();
      await choose('En period');
      await expect(dialog.getByRole('spinbutton', { name: /Pågår i/ })).toHaveCount(0);
      await dialog.getByRole('textbox', { name: /Rubrik/ }).fill('Budgetdagar');
      const first = dialog.getByRole('combobox', { name: /Första dagen/ });
      const last = dialog.getByRole('combobox', { name: /Sista dagen/ });
      await dialog.getByRole('button', { name: 'Spara', exact: true }).click();
      await expect(problem(dialog, 'Välj första dagen.')).toBeVisible();
      await expect(problem(dialog, 'Välj sista dagen.')).toBeVisible();
      await expect(first).toBeFocused();
      // A day is typed and left with Tab, as a person without a pointer does it.
      await page.keyboard.type('2027-05-10');
      await page.keyboard.press('Tab');
      await last.focus();
      await page.keyboard.type('2027-05-12');
      await page.keyboard.press('Tab');
      await expect(line(dialog)).toContainText('Nästa tillfälle: 10–12 maj 2027.');
      await choose('Ett datum');
      await expect(dialog.getByRole('combobox', { name: /Datum/ })).toBeVisible();
      await expect(dialog.getByRole('combobox', { name: /Första dagen/ })).toHaveCount(0);
    });
    test('an entry is changed with the revision it was read at, and a refusal is an alert that keeps what was typed', async ({
      page,
      api,
    }) => {
      await open(page, '/admin/year-plan');
      await entryLink(page, 'Årsbokslut och inventering').focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/admin/year-plan?entry=yp-bokslut');
      const dialog = dialogOf(page, 'Ändra post');
      await expect(dialog).toBeVisible();
      // The fields hold the entry.
      await expect(dialog.getByRole('textbox', { name: /Rubrik/ })).toHaveValue('Årsbokslut och inventering');
      await expect(dialog.getByRole('spinbutton', { name: /Pågår i/ })).toHaveValue('31');
      const lead = dialog.getByRole('spinbutton', { name: /Visas på Hem/ });
      await lead.fill('30');
      await page.keyboard.press('Tab');
      await expect(line(dialog)).toHaveText(
        'Nästa tillfälle: 1–31 december 2026. Hem visar posten från 1 november 2026.',
      );
      // Someone else changed it meanwhile: the server's words, as an alert, and nothing typed is lost.
      api.yearPlanRefusal = 'Posten har ändrats sedan sidan lästes. Läs in sidan igen och gör ändringen på nytt.';
      const save = dialog.getByRole('button', { name: 'Spara', exact: true });
      await save.focus();
      await page.keyboard.press('Enter');
      // The dialog's fields each hold an empty alert region of their own; this is the one over the buttons.
      await expect(
        dialog
          .getByRole('alert')
          .filter({ hasText: 'Posten har ändrats sedan sidan lästes. Läs in sidan igen och gör ändringen på nytt.' }),
      ).toBeVisible();
      await expect(dialog).toBeVisible();
      await expect(lead).toHaveValue('30');
      await save.focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL('/admin/year-plan');
      const sent = {
        method: 'PUT',
        id: 'yp-bokslut',
        body: {
          revision: 2,
          entry: {
            title: 'Årsbokslut och inventering',
            time: { kind: 'yearly', month: 12, day: 1, days: 31 },
            showDaysBefore: 30,
            audience: { unitId: null },
          },
        },
      };
      expect(api.yearPlanBodies).toEqual([sent, sent]);
      await expect(notices(page).getByText('Årsbokslut och inventering är ändrad.')).toBeAttached();
      await expect(
        page.getByRole('table', { name: 'Årshjulets poster' }).getByRole('row', { name: /Årsbokslut och inventering/ }),
      ).toContainText('30 dagar före start');
    });
    test('a change somebody else made while the dialog was open is not written over: the dialog names the revision its fields were filled from', async ({
      page,
      api,
    }) => {
      await open(page, '/admin/year-plan');
      await entryLink(page, 'Årsbokslut och inventering').focus();
      await page.keyboard.press('Enter');
      const dialog = dialogOf(page, 'Ändra post');
      const lead = dialog.getByRole('spinbutton', { name: /Visas på Hem/ });
      await expect(lead).toHaveValue('14');
      await lead.fill('30');
      await page.keyboard.press('Tab');
      // Somebody else changes the entry, and the list behind the dialog is read again (D46).
      api.yearPlan = api.yearPlan.map(e => (e.id === 'yp-bokslut' ? { ...e, showDaysBefore: 7, revision: 3 } : e));
      await api.changed();
      await expect(
        page
          .getByRole('table', { name: 'Årshjulets poster', includeHidden: true })
          .getByRole('row', { name: /Årsbokslut och inventering/, includeHidden: true }),
      ).toContainText('7 dagar före start');
      // The fields keep what was typed, and the change names the revision they were filled from, which is refused.
      await expect(lead).toHaveValue('30');
      const save = dialog.getByRole('button', { name: 'Spara', exact: true });
      await save.focus();
      await page.keyboard.press('Enter');
      await expect(
        dialog
          .getByRole('alert')
          .filter({ hasText: 'Posten har ändrats sedan sidan lästes. Läs in sidan igen och gör ändringen på nytt.' }),
      ).toBeVisible();
      expect(api.yearPlanBodies).toMatchObject([{ method: 'PUT', id: 'yp-bokslut', body: { revision: 2 } }]);
      expect(api.yearPlan.find(e => e.id === 'yp-bokslut')).toMatchObject({ showDaysBefore: 7, revision: 3 });
    });
    test('an entry for a unit that is gone says so in its dialog, and Escape closes the dialog back to the list', async ({
      page,
    }) => {
      await open(page, '/admin/year-plan?entry=yp-rond');
      const dialog = dialogOf(page, 'Ändra post');
      await expect(dialog).toContainText('Enheten som posten gällde finns inte kvar i organisationen');
      await expect(line(dialog)).toHaveText('Dagen har passerat, så posten visas inte för någon.');
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL('/admin/year-plan');
    });
    test('an entry is removed only on the second press, and Behåll withdraws the first', async ({ page, api }) => {
      await open(page, '/admin/year-plan?entry=yp-enkat');
      const dialog = dialogOf(page, 'Ändra post');
      const remove = dialog.getByRole('button', { name: 'Ta bort', exact: true });
      await remove.focus();
      await page.keyboard.press('Enter');
      await expect(line(dialog)).toHaveText(
        'Posten tas bort för alla den gäller. Tryck Ja, ta bort för att ta bort den.',
      );
      expect(api.yearPlanBodies).toEqual([]);
      const keep = dialog.getByRole('button', { name: 'Behåll', exact: true });
      await keep.focus();
      await page.keyboard.press('Enter');
      await expect(dialog.getByRole('button', { name: 'Ja, ta bort' })).toHaveCount(0);
      await expect(line(dialog)).toContainText('Nästa tillfälle: 10–24 november 2026.');

      await dialog.getByRole('button', { name: 'Ta bort', exact: true }).focus();
      await page.keyboard.press('Enter');
      await dialog.getByRole('button', { name: 'Ja, ta bort', exact: true }).focus();
      await page.keyboard.press('Enter');
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL('/admin/year-plan');
      expect(api.yearPlanBodies).toEqual([{ method: 'DELETE', id: 'yp-enkat', body: { revision: 1 } }]);
      await expect(notices(page).getByText('Medarbetarenkät är borttagen ur årshjulet.')).toBeAttached();
      await expect(entryLink(page, 'Medarbetarenkät')).toHaveCount(0);
      await expect(page.getByRole('status').filter({ hasText: 'poster' }).first()).toHaveText('5 poster');
    });
    test('the preview says what Hem shows a manager on a chosen day, for every manager or for one unit’s', async ({
      page,
    }) => {
      await open(page, '/admin/year-plan');
      const preview = page.getByRole('main');
      const said = preview.getByRole('status').filter({ hasText: 'Hem visar' });
      const shown = page.getByRole('list', { name: 'Vad Hem visar den dagen' }).getByRole('listitem');
      // Today, for a manager only what is for every manager reaches.
      await expect(said).toHaveText('Hem visar 2 poster för en chef den dagen.');
      await expect(shown).toHaveCount(2);
      await expect(shown.nth(0)).toContainText('Verksamhetsplan för nästa år');
      await expect(shown.nth(0)).toContainText('1–30 november 2026 · 26 dagar kvar · Alla chefer');
      // Between Christmas and the new year, for a manager in the school: the quarter's follow-up has begun to show.
      const day = preview.getByRole('combobox', { name: 'Dag' });
      await day.fill('');
      await page.keyboard.type('2026-12-28');
      await page.keyboard.press('Tab');
      await expect(said).toHaveText('Hem visar 1 post för en chef den dagen.');
      const unit = preview.getByRole('combobox', { name: /Chef i/ });
      await unit.focus();
      await page.keyboard.type('Bergs');
      await page.getByRole('option', { name: /Bergsäkers skola/ }).click();
      await expect(said).toHaveText('Hem visar 2 poster för en chef i Bergsäkers skola den dagen.');
      await expect(shown.nth(0)).toContainText('Årsbokslut och inventering');
      await expect(shown.nth(1)).toContainText('Kvartalsuppföljning');
      await expect(shown.nth(1)).toContainText('1–14 januari 2027 · Börjar om 4 dagar · Chefer i Bergsäkers skola');
      await expectNoAxeViolations(page);
    });
  });
  test.describe('phone', () => {
    test.use({ viewport: phone });
    test('the entries are a list, each with its facts on one line of text, and the dialog fills the screen', async ({
      page,
    }) => {
      await open(page, '/admin/year-plan');
      const list = page.getByRole('list', { name: 'Årshjulets poster' });
      await expect(list.getByRole('listitem')).toHaveCount(6);
      await expect(list.getByRole('listitem').first()).toContainText(
        'Varje år i november · Nästa: 1–30 november 2026 · 14 dagar före start · Alla chefer',
      );
      await expect(page.getByRole('table')).toHaveCount(0);
      await entryLink(page, 'Löneöversyn').click();
      const dialog = dialogOf(page, 'Ändra post');
      await expect(dialog.getByRole('button', { name: 'Spara', exact: true })).toBeVisible();
      await expect(dialog.getByRole('textbox', { name: /Rubrik/ })).toHaveValue('Löneöversyn');
    });
    test('the list, the preview and the dialog reflow at 320 px', async ({ page }) => {
      await page.setViewportSize(narrow);
      await open(page, '/admin/year-plan');
      await expect(page.getByRole('list', { name: 'Årshjulets poster' })).toBeVisible();
      await expect(page.getByRole('list', { name: 'Vad Hem visar den dagen' })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await open(page, '/admin/year-plan?entry=yp-plan');
      const dialog = dialogOf(page, 'Ändra post');
      await expect(dialog.getByRole('button', { name: 'Spara', exact: true })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      // With an error on a field and the removal asked for.
      await dialog.getByRole('textbox', { name: /Rubrik/ }).fill('');
      await dialog.getByRole('button', { name: 'Spara', exact: true }).click();
      await expect(problem(dialog, 'Skriv en rubrik.')).toBeVisible();
      await dialog.getByRole('button', { name: 'Ta bort', exact: true }).click();
      await expect(dialog.getByRole('button', { name: 'Ja, ta bort', exact: true })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
  });
});
