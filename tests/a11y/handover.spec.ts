import type { ConsultedAnswer } from '@clew/contracts';
import {
  announcements,
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  hemLine,
  narrow,
  open,
  pagesNav,
  phone,
  reflowProblems,
  searchButton,
  test,
} from './support';
import { conversation, hrAssistant, withConsults } from './data';

type Page = import('@playwright/test').Page;
/**
 * An assistant of another system beside the conversation (the assistants profile; the product owner, 2026-11-16): the
 * transcript and the box under it are Clew's, always, and the assistant is talked to in a panel of its own with a box of
 * its own. The ways to it (a row on Ny fråga, "Andra assistenter" in the conversation's header, "Fortsätt med …" under an
 * answer Clew sent on), a question asked there going to it alone and being drawn there, the way to Clew under an answer
 * there, a system that does not answer, a question Clew holds, and Clew's own suggestion. Keyboard, focus,
 * announcements, axe and reflow, at desktop, phone and 320 px.
 */
const HR = 'kunskap:hr';
/** The panel beside the transcript that holds one assistant's exchange. */
const panel = (page: Page) => page.getByRole('complementary', { name: 'Assistent i ett annat system' });
/** The panel's own box: a plain text field, since nothing can be attached to what goes to another system. */
const sideBox = (page: Page) => page.getByRole('textbox', { name: 'Skriv till HR-assistenten i Kunskapsbanken' });
/** The transcript, Clew's: the first log on the page, before the panel's. */
const transcript = (page: Page) => page.getByRole('log').first();
/** What another system's assistant wrote in the transcript, by the name its turn carries. */
const ANSWERED = 'HR-assistenten Kunskapsbanken';
const QUESTION = 'Hur många semesterdagar har jag rätt till?';
/** A new conversation with the assistant's panel beside it, from its row on Ny fråga. */
async function openBeside(page: Page) {
  await open(page, '/conversations/new');
  await page.getByRole('link', { name: 'HR-assistenten', exact: true }).click();
  await expect(panel(page)).toBeVisible();
}
async function askBeside(page: Page, text: string) {
  await sideBox(page).fill(text);
  await sideBox(page).press('Enter');
}

