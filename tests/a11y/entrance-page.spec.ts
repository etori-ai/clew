import { resolve } from 'node:path';
import type { Locator, Page } from '@playwright/test';
import {
  SITE,
  announcements,
  expect,
  expectNoAxeViolations,
  narrow,
  open,
  openSearch,
  openSettings,
  palette,
  reflowProblems,
  tabTo,
  test,
  type MockApi,
} from './support';
import { user } from './data';
import { MANAGERS, MANAGERS_PATH, NEW_MANAGER_VIEW, ORDER } from './entrances';
import {
  CONTACT,
  GuidanceMock,
  LEAD_HEADING,
  OTHER_TITLE,
  PAGE_PATH,
  PAGE_TITLE,
  UPDATED,
  guidancePage,
} from './entrance-pages';

/**
 * A guidance page as its reader meets it (D165 items 3, 8 and 9; canvas boards 12, 12b and 29): a page of its own under
 * its entrance, `/entrances/<entrance>/<page>`, the way back to the entrance at the view it was opened from, the title
 * and its line, the page's own menu of its parts (Astryx's `Outline`, and on a phone a button that opens the list), and
 * every kind of block a reader can be given. The mock's page (`entrance-pages.ts`) holds them all. Axe, keyboard,
 * reflow at 320 px, and the page staying put once drawn.
 */
const wide = { width: 1440, height: 900 };
const phone390 = { width: 390, height: 844 };
const main = (page: Page) => page.getByRole('main');
const title = (page: Page) => page.getByRole('heading', { level: 1, name: PAGE_TITLE });
const menuNav = (page: Page) => page.getByRole('navigation', { name: 'På den här sidan' });
const given = (api: MockApi) => (api.entrances = new GuidanceMock());
/** The row under the text (D167 item 8): "Senast uppdaterad", then the page's toolbar. */
const tools = (page: Page) => main(page).getByRole('toolbar', { name: 'Sidans verktyg' });
/** The colour the element stands on: its own, or the nearest ancestor's that paints one. */
const painted = (target: Locator) =>
  target.evaluate(element => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)') return colour;
    }
    return 'none';
  });
/** The text's ancestors inside `main` that draw an edge or a shadow: a card around it would. */
const framed = (target: Locator) =>
  target.evaluate(element => {
    const edges: string[] = [];
    for (let node = element.parentElement; node && node.getAttribute('role') !== 'main'; node = node.parentElement) {
      const style = getComputedStyle(node);
      if (style.boxShadow !== 'none' || style.borderTopLeftRadius !== '0px') edges.push(node.className);
    }
    return edges;
  });
/** The portrait route, as the server answers a person's published photo. */
const portrait = (page: Page) =>
  page.route('**/api/people/*/photo', route =>
    route.fulfill({ path: resolve(import.meta.dirname, '../fixtures/portrait.png') }),
  );
/**
 * The page from the entrance: the view "Ny som chef" holds its card, and the card's link has the entrance as its way
 * back. Here the entrance's address names no view, so the view is the one that opens first, as "Visa som" in the person
 * menu gives it; a view chosen under the entrance's "Vy" is named in the address, and in the way back (D167 item 6).
 */
const FROM_VIEW = MANAGERS_PATH;
const OPENED = `${PAGE_PATH}?from=${encodeURIComponent(FROM_VIEW)}`;

// The contact person has a published portrait, read through the person's photo route: routed after the suite's mock,
// which it takes the place of for that address.
test.beforeEach(async ({ page, api }) => {
  void api;
  await portrait(page);
});

