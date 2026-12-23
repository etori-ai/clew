import type { RefObject } from 'react';
import type { EntrancePageReading } from '@clew/contracts/entrances';
import { DropdownMenu, DropdownMenuItem, HStack, LayoutPanel, Outline, Text, VStack } from '@clew/ui';
import { pageMenu } from '../../entrance-page';
import { goToPart } from './go-to-part';

/** The menu's words, and its landmark's name (boards 12b and 29). */
export const ON_THIS_PAGE = 'På den här sidan';
/** The panel the menu stands in before the column (board 12b), as wide as Administration's sections. */
const MENU_WIDTH = 240;

type Entries = EntrancePageReading['blocks'];

/**
 * A guidance page's own menu of its parts (board 12b): "På den här sidan" over Astryx's `Outline`, its links in the
 * order of the parts by their short names. A link scrolls to its part and gives the heading the focus (the `Outline`'s
 * own behaviour), and the part in view is marked as the page scrolls, by whatever scrolls the page (`scroller` where that
 * is not the menu's nearest scrolling ancestor). Nothing when the page has no part. It reads no router, query or session,
 * so the page's editor draws it in its preview as the page does.
 */
export function PageMenu({
  entries,
  scroller,
}: {
  entries: Entries;
  scroller?: RefObject<HTMLElement | null> | undefined;
}) {
  const items = pageMenu(entries);
  if (!items.length) return null;
  return (
    <VStack gap={3}>
      <Text type="eyebrow">{ON_THIS_PAGE}</Text>
      <Outline items={items} label={ON_THIS_PAGE} {...(scroller ? { scrollContainerRef: scroller } : {})} />
    </VStack>
  );
}

/**
 * The menu on a wide window (board 12b): in a panel before the page's column, where Administration has its sections.
 * The page scrolls as one (D130 item 8 as amended 2026-11-21), so the panel scrolls with it.
 */
export function PageMenuPanel({ entries }: { entries: Entries }) {
  return (
    <LayoutPanel width={MENU_WIDTH} padding={5} hasDivider>
      <PageMenu entries={entries} />
    </LayoutPanel>
  );
}

/**
 * The same menu on a phone (board 29): a button under the title that opens the list of parts. A choice takes the reader
 * to the part and gives its heading the focus, once the menu has given the focus back to its button as it closes. It
 * does not stay in view while the page scrolls (the board's note: that would be a new job for the page frame's
 * sticking row, and a decision). Nothing when the page has no part.
 */
export function PageMenuButton({ entries }: { entries: Entries }) {
  const items = pageMenu(entries);
  if (!items.length) return null;
  return (
    <HStack>
      <DropdownMenu button={{ label: ON_THIS_PAGE, variant: 'secondary' }}>
        {items.map(part => (
          <DropdownMenuItem
            key={part.id}
            label={part.label}
            onClick={() => requestAnimationFrame(() => requestAnimationFrame(() => goToPart(part.id)))}
          />
        ))}
      </DropdownMenu>
    </HStack>
  );
}
