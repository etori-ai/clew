import { desktop, expect, open, openSearch, phone, test } from './support';
import type { Page } from '@playwright/test';

/**
 * What a finger can reach and what is drawn shorter than `floor`. A link inside a sentence is exempt, as WCAG 2.5.8 says.
 * A checkbox's row is its label and a field's box is around its input, so those are what is measured. A tile's button is a
 * one-pixel element stretched over its card, and Switch and InfoTip carry Astryx's own touch layer that reaches 44 px.
 */
const shortTargets = (page: Page) =>
  page.evaluate(() =>
    [
      ...document.querySelectorAll<HTMLElement>(
        'a[href], button, [role="button"], [role="switch"], [role="tab"], [role="radio"], input, textarea, select',
      ),
    ]
      .filter(
        el =>
          el.checkVisibility() &&
          el.getAttribute('role') !== 'switch' &&
          el.getAttribute('aria-label') !== 'Så här hör jag av mig',
      )
      .filter(el => !(el.tagName === 'A' && el.closest('p, li')?.textContent?.trim() !== el.textContent?.trim()))
      .map(el => {
        const box =
          el.closest('label') ??
          el.closest('.astryx-item') ??
          (el.matches('input, textarea') ? el.parentElement!.parentElement! : el);
        return {
          name: (el.getAttribute('aria-label') || el.textContent || el.tagName).trim().slice(0, 40),
          height: Math.round(box.getBoundingClientRect().height),
        };
      })
      .filter(target => target.height > 1 && target.height < 44),
  );

test.describe('a finger reaches every control at 44 px (docs/history/handover.md §6)', () => {
  test.use({ viewport: phone, hasTouch: true, isMobile: true });

  // D74, amended 2026-11-23: the title on a line of its own, then the controls as two rows, the steps with the view menu
  // and Förslag with Ny bokning. It holds in each view (the view menu is widest in the month) and at 360 px, the
  // narrowest of the common phones; at 320 px the controls may wrap to a third row, which the reflow specs cover.
  // The door "Fråga om sidan" is its mark alone at the end of the title's line, 44 px, and adds no row (D138 as amended
  // 2026-11-20, D167 item 5).
  for (const width of [phone.width, 360])
    for (const [path, calendar] of [
      ['/calendar', /^Vecka 45/],
      ['/calendar?view=day', 'Onsdag 4 november'],
      ['/calendar?view=month', 'November 2026'],
    ] as const)
      test(`the calendar's head on ${path} has Fråga om sidan on its title's line and stays two rows of controls at ${width} px`, async ({
        page,
        api: _,
      }) => {
        const where = `${path} at ${width} px`;
        await page.setViewportSize({ ...phone, width });
        await open(page, path);
        const controls = [
          page.getByRole('group', { name: /^Byt / }),
          page.getByRole('button', { name: /^Vy: / }),
          page.getByRole('button', { name: /^Förslag/ }),
          page.getByRole('button', { name: 'Ny bokning' }),
        ];
        for (const control of controls) await expect(control, where).toBeVisible();
        const tops = await Promise.all(controls.map(async control => Math.round((await control.boundingBox())!.y)));
        expect([...new Set(tops)], where).toHaveLength(2);
        const title = (await page.getByRole('heading', { level: 1 }).boundingBox())!;
        const door = (await page
          .getByRole('main')
          .getByRole('button', { name: 'Fråga om sidan', exact: true })
          .boundingBox())!;
        expect(door.height, where).toBeGreaterThanOrEqual(44);
        expect(door.width, where).toBeGreaterThanOrEqual(44);
        expect(door.y, `Fråga om sidan is on the title’s line, ${where}`).toBeLessThanOrEqual(title.y);
        expect(door.y + door.height, where).toBeGreaterThanOrEqual(title.y + title.height);
        expect(Math.min(...tops), `the controls stand under it, ${where}`).toBeGreaterThanOrEqual(
          Math.round(door.y + door.height),
        );
        // Measured from the shell's bar, not from the top of the screen: the bar is the shared header's heading row
        // since D88 (61 px with the bell and the person at touch size), and its height is not the calendar's. The
        // frame's inset (24 px), the trail every page but Start opens with again (28 and 12 under it, D167 item 3), the
        // title's line as high as the door on it (44 and 8), two rows of 44 px controls with the 8 px between them, the
        // head's foot (24 and its rule) and the column's inset (24) are 261 px; a third row would make it 313.
        const list = await page.getByRole('group', { name: calendar }).boundingBox();
        const bar = await page.getByRole('banner').boundingBox();
        expect(list!.y - (bar!.y + bar!.height), where).toBeLessThan(280);
      });

  for (const path of [
    '/',
    '/todo',
    '/todo?area=personal',
    '/todo?tab=waiting',
    '/todo?tab=done',
    '/todo?item=fakturor',
    '/calendar',
  ])
    test(`on ${path}`, async ({ page, api: _ }) => {
      await open(page, path);
      expect(await shortTargets(page)).toEqual([]);
    });

  // Without a header connector the band has no "Meny" (D167 item 3): the search's icon opens the palette, the way to
  // every page, and each of its rows is a target of its own.
  test('in the palette the band’s search icon opens', async ({ page, api: _ }) => {
    await open(page, '/');
    await expect(page.getByRole('button', { name: 'Meny', exact: true })).toHaveCount(0);
    const dialog = await openSearch(page);
    // The palette grows in from a slightly smaller scale (Astryx's dialog entrance), and a row measured on the way is
    // that much shorter than it stands (42 of 44 px): the rows are measured once the entrance has ended.
    await dialog.evaluate(el =>
      Promise.all(
        el
          .getAnimations({ subtree: true })
          .filter(a => a.effect?.getComputedTiming().endTime !== Infinity)
          .map(a => a.finished),
      ),
    );
    expect(await shortTargets(page)).toEqual([]);
    const rows = await dialog.getByRole('option').evaluateAll(els =>
      els.map(el => ({
        name: (el.textContent ?? '').trim().slice(0, 40),
        height: Math.round(el.getBoundingClientRect().height),
      })),
    );
    expect(rows.length).toBeGreaterThan(1);
    expect(rows.filter(row => row.height < 44)).toEqual([]);
  });

  test('in the administration', async ({ page, api }) => {
    api.admin = true;
    for (const path of ['/admin/connectors', '/admin/connectors/hello', '/admin/models']) {
      await open(page, path);
      expect(await shortTargets(page)).toEqual([]);
    }
  });

  // An option is an Astryx Item inside its row, so the theme's 44 px for `item` under a coarse pointer reaches it and
  // the row needs no rule of its own (52 px with the row's padding, measured 2026-11-13 on Astryx 0.7.13).
  test("a selector's options are 44 px rows", async ({ page, api }) => {
    api.admin = true;
    await open(page, '/admin/users');
    await page.getByRole('combobox', { name: 'Roll' }).click();
    const options = page.getByRole('option');
    await expect(options.first()).toBeVisible();
    const heights = await options.evaluateAll(els => els.map(el => Math.round(el.getBoundingClientRect().height)));
    expect(heights.length).toBeGreaterThan(1);
    expect(heights.filter(height => height < 44)).toEqual([]);
  });
});

test.describe('a mouse', () => {
  test.use({ viewport: desktop });

  test('keeps the compact controls the screens were drawn with', async ({ page, api: _ }) => {
    await open(page, '/todo');
    await expect(page.getByRole('button', { name: 'Alla system' })).toHaveCSS('height', '32px');
  });
});