test.describe('another system’s assistant beside the conversation', () => {
  test.use({ viewport: desktop });
  test('with no such assistant nothing offers one: no row on Ny fråga, no menu in the header, and the box is Clew’s with its model menu', async ({
    page,
    api,
  }) => {
    api.modelChoices = 2;
    await open(page, '/conversations/new');
    await expect(composer(page)).toBeVisible();
    await expect(page.getByRole('button', { name: /^Till: / })).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Fråga någon annan' })).toHaveCount(0);
    // With two models to choose from, the menu is Clew's box's (one alone offers no choice).
    await page.getByRole('button', { name: 'Modell: Kapabel' }).click();
    await expect(page.getByRole('group', { name: 'Modell' }).getByRole('menuitemradio')).toHaveCount(2);
    await page.keyboard.press('Escape');
    await composer(page).fill('Vad har jag i kalendern i morgon?');
    await composer(page).press('Enter');
    await expect(page.getByRole('article', { name: 'Assistenten', exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^Andra assistenter/ })).toHaveCount(0);
  });
  test('Ny fråga’s box has no recipient menu; an assistant’s row opens a conversation with its panel, whose field has the focus and a name', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await open(page, '/conversations/new');
    await expect(page.getByRole('button', { name: /^Till: / })).toHaveCount(0);
    await page.getByRole('link', { name: 'HR-assistenten', exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/conversations\/new\?assistant=kunskap%3Ahr$/);
    await expect(panel(page).getByRole('heading', { name: 'HR-assistenten', exact: true })).toBeVisible();
    await expect(panel(page).getByText('Svarar på frågor om anställning och ledighet.')).toBeVisible();
    await expect(
      panel(page).getByText('Det du skriver här skickas till Kunskapsbanken. Inget annat ur samtalet följer med.'),
    ).toBeVisible();
    await expect(sideBox(page)).toBeFocused();
    // Nothing was sent by opening it, and the box under the transcript is still Clew's.
    expect(api.asked).toHaveLength(0);
    await expect(composer(page)).toBeVisible();
    await expect(page.getByText('Samtal med assistenten', { exact: true })).toBeVisible();
    await expectNoAxeViolations(page);
  });
  test('a question asked in the panel goes to the assistant alone and is drawn there; the transcript says once that the exchange exists', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    // Nothing of the conversation went with the question, and it is marked as asked at the side.
    expect(api.asked.at(-1)).toEqual({ text: QUESTION, assistant: HR, side: true });
    await expect(page).toHaveURL(/\/conversations\/overlamnad\?assistant=kunskap%3Ahr$/);
    await expect(panel(page).getByRole('link', { name: 'Semesterregler' })).toHaveAttribute(
      'href',
      'https://intra.example/semester',
    );
    await expect(panel(page).getByText('Kollektivavtalet', { exact: true })).toBeVisible();
    await expect(panel(page).getByRole('link', { name: 'Öppna i Kunskapsbanken' })).toHaveAttribute(
      'href',
      'https://kunskap.example/samtal/1',
    );
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('HR-assistenten har svarat i sidofältet.'));
    // The transcript is Clew's: neither the question nor the answer is drawn in it, and one line says where to look.
    await expect(transcript(page).getByText(QUESTION, { exact: true })).toHaveCount(0);
    await expect(transcript(page).getByText('25 semesterdagar')).toHaveCount(0);
    await expect(transcript(page).getByText('Du frågade HR-assistenten i sidofältet', { exact: true })).toHaveCount(1);
    await expectNoAxeViolations(page);
    // The follow-up continues the same conversation, and the line is not said twice.
    await askBeside(page, 'Och om jag är över 40?');
    await expect(panel(page).getByText('Det är svar 2 i det här samtalet.')).toBeVisible();
    expect(api.asked.at(-1)).toEqual({
      text: 'Och om jag är över 40?',
      conversationId: 'overlamnad',
      assistant: HR,
      side: true,
    });
    await expect(transcript(page).getByText('Du frågade HR-assistenten i sidofältet', { exact: true })).toHaveCount(1);
  });
  // WD-L5: the panel's question is a turn like the box's: it can be stopped, and it never pulls the person back.
  for (const [layout, viewport] of [
    ['desktop', desktop],
    ['320 px', narrow],
  ] as const)
    test(`at ${layout} a question in the panel can be stopped: Stoppa stands in for send, the question goes back in the panel’s box with the focus, and it is said`, async ({
      page,
      api,
    }) => {
      await page.setViewportSize(viewport);
      api.handoverAssistants = [hrAssistant];
      // At 320 px the exchange takes the column instead of standing beside the transcript.
      await open(page, '/conversations/new');
      await page.getByRole('link', { name: 'HR-assistenten', exact: true }).click();
      await expect(sideBox(page)).toBeFocused();
      const release = api.holdAnswer();
      await askBeside(page, QUESTION);
      const stop = page.getByRole('button', { name: 'Stoppa' });
      await expect(stop).toBeEnabled();
      // The box stays open while the assistant answers, and Enter waits for the answer.
      await expect(sideBox(page)).toBeFocused();
      await sideBox(page).fill('Och om jag är över 40?');
      await sideBox(page).press('Enter');
      await expect(sideBox(page)).toHaveText('Och om jag är över 40?');
      expect(api.asked).toHaveLength(1);
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      await sideBox(page).fill('');
      await stop.focus();
      await page.keyboard.press('Enter');
      await expect(sideBox(page)).toHaveText(QUESTION);
      await expect(sideBox(page)).toBeFocused();
      await expect(page.getByRole('button', { name: 'Stoppa' })).toHaveCount(0);
      await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Frågan avbröts'));
      // The answer that comes after is not drawn, and the page stays the conversation not asked yet.
      release();
      await page.waitForTimeout(500);
      await expect(page.getByText('25 semesterdagar')).toHaveCount(0);
      await expect(page).toHaveURL(/\/conversations\/new/);
    });
  test('a question in the panel left for another page is let go of: its answer does not pull the person back', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    const release = api.holdAnswer();
    await askBeside(page, QUESTION);
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeVisible();
    await pagesNav(page)
      .getByRole('link', { name: /^Att göra/ })
      .click();
    await expect(page).toHaveURL(/\/todo/);
    release();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/todo/);
    await expect(panel(page)).toHaveCount(0);
  });
  test('while the panel’s question starts the conversation Clew’s box does not send: it says why, keeps what is typed, and once the answer is in both are one conversation', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    const release = api.holdAnswer();
    await askBeside(page, QUESTION);
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeVisible();
    await composer(page).fill('Vem är på plats?');
    await composer(page).press('Enter');
    const why =
      'Frågan i sidofältet startar samtalet. Skicka din fråga när den har fått svar, så hamnar båda i samma samtal.';
    // Said under the box; the second of the two is its announcement.
    await expect(page.getByText(why).first()).toBeVisible();
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining(why));
    await expect(composer(page)).toHaveText('Vem är på plats?');
    // The box's send button rests too; the panel's is Stoppa.
    const send = page.getByRole('button', { name: 'Skicka', exact: true });
    await expect(send).toHaveCount(1);
    await expect(send).toBeDisabled();
    expect(api.asked).toHaveLength(1);
    await expectNoAxeViolations(page);
    release();
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    await expect(page).toHaveURL(/\/conversations\/overlamnad\?assistant=kunskap%3Ahr$/);
    await expect(page.getByText(why)).toHaveCount(0);
    await composer(page).press('Enter');
    await expect(transcript(page).getByText('Vem är på plats?', { exact: true })).toBeVisible();
    expect(api.asked.at(-1)).toMatchObject({ text: 'Vem är på plats?', conversationId: 'overlamnad' });
  });
  test('a question in the panel is let go of when the panel goes, by Back or for Hem: its answer does not pull the person to it and is not said', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    // The question's request is let go of by the page: aborted, as Stoppa aborts it.
    let aborted = 0;
    page.on('requestfailed', r => {
      if (new URL(r.url()).pathname === '/api/conversation/stream') aborted++;
    });
    await openBeside(page);
    let release = api.holdAnswer();
    await askBeside(page, QUESTION);
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeVisible();
    // Back: the address no longer names the assistant, though it is still the conversation not asked yet.
    await page.goBack();
    await expect(panel(page)).toHaveCount(0);
    await expect.poll(() => aborted).toBe(1);
    release();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/conversations\/new$/);
    // Hem, which shows no panel, though the conversation's column is Hem's too.
    await page.goForward();
    await expect(panel(page)).toBeVisible();
    release = api.holdAnswer();
    await askBeside(page, QUESTION);
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeVisible();
    await pagesNav(page).getByRole('link', { name: 'Start', exact: true }).click();
    await expect(page).toHaveURL(/\/$/);
    await expect.poll(() => aborted).toBe(2);
    release();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL(/\/$/);
    expect(await announcements(page)).not.toContainEqual(expect.stringContaining('har svarat i sidofältet'));
  });
  test('a question in the panel whose person opened another conversation meanwhile is not drawn or said in that one', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.threads = [
      ...api.threads,
      { ...conversation([], 'Vem har jour i helgen?', 'samtal-a').thread, title: 'Vem har jour i helgen?' },
    ];
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    await expect(page).toHaveURL(/\/conversations\/overlamnad\?assistant=kunskap%3Ahr$/);
    const release = api.holdAnswer();
    await askBeside(page, 'Och om jag är över 40?');
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeVisible();
    await searchButton(page).click();
    await page.getByRole('combobox', { name: 'Sök i samtal och ärenden' }).fill('jour');
    await page.getByRole('option', { name: /Vem har jour i helgen/ }).click();
    await expect(page).toHaveURL('/conversations/samtal-a');
    await expect(transcript(page)).toContainText('Tio personer är på plats i dag.');
    const before = (await announcements(page)).length;
    release();
    await page.waitForTimeout(500);
    await expect(page).toHaveURL('/conversations/samtal-a');
    await expect(page.getByText('Det är svar 2 i det här samtalet.')).toHaveCount(0);
    await expect(panel(page)).toHaveCount(0);
    expect((await announcements(page)).slice(before)).not.toContainEqual(
      expect.stringContaining('har svarat i sidofältet'),
    );
  });
  test('Esc in the panel closes it: the conversation stays, the address lets go of the assistant, and Clew’s box has the focus', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    await sideBox(page).press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(page).toHaveURL(/\/conversations\/overlamnad$/);
    await expect(composer(page)).toBeFocused();
    // "Visa" on the transcript's line is the way back to it.
    await transcript(page).getByRole('link', { name: 'Visa' }).click();
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    await panel(page).getByRole('button', { name: 'Stäng' }).click();
    await expect(panel(page)).toHaveCount(0);
  });
  test('"Andra assistenter" in a conversation’s header lists the ones the person may ask, and choosing by keyboard opens the panel', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await open(page, '/conversations/new');
    await composer(page).fill('Vad har jag i kalendern i morgon?');
    await composer(page).press('Enter');
    await expect(page.getByRole('article', { name: 'Assistenten', exact: true })).toBeVisible();
    await page.getByRole('button', { name: 'Andra assistenter', exact: true }).focus();
    await page.keyboard.press('Enter');
    const row = page.getByRole('menuitemradio', { name: /HR-assistenten/ });
    await expect(page.getByRole('group', { name: 'Du kan fråga', exact: true })).toBeVisible();
    await expect(row).toContainText('Kunskapsbanken');
    await row.focus();
    await page.keyboard.press('Enter');
    await expect(panel(page).getByRole('heading', { name: 'HR-assistenten', exact: true })).toBeVisible();
    await expect(sideBox(page)).toBeFocused();
    await expectNoAxeViolations(page);
  });
  test('a system that does not answer is said in Clew’s words in the panel, not in the assistant’s name', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.handoverFails = true;
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('Kunskapsbanken svarar inte just nu.')).toBeVisible();
    await expect(panel(page).getByRole('log').getByRole('link')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
  test('while the panel’s question is answered it stands in the panel’s log, the log is busy, and the question can be stopped from the box', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    const release = api.holdAnswer();
    await askBeside(page, QUESTION);
    const log = panel(page).getByRole('log');
    await expect(log.getByText(QUESTION, { exact: true })).toBeVisible();
    await expect(log).toHaveAttribute('aria-busy', 'true');
    await expect(sideBox(page)).toBeEnabled();
    await expect(panel(page).getByRole('button', { name: 'Stoppa' })).toBeEnabled();
    release();
    await expect(log.getByText('25 semesterdagar')).toBeVisible();
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(log.getByText(QUESTION, { exact: true })).toHaveCount(1);
    await expect(sideBox(page)).toBeEnabled();
  });
  test('a question the panel cannot send comes back into its box, and the box says why', async ({ page, api }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    await page.route('**/api/conversation/stream', route =>
      route.fulfill({ status: 503, json: { error: 'Något gick fel. Försök igen.' } }),
    );
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('Något gick fel. Försök igen.')).toBeVisible();
    await expect(sideBox(page)).toHaveText(QUESTION);
    await expect(panel(page).getByRole('log')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });
  test('nothing goes from the panel to Clew: no button under an answer puts a question to Clew, and Clew’s box is where Clew is asked', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    // Clew was not asked, and the panel offers no way to ask it.
    expect(api.asked).toHaveLength(1);
    await expect(panel(page).getByRole('button', { name: /Fråga assistenten/ })).toHaveCount(0);
    // The panel's box is one row, with what leaves Clew said once at the panel's head.
    await expect(
      panel(page).getByText('Det du skriver här skickas till Kunskapsbanken. Inget annat ur samtalet följer med.'),
    ).toBeVisible();
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    await expect.poll(() => api.asked.at(-1)).toMatchObject({ text: QUESTION, conversationId: 'overlamnad' });
    expect(api.asked.at(-1)).not.toHaveProperty('assistant');
    await expectNoAxeViolations(page);
  });
  test('Clew’s own assistant suggests an assistant and asks first: yes sends the question as written, it stands once marked as sent on, and the box stays Clew’s', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.routes = /semesterdagar/;
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    // Nothing has gone anywhere: the question stands, and Clew asks where it should go (board SamtalEneoFraga).
    const yes = page.getByRole('button', { name: 'Skicka till HR-assistenten', exact: true });
    await expect(yes).toBeFocused();
    await expect(page.getByText(/kan svara på det här\. Vill du att jag skickar frågan dit\?/)).toBeVisible();
    await expect(page.getByRole('log').getByText('Svarar på frågor om anställning och ledighet.')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Svara själv', exact: true })).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContainEqual(
        expect.stringContaining('HR-assistenten i Kunskapsbanken kan svara på det här. Välj i samtalet.'),
      );
    await expect(page.getByRole('button', { name: 'Stoppa' })).toHaveCount(0);
    expect(api.asked).toHaveLength(1);
    await expectNoAxeViolations(page);
    await page.keyboard.press('Enter');
    const answer = page.getByRole('article', { name: ANSWERED, exact: true });
    await expect(answer.getByText('25 semesterdagar')).toBeVisible();
    // The same words, now with the assistant named and that Clew suggested it.
    expect(api.asked.at(-1)).toEqual({ text: QUESTION, chips: [], assistant: HR, suggested: true });
    // The question is on the page once (D126 item 6): the same message says it was sent on, and the suggestion is one
    // line under it.
    const log = transcript(page);
    await expect(log.getByText(QUESTION, { exact: true })).toHaveCount(1);
    await expect(log.getByText('Skickad vidare till HR-assistenten i Kunskapsbanken')).toHaveCount(1);
    await expect(
      log.getByText('Assistenten föreslog HR-assistenten i Kunskapsbanken · du valde att fråga den', { exact: true }),
    ).toHaveCount(1);
    await expect(page.getByRole('button', { name: 'Skicka till HR-assistenten', exact: true })).toHaveCount(0);
    // The answer is the assistant's, with its sources; no model wrote it and Clew offers nothing of its own under it.
    await expect(answer.getByRole('link', { name: 'Semesterregler' })).toBeVisible();
    await expect(answer.getByText(/Svar från/)).toHaveCount(0);
    await expect(answer.getByRole('button', { name: 'Lägg under Behöver dig' })).toHaveCount(0);
    // Nothing sticks: the box under the transcript is Clew's and has the focus, and nothing opened by itself.
    await expect(composer(page)).toBeFocused();
    await expect(page.getByRole('button', { name: /^Till: / })).toHaveCount(0);
    await expect(page.getByText('Samtal med assistenten', { exact: true })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expectNoAxeViolations(page);
    // The way on with the assistant is under its answer: its exchange beside the transcript, with what Clew sent on.
    await answer.getByRole('link', { name: 'Fortsätt med HR-assistenten' }).click();
    await expect(sideBox(page)).toBeFocused();
    await expect(panel(page).getByText(QUESTION, { exact: true })).toBeVisible();
    await expect(panel(page).getByText('Från samtalet med assistenten')).toBeVisible();
    await askBeside(page, 'Och om jag är över 40?');
    await expect(panel(page).getByText('Det är svar 2 i det här samtalet.')).toBeVisible();
    await expect(answer.getByText('1 fråga i sidofältet')).toBeVisible();
    await expect(log.getByText('Och om jag är över 40?', { exact: true })).toHaveCount(0);
    // A question to Clew is typed under the transcript and goes to Clew.
    await composer(page).fill('Vad har jag i kalendern i morgon?');
    await composer(page).press('Enter');
    await expect.poll(() => api.asked.at(-1)).toMatchObject({ text: 'Vad har jag i kalendern i morgon?' });
    expect(api.asked.at(-1)).not.toHaveProperty('assistant');
    await expectNoAxeViolations(page);
  });
  test('no to the suggestion: Clew answers the same question, and is not asked to hand it over again', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.routes = /semesterdagar/;
    await open(page, '/conversations/new');
    await composer(page).fill('Hur många semesterdagar har jag?');
    await composer(page).press('Enter');
    await page.getByRole('button', { name: 'Svara själv', exact: true }).click();
    await expect(page.getByText(/Du har 18 semesterdagar/)).toBeVisible();
    expect(api.asked.at(-1)).toEqual({ text: 'Hur många semesterdagar har jag?', chips: [], own: true });
    await expect(page.getByRole('button', { name: 'Skicka till HR-assistenten', exact: true })).toHaveCount(0);
    await expect(composer(page)).toBeFocused();
  });
  test('a question in the panel that names the person’s staff is held: Clew answers by default, and sending it anyway is the person’s own choice', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.holds = /Anna/;
    await openBeside(page);
    await askBeside(page, 'Hur länge har Anna varit sjukskriven?');
    // Not sent: the safe choice has the focus, and the other one names where the question would go.
    const stay = panel(page).getByRole('button', { name: 'Låt assistenten svara', exact: true });
    await expect(stay).toBeFocused();
    await expect(panel(page).getByText('Inte skickad')).toBeVisible();
    await expect(panel(page).getByText(/Frågan ser ut att gälla din personal\./)).toBeVisible();
    await expect(
      panel(page).getByRole('button', { name: 'Skicka till HR-assistenten ändå', exact: true }),
    ).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('Frågan är inte skickad. Välj i sidofältet.'));
    await expectNoAxeViolations(page);
    // Enter on the focused button: Clew answers, and nothing named the assistant in what was sent.
    await page.keyboard.press('Enter');
    await expect
      .poll(() => api.asked.at(-1))
      .toEqual({ text: 'Hur länge har Anna varit sjukskriven?', chips: [], own: true });
    await expect(panel(page).getByRole('button', { name: 'Skicka till HR-assistenten ändå', exact: true })).toHaveCount(
      0,
    );
  });
  test('sending a held question anyway says so in what is sent', async ({ page, api }) => {
    api.handoverAssistants = [hrAssistant];
    api.holds = /Anna/;
    await openBeside(page);
    await askBeside(page, 'Vad säger rutinen om Anna?');
    await panel(page).getByRole('button', { name: 'Skicka till HR-assistenten ändå', exact: true }).click();
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    expect(api.asked.at(-1)).toEqual({
      text: 'Vad säger rutinen om Anna?',
      assistant: HR,
      side: true,
      confirmed: true,
    });
  });
  test('a conversation opened again is with Clew, and the assistant’s exchange is one press away', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    await openBeside(page);
    await askBeside(page, QUESTION);
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
    await page.goto('/conversations/overlamnad');
    await expect(page.getByText('Samtal med assistenten', { exact: true })).toBeVisible();
    await expect(panel(page)).toHaveCount(0);
    await expect(composer(page)).toBeVisible();
    await page.getByRole('button', { name: /^Andra assistenter/ }).click();
    await expect(page.getByRole('group', { name: 'I det här samtalet', exact: true })).toBeVisible();
    await page.getByRole('menuitemradio', { name: /HR-assistenten/ }).click();
    await expect(panel(page).getByText('25 semesterdagar')).toBeVisible();
  });
  for (const [layout, viewport] of [
    ['phone', phone],
    ['320 px', narrow],
  ] as const)
    test(`at ${layout} the assistant’s exchange takes the column until it is closed, and reflows without a sideways scroll`, async ({
      page,
      api,
    }) => {
      api.handoverAssistants = [hrAssistant];
      await page.setViewportSize(viewport);
      await open(page, '/conversations/new');
      await page.getByRole('link', { name: 'HR-assistenten', exact: true }).click();
      await expect(sideBox(page)).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await askBeside(page, QUESTION);
      await expect(page.getByText('25 semesterdagar')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
      await page.getByRole('button', { name: 'Stäng' }).click();
      await expect(composer(page)).toBeVisible();
      await expect(page.getByText('Du frågade HR-assistenten i sidofältet', { exact: true })).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
    });
  test('at 320 px the question sent on, the line in the suggestion’s place and the answer reflow without a sideways scroll', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.routes = /semesterdagar/;
    await page.setViewportSize(narrow);
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    await page.getByRole('button', { name: 'Skicka till HR-assistenten', exact: true }).click();
    await expect(
      page.getByRole('article', { name: ANSWERED, exact: true }).getByText('25 semesterdagar'),
    ).toBeVisible();
    await expect(page.getByText(/^Assistenten föreslog HR-assistenten i Kunskapsbanken/)).toBeVisible();
    await expect(page.getByText('Fortsätt med HR-assistenten')).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});

