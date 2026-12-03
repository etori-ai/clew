import type { Page } from '@playwright/test';
import { menuRows } from './phonebook';
import {
  answer,
  composer,
  desktop,
  expect,
  expectNoAxeViolations,
  focused,
  hiddenFocusStops,
  open,
  palette,
  snoozeFirst,
  test,
} from './support';
import { mergedSearch } from './unit-data';

test.use({ viewport: desktop });

/** Att göra's reading pane beside the queue (D126 rule 2, the `table-inbox` template). */
const readingPane = (page: Page) => page.getByRole('complementary', { name: 'Valt ärende' });

/**
 * Inte nu of the work item in the reading pane, from the keyboard: a sub-menu under the item's "Fler åtgärder" (D126
 * rule 2, the board's MoreMenu), its rows saying when the item comes back.
 */
async function openInteNu(page: Page) {
  // The pane puts the focus on the item's heading once it is drawn, and its Händelser arrive after it, folded (D126
  // item 13): their section's button is what shows they have. The menu is reached once the item has settled.
  await expect(readingPane(page).locator(':focus')).toHaveCount(1);
  await expect(readingPane(page).getByRole('button', { name: /^Händelser/ })).toBeVisible();
  await readingPane(page).getByRole('button', { name: 'Fler åtgärder' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('menu', { name: 'Fler åtgärder' })).toBeVisible();
  // Down the menu's rows with the arrows to Inte nu, and into its sub-menu with the right arrow.
  const interNu = page.getByRole('menu', { name: 'Fler åtgärder' }).getByRole('menuitem', { name: 'Inte nu' });
  for (let i = 0; i < 10 && !(await interNu.evaluate(el => el === document.activeElement)); i++)
    await page.keyboard.press('ArrowDown');
  await expect(interNu).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(page.getByRole('menu', { name: 'Inte nu' }).getByRole('menuitem', { name: /^I morgon/ })).toBeVisible();
}

/**
 * Inte nu on the first row of Att göra, from the keyboard (D126 rule 2): the row's name opens its work item in the
 * reading pane beside the queue, with the focus on its heading, and Inte nu is under its "Fler åtgärder".
 */
async function openSnoozeRows(page: Page) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole('table', { name: 'Att agera på' }).getByRole('link').first().focus();
  await page.keyboard.press('Enter');
  await expect(
    readingPane(page).getByRole('heading', { level: 2, name: 'Attestera 3 fakturor, 48 200 kr' }),
  ).toBeFocused();
  await openInteNu(page);
}

