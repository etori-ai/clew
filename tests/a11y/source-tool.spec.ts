import type { Locator, Page } from '@playwright/test';
import type { ToolStart, ToolStartRef } from '@clew/contracts';
import { TOOL_CALL_MS, TOOL_RUN_LIMIT_MS } from '@clew/contracts/tools';
import {
  SITE,
  announcements,
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  pagesNav,
  reflowProblems,
  test,
  type MockApi,
} from './support';
import { NOW } from './data';
import { menuRow, menuRows } from './phonebook';
import {
  BOUNDS_PATH,
  HOSTILE_TEXT,
  MAILING_PATH,
  REVIEW_PATH,
  SOURCE,
  SUMMARY_PATH,
  TALLY_PATH,
  ToolMock,
  atBounds,
  mailing,
  summary,
} from './source-tools';

/**
 * A tool of a connected system as its own page (D179; canvas boards 1 to 5 and 20): `/tools/<connector>/<ref>`, drawn
 * from the tool's declaration alone. The form: a field of every kind with its label, its line and its mark; a press with
 * problems puts each at its field, tied to it, with the focus on the first, and says how many; a date or a number holding
 * text it did not take is one of them, so the value from before is never sent; an optional choice can be taken back. A
 * run: one that ends within the start answers a document in Clew's reader, every document held, saved under a safe
 * name, released when the person starts again, leaves or the page is hidden; a queued one is said once while it runs,
 * and its result takes the focus only from "Kör"; a failure says its code, a silent source the limit, a run the source no
 * longer knows that it failed; a start that got no answer may be sent again as the same press until the form changes,
 * and a refusal may not; what answers after the page is left is released and says nothing; a kept run is never
 * released. A text is drawn inert; a tool that needs a file has no form; a form at the profile's bounds reflows. Axe,
 * keyboard and reflow at 320 px.
 */
const main = (page: Page) => page.getByRole('main');
const given = (api: MockApi) => (api.tools = new ToolMock());
const run = (page: Page) => main(page).getByRole('button', { name: 'Kör', exact: true });
const result = (page: Page) => page.getByRole('heading', { level: 2, name: 'Resultat', exact: true });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Resultat' });
const copiesOf = (m: Locator) =>
  m.getByRole('textbox', { name: /^Antal exemplar/ }).or(m.getByRole('spinbutton', { name: /^Antal exemplar/ }));
const fieldOf = (m: Locator, name: string) => m.locator(`[data-tool-field="${name}"]`);
/**
 * The reader is ready: "Läs som text" is drawn disabled until the PDF is read and then fades in. Axe leaves a disabled
 * control out, and read in the first frame of the fade it reports the half transparent text one run in a few. Waited
 * for here, the fade is one of the running animations the check lets end.
 */
const readerReady = (page: Page) =>
  expect(page.getByRole('button', { name: 'Läs som text' })).not.toHaveAttribute('aria-disabled', 'true');

