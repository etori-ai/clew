import type { RefObject } from 'react';
import { DropdownMenu, DropdownMenuItem, HStack, LayoutPanel, Outline, Text, VStack } from '@clew/ui';
import { goToPart } from './go-to-part';

/** The menu's words, and its landmark's name (boards 12b and 29). */
export const ON_THIS_PAGE = 'På den här sidan';
/** The panel the menu stands in before the column (board 12b), as wide as Administration's sections. */
const MENU_WIDTH = 240;
/**
 * Where a part's heading comes to rest once its link is followed, and where it counts as the part in view: the column's
 * own inset (24 px) under the top of what scrolls, as the first part stands under the page's top, not against its edge.
 */
const LANDING = 24;

type MenuItem = { id: string; label: string; level: 2 };

/**
 * A guidance page's own menu of its parts on a wide window (board 12b): Astryx's `Outline` in a panel before the column,
 * under "På den här sidan", its links in the order of the parts by their short names. A link scrolls to its part and
 * gives the heading the focus (the `Outline`'s own behaviour), and the part in view is marked as the column scrolls:
 * `scroller` is the column's own scroller where it has one, else the `Outline` finds the page's.
 */
export function PageMenuPanel({
  items,
  scroller,
}: {
  items: readonly MenuItem[];
  scroller?: RefObject<HTMLDivElement | null> | undefined;
}) {
  return (
    <LayoutPanel width={MENU_WIDTH} padding={5} hasDivider>
      <VStack gap={3}>
        <Text type="eyebrow">{ON_THIS_PAGE}</Text>
        <Outline
          items={[...items]}
          label={ON_THIS_PAGE}
          offset={LANDING}
          {...(scroller ? { scrollContainerRef: scroller } : {})}
        />
      </VStack>
    </LayoutPanel>
  );
}

/**
 * The same menu on a phone (board 29): a button under the title that opens the list of parts. A choice takes the reader
 * to the part and gives its heading the focus, once the menu has given the focus back to its button as it closes. It
 * does not stay in view while the page scrolls (the board's note: that would be a new job for the page frame's
 * sticking row, and a decision).
 */
export function PageMenuButton({ items }: { items: readonly MenuItem[] }) {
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
