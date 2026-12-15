import type { Locator, Page } from '@playwright/test';
import { yearPlanEntries, type YearPlanStored } from './year-plan';
import { asNotice } from './data';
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
 * The year plan as a manager reads it (D168), on the suite's day, 4 November 2026. Hem's "Återkommande händelser": the
 * entries that are on and the ones that have begun to show, each a row with the day it turns on, its link (one out of
 * Clew marked as leaving) and a mark that says how far off that is, and the way to the whole year; no block for someone
 * the year plan is not for, on a day with nothing on, or when the read fails. An entry that asks the manager to do
 * something is lifted to Hem's focus surface while it is on, in the focus news' place when it is the newer of the two,
 * with its link, the way to the year and Stäng, which keeps it in the list and gives the surface back. The year's page: what is on now set apart, the year ahead as a timeline that is a
 * picture and hidden from a screen reader, then month by month under headings with rows that open by keyboard to what
 * they ask and why the reader has them; the way to the administration for the one who holds it; and its own answers
 * when the year plan is not for the reader, is empty or cannot be read. Structure, axe, focus stops and reflow at
 * desktop, phone and 320 px.
 */
/** The lifted entry: a region named by the entry, its heading. */
const lifted = (page: Page) => page.getByRole('main').locator('section[aria-labelledby="arshjul-fokus"]');
/** The focus news' card, which asks for the same surface. */
const newsCard = (page: Page) => page.getByRole('main').locator('section[aria-labelledby="fokusnyhet"]');
/** An entry that asks the manager to do something and begins on the suite's day, after the suite's focus news (3 November). */
const toDo = (): YearPlanStored => ({
  id: 'yp-betyg',
  revision: 1,
  title: 'Betyg och omdömen',
  text: 'Se till att terminens betyg är satta och signerade.',
  link: { label: 'Öppna kalendern', href: '/calendar' },
  time: { kind: 'period', from: '2026-11-04', to: '2026-11-18' },
  showDaysBefore: 7,
  audience: { unitId: null },
  focus: true,
});
const block = (page: Page) => page.getByRole('region', { name: 'Återkommande händelser' });
const section = (page: Page, name: string) => page.getByRole('region', { name, exact: true });
/** The line that says why the reader has an occurrence, where it is drawn: a closed row holds its line undrawn. */
const why = (within: Locator, words: string) => within.getByText(`Varför du får det: ${words}`).locator('visible=true');