/** The mailing's form filled in as a person with a keyboard fills it. */
async function fillMailing(page: Page) {
  const m = main(page);
  await m.getByRole('textbox', { name: /^Rubrik/ }).fill('Musikfest i centrum');
  await m
    .getByRole('textbox', { name: /^Brödtext/ })
    .fill('Storgatan stängs på lördag.\n\nBussarna stannar vid Köpmangatan.');
  await m.getByRole('radiogroup', { name: /^Mall/ }).getByRole('radio', { name: 'Information', exact: true }).check();
  await m
    .getByRole('group', { name: /^Kanaler/ })
    .getByRole('checkbox', { name: 'Brev', exact: true })
    .check();
  const copies = copiesOf(m);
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
/** The summary's form filled in, and pressed. */
async function runSummary(page: Page) {
  const m = main(page);
  await m.getByRole('textbox', { name: /^Text/ }).fill('Storgatan stängs på lördag för en musikfest.');
  await m
    .getByRole('radiogroup', { name: /^Längd/ })
    .getByRole('radio', { name: 'Kort, tre punkter' })
    .check();
  await run(page).click();
}
/**
 * The page's clock held still from here on (after `page.clock.install` and the page's first load): a fake clock that is
 * installed keeps ticking with real time, so a slow step of the test (axe) would let questions about a run through
 * unasked for. Held, time moves only by `runFor`.
 */
const holdClock = (page: Page) => page.clock.pauseAt(new Date(Date.parse(NOW) + 60_000));
/** What was said aloud from the `from`-th announcement on. */
const saidSince = async (page: Page, from: number) => (await announcements(page)).slice(from);

test.describe("a tool's page: the form", () => {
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
    await expect(m.getByRole('link', { name: 'Alla verktyg' })).toHaveAttribute('href', '/tools');
    // A field of each kind, by its label; the required ones marked, to the eye and to a screen reader.
    const title = m.getByRole('textbox', { name: /^Rubrik/ });
    await expect(title).toHaveAttribute('aria-required', 'true');
    await expect(m.getByRole('textbox', { name: /^Brödtext/ })).toHaveAttribute('aria-required', 'true');
    await expect(m.getByText('Lämna en tom rad mellan styckena.')).toBeVisible();
    const replyBy = m.getByRole('combobox', { name: /^Sista svarsdag/ });
    await expect(replyBy).toBeVisible();
    await expect(replyBy).not.toHaveAttribute('aria-required', 'true');
    await expect(m.getByRole('radiogroup', { name: /^Mall/ }).getByRole('radio')).toHaveCount(3);
    await expect(m.getByRole('group', { name: /^Kanaler/ }).getByRole('checkbox')).toHaveCount(3);
    await expect(copiesOf(m)).toHaveAttribute('aria-required', 'true');
    await expect(m.getByText(/^Ett heltal från 1 till 100\s?000\.$/)).toBeVisible();
    await expect(m.getByRole('group', { name: /^Mottagarområden/ })).toBeVisible();
    await expect(m.getByText('Ett område per rad, till exempel Skönsmon. Högst 50 rader.')).toBeVisible();
    // The mark beside each required label, and none beside the optional date's.
    for (const name of ['title', 'body', 'template', 'channels', 'copies', 'areas'])
      await expect(fieldOf(m, name).getByText('Obligatoriskt')).toHaveCount(1);
    await expect(fieldOf(m, 'replyBy').getByText('Obligatoriskt')).toHaveCount(0);
    // What the tool answers and what is saved of a run (D179 item 9).
    const about = m.getByRole('region', { name: 'Om verktyget' });
    await expect(about.getByText('Ett dokument, PDF')).toBeVisible();
    await expect(
      about.getByText(
        'Det du fyller i och dokumentet sparas inte efter att svaret har getts. Dokumentet raderas när du lämnar sidan, senast efter 15 minuter.',
      ),
    ).toBeVisible();
    await expect(about.getByText('AI-modell')).toHaveCount(0);
    await expect(panel(page)).toBeVisible();
    await expect(page.getByText('Resultatet visas här när verktyget har körts.')).toBeVisible();
    await expectNoAxeViolations(page);
    expect(api.tools!.starts).toEqual([]);
  });

  test('a press with problems ties each to its field, puts the focus on the first and says how many, every time', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MAILING_PATH);
    const m = main(page);
    const before = (await announcements(page)).length;
    await run(page).click();
    const title = m.getByRole('textbox', { name: /^Rubrik/ });
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    // Each message is its own field's description, not only somewhere on the page.
    await expect(title).toHaveAccessibleDescription(/Fyll i fältet\./);
    await expect(m.getByRole('textbox', { name: /^Brödtext/ })).toHaveAccessibleDescription(/Fyll i fältet\./);
    await expect(copiesOf(m)).toHaveAccessibleDescription(/Ange ett tal\./);
    await expect(m.getByRole('radiogroup', { name: /^Mall/ })).toHaveAccessibleDescription(
      /Välj ett av alternativen\./,
    );
    await expect(m.getByRole('group', { name: /^Kanaler/ })).toHaveAccessibleDescription(/Välj minst ett alternativ\./);
    await expect(m.getByRole('group', { name: /^Mottagarområden/ })).toHaveAccessibleDescription(
      /Fyll i minst en rad\./,
    );
    await expect.poll(() => saidSince(page, before)).toContain('6 uppgifter behöver rättas.');
    await expectNoAxeViolations(page);
    // Fixed, a field's problem goes; the next press goes to the first left and says the new count.
    await title.fill('Musikfest');
    await expect(title).not.toHaveAttribute('aria-invalid', 'true');
    await run(page).click();
    await expect(m.getByRole('textbox', { name: /^Brödtext/ })).toBeFocused();
    await expect.poll(() => saidSince(page, before)).toContain('5 uppgifter behöver rättas.');
    expect(api.tools!.starts).toEqual([]);
  });

  test('a number or a date holding text it did not take is a problem: the value from before is never sent', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, MAILING_PATH);
    await fillMailing(page);
    const m = main(page);
    // 200 was taken; "2oo" is not, and the field keeps it with its error.
    const copies = copiesOf(m);
    await copies.fill('2oo');
    await copies.press('Tab');
    await run(page).click();
    await expect(copies).toBeFocused();
    await expect(copies).toHaveAccessibleDescription(/Ange ett heltal\./);
    expect(tools.starts).toEqual([]);
    await copies.fill('200');
    await copies.press('Tab');
    // An optional date typed as no date there is: not sent as nothing, but held as the field's problem.
    const replyBy = m.getByRole('combobox', { name: /^Sista svarsdag/ });
    await replyBy.fill('31/2');
    await replyBy.press('Tab');
    await run(page).click();
    await expect(replyBy).toBeFocused();
    await expect(replyBy).toHaveAccessibleDescription(/Skriv ett|Datumet går inte/);
    expect(tools.starts).toEqual([]);
    // Emptied, the date is no answer and the press goes.
    await replyBy.fill('');
    await replyBy.press('Tab');
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts).toHaveLength(1);
    expect(tools.starts[0]!.values).toMatchObject({ copies: 200 });
    expect(tools.starts[0]!.values).not.toHaveProperty('replyBy');
  });

  test('an optional choice can be taken back, and is then not sent', async ({ page, api }) => {
    const tools = given(api);
    tools.pages['communication/summary']!.declaration.fields.push({
      kind: 'choice',
      name: 'tone',
      label: 'Ton',
      required: false,
      options: [
        { value: 'plain', label: 'Saklig' },
        { value: 'warm', label: 'Varm' },
      ],
    });
    await open(page, SUMMARY_PATH);
    const m = main(page);
    const tone = m.getByRole('combobox', { name: /^Ton/ });
    await tone.click();
    await page.getByRole('option', { name: 'Saklig' }).click();
    await expect(tone).toContainText('Saklig');
    await expectNoAxeViolations(page);
    await fieldOf(m, 'tone').getByRole('button').last().click();
    await expect(tone).not.toContainText('Saklig');
    await runSummary(page);
    await expect.poll(() => tools.starts.length).toBe(1);
    expect(tools.starts[0]!.values).not.toHaveProperty('tone');
  });

  test('a tool the person may not run is the page that says it does not exist', async ({ page, api }) => {
    given(api);
    await open(page, '/tools/communication/secret');
    await expect(page.getByRole('heading', { level: 1, name: 'Verktyget finns inte' })).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe("a tool's page: files, which it cannot take yet", () => {
  test.use({ viewport: desktop });

  test('a tool that needs a file has its facts and says, as a fact, that files cannot be handed in here yet', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, REVIEW_PATH);
    const m = main(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Granska avtal' })).toBeVisible();
    await expect(m.getByText('Ladda upp ett avtal och få det granskat mot kommunens checklista.')).toBeVisible();
    await expect(m.getByText('Verktyget behöver en fil, och filer kan inte lämnas här ännu.')).toBeVisible();
    await expect(m.getByRole('alert')).toHaveCount(0);
    // No form and nothing to press.
    await expect(run(page)).toHaveCount(0);
    await expect(m.getByRole('textbox')).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
    await expect(m.getByRole('region', { name: 'Om verktyget' })).toContainText(
      'Verktyget behöver en fil, som kan lämnas i Kommunikation men inte här ännu.',
    );
    await expectNoAxeViolations(page);
  });

  test('a tool whose files are optional runs without them, and a refusal that names its slot says the slot', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.pages['communication/summary']!.declaration.files.push({
      name: 'attachment',
      label: 'Bilaga',
      required: false,
      maxFiles: 1,
      maxBytes: 1024 * 1024,
      mediaTypes: ['application/pdf'],
    });
    await open(page, SUMMARY_PATH);
    const m = main(page);
    await expect(m.getByRole('region', { name: 'Om verktyget' })).toContainText(
      'En fil kan lämnas i Kommunikation men inte här ännu.',
    );
    tools.next = {
      status: 400,
      body: { error: 'Uppgifterna togs inte emot.', fields: [{ name: 'attachment', message: 'Filen saknas.' }] },
    };
    await runSummary(page);
    await expect(m.getByText('Uppgifterna togs inte emot.')).toBeVisible();
    await expect(m.getByText('Bilaga: Filen saknas.')).toBeVisible();
    await expect.poll(() => announcements(page)).toContain('Uppgifterna togs inte emot. Bilaga: Filen saknas.');
    // The same form runs.
    await run(page).click();
    await expect(result(page)).toBeFocused({ timeout: 10_000 });
  });
});

