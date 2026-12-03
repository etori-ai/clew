import {
  composer,
  desktop,
  dockOf,
  expect,
  heading,
  hiddenFocusStops,
  narrow,
  open,
  openSearch,
  palette,
  reflowProblems,
  searchHit,
  short,
  snoozeFirst,
  test,
} from './support';

const routes = [
  ['start', '/'],
  ['Att göra', '/todo'],
  ['an area', '/todo?area=personal'],
  ['the log', '/todo?tab=done'],
  ['a work item', '/todo?item=fakturor'],
  ['the calendar page', '/calendar'],
] as const;

test.describe('1.4.10 reflow', () => {
  for (const viewport of [narrow, short])
    for (const [name, path] of routes)
      test(`${name} reflows at ${viewport.width}×${viewport.height}`, async ({ page, api: _ }) => {
        await page.setViewportSize(viewport);
        await open(page, path);
        expect(await reflowProblems(page)).toEqual([]);
      });

  test('an address that opened the side panel leads to the view’s page, which reflows at 320×640', async ({
    page,
    api: _,
  }) => {
    // Nothing opens over a page (D126 rule 3): the view is its own page, which must fit a phone as the panel did.
    await page.setViewportSize(narrow);
    await open(page, '/?open=hr.whoIsOn&open-title=Bemanning');
    await expect(page).toHaveURL(/^[^?]*\/tools\/hr\.whoIsOn\?/);
    await expect(heading(page, 1, 'Bemanning')).toBeVisible();
    await expect(page.getByRole('dialog')).toHaveCount(0);
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('the sources view, its own page, reflows at 320×640', async ({ page, api: _ }) => {
    await page.setViewportSize(narrow);
    await open(page, '/tools/clew.search?title=K%C3%A4llor&input=%7B%22query%22%3A%22fall%22%7D&from=%2F');
    await expect(page.getByRole('main').getByRole('list', { name: 'Källor' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('the piles and the system filter of Att göra fit a phone: every pile is a tab, every area is offered and nothing scrolls sideways', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/todo');
    // The three piles fit 320 px with their short names (board PhoneInbox), so they stay tabs.
    const tabs = page.getByRole('navigation', { name: 'Urval' });
    await expect(tabs.getByRole('link')).toHaveCount(3);
    for (const tab of await tabs.getByRole('link').all()) await expect(tab).toBeInViewport({ ratio: 1 });
    await tabs.getByRole('link', { name: /^Väntar/ }).click();
    await expect(page).toHaveURL(/\/todo\?tab=waiting$/);
    // On a phone the pile is a list of rows, not a table (D130 item 19, amended 2026-11-23).
    await expect(page.getByRole('table')).toHaveCount(0);
    await expect(page.getByRole('main').getByRole('list', { name: 'Väntar på andra', exact: true })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
    await page.getByRole('button', { name: 'Alla system' }).click();
    expect(await page.getByRole('menuitemradio').count()).toBeGreaterThanOrEqual(6);
    expect(await reflowProblems(page)).toEqual([]);
    await page.getByRole('menuitemradio', { name: 'Personal' }).click();
    await expect(page).toHaveURL(/\/todo\?tab=waiting&area=personal$/);
    expect(await reflowProblems(page)).toEqual([]);
  });

  test('a calendar week stacks its days on a phone', async ({ page, api: _ }) => {
    await page.setViewportSize(narrow);
    await open(page, '/calendar');
    const days = page.locator('h1, h2, h3, h4, h5, h6').filter({ hasText: /^(mån|tis|ons|tors|fre) \d+ nov/ });
    await expect(days).toHaveCount(5);
    expect((await days.nth(1).boundingBox())!.y).toBeGreaterThan((await days.nth(0).boundingBox())!.y);
  });

  // The band's one field (D167 item 3) is the search's icon below the header's breakpoint: at 320 px the band holds the
  // site, the icon, the bell and the person on one row that never scrolls sideways, spaced or not, on every page.
  for (const spaced of [false, true])
    for (const path of ['/', '/todo', '/calendar', '/conversations'])
      test(`at 320 px the band on ${path} holds the search’s icon in place of the field and does not scroll sideways${spaced ? ', spaced' : ''}`, async ({
        page,
        api: _,
      }) => {
        await page.setViewportSize(narrow);
        await open(page, path);
        if (spaced)
          await page.addStyleTag({
            content:
              '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
          });
        const banner = page.getByRole('banner');
        await expect(banner.getByRole('combobox', { name: 'Sök eller fråga' })).toHaveCount(0);
        await expect(banner.getByRole('button', { name: 'Sök eller fråga', exact: true })).toBeInViewport({ ratio: 1 });
        expect(await banner.evaluate(el => el.scrollWidth <= el.clientWidth + 1)).toBe(true);
        expect(await reflowProblems(page, banner)).toEqual([]);
      });

  test('at 320 px the palette the icon opens fits the window, with what is typed and its hits', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/todo');
    const dialog = await openSearch(page);
    expect(await reflowProblems(page, dialog)).toEqual([]);
    await dialog.getByRole('combobox').fill('Attestera 3 fakturor');
    await expect(searchHit(page, 'Attestera 3 fakturor, 48 200 kr')).toBeVisible();
    expect(await reflowProblems(page, palette(page))).toEqual([]);
  });
});

test.describe('1.4.12 text spacing', () => {
  for (const [name, path] of routes)
    test(`${name} survives the spacing overrides`, async ({ page, api: _ }) => {
      await page.setViewportSize(narrow);
      await open(page, path);
      await page.addStyleTag({
        content:
          '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
      });
      expect(await reflowProblems(page)).toEqual([]);
    });

  // Att göra's three piles on a phone (board PhoneInbox): each by its short word, as Astryx's TabList asks of a strip's
  // labels, so the three stand whole in the window without the strip scrolling, under the overrides too ("Agera" for
  // Att agera på, D167 item 4; the pile's whole name is the page's title).
  test('Att göra’s piles stand whole at 320 px under the spacing overrides, each by its short word', async ({
    page,
    api: _,
  }) => {
    await page.setViewportSize(narrow);
    await open(page, '/todo');
    await page.addStyleTag({
      content:
        '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }',
    });
    const piles = page.getByRole('navigation', { name: 'Urval', exact: true }).getByRole('link');
    await expect(piles).toHaveCount(3);
    for (const [i, word] of ['Agera', 'Väntar', 'Klart'].entries()) {
      await expect(piles.nth(i)).toContainText(word);
      await expect(piles.nth(i)).toBeInViewport({ ratio: 1 });
    }
    await expect(page.getByRole('heading', { level: 1, name: 'Att göra' })).toBeVisible();
    expect(await reflowProblems(page)).toEqual([]);
  });
});

test.describe('a figure tile’s whole status on Hem', () => {
  // Läget's tiles on Hem (D126, board Hem) say a figure's status in one Astryx Badge, one line, and a word wider than
  // its room would end in an ellipsis: at 320 px the tiles stand one per row, so every status of the mock ("Att agera
  // på" the longest) is drawn whole, with or without the text-spacing overrides. At 350 px, just under where two tiles
  // start, the spaced word still fits its one tile. The status is the first words of the tile's line (D130 item 9).
  const spacing =
    '* { line-height: 1.5 !important; letter-spacing: .12em !important; word-spacing: .16em !important; } p { margin-bottom: 2em !important; }';
  test('every figure tile shows its whole status at 320 px, 640 and 256 high, and spaced at 350 px', async ({
    page,
    api: _,
  }) => {
    const lage = page.getByRole('region', { name: /^Läget på/ });
    const runs = [
      ...[narrow, short].flatMap(viewport => [null, spacing].map(overrides => ({ viewport, overrides }))),
      { viewport: { width: 350, height: 640 }, overrides: spacing },
    ];
    for (const { viewport, overrides } of runs) {
      await page.setViewportSize(viewport);
      await open(page, '/');
      if (overrides) await page.addStyleTag({ content: overrides });
      // The status stands in words first in the line under the value (D130 item 9): "Bevaka · mål ≤ 4,0 % · …".
      const lines = lage.getByText(/^(Att agera på|Bevaka|Lugnt)(\s·|$)/);
      await expect(lines.first()).toBeVisible();
      const chips = await lines.evaluateAll(list =>
        list.map(el => {
          const box = el.getBoundingClientRect();
          return {
            name: /^(Att agera på|Bevaka|Lugnt)/.exec(el.textContent ?? '')![1],
            cut: el.scrollWidth > el.clientWidth + 1 || el.scrollHeight > el.clientHeight + 1,
            inside: box.left >= 0 && box.right <= document.documentElement.clientWidth,
          };
        }),
      );
      const where = `at ${viewport.width}×${viewport.height}, ${overrides ? 'spaced' : 'plain'}`;
      expect(chips.map(c => c.name).sort(), where).toEqual(['Att agera på', 'Bevaka', 'Lugnt']);
      for (const chip of chips)
        expect(chip, `${chip.name} ${where}`).toEqual({ name: chip.name, cut: false, inside: true });
      expect(await reflowProblems(page, lage)).toEqual([]);
    }
  });
});

test.describe('2.4.11 focus not obscured', () => {
  for (const viewport of [desktop, narrow, short])
    for (const path of ['/', '/todo', '/todo?item=fakturor'])
      test(`every stop on ${path} is visible at ${viewport.width}×${viewport.height}`, async ({ page, api: _ }) => {
        await page.setViewportSize(viewport);
        await open(page, path);
        const { hidden } = await hiddenFocusStops(page);
        expect(hidden).toEqual([]);
      });

  test('a toast covers no focus stop on a phone', async ({ page, api: _ }) => {
    await page.setViewportSize(narrow);
    await open(page, '/');
    await snoozeFirst(page);
    await expect(page.getByRole('region', { name: 'Aviseringar' })).toBeVisible();
    const { hidden } = await hiddenFocusStops(page);
    expect(hidden).toEqual([]);
  });

  test('the row keeps what needs the person readable on a short screen', async ({ page, api: _ }) => {
    await page.setViewportSize(short);
    await open(page, '/');
    const title = heading(page, 2, 'Att agera på');
    await title.evaluate(el => el.scrollIntoView({ block: 'start' }));
    // With 256 px of height nothing is docked (D31 item 7): the row is in the page flow and the stream has the screen.
    expect(await dockOf(page), 'the row is in the page flow').toBeNull();
    const below = await title.evaluate(el => innerHeight - el.getBoundingClientRect().bottom);
    expect(below, 'room for the stream under its heading').toBeGreaterThanOrEqual(100);
  });
});