test.describe('2.4.7 focus visible', () => {
  test('Hem’s question shows focus when the assistant colour matches the card and under forced colours', async ({
    page,
    api,
  }) => {
    api.appearance = {
      ...api.appearance,
      revision: 1,
      theme: { name: null, colors: { 'icon-purple': ['#ffffff', '#1b1b1b'] } },
    };
    await open(page, '/');
    const field = page.getByRole('textbox', { name: 'Fråga assistenten' });
    const pill = page.locator('[data-variant="ask"]').filter({ has: field });
    for (const colorScheme of ['light', 'dark'] as const) {
      for (const forcedColors of ['none', 'active'] as const) {
        await page.emulateMedia({ colorScheme, forcedColors });
        await field.focus();
        await expect(pill).toHaveCSS('outline-style', 'solid');
        await expect(pill).toHaveCSS('outline-width', '2px');
        if (forcedColors === 'none') {
          const ink = colorScheme === 'light' ? 'rgb(27, 27, 27)' : 'rgb(241, 241, 241)';
          await expect(pill).toHaveCSS('outline-color', ink);
        } else {
          const visible = await pill.evaluate(el => {
            const style = getComputedStyle(el);
            return style.outlineColor !== style.backgroundColor;
          });
          expect(visible).toBe(true);
        }
        await field.blur();
        await expect(pill).toHaveCSS('outline-style', 'none');
      }
    }
  });

  for (const path of ['/', '/todo', '/todo?tab=done', '/calendar'])
    test(`every stop on ${path} shows a focus ring`, async ({ page, api: _ }) => {
      await open(page, path);
      const { unmarked } = await hiddenFocusStops(page);
      expect(unmarked).toEqual([]);
    });

  test('a row that receives focus from the page shows it', async ({ page, api: _ }) => {
    await open(page, '/todo');
    await openSnoozeRows(page);
    await page.getByRole('menuitem', { name: /^I morgon/ }).focus();
    await page.keyboard.press('Enter');
    // The item left its pile: the next row's link takes the focus, and the ring is drawn on it or the row around it.
    const next = page.locator('#work-omtanke').getByRole('link');
    await expect(next).toBeFocused();
    expect(
      await next.evaluate(el => {
        for (let at: Element | null = el, depth = 0; at && depth < 4; at = at.parentElement, depth++) {
          const s = getComputedStyle(at);
          if ((s.outlineStyle !== 'none' && parseFloat(s.outlineWidth) > 0) || (at === el && s.boxShadow !== 'none'))
            return true;
        }
        return false;
      }),
    ).toBe(true);
  });

  /**
   * A field with an error keeps a focus indicator of its own. Astryx 0.7.13 drops the focus inset of a field that has
   * a status, so Clew's theme draws an inset in the error colour on the focused field (`packages/ui/src/theme.ts`). The
   * free-text field of the Inte nu picker is the invalid field: what it draws focused is compared with what it draws
   * with the focus elsewhere, in both appearances, and under forced colours, where no shadow is painted, by its border.
   */
  for (const scheme of ['light', 'dark'] as const)
    test(`a focused field with an error differs from the unfocused one, ${scheme}`, async ({ page, api: _ }) => {
      await page.emulateMedia({ colorScheme: scheme });
      await open(page, '/todo?item=fakturor');
      await openInteNu(page);
      await page.getByRole('menuitem', { name: /^Skriv själv/ }).click();
      const field = page
        .getByRole('dialog', { name: 'När ska jag ta upp det igen?' })
        .getByRole('textbox', { name: 'När?' });
      await field.fill('när grisarna flyger');
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      const box = field.locator('xpath=ancestor::*[contains(concat(" ", @class, " "), " astryx-text-input ")][1]');
      await expect(box).toHaveAttribute('data-status', 'error');
      // The field's edge fades between its states (125 ms): what is read is what it settles on. A colour is read as
      // the pixel it paints, whatever notation the browser reports it in.
      const look = () =>
        box.evaluate(async el => {
          await Promise.all(el.getAnimations().map(a => a.finished.catch(() => undefined)));
          const s = getComputedStyle(el);
          const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
          const luminance = (colour: string) => {
            ctx.clearRect(0, 0, 1, 1);
            ctx.fillStyle = colour;
            ctx.fillRect(0, 0, 1, 1);
            const [r, g, b] = [...ctx.getImageData(0, 0, 1, 1).data].map(v => {
              const c = v / 255;
              return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
            });
            return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
          };
          const shadow = s.boxShadow;
          // The shadow's colour against the field it is drawn on; 1 when there is no shadow.
          const colour = shadow === 'none' ? s.backgroundColor : shadow.replace(/(-?[\d.]+px\s*)+|inset/g, '').trim();
          const [light, dark] = [luminance(colour), luminance(s.backgroundColor)].sort((x, y) => y - x);
          // What the system's Highlight is painted as here, read from an element that is given it.
          const probe = document.body.appendChild(document.createElement('span'));
          probe.style.color = 'Highlight';
          const highlight = getComputedStyle(probe).color;
          probe.remove();
          return { shadow, border: s.borderTopColor, highlight, contrast: (light! + 0.05) / (dark! + 0.05) };
        });
      await expect(field).toBeFocused();
      const focusedLook = await look();
      await field.evaluate(el => el.blur());
      await expect(field).not.toBeFocused();
      const restingLook = await look();
      // Unfocused, the error is the 1 px border alone; focused, a 2 px inset in the error colour stands inside it, as
      // wide as Astryx's own focus inset, and that edge is at least 3:1 against the field it is drawn on (1.4.11).
      expect(restingLook.shadow).toBe('none');
      expect(focusedLook.shadow).toMatch(/inset/);
      expect(focusedLook.shadow).toMatch(/ 0px 0px 0px 2px/);
      expect(focusedLook.contrast).toBeGreaterThanOrEqual(3);

      // Forced colours paint no shadow: the focused field's border is the system's Highlight, as Astryx draws it.
      await page.emulateMedia({ colorScheme: scheme, forcedColors: 'active' });
      const forcedResting = await look();
      await field.focus();
      const forcedFocused = await look();
      expect(forcedFocused.border).toBe(forcedFocused.highlight);
      expect(forcedResting.border).not.toBe(forcedResting.highlight);
    });
});

