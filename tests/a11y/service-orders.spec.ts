import type { Page } from '@playwright/test';
import type { ActionPath, Area } from '@clew/contracts';
import { thread } from './data';
import { desktop, expect, expectNoAxeViolations, narrow, open, reflowProblems, test, type MockApi } from './support';

/**
 * An order to the IT service desk from its card (D151 item 7): the card a manager gets for a person who has left and
 * still has services on the unit, whose button is the order to end them. The order asks what the desk's own form
 * asks, so the card's button opens the action dialog over Att göra with five questions, one of them required and
 * searched among the desk's places (D163), and nothing is sent before the last button. The card, its area and the
 * questions are written here as `connectors/servicedesk` declares them.
 */
const END_PATH: ActionPath = {
  asks: [
    { kind: 'text', property: 'place', label: 'Var finns utrustningen?', required: true, search: 'servicedesk.places' },
    { kind: 'text', property: 'contactName', label: 'Kontaktperson vid hämtning, om inte du', required: false },
    { kind: 'text', property: 'contactPhone', label: 'Telefonnummer till kontaktpersonen', required: false },
    { kind: 'text', property: 'contactEmail', label: 'E-postadress till kontaktpersonen', required: false },
    { kind: 'long-text', property: 'note', label: 'Ytterligare information', required: false },
  ],
  effect: true,
  description: 'Beställer uppsägning hos IT-servicedesken av tjänsterna som står på en person som har slutat.',
};
const costsArea: Area = {
  id: 'it-costs',
  title: 'IT-kostnader',
  connector: 'servicedesk',
  source: 'IT-servicedesken',
  icon: 'people',
  figure: null,
  needsYou: 1,
  waiting: 0,
  urgency: null,
  standing: [
    {
      capability: 'servicedesk.attention',
      label: 'IT-tjänster där personen har slutat eller bytt enhet',
      kind: 'read',
    },
  ],
  schedules: [{ label: 'IT-tjänster där personen har slutat eller bytt enhet', when: 'Varje vardag 06:00' }],
};
/** The card for a person who has left, with the desk's places to search and what the order says it will do. */
async function leftCard(page: Page, api: MockApi) {
  api.areas.push(costsArea);
  api.threads.push(
    thread({
      id: 'it-left',
      title: 'Säg upp IT-tjänster för en person som har slutat',
      topic: 'servicedesk:left:0123456789abcdef01234567',
      connector: 'servicedesk',
      area: 'it-costs',
      trigger: {
        reason: 'IT-servicedesken har inte längre personen, men tjänsterna står kvar på enhetens kostnadsställe',
        source: 'IT-servicedesken',
        at: '2026-11-04T07:00:00.000Z',
      },
      summary: 'En person som har slutat har 2 tjänster kvar på Skolan. De kostar 5 328,5 kr per år.',
      items: [
        {
          ref: 'service:servicedesk:0123456789abcdef',
          label: 'Bärbar dator',
          detail: '4 380 kr per år',
          selectable: false,
          selected: true,
        },
        {
          ref: 'service:servicedesk:fedcba9876543210',
          label: 'Mobilabonnemang Fast 5 GB',
          detail: '948,5 kr per år',
          selectable: false,
          selected: true,
        },
      ],
      actions: [
        {
          id: 'end',
          label: 'Säg upp tjänsterna',
          capability: 'servicedesk.endServices',
          kind: 'execute',
          role: 'primary',
          input: { unit: 'unit-skola', holder: 'holder:servicedesk:0123456789abcdef01234567' },
          path: END_PATH,
        },
      ],
    }),
  );
  api.askAnswers = [
    { value: 'Kommunhuset', label: 'Kommunhuset · Norrmalmsgatan 4, 851 85 Exempelstad' },
    { value: 'Kommunhuset, plan 3', label: 'Kommunhuset, plan 3 · Norrmalmsgatan 4, 851 85 Exempelstad' },
  ];
  // What the connector's effect read answers for the order: the services, the cases and where they are fetched.
  await page.route('**/api/threads/it-left/effect', route =>
    route.fulfill({
      json: {
        rows: [
          {
            label: '2 tjänster sägs upp hos IT-servicedesken',
            detail:
              'De kostar 5 328,5 kr per år. IT-servicedesken avslutar dem och hör av sig om hämtning av utrustningen',
          },
          {
            label: '2 ärenden skapas hos IT-servicedesken',
            detail: 'Ett för varje tjänst i listan, så att var och en kan hanteras för sig',
          },
          {
            label: 'Utrustningen hämtas på Kommunhuset',
            detail: 'IT-servicedesken kontaktar Testa Testsson, 060-12 34 56',
          },
        ],
        source: 'IT-servicedesken',
      },
    }),
  );
}
const pane = (page: Page) => page.getByRole('complementary', { name: 'Valt ärende' });
const dialogOf = (page: Page) => page.getByRole('dialog', { name: 'Säg upp tjänsterna' });
/** The decisions the page sent for the card. */
const sent = (page: Page) => {
  const bodies: unknown[] = [];
  page.on('request', request => {
    if (request.method() === 'POST' && request.url().endsWith('/api/threads/it-left/act'))
      bodies.push(JSON.parse(request.postData() ?? '{}'));
  });
  return bodies;
};