test.describe('a guidance page', () => {
  test.use({ viewport: wide });

  test('every kind of block, the way back, the title and the menu of parts; headings in order; no axe violations at 1440 px', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, OPENED);
    await expect(title(page)).toBeVisible();
    await expect(page).toHaveTitle(`${PAGE_TITLE} · ${SITE}`);
    await expect(
      main(page).getByText('Från första sjukdagen till återgång i arbete, med vad du ska göra när.'),
    ).toBeVisible();
    // The way back names the entrance and leads to the view the page was opened from.
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', FROM_VIEW);
    // The menu of parts: a named navigation, by the parts' short names, in a panel before the column.
    await expect(menuNav(page).getByRole('link')).toHaveText(['Sjukperioden', 'Vad du gör', 'Verktyg', 'Stöd']);
    const menuBox = (await menuNav(page).boundingBox())!;
    const firstPart = (await main(page).getByRole('heading', { level: 2 }).first().boundingBox())!;
    expect(menuBox.x + menuBox.width).toBeLessThanOrEqual(firstPart.x);
    // The headings: the title, the parts at the second level, the blocks' own under them.
    const headings = await main(page)
      .getByRole('heading')
      .evaluateAll(list => list.map(h => `${h.tagName.toLowerCase()} ${(h.textContent ?? '').trim()}`));
    expect(headings).toEqual([
      `h1 ${PAGE_TITLE}`,
      `h2 ${LEAD_HEADING}`,
      'h2 Det här gäller under sjukperioden',
      'h2 Vad du gör beror på hur länge och hur ofta',
      'h3 Behöver du starta en rehabiliteringsutredning?',
      'h3 Testa dig själv',
      'h2 Det du behöver i systemen',
      // The cards that lead somewhere, each named by a heading (the one service card, D167 item 7).
      'h3 Telefonbok',
      `h3 ${ORDER.title}`,
      `h3 ${OTHER_TITLE}`,
      'h2 Behöver du stöd?',
    ]);
    // A part is a named region.
    await expect(main(page).getByRole('region', { name: 'Behöver du stöd?' })).toBeVisible();
    // Steps are an ordered list; the notices say their tone in words; the comparison's marks are words and a mark.
    await expect(main(page).locator('ol').getByText('Dag 8: läkarintyg')).toBeVisible();
    await expect(main(page).getByText('Varning:', { exact: false }).first()).toBeAttached();
    await expect(main(page).getByText('Tips:', { exact: false })).toBeAttached();
    await expect(main(page).getByRole('img', { name: 'Bra', exact: true })).toBeVisible();
    await expect(main(page).getByRole('img', { name: 'Inte bra' })).toBeVisible();
    // The chooser as a list, nothing chosen; as tabs, the first chosen.
    await expect(main(page).getByRole('radiogroup', { name: 'Hur länge har medarbetaren varit sjuk?' })).toBeVisible();
    await expect(main(page).getByRole('tab', { name: 'Chef' })).toHaveAttribute('aria-selected', 'true');
    await expect(main(page).getByRole('tabpanel')).toContainText('Du ansvarar för rehabiliteringen.');
    // The checklist with its count; the copy field; the cards; the contact person.
    await expect(main(page).getByText('0 av 3 avbockade')).toBeVisible();
    await expect(main(page).getByRole('textbox', { name: 'Ett meddelande till medarbetaren' })).toHaveAttribute(
      'readonly',
      '',
    );
    await expect(main(page).getByRole('link', { name: 'Telefonbok', exact: true })).toBeVisible();
    await expect(main(page).getByRole('button', { name: ORDER.title, exact: true })).toBeVisible();
    await expect(main(page).getByRole('link', { name: OTHER_TITLE, exact: true })).toBeVisible();
    await expect(main(page).getByRole('link', { name: CONTACT.name })).toBeVisible();
    await expect(main(page).locator(`img[src="/api/people/${CONTACT.id}/photo"]`)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(wide.width);
    await expectNoAxeViolations(page);
  });

  test('one of its pages says where it stands by its way back to the entrance, nothing in the header marks a place, and the palette lists the entrance under Ingångar (D167 item 3)', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    await expect(title(page)).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', MANAGERS_PATH);
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    await openSearch(page);
    await expect(
      palette(page).getByRole('group', { name: 'Ingångar', exact: true }).getByRole('option', { name: /^Chef/ }),
    ).toBeVisible();
  });

  test('a link of the menu takes the reader to the part and gives its heading the focus; the part in view is marked', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const link = menuNav(page).getByRole('link', { name: 'Stöd' });
    await tabTo(page, link);
    await page.keyboard.press('Enter');
    const heading = main(page).getByRole('heading', { level: 2, name: 'Behöver du stöd?' });
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport();
    await expect(link).toHaveAttribute('aria-current', /.+/);
    // The next Tab goes on from the part.
    await page.keyboard.press('Tab');
    await expect(main(page).getByRole('link', { name: CONTACT.name })).toBeFocused();
  });

  test('a link in the text to a part of the page does the same, and the address keeps its way back and adds no step', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, OPENED);
    const steps = await page.evaluate(() => history.length);
    await main(page).getByRole('link', { name: 'stödet längre ned' }).click();
    await expect(main(page).getByRole('heading', { level: 2, name: 'Behöver du stöd?' })).toBeFocused();
    await expect(page).toHaveURL(`${OPENED}#part-stod`);
    expect(await page.evaluate(() => history.length)).toBe(steps);
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', FROM_VIEW);
  });

  test('the page scrolls as one: at 1280 × 720 the title scrolls away and the text has the window', async ({
    page,
    api,
  }) => {
    given(api);
    await page.setViewportSize({ width: 1280, height: 720 });
    await open(page, PAGE_PATH);
    // No region inside the page scrolls by itself: what scrolls is the shell's column, the title and the menu with it.
    const scrollers = await main(page).evaluate(
      root =>
        [...root.querySelectorAll<HTMLElement>('*')].filter(el => {
          const overflow = getComputedStyle(el).overflowY;
          return (overflow === 'auto' || overflow === 'scroll') && el.scrollHeight > el.clientHeight + 1;
        }).length,
    );
    expect(scrollers).toBe(0);
    await main(page).getByText('Din närmaste chef, om ett ärende blir svårt.').scrollIntoViewIfNeeded();
    await expect(title(page)).not.toBeInViewport();
    await expect(menuNav(page)).not.toBeInViewport();
  });

  test('a page for reading: on the cards’ colour from the band to the footer, no card around its text, the text in the reading column; no axe violations in either appearance (D167 item 8)', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const text = main(page).getByText('Från första sjukdagen till återgång i arbete, med vad du ska göra när.');
    const lead = main(page).getByRole('heading', { level: 2, name: LEAD_HEADING });
    for (const appearance of ['light', 'dark'] as const) {
      await page.emulateMedia({ colorScheme: appearance });
      // The ground the title, the menu and the text stand on is one, the cards' own: white in the light appearance.
      if (appearance === 'light') await expect.poll(() => painted(lead)).toBe('rgb(255, 255, 255)');
      else await expect.poll(() => painted(lead)).not.toBe('rgb(255, 255, 255)');
      const ground = await painted(lead);
      expect(await painted(title(page))).toBe(ground);
      expect(await painted(menuNav(page))).toBe(ground);
      // ...and in the light appearance it is not the work ground other pages stand on. (Astryx Neutral's dark cards are
      // the page's own colour, so there the two are one.)
      if (appearance === 'light')
        expect(ground).not.toBe(await main(page).evaluate(root => getComputedStyle(root).backgroundColor));
      expect(await framed(lead)).toEqual([]);
      await expectNoAxeViolations(page);
    }
    // The reading column: the frame holds the text to its measure.
    const column = await lead.evaluate(element => {
      for (let node = element.parentElement; node; node = node.parentElement)
        if (getComputedStyle(node).maxWidth === '860px') return node.getBoundingClientRect().width;
      return null;
    });
    expect(column).not.toBeNull();
    expect(column!).toBeLessThanOrEqual(860);
    await expect(text).toBeVisible();
  });

  test('under its text: when it was last changed, and Dela and Skriv ut in a toolbar reached by keyboard; Dela copies the address and says so, Skriv ut prints (D167 item 8)', async ({
    page,
    api,
    context,
  }) => {
    given(api);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => {
      (window as unknown as { printed: number }).printed = 0;
      window.print = () => void ((window as unknown as { printed: number }).printed += 1);
    });
    await open(page, PAGE_PATH);
    await expect(main(page).getByText(UPDATED, { exact: true })).toBeVisible();
    await expect(tools(page).getByRole('button')).toHaveText(['Dela', 'Skriv ut']);
    // The row stands under the text: after the last block, with nothing of the page under it.
    const [contact, row] = [
      (await main(page).getByRole('button', { name: 'Visa kontaktuppgifter' }).boundingBox())!,
      (await tools(page).boundingBox())!,
    ];
    expect(row.y).toBeGreaterThan(contact.y + contact.height);
    // One tab stop for the toolbar after the page's last control, the arrows between its buttons.
    const share = tools(page).getByRole('button', { name: 'Dela' });
    const print = tools(page).getByRole('button', { name: 'Skriv ut' });
    await main(page).getByRole('button', { name: 'Visa kontaktuppgifter' }).focus();
    await tabTo(page, share, 3);
    await page.keyboard.press('ArrowRight');
    await expect(print).toBeFocused();
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => (window as unknown as { printed: number }).printed)).toBe(1);
    await page.keyboard.press('ArrowLeft');
    await expect(share).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => announcements(page)).toContainEqual('Länken är kopierad');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(page.url());
    await expectNoAxeViolations(page);
  });

  test('the text’s Markdown is held to the rule: no picture, raw HTML as text, a link that is not allowed as its words', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const text = main(page).getByRole('document').first();
    // The allowed links lead where they say, the one out in a new tab that says so.
    await expect(text.getByRole('link', { name: /kommunens rutin/ })).toHaveAttribute(
      'href',
      'https://intranat.example.se/rehab',
    );
    await expect(text.getByRole('link', { name: /kommunens rutin/ })).toHaveAttribute('target', '_blank');
    await expect(text.getByRole('link', { name: /kommunens rutin/ })).toContainText('(öppnas i ny flik)');
    await expect(text.getByRole('link', { name: 'HR', exact: true })).toHaveAttribute('href', 'mailto:hr@example.se');
    await expect(text.getByRole('link', { name: 'din personal' })).toHaveAttribute('href', '/staff');
    // Addresses in angle brackets are links, not text with brackets.
    await expect(text.getByRole('link', { name: 'hr-stod@example.se' })).toHaveAttribute(
      'href',
      'mailto:hr-stod@example.se',
    );
    await expect(text.getByRole('link', { name: /intranat\.example\.se\/franvaro/ })).toHaveAttribute(
      'href',
      'https://intranat.example.se/franvaro',
    );
    await expect(text.getByText('<https://', { exact: false })).toHaveCount(0);
    // A heading in the text keeps Astryx's own air under it.
    const heading = (await text.getByRole('heading', { name: LEAD_HEADING }).boundingBox())!;
    const next = (await text.getByText('Läs kommunens rutin', { exact: false }).boundingBox())!;
    expect(next.y - (heading.y + heading.height)).toBeGreaterThanOrEqual(8);
    // A part the page does not have, Clew's API and a link that held only a picture lead nowhere.
    for (const name of ['stycke som inte finns', 'bilden', 'Bara en bild'])
      await expect(text.getByRole('link', { name })).toHaveCount(0);
    await expect(text.getByText('stycke som inte finns', { exact: false })).toBeVisible();
    await expect(text.getByText('Bara en bild')).toHaveCount(0);
    // A task list is an ordinary list, with no box to tick.
    await expect(text.getByRole('checkbox')).toHaveCount(0);
    await expect(text.getByText('Läs rutinen')).toBeVisible();
    // What the rule keeps out is inert.
    await expect(text.locator('img, script, b')).toHaveCount(0);
    await expect(text.getByText('<b>fetstil i HTML</b>', { exact: false })).toBeVisible();
    await expect(text.getByText('<img src="https://bilder.example.se/spar.png"', { exact: false })).toBeVisible();
    await expect(text.getByText('Diagram över sjukfrånvaron')).toHaveCount(0);
    for (const name of ['en annan värd', 'ett skript', 'en fil'])
      await expect(text.getByRole('link', { name })).toHaveCount(0);
    await expect(text.getByText('en annan värd', { exact: false })).toBeVisible();
    expect(await page.evaluate(() => (window as unknown as { harmed?: boolean }).harmed)).toBeUndefined();
    const fetched = await page.evaluate(() =>
      performance.getEntriesByType('resource').some(e => e.name.includes('bilder.example.se')),
    );
    expect(fetched).toBe(false);
  });

  test('the checklist: a tick counts, survives a reload, and Nollställ takes every tick away and says so', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const first = main(page).getByRole('checkbox', { name: /Frånvaron är registrerad/ });
    await first.focus();
    await page.keyboard.press('Space');
    await main(page)
      .getByRole('checkbox', { name: /Sjukfallet är anmält/ })
      .check();
    await expect(main(page).getByText('2 av 3 avbockade')).toBeVisible();
    await page.reload();
    await expect(title(page)).toBeVisible();
    await expect(main(page).getByRole('checkbox', { name: /Frånvaron är registrerad/ })).toBeChecked();
    await expect(main(page).getByRole('checkbox', { name: /Sjukfallet är anmält/ })).toBeChecked();
    await expect(main(page).getByRole('checkbox', { name: /Du har hört av dig/ })).not.toBeChecked();
    await expect(main(page).getByText('2 av 3 avbockade')).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem('clew:entrance-ticks:chef:rehab'))).toBe(
      '["anmalan","registrera"]',
    );
    await main(page).getByRole('button', { name: 'Nollställ' }).click();
    await expect(main(page).getByText('0 av 3 avbockade')).toBeVisible();
    await expect(main(page).getByRole('checkbox', { checked: true })).toHaveCount(0);
    await expect.poll(() => announcements(page)).toContainEqual('Checklistan är nollställd.');
    await page.reload();
    await expect(main(page).getByText('0 av 3 avbockade')).toBeVisible();
  });

  test('a tick of an item the page no longer has is forgotten once the page is read', async ({ page, api }) => {
    given(api);
    await page.addInitScript(() => {
      if (!sessionStorage.getItem('seeded')) {
        localStorage.setItem('clew:entrance-ticks:chef:rehab', '["borttagen","registrera","togs-bort"]');
        sessionStorage.setItem('seeded', '1');
      }
    });
    await open(page, PAGE_PATH);
    await expect(main(page).getByText('1 av 3 avbockade')).toBeVisible();
    await expect
      .poll(() => page.evaluate(() => localStorage.getItem('clew:entrance-ticks:chef:rehab')))
      .toBe('["registrera"]');
  });

  test('the checklist works where the browser keeps nothing', async ({ page, api }) => {
    given(api);
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', {
        get() {
          throw new Error('blocked');
        },
      });
    });
    await open(page, PAGE_PATH);
    await main(page)
      .getByRole('checkbox', { name: /Frånvaron är registrerad/ })
      .check();
    await expect(main(page).getByText('1 av 3 avbockade')).toBeVisible();
  });

  test('the chooser: a choice shows what holds for it; as tabs the arrows choose and the panel follows', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const group = main(page).getByRole('radiogroup', { name: 'Hur länge har medarbetaren varit sjuk?' });
    await expect(main(page).getByText('Anmäl och planera')).toHaveCount(0);
    await group.getByRole('radio', { name: 'Längre än två veckor' }).check();
    await expect(main(page).getByText('Anmäl och planera')).toBeVisible();
    await expect(main(page).getByText('Kontakta HR')).toBeVisible();
    const tab = main(page).getByRole('tab', { name: 'Chef' });
    await tab.focus();
    await page.keyboard.press('ArrowRight');
    const hr = main(page).getByRole('tab', { name: 'HR' });
    await expect(hr).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(hr).toHaveAttribute('aria-selected', 'true');
    await expect(main(page).getByRole('tabpanel')).toContainText('Du stöttar chefen i varje steg.');
  });

  test('questions by points: an answer that leads to an outcome decides; the outcome is said; Börja om takes the answers away', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const block = main(page).getByRole('region', { name: 'Vad du gör beror på hur länge och hur ofta' });
    const show = block.getByRole('button', { name: 'Visa resultat' }).first();
    // Nothing answered: each question says so, and nothing is shown.
    await show.click();
    await expect(block.getByText('Välj ett svar.').first()).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('Svara på alla frågor först. 2 frågor saknar svar.'));
    await block
      .getByRole('radiogroup', { name: /sex gånger/ })
      .getByRole('radio', { name: 'Ja' })
      .check();
    await block
      .getByRole('radiogroup', { name: /påverkar hälsan/ })
      .getByRole('radio', { name: 'Ja' })
      .check();
    await expect(block.getByText('Starta en rehabiliteringsutredning', { exact: true })).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('Resultat: Starta en rehabiliteringsutredning.'));
    // "Vet inte" leads to its own outcome, whatever the sum.
    await block
      .getByRole('radiogroup', { name: /påverkar hälsan/ })
      .getByRole('radio', { name: 'Vet inte' })
      .check();
    await expect(block.getByText('Fråga HR', { exact: true })).toBeVisible();
    await expect.poll(() => announcements(page)).toContainEqual(expect.stringContaining('Resultat: Fråga HR.'));
    await block.getByRole('button', { name: 'Börja om' }).first().click();
    await expect(block.getByRole('radio', { checked: true })).toHaveCount(0);
    await expect(block.getByText('Fråga HR', { exact: true })).toHaveCount(0);
    await expect.poll(() => announcements(page)).toContainEqual('Svaren är borttagna. Du kan börja om.');
  });

  test('a test: the number right, each answer marked right or wrong with the right one named, the explanation, and the outcome said', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const intyg = main(page).getByRole('radiogroup', { name: 'Från vilken dag behövs ett läkarintyg?' });
    const diagnos = main(page).getByRole('radiogroup', { name: 'Får du fråga om diagnosen?' });
    await intyg.getByRole('radio', { name: 'Dag 1' }).check();
    await diagnos.getByRole('radio', { name: 'Nej' }).check();
    await main(page).getByRole('button', { name: 'Visa resultat' }).nth(1).click();
    await expect(main(page).getByText('1 av 2 rätt')).toBeVisible();
    await expect(main(page).getByText('Läs sidan en gång till')).toBeVisible();
    await expect(main(page).getByText('Fel svar. Rätt svar: Dag 8.')).toBeVisible();
    await expect(main(page).getByText('Rätt svar.', { exact: true })).toBeVisible();
    await expect(main(page).getByText('Nej, den första veckan räcker en egen anmälan.')).toBeVisible();
    await expect
      .poll(() => announcements(page))
      .toContainEqual(expect.stringContaining('Resultat: 1 av 2 rätt. Läs sidan en gång till.'));
    await expectNoAxeViolations(page);
  });

  test('the text to copy: Kopiera copies it and says so; refused, it says how to copy it by hand', async ({
    page,
    api,
    context,
  }) => {
    given(api);
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await open(page, PAGE_PATH);
    const button = main(page).getByRole('button', { name: 'Kopiera' });
    await button.focus();
    await page.keyboard.press('Enter');
    await expect(main(page).getByRole('button', { name: 'Kopierad' })).toBeVisible();
    await expect.poll(() => announcements(page)).toContainEqual('Texten är kopierad.');
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain('Jag hoppas att du mår bättre.');
    // A browser that refuses the clipboard, and its copy command.
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('no')) } });
      document.execCommand = () => false;
    });
    await page.waitForTimeout(2100);
    await main(page).getByRole('button', { name: 'Kopiera' }).click();
    await expect(
      main(page).getByText('Texten kunde inte kopieras. Markera den i fältet och kopiera den själv.'),
    ).toBeVisible();
  });

  test('a card to a view opens it with this page as the way back, named by its title, and back again with the focus on the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, OPENED);
    const card = main(page).getByRole('link', { name: 'Telefonbok', exact: true });
    await expect(card).toHaveAttribute(
      'href',
      `/tools/phonebook.directory?title=Telefonbok&from=${encodeURIComponent(PAGE_PATH)}`,
    );
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: 'Telefonbok' })).toBeVisible();
    // The way back says where the view was opened from; nothing in the header marks a place (D167 item 3).
    await expect(page.getByRole('banner').locator('[aria-current="page"]')).toHaveCount(0);
    const back = main(page).getByRole('link', { name: PAGE_TITLE });
    await expect(back).toHaveAttribute('href', PAGE_PATH);
    await back.click();
    await expect(title(page)).toBeVisible();
    await expect(main(page).getByRole('link', { name: 'Telefonbok', exact: true })).toBeFocused();
    // The page opened without where it came from leads back to the entrance as it opens.
    await expect(main(page).getByRole('link', { name: 'Chef', exact: true })).toHaveAttribute('href', MANAGERS_PATH);
  });

  test('a card to another page of the entrance names this page as its way back', async ({ page, api }) => {
    given(api);
    await open(page, PAGE_PATH);
    // A card is pressed as a keyboard presses it: its link takes the focus, and Enter follows it.
    await main(page).getByRole('link', { name: OTHER_TITLE, exact: true }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('heading', { level: 1, name: OTHER_TITLE })).toBeVisible();
    await expect(main(page).getByRole('link', { name: PAGE_TITLE })).toHaveAttribute('href', PAGE_PATH);
    // A page with no parts has no menu.
    await expect(menuNav(page)).toHaveCount(0);
  });

  test('a card to an action opens the action dialog, and Avbryt gives the focus back to the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const button = main(page).getByRole('button', { name: ORDER.title, exact: true });
    await button.focus();
    await page.keyboard.press('Enter');
    const dialog = page.getByRole('dialog', { name: ORDER.title });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByText('IT-tjänster', { exact: true })).toBeVisible();
    await dialog.getByRole('button', { name: 'Avbryt' }).click();
    await expect(dialog).toHaveCount(0);
    await expect(button).toBeFocused();
  });

  test('the contact person: the name leads to their page, which names this page as its way back, and Visa kontaktuppgifter opens their e-mail and phone in the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const card = main(page).getByRole('region', { name: 'Behöver du stöd?' });
    await expect(card.getByRole('link', { name: CONTACT.name })).toHaveAttribute(
      'href',
      `/people/${CONTACT.id}?from=${encodeURIComponent(PAGE_PATH)}`,
    );
    await expect(card.getByText('Rektor, Skönsmons skola')).toBeVisible();
    await expect(card.getByText('Din närmaste chef, om ett ärende blir svårt.')).toBeVisible();
    const show = card.getByRole('button', { name: 'Visa kontaktuppgifter' });
    await expect(show).toHaveAttribute('aria-expanded', 'false');
    // What the button says it controls is on the page, closed or open.
    const controlled = async () => {
      const id = await show.getAttribute('aria-controls');
      return id === null || (await page.locator(`[id="${id}"]`).count()) === 1;
    };
    expect(await controlled()).toBe(true);
    await show.focus();
    await page.keyboard.press('Enter');
    await expect(show).toHaveAttribute('aria-expanded', 'true');
    await expect(show).toBeFocused();
    expect(await controlled()).toBe(true);
    await expect(card.getByRole('link', { name: 'anna.lindqvist@example.se' })).toHaveAttribute(
      'href',
      'mailto:anna.lindqvist@example.se',
    );
    await expect(card.getByText('070-123 45 67')).toBeVisible();
    await expect(card.getByText('Mobil')).toBeVisible();
    await expectNoAxeViolations(page);
    // The person's page names this page as its way back.
    await card.getByRole('link', { name: CONTACT.name }).click();
    await expect(page.getByRole('heading', { level: 1, name: CONTACT.name })).toBeVisible();
    await expect(main(page).getByRole('link', { name: PAGE_TITLE })).toHaveAttribute('href', PAGE_PATH);
  });

  test('the fold-outs open their text by their titles, and the keyboard reaches every block in order', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, PAGE_PATH);
    const fold = main(page).getByRole('button', { name: /Får medarbetaren ta semester/ });
    await expect(fold).toHaveAttribute('aria-expanded', 'false');
    await fold.focus();
    await page.keyboard.press('Enter');
    await expect(fold).toHaveAttribute('aria-expanded', 'true');
    await expect(main(page).getByText('Ja, om läkaren säger att det inte hindrar tillfrisknandet.')).toBeVisible();
    // Every block that can be used is reached by Tab, in the page's order.
    const order = [
      main(page).getByRole('link', { name: /kommunens rutin/ }),
      main(page).getByRole('radio', { name: 'Kortare än en vecka' }),
      main(page).getByRole('tab', { name: 'Chef' }),
      main(page).getByRole('button', { name: 'Nollställ' }),
      main(page).getByRole('checkbox', { name: /Frånvaron är registrerad/ }),
      main(page).getByRole('radio', { name: 'Ja' }).first(),
      main(page).getByRole('button', { name: 'Kopiera' }),
      main(page).getByRole('link', { name: 'Telefonbok', exact: true }),
      main(page).getByRole('button', { name: ORDER.title, exact: true }),
      main(page).getByRole('button', { name: /Kan medarbetaren arbeta deltid/ }),
      main(page).getByRole('link', { name: CONTACT.name }),
      main(page).getByRole('button', { name: 'Visa kontaktuppgifter' }),
    ];
    await page.getByRole('heading', { level: 1 }).focus();
    for (const stop of order) await tabTo(page, stop, 40);
  });

  test('once drawn the page stays put: a change notice and a later answer move nothing', async ({ page, api }) => {
    const entrances = given(api);
    await open(page, PAGE_PATH);
    const last = main(page).getByText('Din närmaste chef, om ett ärende blir svårt.');
    const before = (await last.boundingBox())!;
    // What would move the page if it were drawn again: a notice put in at the top.
    entrances.pages.rehabilitering = {
      ...guidancePage(),
      blocks: [{ kind: 'notice', id: 'ny', tone: 'warning', title: 'Något nytt' }, ...guidancePage().blocks],
    };
    const reread = page.waitForResponse(r => r.url().endsWith('/api/entrances/chef/pages/rehabilitering'));
    await api.entrancesChanged();
    await reread;
    await page.waitForLoadState('networkidle');
    expect((await last.boundingBox())!.y).toBe(before.y);
    await expect(main(page).getByText('Något nytt')).toHaveCount(0);
  });

  test('an address the reader may not read is the page’s own “finns inte”, which tells nothing of a page or an entrance', async ({
    page,
    api,
  }) => {
    given(api);
    for (const path of ['/entrances/chef/okand', '/entrances/kommunikation/rehabilitering']) {
      await open(page, path);
      await expect(page.getByRole('heading', { level: 1, name: 'Sidan finns inte' })).toBeVisible();
      await expect(page).toHaveTitle(`Sidan finns inte · ${SITE}`);
      await expect(
        main(page).getByText(
          'Det finns ingen sådan sida som du kan läsa, eller så har du inte längre tillgång till den.',
        ),
      ).toBeVisible();
      await expect(main(page).getByRole('link', { name: 'Till startsidan' })).toHaveAttribute('href', '/');
    }
    await expectNoAxeViolations(page);
  });
});

