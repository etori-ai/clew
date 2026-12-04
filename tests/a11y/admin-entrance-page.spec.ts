import type { Locator, Page } from '@playwright/test';
import type { EntrancePage } from '@clew/contracts/entrances';
import { EntrancesAdminMock, MANAGERS } from './entrances-admin';
import { expect, expectNoAxeViolations, narrow, open, reflowProblems, test, type MockApi } from './support';

/**
 * A guidance page's editor (D165 step 2; canvas boards 17 and 17b), on Astryx's `editor` template: the panel with its
 * two tabs beside the canvas, the page drawn as its reader will meet it, every entry a selectable card that the
 * keyboard reaches and that says its kind, its place and whether it is the one selected; entries added, filled, moved
 * and removed by keyboard with each move said and the focus kept; the browser's check and the server's refusal on the
 * field they are about, with what was written kept; the conflict that stops the page; the panel folded into a dialog
 * on a phone; a card that leads somewhere chosen on the offers' page and marked when it does not resolve; "Ny sida" from
 * a section of the entrance's workspace, and the entrance's pages in its panel. Axe in every state at 1440, 390 and
 * 320 px, and reflow at 320.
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
/** The drafts the mock was sent ("Spara ändringar"): nothing before it, one each time it is pressed. */
const drafts = (mock: EntrancesAdminMock) => mock.writes.filter(w => w.method === 'PUT' && w.path.endsWith('/draft'));
const saveButton = (page: Page) => page.getByRole('button', { name: 'Spara ändringar' });
/** Presses "Spara ändringar" and waits until nothing is held and the focus has gone to the page's title. */
async function saveAll(page: Page) {
  await saveButton(page).click();
  await expect(notices(page).getByText('Ändringarna är sparade i utkastet.')).toBeAttached();
  await expect(saveButton(page)).toHaveCount(0);
  await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
}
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