test.describe('2.4.3 focus order', () => {
  test('regaining the window keeps focus where it was', async ({ page, api }) => {
    await open(page, '/');
    const row = page.locator('#work-fakturor').getByRole('link');
    await row.focus();
    api.sessionDelay = 200;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await page.waitForTimeout(350);
    await expect(row).toBeFocused();
  });

  test('a row leads to its work item in the pane, and gets the focus back when the pane closes', async ({
    page,
    api: _,
  }) => {
    await open(page, '/todo');
    const title = 'Omtankesamtal med Anna Lindqvist';
    const row = page.locator('#work-omtanke');
    const expand = row.getByRole('link');
    await expect(row).not.toHaveAttribute('aria-current', 'true');
    await expand.focus();
    await page.keyboard.press('Enter');
    // Beside the list at this width (the page's box is 1000 px): a region named for what it holds, the focus on the item.
    const panel = page.getByRole('complementary', { name: 'Valt ärende' });
    await expect(panel.getByRole('heading', { name: title })).toBeFocused();
    await expect(page).toHaveURL(/\/todo\?item=omtanke$/);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
    await expect(expand).toBeFocused();
    await expect(row).not.toHaveAttribute('aria-current', 'true');
  });

  test('Inte nu moves focus to the next row instead of losing it', async ({ page, api: _ }) => {
    await open(page, '/todo');
    await openSnoozeRows(page);
    await page.getByRole('menuitem', { name: /^I morgon/ }).focus();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('region', { name: 'Aviseringar' })).toBeVisible();
    await expect(page.locator('#work-omtanke').getByRole('link')).toBeFocused();
  });

  test('Ångra in the toast stays available and reachable by keyboard', async ({ page, api: _ }) => {
    await page.clock.install({ time: new Date('2026-11-04T08:00:00.000Z') });
    // At 1440 px the item stands beside the list, so the whole page stays reachable after Inte nu.
    await page.setViewportSize({ width: 1440, height: 900 });
    await open(page, '/todo');
    await snoozeFirst(page);
    const undo = page.getByRole('button', { name: 'Ångra' });
    await expect(undo).toBeVisible();
    await page.clock.fastForward('00:30');
    await expect(undo, 'the toast has no time limit (2.2.1)').toBeVisible();
    const { stops } = await hiddenFocusStops(page);
    expect(
      stops.some(stop => stop.includes('Ångra')),
      'the Tab order reaches the toast',
    ).toBe(true);
    await undo.focus();
    await page.keyboard.press('Enter');
    // The item is back in its pile.
    await expect(page.getByRole('table', { name: 'Att agera på' }).locator('#work-fakturor')).toBeVisible();
  });

  test('a name on a tool’s page leads to its own page, and Back hands the focus back to the name (D126 rule 1)', async ({
    page,
    api,
  }) => {
    // Nothing opens over the page (rule 3): the row's name is the link to its contact card's page, the tool the way back.
    api.menu = menuRows;
    await open(page, '/tools/phonebook.directory');
    const trigger = page.getByRole('link', { name: 'Anna Lindqvist' });
    await trigger.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/^[^?]*\/tools\/phonebook\.person\?/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goBack();
    await expect(trigger).toBeFocused();
  });

  test('Esc closes the conversation and focus stays in the row', async ({ page, api: _ }) => {
    // On the conversation's own page: a question on Hem's line is answered under the line (D138 item 9).
    await open(page, '/conversations/new');
    const input = composer(page);
    await input.fill('Vem är på plats?');
    await input.press('Enter');
    await expect(answer(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(answer(page)).toBeHidden();
    await expect(input).toBeFocused();
  });
});

/**
 * Ctrl+K or ⌘K (D167 item 3): outside a conversation it opens the band's palette "Sök eller fråga", where it used to take
 * the focus to Start's line; on a conversation's page it keeps starting a new conversation (the conversation's own keys).
 * The palette itself is `search.spec.ts`'s.
 */
test.describe('2.1.1 the shortcut', () => {
  test('on Start it opens the palette, not Start’s line, and Esc gives the focus back where it was', async ({
    page,
    api: _,
  }) => {
    await open(page, '/');
    const line = page.getByRole('textbox', { name: 'Fråga assistenten' });
    const row = page.locator('#work-fakturor').getByRole('link');
    await row.focus();
    await page.keyboard.press('ControlOrMeta+k');
    const dialog = palette(page);
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('combobox')).toBeFocused();
    await expect(line).not.toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(row).toBeFocused();
  });

  test('on a conversation’s page it starts a new conversation and opens no palette', async ({ page, api: _ }) => {
    await open(page, '/conversations/fraga');
    await expect(page.getByRole('heading', { level: 1, name: 'Vem är på plats i dag?' })).toBeVisible();
    await page.keyboard.press('ControlOrMeta+k');
    await expect(page).toHaveURL('/');
    await expect(palette(page)).toHaveCount(0);
  });
});