test.describe('ending a person’s IT services from the card in Att göra', () => {
  test('the card’s button opens the order over Att göra: five labelled questions, the place required and searched, what happens said before anything is sent', async ({
    page,
    api,
  }) => {
    await leftCard(page, api);
    const decisions = sent(page);
    await page.setViewportSize(desktop);
    await open(page, '/todo?item=it-left');
    const button = pane(page).getByRole('button', { name: 'Säg upp tjänsterna' });
    await button.click();
    const dialog = dialogOf(page);
    // The page under it is the same: the order is made where the card is, with no page between.
    await expect(page).toHaveURL(/\/todo\?item=it-left$/);
    const place = dialog.getByRole('combobox', { name: /^Var finns utrustningen\?/ });
    await expect(place).toHaveAccessibleDescription(/Skriv för att söka, eller skriv ditt eget svar\./);
    for (const name of [
      /^Kontaktperson vid hämtning, om inte du/,
      /^Telefonnummer till kontaktpersonen/,
      /^E-postadress till kontaktpersonen/,
      /^Ytterligare information/,
    ])
      await expect(dialog.getByRole('textbox', { name })).toBeVisible();
    await expectNoAxeViolations(page);
    // The place left out is said on its field, with the focus there, and nothing is read or sent.
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    await expect(place).toBeFocused();
    await expect(dialog.getByText('Var finns utrustningen? behöver fyllas i.').first()).toBeVisible();
    expect(api.effectReads).toEqual([]);
    // Searched and chosen with the keyboard alone.
    await page.keyboard.type('kommun');
    await expect(page.getByRole('option')).toHaveText([/Kommunhuset.*Norrmalmsgatan 4/, /Kommunhuset, plan 3/]);
    expect(api.askSearches.at(-1)).toEqual({
      capability: 'servicedesk.endServices',
      property: 'place',
      query: 'kommun',
    });
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    const happens = dialog.getByRole('list', { name: 'Det här händer' });
    await expect(happens).toContainText('2 ärenden skapas hos IT-servicedesken');
    await expect(happens).toContainText('Utrustningen hämtas på Kommunhuset');
    await expectNoAxeViolations(page);
    // Esc closes it with nothing sent, and the focus is back on the card's button.
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(button).toBeFocused();
    expect(decisions).toEqual([]);
  });

  test('the order reflows at 320 px on both steps, with every question and the searched place open', async ({
    page,
    api,
  }) => {
    await leftCard(page, api);
    await page.setViewportSize(narrow);
    await open(page, '/items/it-left');
    await page.getByRole('button', { name: 'Säg upp tjänsterna' }).click();
    const dialog = dialogOf(page);
    const place = dialog.getByRole('combobox', { name: /^Var finns utrustningen\?/ });
    await expect(dialog.getByRole('textbox', { name: /^Ytterligare information/ })).toBeVisible();
    expect(await reflowProblems(page, dialog)).toEqual([]);
    await place.fill('kommun');
    await expect(page.getByRole('option')).toHaveCount(2);
    expect(await reflowProblems(page, dialog)).toEqual([]);
    await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');
    await dialog.getByRole('button', { name: 'Nästa' }).click();
    await expect(dialog.getByRole('list', { name: 'Det här händer' })).toBeVisible();
    expect(await reflowProblems(page, dialog)).toEqual([]);
  });
});