/**
 * Clew's assistant consulting another system's assistant in the middle of its own turn, where an administrator has let
 * it do so without asking first (D177 item 9, D176 item 3). The person's question goes there as written; the answer
 * stands as that assistant's own, unchanged, with its sources and the way on to its panel, under one line saying Clew's
 * assistant sent it; Clew's own words, if any, come under it. The question stays the person's question to Clew.
 */
const CONSULTED: ConsultedAnswer = {
  assistant: HR,
  name: 'HR-assistenten',
  source: 'Kunskapsbanken',
  body: 'Enligt kollektivavtalet har du **25 semesterdagar** per år.',
  link: 'https://kunskap.example/samtal/1',
  cites: [{ label: 'Semesterregler', link: 'https://intra.example/semester' }, { label: 'Kollektivavtalet' }],
};
/** The same assistant when its system did not answer: Clew's words for that, never the assistant's. */
const NOT_ANSWERED: ConsultedAnswer = {
  assistant: HR,
  name: 'HR-assistenten',
  source: 'Kunskapsbanken',
  body: 'Kunskapsbanken svarar inte just nu.',
  failed: true,
};
/** What Clew's own assistant adds under the consulted answer. */
const ADDED = 'Vill du att jag lägger in ledigheten i kalendern?';
const CONSULTED_LINE = 'Assistenten ställde din fråga till HR-assistenten i Kunskapsbanken';
/** Clew's own answer, by the name its message carries. */
const clewAnswer = (page: Page) => page.getByRole('article', { name: 'Assistenten', exact: true });
const theirAnswer = (page: Page) => page.getByRole('article', { name: ANSWERED, exact: true });
/** Where an element stands from the top of the page: the transcript reads from the top down. */
const top = async (locator: import('@playwright/test').Locator) => (await locator.boundingBox())!.y;