test.describe("a tool's page: a document", () => {
  test.use({ viewport: desktop });

  test('a press runs it once, the reader shows it, it is saved under a safe name, and it is let go of', async ({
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
    await expect(panel(page).locator('canvas').first()).toBeVisible();
    // The source named it "Utskick.pdf.exe": it is saved as the PDF it is.
    const download = page.waitForEvent('download');
    await panel(page).getByRole('button', { name: 'Hämta dokumentet' }).click();
    expect((await download).suggestedFilename()).toBe('Utskick.pdf');
    await expect(main(page).getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Musikfest i centrum');
    expect(page.url()).not.toContain('Musikfest');
    expect(tools.released).toEqual([]);
    await readerReady(page);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Börja om' }).click();
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expect(main(page).getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('');
    await fillMailing(page);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts[1]!.operationId).not.toBe(start!.operationId);
    await main(page).getByRole('link', { name: 'Alla verktyg' }).click();
    await expect(page).toHaveURL('/tools');
    await expect.poll(() => tools.released).toEqual(['run-1', 'run-2']);
  });

  test('a page hidden for good lets go of the document on it', async ({ page, api }) => {
    const tools = given(api);
    await open(page, MAILING_PATH);
    await fillMailing(page);
    await run(page).click();
    await expect(panel(page).locator('canvas').first()).toBeVisible();
    await page.evaluate(() => window.dispatchEvent(new PageTransitionEvent('pagehide', { persisted: false })));
    await expect.poll(() => tools.released).toEqual(['run-1']);
  });

  test('every document of a bundle is read when it arrives, so one chosen later is never found erased', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.documentsPerRun = 2;
    await open(page, MAILING_PATH);
    await fillMailing(page);
    await run(page).click();
    await expect.poll(() => [...tools.documents].sort()).toEqual(['run-1/bilaga', 'run-1/brev']);
    // Erased in the source since: the page holds what it read.
    tools.erased = true;
    const choice = panel(page).getByRole('combobox', { name: /^Dokument/ });
    await choice.click();
    await page.getByRole('option', { name: 'Karta över området' }).click();
    await expect(panel(page).locator('canvas').first()).toBeVisible();
    await expect(panel(page).getByText('Resultatet är raderat.')).toHaveCount(0);
    expect([...tools.documents].sort()).toEqual(['run-1/bilaga', 'run-1/brev']);
    await readerReady(page);
    await expectNoAxeViolations(page);
  });

  test('a document erased before it was read is said, aloud too, as a fact and not as an error', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.erased = true;
    await open(page, MAILING_PATH);
    await fillMailing(page);
    await run(page).click();
    await expect(panel(page).getByText('Resultatet är raderat.')).toBeVisible();
    await expect(panel(page).getByRole('alert')).toHaveCount(0);
    await expect(panel(page).getByRole('button', { name: 'Hämta dokumentet' })).toHaveCount(0);
    await expect.poll(() => announcements(page)).toContain('Resultatet är raderat.');
  });
});

test.describe("a tool's page: a queued run", () => {
  test.use({ viewport: desktop });

  test('said once while it runs, its heading takes the focus from Kör when it arrives, released once drawn', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.runningFor = 3;
    await open(page, SUMMARY_PATH);
    await expect(
      main(page)
        .getByRole('region', { name: 'Om verktyget' })
        .getByText('Ett av verktygets steg använder en AI-modell.'),
    ).toBeVisible();
    await runSummary(page);
    await expect(panel(page).getByText(`Verktyget körs i ${SOURCE}`)).toBeVisible();
    // A source that says nothing of how far it has come: the notice as it always was, no indicator.
    await expect(panel(page).getByRole('progressbar')).toHaveCount(0);
    await expect(result(page)).toBeFocused({ timeout: 15_000 });
    await expect(panel(page).getByRole('heading', { name: 'Sammanfattning' })).toBeVisible();
    expect(tools.states.length).toBe(4);
    const said = await announcements(page);
    expect(said.filter(s => s.includes('Verktyget körs i'))).toEqual([`Verktyget körs i ${SOURCE}.`]);
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expectNoAxeViolations(page);
  });

  test('a person who has moved on keeps the focus where they put it, and hears that the result has come', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.runningFor = 2;
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    await expect(panel(page).getByText(`Verktyget körs i ${SOURCE}`)).toBeVisible();
    const text = main(page).getByRole('textbox', { name: /^Text/ });
    await text.focus();
    await page.keyboard.type(' Och mer.');
    await expect(panel(page).getByRole('heading', { name: 'Sammanfattning' })).toBeVisible({ timeout: 15_000 });
    await expect(text).toBeFocused();
    await expect.poll(() => announcements(page)).toContain('Resultatet är klart.');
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
    await expect(panel(page).getByText(`${SOURCE} · 2 rader`)).toBeVisible();
    const rows = panel(page).getByRole('list', { name: SOURCE }).getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Skönsmon');
    await expect(rows.nth(1)).toContainText('Haga');
    await expect(rows.nth(1)).toContainText('Ja');
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expectNoAxeViolations(page);
  });

  test('a kept tool says where its run is saved, and its run is never released', async ({ page, api }) => {
    const tools = given(api);
    tools.pages['communication/summary']!.declaration.kept = true;
    await open(page, SUMMARY_PATH);
    await expect(
      main(page)
        .getByRole('region', { name: 'Om verktyget' })
        .getByText(`Det du fyller i och resultatet sparas i ${SOURCE}.`),
    ).toBeVisible();
    await runSummary(page);
    await expect(result(page)).toBeFocused({ timeout: 15_000 });
    await pagesNav(page).getByRole('link', { name: 'Start' }).click();
    await expect(page).toHaveURL('/');
    await page.waitForTimeout(500);
    expect(tools.released).toEqual([]);
  });

  test('a run that fails says why by its code, aloud too, and is released', async ({ page, api }) => {
    const tools = given(api);
    tools.failWith = 'unavailable';
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    await expect(panel(page).getByText('Verktyget kunde inte köras')).toBeVisible({ timeout: 10_000 });
    await expect(panel(page).getByText(`${SOURCE} svarar inte just nu. Försök igen om en stund.`)).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContain(`Verktyget kunde inte köras. ${SOURCE} svarar inte just nu. Försök igen om en stund.`);
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expectNoAxeViolations(page);
  });

  test('a run the source no longer knows, asked about, has failed', async ({ page, api }) => {
    const tools = given(api);
    tools.stateMissing = true;
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    await expect(panel(page).getByText('Verktyget kunde inte köras')).toBeVisible({ timeout: 10_000 });
    await expect(panel(page).getByText(`Något gick fel i ${SOURCE}. Försök igen.`)).toBeVisible();
  });

  test('a run that is not done within the limit says that the tool did not answer, on a timer of its own', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.runningFor = Number.MAX_SAFE_INTEGER;
    await page.clock.install({ time: new Date(NOW) });
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    await expect(panel(page).getByText(`Verktyget körs i ${SOURCE}`)).toBeVisible();
    await page.clock.fastForward(TOOL_RUN_LIMIT_MS);
    await expect(panel(page).getByText('Verktyget svarade inte')).toBeVisible();
    await expect(panel(page).getByText(`${SOURCE} gav inget svar inom 10 minuter.`, { exact: false })).toBeVisible();
    await expect.poll(() => tools.released).toEqual(['run-1']);
  });
});