/**
 * The card about a unit's people who belong elsewhere (D151 item 7): its rows are the people, none ticked beforehand,
 * and its button asks the desk to move the services of those the manager ticks. The order is made where the card is.
 */
const MOVE_PATH: ActionPath = {
  asks: [{ kind: 'long-text', property: 'note', label: 'Meddelande', required: false }],
  effect: true,
  description: 'Beställer byte av kostnadsställe hos IT-servicedesken för de valda personerna som har bytt enhet.',
};
const MOVED = [
  ['holder:servicedesk:aaaaaaaaaaaaaaaaaaaaaaaa', 'Hör till Förskolan Björken', '2 tjänster, 5 580 kr per år'],
  ['holder:servicedesk:bbbbbbbbbbbbbbbbbbbbbbbb', 'Hör till Förskolan Eken', '1 tjänst, 4 380 kr per år'],
  ['holder:servicedesk:cccccccccccccccccccccccc', 'Hör till Kulturskolan', '1 tjänst, 600 kr per år'],
] as const;
/** The card, and every "Det här händer" read the page asks for it, as its body. */
async function movedCard(page: Page, api: MockApi) {
  api.areas.push(costsArea);
  api.threads.push(
    thread({
      id: 'it-moved',
      title: 'IT-tjänster för personer som har bytt enhet',
      topic: 'servicedesk:moved:0123456789abcdef01234567',
      connector: 'servicedesk',
      area: 'it-costs',
      trigger: {
        reason: 'Tjänsterna står på enhetens kostnadsställe, men IT-servicedesken har personen på en annan enhet',
        source: 'IT-servicedesken',
        at: '2026-11-04T07:00:00.000Z',
      },
      summary:
        '3 personer som IT-servicedesken har på en annan enhet har 4 tjänster kvar på Skolan. De kostar 10 560 kr per år. Välj dem som inte längre hör till enheten och begär byte av kostnadsställe.',
      items: MOVED.map(([ref, label, detail]) => ({ ref, label, detail, selectable: true, selected: false })),
      actions: [
        {
          id: 'move',
          label: 'Begär byte av kostnadsställe',
          capability: 'servicedesk.moveSelected',
          kind: 'execute',
          role: 'primary',
          usesItems: true,
          input: { unit: 'unit-skola' },
          path: MOVE_PATH,
        },
        {
          id: 'open',
          label: 'Visa tjänsterna',
          capability: 'servicedesk.attention',
          kind: 'read',
          role: 'secondary',
          target: 'panel',
          input: { unit: 'unit-skola' },
        },
      ],
    }),
  );
  const asked: Array<{ refs?: string[] }> = [];
  await page.route('**/api/threads/it-moved/effect', route => {
    asked.push(route.request().postDataJSON() as { refs?: string[] });
    return route.fulfill({
      json: {
        rows: [
          {
            label: 'Byte av kostnadsställe begärs för 3 tjänster, för 2 personer',
            detail:
              'De kostar 9 960 kr per år. IT-servicedesken flyttar dem till det kostnadsställe var och en hör till nu',
          },
          {
            label: '3 ärenden skapas hos IT-servicedesken',
            detail: 'Ett för varje tjänst i listan, så att var och en kan hanteras för sig',
          },
        ],
        source: 'IT-servicedesken',
      },
    });
  });
  return asked;
}