test.describe('A guidance page’s editor while the page scrolls', () => {
  test('the panel stays in the window beside the canvas: the last block selected by keyboard has its fields in reach; a short window sticks nothing', async ({
    page,
    api,
  }) => {
    await page.setViewportSize({ width: 1280, height: 560 });
    withGuide(api);
    await open(page, EDITOR);
    const scroller = page.getByRole('main');
    const contact = block(page, /^Kontaktperson, 5 av 5/);
    await contact.focus();
    await page.keyboard.press('Space');
    await expect(contact).toBeChecked();
    expect(await scroller.evaluate(e => e.scrollTop)).toBeGreaterThan(0);
    await expect(tab(page, 'Egenskaper')).toBeInViewport();
    await expect(panel(page).getByRole('combobox', { name: 'Roll' })).toBeInViewport();
    const [room, held] = [(await scroller.boundingBox())!, (await panel(page).boundingBox())!];
    expect((await tab(page, 'Egenskaper').boundingBox())!.y).toBeGreaterThanOrEqual(room.y - 1);
    expect(held.y + held.height).toBeLessThanOrEqual(room.y + room.height + 1);
    await expectNoAxeViolations(page);
    // A short window: the panel goes by with the page (1.4.10).
    await page.setViewportSize({ width: 1280, height: 480 });
    await scroller.evaluate(e => e.scrollTo(0, e.scrollHeight));
    await expect
      .poll(async () => (await panel(page).boundingBox())?.y ?? Number.POSITIVE_INFINITY)
      .toBeLessThan(room.y - 40);
    expect(await reflowProblems(page)).toEqual([]);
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

  test('by keyboard: a page made in the workspace is written in its editor before anything is saved, a block of each kind added, filled, moved and removed', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, `/admin/entrances/${MANAGERS}`);
    // "Lägg till" in a section offers what the workspace's panel offers: something of a system, a new guidance page,
    // a link, and here a page the entrance already has.
    const section = page.getByRole('region', { name: 'Ny som chef', exact: true });
    await section.getByRole('button', { name: 'Lägg till i Ny som chef' }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('menuitem')).toHaveText([
      /^Från anslutna system/,
      /^Vägledningssida/,
      /^Sida i ingången/,
      /^Länk/,
    ]);
    await page.getByRole('menuitem', { name: /^Vägledningssida/ }).focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: 'Ny sida' });
    await expect(dialog).toBeVisible();
    await expectNoAxeViolations(page);
    await dialog.getByRole('textbox', { name: /^Rubrik/ }).focus();
    await page.keyboard.type('Rehabilitering steg för steg');
    await expect(dialog.getByRole('textbox', { name: /^Adress/ })).toHaveValue('rehabilitering-steg-for-steg');
    await dialog.getByRole('button', { name: 'Lägg till' }).focus();
    await page.keyboard.press('Enter');
    // The page and its card are one change, held with the others; the held draft goes with the editor to the page's
    // editor, so the page is opened and written at once, with nothing saved and nothing asked.
    await expect(dialog).toBeHidden();
    await expect(
      page.locator('[aria-live]').filter({ hasText: 'Sidan Rehabilitering steg för steg står nu i Ny som chef.' }),
    ).toBeAttached();
    await page
      .getByRole('complementary', { name: 'Redigera ingången' })
      .getByRole('link', { name: 'Öppna sidan Rehabilitering steg för steg i redigeraren' })
      .click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}/pages/rehabilitering-steg-for-steg`);
    await expect(page.getByRole('heading', { level: 1, name: 'Rehabilitering steg för steg' })).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Sidan har inget innehåll ännu' })).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);

    // One of each, in board 17b's order, each filled in Egenskaper as it is written.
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
    // The canvas shows what was written, as the reader will, before anything is sent.
    await expect(canvas(page).getByText('Sekretess gäller')).toBeVisible();
    await expect(canvas(page).getByText('Kommunikatör, närmast läsaren')).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    // One draft with the page, its card and every block.
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    const made = mock.draft(MANAGERS).pages!.find(p => p.slug === 'rehabilitering-steg-for-steg')!;
    expect(made.title).toBe('Rehabilitering steg för steg');
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items.at(-1)).toMatchObject({ kind: 'page', page: made.key });
    const saved = () => mock.draft(MANAGERS).pages!.find(p => p.key === made.key)!.blocks;
    expect(saved().map(e => e.kind)).toEqual([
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
    expect(saved().at(-1)).toMatchObject({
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
    await expect(spoken(page, 'Borttaget ur sidan: Notis, 3 av 10.')).toBeAttached();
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
    // Held until saved, then one draft more.
    expect(drafts(mock)).toHaveLength(1);
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(2);
    expect(saved().map(e => e.kind)).toEqual([
      'part',
      'text',
      'cards',
      'comparison',
      'checklist',
      'chooser',
      'questions',
      'copy',
    ]);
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

  test("a refusal lands where it is put right: the browser's at its field with the focus there, the server's under the head, the work kept", async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=text-intro`);
    const text = panel(page).getByRole('textbox', { name: /^Text/ });
    await expect(panel(page).getByText(/Skrivs i Markdown\. Länkar får gå till https:\/\//)).toBeVisible();
    // The server's rule for a link in a text, refused when the draft is saved: said under the head with the focus on
    // it, and the text is still there; nothing of it was saved.
    await typeOver(page, text, 'Läs [handboken](javascript:alert(1)).');
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await saveButton(page).click();
    const words =
      'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
    const refused = page.getByText(`Ändringarna sparades inte. ${words} Det du har ändrat står kvar.`);
    await expect(refused).toBeFocused();
    await expect(text).toHaveValue('Läs [handboken](javascript:alert(1)).');
    expect((pageOf(mock).blocks[0] as { text: string }).text).toBe((guide().blocks[0] as { text: string }).text);
    await expectNoAxeViolations(page);
    // Written right, it is saved, and the line goes.
    await typeOver(page, text, 'Läs [handboken](https://intranat.kommunen.se/handbok).');
    await saveAll(page);
    expect((pageOf(mock).blocks[0] as { text: string }).text).toBe(
      'Läs [handboken](https://intranat.kommunen.se/handbok).',
    );
    await expect(refused).toHaveCount(0);

    // A test: one right answer a question, checked in the browser with the server's words before anything is sent,
    // said at the question's answers with the focus on the entry's fields.
    await tab(page, 'Block').click();
    await panel(page)
      .getByRole('button', { name: /^Frågor med utfall / })
      .click();
    await panel(page).getByRole('checkbox', { name: 'Rätt svar' }).nth(1).focus();
    await page.keyboard.press('Space');
    const sent = drafts(mock).length;
    await saveButton(page).click();
    await expect(spoken(page, 'Inte sparat. Varje fråga i ett test har ett enda rätt svar.')).toBeAttached();
    await expect(
      panel(page).getByText('Varje fråga i ett test har ett enda rätt svar.', { exact: true }),
    ).toBeVisible();
    await expect(panel(page).getByRole('heading', { name: 'Frågor med utfall' })).toBeFocused();
    const marked = canvas(page).locator('[id^="page-block-questions-"]');
    await expect(marked.getByText('Inte sparat', { exact: true })).toBeVisible();
    expect(drafts(mock)).toHaveLength(sent);
    await expectNoAxeViolations(page);
    // Written again, the problem goes.
    await panel(page).getByRole('checkbox', { name: 'Rätt svar' }).nth(1).focus();
    await page.keyboard.press('Space');
    await expect(panel(page).getByText('Varje fråga i ett test har ett enda rätt svar.', { exact: true })).toHaveCount(
      0,
    );
    // An outcome nothing reaches is said beside the outcomes as it is written; a range the wrong way round is refused
    // at its field on save, in the server's words, with the focus there.
    await panel(page).getByRole('button', { name: 'Nytt utfall' }).click();
    // The new outcome's first field takes the focus once it is drawn; the next field is written after that.
    await expect.poll(() => page.evaluate(() => document.activeElement?.id ?? '')).toMatch(/-first$/);
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Från antal rätt/ }), '2');
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Till antal rätt/ }), '5');
    await expect(
      panel(page).getByText('Utfallet Nytt utfall nås aldrig: inget antal rätt hamnar i det.'),
    ).toBeVisible();
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Från antal rätt/ }), '3');
    await typeOver(page, panel(page).getByRole('spinbutton', { name: /^Till antal rätt/ }), '1');
    await saveButton(page).click();
    await expect(
      panel(page).getByText('Ett utfall gäller från ett värde som är högre än det det gäller till.', { exact: true }),
    ).toBeVisible();
    await expect(page.locator(':focus')).toHaveAttribute('aria-invalid', 'true');
    expect(drafts(mock)).toHaveLength(sent);
  });

  test('a draft saved by someone else since stops the page: said, what was written kept until it is read in again', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    const title = panel(page).getByRole('textbox', { name: /^Rubrik/ });
    await typeOver(page, title, 'Boka ett möte med HR i dag');
    mock.savedElsewhere = true;
    await saveButton(page).click();
    const sentence = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
    await expect(spoken(page, sentence)).toBeAttached();
    await expect(page.getByRole('main').getByText(sentence)).toBeVisible();
    await expect(
      page
        .getByRole('main')
        .getByText('Dina ändringar är inte sparade och står kvar här tills du läser in ingången igen.', {
          exact: false,
        }),
    ).toBeVisible();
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
    // Read in again: what was written is let go, and the page is as the other editor saved it.
    await reload.click();
    await expect(page.getByRole('main').getByText(sentence)).toBeHidden();
    await expect(title).toHaveValue('Boka ett möte med HR');
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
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
    // Held in the entrance's draft, as on its other pages: said, marked unsaved, nothing sent.
    await expect(spoken(page, 'Sjukfrånvaro per enhet står nu bland korten på Kom igång som chef.')).toBeAttached();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(offers.getByRole('row', { name: /Sjukfrånvaro per enhet/ })).toContainText('Tillagd');
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    // "Klar" goes back to the page's editor with the held draft: the card is there, still unsaved.
    await page.getByRole('link', { name: 'Klar' }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(`${EDITOR}?block=cards-tools`);
    await expect(tab(page, 'Egenskaper')).toHaveAttribute('aria-selected', 'true');
    await expect(canvas(page).getByText('Sjukfrånvaro per enhet')).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    const cards = (
      pageOf(mock).blocks[3] as { cards: Array<{ item?: { kind: string; capability?: string; line?: string } }> }
    ).cards;
    // The card points at the view and takes no line: what the source declares is written for the model (D169 item 4).
    expect(cards.at(-1)!.item).toMatchObject({ kind: 'view', capability: 'hr.absenceByUnit' });
    expect(cards.at(-1)!.item).not.toHaveProperty('line');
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
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(2);
    expect((pageOf(mock).blocks[3] as { cards: Array<{ item?: { name?: string } }> }).cards.at(-1)!.item?.name).toBe(
      'Rehabiliteringsrutinen',
    );
  });
});

