import './theme-variants';
import type { ReactNode } from 'react';
import { LayerProvider } from '@astryxdesign/core/Layer';
import { InternationalizationProvider } from '@astryxdesign/core/i18n';
import { AppearanceProvider } from './appearance';
import type { Branding } from './branding';
import { swedish } from './locale';
export { DocumentSurface } from './document';
export type { DocumentPosition } from './document';
export { MetricView, SeriesView, ActivityView, sharedSource } from './components/presentation';
export { CompletionMark, CompletionFeedback } from './components/completion';
// One status vocabulary (D126 item 13): the mark in a row, the badge beside a title, the notice under one.
export {
  STATUS,
  StatusBadge,
  StatusMark,
  StatusNotice,
  statusDot,
  statusText,
  type StatusKind,
  type StatusMove,
  type StatusTone,
  type StatusWords,
} from './components/status';

// Strictly Astryx: this package re-exports the components the app composes with and owns the shared providers.
export { Button } from '@astryxdesign/core/Button';
export { IconButton } from '@astryxdesign/core/IconButton';
export { Card } from '@astryxdesign/core/Card';
export { ClickableCard } from '@astryxdesign/core/ClickableCard';
export { Heading } from '@astryxdesign/core/Heading';
export { Text } from '@astryxdesign/core/Text';
export { Badge } from '@astryxdesign/core/Badge';
export { StatusDot } from '@astryxdesign/core/StatusDot';
export { ProgressBar } from '@astryxdesign/core/ProgressBar';
export { Token } from '@astryxdesign/core/Token';
export { ToggleButton, ToggleButtonGroup } from '@astryxdesign/core/ToggleButton';
export { List, ListItem } from '@astryxdesign/core/List';
// A List's rows moved by their handle, by the keys in its reorder mode or by a drag (Ingångar, D178): never by drag alone.
export { createReorderable } from '@astryxdesign/core';
export { CheckboxList, CheckboxListItem } from '@astryxdesign/core/CheckboxList';
export { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
export { Collapsible, CollapsibleGroup, useCollapsible } from '@astryxdesign/core/Collapsible';
export { Grid, GridSpan } from '@astryxdesign/core/Grid';
export { Divider } from '@astryxdesign/core/Divider';
export { Avatar } from '@astryxdesign/core/Avatar';
export { PersonAvatar } from './person-avatar';
export { AvatarGroup, AvatarGroupOverflow } from '@astryxdesign/core/AvatarGroup';
export { Icon } from '@astryxdesign/core/Icon';
export { Link, LinkProvider } from '@astryxdesign/core/Link';
export { Timestamp } from '@astryxdesign/core/Timestamp';
export { BottomSheet } from '@astryxdesign/core/BottomSheet';
export { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
export { EmptyState } from '@astryxdesign/core/EmptyState';
export {
  Layout,
  LayoutHeader,
  LayoutContent,
  LayoutFooter,
  LayoutPanel,
  VStack,
  HStack,
  Stack,
  StackItem,
} from '@astryxdesign/core/Layout';
export { SideNav, SideNavItem, SideNavSection, SideNavHeading } from '@astryxdesign/core/SideNav';
export { ResizeHandle, useResizable } from '@astryxdesign/core/Resizable';
export { percent } from '@astryxdesign/core/Resizable/utils';
export { useLayer } from '@astryxdesign/core/Layer';
export {
  DropdownMenu,
  DropdownMenuDivider,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSubMenu,
} from '@astryxdesign/core/DropdownMenu';
export { MoreMenu } from '@astryxdesign/core/MoreMenu';
export { Banner } from '@astryxdesign/core/Banner';
export { Drawer, DrawerHeader } from '@astryxdesign/core/Drawer';
export { Skeleton } from '@astryxdesign/core/Skeleton';
export { Center } from '@astryxdesign/core/Center';
export {
  ChatComposer,
  ChatComposerInput,
  ChatComposerDrawer,
  ChatDictationButton,
  ChatSendButton,
  useChatDictation,
  ChatLayout,
  ChatMessageList,
  ChatMessage,
  ChatMessageBubble,
  ChatMessageMetadata,
  ChatSystemMessage,
  ChatToolCalls,
  type ChatComposerInputHandle,
  type ChatComposerTrigger,
  type ChatComposerToken,
  type ChatToolCallItem,
} from '@astryxdesign/core/Chat';
export { Markdown } from '@astryxdesign/core/Markdown';
// A guidance page's Markdown rule as one transform of the parsed text (D178), so Astryx still draws every part itself.
export { createMarkdownPlugin } from '@astryxdesign/core/Markdown/plugins';
export { Typeahead, TypeaheadItem, createStaticSource } from '@astryxdesign/core/Typeahead';
export { CommandPalette, CommandPaletteInput } from '@astryxdesign/core/CommandPalette';
export type { SearchSource, SearchableItem } from '@astryxdesign/core/Typeahead';
export { Overlay } from '@astryxdesign/core/Overlay';
export { VisuallyHidden } from '@astryxdesign/core/VisuallyHidden';
export { Kbd } from '@astryxdesign/core/Kbd';
export { ScrollableArea } from '@astryxdesign/core/ScrollableArea';
// Astryx's toasts, through the session's own hook: each stands in the session's own toast region, which leaves with the
// session (`session.tsx`).
export { useToast } from './session';
// Administration (D23): tables, switches, dialogs, forms and tabs. Still only re-exports.
export {
  Table,
  TableHeader,
  TableBody,
  TableFooter,
  TableRow,
  TableCell,
  TableHeaderCell,
  pixel,
  proportional,
  resolveColumnWidths,
  useTableStickyColumns,
  // Row selection with a page of checkboxes and its count (the catalogue's import, D120 item 7).
  TableSelectionToolbar,
  useTableSelection,
  // Headers that sort, the order held by the page and read on the server (Kompetenssökning).
  useTableSortable,
  // A row's status in a narrow gutter: the row open in Att göra's reading pane (D126).
  useTableRowStatus,
} from '@astryxdesign/core/Table';
export type { TableColumn, TablePlugin, TableSortState } from '@astryxdesign/core/Table';
// A searchable choice of several, over a search on the server (Kompetenssökning's types).
export { Tokenizer } from '@astryxdesign/core/Tokenizer';
export type { TokenizerHandle } from '@astryxdesign/core/Tokenizer';
export { Switch } from '@astryxdesign/core/Switch';
export { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
export { AlertDialog } from '@astryxdesign/core/AlertDialog';
export { Stepper, Step } from '@astryxdesign/core/Stepper';
export { TabList, Tab, TabMenu } from '@astryxdesign/core/TabList';
export { MetadataList, MetadataListItem } from '@astryxdesign/core/MetadataList';
export { RadioList, RadioListItem } from '@astryxdesign/core/RadioList';
export { Breadcrumbs, BreadcrumbItem } from '@astryxdesign/core/Breadcrumbs';
export { Toolbar } from '@astryxdesign/core/Toolbar';
export { Pagination } from '@astryxdesign/core/Pagination';
export { TreeList, type TreeListItemData } from '@astryxdesign/core/TreeList';
export { FormLayout } from '@astryxdesign/core/FormLayout';
export { TextInput } from '@astryxdesign/core/TextInput';
export { NumberInput } from '@astryxdesign/core/NumberInput';
export { FileInput } from '@astryxdesign/core/FileInput';
// The manifest preview (D60, D97): a manifest is pasted as a document of many lines.
export { TextArea } from '@astryxdesign/core/TextArea';
export { Theme } from '@astryxdesign/core/theme';
export { InfoTip } from '@astryxdesign/core/InfoTip';
export { Code } from '@astryxdesign/core/Code';
export { Spinner } from '@astryxdesign/core/Spinner';
export { MultiSelector } from '@astryxdesign/core/MultiSelector';
export { AppShell } from '@astryxdesign/core/AppShell';
export { TopNav, TopNavHeading, TopNavItem } from '@astryxdesign/core/TopNav';
export { Section } from '@astryxdesign/core/Section';
export {
  useAnimatedLayout,
  useAnnounce,
  // A text to copy on a guidance page (D178): the copy, its moment of "Kopierad" and what a screen reader is told.
  useClipboard,
  useEntryAnimation,
  // The WAI-ARIA grid's keys and its one tab stop (Medarbetarnas kompetens, the matrix).
  useGridFocus,
  useMediaQuery,
  useStreamingText,
} from '@astryxdesign/core/hooks';
export { Lightbox } from '@astryxdesign/core/Lightbox';
// An image of evidence at its column's width, at its own proportions (the review's scanned invoice, D126).
export { AspectRatio } from '@astryxdesign/core/AspectRatio';
export type { AnimatedLayout } from '@astryxdesign/core/hooks';
// Glyphs beyond Astryx's registry come from Heroicons (MIT), the set Astryx's own templates draw with; each is named here once.
export {
  AcademicCapIcon,
  AdjustmentsHorizontalIcon,
  ArrowDownTrayIcon,
  ArrowLeftIcon,
  ArrowPathIcon,
  ArrowRightIcon,
  ArrowsPointingOutIcon,
  ArrowsRightLeftIcon,
  ArrowsUpDownIcon,
  AtSymbolIcon,
  Bars3BottomLeftIcon,
  BellIcon,
  BookOpenIcon,
  BuildingOfficeIcon,
  ChartBarIcon,
  ChatBubbleLeftIcon,
  ChatBubbleLeftRightIcon,
  CheckCircleIcon,
  ClipboardDocumentCheckIcon,
  ClipboardDocumentIcon,
  Cog6ToothIcon,
  DocumentTextIcon,
  EyeIcon,
  HashtagIcon,
  HomeIcon,
  InboxIcon,
  InformationCircleIcon,
  LightBulbIcon,
  LinkIcon,
  ListBulletIcon,
  LockClosedIcon,
  MegaphoneIcon,
  PauseCircleIcon,
  PencilSquareIcon,
  PhoneIcon,
  PlusIcon,
  QuestionMarkCircleIcon,
  SparklesIcon,
  Squares2X2Icon,
  TrashIcon,
  UserCircleIcon,
  UserIcon,
  UsersIcon,
  XMarkIcon,
} from '@heroicons/react/24/outline';
// A person's star on a thing of an entrance ("Mina verktyg"): the outline where it is not starred, solid where it is.
export { StarIcon } from '@heroicons/react/24/outline';
export { StarIcon as StarSolidIcon } from '@heroicons/react/24/solid';
export {
  SessionBoundary,
  SessionUnreachable,
  readSession,
  retryDelay,
  sessionFetch,
  signOut,
  type BrowserSession,
  type SessionAnswer,
  type SessionShape,
} from './session';
export { signInHref, signInTarget } from './sign-in-address';
export { tabTitle } from './tab-title';
// The area mark (D71): the system's hue in registration order, the area's icon, the word always beside them.
export { AreaChip, AreaGlyph, AreaLine, AreaMark, SystemSwatch, clewIcon, swatchWords } from './components/mark';
export { hueOf, hueWord, ordinalWord, systemHues, type SystemHue } from './system-hues';
// A model provider's mark (Administration › Modeller): the service's own where its address says whose it is.
export { ProviderMark } from './components/provider-mark';
export { PROVIDER_BRANDS, providerBrandOf, type ProviderBrand } from './provider-brand';
export { WeekAgenda, type AgendaItem } from './week-agenda';
export { EventCalendar, type CalendarView } from './calendar';
// The calendar family (D32): the page's grid, the embedded day and list, the date picker, and the one item mapping.
export { DayStrip, EventList, DatePicker } from './calendar-embeds';
export { agendaItems, CHOSEN_ID, entryOf, inviteeName, PROPOSAL_MARK } from './agenda-items';
export { FigureLine, FigureTile, FigureTileSkeleton } from './components/figure';
export { BoardCard } from './components/board-card';
// The workspace a guidance page and an entrance are edited in (D178 step 2), after Astryx's page template `editor`.
export {
  EDITOR_PANEL_WIDTH,
  EDITOR_VIEWPORTS,
  EditorBlock,
  EditorCanvas,
  EditorFold,
  EditorPanel,
  EditorTabs,
  focusEditorBlock,
  type EditorTab,
  type EditorViewport,
} from './components/editor-workspace';
export { BoardSection, BoardSections, CardGrid, SectionGrid } from './components/board-section';
// A section's heading and line written where they stand, and a board sorted by dragging (D169; the product owner's
// exceptions of 2026-12-04, recorded in D130).
export { InlineText } from './components/inline-text';
export {
  SortableBoard,
  SortableGroup,
  SortableHandle,
  SortableItem,
  useSortableLifted,
  type SortableGroupShape,
  type SortableHandleProps,
  type SortablePlace,
  type SortableWords,
} from './components/sortable-board';
export { KeyFigure, KeyFigureWords, type KeyFigureFace } from './components/key-figure';
export { StatusRow, type RowStatus } from './components/status-row';
export { UntrustedMarkdown } from './components/untrusted-markdown';
export {
  CARD_GAP,
  CARD_INSET,
  FIGURES_IN_A_ROW,
  FigureRow,
  LIST_INSET,
  READING_COLUMN,
  SECTION_GAP,
  registerTable,
  sectionMeasure,
} from './components/measures';
export {
  figureItems,
  retryWhen,
  TONE_WORDS,
  worstWord,
  type FigureForms,
  type FigureMark,
  type FigureTile as FigureTileItem,
  type FigureLine as FigureLineItem,
  type ToneWord,
} from './figure-items';
export { DateTimeInput } from '@astryxdesign/core/DateTimeInput';
export { TimeInput } from '@astryxdesign/core/TimeInput';
export { DateInput } from '@astryxdesign/core/DateInput';
export { Calendar } from '@astryxdesign/core/Calendar';
export { Selector } from '@astryxdesign/core/Selector';
export { SelectorOption } from '@astryxdesign/core/Selector';
export { Outline, type OutlineItem } from '@astryxdesign/core/Outline';
export { CodeBlock } from '@astryxdesign/core/CodeBlock';
export { Field, FieldStatus } from '@astryxdesign/core/Field';
export { Popover } from '@astryxdesign/core/Popover';
export { COMPACT_TOUCH_QUERY, Flyout, useCompactTouch } from './flyout';
export { useAppearance } from './appearance';

export { swedish } from './locale';
/**
 * The installation's Astryx theme (D38) and Swedish strings. LayerProvider keeps the toast
 * stack inside these providers: without it Astryx mounts a fallback root that gets neither the Swedish catalog nor the theme.
 */
export function Providers({ branding, children }: { branding: Branding; children: ReactNode }) {
  return (
    <InternationalizationProvider locale="sv-SE" messages={{ 'sv-SE': swedish }}>
      <AppearanceProvider branding={branding}>
        <LayerProvider>{children}</LayerProvider>
      </AppearanceProvider>
    </InternationalizationProvider>
  );
}
/**
 * Astryx's own words in English, for the pages Clew writes in English (D60's protocol pages), which set `lang="en"`
 * while shown: a copy button, a tab list, a clear button and a file field then speak the page's language (3.1.2,
 * WA-L13). Astryx's English catalogue is its default, so the provider needs no catalogue.
 */
export function EnglishWords({ children }: { children: ReactNode }) {
  return <InternationalizationProvider locale="en">{children}</InternationalizationProvider>;
}
/**
 * A part in Swedish inside an English page (a sample of what Clew draws, a word of the product's interface named in a
 * sentence): marked `lang="sv"` so it is read as Swedish (3.1.2, WA-L13), with Astryx's own words in it in Swedish as
 * Clew draws them. The element only carries the language: `span` inside a line, `div` around a block.
 */
export function SwedishPart({ children, inline = false }: { children: ReactNode; inline?: boolean }) {
  return (
    <InternationalizationProvider locale="sv-SE" messages={{ 'sv-SE': swedish }}>
      {inline ? <span lang="sv">{children}</span> : <div lang="sv">{children}</div>}
    </InternationalizationProvider>
  );
}