test.describe("a tool's page: how far a run has come", () => {
  test.use({ viewport: desktop });
  const STEPS = [
    { done: 0, of: 3 },
    { done: 0, of: 3 },
    { done: 0, of: 3, label: 'Läser texten' },
    { done: 0, of: 3, label: 'Läser texten' },
    { done: 0, of: 3, label: 'Läser texten' },
    { done: 1, of: 3, label: 'Sammanfattar' },
    { done: 1, of: 3, label: 'Sammanfattar' },
    { done: 1, of: 3, label: 'Sammanfattar' },
    { done: 2, of: 3, label: 'Skriver punkterna' },
    { done: 2, of: 3, label: 'Skriver punkterna' },
  ];
  const bar = (page: Page) => panel(page).getByRole('progressbar', { name: 'Sammanfatta en text körs' });
  /**
   * Moves the page's held time on a tenth of a second at a time until the run has been asked about `n` times: an
   * answer is drawn in real time while the clock is held, so time is never moved past a question still being answered.
   */
  const askedUntil = async (page: Page, tools: ToolMock, n: number) => {
    for (let i = 0; i < 60 && tools.states.length < n; i++) await page.clock.runFor(100);
    expect(tools.states.length).toBe(n);
  };
  /** The page's own words of steps, in the order said. */
  const stepsSaid = async (page: Page) => (await announcements(page)).filter(s => /^Steg \d/.test(s));

  test('waiting, three named steps, then the result: each drawn as the source says it and each new step said once', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.progress = STEPS;
    tools.runningFor = STEPS.length - 1;
    await page.clock.install({ time: new Date(NOW) });
    await open(page, SUMMARY_PATH);
    await holdClock(page);
    await runSummary(page);
    // The start: the run is said once, and it waits to start.
    await expect(bar(page)).toHaveAttribute('aria-valuenow', '0');
    await expect(bar(page)).toHaveAttribute('aria-valuemax', '3');
    await expect(bar(page)).toHaveAttribute('aria-valuetext', 'Väntar på att starta');
    await expect(panel(page).getByText('Väntar på att starta', { exact: true })).toBeVisible();
    // What is said is put in the live region a moment later, on the page's own (held) time.
    await page.clock.runFor(100);
    await expect.poll(() => announcements(page)).toContain(`Verktyget körs i ${SOURCE}.`);
    /** Moves the page's time on by one question, and waits for its answer to be drawn. */
    const question = async (n: number, line: string, value: number) => {
      await askedUntil(page, tools, n);
      await expect(panel(page).getByText(line, { exact: true })).toBeVisible();
      await expect(bar(page)).toHaveAttribute('aria-valuenow', String(value));
    };
    await question(1, 'Väntar på att starta', 0);
    await question(2, 'Läser texten\u00a0· Steg 1 av 3', 0);
    await expect(bar(page)).toHaveAttribute('aria-valuetext', 'Steg 1 av 3');
    await question(3, 'Läser texten\u00a0· Steg 1 av 3', 0);
    await question(4, 'Läser texten\u00a0· Steg 1 av 3', 0);
    await question(5, 'Sammanfattar\u00a0· Steg 2 av 3', 1);
    await question(6, 'Sammanfattar\u00a0· Steg 2 av 3', 1);
    await question(7, 'Sammanfattar\u00a0· Steg 2 av 3', 1);
    await question(8, 'Skriver punkterna\u00a0· Steg 3 av 3', 2);
    await question(9, 'Skriver punkterna\u00a0· Steg 3 av 3', 2);
    // One announcement per new step, none for a question that changed nothing, and the start's once.
    expect(await stepsSaid(page)).toEqual([
      'Steg 1 av 3: Läser texten.',
      'Steg 2 av 3: Sammanfattar.',
      'Steg 3 av 3: Skriver punkterna.',
    ]);
    expect((await announcements(page)).filter(s => s.startsWith('Verktyget körs i'))).toHaveLength(1);
    // Done: the result takes the focus from Kör, as it always has, and the indicator is gone.
    await askedUntil(page, tools, 10);
    await expect(result(page)).toBeFocused();
    await expect(panel(page).getByRole('progressbar')).toHaveCount(0);
    expect(await stepsSaid(page)).toHaveLength(3);
  });

  test('steps closer together than five seconds: the latest is said once the quiet time is over, never a step back', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.progress = [
      { done: 0, of: 3 },
      { done: 0, of: 3, label: 'Läser texten' },
      { done: 1, of: 3, label: 'Sammanfattar' },
      { done: 2, of: 3, label: 'Skriver punkterna' },
      { done: 1, of: 4, label: 'Sammanfattar igen' },
      { done: 1, of: 4, label: 'Sammanfattar igen' },
      { done: 1, of: 4, label: 'Sammanfattar igen' },
    ];
    tools.runningFor = 6;
    await page.clock.install({ time: new Date(NOW) });
    await open(page, SUMMARY_PATH);
    await holdClock(page);
    await runSummary(page);
    await expect(bar(page)).toBeVisible();
    // Each answer drawn before time moves on; the fourth went back a step and changed the count: drawn, not said.
    for (const [n, line] of [
      [1, 'Läser texten\u00a0· Steg 1 av 3'],
      [2, 'Sammanfattar\u00a0· Steg 2 av 3'],
      [3, 'Skriver punkterna\u00a0· Steg 3 av 3'],
      [4, 'Sammanfattar igen\u00a0· Steg 2 av 4'],
    ] as const) {
      await askedUntil(page, tools, n);
      await expect(panel(page).getByText(line, { exact: true })).toBeVisible();
    }
    await expect(bar(page)).toHaveAttribute('aria-valuemax', '4');
    await page.clock.runFor(6000);
    // Said: the first step at once; of the two in its quiet time only the latest, "Skriver punkterna"; nothing after.
    expect(await stepsSaid(page)).toEqual(['Steg 1 av 3: Läser texten.', 'Steg 3 av 3: Skriver punkterna.']);
  });

  test("a step's name is another system's text, drawn as plain text, never as HTML or Markdown; axe with the indicator", async ({
    page,
    api,
  }) => {
    const tools = given(api);
    const hostile = '<b>fet</b> **fet** [länk](javascript:alert(1)) <img src=x onerror=alert(1)>';
    tools.progress = [{ done: 0, of: 2, label: hostile }];
    tools.runningFor = 50;
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    const notice = panel(page).getByRole('region', { name: 'Resultat' });
    await expect(notice.getByText(`${hostile}\u00a0· Steg 1 av 2`, { exact: true })).toBeVisible();
    await expect(notice.locator('b, strong, a, img')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
});

test.describe("a tool's page: a start that went wrong", () => {
  test.use({ viewport: desktop });

  for (const timing of ['before retry', 'during retry', 'after editing'] as const) {
    test(`a successful start after the timeout belongs to the original press (${timing})`, async ({ page, api }) => {
      const tools = given(api);
      await page.clock.install({ time: new Date(NOW) });
      await open(page, MAILING_PATH);
      await fillMailing(page);
      const finish = tools.holdStart();
      await run(page).click();
      await expect.poll(() => tools.starts.length).toBe(1);
      await page.clock.fastForward(2 * TOOL_CALL_MS + 1);
      const again = panel(page).getByRole('button', { name: 'Försök igen' });
      await expect(again).toBeVisible();
      if (timing === 'after editing') {
        await main(page)
          .getByRole('textbox', { name: /^Rubrik/ })
          .fill('Ny rubrik');
        await expect(again).toHaveCount(0);
        finish();
        await expect.poll(() => tools.released).toEqual(['run-1']);
        await expect(panel(page).locator('canvas')).toHaveCount(0);
        await expect(main(page).getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Ny rubrik');
        return;
      }
      const finishRetry = timing === 'during retry' ? tools.holdStart() : undefined;
      if (finishRetry) {
        await again.click();
        await expect.poll(() => tools.starts.length).toBe(2);
        expect(tools.starts[1]!.operationId).toBe(tools.starts[0]!.operationId);
      }
      finish();
      await expect(result(page)).toBeFocused();
      finishRetry?.();
      await expect(panel(page).locator('canvas').first()).toBeVisible();
      expect(tools.released).toEqual([]);
      await page.getByRole('button', { name: 'Börja om' }).click();
      await expect.poll(() => tools.released).toEqual(['run-1']);
    });
  }

  test('a start that got no answer is sent again as the same press, until the form is changed', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, MAILING_PATH);
    await fillMailing(page);
    tools.next = { status: 503, body: { error: `${SOURCE} svarar inte just nu.` } };
    await run(page).click();
    const again = panel(page).getByRole('button', { name: 'Försök igen' });
    await expect(again).toBeVisible();
    await again.click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts).toHaveLength(2);
    expect(tools.starts[1]!.operationId).toBe(tools.starts[0]!.operationId);
    // Once more without an answer, and then the form is changed: a press is a new run, never the old one again.
    tools.next = { status: 503, body: { error: `${SOURCE} svarar inte just nu.` } };
    await run(page).click();
    await expect(again).toBeVisible();
    await main(page)
      .getByRole('textbox', { name: /^Rubrik/ })
      .fill('Musikfest i parken');
    await expect(again).toHaveCount(0);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts.at(-1)!.operationId).not.toBe(tools.starts[2]!.operationId);
    expect(tools.starts.at(-1)!.values).toMatchObject({ title: 'Musikfest i parken' });
  });

  test('a refusal is an answer: a 403, a 409 that is no changed tool and a 400 that cannot be read offer no retry', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, MAILING_PATH);
    await fillMailing(page);
    for (const next of [
      { status: 403 as const, body: { error: 'Du får inte köra verktyget.' } },
      { status: 409 as const, body: { error: 'Körningen pågår redan.' } },
      { status: 400 as const, text: '<html>Bad request</html>' },
    ]) {
      tools.next = next;
      await run(page).click();
      await expect(panel(page).getByRole('button', { name: 'Försök igen' })).toHaveCount(0);
      await expect(
        panel(page).getByText(/Du får inte köra verktyget|Körningen pågår redan|Tjänsten svarade oväntat/),
      ).toBeVisible();
    }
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
    await expect(copiesOf(m)).toBeFocused();
    await expect(copiesOf(m)).toHaveAccessibleDescription(/Högst 5000 i ett utskick\./);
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
    await expect(m.getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Musikfest i centrum');
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(tools.starts.at(-1)!.version).toBe('2');
  });

  test('a result read of a tool published again since its run, which no longer fits, draws the new form as a start does', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    await open(page, SUMMARY_PATH);
    const changed = summary();
    changed.version = '2';
    changed.fields = changed.fields.filter(f => f.name !== 'length');
    tools.nextResult = { status: 409, body: { error: 'Verktyget har ändrats.', changed: true, declaration: changed } };
    await runSummary(page);
    const m = main(page);
    await expect(m.getByText('Verktyget har ändrats sedan formuläret visades')).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContain('Verktyget har ändrats sedan formuläret visades. Kontrollera uppgifterna och kör igen.');
    // The read said which form the run was started from; the run is let go of, and the answers that fit are kept.
    expect(tools.resultVersions).toEqual(['1']);
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await expect(m.getByRole('radiogroup', { name: /^Längd/ })).toHaveCount(0);
    await expect(m.getByRole('textbox', { name: /^Text/ })).toHaveValue('Storgatan stängs på lördag för en musikfest.');
    await expectNoAxeViolations(page);
  });
});

