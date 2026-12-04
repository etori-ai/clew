import type { Locator, Page } from '@playwright/test';
import type { SiteHeaderView } from '@clew/contracts';
import { SITE, expect, expectNoAxeViolations, heading, narrow, open, reflowProblems, tabTo, test } from './support';

/**
 * The footer at the foot of every page (D167 items 1 and 9): the header's holder gives its columns with its places (D88),
 * and the installation's name is its last line, alone without a holder. Astryx's `AppShell` scrolls the page inside its
 * `main`, and the footer scrolls with the page, so it is a region named "Sidfot" there and not a `contentinfo`, which
 * would not be a landmark of the page's top level inside `main`. In the light appearance it is the band's colour; in the
 * dark one darker than the page, with a line over it. A fixed work surface has none.
 */
const wide = { width: 1440, height: 900 };
const main = (page: Page) => page.getByRole('main');
const foot = (page: Page) => main(page).getByRole('region', { name: 'Sidfot', exact: true });
const COLUMNS = ['Kontakt', 'Besök', 'Om intranätet'];

/** The header's holder's answer with three columns, as the intranet fixture gives them. */
const withFooter = (): SiteHeaderView => ({
  menu: {
    version: 1,
    site: { name: 'Intranätet', href: '/' },
    items: [
      { id: 'start', label: 'Start', href: '/' },
      { id: 'organisation', label: 'Organisation', href: 'https://intranat.example.se/organisation' },
    ],
  },
  logo: null,
  footer: {
    columns: [
      {
        title: 'Kontakt',
        lines: [{ text: 'Kontaktcenter, vardagar 8–17' }, { text: 'IT-servicedesk', href: '/intranat/it' }],
      },
      {
        title: 'Besök',
        lines: [{ text: 'Kommunhuset, entréplan' }, { text: 'Hitta hit', href: 'https://intranat.example.se/hitta' }],
      },
      {
        title: 'Om intranätet',
        lines: [
          { text: 'Om webbplatsen', href: 'https://intranat.example.se/om' },
          { text: 'Redaktionen svarar inom två arbetsdagar' },
        ],
      },
    ],
  },
  source: { id: 'intranet', label: 'Intranätet' },
});

/** The colour the element stands on: its own, or the nearest ancestor's that paints one. */
const painted = (target: Locator) =>
  target.evaluate(element => {
    for (let node: Element | null = element; node; node = node.parentElement) {
      const colour = getComputedStyle(node).backgroundColor;
      if (colour !== 'rgba(0, 0, 0, 0)') return colour;
    }
    return 'none';
  });
/** The relative luminance of an `rgb()` colour (WCAG 2.2). */
const luminance = (colour: string) => {
  const [r, g, b] = (colour.match(/\d+(\.\d+)?/g) ?? [])
    .slice(0, 3)
    .map(Number)
    .map(c => c / 255);
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  return 0.2126 * linear(r!) + 0.7152 * linear(g!) + 0.0722 * linear(b!);
};