test.describe('Årshjulet', () => {
  test.describe('desktop', () => {
    test.use({ viewport: desktop });
    test('Hem: what is on and what has begun to show, each row with the day it turns on, its link and how far off, and the way to the year', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries();
      await open(page, '/');
      await expect(block(page).getByRole('heading', { level: 2, name: 'Återkommande händelser' })).toBeVisible();
      const rows = block(page).getByRole('listitem');
      // What is on first, then what starts within the days its entry says. The entry a month off, the one for another
      // department and the one that has passed are not here.
      await expect(rows).toHaveCount(2);
      await expect(rows.nth(0)).toContainText('Verksamhetsplan för nästa år');
      await expect(rows.nth(0)).toContainText('Senast 30 november');
      await expect(rows.nth(0)).toContainText('26 dagar kvar');
      await expect(rows.nth(1)).toContainText('Medarbetarenkät');
      await expect(rows.nth(1)).toContainText('Börjar 10 november');
      await expect(rows.nth(1)).toContainText('Om 6 dagar');
      // What an entry asks is on the year's page, not in Hem's short row.
      await expect(block(page).getByText('Lämna enhetens mål och aktiviteter för nästa år.')).toHaveCount(0);
      await expect(block(page).getByText('Årsbokslut och inventering')).toHaveCount(0);
      await expect(block(page).getByText('Löneöversyn')).toHaveCount(0);
      // A link to a page of Clew's stays in the tab; one out of Clew says so in its name and opens a new tab.
      const inClew = rows.nth(0).getByRole('link');
      await expect(inClew).toHaveAccessibleName('Öppna Att göra');
      await expect(inClew).toHaveAttribute('href', '/todo');
      await expect(inClew).not.toHaveAttribute('target', '_blank');
      const out = rows.nth(1).getByRole('link');
      await expect(out).toHaveAccessibleName(/^Öppna enkäten\s*\(öppnas i ny flik\)$/);
      await expect(out).toHaveAttribute('href', 'https://enkat.example.org/2026');
      await expect(out).toHaveAttribute('target', '_blank');
      await expectNoAxeViolations(page);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);

      const all = block(page).getByRole('link', { name: 'Årshjul', exact: true });
      await all.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/year-plan');
      await expect(page.getByRole('heading', { level: 1, name: 'Årshjulet' })).toBeVisible();
    });
    test('Hem lifts an entry that asks the manager to do something while it is on; Stäng keeps it in the list and gives the focus to the box', async ({
      page,
      api,
    }) => {
      api.yearPlan = [...yearPlanEntries(), toDo()];
      await open(page, '/');
      const card = lifted(page);
      await expect(card.getByRole('heading', { level: 2, name: 'Betyg och omdömen' })).toBeVisible();
      // What it is and the day it ends over the title; under it what it asks, how long is left and whom it is for.
      await expect(card).toContainText('Årshjulet · Senast 18 november');
      await expect(card).toContainText('Se till att terminens betyg är satta och signerade.');
      await expect(card).toContainText('14 dagar kvar · Gäller alla chefer');
      await expect(card.getByRole('link', { name: 'Öppna kalendern', exact: true })).toHaveAttribute(
        'href',
        '/calendar',
      );
      await expect(card.getByRole('link', { name: 'Hela årshjulet', exact: true })).toHaveAttribute(
        'href',
        '/year-plan',
      );
      // One thing on the surface: the lifted entry is not a row too, and an older focus news is not drawn over it.
      await expect(block(page).getByRole('listitem')).toHaveCount(2);
      await expect(block(page).getByText('Betyg och omdömen')).toHaveCount(0);
      await expect(newsCard(page)).toHaveCount(0);
      await expectNoAxeViolations(page);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);

      const close = card.getByRole('button', { name: 'Stäng', exact: true });
      await close.focus();
      await page.keyboard.press('Enter');
      await expect(card).toHaveCount(0);
      // The button left with the card: the focus is in the box, and the entry is a row with the rest.
      await expect(page.getByRole('main').getByRole('textbox').first()).toBeFocused();
      await expect(block(page).getByRole('listitem').first()).toContainText('Betyg och omdömen');
      await expectNoAxeViolations(page);
      // Closed is kept for the occurrence: the next visit does not lift it again.
      await open(page, '/');
      await expect(block(page).getByRole('listitem').first()).toContainText('Betyg och omdömen');
      await expect(lifted(page)).toHaveCount(0);
    });
    test('the surface holds the newer of the entry and the focus news, the other is a row; nothing is lifted before it begins', async ({
      page,
      api,
    }) => {
      // The suite's focus news was published on 3 November.
      api.threads = api.threads.map(t => (t.id === 'rutin' ? asNotice(t, 'rutin', {}) : t));
      // An entry that began on 1 November waits in the list: the news is the newer.
      api.yearPlan = yearPlanEntries().map(e => (e.id === 'yp-plan' ? { ...e, focus: true } : e));
      await open(page, '/');
      await expect(newsCard(page)).toContainText('Ny rutin för läkemedelshantering');
      await expect(lifted(page)).toHaveCount(0);
      await expect(block(page).getByRole('listitem').first()).toContainText('Verksamhetsplan för nästa år');
      // One that began today is the newer: it has the surface, and the news stands first among what needs the person,
      // so a notice that asks for a read receipt never leaves Hem.
      api.yearPlan = [...yearPlanEntries(), toDo()];
      await open(page, '/');
      await expect(lifted(page).getByRole('heading', { level: 2, name: 'Betyg och omdömen' })).toBeVisible();
      await expect(newsCard(page)).toHaveCount(0);
      const needs = page.getByRole('region', { name: 'Behöver dig' });
      await expect(needs.getByRole('listitem').first()).toContainText('Ny rutin för läkemedelshantering');
      // Closed, it gives the surface back to the news.
      await lifted(page).getByRole('button', { name: 'Stäng', exact: true }).click();
      await expect(newsCard(page)).toContainText('Ny rutin för läkemedelshantering');
      await expect(lifted(page)).toHaveCount(0);
      await expect(needs).not.toContainText('Ny rutin för läkemedelshantering');
      // The survey asks the manager to do something but starts on 10 November: it shows as a row until it is on.
      api.threads = api.threads.filter(t => t.id !== 'rutin');
      api.yearPlan = yearPlanEntries().map(e => (e.id === 'yp-enkat' ? { ...e, focus: true } : e));
      await open(page, '/');
      await expect(block(page).getByRole('listitem')).toHaveCount(2);
      await expect(lifted(page)).toHaveCount(0);
    });
    test('the surface is drawn once the year plan has answered, so the focus news never stands there first and then gives way', async ({
      page,
      api,
    }) => {
      api.threads = api.threads.map(t => (t.id === 'rutin' ? asNotice(t, 'rutin', {}) : t));
      api.yearPlan = [...yearPlanEntries(), toDo()];
      let answer = () => {};
      api.yearPlanHeld = new Promise<void>(resolve => (answer = resolve));
      // Not `open`: it waits for every read, and this one is held.
      await page.goto('/');
      const needs = page.getByRole('region', { name: 'Behöver dig' });
      await expect(needs.getByRole('listitem').first()).toBeVisible();
      // What needs the person is read and the year plan is not: neither has the surface, and the news is no row yet.
      await expect(newsCard(page)).toHaveCount(0);
      await expect(lifted(page)).toHaveCount(0);
      await expect(needs).not.toContainText('Ny rutin för läkemedelshantering');
      answer();
      await expect(lifted(page).getByRole('heading', { level: 2, name: 'Betyg och omdömen' })).toBeVisible();
      await expect(newsCard(page)).toHaveCount(0);
      await expect(needs.getByRole('listitem').first()).toContainText('Ny rutin för läkemedelshantering');
    });
    test('someone who is no manager has their focus news without waiting for the year plan', async ({ page, api }) => {
      api.threads = api.threads.map(t => (t.id === 'rutin' ? asNotice(t, 'rutin', {}) : t));
      api.employee = true;
      api.yearPlanHeld = new Promise<void>(() => {});
      await page.goto('/');
      await expect(newsCard(page)).toContainText('Ny rutin för läkemedelshantering');
    });
    test('Hem draws no block for someone who is no manager, on a day with nothing on, or when the read fails', async ({
      page,
      api,
    }) => {
      // Nothing written yet.
      await open(page, '/');
      await expect(page.getByRole('region', { name: 'I dag' })).toBeVisible();
      await expect(block(page)).toHaveCount(0);
      // Entries, read by an employee: the server answers with nothing.
      api.yearPlan = yearPlanEntries();
      api.employee = true;
      await open(page, '/');
      await expect(page.getByRole('region', { name: 'I dag' })).toBeVisible();
      await expect(block(page)).toHaveCount(0);
      // The read fails: Hem says nothing about it.
      api.employee = false;
      api.yearPlanFails = true;
      await open(page, '/');
      await expect(page.getByRole('region', { name: 'I dag' })).toBeVisible();
      await expect(block(page)).toHaveCount(0);
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
    test('the year’s page: what is on now set apart, the year ahead as a picture, then each month under its heading with rows that open', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries();
      await open(page, '/year-plan');
      await expect(page).toHaveTitle(`Årshjulet · ${SITE}`);
      await expect(page.getByRole('heading', { level: 1, name: 'Årshjulet' })).toBeVisible();
      await expect(
        page
          .getByRole('main')
          .getByText(
            'Det som återkommer under året och gäller dig, tolv månader framåt. I dag är det 4 november 2026.',
          ),
      ).toBeVisible();
      const main = page.getByRole('main');
      await expect(main.getByRole('heading', { level: 2 })).toHaveText(['Pågår nu', 'Året framåt', 'Månad för månad']);
      await expect(main.getByRole('heading', { level: 3 })).toHaveText([
        'November 2026',
        'December 2026',
        'Januari 2027',
        'April 2027',
        'Juli 2027',
        'Oktober 2027',
        'November 2027',
      ]);
      // What is on, with how long is left and its link, and how many it is after the heading.
      const now = section(page, 'Pågår nu');
      await expect(now).toContainText('1 post');
      await expect(now).toContainText('Verksamhetsplan för nästa år');
      await expect(now).toContainText('1–30 november 2026 · 26 dagar kvar');
      await expect(now.getByRole('link', { name: 'Öppna Att göra' })).toHaveAttribute('href', '/todo');
      // A list, so a screen reader says how many are on and where one ends: its link is inside its own item.
      const on = now.getByRole('list', { name: 'Pågår nu' }).getByRole('listitem');
      await expect(on).toHaveCount(1);
      await expect(on.first().getByRole('link', { name: 'Öppna Att göra' })).toBeVisible();
      // The timeline is a picture of the list: drawn, said to be so, and nothing of it is in the accessibility tree.
      const ahead = section(page, 'Året framåt');
      await expect(ahead).toContainText('Tidslinjen visar samma poster som listan månad för månad.');
      const picture = ahead.locator('[aria-hidden="true"]').first();
      await expect(picture).toBeVisible();
      await expect(picture).toContainText('Verksamhetsplan för nästa år');
      await expect(picture).toContainText('jan 2027');
      await expect(ahead.getByRole('button')).toHaveCount(0);
      await expect(ahead.getByRole('link')).toHaveCount(0);
      // A month's rows are closed: each says when and what, and what is on says so.
      const november = section(page, 'November 2026');
      await expect(november).toContainText('2 poster');
      const rows = november.getByRole('button');
      await expect(rows).toHaveCount(2);
      const plan = november.getByRole('button', { name: /Verksamhetsplan för nästa år/ });
      await expect(plan).toHaveAccessibleName(/1–30 november 2026\s*Verksamhetsplan för nästa år\s*Pågår nu/);
      await expect(plan).toHaveAttribute('aria-expanded', 'false');
      await expect(november.getByText('Lämna enhetens mål och aktiviteter för nästa år.')).toBeHidden();
      // Opened by keyboard, a row says what it asks, how far off it is, why the reader has it, and its link.
      await plan.focus();
      await page.keyboard.press('Enter');
      await expect(plan).toHaveAttribute('aria-expanded', 'true');
      await expect(november.getByText('Lämna enhetens mål och aktiviteter för nästa år.')).toBeVisible();
      await expect(november.getByText('26 dagar kvar', { exact: true })).toBeVisible();
      // Every row of the month holds the line; only the open row's is drawn.
      await expect(why(november, 'Posten gäller alla chefer.')).toHaveCount(1);
      await expect(november.getByRole('link', { name: 'Öppna Att göra' })).toHaveAttribute('href', '/todo');
      // Another row of the month opens beside it; the first stays open.
      const survey = november.getByRole('button', { name: /Medarbetarenkät/ });
      await expect(survey).not.toHaveAccessibleName(/Pågår nu/);
      await survey.focus();
      await page.keyboard.press('Space');
      await expect(survey).toHaveAttribute('aria-expanded', 'true');
      await expect(plan).toHaveAttribute('aria-expanded', 'true');
      await expect(november.getByText('Börjar om 6 dagar', { exact: true })).toBeVisible();
      await expect(november.getByRole('link', { name: /^Öppna enkäten/ })).toHaveAttribute('target', '_blank');
      // An entry for the reader's own unit is theirs, and says whose it is; one for another department is not on the page.
      const january = section(page, 'Januari 2027');
      const quarter = january.getByRole('button', { name: /Kvartalsuppföljning/ });
      await expect(quarter).toHaveAccessibleName(/1–14 januari 2027/);
      await quarter.click();
      await expect(why(january, 'Posten gäller chefer i Bergsäkers skola och enheterna under.')).toHaveCount(1);
      await expect(main.getByText('Löneöversyn')).toHaveCount(0);
      await expect(main.getByText('Arbetsmiljörond')).toHaveCount(0);
      // The same entry a year on is its own row.
      await expect(section(page, 'November 2027').getByRole('button')).toHaveAccessibleName(/1–30 november 2027/);
      // Closed again, a row hides what it held.
      await plan.focus();
      await page.keyboard.press('Enter');
      await expect(plan).toHaveAttribute('aria-expanded', 'false');
      await expect(november.getByText('Lämna enhetens mål och aktiviteter för nästa år.')).toBeHidden();
      // Someone who does not administer the year plan has no way to its administration.
      await expect(main.getByRole('link', { name: 'Förvalta årshjulet' })).toHaveCount(0);
      await expectNoAxeViolations(page);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);

      const back = page.getByRole('main').getByRole('link', { name: 'Hem', exact: true });
      await back.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/');
    });
    test('the year’s page gives the one who administers the year plan the way to its administration', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries();
      api.admin = true;
      api.capabilities = ['admin.yearplan'];
      await open(page, '/year-plan');
      const manage = page.getByRole('main').getByRole('link', { name: 'Förvalta årshjulet' });
      await expect(manage).toHaveAttribute('href', '/admin/year-plan');
      await expectNoAxeViolations(page);
      await manage.focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL('/admin/year-plan');
    });
    test('the year’s page with nothing on says so in its panel, and the list starts with what comes', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries().filter(entry => entry.id === 'yp-bokslut');
      await open(page, '/year-plan');
      const now = section(page, 'Pågår nu');
      await expect(now).toContainText('0 poster');
      await expect(now).toContainText('Inget pågår just nu. Nästa står överst i listan.');
      await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveText(['December 2026']);
      await expectNoAxeViolations(page);
    });
    test('the year’s page says when the year plan is not for the reader, when it is empty, and when it cannot be read', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries();
      api.employee = true;
      await open(page, '/year-plan');
      await expect(page.getByRole('heading', { level: 2, name: 'Årshjulet gäller chefer' })).toBeVisible();
      await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveCount(0);
      await expectNoAxeViolations(page);

      api.employee = false;
      api.yearPlan = [];
      await open(page, '/year-plan');
      await expect(
        page.getByRole('heading', { level: 2, name: 'Inget i årshjulet de närmaste tolv månaderna' }),
      ).toBeVisible();
      await expectNoAxeViolations(page);

      api.yearPlan = yearPlanEntries();
      api.yearPlanFails = true;
      await open(page, '/year-plan');
      await expect(page.getByRole('main').getByRole('alert')).toHaveText('Årshjulet kunde inte hämtas just nu.');
      await expectNoAxeViolations(page);
      api.yearPlanFails = false;
      const again = page.getByRole('button', { name: 'Försök igen' });
      await again.focus();
      await page.keyboard.press('Enter');
      await expect(section(page, 'Pågår nu')).toBeVisible();
      await expect(page.getByRole('alert')).toHaveCount(0);
    });
  });
  test.describe('phone', () => {
    test.use({ viewport: phone });
    test('Hem’s block and the year’s page have no axe violations and every focus stop is marked', async ({
      page,
      api,
    }) => {
      api.yearPlan = yearPlanEntries();
      await open(page, '/');
      await expect(block(page).getByRole('listitem')).toHaveCount(2);
      await expectNoAxeViolations(page);
      await open(page, '/year-plan');
      await expect(section(page, 'Pågår nu')).toBeVisible();
      // No timeline on a phone: a year in that width says nothing the list does not.
      await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText([
        'Pågår nu',
        'Månad för månad',
      ]);
      const plan = section(page, 'November 2026').getByRole('button', { name: /Verksamhetsplan för nästa år/ });
      await plan.focus();
      await page.keyboard.press('Enter');
      await expect(why(section(page, 'November 2026'), 'Posten gäller alla chefer.')).toHaveCount(1);
      await expectNoAxeViolations(page);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);
    });
    test('the lifted entry has no axe violations on a phone and reflows at 320 px', async ({ page, api }) => {
      api.yearPlan = [...yearPlanEntries(), toDo()];
      await open(page, '/');
      await expect(lifted(page).getByRole('heading', { level: 2, name: 'Betyg och omdömen' })).toBeVisible();
      await expectNoAxeViolations(page);
      await page.setViewportSize(narrow);
      await expect(lifted(page).getByRole('button', { name: 'Stäng', exact: true })).toBeVisible();
      expect(await reflowProblems(page, lifted(page))).toEqual([]);
    });
    test('Hem’s block and the year’s page reflow at 320 px', async ({ page, api }) => {
      api.yearPlan = yearPlanEntries();
      await page.setViewportSize(narrow);
      await open(page, '/');
      await expect(block(page).getByRole('listitem')).toHaveCount(2);
      expect(await reflowProblems(page, block(page))).toEqual([]);
      await open(page, '/year-plan');
      await expect(section(page, 'Pågår nu')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      const plan = section(page, 'November 2026').getByRole('button', { name: /Verksamhetsplan för nästa år/ });
      await plan.focus();
      await page.keyboard.press('Enter');
      await expect(
        section(page, 'November 2026').getByText('Lämna enhetens mål och aktiviteter för nästa år.'),
      ).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
  });
});