test.describe("a tool's page: left while an answer is on its way", () => {
  test.use({ viewport: desktop });

  test('a run whose start answers after the page is left is released, and nothing is said', async ({ page, api }) => {
    const tools = given(api);
    await open(page, `${MAILING_PATH}?from=${encodeURIComponent('/tools')}`);
    await fillMailing(page);
    const letGo = tools.holdStart();
    await run(page).click();
    await expect.poll(() => tools.starts.length).toBe(1);
    await main(page).getByRole('link', { name: 'Alla verktyg' }).click();
    await expect(page).toHaveURL('/tools');
    const before = (await announcements(page)).length;
    letGo();
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await page.waitForTimeout(500);
    expect((await saidSince(page, before)).filter(s => /Verktyget|Resultatet/.test(s))).toEqual([]);
  });

  test('a refusal or a changed tool that answers after the page is left says nothing on the next page', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    for (const next of [
      { status: 409 as const, body: { error: 'Verktyget har ändrats.', changed: true, declaration: mailing() } },
      { status: 503 as const, body: { error: `${SOURCE} svarar inte just nu.` } },
    ]) {
      await open(page, `${MAILING_PATH}?from=${encodeURIComponent('/tools')}`);
      await fillMailing(page);
      tools.next = next;
      const letGo = tools.holdStart();
      await run(page).click();
      await main(page).getByRole('link', { name: 'Alla verktyg' }).click();
      await expect(page).toHaveURL('/tools');
      const before = (await announcements(page)).length;
      letGo();
      await expect.poll(() => tools.next).toBeNull();
      await page.waitForTimeout(500);
      expect((await saidSince(page, before)).filter(s => /Verktyget|svarar inte/.test(s))).toEqual([]);
    }
  });

  test('a result that answers after the page is left is released, and nothing is said', async ({ page, api }) => {
    const tools = given(api);
    await open(page, `${SUMMARY_PATH}?from=${encodeURIComponent('/tools')}`);
    const letGo = tools.holdResult();
    await runSummary(page);
    await expect.poll(() => tools.results.length, { timeout: 10_000 }).toBe(1);
    await main(page).getByRole('link', { name: 'Alla verktyg' }).click();
    await expect(page).toHaveURL('/tools');
    const before = (await announcements(page)).length;
    letGo();
    await expect.poll(() => tools.released).toEqual(['run-1']);
    await page.waitForTimeout(500);
    expect((await saidSince(page, before)).filter(s => /Verktyget|Resultatet/.test(s))).toEqual([]);
  });
});