test.describe("A guidance page in the entrance's workspace", () => {
  test.use({ viewport: wide });

  test("a page's card leads to its editor, the panel lists every page, and removing one says which cards go with it", async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `/admin/entrances/${MANAGERS}`);
    const workspace = page.getByRole('complementary', { name: 'Redigera ingången' });
    // The card on the canvas is the reader's: a guidance page says so over its name.
    const card = page.getByRole('group', { name: 'Ingången' }).getByRole('checkbox', {
      name: 'Sida, Kom igång som chef, 1 av 1 i Ny som chef',
    });
    await expect(
      page.getByRole('region', { name: 'Ny som chef', exact: true }).getByText('Vägledning', { exact: true }),
    ).toBeVisible();
    // Selected, its fields say the name is the page's title, and lead to the page's editor.
    await card.focus();
    await page.keyboard.press('Space');
    await expect(workspace.getByText('Namnet är sidans rubrik och ändras i sidans redigerare.')).toBeVisible();
    await expect(workspace.getByRole('link', { name: 'Öppna sidan Kom igång som chef i redigeraren' })).toHaveAttribute(
      'href',
      EDITOR,
    );
    // The panel's Innehåll lists every page of the entrance, each leading to its editor and saying where its cards stand.
    await workspace.getByRole('tab', { name: 'Innehåll' }).click();
    const pages = workspace.getByRole('list', { name: 'Ingångens sidor' });
    await expect(pages.getByRole('link', { name: /^Kom igång som chef/ })).toHaveAttribute('href', EDITOR);
    await expect(pages.getByText('Kort till sidan finns i Chef › Ny som chef.')).toBeVisible();
    await expectNoAxeViolations(page);
    await pages.getByRole('button', { name: 'Ta bort sidan Kom igång som chef' }).click();
    const confirm = page.getByRole('alertdialog', { name: 'Ta bort sidan Kom igång som chef' });
    await expect(confirm.getByText(/Kortet som leder till den tas bort med den: i Chef › Ny som chef\./)).toBeVisible();
    await confirm.getByRole('button', { name: 'Ta bort' }).click();
    await expect(
      page.locator('[aria-live]').filter({ hasText: 'Sidan Kom igång som chef är borttagen.' }),
    ).toBeAttached();
    // The card went with it, and with the last page the list: the focus goes to the way to add one.
    await expect(card).toHaveCount(0);
    await expect(workspace.getByRole('list', { name: 'Ingångens sidor' })).toHaveCount(0);
    await expect(
      workspace.getByRole('list', { name: 'Att lägga till' }).getByRole('button', { name: /^Vägledningssida/ }),
    ).toBeFocused();
    // Held until saved, then one draft without the page or its card.
    expect(mock.draft(MANAGERS).pages).toHaveLength(1);
    await page.getByRole('button', { name: 'Spara ändringar' }).click();
    await expect.poll(() => mock.draft(MANAGERS).pages).toEqual([]);
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.items).toEqual([]);
  });
});

