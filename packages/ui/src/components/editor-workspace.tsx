import { useId, type ReactNode } from 'react';
import { Dialog } from '@astryxdesign/core/Dialog';
import { Divider } from '@astryxdesign/core/Divider';
import { Heading } from '@astryxdesign/core/Heading';
import { Icon } from '@astryxdesign/core/Icon';
import { IconButton } from '@astryxdesign/core/IconButton';
import { HStack, Layout, LayoutContent, LayoutHeader, LayoutPanel, StackItem, VStack } from '@astryxdesign/core/Layout';
import { Section } from '@astryxdesign/core/Section';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Toolbar } from '@astryxdesign/core/Toolbar';
import { ComputerDesktopIcon, DevicePhoneMobileIcon, DeviceTabletIcon, XMarkIcon } from '@heroicons/react/24/outline';
import { READING_COLUMN } from './measures';

/**
 * The workspace a guidance page is written in (D165 step 2; canvas boards 17 and 17b), after Astryx's page template
 * `editor` (`astryx template editor`, Astryx 0.7.17): a side panel with two tabs, Block and Egenskaper, beside a live
 * canvas. A block is added from the first tab, selected on the canvas, and edited in the second, where it is seen at
 * once; its order is changed by buttons, never by dragging alone. On a phone the panel folds as the template folds it:
 * its tabs open in a dialog over the whole window, and a block selected on the canvas opens them there.
 *
 * Generic over what a block is: the page says what the tabs hold and draws each block. Made of Astryx components only,
 * and with no inline style of its own. The template writes four that "Astryx has no prop for"; each has a prop or a
 * component in the Astryx Clew runs, so none is taken (D130, "Astryx gaps", says so):
 * the selected block's ring and the pointer over it are `SelectableCard`'s own (the template's `selectedCard` and
 * `clickable`), the canvas's width is `VStack`'s `maxWidth` (the template's `canvasStyle`), the panel's width is
 * `LayoutPanel`'s `width` (the template's `style={{width: isMobile ? '100%' : 320}}`), and the workspace's height is the
 * page frame's, which pins its header and gives the panel and the canvas each a scroll of their own (the template's
 * `pageStyle`). No block is drawn with the template's circle behind an icon. No stylesheet, class, observer or media
 * query: whether the panel is folded is the page's to say (`folded`), from the window's width the app decides by.
 */

/** A block's inset inside its card on the canvas: `SelectableCard`'s padding step 4, in pixels. */
const BLOCK_INSET = 16;
/**
 * The widths the canvas is shown at. Wide, a block's card holds the reader's column (`READING_COLUMN`), so a block is
 * drawn at the width its reader gets it at; a tablet's and a phone's are the template's own (`VIEWPORT_MAX`). A board
 * (an entrance, whose reader's page is a board of sections of cards as Start is) is drawn at the whole width beside the
 * panel: `board`, which has no measure of its own.
 */
export const EDITOR_VIEWPORTS = { desktop: READING_COLUMN + 2 * BLOCK_INSET, tablet: 768, phone: 375 } as const;
export type EditorViewport = keyof typeof EDITOR_VIEWPORTS | 'board';
/** The side panel's width beside the canvas, the template's. */
export const EDITOR_PANEL_WIDTH = 320;
export type EditorTab = 'blocks' | 'properties';

/**
 * The two tabs and the chosen tab's content (the template's `editingContent`): in the panel beside the canvas, and on a
 * phone in the dialog. The tabs follow the tabs pattern (`role="tablist"`): one tab stop, the arrow keys between them,
 * and the content a tab panel named by its tab.
 */
export function EditorTabs({
  label,
  first = 'Block',
  tab,
  onTabChange,
  blocks,
  properties,
}: {
  /** What the tab list is named: "Redigera sidan". */
  label: string;
  /** The first tab's name: "Block" for a page, "Innehåll" for an entrance. */
  first?: string;
  tab: EditorTab;
  onTabChange: (tab: EditorTab) => void;
  /** The first tab: what may be added, and what the page holds in order. */
  blocks: ReactNode;
  /** The second tab, "Egenskaper": the selected block's fields. */
  properties: ReactNode;
}) {
  const ids = useId();
  const panel = `${ids}-panel`;
  return (
    <VStack gap={4}>
      <VStack gap={0}>
        <TabList
          layout="fill"
          role="tablist"
          aria-label={label}
          value={tab}
          onChange={value => onTabChange(value as EditorTab)}
        >
          <Tab value="blocks" label={first} panelId={panel} />
          <Tab value="properties" label="Egenskaper" panelId={panel} />
        </TabList>
        <Divider />
      </VStack>
      <Section
        variant="transparent"
        padding={4}
        role="tabpanel"
        id={panel}
        aria-label={tab === 'blocks' ? first : 'Egenskaper'}
      >
        {tab === 'blocks' ? blocks : properties}
      </Section>
    </VStack>
  );
}

/**
 * The side panel beside the canvas (the template's `sidebar` where the window is wide): the size the canvas is shown at,
 * over the tabs (`EditorTabs`). A region of its own, which scrolls by itself while the canvas scrolls beside it.
 */
