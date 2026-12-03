import type { Page } from '@playwright/test';
import { composer, expect, expectNoAxeViolations, narrow, open, reflowProblems, test, type MockApi } from './support';

/**
 * A conversation with nothing beside it scrolls as one page (product owner, 2026-12-03): the header's rows, the way back
 * and the title scroll away with the transcript, and the box stays docked at the window's foot, where it is reached by
 * pointer and by keyboard. On a short window nothing is docked and the page scrolls as one with the box at its end
 * (1.4.10). With the box docked the page has no footer, which the box would stand over; on a short window the footer
 * follows the box, as on every page that scrolls as one.
 */
const sizes = [
  ['1440 × 900', { width: 1440, height: 900 }],
  ['320 px wide', narrow],
  ['256 px high', { width: 1280, height: 256 }],
] as const;
const LAST = 'Svar 12. Uppgifterna kommer från personallistan.';

/** The suite's conversation "fraga", twelve exchanges long. */
function long(api: MockApi) {
  const question = api.threads.find(t => t.id === 'fraga')!;
  const turns = Array.from({ length: 12 }, (_, i) =>
    question.messages.map(m => ({
      ...m,
      id: `${m.id}-${i}`,
      body:
        m.role === 'assistant'
          ? `Svar ${i + 1}. Uppgifterna kommer från personallistan.`
          : `Fråga ${i + 1}. Vilka är på plats i dag?`,
    })),
  ).flat();
  api.threads = [{ ...question, messages: turns }];
}
const title = (page: Page) => page.getByRole('main').getByRole('heading', { level: 1 }).first();

for (const [name, size] of sizes)
  test(`a long conversation at ${name} scrolls as one page: the title scrolls away, the box stays within reach, nothing is cut`, async ({
    page,
    api,
  }) => {
    await page.setViewportSize(size);
    long(api);
    await open(page, '/conversations/fraga');
    await expect(title(page)).toBeAttached();
    const last = page.getByText(LAST, { exact: true });
    await last.scrollIntoViewIfNeeded();
    await expect(last).toBeInViewport();
    // What scrolls is the shell's column: the title has gone with the transcript.
    await expect(title(page)).not.toBeInViewport();
    const box = composer(page);
    if (size.height > 256) {
      // Docked at the window's foot, whole, while the transcript scrolls under it.
      await expect(box).toBeInViewport({ ratio: 1 });
      const [field, end] = [(await box.boundingBox())!, (await last.boundingBox())!];
      expect(field.y + field.height).toBeLessThanOrEqual(size.height);
      expect(end.y + end.height).toBeLessThanOrEqual(field.y);
    } else {
      // On a short window the box is the page's end, reached by scrolling to it.
      await box.scrollIntoViewIfNeeded();
      await expect(box).toBeInViewport();
    }
    // Reached by pointer (nothing stands over it) and by keyboard from the transcript's end.
    await box.click();
    await expect(box).toBeFocused();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect(box).toBeFocused();
    const footer = page.getByRole('main').getByRole('region', { name: 'Sidfot', exact: true });
    if (size.height > 256) await expect(footer).toHaveCount(0);
    else {
      // Nothing docked: the footer comes after the box, under it.
      const [field, foot] = [(await box.boundingBox())!, (await footer.boundingBox())!];
      expect(foot.y).toBeGreaterThanOrEqual(field.y + field.height);
    }
    expect(await reflowProblems(page)).toEqual([]);
    await expectNoAxeViolations(page);
  });
