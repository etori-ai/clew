import type { Locator, Page } from '@playwright/test';
import {
  ACTIVITY,
  FROM_SYSTEM,
  MinAi,
  NOTES,
  REMINDER,
  TASK_CONVERSATION,
  WEEKLY,
  WEEKLY_ITEM,
  withTaskItem,
} from './min-ai';
import {
  SITE,
  announcements,
  desktop,
  expect,
  expectNoAxeViolations,
  focused,
  narrow,
  open,
  pagesNav,
  reflowProblems,
  test,
} from './support';

/**
 * Min AI (D176 items 9 and 10): the place that was Samtal, named "Min AI" in the row of pages and on its title, with
 * four pages reached by its tab row, each a link with its own address and title: Samtal (the register of
 * conversations, `/conversations`), Uppdrag (`/conversations/tasks`), Aktivitet (`/conversations/activity`) and Minne
 * (`/conversations/memory`). A conversation keeps its own address beside them. Uppdrag lists the person's standing
 * tasks and reminders, Minne their notes and the switch that stops new ones, each row with "Ta bort", which takes it
 * away at once with a toast and moves the focus to the next row or the list's heading; Aktivitet lists what the
 * assistant did for the person a page at a time, with "Visa fler". The work item a task left leads with its answer
 * under "Svar", on its page and beside Att göra's queue, with nothing to open. Each page with rows and empty, the tab
 * row by keyboard, removal with its announcement and focus, the switch both ways and a failed save, axe on each state
 * and reflow at 320 px. Samtal says "Uppdrag" for a conversation a standing task left, in its column "Om" and on a
 * phone in the line under its title. The assistant's routes are mocked here (`min-ai.ts`).
 */
const PAGES = [
  ['Samtal', '/conversations'],
  ['Uppdrag', '/conversations/tasks'],
  ['Aktivitet', '/conversations/activity'],
  ['Minne', '/conversations/memory'],
] as const;
const tabs = (page: Page) => page.getByRole('navigation', { name: 'Min AI', exact: true });
const tab = (page: Page, name: string) => tabs(page).getByRole('link', { name, exact: true });
const notices = (page: Page) => page.getByRole('region', { name: 'Aviseringar' });
const card = (page: Page, name: string) => page.getByRole('main').getByRole('region', { name, exact: true });
const list = (page: Page, name: string) => page.getByRole('main').getByRole('list', { name, exact: true });
const removeButton = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
/** A heading's level as a screen reader is told it: `aria-level` where the drawn element is a smaller heading. */
const levelOf = (heading: Locator) => heading.evaluate(h => Number(h.getAttribute('aria-level') ?? h.tagName.slice(1)));
/** Where an element starts down the page. */
const top = async (l: Locator) => (await l.boundingBox())!.y;