test.describe('a guidance page on the entrance', () => {
  test.use({ viewport: wide });

  test('the page is a card "Vägledning" of its view, which opens it with the entrance as its way back, and back to the same view with the focus on the card', async ({
    page,
    api,
  }) => {
    // The test person with two assignments (D135): "Ny som chef" opens first as Hagaskolan's employee, and is chosen
    // under "Visa som" in the person menu.
    api.assignments = [
      { unitId: user.unitId, unitLabel: user.unitLabel, role: 'manager' },
      { unitId: 'unit-haga', unitLabel: 'Hagaskolan', role: 'employee' },
    ];
    const entrances = given(api);
    entrances.readings[MANAGERS] = {
      ...entrances.readings[MANAGERS]!,
      opensFirstAs: [
        { unitId: user.unitId, view: 'chef' },
        { unitId: 'unit-haga', view: NEW_MANAGER_VIEW },
      ],
    };
    await open(page, FROM_VIEW);
    const settings = await openSettings(page);
    await settings.getByRole('radiogroup', { name: 'Visa som' }).getByRole('radio', { name: 'Hagaskolan' }).click();
    await page.keyboard.press('Escape');
    await expect(settings).toBeHidden();
    await expect(main(page).getByRole('heading', { level: 2, name: 'Din första tid' })).toBeVisible();
    const card = main(page).getByRole('link', { name: PAGE_TITLE, exact: true });
    await expect(card).toHaveAttribute('href', OPENED);
    await expect(main(page).getByRole('heading', { level: 3, name: PAGE_TITLE, exact: true })).toBeVisible();
    await expect(main(page).getByText('Från första sjukdagen till återgång i arbete.')).toBeVisible();
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(title(page)).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', FROM_VIEW);
    await back.click();
    await expect(page).toHaveURL(FROM_VIEW);
    // Back at the view the choice gives, the one the page was opened from.
    await expect(main(page).getByRole('heading', { level: 2, name: 'Din första tid' })).toBeVisible();
    await expect(main(page).getByRole('link', { name: PAGE_TITLE, exact: true })).toBeFocused();
    await expectNoAxeViolations(page);
  });

  test('opened from a view chosen under "Vy", the way back names the view in the address, and leads back to it with the focus on the card', async ({
    page,
    api,
  }) => {
    given(api);
    await open(page, MANAGERS_PATH);
    await main(page)
      .getByRole('radiogroup', { name: 'Vy', exact: true })
      .getByRole('radio', { name: 'Ny som chef' })
      .click();
    const at = `${MANAGERS_PATH}?view=${NEW_MANAGER_VIEW}`;
    await expect(page).toHaveURL(at);
    const card = main(page).getByRole('link', { name: PAGE_TITLE, exact: true });
    await expect(card).toHaveAttribute('href', `${PAGE_PATH}?from=${encodeURIComponent(at)}`);
    await card.focus();
    await page.keyboard.press('Enter');
    await expect(title(page)).toBeVisible();
    const back = main(page).getByRole('link', { name: 'Chef', exact: true });
    await expect(back).toHaveAttribute('href', at);
    await back.click();
    await expect(page).toHaveURL(at);
    await expect(
      main(page).getByRole('radiogroup', { name: 'Vy', exact: true }).getByRole('radio', { name: 'Ny som chef' }),
    ).toBeChecked();
    await expect(main(page).getByRole('link', { name: PAGE_TITLE, exact: true })).toBeFocused();
    await expectNoAxeViolations(page);
  });
});