test.describe("a tool's page: what a source writes", () => {
  test.use({ viewport: desktop });

  test('a text is drawn inert: no script link, no raw HTML and no picture, and nothing is fetched for it', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.summaryText = HOSTILE_TEXT;
    const outside: string[] = [];
    page.on('request', request => {
      if (request.url().includes('evil.example')) outside.push(request.url());
    });
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    await expect(panel(page).getByRole('heading', { name: 'Sammanfattning' })).toBeVisible({ timeout: 10_000 });
    const answer = panel(page).getByRole('region', { name: 'Resultat' });
    await expect(answer.locator('a[href^="javascript:" i], a[href^="data:" i]')).toHaveCount(0);
    await expect(answer.locator('img, script, iframe, b')).toHaveCount(0);
    await expect(answer).toContainText('Karta');
    expect(outside).toEqual([]);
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
    await expect(main(page).getByRole('textbox', { name: /^Rubrik/ })).toBeFocused();
    expect(await reflowProblems(page)).toEqual([]);
    await fillMailing(page);
    await run(page).click();
    await expect(result(page)).toBeFocused();
    expect(await reflowProblems(page)).toEqual([]);
    await readerReady(page);
    await expectNoAxeViolations(page);
  });

  test('reflows with a run’s progress in the section under the form, however long the name of its step', async ({
    page,
    api,
  }) => {
    const tools = given(api);
    tools.progress = [{ done: 1, of: 50, label: `Hämtar${'adresserförområdet'.repeat(6)}` }];
    tools.runningFor = 50;
    await open(page, SUMMARY_PATH);
    await runSummary(page);
    const progress = page.getByRole('progressbar', { name: 'Sammanfatta en text körs' });
    await expect(progress).toBeVisible();
    await progress.scrollIntoViewIfNeeded();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('a form at the profile’s bounds reflows: 30 fields, 50 options and labels of full length', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, BOUNDS_PATH);
    await expect(main(page).locator('[data-tool-field]')).toHaveCount(30);
    expect(await reflowProblems(page)).toEqual([]);
    await run(page).click();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

/**
 * A start the assistant prepared (D176 item 3, step 2): the answer holds one card, "Ifyllt åt dig" with the tool's name
 * as the link to its page, its system, "Granska och kör" beside them, what was filled in by label and value in the
 * form's order, past six fields the rest behind "Visa alla N", and a line each for the required fields left empty and
 * the file slots. The start is kept with the answer, so the card is the same read again after a reload. Pressed, it
 * opens the tool's page with the form filled in where the values fit the declaration the page read (a date that does
 * not exist and a name the form does not have are dropped), a notice under the title that is said once, and nothing run
 * before Kör. The address holds only `from`, which leads back to the conversation or the page the question was asked
 * on, and neither the history's state nor the browser's storage holds a value. The tool's page reached again by Forward,
 * once it took its values, opens an empty form; an answer from before the values were kept leads to an empty form.
 */
test.describe("a tool's page: a start the assistant prepared", () => {
  test.use({ viewport: desktop });
  /** What the assistant filled in: every field of the mailing but its date, which does not exist, and one more name. */
  const filledIn: ToolStart = {
    connector: 'communication',
    tool: 'mailing',
    name: 'Utskick',
    source: SOURCE,
    values: {
      title: 'Musikfest i centrum',
      body: 'Storgatan stängs på lördag.',
      replyBy: '2026-02-30',
      template: 'information',
      channels: ['letter'],
      copies: 200,
      areas: ['Skönsmon', 'Haga'],
      secret: 'Hemligt',
    },
    filled: [
      { key: 'title', label: 'Rubrik', value: 'Musikfest i centrum' },
      { key: 'body', label: 'Brödtext', value: 'Storgatan stängs på lördag.' },
      { key: 'template', label: 'Mall', value: 'Information' },
      { key: 'channels', label: 'Kanaler', value: 'Brev' },
      { key: 'copies', label: 'Antal exemplar', value: '200' },
      { key: 'areas', label: 'Mottagarområden', value: 'Skönsmon, Haga' },
    ],
  };
  /** What a press sends of it: what fitted the form. */
  const fitted = {
    title: 'Musikfest i centrum',
    body: 'Storgatan stängs på lördag.',
    template: 'information',
    channels: ['letter'],
    copies: 200,
    areas: ['Skönsmon', 'Haga'],
  };
  const NOTICE = 'Assistenten har fyllt i formuläret';
  const SAID = 'Assistenten har fyllt i formuläret. Kontrollera uppgifterna. Inget körs förrän du trycker på Kör.';
  const REVIEW = 'Granska och kör';
  const prepared = (scope: Page | Locator, name = 'Utskick') =>
    scope.getByRole('region', { name: `Ifyllt åt dig: ${name}`, exact: true });
  const toolLink = (scope: Page | Locator) => prepared(scope).getByRole('link', { name: 'Utskick', exact: true });
  const reviewLink = (scope: Page | Locator) => prepared(scope).getByRole('link', { name: REVIEW, exact: true });
  const opened = (page: Page) => page.getByRole('heading', { level: 1, name: 'Utskick', exact: true });
  const preparing = (api: MockApi, start: ToolStart | ToolStartRef = filledIn) => {
    const tools = given(api);
    api.toolStart = start;
    return tools;
  };
  /** Asks on a new conversation's page and waits for the answer's card. */
  const askHere = async (page: Page, name = 'Utskick') => {
    await open(page, '/conversations/new');
    await composer(page).fill('Gör ett utskick om musikfesten');
    await composer(page).press('Enter');
    await expect(prepared(page, name)).toBeVisible();
  };
  /** Activates the card's name, or its "Granska och kör", by the keyboard. */
  const openByKeyboard = async (page: Page, scope: Page | Locator = page, how: 'name' | 'review' = 'name') => {
    const link = how === 'name' ? toolLink(scope) : reviewLink(scope);
    await link.focus();
    await expect(link).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(opened(page)).toBeVisible();
  };
  /** The card's fields as a person reads them: each label with its value, in the form's order. */
  const expectFields = async (card: Locator, filled: ReadonlyArray<{ label: string; value: string }>) => {
    await expect(card.getByRole('term')).toHaveText(filled.map(f => f.label));
    await expect(card.getByRole('definition')).toHaveText(filled.map(f => f.value));
  };
  /** No value of the assistant's is in the address, the history's state or the browser's storage; `from` alone is. */
  const keptNowhere = async (page: Page) => {
    expect([...new URL(page.url()).searchParams.keys()]).toEqual(['from']);
    const stored = await page.evaluate(() =>
      JSON.stringify({ state: history.state, session: { ...sessionStorage }, local: { ...localStorage } }),
    );
    for (const value of ['Musikfest', 'Storgatan', 'Skönsmon', 'Hemligt', '2026-02-30'])
      expect(`${decodeURIComponent(page.url())} ${stored}`).not.toContain(value);
  };
  /** The mailing's form as it stands. */
  const expectFilled = async (page: Page) => {
    const m = main(page);
    await expect(m.getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Musikfest i centrum');
    await expect(m.getByRole('textbox', { name: /^Brödtext/ })).toHaveValue('Storgatan stängs på lördag.');
    await expect(m.getByRole('radio', { name: 'Information', exact: true })).toBeChecked();
    await expect(m.getByRole('checkbox', { name: 'Brev', exact: true })).toBeChecked();
    await expect(m.getByRole('checkbox', { name: 'Digital brevlåda', exact: true })).not.toBeChecked();
    await expect(copiesOf(m)).toHaveValue('200');
    await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 1' })).toHaveValue('Skönsmon');
    await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 2' })).toHaveValue('Haga');
  };
  const expectEmpty = async (page: Page) => {
    const m = main(page);
    await expect(m.getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('');
    await expect(m.getByRole('radio', { name: 'Information', exact: true })).not.toBeChecked();
    await expect(m.getByRole('textbox', { name: 'Mottagarområden, rad 1' })).toHaveValue('');
    await expect(m.getByText(NOTICE)).toHaveCount(0);
  };
  /** The notice under the tool's title, and said with the page's title as it arrives, never twice at once. */
  const expectNoticeSaid = async (page: Page, before: number) => {
    const m = main(page);
    await expect(m.getByText(NOTICE, { exact: true })).toBeVisible();
    await expect(m.getByText('Kontrollera uppgifterna. Inget körs förrän du trycker på Kör.')).toBeVisible();
    await expect.poll(() => saidSince(page, before)).toContainEqual(expect.stringContaining(SAID));
    for (const said of await saidSince(page, before)) expect(said.split(SAID).length).toBeLessThanOrEqual(2);
  };

  test('the live answer’s card lists what was filled in, and “Granska och kör” opens the tool by the keyboard with the form filled in and said once; nothing runs before Kör, which takes the notice away', async ({
    page,
    api,
  }) => {
    const tools = preparing(api);
    await askHere(page);
    const card = prepared(page);
    await expect(card.getByText('Ifyllt åt dig', { exact: true })).toBeVisible();
    await expect(card.getByText(SOURCE, { exact: true })).toBeVisible();
    await expectFields(card, filledIn.filled);
    // Six fields stand whole: nothing is behind a disclosure, and nothing is left to fill in or to add.
    await expect(card.getByRole('button')).toHaveCount(0);
    await expect(card.getByText(/^Kvar att fylla i|^Du lägger själv till/)).toHaveCount(0);
    // The name and "Granska och kör" lead to the same page, each by a name of its own.
    await expect(toolLink(page)).toHaveAttribute('href', /^\/tools\/communication\/mailing\?from=%2Fconversations%2F/);
    await expect(reviewLink(page)).toHaveAttribute('href', (await toolLink(page).getAttribute('href'))!);
    await expectNoAxeViolations(page);
    const before = (await announcements(page)).length;
    await openByKeyboard(page, page, 'review');
    await expectFilled(page);
    await expectNoticeSaid(page, before);
    // The way back is the conversation the question was asked in.
    const m = main(page);
    await expect(m.getByRole('link', { name: 'Samtalet', exact: true })).toHaveAttribute(
      'href',
      /^\/conversations\/[^/?]+$/,
    );
    await keptNowhere(page);
    await expectNoAxeViolations(page);
    expect(tools.starts).toEqual([]);
    // Kör sends what fitted, as the person's own press, and the notice has said its piece.
    await run(page).click();
    await expect.poll(() => tools.starts.length).toBe(1);
    expect(tools.starts[0]!.values).toEqual(fitted);
    await expect(m.getByText(NOTICE)).toHaveCount(0);
  });

  test('at 320 px the card reflows under the answer, and the tool’s page with the notice and the filled form', async ({
    page,
    api,
  }) => {
    preparing(api);
    await page.setViewportSize(narrow);
    await askHere(page);
    await expectFields(prepared(page), filledIn.filled);
    await expect(reviewLink(page)).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await openByKeyboard(page, page, 'review');
    await expect(main(page).getByText(NOTICE, { exact: true })).toBeVisible();
    await expectFilled(page);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('“Börja om” empties the form and takes the notice away', async ({ page, api }) => {
    preparing(api);
    await askHere(page);
    await openByKeyboard(page);
    await main(page).getByRole('button', { name: 'Börja om' }).click();
    await expectEmpty(page);
  });

  test('the tool’s page takes the values once, so Forward to it again opens an empty form; the conversation read again after a reload draws the same card, which opens the form filled in again', async ({
    page,
    api,
  }) => {
    preparing(api);
    await askHere(page);
    await openByKeyboard(page);
    await expectFilled(page);
    await page.goBack();
    await expect(prepared(page)).toBeVisible();
    await page.goForward();
    await expect(opened(page)).toBeVisible();
    await expectEmpty(page);
    await keptNowhere(page);
    // The conversation read again from the server: the card says what was filled in, as the turn's own answer did.
    await page.goBack();
    await page.reload();
    const card = prepared(page);
    await expect(card).toBeVisible();
    await expectFields(card, filledIn.filled);
    await expect(reviewLink(page)).toBeVisible();
    await expectNoAxeViolations(page);
    const before = (await announcements(page)).length;
    await openByKeyboard(page);
    await expectFilled(page);
    await expectNoticeSaid(page, before);
    await keptNowhere(page);
    await expectNoAxeViolations(page);
  });

  test('beside a page, the pane’s answer opens the tool filled in, and its way back leads to the page with the pane, where the answer read again opens it filled in again', async ({
    page,
    api,
  }) => {
    preparing(api);
    api.menu = menuRows;
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, '/tools/phonebook.directory');
    await page.getByRole('button', { name: 'Fråga AI', exact: true }).click();
    const pane = page.getByRole('complementary', { name: 'Fråga AI', exact: true });
    const box = pane.getByRole('textbox', { name: 'Fråga om telefonbok' });
    await box.fill('Gör ett utskick till alla i telefonboken');
    await box.press('Enter');
    await expect(prepared(pane)).toBeVisible();
    await expectFields(prepared(pane), filledIn.filled);
    const href = `${MAILING_PATH}?from=${encodeURIComponent('/tools/phonebook.directory?ask=1')}`;
    await expect(toolLink(pane)).toHaveAttribute('href', href);
    await expect(reviewLink(pane)).toHaveAttribute('href', href);
    await expectNoAxeViolations(page);
    await openByKeyboard(page, pane, 'review');
    await expectFilled(page);
    await expect(main(page).getByText(NOTICE, { exact: true })).toBeVisible();
    await keptNowhere(page);
    const back = main(page).getByRole('link', { name: menuRow.label, exact: true });
    await expect(back).toHaveAttribute('href', '/tools/phonebook.directory?ask=1');
    await back.click();
    await expect(page).toHaveURL(/\/tools\/phonebook\.directory\?ask=1$/);
    // The pane finds the conversation again, and its card the values it keeps.
    await expectFields(prepared(pane), filledIn.filled);
    await openByKeyboard(page, pane);
    await expectFilled(page);
    await expect(main(page).getByText(NOTICE, { exact: true })).toBeVisible();
  });

  test('the card says which required fields are left and which files the person adds, and opens the form with what was filled in', async ({
    page,
    api,
  }) => {
    const partly: ToolStart = {
      ...filledIn,
      values: { title: 'Musikfest i centrum', body: 'Storgatan stängs på lördag.' },
      filled: filledIn.filled.slice(0, 2),
      remaining: ['Mall', 'Kanaler', 'Antal exemplar', 'Mottagarområden'],
      files: ['Bilaga'],
    };
    preparing(api, partly);
    await askHere(page);
    const card = prepared(page);
    await expectFields(card, partly.filled);
    await expect(
      card.getByText('Kvar att fylla i: Mall, Kanaler, Antal exemplar, Mottagarområden', { exact: true }),
    ).toBeVisible();
    await expect(card.getByText('Du lägger själv till: Bilaga', { exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
    await openByKeyboard(page, page, 'review');
    const m = main(page);
    await expect(m.getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Musikfest i centrum');
    await expect(m.getByRole('radio', { name: 'Information', exact: true })).not.toBeChecked();
    await expect(m.getByText(NOTICE, { exact: true })).toBeVisible();
  });

  test('past six fields the rest stand behind “Visa alla”, which the keyboard opens and closes and nothing else does; at the profile’s bounds the card reflows at 320 px', async ({
    page,
    api,
  }) => {
    const form = atBounds();
    /** A value as the server words it: a long one cut to its bound and marked, with "…" at its end. */
    const worded = (i: number) =>
      i % 3 === 0
        ? { value: `${'Lång text som fortsätter '.repeat(12).slice(0, 299)}…`, cut: true as const }
        : { value: `Värde ${i}` };
    const many: ToolStart = {
      connector: 'communication',
      tool: 'bounds',
      name: form.name,
      source: SOURCE,
      values: { f0: 'Värde 0' },
      filled: form.fields.map((f, i) => ({ key: f.name, label: f.label, ...worded(i) })),
    };
    preparing(api, many);
    await askHere(page, form.name);
    const card = prepared(page, form.name);
    const more = card.getByRole('button', { name: 'Visa alla 30', exact: true });
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(card.getByRole('term')).toHaveCount(6);
    await expectFields(card, many.filled.slice(0, 6));
    await expectNoAxeViolations(page);
    // Opened by the keyboard: every field in the form's order, the cut ones as the server worded them.
    await more.focus();
    await page.keyboard.press('Enter');
    const fewer = card.getByRole('button', { name: 'Visa färre', exact: true });
    await expect(fewer).toHaveAttribute('aria-expanded', 'true');
    await expect(fewer).toBeFocused();
    await expectFields(card, many.filled);
    await expectNoAxeViolations(page);
    // Another turn comes and goes: the disclosure stays as the person left it.
    api.toolStart = null;
    await composer(page).fill('Tack');
    await composer(page).press('Enter');
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats i dag.');
    await expect(page.getByRole('region', { name: /^Ifyllt åt dig/ })).toHaveCount(1);
    await expect(fewer).toHaveAttribute('aria-expanded', 'true');
    await expect(card.getByRole('term')).toHaveCount(30);
    // Closed by the keyboard again: the first six.
    await fewer.focus();
    await page.keyboard.press('Space');
    await expect(more).toHaveAttribute('aria-expanded', 'false');
    await expect(more).toBeFocused();
    await expect(card.getByRole('term')).toHaveCount(6);
    // At 320 px the card reflows closed and open, its labels and values of full length included.
    await page.setViewportSize(narrow);
    await expect(more).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(fewer).toHaveAttribute('aria-expanded', 'true');
    await expect(card.getByRole('term')).toHaveCount(30);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('an answer from before the values were kept leads to the tool with an empty form, and promises nothing filled in', async ({
    page,
    api,
  }) => {
    const { values: _values, filled: _filled, ...ref } = filledIn;
    preparing(api, ref);
    await askHere(page);
    const card = prepared(page);
    await expect(card.getByText(SOURCE, { exact: true })).toBeVisible();
    await expect(card.getByRole('link')).toHaveText(['Utskick']);
    await expect(card.getByRole('term')).toHaveCount(0);
    await expect(card.getByRole('button')).toHaveCount(0);
    await expectNoAxeViolations(page);
    const before = (await announcements(page)).length;
    await openByKeyboard(page);
    await expectEmpty(page);
    expect((await saidSince(page, before)).filter(s => s.startsWith(NOTICE))).toEqual([]);
  });
});