test.describe('the footer', () => {
  test.use({ viewport: wide });

  test('at the foot of a page that scrolls as one: a region inside main with the holder’s columns as headed lists, then the installation’s name; no contentinfo; no axe violations', async ({
    page,
    api,
  }) => {
    api.header = withFooter();
    await open(page, '/');
    const footer = foot(page);
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toBeVisible();
    // Inside the scrolling `main`, so a region by name; a `contentinfo` there would be none of the page's top level.
    await expect(page.getByRole('contentinfo')).toHaveCount(0);
    // Headings of the page's second level, drawn smaller (`aria-level`, which Playwright's role engine does not read).
    await expect(heading(footer, 2)).toHaveText(COLUMNS);
    // Each column is a list named by its heading: a line with an address is a link, the others text.
    await expect(footer.getByRole('list', { name: 'Kontakt' }).getByRole('listitem')).toHaveText([
      'Kontaktcenter, vardagar 8–17',
      'IT-servicedesk',
    ]);
    await expect(footer.getByRole('link', { name: 'IT-servicedesk' })).toHaveAttribute('href', '/intranat/it');
    await expect(footer.getByRole('link', { name: 'Hitta hit' })).toHaveAttribute(
      'href',
      'https://intranat.example.se/hitta',
    );
    await expect(footer.getByRole('link')).toHaveCount(3);
    await expect(footer.getByText(SITE, { exact: true })).toBeVisible();
    // The columns side by side on a wide window, in the order given.
    const boxes = await Promise.all(COLUMNS.map(name => footer.getByRole('heading', { name }).boundingBox()));
    expect(boxes.map(b => Math.round(b!.y))).toEqual(Array(3).fill(Math.round(boxes[0]!.y)));
    expect(boxes[0]!.x).toBeLessThan(boxes[1]!.x);
    // Its colour runs the window's width under the page, and the page's scroll ends with it.
    const ground = await footer.evaluate(element => {
      let node: Element | null = element;
      while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement;
      return node!.getBoundingClientRect().width;
    });
    expect(ground).toBeGreaterThanOrEqual(wide.width - 20);
    const end = await main(page).evaluate(root => root.scrollHeight - root.scrollTop - root.clientHeight);
    expect(end).toBeLessThanOrEqual(1);
    const [box, scroller] = [(await footer.boundingBox())!, (await main(page).boundingBox())!];
    expect(Math.abs(box.y + box.height - (scroller.y + scroller.height))).toBeLessThanOrEqual(1);
    // In the light appearance it is the band's colour.
    expect(await painted(footer)).toBe(await painted(page.getByRole('banner').getByRole('link').first()));
    // The keyboard reaches its links after the page.
    await tabTo(page, footer.getByRole('link', { name: 'IT-servicedesk' }), 200);
    await expectNoAxeViolations(page);
  });

  test('without a holder, the installation’s name alone, at the foot of a short page', async ({ page, api }) => {
    void api;
    await open(page, '/');
    const footer = foot(page);
    await footer.scrollIntoViewIfNeeded();
    await expect(footer).toHaveText(SITE);
    await expect(footer.getByRole('heading')).toHaveCount(0);
    await expect(footer.getByRole('list')).toHaveCount(0);
    await expectNoAxeViolations(page);
  });

  test('a fixed work surface has none: Kalender, whose grid takes the window', async ({ page, api }) => {
    api.header = withFooter();
    await open(page, '/calendar');
    await expect(main(page).getByRole('heading', { level: 1 }).first()).toBeVisible();
    await expect(foot(page)).toHaveCount(0);
  });

  test('in the dark appearance it is darker than the page, with a line over it; no axe violations', async ({
    page,
    api,
  }) => {
    api.header = withFooter();
    await page.emulateMedia({ colorScheme: 'dark' });
    await open(page, '/');
    const footer = foot(page);
    await footer.scrollIntoViewIfNeeded();
    const title = main(page).getByRole('heading', { level: 1 }).first();
    // The page in the dark appearance: its ground is dark.
    await expect.poll(async () => luminance(await painted(title))).toBeLessThan(0.05);
    expect(luminance(await painted(footer))).toBeLessThan(luminance(await painted(title)));
    const line = await footer.evaluate(element => {
      let node: Element | null = element;
      while (node && getComputedStyle(node).backgroundColor === 'rgba(0, 0, 0, 0)') node = node.parentElement;
      return getComputedStyle(node!).borderTopWidth;
    });
    expect(line).toBe('1px');
    await expectNoAxeViolations(page);
  });
});

test.describe('the footer at 320 px', () => {
  test.use({ viewport: narrow });

  test('its columns stand one under the other, nothing cut, no axe violations', async ({ page, api }) => {
    api.header = withFooter();
    await open(page, '/');
    const footer = foot(page);
    await footer.scrollIntoViewIfNeeded();
    const boxes = await Promise.all(COLUMNS.map(name => footer.getByRole('heading', { name }).boundingBox()));
    expect(new Set(boxes.map(b => Math.round(b!.x))).size).toBe(1);
    expect(boxes[0]!.y).toBeLessThan(boxes[1]!.y);
    expect(boxes[1]!.y).toBeLessThan(boxes[2]!.y);
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
});