test.describe('a guidance page on a narrow screen', () => {
  test('at 390 px the menu is a button under the title whose list takes the reader to the part; no axe violations', async ({
    page,
    api,
  }) => {
    given(api);
    await page.setViewportSize(phone390);
    await open(page, PAGE_PATH);
    await expect(menuNav(page)).toHaveCount(0);
    const button = main(page).getByRole('button', { name: 'På den här sidan' });
    const [heading, menuButton] = [(await title(page).boundingBox())!, (await button.boundingBox())!];
    expect(menuButton.y).toBeGreaterThan(heading.y + heading.height);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
    await button.focus();
    await page.keyboard.press('Enter');
    await page.getByRole('menuitem', { name: 'Stöd' }).click();
    const part = main(page).getByRole('heading', { level: 2, name: 'Behöver du stöd?' });
    await expect(part).toBeFocused();
    await expect(part).toBeInViewport();
  });

  test('reflows at 320 px with nothing cut, every block in one column', async ({ page, api }) => {
    given(api);
    await page.setViewportSize(narrow);
    await open(page, PAGE_PATH);
    await main(page).getByRole('button', { name: 'Visa kontaktuppgifter' }).click();
    await main(page).getByRole('radio', { name: 'Längre än två veckor' }).check();
    // The row under the text wraps: the toolbar under the date, both whole in the window (D167 item 8).
    await tools(page).scrollIntoViewIfNeeded();
    const [date, row] = [
      (await main(page).getByText(UPDATED, { exact: true }).boundingBox())!,
      (await tools(page).boundingBox())!,
    ];
    expect(row.y).toBeGreaterThanOrEqual(date.y + date.height);
    expect(row.x + row.width).toBeLessThanOrEqual(narrow.width);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
