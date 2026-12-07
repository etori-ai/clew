import { readFileSync } from 'node:fs';
import type { Locator, Page } from '@playwright/test';
import type { EntranceDocument, EntrancePage } from '@clew/contracts/entrances';
import { EntrancesAdminMock, MANAGERS } from './entrances-admin';
import { expect, expectNoAxeViolations, narrow, open, reflowProblems, test, type MockApi } from './support';

/**
 * A guidance page's editor (D165 step 2; canvas boards 17 and 17b), on Astryx's `editor` template: the panel with its
 * two tabs beside the canvas, the page drawn as its reader will meet it, every entry a selectable card that the
 * keyboard reaches and that says its kind, its place and whether it is the one selected; entries added, filled, moved
 * and removed by keyboard with each move said and the focus kept; the browser's check and the server's refusal on the
 * field they are about, with what was written kept; the conflict that stops the page; the panel folded into a dialog
 * on a phone; a card that leads somewhere chosen on the offers' page and marked when it does not resolve; "Ny sida" on
 * Innehåll; and the draft exported and an entrance taken in from a file on Administration › Ingångar. Axe in every
 * state at 1440, 390 and 320 px, and reflow at 320.
 */
const wide = { width: 1440, height: 900 };
const phone = { width: 390, height: 844 };
const EDITOR = `/admin/entrances/${MANAGERS}/pages/kom-igang`;
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
/** What a polite or assertive live region says now: a move's announcement is cleared a moment after it is spoken. */
const spoken = (page: Page, text: string | RegExp) => page.locator('[aria-live]').filter({ hasText: text });
const panel = (page: Page) => page.getByRole('complementary', { name: 'Redigera sidan' });
const canvas = (page: Page) => page.getByRole('group', { name: 'Sidan' });
/** A block on the canvas: its own control, a checkbox named by its kind and place. */
const block = (page: Page, name: string | RegExp) => canvas(page).getByRole('checkbox', { name });
const tab = (page: Page, name: 'Block' | 'Egenskaper') => page.getByRole('tab', { name });
const blocks = (page: Page) => page.getByRole('list', { name: 'Sidans block' });

/** The page "Kom igång som chef" in the managers' draft, placed in Ny som chef: an entry of five kinds. */
const guide = (): EntrancePage => ({
  key: 'page-start',
  slug: 'kom-igang',
  title: 'Kom igång som chef',
  line: 'Det första du gör som ny chef.',
  blocks: [
    {
      kind: 'text',
      id: 'text-intro',
      text: 'Välkommen som chef. Läs [chefshandboken](https://intranat.kommunen.se/chef).',
    },
    { kind: 'part', id: 'part-week', heading: 'Din första vecka', short: 'Första veckan' },
    {
      kind: 'notice',
      id: 'notice-hr',
      tone: 'info',
      title: 'Boka ett möte med HR',
      text: 'De går igenom det du ansvarar för.',
    },
    {
      kind: 'cards',
      id: 'cards-tools',
      cards: [
        { id: 'card-plan', title: 'Gör en plan', text: '- Vad du vill hinna första månaden' },
        { id: 'card-budget', item: { kind: 'view', key: 'item-card-budget', capability: 'finance.budget' } },
        { id: 'card-salary', item: { kind: 'view', key: 'item-card-salary', capability: 'hr.salaryReview' } },
      ],
    },
    { kind: 'contact', id: 'contact-boss', role: { kind: 'manager' }, line: 'Din egen chef' },
  ],
});
const withGuide = (api: MockApi) => {
  api.admin = true;
  api.capabilities = [...api.capabilities, 'admin.entrances'];
  const mock = new EntrancesAdminMock();
  api.entrancesAdmin = mock;
  const draft = mock.records.find(r => r.slug === MANAGERS)!.draft;
  draft.pages = [guide()];
  draft.views[0]!.sections[2]!.items.push({ kind: 'page', key: 'item-start', page: 'page-start' });
  // A position the directory pushes, for a contact person's role.
  api.audienceGroups = [...api.audienceGroups, { id: 'position:kommunikator', label: 'Kommunikatör' }];
  return mock;
};
const pageOf = (mock: EntrancesAdminMock): EntrancePage =>
  mock.draft(MANAGERS).pages!.find(p => p.key === 'page-start')!;
const entryIds = (mock: EntrancesAdminMock) => pageOf(mock).blocks.map(e => e.id);