test.describe('Min AI', () => {
  test.use({ viewport: desktop });

  test('the row of pages names the place Min AI and marks it on each of its four pages, each a tab with its own address and title; a tab pressed by keyboard keeps the focus on the page it leads to', async ({
    page,
    api: _,
  }) => {
    await MinAi.full().mock(page);
    await open(page, '/conversations');
    const place = pagesNav(page).getByRole('link', { name: 'Min AI', exact: true });
    await expect(place).toHaveAttribute('href', '/conversations');
    await expect(place).toHaveAttribute('aria-current', 'page');
    await expect(pagesNav(page).getByRole('link', { name: 'Samtal', exact: true })).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 1, name: 'Min AI', exact: true })).toBeVisible();
    await expect(page).toHaveTitle(`Min AI · ${SITE}`);
    await expect(tabs(page).getByRole('link')).toHaveCount(PAGES.length);
    for (const [at, [name, href]] of PAGES.entries()) {
      await expect(tabs(page).getByRole('link').nth(at)).toHaveAccessibleName(name);
      await expect(tab(page, name)).toHaveAttribute('href', href);
    }
    await expect(tab(page, 'Samtal')).toHaveAttribute('aria-current', 'true');
    // The register of conversations is unchanged under its tab: one conversation is still a "samtal".
    await expect(card(page, 'Dina samtal')).toBeVisible();
    await expectNoAxeViolations(page);
    for (const [name, href, title] of [
      ['Uppdrag', '/conversations/tasks', 'Uppdrag · Min AI'],
      ['Aktivitet', '/conversations/activity', 'Aktivitet · Min AI'],
      ['Minne', '/conversations/memory', 'Minne · Min AI'],
    ] as const) {
      await tab(page, name).focus();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(href);
      await expect(page).toHaveTitle(`${title} · ${SITE}`);
      await expect(tab(page, name)).toHaveAttribute('aria-current', 'true');
      await expect(tab(page, name)).toBeFocused();
      await expect(place).toHaveAttribute('aria-current', 'page');
      await expect(page.getByRole('heading', { level: 1, name: 'Min AI', exact: true })).toBeVisible();
      await expectNoAxeViolations(page);
    }
    // Back lands on the page before, as an address does.
    await page.goBack();
    await expect(page).toHaveURL('/conversations/activity');
    await expect(tab(page, 'Aktivitet')).toHaveAttribute('aria-current', 'true');
  });

  test('Samtal says "Uppdrag" under Om for a conversation a standing task left, and what a question the person asked went with', async ({
    page,
    api,
  }) => {
    api.threads = [...api.threads, TASK_CONVERSATION];
    await MinAi.full().mock(page);
    await open(page, '/conversations');
    const table = card(page, 'Dina samtal').getByRole('table');
    await expect(table.getByRole('columnheader').nth(1)).toHaveText('Om');
    const row = (title: string) =>
      table.getByRole('row').filter({ has: page.getByRole('link', { name: title, exact: true }) });
    await expect(row(WEEKLY.text).getByRole('cell').nth(1)).toHaveText('Uppdrag');
    await expect(row('Vem är på plats i dag?').getByRole('cell').nth(1)).toHaveText('Rektorsmöte');
    await expect(row(WEEKLY.text).getByRole('link', { name: WEEKLY.text, exact: true })).toHaveAttribute(
      'href',
      `/conversations/${TASK_CONVERSATION.id}`,
    );
    await expectNoAxeViolations(page);
  });

  test('a conversation keeps its own address, and the words of Min AI’s pages are never read as a conversation', async ({
    page,
    api: _,
  }) => {
    await MinAi.full().mock(page);
    const asked: string[] = [];
    page.on('request', request => {
      if (/\/api\/(threads|conversations)\/(tasks|activity|memory)\b/.test(request.url())) asked.push(request.url());
    });
    await open(page, '/conversations/fraga');
    await expect(page.getByRole('log')).toContainText('Tio personer är på plats.');
    await expect(pagesNav(page).getByRole('link', { name: 'Min AI', exact: true })).toHaveAttribute(
      'aria-current',
      'page',
    );
    for (const [, href] of PAGES.slice(1)) {
      await open(page, href);
      await expect(page.getByRole('heading', { level: 1, name: 'Min AI', exact: true })).toBeVisible();
      await expect(page.getByRole('log')).toHaveCount(0);
    }
    expect(asked).toEqual([]);
  });

  test('Uppdrag lists the standing tasks and the reminders: when each is set off or comes, that one waits for the person, how each task last ran with the work item it left, and Ta bort named with its text', async ({
    page,
    api: _,
  }) => {
    await MinAi.full().mock(page);
    await open(page, '/conversations/tasks');
    await expect(
      page.getByText(/^Det här gör Fråga AI åt dig senare\. Ett uppdrag görs när du är inne i Clew/),
    ).toBeVisible();
    await expect(card(page, 'Uppdrag')).toContainText('· 2');
    const tasks = list(page, 'Uppdrag').getByRole('listitem');
    await expect(tasks).toHaveCount(2);
    await expect(tasks.nth(0)).toContainText(WEEKLY.text);
    await expect(tasks.nth(0)).toContainText('Görs måndag 9 november kl. 08:00, sedan varje vecka');
    await expect(tasks.nth(0)).not.toContainText('Väntar på att du är här');
    // What it answered last is a work item, whose title is not known here: the line is its link, Uppdrag the way back.
    await expect(
      tasks.nth(0).getByRole('link', { name: 'Senast gjort 2 november 08:00', exact: true }),
    ).toHaveAttribute('href', '/items/fakturor-veckan?from=%2Fconversations%2Ftasks');
    await expect(tasks.nth(1)).toContainText(FROM_SYSTEM.text);
    await expect(tasks.nth(1)).toContainText('Görs när något nytt kommer från Ekonomisystemet');
    await expect(tasks.nth(1)).toContainText('Väntar på att du är här');
    await expect(tasks.nth(1)).toContainText('Gick inte att göra i går 16:00');
    await expect(tasks.nth(1).getByRole('link')).toHaveCount(0);
    await expect(removeButton(page, `Ta bort uppdraget: ${WEEKLY.text}`)).toHaveText('Ta bort');
    await expect(removeButton(page, `Ta bort uppdraget: ${FROM_SYSTEM.text}`)).toHaveText('Ta bort');
    await expect(card(page, 'Påminnelser')).toContainText('· 1');
    const reminders = list(page, 'Påminnelser').getByRole('listitem');
    await expect(reminders).toHaveCount(1);
    await expect(reminders.first()).toContainText(REMINDER.text);
    await expect(reminders.first()).toContainText('Kommer fredag 6 november kl. 09:00, sedan varje vecka');
    await expect(removeButton(page, `Ta bort påminnelsen: ${REMINDER.text}`)).toHaveText('Ta bort');
    await expectNoAxeViolations(page);
  });

  test('the work item a task left leads with its answer under Svar on its page, drawn as an answer and open without a press; Varför ser jag detta? says why it came and does not repeat it', async ({
    page,
    api,
  }) => {
    withTaskItem(api);
    await MinAi.full().mock(page);
    await open(page, '/conversations/tasks');
    await list(page, 'Uppdrag')
      .getByRole('listitem')
      .nth(0)
      .getByRole('link', { name: 'Senast gjort 2 november 08:00', exact: true })
      .focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/items/fakturor-veckan?from=%2Fconversations%2Ftasks');
    await expect(page.getByRole('heading', { level: 1, name: WEEKLY.text, exact: true })).toBeFocused();
    const main = page.getByRole('main');
    const answer = main.getByRole('region', { name: 'Svar', exact: true });
    // The page's second level, as its other sections are.
    const section = answer.getByRole('heading', { name: 'Svar', exact: true });
    await expect(section).toBeVisible();
    expect(await levelOf(section)).toBe(2);
    // The model's Markdown as the conversation draws it: its first heading one level under the section's, whatever
    // level it began at, its emphasis and its list, and none of its marks as text.
    const own = answer.getByRole('heading', { name: 'Att attestera', exact: true });
    await expect(own).toBeVisible();
    expect(await levelOf(own)).toBe(3);
    await expect(answer.getByText('Två', { exact: true })).toBeVisible();
    await expect(answer.getByRole('listitem')).toHaveText([
      'Energibolaget AB, 21 400 kr',
      'Skolmaterial Norrland AB, 18 300 kr',
    ]);
    await expect(answer).toContainText('Två fakturor väntar på din attest:');
    await expect(answer).not.toContainText('**');
    await expect(answer).not.toContainText('##');
    // Nothing was opened to read it: why the item came is still folded under it.
    const why = main.getByRole('region', { name: 'Varför ser jag detta?' });
    const unfold = why.getByRole('button', { name: 'Varför ser jag detta?' });
    await expect(unfold).toHaveAttribute('aria-expanded', 'false');
    expect(await top(why)).toBeGreaterThan(await top(answer));
    await expectNoAxeViolations(page);
    await unfold.focus();
    await page.keyboard.press('Enter');
    await expect(unfold).toHaveAttribute('aria-expanded', 'true');
    await expect(why).toContainText(
      'Du bad Fråga AI göra det här mån 26 okt 10:00 · varje vecka. Ärendet kom från Fråga AI',
    );
    await expect(why).not.toContainText('väntar på din attest');
    await expect(main.getByText('Två fakturor väntar på din attest:')).toHaveCount(1);
    await expectNoAxeViolations(page);
  });

  test('beside Att göra’s queue the item a task left leads with Svar before Uppgifter; one whose answer is withheld has no Svar', async ({
    page,
    api,
  }) => {
    withTaskItem(api);
    await MinAi.full().mock(page);
    await open(page, `/todo?item=${WEEKLY_ITEM.id}`);
    const item = page.locator(`#card-${WEEKLY_ITEM.id}`);
    await expect(item).toBeVisible();
    const answer = item.getByRole('region', { name: 'Svar', exact: true });
    const facts = item.getByRole('region', { name: 'Uppgifter', exact: true });
    // The pane's sections are one level under the item's title, and the answer's own heading one under its section.
    const title = item.getByRole('heading', { name: WEEKLY.text, exact: true });
    const section = answer.getByRole('heading', { name: 'Svar', exact: true });
    const own = answer.getByRole('heading', { name: 'Att attestera', exact: true });
    expect(await levelOf(section)).toBe((await levelOf(title)) + 1);
    expect(await levelOf(own)).toBe((await levelOf(section)) + 1);
    await expect(answer.getByRole('listitem')).toHaveCount(2);
    await expect(answer).not.toContainText('**');
    expect(await top(facts)).toBeGreaterThan(await top(answer));
    await expectNoAxeViolations(page);
    // Withheld (D150), the server sends it with no summary: no Svar, and the rest as it was.
    api.threads = api.threads.map(t => (t.id === WEEKLY_ITEM.id ? { ...t, summary: '', messages: [] } : t));
    await open(page, `/items/${WEEKLY_ITEM.id}`);
    await expect(page.getByRole('heading', { level: 1, name: WEEKLY.text, exact: true })).toBeFocused();
    await expect(page.getByRole('main').getByRole('region', { name: 'Svar', exact: true })).toHaveCount(0);
    await expect(
      page.getByRole('main').getByRole('region', { name: 'Varför ser jag detta?' }).getByRole('button'),
    ).toHaveAttribute('aria-expanded', 'false');
    await expectNoAxeViolations(page);
  });

  test('Ta bort by keyboard takes a task away at once: a toast says so, the focus goes to the next row’s button, and with the last one gone to the list’s heading, over what an uppdrag is', async ({
    page,
    api: _,
  }) => {
    const own = MinAi.full();
    await own.mock(page);
    await open(page, '/conversations/tasks');
    await removeButton(page, `Ta bort uppdraget: ${WEEKLY.text}`).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Uppdraget är borttaget.', { exact: true })).toBeVisible();
    await expect(list(page, 'Uppdrag').getByRole('listitem')).toHaveCount(1);
    await expect(removeButton(page, `Ta bort uppdraget: ${FROM_SYSTEM.text}`)).toBeFocused();
    expect(own.removed).toEqual(['tasks/uppdrag-1']);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Enter');
    await expect(list(page, 'Uppdrag')).toHaveCount(0);
    await expect(page.getByRole('heading', { level: 2, name: 'Uppdrag', exact: true })).toBeFocused();
    await expect(card(page, 'Uppdrag')).toContainText('Inga uppdrag');
    await expect(card(page, 'Uppdrag')).toContainText(
      'Be Fråga AI göra något åt dig vid en viss tid, eller när något nytt kommer från ett system. Då står uppdraget här.',
    );
    expect(own.removed).toEqual(['tasks/uppdrag-1', 'tasks/uppdrag-2']);
    // The reminders are a list of their own, untouched.
    await expect(list(page, 'Påminnelser').getByRole('listitem')).toHaveCount(1);
    await expectNoAxeViolations(page);
    // A reminder the same way: the toast says it, and its list's heading takes the focus.
    await removeButton(page, `Ta bort påminnelsen: ${REMINDER.text}`).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Påminnelsen är borttagen.', { exact: true })).toBeVisible();
    await expect(page.getByRole('heading', { level: 2, name: 'Påminnelser', exact: true })).toBeFocused();
    expect(own.removed).toEqual(['tasks/uppdrag-1', 'tasks/uppdrag-2', 'reminders/paminnelse-1']);
  });

  test('a removal the server refuses leaves the row and the focus on its button, and says why; one already gone is read again and the focus moves on', async ({
    page,
    api: _,
  }) => {
    const own = MinAi.full();
    await own.mock(page);
    await open(page, '/conversations/tasks');
    own.refuse = { status: 503, error: 'Tjänsten svarar inte just nu. Försök igen.' };
    const first = removeButton(page, `Ta bort uppdraget: ${WEEKLY.text}`);
    await first.focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Tjänsten svarar inte just nu. Försök igen.', { exact: true })).toBeVisible();
    await expect(list(page, 'Uppdrag').getByRole('listitem')).toHaveCount(2);
    await expect(first).toBeFocused();
    expect(own.removed).toEqual([]);
    await expectNoAxeViolations(page);
    // Meanwhile it was taken away elsewhere: the server no longer has it, and the list is read again.
    own.tasks = [FROM_SYSTEM];
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Uppdraget finns inte.', { exact: true })).toBeVisible();
    await expect(list(page, 'Uppdrag').getByRole('listitem')).toHaveCount(1);
    await expect(removeButton(page, `Ta bort uppdraget: ${FROM_SYSTEM.text}`)).toBeFocused();
  });

  test('empty, Uppdrag says in plain words what a task and a reminder are and how one comes to be, and nothing writes a question', async ({
    page,
    api: _,
  }) => {
    await new MinAi().mock(page);
    await open(page, '/conversations/tasks');
    await expect(card(page, 'Uppdrag').getByRole('heading', { level: 3, name: 'Inga uppdrag' })).toBeVisible();
    await expect(card(page, 'Påminnelser').getByRole('heading', { level: 3, name: 'Inga påminnelser' })).toBeVisible();
    await expect(card(page, 'Påminnelser')).toContainText(
      'Be Fråga AI påminna dig om något vid en viss tid. Påminnelsen kommer till Att göra.',
    );
    await expect(card(page, 'Uppdrag').getByRole('button')).toHaveCount(0);
    await expect(card(page, 'Påminnelser').getByRole('button')).toHaveCount(0);
    await expect(card(page, 'Uppdrag').getByRole('link')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('personal mandates show permitted scopes, save only on explicit consent and can be revoked', async ({
    page,
    api: _,
  }) => {
    await MinAi.full().mock(page);
    const scope = {
      registrationId: '11111111-2222-3333-4444-555555555555',
      mandateRevision: 'v1',
      connector: 'desk',
      capability: 'desk.createCase',
    };
    const offers = [
      { ...scope, title: 'Felanmälan', source: 'Service', kinds: ['once', 'period', 'ongoing', 'conversation'] },
    ];
    let saved: Record<string, unknown> | undefined;
    await page.route('**/api/assistant/mandates', route => {
      if (route.request().method() === 'POST') {
        saved = route.request().postDataJSON();
        return route.fulfill({ status: 201, json: saved });
      }
      return route.fulfill({
        json: { offers, grants: saved ? [{ ...saved, id: 'grant1', createdAt: '2026-12-01T10:30:00Z' }] : [] },
      });
    });
    await page.route('**/api/assistant/mandates/grant1', route => {
      expect(route.request().method()).toBe('DELETE');
      saved = undefined;
      return route.fulfill({ status: 204 });
    });
    await open(page, '/conversations/activity');
    await expect(page.getByText('Du har inga sparade mandat.')).toBeVisible();
    await page.getByRole('combobox', { name: /Giltighet för/ }).click();
    await page.getByRole('option', { name: 'Tills jag återkallar mandatet' }).click();
    expect(saved).toBeUndefined();
    await page.getByRole('button', { name: /Ge mandat för/ }).click();
    const revoke = page.getByRole('button', { name: 'Återkalla mandat' });
    await expect(revoke).toBeVisible();
    expect(saved).toEqual({ ...scope, kind: 'ongoing' });
    await expectNoAxeViolations(page);
    await page.setViewportSize(narrow);
    expect(await reflowProblems(page)).toEqual([]);
    await revoke.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Mandatet är återkallat.')).toBeVisible();
    await expect(revoke).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Mina mandat' })).toBeFocused();
    await page.getByRole('combobox', { name: /Giltighet för/ }).click();
    await page.getByRole('option', { name: 'Vald tidsperiod' }).click();
    await expect(page.getByRole('button', { name: /Ge mandat för/ })).toBeDisabled();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
  test('Aktivitet lists what the assistant did, the newest first, one phrase each, with the work item’s title and the conversation as links, and says once that Ångra is done in the item', async ({
    page,
    api: _,
  }) => {
    await MinAi.full().mock(page);
    await open(page, '/conversations/activity');
    await expect(page.getByText('Ångra görs i ärendet.', { exact: false })).toHaveCount(1);
    const rows = list(page, 'Händelser').getByRole('listitem');
    await expect(rows).toHaveCount(2);
    await expect(rows.nth(0)).toContainText('Utförde Bevilja ledighet i Personalsystemet');
    await expect(rows.nth(0)).toContainText('i dag 08:30');
    await expect(rows.nth(0).getByRole('link', { name: 'Ledighet för Anna Ek 10–12 november' })).toHaveAttribute(
      'href',
      '/items/ledighet-anna?from=%2Fconversations%2Factivity',
    );
    await expect(rows.nth(0).getByRole('link', { name: 'Samtalet', exact: true })).toHaveAttribute(
      'href',
      '/conversations/fraga',
    );
    // No Ångra on a row: an action is taken back from its work item.
    await expect(list(page, 'Händelser').getByRole('button')).toHaveCount(0);
    await expect(rows.nth(1)).toContainText('Gjorde uppdraget');
    await expect(rows.nth(1)).toContainText('Sammanfatta veckans fakturor');
    await expect(rows.nth(1).getByRole('link')).toHaveText(['Veckans fakturor']);
    await expectNoAxeViolations(page);
  });

  test('Visa fler reads the next page and says how many rows it added, the focus staying on it; with the last page it gives the focus to the first row added; a page that fails says so and is asked again', async ({
    page,
    api: _,
  }) => {
    const own = MinAi.full();
    // It fails twice: a 5xx is asked again once by itself (D33) before the page says so.
    own.failPage = { after: 'sida-2', times: 2 };
    await own.mock(page);
    await open(page, '/conversations/activity');
    const more = page.getByRole('button', { name: 'Visa fler', exact: true });
    const rows = list(page, 'Händelser').getByRole('listitem');
    await more.focus();
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('alert').filter({ hasText: 'Tjänsten svarar inte just nu. Försök igen.' }),
    ).toBeVisible();
    await expect(rows).toHaveCount(2);
    await expect(more).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(4);
    await expect.poll(() => announcements(page)).toContain('2 händelser till visas.');
    await expect(more).toBeFocused();
    await expect(rows.nth(2)).toContainText('Kunde inte göra uppdraget');
    await expect(rows.nth(3)).toContainText('Satte en påminnelse');
    await expect(page.getByRole('alert').filter({ hasText: 'Tjänsten svarar inte' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Enter');
    await expect(rows).toHaveCount(5);
    await expect.poll(() => announcements(page)).toContain('1 händelse till visas.');
    await expect(more).toHaveCount(0);
    await expect.poll(async () => (await focused(page)).text).toContain('Sparade en anteckning');
    expect(own.pages).toEqual(['', 'sida-2', 'sida-2', 'sida-2', 'sida-3']);
    expect(ACTIVITY.flat()).toHaveLength(5);
    await expectNoAxeViolations(page);
  });

  test('empty, Aktivitet says in one plain sentence what will stand there', async ({ page, api: _ }) => {
    await new MinAi().mock(page);
    await open(page, '/conversations/activity');
    await expect(card(page, 'Händelser').getByRole('heading', { level: 3, name: 'Inget här än' })).toBeVisible();
    await expect(card(page, 'Händelser')).toContainText(
      'När Fråga AI gör något åt dig utan att du trycker, till exempel lämnar en påminnelse, står det här.',
    );
    await expect(page.getByRole('button', { name: 'Visa fler' })).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('Minne lists the notes, each with Ta bort named with its text, under the switch and what off means; Ta bort by keyboard takes one away with a toast and moves the focus on', async ({
    page,
    api: _,
  }) => {
    const own = MinAi.full();
    await own.mock(page);
    await open(page, '/conversations/memory');
    const memory = page.getByRole('switch', { name: 'Kom ihåg nya saker' });
    await expect(memory).toBeChecked();
    await expect(card(page, 'Anteckningar')).toContainText(
      'Av betyder att inget nytt sparas. Det som står här finns kvar tills du tar bort det.',
    );
    const notes = list(page, 'Anteckningar').getByRole('listitem');
    await expect(notes).toHaveText([new RegExp(NOTES[0]!.text), new RegExp(NOTES[1]!.text)]);
    await expectNoAxeViolations(page);
    await removeButton(page, `Ta bort anteckningen: ${NOTES[0]!.text}`).focus();
    await page.keyboard.press('Enter');
    await expect(notices(page).getByText('Anteckningen är borttagen.', { exact: true })).toBeVisible();
    await expect(notes).toHaveCount(1);
    await expect(removeButton(page, `Ta bort anteckningen: ${NOTES[1]!.text}`)).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 2, name: 'Anteckningar', exact: true })).toBeFocused();
    await expect(card(page, 'Anteckningar').getByRole('heading', { level: 3, name: 'Inget sparat' })).toBeVisible();
    await expect(card(page, 'Anteckningar')).toContainText(
      'Be Fråga AI komma ihåg något, så sparas det som en anteckning. Allt som Fråga AI kommer ihåg står här.',
    );
    expect(own.removed).toEqual(['notes/anteckning-1', 'notes/anteckning-2']);
    await expectNoAxeViolations(page);
  });

  test('the switch saves at once both ways and a toast says so; a failed save puts it back and says why', async ({
    page,
    api: _,
  }) => {
    const own = MinAi.full();
    await own.mock(page);
    await open(page, '/conversations/memory');
    const memory = page.getByRole('switch', { name: 'Kom ihåg nya saker' });
    await memory.focus();
    await page.keyboard.press('Space');
    await expect(notices(page).getByText('Fråga AI sparar inget nytt.', { exact: true })).toBeVisible();
    await expect(memory).not.toBeChecked();
    expect(own.saved).toEqual([false]);
    await expect(memory).toBeFocused();
    await expectNoAxeViolations(page);
    await page.keyboard.press('Space');
    await expect(notices(page).getByText('Fråga AI kommer ihåg nya saker.', { exact: true })).toBeVisible();
    await expect(memory).toBeChecked();
    expect(own.saved).toEqual([false, true]);
    own.refuse = { status: 503, error: 'Tjänsten svarar inte just nu. Försök igen.' };
    await page.keyboard.press('Space');
    await expect(notices(page).getByText('Tjänsten svarar inte just nu. Försök igen.', { exact: true })).toBeVisible();
    await expect(memory).toBeChecked();
    expect(own.saved).toEqual([false, true]);
    await expect(memory).toBeFocused();
    await expectNoAxeViolations(page);
  });
});

test.describe('Min AI at 320 px', () => {
  test.use({ viewport: narrow });

  for (const [name, href] of PAGES)
    test(`${name} reflows with its rows and buttons`, async ({ page, api: _ }) => {
      await MinAi.full().mock(page);
      await open(page, href);
      await expect(page.getByRole('heading', { level: 1, name: 'Min AI', exact: true })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });

  test('on Samtal the line under a conversation a standing task left says "Uppdrag", where a question says "om" what it went with', async ({
    page,
    api,
  }) => {
    api.threads = [...api.threads, TASK_CONVERSATION];
    await MinAi.full().mock(page);
    await open(page, '/conversations');
    const rows = list(page, 'Samtal').getByRole('listitem');
    const task = rows.filter({ has: page.getByRole('link', { name: new RegExp(`^${WEEKLY.text}`) }) });
    await expect(task).toHaveCount(1);
    await expect(task).toContainText('Uppdrag');
    await expect(task).not.toContainText(/om Uppdrag/i);
    await expect(rows.filter({ hasText: 'Vem är på plats i dag?' })).toContainText('om Rektorsmöte');
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('the item a task left reflows with its answer', async ({ page, api }) => {
    withTaskItem(api);
    await MinAi.full().mock(page);
    await open(page, `/items/${WEEKLY_ITEM.id}`);
    const answer = page.getByRole('main').getByRole('region', { name: 'Svar', exact: true });
    await expect(answer.getByRole('listitem')).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });

  test('the tab row folds the other pages under Fler, which leads to them by keyboard', async ({ page, api: _ }) => {
    await MinAi.full().mock(page);
    await open(page, '/conversations/memory');
    // The first page stands and the others are under "Fler", which names the current one when it is among them.
    await expect(tabs(page).getByRole('link', { name: 'Samtal', exact: true })).toBeVisible();
    const fler = tabs(page).getByRole('button', { name: /Minne/ });
    await fler.focus();
    await page.keyboard.press('Enter');
    const menu = page.getByRole('menu');
    await expect(menu.getByRole('menuitemradio')).toHaveText(['Uppdrag', 'Aktivitet', 'Minne']);
    await menu.getByRole('menuitemradio', { name: 'Uppdrag' }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations/tasks');
    await expect(list(page, 'Uppdrag').getByRole('listitem')).toHaveCount(2);
    expect(await reflowProblems(page)).toEqual([]);
  });
});
