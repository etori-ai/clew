// The editing workspace as Astryx's page template `editor` has it: a side panel with two
// tabs beside a live canvas. A thing is added from the first tab, selected on the canvas, and edited in the second;
// its order is changed by buttons. The template's own styles are kept as they are there: the ring on the selected
// card and the canvas's width, which Astryx has no prop for.
import type { CSSProperties, ReactNode } from 'react';
import {
  Card,
  Divider,
  Icon,
  LayoutPanel,
  Section,
  SegmentedControl,
  SegmentedControlItem,
  Tab,
  TabList,
  Toolbar,
  VStack,
} from '@clew/ui';
import { ComputerDesktopIcon, DevicePhoneMobileIcon, DeviceTabletIcon } from '@heroicons/react/24/outline';

const nothing = () => {};
export const PANEL = 340;

/** The side panel: the size the canvas is shown at, the two tabs, and the chosen tab's content. */
export function EditorPanel({
  tabs,
  tab,
  label,
  children,
}: {
  tabs: [string, string];
  tab: 0 | 1;
  label: string;
  children: ReactNode;
}) {
  return (
    <LayoutPanel width={PANEL} padding={0} hasDivider role="complementary" label={label}>
      <VStack gap={4}>
        <Section variant="transparent" padding={4}>
          <Toolbar
            label="Visningsstorlek"
            startContent={
              <SegmentedControl label="Visningsstorlek" value="desktop" onChange={nothing}>
                <SegmentedControlItem
                  value="desktop"
                  label="Dator"
                  icon={<Icon icon={ComputerDesktopIcon} size="sm" />}
                  isLabelHidden
                />
                <SegmentedControlItem
                  value="tablet"
                  label="Platta"
                  icon={<Icon icon={DeviceTabletIcon} size="sm" />}
                  isLabelHidden
                />
                <SegmentedControlItem
                  value="phone"
                  label="Telefon"
                  icon={<Icon icon={DevicePhoneMobileIcon} size="sm" />}
                  isLabelHidden
                />
              </SegmentedControl>
            }
          />
        </Section>
        <VStack gap={0}>
          <TabList layout="fill" value={String(tab)} onChange={nothing}>
            <Tab value="0" label={tabs[0]} />
            <Tab value="1" label={tabs[1]} />
          </TabList>
          <Divider />
        </VStack>
        <Section variant="transparent" padding={4}>
          {children}
        </Section>
      </VStack>
    </LayoutPanel>
  );
}

const ring: CSSProperties = { outline: '2px solid', outlineColor: 'var(--color-border-blue)', outlineOffset: -2 };
/** One thing on the canvas: a card that is selected by a click, with the template's ring when it is. */
export function Selectable({
  selected = false,
  padding = 4,
  children,
}: {
  selected?: boolean;
  padding?: number;
  children: ReactNode;
}) {
  return (
    <Card padding={padding} style={{ cursor: 'pointer', ...(selected ? ring : null) }} onClick={nothing}>
      {children}
    </Card>
  );
}

/** The canvas: what is being edited, drawn as its reader meets it, at the chosen width. */
export function Canvas({ children, gap = 4 }: { children: ReactNode; gap?: number }) {
  return (
    <VStack gap={gap} style={{ maxWidth: 900, width: '100%', marginInline: 'auto' }}>
      {children}
    </VStack>
  );
}