test.describe('A guidance page’s editor', () => {
  test.use({ viewport: wide });

  test('the canvas draws the page as its reader will meet it, each entry a card that says its kind and place', async ({
    page,
    api,
  }) => {
    withGuide(api);
    await open(page, EDITOR);
    await expect(page).toHaveTitle(/^Kom igång som chef · Chefer/);
    await expect(page.getByRole('heading', { level: 1, name: 'Kom igång som chef' })).toBeVisible();
    await expect(page.getByText('Sida i ingången Chefer. Senast publicerad 2 nov. 2026.')).toBeVisible();
    await expect(page.getByRole('link', { name: 'Chefer' }).first()).toHaveAttribute(
      'href',
      `/admin/entrances/${MANAGERS}`,
    );
    // Every entry a selectable card, in order, named by its kind, its place and what it holds.
    await expect(canvas(page).getByRole('checkbox')).toHaveCount(5);
    await expect(block(page, /^Text, 1 av 5\. Välkommen som chef/)).toBeVisible();
    await expect(block(page, /^Del, 2 av 5\. Din första vecka$/)).not.toBeChecked();
    await expect(block(page, /^Kontaktperson, 5 av 5\. Läsarens chef/)).toBeVisible();
    // What the reader's page shows: the text, the part's heading, the notice, the cards by their sources' names, and the
    // contact person as the role in words where the person would stand.
    await expect(canvas(page).getByText('Välkommen som chef.', { exact: false })).toBeVisible();
    await expect(canvas(page).getByText('Din första vecka', { exact: true })).toBeVisible();
    await expect(canvas(page).getByText('Boka ett möte med HR')).toBeVisible();
    await expect(canvas(page).getByText('Budgetuppföljning')).toBeVisible();
    await expect(canvas(page).getByText('Läsarens chef', { exact: true })).toBeVisible();
    // What the editor is told: the part's name in the page's menu, and a card that does not resolve for them.
    await expect(canvas(page).getByText('I sidans meny: Första veckan')).toBeVisible();
    await expect(canvas(page).getByText('Kortet hr.salaryReview visas inte för dig.')).toBeVisible();
    // A contact person is the role in words with Astryx's figure for no one in particular, never a person's initials.
    const contact = canvas(page).locator('#page-block-contact-boss');
    await expect(contact.getByText('LC', { exact: true })).toHaveCount(0);
    // A block is drawn at the width its reader gets it at: the banner fills its card's inside, the reader's column.
    const card = (await canvas(page).locator('#page-block-notice-hr').boundingBox())!;
    const banner = (await canvas(page).locator('#page-block-notice-hr .astryx-banner').first().boundingBox())!;
    expect(Math.round(card.width)).toBe(860 + 2 * 16);
    expect(Math.abs(banner.width - (card.width - 2 * 16))).toBeLessThanOrEqual(2);
    // The canvas is a picture: every link and button the reader's page draws in a block is inert there, so the keyboard
    // goes from block to block, and nothing in a block is followed or pressed.
    expect(
      await canvas(page)
        .locator('a, button, input:not([type="checkbox"])')
        .evaluateAll(controls => controls.every(control => !!control.closest('[inert]'))),
    ).toBe(true);
    await block(page, /^Text, 1 av 5/).focus();
    await page.keyboard.press('Tab');
    await expect(block(page, /^Del, 2 av 5/)).toBeFocused();
    await expect(panel(page).getByRole('tab', { name: 'Block', selected: true })).toBeVisible();
    await expect(panel(page).getByRole('list', { name: 'Block att lägga till' }).getByRole('listitem')).toHaveCount(10);
    await expectNoAxeViolations(page);
  });

  test('selected by keyboard on the canvas, an entry opens in Egenskaper and says it is the one', async ({
    page,
    api,
  }) => {
    withGuide(api);
    await open(page, EDITOR);
    const notice = block(page, /^Notis, 3 av 5/);
    await notice.focus();
    await page.keyboard.press('Space');
    await expect(notice).toBeChecked();
    await expect(page).toHaveURL(`${EDITOR}?block=notice-hr`);
    await expect(tab(page, 'Egenskaper')).toHaveAttribute('aria-selected', 'true');
    await expect(panel(page).getByRole('heading', { name: 'Notis' })).toBeVisible();
    await expect(panel(page).getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Boka ett möte med HR');
    // The focus stays on the canvas; Enter on another block selects it instead.
    await expect(notice).toBeFocused();
    const text = block(page, /^Text, 1 av 5/);
    await text.focus();
    await page.keyboard.press('Enter');
    await expect(text).toBeChecked();
    await expect(notice).not.toBeChecked();
    await expectNoAxeViolations(page);
    // Pressed again it is let go, and Egenskaper holds the page's own fields.
    await page.keyboard.press('Space');
    await expect(text).not.toBeChecked();
    await expect(panel(page).getByRole('textbox', { name: /^Adress/ })).toHaveValue('kom-igang');
    await expect(panel(page).getByText(/Ändrar du adressen på en sida som är publicerad/)).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe('A guidance page’s editor on small screens', () => {
  test('at 390 px the panel folds into a dialog, which a block selected on the canvas opens', async ({ page, api }) => {
    await page.setViewportSize(phone);
    withGuide(api);
    await open(page, EDITOR);
    await expect(panel(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
    const notice = block(page, /^Notis, 3 av 5/);
    await notice.focus();
    await page.keyboard.press('Space');
    const fold = page.getByRole('dialog', { name: 'Redigera sidan' });
    await expect(fold).toBeVisible();
    await expect(fold.getByRole('tab', { name: 'Egenskaper', selected: true })).toBeVisible();
    await expect(fold.getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Boka ett möte med HR');
    await expectNoAxeViolations(page);
    await fold.getByRole('button', { name: 'Stäng' }).click();
    await expect(fold).toBeHidden();
    await expect(notice).toBeFocused();
    // The head opens it too.
    await page.getByRole('button', { name: 'Redigera sidan' }).click();
    await expect(fold).toBeVisible();
    await fold.getByRole('tab', { name: 'Block' }).click();
    await expect(fold.getByRole('list', { name: 'Sidans block' })).toBeVisible();
    await expectNoAxeViolations(page);
    // The fold's head has an inset: its heading and its close button stand off the screen's edges.
    const heading = (await fold.getByRole('heading', { name: 'Redigera sidan' }).boundingBox())!;
    const close = (await fold.getByRole('button', { name: 'Stäng' }).boundingBox())!;
    expect(heading.x).toBeGreaterThanOrEqual(12);
    expect(close.x + close.width).toBeLessThanOrEqual(phone.width - 12);
    await fold.getByRole('button', { name: 'Stäng' }).click();
  });

  test('at 390 px a block tapped opens the fold, and closing it gives the focus back to that block', async ({
    page,
    api,
  }) => {
    await page.setViewportSize(phone);
    withGuide(api);
    await open(page, EDITOR);
    // A press on the block's surface, not on its control: where a tap lands.
    await canvas(page)
      .locator('#page-block-notice-hr')
      .click({ position: { x: 60, y: 30 } });
    const fold = page.getByRole('dialog', { name: 'Redigera sidan' });
    await expect(fold.getByRole('tab', { name: 'Egenskaper', selected: true })).toBeVisible();
    await fold.getByRole('button', { name: 'Stäng' }).click();
    await expect(fold).toBeHidden();
    await expect(block(page, /^Notis, 3 av 5/)).toBeFocused();
  });

  test('at 320 px the editor reflows', async ({ page, api }) => {
    await page.setViewportSize(narrow);
    withGuide(api);
    await open(page, `${EDITOR}?block=cards-tools`);
    await expect(block(page, /^Kort, 4 av 5/)).toBeChecked();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Redigera sidan' }).click();
    const fold = page.getByRole('dialog', { name: 'Redigera sidan' });
    await expect(fold.getByRole('tab', { name: 'Egenskaper', selected: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    // The Block tab too: a row's words wrap, and none of them is cut.
    await fold.getByRole('tab', { name: 'Block' }).click();
    await expect(fold.getByRole('list', { name: 'Sidans block' })).toBeVisible();
    await expect(fold.getByText('Välkommen som chef. Läs chefshandboken.')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

/** Selects every character of a field the keyboard is in and types over them, then leaves it with Tab. */
async function typeOver(page: Page, field: Locator, text: string) {
  await field.focus();
  await page.keyboard.press('ControlOrMeta+A');
  await page.keyboard.type(text);
  await page.keyboard.press('Tab');
}
/** A page of every kind a draft may hold, for Egenskaper of each. */
const everyKind = (): EntrancePage => ({
  key: 'page-all',
  slug: 'alla',
  title: 'Alla sorter',
  blocks: [
    { kind: 'part', id: 'part-a', heading: 'Första delen', short: 'Första' },
    { kind: 'text', id: 'text-a', text: 'En text.' },
    { kind: 'notice', id: 'notice-a', tone: 'warning', title: 'Varning' },
    {
      kind: 'cards',
      id: 'cards-a',
      layout: 'steps',
      cards: [
        { id: 'card-a', title: 'Ett', figure: '70 %' },
        { id: 'card-b', item: { kind: 'link', key: 'item-link-a', name: 'Rutiner', address: 'https://intranat.se' } },
        { id: 'card-c', item: { kind: 'page', key: 'item-page-a', page: 'page-start' } },
      ],
    },
    {
      kind: 'cards',
      id: 'cards-b',
      cards: [
        {
          id: 'card-d',
          item: { kind: 'action', key: 'item-order-a', capability: 'servicedesk.orderForNewcomer' },
        },
      ],
    },
    {
      kind: 'comparison',
      id: 'comparison-a',
      columns: [
        { title: 'Före', text: '- Lång text' },
        { title: 'Efter', mark: 'good', text: '- Kort text' },
      ],
    },
    {
      kind: 'checklist',
      id: 'checklist-a',
      groups: [
        { id: 'group-a', title: 'Före', items: [{ id: 'point-a', label: 'Boka lokal', description: 'I god tid.' }] },
      ],
    },
    {
      kind: 'chooser',
      id: 'chooser-a',
      question: 'Hur stort?',
      as: 'tabs',
      options: [
        { id: 'option-a', label: 'Litet', text: 'Mejla.' },
        { id: 'option-b', label: 'Stort', title: 'Brett', text: 'Allt.' },
      ],
    },
    {
      kind: 'questions',
      id: 'questions-a',
      title: 'Hur mår din enhet?',
      scoring: 'points',
      questions: [
        {
          id: 'question-a',
          text: 'Trivs ni?',
          answers: [
            { id: 'answer-a', label: 'Ja', points: 2 },
            { id: 'answer-b', label: 'Nej', points: 0, outcome: 'outcome-b' },
          ],
        },
      ],
      outcomes: [
        { id: 'outcome-a', title: 'Bra', min: 1 },
        { id: 'outcome-b', title: 'Prata med HR' },
      ],
    },
    { kind: 'copy', id: 'copy-a', title: 'En prompt', text: 'Skriv om texten.' },
    { kind: 'contact', id: 'contact-a', role: { kind: 'position', code: 'kommunikator' } },
  ],
});

test.describe('Writing a guidance page', () => {
  test.use({ viewport: wide });

  test('by keyboard: a page made from "Lägg till", a part and one block of each kind added and filled, moved and removed', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, `/admin/entrances/${MANAGERS}`);
    // "Lägg till" in a section offers the three things an entrance places: a page (a new one, or one the entrance has),
    // something of a system, a link.
    const section = page.getByRole('region', { name: 'Ny som chef', exact: true });
    await section.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem')).toHaveText([
      /^Ny sida$/,
      /^Sida i ingången/,
      /^Något som redan finns/,
      /^Länk$/,
    ]);
    await page.getByRole('menuitem', { name: 'Ny sida' }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Ny sida' });
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
    await dialog.getByRole('textbox', { name: /^Rubrik/ }).focus();
    await page.keyboard.type('Rehabilitering steg för steg');
    await expect(dialog.getByRole('textbox', { name: /^Adress/ })).toHaveValue('rehabilitering-steg-for-steg');
    await dialog.getByRole('button', { name: 'Skapa sidan' }).focus();
    await page.keyboard.press('Enter');
    // The page and its card are one change; once saved, the editor opens in place of the dialog.
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}/pages/rehabilitering-steg-for-steg`);
    await expect(
      notices(page).getByText('Sidan Rehabilitering steg för steg är tillagd i Ny som chef.'),
    ).toBeAttached();
    const made = mock.draft(MANAGERS).pages!.find(p => p.slug === 'rehabilitering-steg-for-steg')!;
    expect(made).toMatchObject({ title: 'Rehabilitering steg för steg', blocks: [] });
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items.at(-1)).toMatchObject({ kind: 'page', page: made.key });
    await expect(page.getByRole('heading', { level: 2, name: 'Sidan har inget innehåll ännu' })).toBeVisible();
    await expectNoAxeViolations(page);

    // One of each, in board 17b's order, each filled in Egenskaper and saved when its field is left.
    const fills: Array<[RegExp, string, Array<[RegExp, string]>]> = [
      [
        /^Ny del/,
        'Del',
        [
          [/^Rubrik/, 'Innan du börjar'],
          [/^Kort namn/, 'Innan'],
        ],
      ],
      [/^Text Stycken/, 'Text', [[/^Text/, 'Läs det här först.']]],
      [/^Notis /, 'Notis', [[/^Rubrik/, 'Sekretess gäller']]],
      [/^Kort /, 'Kort', [[/^Rubrik/, 'Planera samtalet']]],
      [/^Jämförelse /, 'Jämförelse', [[/^Text/, '- Lyssna först']]],
      [/^Checklista /, 'Checklista', [[/^Rubrik/, 'Före samtalet']]],
      [/^Väljare /, 'Väljare', [[/^Vad läsaren väljer/, 'Hur länge har medarbetaren varit borta?']]],
      [/^Frågor med utfall /, 'Frågor med utfall', [[/^Fråga/, 'Vem kontaktar Försäkringskassan?']]],
      [/^Text att kopiera En mening/, 'Text att kopiera', [[/^Text att kopiera/, 'Hej! Hur mår du?']]],
      [/^Kontaktperson /, 'Kontaktperson', [[/^Vad personen är för läsaren/, 'Din HR-partner']]],
    ];
    for (const [i, [add, kind, fields]] of fills.entries()) {
      await tab(page, 'Block').focus();
      await page.keyboard.press('Enter');
      await panel(page).getByRole('list', { name: 'Block att lägga till' }).getByRole('button', { name: add }).focus();
      await page.keyboard.press('Enter');
      await expect(spoken(page, `Nytt på sidan: ${kind}, plats ${i + 1} av ${i + 1}.`)).toBeAttached();
      // The new entry is selected, Egenskaper opened, and the focus on its head.
      await expect(panel(page).getByRole('heading', { name: kind, exact: true })).toBeFocused();
      await expect(block(page, new RegExp(`^${kind}, ${i + 1} av ${i + 1}`))).toBeChecked();
      for (const [label, text] of fields)
        await typeOver(page, panel(page).getByRole('textbox', { name: label }).first(), text);
    }
    // A contact person's role from the directory's positions, chosen by typing on the closed selector.
    await panel(page).getByRole('combobox', { name: /^Roll/ }).focus();
    await page.keyboard.type('K');
    await expect(panel(page).getByRole('combobox', { name: /^Roll/ })).toContainText('Kommunikatör');
    await expect
      .poll(() =>
        mock
          .draft(MANAGERS)
          .pages!.find(p => p.key === made.key)!
          .blocks.map(e => e.kind),
      )
      .toEqual([
        'part',
        'text',
        'notice',
        'cards',
        'comparison',
        'checklist',
        'chooser',
        'questions',
        'copy',
        'contact',
      ]);
    const saved = () => mock.draft(MANAGERS).pages!.find(p => p.key === made.key)!.blocks;
    await expect
      .poll(() => saved().at(-1))
      .toMatchObject({
        kind: 'contact',
        role: { kind: 'position', code: 'kommunikator' },
        line: 'Din HR-partner',
      });
    expect(saved()[0]).toMatchObject({ kind: 'part', heading: 'Innan du börjar', short: 'Innan' });
    expect(saved()[1]).toMatchObject({ kind: 'text', text: 'Läs det här först.' });
    expect(saved()[3]).toMatchObject({ kind: 'cards', cards: [{ title: 'Planera samtalet' }] });
    expect(saved()[7]).toMatchObject({ kind: 'questions', questions: [{ text: 'Vem kontaktar Försäkringskassan?' }] });
    // Every id unique within the page.
    const ids = JSON.stringify(saved()).match(/"id":"[^"]+"/g)!;
    expect(new Set(ids).size).toBe(ids.length);
    // The canvas shows what was written, as the reader will.
    await expect(canvas(page).getByText('Sekretess gäller')).toBeVisible();
    await expect(canvas(page).getByText('Kommunikatör, närmast läsaren')).toBeVisible();
    await expectNoAxeViolations(page);

    // Moved down and up from its row: each move said, and the focus on the button pressed, which moves with its row.
    await tab(page, 'Block').focus();
    await page.keyboard.press('Enter');
    await blocks(page).getByRole('button', { name: 'Flytta ned Text, 2 av 10' }).focus();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Text, plats 3 av 10.')).toBeAttached();
    await expect(blocks(page).getByRole('button', { name: 'Flytta ned Text, 3 av 10' })).toBeFocused();
    await expect(block(page, /^Text, 3 av 10/)).toBeVisible();
    await page.keyboard.press('Shift+Tab');
    await expect(blocks(page).getByRole('button', { name: 'Flytta upp Text, 3 av 10' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(spoken(page, 'Text, plats 2 av 10.')).toBeAttached();
    await expect(blocks(page).getByRole('button', { name: 'Flytta upp Text, 2 av 10' })).toBeFocused();
    await expect
      .poll(() =>
        saved()
          .map(e => e.kind)
          .slice(0, 3),
      )
      .toEqual(['part', 'text', 'notice']);

    // Removed from its row, behind a confirmation: the focus goes to the row after.
    await blocks(page).getByRole('button', { name: 'Ta bort Notis, 3 av 10' }).focus();
    await page.keyboard.press('Enter');
    // A question about the thing, with its place and first words under it.
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort notisen?' });
    await expect(confirm).toBeVisible();
    await expect(
      confirm.getByText('Notis, 3 av 10: Sekretess gäller. Notisen tas bort ur sidan i utkastet.'),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    await confirm.getByRole('button', { name: 'Ta bort' }).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Borttaget ur sidan: Notis, 3 av 10.')).toBeAttached();
    await expect(blocks(page).getByRole('button', { name: /^Kort Planera samtalet|^Kort 1 kort/ })).toBeFocused();
    // Removed from Egenskaper, the last one: the focus goes to the block before it on the canvas.
    // The contact person, added last, is still the one selected: its fields are a tab away.
    await expect(block(page, /^Kontaktperson, 9 av 9/)).toBeChecked();
    await tab(page, 'Egenskaper').focus();
    await page.keyboard.press('Enter');
    await panel(page).getByRole('button', { name: 'Ta bort Kontaktperson, 9 av 9' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('alertdialog').getByRole('button', { name: 'Ta bort' }).focus();
    await page.keyboard.press('Enter');
    await expect(block(page, /^Text att kopiera, 8 av 8/)).toBeFocused();
    await expect
      .poll(() => saved().map(e => e.kind))
      .toEqual(['part', 'text', 'cards', 'comparison', 'checklist', 'chooser', 'questions', 'copy']);
  });

  // Egenskaper of every kind, with axe on each, in two halves so each stays within its time.
  for (const [half, kinds] of [
    ['first', everyKind().blocks.slice(0, 6)],
    ['second', everyKind().blocks.slice(6)],
  ] as const)
    test(`Egenskaper of every kind, the ${half} half`, async ({ page, api }) => {
      test.slow();
      const mock = withGuide(api);
      mock.records.find(r => r.slug === MANAGERS)!.draft.pages!.push(everyKind());
      for (const entry of kinds) {
        await open(page, `/admin/entrances/${MANAGERS}/pages/alla?block=${entry.id}`);
        await expect(tab(page, 'Egenskaper')).toHaveAttribute('aria-selected', 'true');
        await expect(panel(page).getByRole('heading', { level: 2 }).first()).toBeVisible();
        await expectNoAxeViolations(page);
      }
    });

  test("each kind's fields hold what the draft holds, and the page drawn in preview as a reader can use it", async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    mock.records.find(r => r.slug === MANAGERS)!.draft.pages!.push(everyKind());
    const all = `/admin/entrances/${MANAGERS}/pages/alla`;
    // What each kind's fields hold, read back from the draft.
    await open(page, `${all}?block=cards-a`);
    await expect(panel(page).getByRole('combobox', { name: /^Hur korten visas/ })).toContainText('Steg i ordning');
    await expect(panel(page).getByRole('textbox', { name: /^Siffra/ })).toHaveValue('70 %');
    await expect(panel(page).getByText('Kom igång som chef', { exact: true })).toBeVisible();
    await open(page, `${all}?block=questions-a`);
    await expect(panel(page).getByRole('combobox', { name: /^Hur svaren räknas/ })).toContainText('Poäng');
    await expect(
      panel(page)
        .getByRole('spinbutton', { name: /^Poäng/ })
        .first(),
    ).toHaveValue('2');
    await open(page, `${all}?block=contact-a`);
    await expect(panel(page).getByRole('combobox', { name: /^Roll/ })).toContainText('Kommunikatör');
    // Förhandsvisa: the panel goes, and the page is drawn whole and live, as its reader meets it.
    await page.getByRole('button', { name: 'Förhandsvisa' }).click();
    await expect(page.getByRole('button', { name: 'Förhandsvisa' })).toHaveAttribute('aria-pressed', 'true');
    await expect(panel(page)).toHaveCount(0);
    const preview = page.getByRole('group', { name: 'Förhandsvisning' });
    await expect(preview.getByRole('checkbox', { name: /^Text, / })).toHaveCount(0);
    // Live, as its reader meets it: a point of a checklist is ticked, which no block on the canvas allows.
    const point = preview.getByRole('checkbox', { name: /^Boka lokal/ });
    await point.check();
    await expect(point).toBeChecked();
    // The page's own menu stands where the reader's page has it.
    await expect(
      page.getByRole('navigation', { name: 'På den här sidan' }).getByRole('link', { name: 'Första' }),
    ).toBeVisible();
    // A card to another page of the entrance leads to that page's editor, since a draft page has no reader's page.
    await expect(preview.getByRole('link', { name: /Kom igång som chef/ })).toHaveAttribute(
      'href',
      new RegExp(`^/admin/entrances/${MANAGERS}/pages/kom-igang`),
    );
    // An action's card says, where it is, that no action is started from a preview.
    await preview.getByRole('button', { name: /Beställ till ny medarbetare/ }).focus();
    await page.keyboard.press('Enter');
    await expect(preview.getByText('I förhandsvisningen startas ingen åtgärd.', { exact: false })).toBeVisible();
    // A contact person is the role in words, never a person's initials.
    await expect(preview.getByText('Kommunikatör, närmast läsaren')).toBeVisible();
    await expect(preview.getByText('KN', { exact: true })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test("a refusal lands on its field: the server's for a link in a text, the browser's for two right answers", async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=text-intro`);
    const text = panel(page).getByRole('textbox', { name: /^Text/ });
    await expect(panel(page).getByText(/Skrivs i Markdown\. Länkar får gå till https:\/\//)).toBeVisible();
    await typeOver(page, text, 'Läs [handboken](javascript:alert(1)).');
    const words =
      'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
    // On the field, where it was written, and the text is still there; nothing of it was saved.
    await expect(panel(page).getByText(words, { exact: true })).toBeVisible();
    await expect(text).toHaveValue('Läs [handboken](javascript:alert(1)).');
    await expect(text).toHaveAttribute('aria-invalid', 'true');
    await expect(canvas(page).getByText('Det som står här är inte sparat ännu.')).toBeVisible();
    // On the canvas a short badge, and the server's words beside it as text.
    const marked = canvas(page).locator('#page-block-text-intro');
    await expect(marked.getByText('Inte sparat', { exact: true })).toBeVisible();
    await expect(marked.getByText(words, { exact: true })).toBeVisible();
    expect((pageOf(mock).blocks[0] as { text: string }).text).toBe((guide().blocks[0] as { text: string }).text);
    // Written right, it is saved, and the field says nothing more.
    await typeOver(page, text, 'Läs [handboken](https://intranat.kommunen.se/handbok).');
    await expect
      .poll(() => (pageOf(mock).blocks[0] as { text: string }).text)
      .toBe('Läs [handboken](https://intranat.kommunen.se/handbok).');
    await expect(panel(page).getByText(words, { exact: true })).toHaveCount(0);

    // A test: one right answer a question, checked in the browser with the server's words before anything is sent.
    await tab(page, 'Block').click();
    await panel(page)
      .getByRole('button', { name: /^Frågor med utfall / })
      .click();
    await expect.poll(() => pageOf(mock).blocks.length).toBe(6);
    const puts = mock.puts;
    await panel(page).getByRole('checkbox', { name: 'Rätt svar' }).nth(1).focus();
    await page.keyboard.press('Space');
    await expect(
      panel(page).getByText('Varje fråga i ett test har ett enda rätt svar.', { exact: true }),
    ).toBeVisible();
    await expect(spoken(page, 'Inte sparat. Varje fråga i ett test har ett enda rätt svar.')).toBeAttached();
    expect(mock.puts).toBe(puts);
    await expectNoAxeViolations(page);
    // An outcome's range the wrong way round, in the server's words, on the field.
    await page.keyboard.press('Space');
    await expect(panel(page).getByText('Varje fråga i ett test har ett enda rätt svar.', { exact: true })).toHaveCount(
      0,
    );
    await panel(page).getByRole('button', { name: 'Nytt utfall' }).click();
    // A new outcome is placed where one is missing: the first number right that no outcome holds, so it is reached.
    await expect(panel(page).getByRole('spinbutton', { name: /^Från antal rätt/ })).toHaveValue('0');
    await expect(panel(page).getByRole('spinbutton', { name: /^Till antal rätt/ })).toHaveValue('0');
    await expect
      .poll(() => (pageOf(mock).blocks.find(e => e.kind === 'questions') as { outcomes: unknown[] }).outcomes)
      .toHaveLength(1);
    // An outcome nothing reaches is said beside the outcomes as it is written, and the server's own words go on its field.
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Från antal rätt/ }), '2');
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Till antal rätt/ }), '5');
    await expect(
      panel(page).getByText('Utfallet Nytt utfall nås aldrig: inget antal rätt hamnar i det.'),
    ).toBeVisible();
    await expect(
      panel(page).getByText('Ett utfall gäller bara för resultat som svaren aldrig kan ge.', { exact: true }),
    ).toBeVisible();
    // A range the wrong way round, in the server's words.
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Från antal rätt/ }), '3');
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Till antal rätt/ }), '1');
    await expect(
      panel(page).getByText('Ett utfall gäller från ett värde som är högre än det det gäller till.', { exact: true }),
    ).toBeVisible();
  });

  test('a draft saved by someone else since stops the page: said, the field kept, nothing sent until read in', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    mock.savedElsewhere = true;
    const title = panel(page).getByRole('textbox', { name: /^Rubrik/ });
    await typeOver(page, title, 'Boka ett möte med HR i dag');
    const sentence = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
    await expect(spoken(page, sentence)).toBeAttached();
    await expect(page.getByRole('main').getByText(sentence)).toBeVisible();
    const reload = page.getByRole('button', { name: 'Läs in igen' });
    await expect(reload).toBeFocused();
    // What was written stays in the field, which is disabled as Astryx disables while the page is stopped.
    await expect(title).toHaveValue('Boka ett möte med HR i dag');
    await expect(title).toHaveAttribute('aria-disabled', 'true');
    await expect(panel(page).getByRole('button', { name: /^Flytta upp Notis/ })).toHaveAttribute(
      'aria-disabled',
      'true',
    );
    expect(mock.draft(MANAGERS).line).toBe('Ändrad av en annan redaktör');
    expect((pageOf(mock).blocks[2] as { title: string }).title).toBe('Boka ett möte med HR');
    await expectNoAxeViolations(page);
    await reload.click();
    await expect(page.getByRole('main').getByText(sentence)).toBeHidden();
    await expect(title).toHaveValue('Boka ett möte med HR');
  });

  test('a card that leads somewhere is chosen on the offers page, and one that does not resolve is marked', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=cards-tools`);
    // The card the editor may not use is marked in Egenskaper as on the canvas.
    const salary = panel(page).getByRole('group', { name: 'Kort', exact: true });
    await expect(salary.getByText('Visas inte för dig')).toBeVisible();
    await salary.getByRole('button', { name: 'Lägg till kort' }).click();
    await expect(page.getByRole('menuitem')).toHaveCount(4);
    // With no other page in the entrance, a card to one is not offered, and says why.
    const toPage = page.getByRole('menuitem', { name: /^Sida i ingången/ });
    await expect(toPage).toHaveAttribute('aria-disabled', 'true');
    await expect(toPage).toContainText('Ingången har ingen annan sida ännu.');
    await page.getByRole('menuitem', { name: 'Något som redan finns' }).click();
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}/add?page=page-start&block=cards-tools`);
    await expect(
      page.getByText('Till korten på sidan Kom igång som chef. Du ser det du själv får använda.'),
    ).toBeVisible();
    // The way back is named by where it leads: the page's editor.
    await expect(page.getByRole('main').getByRole('link', { name: 'Kom igång som chef' })).toHaveAttribute(
      'href',
      `${EDITOR}?block=cards-tools`,
    );
    const offers = page.getByRole('table', { name: 'Att lägga till' });
    // A card leads to a view or an action: no figure, no assistant.
    await expect(offers.getByRole('row')).toHaveCount(5);
    await expect(offers.getByRole('row', { name: /Budgetuppföljning/ })).toContainText('Tillagd');
    await expectNoAxeViolations(page);
    await page.getByRole('button', { name: 'Lägg till Sjukfrånvaro per enhet', exact: true }).click();
    await expect(
      notices(page).getByText('Sjukfrånvaro per enhet är tillagd bland korten på Kom igång som chef.'),
    ).toBeAttached();
    await page.getByRole('link', { name: 'Klar' }).click();
    await expect(page).toHaveURL(`${EDITOR}?block=cards-tools`);
    await expect(tab(page, 'Egenskaper')).toHaveAttribute('aria-selected', 'true');
    await expect(canvas(page).getByText('Sjukfrånvaro per enhet')).toBeVisible();
    const cards = (
      pageOf(mock).blocks[3] as { cards: Array<{ item?: { kind: string; capability?: string; line?: string } }> }
    ).cards;
    expect(cards.at(-1)!.item).toMatchObject({
      kind: 'view',
      capability: 'hr.absenceByUnit',
      line: 'Månad för månad, för de enheter läsaren leder.',
    });
    // A card to another page of the entrance, and one with a link.
    await panel(page).getByRole('button', { name: 'Lägg till kort' }).click();
    await page.getByRole('menuitem', { name: 'Länk' }).click();
    const link = page.getByRole('dialog', { name: 'Kort med en länk' });
    await link.getByRole('button', { name: 'Lägg till' }).click();
    await expect(link.getByText('Ge länken ett namn.', { exact: true })).toBeVisible();
    await link.getByRole('textbox', { name: /^Namn/ }).fill('Rehabiliteringsrutinen');
    await link.getByRole('textbox', { name: /^Adress/ }).fill('https://intranat.kommunen.se/rehab');
    await link.getByRole('button', { name: 'Lägg till' }).click();
    await expect(link).toBeHidden();
    await expect
      .poll(() => (pageOf(mock).blocks[3] as { cards: Array<{ item?: { name?: string } }> }).cards.at(-1)!.item?.name)
      .toBe('Rehabiliteringsrutinen');
  });
});

