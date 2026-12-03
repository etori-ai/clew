import type { Page } from '@playwright/test';
import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  reflowProblems,
  test,
  type MockApi,
} from './support';
import { MAILING_PATH, SOURCE, SUMMARY_PATH, TALLY_PATH, ToolMock, mailing } from './source-tools';

/**
 * A tool of a connected system as its own page (D166; canvas boards 1 to 5): `/tools/<connector>/<ref>`, drawn from the
 * tool's declaration alone. The form has a field of every kind, each with its label, its help line and its mark; a press
 * with problems puts each at its field and the focus on the first; a run that ends within the start answers a document
 * in Clew's reader, released when the person starts again or leaves; a queued run is said once while it runs and its
 * text result takes the focus when it arrives, released once drawn; an erased document is said as a fact. Axe, keyboard
 * and reflow at 320 px.
 */
const main = (page: Page) => page.getByRole('main');
const given = (api: MockApi) => (api.tools = new ToolMock());
const run = (page: Page) => main(page).getByRole('button', { name: 'Kör', exact: true });
const result = (page: Page) => page.getByRole('heading', { level: 2, name: 'Resultat', exact: true });
const isFocused = (page: Page, name: string) =>
  expect
    .poll(() => page.evaluate(() => (document.activeElement as HTMLElement | null)?.getAttribute('aria-label') ?? ''))
    .toBe(name);

/** The mailing's form filled in as a person with a keyboard fills it. */
async function fillMailing(page: Page) {
  const m = main(page);
  await m.getByRole('textbox', { name: 'Rubrik' }).fill('Musikfest i centrum');
  await m
    .getByRole('textbox', { name: 'Brödtext' })
    .fill('Storgatan stängs på lördag.\n\nBussarna stannar vid Köpmangatan.');
  await m.getByRole('radiogroup', { name: 'Mall' }).getByRole('radio', { name: 'Information', exact: true }).check();
  await m.getByRole('group', { name: 'Kanaler' }).getByRole('checkbox', { name: 'Brev', exact: true }).check();
  const copies = m
    .getByRole('textbox', { name: 'Antal exemplar' })
    .or(m.getByRole('spinbutton', { name: 'Antal exemplar' }));
  await copies.fill('200');
  await copies.press('Tab');
  // A list's entries by the keyboard: Enter in one adds the next, which takes the focus.
  const first = m.getByRole('textbox', { name: 'Mottagarområden, rad 1' });
  await first.fill('Skönsmon');
  await first.press('Enter');
  await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 2' })).toBeFocused();
  await page.keyboard.type('Haga');
  // An entry too many, taken away by its button: the focus goes to the entry before it.
  await page.keyboard.press('Enter');
  await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 3' })).toBeFocused();
  await page.keyboard.type('Fel');
  const remove = m.getByRole('button', { name: 'Ta bort rad 3 i Mottagarområden' });
  await remove.focus();
  await page.keyboard.press('Enter');
  await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 3' })).toHaveCount(0);
  await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 2' })).toBeFocused();
}