test.describe('asking for a change of cost centre from the card in Att göra', () => {
  test('nobody is ticked beforehand and the button waits for a choice; ticked with the keyboard, it counts them and its dialog says what happens for those alone', async ({
    page,
    api,
  }) => {
    const asked = await movedCard(page, api);
    const decisions: unknown[] = [];
    page.on('request', request => {
      if (request.method() === 'POST' && request.url().endsWith('/api/threads/it-moved/act'))
        decisions.push(JSON.parse(request.postData() ?? '{}'));
    });
    await page.setViewportSize(desktop);
    await open(page, '/todo?item=it-moved');
    const card = pane(page);
    const boxes = card.getByRole('checkbox', { name: /^Hör till/ });
    await expect(boxes).toHaveCount(3);
    for (const box of await boxes.all()) await expect(box).not.toBeChecked();
    // With nobody chosen there is nothing to ask for, and the button says so by being unavailable.
    const button = card.getByRole('button', { name: /^Begär byte av kostnadsställe/ });
    await expect(button).toBeDisabled();
    await expectNoAxeViolations(page);
    // Two people chosen with Space; the button counts them.
    await card.getByRole('checkbox', { name: /Förskolan Björken/ }).focus();
    await page.keyboard.press('Space');
    await card.getByRole('checkbox', { name: /Förskolan Eken/ }).focus();
    await page.keyboard.press('Space');
    const chosen = card.getByRole('button', { name: 'Begär byte av kostnadsställe 2 valda' });
    await expect(chosen).toBeEnabled();
    await chosen.focus();
    await page.keyboard.press('Enter');
    // The order is made over Att göra: no page between the card and the decision.
    const dialog = page.getByRole('dialog', { name: 'Begär byte av kostnadsställe' });
    // Nothing is required, so it opens at what happens, asked for the two chosen and nobody else.
    const happens = dialog.getByRole('list', { name: 'Det här händer' });
    await expect(happens).toContainText('Byte av kostnadsställe begärs för 3 tjänster, för 2 personer');
    await expect(happens).toContainText('3 ärenden skapas hos IT-servicedesken');
    await expect(page).toHaveURL(/\/todo\?item=it-moved$/);
    expect([...(asked.at(-1)?.refs ?? [])].sort()).toEqual([MOVED[0][0], MOVED[1][0]]);
    await expectNoAxeViolations(page);
    // The message to the desk is one step back, with the focus on its field.
    await dialog.getByRole('button', { name: 'Lägg till meddelande' }).click();
    await expect(dialog.getByRole('textbox', { name: /^Meddelande/ })).toBeFocused();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    expect(decisions).toEqual([]);
    // The choice stands after the dialog is closed.
    await expect(card.getByRole('checkbox', { name: /Förskolan Björken/ })).toBeChecked();
  });

  test('the card and its dialog reflow at 320 px with the rows ticked', async ({ page, api }) => {
    await movedCard(page, api);
    await page.setViewportSize(narrow);
    await open(page, '/items/it-moved');
    const boxes = page.getByRole('checkbox', { name: /^Hör till/ });
    await expect(boxes).toHaveCount(3);
    expect(await reflowProblems(page)).toEqual([]);
    for (const box of await boxes.all()) await box.check();
    await page.getByRole('button', { name: 'Begär byte av kostnadsställe 3 valda' }).click();
    const dialog = page.getByRole('dialog', { name: 'Begär byte av kostnadsställe' });
    await expect(dialog.getByRole('list', { name: 'Det här händer' })).toBeVisible();
    expect(await reflowProblems(page, dialog)).toEqual([]);
    await dialog.getByRole('button', { name: 'Lägg till meddelande' }).click();
    await expect(dialog.getByRole('textbox', { name: /^Meddelande/ })).toBeVisible();
    expect(await reflowProblems(page, dialog)).toEqual([]);
  });
});