export function EditorPanel({
  label,
  viewport,
  onViewportChange,
  wide = 'desktop',
  children,
}: {
  /** The panel's landmark name: "Redigera sidan". */
  label: string;
  viewport: EditorViewport;
  onViewportChange: (viewport: EditorViewport) => void;
  /** What "Dator" shows: the reader's column (`desktop`, a page), or the whole width (`board`, an entrance). */
  wide?: 'desktop' | 'board';
  children: ReactNode;
}) {
  return (
    <LayoutPanel width={EDITOR_PANEL_WIDTH} padding={0} hasDivider role="complementary" label={label}>
      <VStack gap={4}>
        <Section variant="transparent" padding={4}>
          <Toolbar
            label="Visningsstorlek"
            startContent={
              <SegmentedControl
                label="Visningsstorlek"
                value={viewport}
                onChange={value => onViewportChange(value as EditorViewport)}
              >
                <SegmentedControlItem
                  value={wide}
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
        {children}
      </VStack>
    </LayoutPanel>
  );
}

/**
 * The panel folded on a phone (the template's customisations dialog): the tabs over the whole window, with their name
 * and a way to close at the top. The page opens it from its head and when a block is selected on the canvas; closing
 * gives the focus back to what opened it, as every Astryx dialog does.
 */
export function EditorFold({
  isOpen,
  onOpenChange,
  title,
  children,
}: {
  isOpen: boolean;
  onOpenChange: (isOpen: boolean) => void;
  /** The dialog's heading and name: "Redigera sidan". */
  title: string;
  children: ReactNode;
}) {
  return (
    <Dialog
      isOpen={isOpen}
      onOpenChange={onOpenChange}
      variant="fullscreen"
      purpose="info"
      padding={0}
      aria-label={title}
    >
      <Layout
        height="fill"
        header={
          // The dialog has no inset of its own (the tabs run to its edges, as in the panel), so its head takes one.
          <LayoutHeader hasDivider padding={4}>
            <HStack gap={3} vAlign="center" hAlign="between">
              <Heading level={2}>{title}</Heading>
              <IconButton
                variant="ghost"
                label="Stäng"
                icon={<Icon icon={XMarkIcon} size="sm" />}
                onClick={() => onOpenChange(false)}
              />
            </HStack>
          </LayoutHeader>
        }
        content={<LayoutContent padding={0}>{children}</LayoutContent>}
      />
    </Dialog>
  );
}

/**
 * The canvas: what is being written, block by block, as its reader will meet it, at the chosen width and centred
 * (the template's canvas). A group named by `label`, of blocks that are each a selectable card (`EditorBlock`). A
 * board fills the width beside the panel.
 */
export function EditorCanvas({
  viewport,
  label,
  children,
}: {
  viewport: EditorViewport;
  label: string;
  children: ReactNode;
}) {
  return (
    <VStack hAlign="center" role="group" aria-label={label}>
      <VStack gap={3} width="100%" maxWidth={viewport === 'board' ? undefined : EDITOR_VIEWPORTS[viewport]}>
        {children}
      </VStack>
    </VStack>
  );
}

/**
 * One block on the canvas: a card that is selected by a click or by the keyboard, Astryx's `SelectableCard`, which draws
 * the ring the template draws by hand, takes one tab stop, toggles with Space and Enter, and says to assistive
 * technology whether it is the selected one (a checkbox, checked). `label` says what it is and where ("Notis, 4 av 9").
 *
 * The block is drawn as its reader meets it, but it is a picture here: what it holds is `inert`, so no link in it is
 * followed, no box ticked, no text copied and no answer chosen on the canvas, a click anywhere on it selects it, and
 * the keyboard goes from block to block rather than through each block's own controls. Its words reach a screen reader
 * through `label` and the fields in Egenskaper. `marks`, what the editor is told of the block ("Visas inte för dig"),
 * are not inert, so they are read.
 */
export function EditorBlock({
  id,
  label,
  isSelected,
  onSelectedChange,
  marks,
  inset = 4,
  isFill = false,
  handle,
  isLifted = false,
  children,
}: {
  /** The card's id, by which the page gives a block the focus (`focusEditorBlock`); none on a copy of it. */
  id?: string | undefined;
  label: string;
  isSelected: boolean;
  onSelectedChange: (isSelected: boolean) => void;
  marks?: ReactNode;
  /** The card's inset: a block's, or a key figure's tile's (5), so what it holds stands where its reader sees it. */
  inset?: 4 | 5;
  /** The card fills the height of its row, as a card in a grid of cards does. */
  isFill?: boolean;
  /**
   * A control of its own beside what the block holds, at its top end and not inert: the handle a board's card is moved
   * by from the keyboard, and the sign that it is dragged. A press on it does not select the block (Astryx's clickable
   * container leaves nested controls alone).
   */
  handle?: ReactNode;
  /** The block is the copy that follows the pointer while it is carried: drawn raised over what it passes. */
  isLifted?: boolean;
  children: ReactNode;
}) {
  const inside = (
    <VStack gap={3} inert>
      {children}
    </VStack>
  );
  return (
    <SelectableCard
      {...(id ? { id } : {})}
      label={label}
      isSelected={isSelected}
      onChange={onSelectedChange}
      padding={inset}
      elevation={isLifted ? 'high' : 'none'}
      {...(isFill ? { height: '100%' } : {})}
    >
      <VStack gap={3}>
        {handle ? (
          <HStack gap={2} vAlign="start">
            <StackItem size="fill">{inside}</StackItem>
            {handle}
          </HStack>
        ) : (
          inside
        )}
        {marks}
      </VStack>
    </SelectableCard>
  );
}

/** Gives a block on the canvas the focus: its card's own control, which a screen reader names by the block's label. */
export function focusEditorBlock(id: string) {
  document.getElementById(id)?.querySelector<HTMLInputElement>('input')?.focus();
}