test.describe('D26 the sources beside a conversation (D116)', () => {
  test('the sources opened beside a conversation are their own page, and the keyboard follows the way back to the conversation', async ({
    page,
    api: _,
  }) => {
    // The hits are rows: a list is a page, never the panel, so the address that opened them beside the conversation
    // leads to the search's page. A passage no longer goes into that conversation's box from here.
    await open(
      page,
      '/conversations/fraga?open=clew.search&open-title=K%C3%A4llor&open-input=%7B%22query%22%3A%22fall%22%7D',
    );
    await expect(page).toHaveURL(/^[^?]*\/tools\/clew\.search\?.*&from=%2Fconversations%2Ffraga$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);
    const main = page.getByRole('main');
    const rows = main.getByRole('list', { name: 'Källor' }).getByRole('listitem');
    await expect(rows).toHaveCount(3);
    await expect(main.getByRole('button', { name: 'Lägg till i samtalet' })).toHaveCount(0);
    const back = main.getByRole('link', { name: 'Samtalet' });
    await expect(back).toHaveAttribute('href', '/conversations/fraga');
    // The way back is a link the keyboard follows to the conversation.
    await back.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL('/conversations/fraga');
  });
});

test.describe('D29 the Inte nu picker', () => {
  test('every row says when the card comes back, and the free text has a label and a live answer', async ({
    page,
    api: _,
  }) => {
    // The work item's one time action is a sub-menu of its "Fler åtgärder" in Att göra's reading pane (D126 rule 2).
    await open(page, '/todo?item=fakturor');
    await openInteNu(page);
    const menu = page.getByRole('menu', { name: 'Inte nu' });
    await expect(menu).toBeVisible();
    for (const row of [
      'Om en timme',
      'Efter lunch',
      'I morgon',
      'Nästa vecka',
      'När jag är tillbaka från Ledningsgrupp',
    ])
      await expect(menu.getByRole('menuitem', { name: new RegExp('^' + row) })).toBeVisible();
    await expect(menu.getByText('06:00 · i genomgången')).toBeVisible();
    await menu.getByRole('menuitem', { name: /^Skriv själv/ }).click();
    // The card is open in the panel, a dialog too at this width: the picker's own dialog is the one meant.
    const dialog = page.getByRole('dialog', { name: 'När ska jag ta upp det igen?' });
    await expect(dialog).toBeVisible();
    const field = dialog.getByRole('textbox', { name: 'När?' });
    await field.fill('fredag kl 9');
    await expect(dialog.getByRole('button', { name: /^Ta upp fre 09:00/ })).toBeEnabled();
    await field.fill('när grisarna flyger');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(dialog.getByRole('button', { name: /^Ta upp/ })).toBeDisabled();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    // The focus goes back to the item's menu, where the picker was opened from (2.4.3).
    await expect(readingPane(page).getByRole('button', { name: 'Fler åtgärder' })).toBeFocused();
  });
});

test.describe('D97 a hit about a person', () => {
  test('one hit per person, its name a link to them, the sources that answered at the end of its line, and no axe violations', async ({
    page,
    api: _,
  }) => {
    // No source answers a subject on a hit yet: the suite's search does, merged from two sources (artboard P).
    await page.route('**/api/cap/clew.search*', route => route.fulfill({ json: { output: mergedSearch } }));
    const input = encodeURIComponent(JSON.stringify({ query: 'byström' }));
    await open(page, `/tools/clew.search?input=${input}&title=K%C3%A4llor&from=%2F`);
    const hits = page.getByRole('main').getByRole('list', { name: 'Källor' }).getByRole('listitem');
    await expect(hits).toHaveCount(2);
    const person = hits.nth(0);
    const name = person.getByRole('link', { name: 'Johan Byström', exact: true });
    // The search's own page is the way back (D116), without a way back of its own.
    await expect(name).toHaveAttribute('href', /^\/people\/johan\?from=%2Ftools%2Fclew\.search%3Finput%3D/);
    await expect(person.getByText('Telefonboken · Personalsystemet', { exact: true })).toBeVisible();
    // The hit leads to the person instead of one source's record: no contact card, no link out.
    await expect(person.getByRole('link', { name: 'Kontaktkort' })).toHaveCount(0);
    await expect(person.getByRole('link', { name: /Öppna/ })).toHaveCount(0);
    // The page has no conversation's box beside it: no hit goes into a conversation from here (D112 item 7).
    await expect(person.getByRole('button', { name: 'Lägg till i samtalet' })).toHaveCount(0);
    // A document from one source is drawn as before.
    const document = hits.nth(1);
    await expect(document.getByRole('link', { name: 'Öppna' })).toHaveAttribute(
      'href',
      'https://intra.example/rutin-samtal',
    );
    await expect(document.getByText(/^Intranätet\s·\sHR-avdelningen/)).toBeVisible();
    await expectNoAxeViolations(page);
    await name.focus();
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/people\/johan\?from=/);
    await expect(page.getByRole('heading', { level: 1, name: 'Johan Byström' })).toBeVisible();
  });
});