/**
 * A turn streamed by hand (D36): the page's question to `/api/conversation/stream` is answered by a stream the test
 * writes one event at a time, so what the transcript draws between two events can be read. Playwright fulfils a route in
 * one piece, so the page's own `fetch` answers this one request before it reaches the network; every other request goes
 * to the suite's mock as before. What the page sent is kept for the test.
 */
async function streamByHand(page: Page) {
  await page.addInitScript(() => {
    const network = window.fetch.bind(window);
    const encoder = new TextEncoder();
    const turn = { asked: [] as unknown[], push: (_data: string) => {}, end: () => {} };
    Object.assign(window, { handTurn: turn });
    window.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), window.location.origin);
      if (url.pathname !== '/api/conversation/stream') return network(input, init);
      turn.asked.push(JSON.parse(String(init?.body)));
      const body = new ReadableStream<Uint8Array>({
        start(controller) {
          turn.push = data => controller.enqueue(encoder.encode(`data: ${data}\n\n`));
          // The page may have let go of the stream once `done` came: closing it then is nothing to do.
          turn.end = () => {
            try {
              controller.close();
            } catch {
              /* already ended */
            }
          };
          init?.signal?.addEventListener('abort', () => controller.error(new DOMException('Avbruten', 'AbortError')));
        },
      });
      return new Response(body, { status: 200, headers: { 'Content-Type': 'text/event-stream' } });
    }) as typeof fetch;
  });
  type Hand = { handTurn: { asked: unknown[]; push: (data: string) => void; end: () => void } };
  return {
    // An event is written once the page has asked: before that there is no stream to write it to.
    send: async (event: object) => {
      await page.waitForFunction(() => (window as unknown as Hand).handTurn.asked.length > 0);
      await page.evaluate(data => (window as unknown as Hand).handTurn.push(data), JSON.stringify(event));
    },
    end: () => page.evaluate(() => (window as unknown as Hand).handTurn.end()),
    asked: () => page.evaluate(() => (window as unknown as Hand).handTurn.asked),
  };
}