test.describe('Pages on Innehåll, export and import', () => {
  test.use({ viewport: wide });

  test("a page's card leads to its editor, Sidor lists every page, and removing one says which cards go with it", async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `/admin/entrances/${MANAGERS}`);
    const section = page.getByRole('region', { name: 'Ny som chef', exact: true });
    await expect(section.getByRole('link', { name: 'Kom igång som chef', exact: true })).toHaveAttribute(
      'href',
      EDITOR,
    );
    // The line under a page's card is behind its pencil, since its name leads to the editor.
    await expect(section.getByRole('link', { name: 'Ändra raden under Kom igång som chef' })).toHaveAttribute(
      'href',
      `/admin/entrances/${MANAGERS}?view=view-chef&item=item-start`,
    );
    await expect(section.getByText('Sida', { exact: true })).toBeVisible();
    const pages = page.getByRole('region', { name: /^Sidor/ });
    await expect(pages.getByRole('link', { name: 'Kom igång som chef' })).toHaveAttribute('href', EDITOR);
    await expect(pages.getByText('Kort till sidan finns i Chef › Ny som chef.')).toBeVisible();
    await expectNoAxeViolations(page);
    await pages.getByRole('button', { name: 'Ta bort sidan Kom igång som chef' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort sidan Kom igång som chef' });
    await expect(confirm.getByText(/Kortet som leder till den tas bort med den: i Chef › Ny som chef\./)).toBeVisible();
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(notices(page).getByText('Sidan Kom igång som chef är borttagen ur utkastet.')).toBeAttached();
    await expect.poll(() => mock.draft(MANAGERS).pages).toEqual([]);
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items).toEqual([]);
    await expect(page.getByRole('region', { name: /^Sidor/ })).toHaveCount(0);
  });

  test('Exportera downloads the draft as its document', async ({ page, api }) => {
    const mock = withGuide(api);
    await open(page, `/admin/entrances/${MANAGERS}`);
    const exporting = page.getByRole('link', { name: 'Exportera' });
    await expect(exporting).toHaveAttribute('href', `/api/admin/entrances/${MANAGERS}/export`);
    const download = page.waitForEvent('download');
    await exporting.focus();
    await page.keyboard.press('Enter');
    const file = await download;
    expect(file.suggestedFilename()).toBe('managers.entrance.json');
    const read = JSON.parse(readFileSync(await file.path(), 'utf8'));
    expect(read).toEqual(mock.draft(MANAGERS));
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}`);
  });

  test('Ny ingång takes in an exported file: one the server refuses says why, one it takes is made and marked', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, '/admin/entrances?entrance=new');
    const dialog = page.getByRole('dialog', { name: 'Ny ingång' });
    const file = (name: string, content: string) => ({
      name,
      mimeType: 'application/json',
      buffer: Buffer.from(content),
    });
    const input = dialog.locator('input[type="file"]');
    // A file that is no exported entrance is said so where it was chosen.
    await input.setInputFiles(file('anteckningar.json', 'inte json'));
    await expect(
      dialog.getByText('Filen går inte att läsa som en exporterad ingång.', { exact: false }).first(),
    ).toBeVisible();
    await expectNoAxeViolations(page);
    // One the server refuses: its words in the dialog, and nothing made.
    const exported: EntranceDocument = {
      ...structuredClone(mock.draft(MANAGERS)),
      name: 'Chefer i Sundsvall',
      pages: [
        {
          ...guide(),
          blocks: [{ kind: 'files', id: 'files-a', files: [{ id: 'file-a', name: 'Mall', file: 'mall.docx' }] }],
        },
      ],
    };
    await input.setInputFiles(file('chefer.entrance.json', JSON.stringify(exported)));
    await expect(dialog.getByText('2 vyer och 1 sida tas in.').first()).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: /^Namn/ })).toHaveValue('Chefer i Sundsvall');
    await expect(dialog.getByRole('textbox', { name: /^Adress/ })).toHaveValue('chefer-i-sundsvall');
    await dialog.getByRole('button', { name: 'Skapa ingången' }).click();
    await expect(
      dialog
        .getByText('Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.')
        .first(),
    ).toBeVisible();
    expect(mock.records.map(r => r.slug)).not.toContain('chefer-i-sundsvall');
    await expectNoAxeViolations(page);
    // One it takes: made under the name given, with what this installation does not have marked on its page.
    await input.setInputFiles(file('chefer.entrance.json', JSON.stringify({ ...exported, pages: [guide()] })));
    await dialog.getByRole('button', { name: 'Skapa ingången' }).click();
    await expect(page).toHaveURL('/admin/entrances/chefer-i-sundsvall');
    await expect(notices(page).getByText('Ingången Chefer i Sundsvall är skapad från filen.')).toBeAttached();
    expect(mock.records.find(r => r.slug === 'chefer-i-sundsvall')!.draft.pages).toHaveLength(1);
    const unit = page.getByRole('region', { name: 'Din enhet', exact: true });
    await expect(
      unit.getByRole('listitem').filter({ hasText: 'hr.salaryReview' }).getByText('Visas inte för dig'),
    ).toBeVisible();
  });

  test('Ny ingång: a file too large is said in the dialog and never leaves an empty entrance named after another file', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, '/admin/entrances?entrance=new');
    const dialog = page.getByRole('dialog', { name: 'Ny ingång' });
    const input = dialog.locator('input[type="file"]');
    const exported: EntranceDocument = { ...structuredClone(mock.draft(MANAGERS)), name: 'Chefer i Sundsvall' };
    await input.setInputFiles({
      name: 'chefer.json',
      mimeType: 'application/json',
      buffer: Buffer.from(JSON.stringify(exported)),
    });
    await expect(dialog.getByRole('textbox', { name: /^Namn/ })).toHaveValue('Chefer i Sundsvall');
    // A second file, too large: said where it was chosen, and the name the first file offered goes with it.
    await input.setInputFiles({ name: 'stor.json', mimeType: 'application/json', buffer: Buffer.alloc(3_000_001, 32) });
    // Under the field (and spoken by the dialog's live region).
    await expect(dialog.getByText('Filen är för stor: en exporterad ingång är högst 3 MB.').first()).toBeVisible();
    await expect(dialog.getByRole('textbox', { name: /^Namn/ })).toHaveValue('');
    await dialog.getByRole('textbox', { name: /^Namn/ }).fill('Mitt namn');
    const posts = () => mock.writes.filter(w => w.method === 'POST' && w.path === '/admin/entrances').length;
    await dialog.getByRole('button', { name: 'Skapa ingången' }).click();
    await page.waitForTimeout(300);
    // A file chosen that cannot be taken in: the button makes nothing in its place.
    expect(posts()).toBe(0);
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
  });
});

test.describe('A refused run of changes', () => {
  test.use({ viewport: wide });

  test('a refusal costs no other change its place, and lands only on the field whose change was refused, said once', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    // Each save takes long enough that the next changes go together, in one run.
    mock.changeDelay = 2500;
    await open(page, `${EDITOR}?block=notice-hr`);
    await page.evaluate(() => {
      const w = window as unknown as { heard: string[] };
      w.heard = [];
      new MutationObserver(() => {
        for (const region of document.querySelectorAll('[aria-live]')) {
          const said = region.textContent?.trim();
          if (said && w.heard.at(-1) !== said) w.heard.push(said);
        }
      }).observe(document.body, { subtree: true, childList: true, characterData: true });
    });
    await typeOver(page, panel(page).getByRole('textbox', { name: /^Rubrik/ }), 'Boka ett möte med HR snart');
    // Made while the first save is on its way: these two go together.
    await typeOver(page, panel(page).getByRole('textbox', { name: /^Text/ }), 'De går igenom ditt ansvar.');
    await block(page, /^Text, 1 av 5/).focus();
    await page.keyboard.press('Space');
    const text = panel(page).getByRole('textbox', { name: /^Text/ });
    await expect(text).toHaveValue(/Välkommen som chef/);
    await typeOver(page, text, 'Läs [filen](ftp://filer.kommunen.se/plan).');
    const words =
      'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
    // The refusal is about the text's change: on its field, with what was written kept.
    await expect(panel(page).getByText(words, { exact: true })).toBeVisible({ timeout: 12_000 });
    await expect(text).toHaveValue('Läs [filen](ftp://filer.kommunen.se/plan).');
    // Every other change keeps its place: the notice's title and its valid text are saved.
    await expect
      .poll(() => pageOf(mock).blocks.find(e => e.id === 'notice-hr'), { timeout: 12_000 })
      .toMatchObject({ title: 'Boka ett möte med HR snart', text: 'De går igenom ditt ansvar.' });
    expect((pageOf(mock).blocks[0] as { text: string }).text).toBe((guide().blocks[0] as { text: string }).text);
    // The notice's fields say nothing of it, and the page's line does not say it again.
    await block(page, /^Notis, 3 av 5/).focus();
    await page.keyboard.press('Space');
    await expect(panel(page).getByRole('textbox', { name: /^Text/ })).toHaveValue('De går igenom ditt ansvar.');
    await expect(panel(page).getByText(words, { exact: true })).toHaveCount(0);
    await expect(page.getByRole('main').getByText(`${words} Det som inte hann sparas är taget tillbaka.`)).toHaveCount(
      0,
    );
    // Said once.
    const heard = await page.evaluate(() => (window as unknown as { heard: string[] }).heard);
    expect(heard.filter(said => said.includes(words))).toHaveLength(1);
  });
});