test.describe("a tool's page", () => {
  test.use({ viewport: desktop });

  test('draws the form from the declaration: a field of every kind, its line and its mark, and what is saved', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, `${MAILING_PATH}?from=${encodeURIComponent('/tools')}`);
    await expect(page.getByRole('heading', { level: 1, name: 'Utskick', exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`Utskick · ${SITE}`);
    const m = main(page);
    await expect(m.getByText(mailing().description!)).toBeVisible();
    await expect(m.getByText(SOURCE, { exact: true })).toBeVisible();
    // The way back names where it leads.
    await expect(m.getByRole('link', { name: 'Alla verktyg' })).toHaveAttribute('href', '/tools');
    // A field of each kind, by its label, with its help line where it has one.
    await expect(m.getByRole('textbox', { name: 'Rubrik' })).toBeVisible();
    await expect(m.getByRole('textbox', { name: 'Brödtext' })).toBeVisible();
    await expect(m.getByText('Lämna en tom rad mellan styckena.')).toBeVisible();
    await expect(m.getByText('Sista svarsdag', { exact: true }).first()).toBeVisible();
    await expect(m.getByRole('radiogroup', { name: 'Mall' }).getByRole('radio')).toHaveCount(3);
    await expect(m.getByRole('group', { name: 'Kanaler' }).getByRole('checkbox')).toHaveCount(3);
    await expect(
      m.getByText('Ett heltal från 1 till 100 000.').or(m.getByText('Ett heltal från 1 till 100000.')),
    ).toBeVisible();
    await expect(m.getByRole('group', { name: 'Mottagarområden' })).toBeVisible();
    await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 1' })).toBeVisible();
    await expect(m.getByText('Ett område per rad, till exempel Skönsmon. Högst 50 rader.')).toBeVisible();
    // What the tool answers and what is saved of a run (D166 item 9).
    const about = m.getByRole('region', { name: 'Om verktyget' });
    await expect(about.getByText('Ett dokument, PDF')).toBeVisible();
    await expect(
      about.getByText(
        'Det du fyller i och dokumentet sparas inte efter att svaret har getts. Dokumentet raderas när du lämnar sidan, senast efter 15 minuter.',
      ),
    ).toBeVisible();
    // No model in it, so the page says nothing of one.
    await expect(about.getByText('AI-modell')).toHaveCount(0);
    // The result's panel beside the form, before anything is run.
    await expect(page.getByRole('complementary', { name: 'Resultat' })).toBeVisible();
    await expect(page.getByText('Resultatet visas här när verktyget har körts.')).toBeVisible();
    await expectNoAxeViolations(page);
    expect(api.tools!.starts).toEqual([]);
  });

  test('a press with problems puts each at its field and the focus on the first, and a second press says it', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MAILING_PATH);
    await run(page).click();
    const m = main(page);
    const title = m.getByRole('textbox', { name: 'Rubrik' });
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(m.getByText('Fyll i fältet.').first()).toBeVisible();
    await expect(m.getByText('Välj ett av alternativen.')).toBeVisible();
    await expect(m.getByText('Välj minst ett alternativ.')).toBeVisible();
    await expect(m.getByText('Ange ett tal.')).toBeVisible();
    await expect(m.getByText('Fyll i minst en rad.')).toBeVisible();
    await expectNoAxeViolations(page);
    // Fixed, a field's problem goes; the rest stay, and the next press goes to the first of them and says it.
    await title.fill('Musikfest');
    await run(page).click();
    await expect(m.getByRole('textbox', { name: 'Brödtext' })).toBeFocused();
    await expect.poll(() => announcements(page)).toContain('Fyll i fältet.');
    expect(api.tools!.starts).toEqual([]);
  });

  test('a document: a press runs it once, the reader shows it with a way to save it, and it is let go of', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, `${MAILING_PATH}?from=${encodeURIComponent('/tools')}`);
    await fillMailing(page);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts).toHaveLength(1);
    const [start] = tools.starts;
    expect(start!.version).toBe('1');
    expect(start!.operationId).toMatch(/^[0-9a-f-]{36}$/);
    expect(start!.values).toEqual({
      title: 'Musikfest i centrum',
      body: 'Storgatan stängs på lördag.\n\nBussarna stannar vid Köpmangatan.',
      template: 'information',
      channels: ['letter'],
      copies: 200,
      areas: ['Skönsmon', 'Haga'],
    });
    const panel = page.getByRole('complementary', { name: 'Resultat' });
    await expect(panel.getByRole('button', { name: 'Hämta dokumentet' })).toBeVisible();
    await expect(panel.locator('canvas').first()).toBeVisible();
    // The values stay on the form; nothing of them or of the result is in the address.
    await expect(main(page).getByRole('textbox', { name: 'Rubrik' })).toHaveValue('Musikfest i centrum');
    expect(page.url()).not.toContain('Musikfest');
    // A document is not released while it is on the page; starting again lets it go, and a new press is a new run.
    expect(tools.released).toEqual([]);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Börja om' }).click();
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expect(main(page).getByRole('textbox', { name: 'Rubrik' })).toHaveValue('');
    await fillMailing(page);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts[1]!.operationId).not.toBe(start!.operationId);
    // Leaving the page by its way back lets the second go too.
    await main(page).getByRole('link', { name: 'Alla verktyg' }).click();
    await expect(page).toHaveURL('/tools');
    await expect.poll(() => tools.released).toEqual(['run-1', 'run-2']);
  });

  test('a document erased since it was made is said as a fact, not as an error', async ({ page, api }) => {
    const tools = given(api);
    tools.erased = true;
    await open(page, MAILING_PATH);
    await fillMailing(page);
    await run(page).click();
    const panel = page.getByRole('complementary', { name: 'Resultat' });
    await expect(panel.getByText('Resultatet är raderat.')).toBeVisible();
    await expect(panel.getByRole('alert')).toHaveCount(0);
    await expect(panel.getByRole('button', { name: 'Hämta dokumentet' })).toHaveCount(0);
  });

  test('a queued text: said once while it runs, its heading takes the focus when it arrives, released once drawn', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.runningFor = 1;
    await open(page, SUMMARY_PATH);
    const m = main(page);
    // A model is used, and the page says so.
    await expect(
      m.getByRole('region', { name: 'Om verktyget' }).getByText('Ett av verktygets steg använder en AI-modell.'),
    ).toBeVisible();
    await m.getByRole('textbox', { name: 'Text' }).fill('Storgatan stängs på lördag för en musikfest.');
    await m.getByRole('radiogroup', { name: 'Längd' }).getByRole('radio', { name: 'Kort, tre punkter' }).check();
    await run(page).click();
    const panel = page.getByRole('complementary', { name: 'Resultat' });
    await expect(panel.getByText(`Verktyget körs i ${SOURCE}`)).toBeVisible();
    await expect(result(page)).toBeFocused({ timeout: 15_000 });
    await expect(panel.getByRole('heading', { name: 'Sammanfattning' })).toBeVisible();
    await expect(panel.getByRole('listitem')).toHaveCount(2);
    expect(tools.states.length).toBeGreaterThanOrEqual(2);
    const said = await announcements(page);
    expect(said.filter(s => s === `Verktyget körs i ${SOURCE}.`)).toHaveLength(1);
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expectNoAxeViolations(page);
  });

  test('a value: its rows in the one renderer, yes and no in Swedish, released once drawn', async ({ page, api }) => {
    const tools = given(api);
    await open(page, TALLY_PATH);
    await expect(main(page).getByText('En tabell')).toBeVisible();
    const since = main(page).getByRole('combobox', { name: /^Sedan/ });
    await since.fill('2026-11-01');
    await since.press('Tab');
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts[0]!.values).toEqual({ since: '2026-11-01' });
    const panel = page.getByRole('complementary', { name: 'Resultat' });
    // A table in the panel beside the form is its list of rows, under the tool's name with its system and count.
    await expect(panel.getByText(`${SOURCE}\u00a0· 2 rader`)).toBeVisible();
    const rows = panel.getByRole('list', { name: SOURCE }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Skönsmon');
    await expect(rows.nth(1)).toContainText('Haga');
    await expect(rows.nth(1)).toContainText('Ja');
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expectNoAxeViolations(page);
  });

  test('a refusal that names a field is drawn at it, and a changed tool keeps what still fits', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, MAILING_PATH);
    await fillMailing(page);
    tools.next = {
      status: 400,
      body: {
        error: 'Uppgifterna togs inte emot.',
        fields: [{ name: 'copies', message: 'Högst 5000 i ett utskick.' }],
      },
    };
    await run(page).click();
    const m = main(page);
    await expect(m.getByText('Högst 5000 i ett utskick.')).toBeVisible();
    const copies = m
      .getByRole('textbox', { name: 'Antal exemplar' })
      .or(m.getByRole('spinbutton', { name: 'Antal exemplar' }));
    await expect(copies).toBeFocused();
    // The tool was published again: its form is drawn anew, with what was filled in where the field is the same.
    const changed = mailing();
    changed.version = '2';
    changed.fields = changed.fields.filter(f => f.name !== 'replyBy');
    tools.next = { status: 409, body: { error: 'Verktyget har ändrats.', changed: true, declaration: changed } };
    await run(page).click();
    await expect(m.getByText('Verktyget har ändrats sedan formuläret visades')).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContain('Verktyget har ändrats sedan formuläret visades. Kontrollera uppgifterna och kör igen.');
    await expect(m.getByText('Sista svarsdag')).toHaveCount(0);
    await expect(m.getByRole('textbox', { name: 'Rubrik' })).toHaveValue('Musikfest i centrum');
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts.at(-1)!.version).toBe('2');
  });

  test('a tool the person may not run is the page that says it does not exist', async ({ page, api }) => {
    given(api);
    await open(page, '/tools/communication/secret');
    await expect(page.getByRole('heading', { level: 1, name: 'Verktyget finns inte' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe("a tool's page at 320 px", () => {
  test.use({ viewport: narrow });

  test('reflows: the form, its problems and the result under it in one column', async ({ page, api }) => {
    given(api);
    await open(page, MAILING_PATH);
    expect(await reflowProblems(page)).toEqual([]);
    await run(page).click();
    await expect(main(page).getByRole('textbox', { name: 'Rubrik' })).toBeFocused();
    expect(await reflowProblems(page)).toEqual([]);
    await fillMailing(page);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