test.describe("Unsaved changes in a guidance page's editor", () => {
  test.use({ viewport: wide });

  test('a change is held and drawn at once: the head says so and offers Spara and Ångra, which asks first; nothing is sent until Spara', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    await expect(saveButton(page)).toHaveCount(0);
    const title = panel(page).getByRole('textbox', { name: /^Rubrik/ });
    await title.focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' snart');
    // Drawn on the canvas as it is written; the head says it is not saved.
    await expect(canvas(page).getByText('Boka ett möte med HR snart')).toBeVisible();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Ångra ändringar' })).toBeVisible();
    await expect(saveButton(page)).toBeVisible();
    // The entry's own "Spara" is gone: the head's saves everything.
    await expect(panel(page).getByRole('button', { name: 'Spara', exact: true })).toHaveCount(0);
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    // Ångra asks first: Avbryt keeps the work, the answer lets it go.
    const undo = page.getByRole('button', { name: 'Ångra ändringar' });
    await undo.click();
    const confirm = page.getByRole('alertdialog', { name: 'Ångra ändringarna?' });
    await expect(confirm).toBeVisible();
    await expectNoAxeViolations(page);
    await confirm.getByRole('button', { name: 'Avbryt' }).click();
    await expect(undo).toBeFocused();
    await expect(title).toHaveValue('Boka ett möte med HR snart');
    await undo.click();
    await confirm.getByRole('button', { name: 'Ångra ändringar' }).click();
    await expect(title).toHaveValue('Boka ett möte med HR');
    await expect(spoken(page, 'Ändringarna är ångrade. Ingången visas som den är sparad.')).toBeAttached();
    await expect(page.getByRole('heading', { level: 1, name: 'Kom igång som chef' })).toBeFocused();
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
    // Written again and saved: one draft.
    await typeOver(page, title, 'Boka ett möte med HR i veckan');
    expect(drafts(mock)).toHaveLength(0);
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect((pageOf(mock).blocks[2] as { title: string }).title).toBe('Boka ett möte med HR i veckan');
    await expect(page.getByRole('heading', { level: 1, name: 'Kom igång som chef' })).toBeFocused();
  });

  test('the held draft goes with the editor between the workspace and a page, both saying it is unsaved; one save sends both', async ({
    page,
    api,
  }) => {
    test.slow();
    const mock = withGuide(api);
    await open(page, EDITOR);
    // The page's own title, written in its editor.
    await tab(page, 'Egenskaper').click();
    await typeOver(page, panel(page).getByRole('textbox', { name: /^Rubrik/ }), 'Kom igång');
    await expect(page.getByRole('heading', { level: 1, name: 'Kom igång' })).toBeVisible();
    // To the workspace by the way back: nothing asked, and the workspace has the change.
    await page.getByRole('main').getByRole('link', { name: 'Chefer' }).first().click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}`);
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    const workspace = page.getByRole('complementary', { name: 'Redigera ingången' });
    const pages = workspace.getByRole('list', { name: 'Ingångens sidor' });
    await expect(pages.getByRole('link', { name: /^Kom igång/ })).toBeVisible();
    await expect(
      page
        .getByRole('group', { name: 'Ingången' })
        .getByRole('checkbox', { name: 'Sida, Kom igång, 1 av 1 i Ny som chef' }),
    ).toBeVisible();
    // A change in the workspace, then back to the page: still held, still said.
    const heading = page.getByRole('group', { name: 'Ingången' }).getByRole('textbox', {
      name: 'Rubrik för avsnittet Ny som chef',
      exact: true,
    });
    await heading.focus();
    await page.keyboard.press('End');
    await page.keyboard.type(' i dag');
    await pages.getByRole('link', { name: /^Kom igång/ }).click();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await expect(page).toHaveURL(EDITOR);
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1, name: 'Kom igång' })).toBeVisible();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    // One save from the page sends both.
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
    expect(pageOf(mock).title).toBe('Kom igång');
    expect(mock.draft(MANAGERS).views[0]!.sections[2]!.heading).toBe('Ny som chef i dag');
  });

  test('leaving the entrance from a page with something unsaved asks first; going on without saving lets it go', async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    await typeOver(page, panel(page).getByRole('textbox', { name: /^Rubrik/ }), 'Boka ett möte');
    await page.getByRole('link', { name: 'Start', exact: true }).first().click();
    const question = page.getByRole('dialog', { name: 'Spara ändringarna?' });
    await expect(question).toBeVisible();
    await question.getByRole('button', { name: 'Stanna kvar' }).click();
    await expect(page).toHaveURL(`${EDITOR}?block=notice-hr`);
    await page.getByRole('link', { name: 'Start', exact: true }).first().click();
    await question.getByRole('button', { name: 'Gå vidare utan att spara' }).click();
    await expect(page).toHaveURL('/');
    expect(drafts(mock)).toHaveLength(0);
    // Back on the page, it is as it is saved.
    await open(page, `${EDITOR}?block=notice-hr`);
    await expect(panel(page).getByRole('textbox', { name: /^Rubrik/ })).toHaveValue('Boka ett möte med HR');
    await expect(page.getByText('Osparade ändringar')).toHaveCount(0);
  });

  test("a page's problem found by a save in the workspace is shown on the page, at its field, with nothing sent", async ({
    page,
    api,
  }) => {
    const mock = withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    await typeOver(page, panel(page).getByRole('textbox', { name: /^Rubrik/ }), ' ');
    await page.getByRole('main').getByRole('link', { name: 'Chefer' }).first().click();
    await expect(page).toHaveURL(`/admin/entrances/${MANAGERS}`);
    await saveButton(page).click();
    // Taken to the page, the notice selected, its title refused in the server's words with the focus on it.
    await expect(page).toHaveURL(`${EDITOR}?block=notice-hr`);
    const title = panel(page).getByRole('textbox', { name: /^Rubrik/ });
    await expect(title).toBeFocused();
    await expect(title).toHaveAttribute('aria-invalid', 'true');
    await expect(panel(page).getByText('Ge varje notis en rubrik.')).toBeVisible();
    await expect(spoken(page, 'Inte sparat. Ge varje notis en rubrik.')).toBeAttached();
    expect(drafts(mock)).toHaveLength(0);
    await expectNoAxeViolations(page);
    await page.keyboard.type('Boka ett möte');
    await expect(panel(page).getByText('Ge varje notis en rubrik.')).toHaveCount(0);
    await saveAll(page);
    expect(drafts(mock)).toHaveLength(1);
  });

  test('at 320 px the editor with something unsaved reflows, its head and the fold', async ({ page, api }) => {
    await page.setViewportSize(narrow);
    withGuide(api);
    await open(page, `${EDITOR}?block=notice-hr`);
    await page.getByRole('button', { name: 'Redigera sidan' }).click();
    const fold = page.getByRole('dialog', { name: 'Redigera sidan' });
    await typeOver(page, fold.getByRole('textbox', { name: /^Rubrik/ }), 'Boka ett möte med HR i dag');
    expect(await reflowProblems(page)).toEqual([]);
    await fold.getByRole('button', { name: 'Stäng', exact: true }).click();
    await expect(page.getByText('Osparade ändringar')).toBeVisible();
    await expect(saveButton(page)).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
