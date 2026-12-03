import type { ReactNode } from 'react';
import type { MenuIcon } from '@clew/contracts';
import { Badge } from '@astryxdesign/core/Badge';
import { Icon } from '@astryxdesign/core/Icon';
import { HStack } from '@astryxdesign/core/Layout';
import { Text } from '@astryxdesign/core/Text';
import {
  BellIcon,
  BookOpenIcon,
  ChartBarIcon,
  DocumentTextIcon,
  LinkIcon,
  PhoneIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';

/**
 * Clew's icons (D40, D41): a connector names one for its row in the menu or for its area, Clew draws it. Astryx's
 * semantic names cover the search, the clock and the calendar; the rest are Heroicons outline components handed over as
 * SVG components, the documented way for an icon outside the semantic list (`astryx docs icons custom-icons`), as
 * `AtSymbolIcon` already is.
 */
export const clewIcon = {
  phone: PhoneIcon,
  people: UsersIcon,
  book: BookOpenIcon,
  document: DocumentTextIcon,
  chart: ChartBarIcon,
  link: LinkIcon,
  bell: BellIcon,
  search: 'search',
  clock: 'clock',
  calendar: 'calendar',
} as const satisfies Record<MenuIcon, unknown>;

/**
 * The area mark's chip (D71 as amended by D167): Astryx's grey badge with the area's icon and its word. A category has
 * no colour, so every system's chip and Clew's own look the same and the word says which. Above a card's title, in a
 * view's header, in a figure's corner.
 */
export function AreaChip({ icon, label }: { icon?: MenuIcon; label: string }) {
  return <Badge variant="neutral" icon={icon ? <Icon icon={clewIcon[icon]} size="sm" /> : undefined} label={label} />;
}
/**
 * The area mark on its own (D71), at the start of a pane's header beside a conversation: the grey badge with the area's
 * icon, as on the chip. The source line next to it says the area and the system in words, so the mark is decoration and
 * hidden from assistive technology. An area without an icon draws none.
 */
export function AreaMark({ icon }: { icon?: MenuIcon | undefined }) {
  return icon ? <Badge variant="neutral" icon={<Icon icon={clewIcon[icon]} size="sm" />} label="" aria-hidden /> : null;
}
/** The area mark in a row (D71): the area's icon in secondary at the start of the meta line, always followed by the word. */
export function AreaGlyph({ icon }: { icon?: MenuIcon }) {
  return icon ? <Icon icon={clewIcon[icon]} color="secondary" size="sm" /> : null;
}
/**
 * A row's meta line with its glyph first (D71): the icon, then the words in supporting. The two never part: the words
 * wrap under themselves beside the icon, and a status badge goes after this line, never inside it.
 */
export function AreaLine({ icon, children }: { icon?: MenuIcon; children: ReactNode }) {
  return (
    <HStack gap={1.5} vAlign="start">
      <AreaGlyph icon={icon} />
      <Text type="supporting">{children}</Text>
    </HStack>
  );
}