test.describe('Clew’s assistant consulting another system’s assistant without asking first (D177 item 9)', () => {
  test.use({ viewport: desktop });
  test('the step runs, the other assistant’s answer grows and settles in its own place under a line saying Clew’s assistant sent it, Clew’s words come under it, and each is spoken once', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    const hand = await streamByHand(page);
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    const log = transcript(page);
    await expect(log).toHaveAttribute('aria-busy', 'true');
    // Clew's own message holds the answer's place from the start; it is the same element once written.
    await expect(clewAnswer(page)).toBeVisible();
    await clewAnswer(page).evaluate(el => el.setAttribute('data-on-its-way', 'clew'));
    const asked = {
      id: 'fragar-0',
      capability: 'clew.handover',
      title: 'Frågar HR-assistenten',
      source: 'Kunskapsbanken',
    };
    await hand.send({ type: 'step', step: { ...asked, status: 'running' } });
    await expect(clewAnswer(page).getByText('Frågar HR-assistenten')).toBeVisible();
    const who = { id: HR, name: 'HR-assistenten', source: 'Kunskapsbanken' };
    await hand.send({ type: 'consult', assistant: who, delta: '' });
    // The other assistant's place, and over it whose doing it was: the person was not asked, Clew's assistant sent it.
    await expect(theirAnswer(page)).toBeVisible();
    await expect(log.getByText(CONSULTED_LINE, { exact: true })).toBeVisible();
    await theirAnswer(page).evaluate(el => el.setAttribute('data-on-its-way', 'theirs'));
    // The person hears that their words are on their way there, once.
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('Frågar HR-assistenten i Kunskapsbanken …'));
    await hand.send({ type: 'consult', assistant: who, delta: 'Enligt kollektivavtalet har du ' });
    await expect(theirAnswer(page)).toContainText('Enligt kollektivavtalet har du');
    await hand.send({ type: 'consult', assistant: who, delta: '**25 semesterdagar** per år.' });
    await expect(theirAnswer(page)).toContainText('25 semesterdagar per år.');
    // Kept as it is written: its sources and the way to the same conversation in its own system come with it.
    await hand.send({ type: 'consulted', answer: CONSULTED });
    await hand.send({ type: 'step', step: { ...asked, status: 'complete', ms: 1200 } });
    await expect(theirAnswer(page).getByRole('link', { name: 'Semesterregler' })).toHaveAttribute(
      'href',
      'https://intra.example/semester',
    );
    await expect(theirAnswer(page).getByRole('link', { name: 'Fortsätt samtalet i Kunskapsbanken' })).toBeVisible();
    await hand.send({ type: 'text', delta: 'Vill du att jag lägger ' });
    await hand.send({ type: 'text', delta: 'in ledigheten i kalendern?' });
    await expect(clewAnswer(page)).toContainText(ADDED);
    await expect(log).toHaveAttribute('aria-busy', 'true');
    await expectNoAxeViolations(page);
    // The turn is written: the answers on their way are the written ones, in the same places.
    const written = withConsults(conversation(api.threads, QUESTION), [CONSULTED], ADDED);
    api.threads = [...api.threads, written.thread];
    await hand.send({ type: 'done', response: written });
    await hand.end();
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(page).toHaveURL('/conversations/konversation');
    await expect(theirAnswer(page)).toHaveAttribute('data-on-its-way', 'theirs');
    await expect(clewAnswer(page)).toHaveAttribute('data-on-its-way', 'clew');
    // Each answer, the question and the line stand once (D36, 4.1.3).
    await expect(log.getByText(QUESTION, { exact: true })).toHaveCount(1);
    await expect(log.getByText(CONSULTED_LINE, { exact: true })).toHaveCount(1);
    await expect(log.getByText(/25 semesterdagar per år/)).toHaveCount(1);
    await expect(log.getByText(ADDED)).toHaveCount(1);
    expect(
      (await announcements(page)).filter(a => a.includes('Frågar HR-assistenten i Kunskapsbanken …')),
    ).toHaveLength(1);
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringMatching(/25 semesterdagar per år[\s\S]*Vill du att jag lägger in ledigheten/));
    // From the top: the line, the other assistant's answer, Clew's words.
    const line = log.getByText(CONSULTED_LINE, { exact: true });
    expect(await top(line)).toBeLessThan(await top(theirAnswer(page)));
    expect(await top(theirAnswer(page))).toBeLessThan(await top(clewAnswer(page).getByText(ADDED)));
    // The answer is the other assistant's own: unchanged, with its sources, no model under it and the way on to it.
    await expect(theirAnswer(page).getByText('Kollektivavtalet', { exact: true })).toBeVisible();
    await expect(theirAnswer(page).getByText(/Svar från/)).toHaveCount(0);
    await expect(theirAnswer(page).getByRole('link', { name: 'Fortsätt med HR-assistenten' })).toHaveAttribute(
      'href',
      '/conversations/konversation?assistant=kunskap%3Ahr',
    );
    // The question is the person's question to Clew: nothing says the person sent it anywhere or talks to anyone else.
    await expect(log.getByText(/^Skicka(t|d vidare) till/)).toHaveCount(0);
    await expect(log.getByText(/^Du pratar med/)).toHaveCount(0);
    await expect(page.getByText('Samtal med assistenten', { exact: true })).toBeVisible();
    // What the page sent: the person's words to Clew, as written, naming no assistant.
    expect(await hand.asked()).toEqual([expect.objectContaining({ text: QUESTION, chips: [] })]);
    expect((await hand.asked())[0]).not.toHaveProperty('assistant');
    await expect(composer(page)).toBeFocused();
    await expectNoAxeViolations(page);
  });
  test('read again from what was kept, the conversation draws the same, and "Fortsätt med …" opens the assistant’s exchange with the question Clew sent', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.consults = { answers: [CONSULTED], own: ADDED };
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    const log = transcript(page);
    await expect(clewAnswer(page)).toContainText(ADDED);
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(page).toHaveURL('/conversations/konversation');
    const answered = await log.ariaSnapshot();
    await page.goto('/conversations/konversation');
    await expect(clewAnswer(page)).toContainText(ADDED);
    expect(await transcript(page).ariaSnapshot()).toBe(answered);
    await expect(transcript(page).getByText(CONSULTED_LINE, { exact: true })).toHaveCount(1);
    await expectNoAxeViolations(page);
    // The assistant's panel holds its exchange: the question Clew sent from the conversation, and its answer.
    await theirAnswer(page).getByRole('link', { name: 'Fortsätt med HR-assistenten' }).click();
    await expect(sideBox(page)).toBeFocused();
    await expect(panel(page).getByText(QUESTION, { exact: true })).toBeVisible();
    await expect(panel(page).getByText('Från samtalet med assistenten')).toBeVisible();
    await expect(panel(page).getByText(/25 semesterdagar per år/)).toBeVisible();
    await expect(panel(page).getByRole('link', { name: 'Öppna i Kunskapsbanken' })).toBeVisible();
    // Clew's own words are Clew's: not in the other assistant's panel.
    await expect(panel(page).getByText(ADDED)).toHaveCount(0);
    await expect(theirAnswer(page).getByRole('link', { name: 'Fortsätt med HR-assistenten' })).toHaveCount(0);
    await expectNoAxeViolations(page);
    // The conversation's assistants: this one has an exchange in it.
    await page.goto('/conversations/konversation');
    await page.getByRole('button', { name: /^Andra assistenter/ }).click();
    await expect(page.getByRole('group', { name: 'I det här samtalet', exact: true })).toBeVisible();
  });
  test('an assistant that did not answer is said in Clew’s words under Clew’s line for it, with no line saying the question reached it and nothing in its name', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.consults = { answers: [NOT_ANSWERED], own: 'Semesterreglerna finns på intranätet under Anställning.' };
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    const log = transcript(page);
    const notAnswered = log.getByRole('article', { name: /^Clew\s·\sHR-assistenten svarade inte$/ });
    await expect(notAnswered).toContainText('Kunskapsbanken svarar inte just nu.');
    await expect(clewAnswer(page)).toContainText('Semesterreglerna finns på intranätet under Anställning.');
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(theirAnswer(page)).toHaveCount(0);
    await expect(log.getByText(CONSULTED_LINE, { exact: true })).toHaveCount(0);
    await expect(notAnswered.getByRole('link')).toHaveCount(0);
    await expect(log.getByRole('link', { name: /^Fortsätt med/ })).toHaveCount(0);
    expect(await top(notAnswered)).toBeLessThan(await top(clewAnswer(page)));
    await expectNoAxeViolations(page);
    // Read again, the same.
    await page.goto('/conversations/konversation');
    await expect(transcript(page).getByRole('article', { name: /svarade inte$/ })).toContainText(
      'Kunskapsbanken svarar inte just nu.',
    );
    await expect(theirAnswer(page)).toHaveCount(0);
  });
  test('Clew’s assistant adding nothing of its own draws no message of its own, on its way or read again', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.consults = { answers: [CONSULTED], own: '' };
    await open(page, '/conversations/new');
    await composer(page).fill(QUESTION);
    await composer(page).press('Enter');
    const log = transcript(page);
    await expect(theirAnswer(page)).toContainText('25 semesterdagar per år.');
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(page).toHaveURL('/conversations/konversation');
    // The question and the other assistant's answer, and no empty message of Clew's.
    await expect(clewAnswer(page)).toHaveCount(0);
    await expect(log.getByRole('article')).toHaveCount(2);
    await expect(log.getByText(CONSULTED_LINE, { exact: true })).toHaveCount(1);
    await expect(composer(page)).toBeFocused();
    await expectNoAxeViolations(page);
    await page.goto('/conversations/konversation');
    await expect(theirAnswer(page)).toContainText('25 semesterdagar per år.');
    await expect(clewAnswer(page)).toHaveCount(0);
    await expect(transcript(page).getByRole('article')).toHaveCount(2);
  });
  test('under Hem’s line the consulted answer stands as the other assistant’s own above Clew’s words', async ({
    page,
    api,
  }) => {
    api.handoverAssistants = [hrAssistant];
    api.consults = { answers: [CONSULTED], own: ADDED };
    await open(page, '/');
    await hemLine(page).fill(QUESTION);
    await hemLine(page).press('Enter');
    const card = page.getByRole('main').getByRole('region', { name: QUESTION, exact: true });
    const log = card.getByRole('log');
    await expect(log).toContainText(ADDED);
    await expect(log).not.toHaveAttribute('aria-busy', 'true');
    await expect(log.getByText(CONSULTED_LINE, { exact: true })).toHaveCount(1);
    await expect(theirAnswer(page)).toContainText('25 semesterdagar per år.');
    await expect(theirAnswer(page).getByRole('link', { name: 'Semesterregler' })).toBeVisible();
    // The way on to its panel is on the conversation's page, which "Öppna i Min AI" leads to.
    await expect(theirAnswer(page).getByRole('link', { name: /^Fortsätt med/ })).toHaveCount(0);
    expect(await top(theirAnswer(page))).toBeLessThan(await top(log.getByText(ADDED)));
    await expect(page).toHaveURL('/');
    await expectNoAxeViolations(page);
  });
  for (const [layout, viewport] of [
    ['phone', phone],
    ['320 px', narrow],
  ] as const)
    test(`at ${layout} the line, the consulted answer with its sources and Clew’s words reflow without a sideways scroll`, async ({
      page,
      api,
    }) => {
      await page.setViewportSize(viewport);
      api.handoverAssistants = [hrAssistant];
      api.consults = { answers: [CONSULTED], own: ADDED };
      await open(page, '/conversations/new');
      await composer(page).fill(QUESTION);
      await composer(page).press('Enter');
      await expect(clewAnswer(page)).toContainText(ADDED);
      await expect(transcript(page)).not.toHaveAttribute('aria-busy', 'true');
      await expect(page.getByText(CONSULTED_LINE, { exact: true })).toBeVisible();
      await expect(page.getByText('Fortsätt med HR-assistenten')).toBeVisible();
      expect(await reflowProblems(page)).toEqual([]);
      await expectNoAxeViolations(page);
    });
});
