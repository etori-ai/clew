# Layout measures

The measures Clew's pages are held to, and the one place each of them is set. Clew's look and layout follow the
startsidan prototype ([D130](../decisions/D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md));
the initial measures were read in the running prototype (`startsidan-prototype/apps/portal`, 1440 px wide) on 2026-11-18
and the table includes later changes to those measures. Exact pixels are not the aim. Nothing on a page should catch the
eye: an edge that does not line up with the heading over it, a row tighter than its neighbours, a title with no air.

## Where a measure lives

Three layers, and a page sets none of them itself.

| Layer | What it holds | Where |
|---|---|---|
| Tokens | The scale every measure is taken from: spacing steps (a step is 4 px), radii, type sizes, shadows, colours | `packages/ui/src/theme.ts` |
| Layout components | The rhythm: a page's column and gutters, the air around a title, a card's inset, a row's shape, and the gaps pages share | `packages/ui/src/components/` (`BoardCard`, `KeyFigure`, `StatusRow`, `measures.tsx`; listed in its `README.md`) and, for what reads the session or the address, `apps/web/src/components/` (`PageFrame`, the shell) |
| Pages | What the page holds, in those components. No gap, inset or width of its own | `apps/web/src/pages/` |

A measure that several pages share belongs in a layout component, never in the theme and never in a page. The theme
changes a measure only when every use of a token or a component should change with it. A page that needs a number of
its own is a sign that a layout component is missing a prop: add the prop.

## The measures

Spacing is written in Astryx's steps (`gap={6}` is 24 px).

| What | Measure | Set in |
|---|---|---|
| The shell's column | 1600 px at most, centred, with 32 px gutters. The header rows align with the page content | `SHELL_WIDTH` in `shell.tsx`, `PageFrame` |
| Over a title: the trail or the way back | 12 px to the title. A page of the row "Mina sidor" itself has neither: the row marks it (D130 item 17 as amended 2026-11-21) | `PageFrame`, `RowPage` in `shell.tsx` |
| Tabs on a title's line | Att göra's piles, 24 px after the title, from 1025 px of window; under the title below that and on a phone (D130 item 19 as amended 2026-11-21) | `PageFrame` (`tabsOnLine`) |
| Page title | 32 px, 800; 24 px below `md` | `theme.ts` |
| Facts line under a title | 17 px in the secondary colour, 8 px under the title | `PageFrame` |
| Between cards that stand together | 20 px: a board's blocks and columns, key figures in their row | `CARD_GAP` in `measures.tsx` |
| Between a page's sections | 24 px: a register's key figures and its card | `SECTION_GAP` in `measures.tsx` |
| Hem's greeting | 48 px under the header, 20 px to the line to ask, 48 px from the line to the board | `PageFrame` (`plain`) |
| Card | 16 px corners, the low shadow, 1 px border | `theme.ts` |
| A card's heading | Inside the card, 24 px from its sides and 20 px from its top; 17 px, 800; the count after it, 12 px bold | `BoardCard` |
| A card's content | 24 px from the sides and the foot, 16 px under the heading or the tools; a list's rows 12 px, since a row insets itself | `BoardCard` |
| What stands in a card | Starts on the heading's line: a table stands inside the card's inset, never flush to its edge under a heading | `BoardCard` (`flush` only where the card has no heading over the table) |
| A board of sections of cards (an audience entrance, canvas boards 10, 11 and 18) | 32 px between sections; a section's heading with its line 2 px under it and what it holds 12 px under that; what is done to a section (an entrance's workspace's tools, D169) at the end of the heading's line, level with its foot, 12 px from it and under it where the line has no room; what it holds in one grid in its order, figures and cards alike, a cell each and the cells of a row one height: where it holds a figure, the figures' columns (four to a row where they fit, 20 px apart, one under the other below 480 px), so a card stands as one cell among the figures; else the cards' columns of at least 340 px, 12 px apart, one column on a narrower window. "Mina verktyg" on Start and an entrance's workspace (its canvas and preview) draw theirs in the same grid | `BoardSections`, `BoardSection` (`end`, `head`), `SectionGrid` (`hasFigures`) and `CardGrid` in `board-section.tsx`, `sectionMeasure` in `measures.tsx` |
| A guidance page (canvas boards 12, 12b and 29) | Its entries in a column of 860 px at most, 32 px between parts and 16 px between a part's heading and blocks; its own menu in a panel of 240 px before the column, as Administration's sections, scrolling with the page; written cards in columns of at least 240 px and a comparison's two in columns of at least 300 px, 12 px apart; cards that lead somewhere as an entrance's (`CardGrid`), one alone at the column's width | `PageEntries` in `apps/web/src/components/entrances/page-entries.tsx`, `page-menu.tsx`, `cards-block.tsx`, `comparison-block.tsx` |
| A guidance page's editor (canvas boards 17 and 17b, Astryx's `editor` template) | The panel 320 px beside the canvas; the canvas, wide, the reader's column (860 px, `READING_COLUMN`) with each block's 16 px inset, so a block is drawn at the width it is read at, or 768 or 375 px (Platta, Telefon, the template's), centred, its entries 12 px apart, each a card with a 16 px inset; the whole page scrolls as one under the shell's header, and the panel stays in the window beside the canvas, scrolling in itself ("A panel that stays" below; since 2026-12-04, the product owner: the frame is not pinned, "Ja, panelen stannar"); on a phone the panel's tabs in a dialog over the whole window, its head inset 16 px. The head's actions stand at the end of the title's line, and under the title on a phone | `EditorPanel`, `EditorCanvas`, `EditorBlock`, `EditorFold` in `packages/ui/src/components/editor-workspace.tsx`, `READING_COLUMN` in `measures.tsx`, `AdminFrame` (`workspace`, and `actionsOnLine` on the thing) |
| An entrance's workspace (canvas boards 2 to 6 and 8, D169) | As the guidance page's editor, but wide the canvas is a board (`board`): the whole width beside the 320 px panel, with no measure of its own, drawn with the reader's `BoardSections`; Platta and Telefon as for a page. A section's things stand in the reader's `SectionGrid`. A card is a selectable card with a block's 16 px inset, a figure's with the key figure's 20 px, fills the height of its cell as the reader's card does, and has its handle at its top end, 8 px from what it holds. A section's heading and line are fields drawn as the reader's heading and line (`InlineText`: the heading-2 and supporting type tokens, at least 24 px to aim at, a dashed rule under them), the section's tools at the end of the heading's line. While something is dragged, the place it would land in is an empty slot of its size with a dashed outline, and the copy that follows the pointer takes the size of that place, a section's copy raised on the surface 12 px beyond it on every side | `EditorCanvas` (`viewport="board"`), `EditorPanel` (`wide="board"`), `EditorBlock` (`inset`, `isFill`, `handle`, `isLifted`) in `editor-workspace.tsx`, `InlineText` in `inline-text.tsx` and `inline-text.css`, `SortableBoard` in `sortable-board.tsx` and `sortable-board.css` (D130's Astryx gaps), `AdminFrame` (`workspace`, `actionsOnLine`) |
| Key figure | 20 px by 24 px inset; label 11 px bold small capitals; value 30 px, 800, in its status colour or, for a plain count, the identity colour; four to a row where they fit, two on a narrow window, one under the other below 480 px | `KeyFigure`, `FigureRow` in `measures.tsx`, `theme.ts` |
| A list beside its reading pane | No card and no inset of its own: the frame's card and inset are its | `BoardCard` (`bare`) |
| A row that needs the person | The ground's colour, 6 px corners, a 4 px edge in its status colour, 12 px inset, 8 px between rows | `StatusRow`, `theme.ts` |
| Register table | 65 px rows (Astryx `Table` `density="spacious"`), 40 px portrait or initials on the identity colour | `registerTable` in `measures.tsx`, `PersonAvatar` in `person-avatar.tsx`, `theme.ts` |
| A source's table on a page of its own | The register's measure: a declared view's rows on their own page, and a record's rows on the record's page. The table stands inside its card's inset (24 px, `CARD_INSET`) and its column headings are small capitals, as every register's are. A value beside a name stands under it, on a line of its own, and a number ends its cell with what is beside it under it. Under a section, in the panel and under an answer the table stays compact (30 px rows), with a value beside a name on the name's line. A list there stands in its card with 12 px to the card's edges, as a board card's list does | `Rows` and `Cell` in `apps/web/src/components/views/view.tsx` (`carded`), `CARD_INSET` and `LIST_INSET` in `measures.tsx` |
| The year plan's page | The sections on the ground 24 px apart, a heading 12 px over what it heads, the months 20 px apart. A month's name stands in a 140 px column beside its card and a row's dates in a 170 px column before its title, as the prototype's do; on a phone the name stands over the card and the dates over the title. A timeline bar is 24 px high with 6 px corners, 4 px between rows | `Month`, `Timeline` and their constants in `apps/web/src/pages/year-plan.tsx`, `SECTION_GAP` and `CARD_GAP` in `measures.tsx`, `theme.ts` (`bar-ongoing`, `bar-upcoming`) |
| The year plan on Hem | A board card in the narrow column, its rows the list rows of "Nyheter" under it: a title, one supporting line and a badge at the row's end, 56 px for a title on one line. An entry lifted to the focus surface is the focus news' card: the blue `Card` with a 32 px inset, 16 px between its text and its buttons | `YearPlanBlock`, `YearPlanRow` and `YearPlanFocus` in `apps/web/src/components/hem/year-plan.tsx`, `BoardCard` |
| A source's list or table as a page | Drawn as Samtal is: the way back, the title with the system's badge beside it, the count under it and the search or choice at the end of the title's line stand on the ground, and the rows' card under them. The page scrolls as one | `ToolPage` in `apps/web/src/pages/tool.tsx` and `news.tsx` (`PageFrame` `cards`, `DeclaredView` `framed`) |
| A record's free text | On its own page, each `long-text` field is a section in the column, its label as a heading and its line breaks kept; the other fields stand in "Uppgifter" beside it (D164) | `LongTexts` in `view.tsx`, `ToolPage` |
| Badge | 6 px corners, bold in the heading face, a tint with its colour's own words | `theme.ts` |
| Button | 8 px corners, bold in the heading face; the assistant's is a pill | `theme.ts` |
| The ask pill | 62 px high, a 36 px round mark, the button inside it | `start.tsx`, `theme.ts` |
| The assistant's button | 46 px high with 24 px at each side, a pill, in the ask pill and in the corner | `theme.ts` (`variant:ai` with `size:lg`) |
| Focus news | 32 px inset, the headline 30 px | `focus-news.tsx` |
| Closing line | 12 px. A short page places it at the foot of the available space. On a longer page it follows the content with a divider on boards and phones. | `PageFrame` |
| What scrolls | Every page scrolls as one under the shell's header, its way back, title, buttons and tabs with it, and nothing scrolls inside its card: a board (Hem, Samtal, a source's list as a page), a thing's page, a page of one card, Administration, Att göra with its reading pane, the review and an editor. Kalender keeps its header while its grid scrolls in itself; the conversation scrolls as one where nothing stands beside its transcript and keeps its header where the thing it is about does; every page keeps its header while the assistant's pane stands beside it; a short screen pins nothing and nothing sticks (D130 item 8 as amended 2026-11-21 and 2026-12-04) | `PageFrame` (`asOne`, `pin`; Kalender's `pinned`, the conversation's `pinned: false`) |
| A sticking tab row | On a page that scrolls as one, the tabs alone stay at the top of the window: 8 px over them and 12 px under, the ground's colour behind, and 64 px of `scroll-padding-top` on the shell's column so the keyboard's focus stops under the row (2.4.11). Recorded in D130 "Astryx gaps"; not on a short screen | `PageFrame` (`STUCK_TABS`, `STUCK_ROOM`) |
| A panel that stays | On a page that scrolls as one, an editor's panel before the column and a page's own pane at its end (Att göra's reading pane, a tool's result beside its form) stay in the window: at the top of the shell's column, or 64 px down under a sticking tab row, and no higher than the column's own height less that and less the page's end, 60 px (`PAGE_END`: the closing line and the column's inset under the card), so a panel as high as the room never rides up under the header at the very end of the page; the panel scrolls in itself. The column's height is read from it by one `ResizeObserver` per staying panel into `--clew-window-room`, since no token holds it. A page's own pane is that high from its first frame. Recorded in D130 "Astryx gaps"; not on a phone or a short screen | `PageFrame` (`Stays`, `STUCK_PANEL`, `PAGE_END`, `startStays`), `AdminFrame` (`startStays` for a workspace) |
| The page's foot | On a page that scrolls as one, its foot (the review's decision) stays at the window's foot and sits at the end of its card once the card's end is reached, the card's colour behind it (the ground's on a phone), on a phone too. A control that takes the focus under it is scrolled up to the middle of the room over it, never past its own top (a `focusin` listener on the shell's column; 2.4.11). Recorded in D130 "Astryx gaps"; not on a short screen | `PageFrame` (`STUCK_FOOT`) |
| The assistant's pane | A card at the end of the shell's column, 400 px wide (the person's grip: 360 px to half the column, at most 720), 20 px from the page's card or 32 px from a board's cards; beside the page from 1180 px of window, a drawer below | `PageFrame` (`aside`), `paneBesideQuery` in `media.ts` |

## Checking a page

1. Open the page in Clew (`http://localhost:3020`) and its counterpart in the prototype (`http://localhost:3010/portal`)
   at the same width.
2. Read both in the browser, not by eye alone: the box of the title block, each card, a table's first cell and a row,
   and their computed padding. Compare the left edges first (a heading and what stands under it), then the vertical
   rhythm.
3. Close a difference in the layout component that owns the measure. Then look at one other page that uses the same
   component: a change there is a change everywhere.
4. What still differs, and why (data Clew does not have, a product decision, an Astryx gap), goes in D130.

## Open

A person's page, a unit's page and the administration have not been compared with the prototype; they still stand in
the frame's card. Inside that card, Administration › Modeller draws each provider as a register's card (`BoardCard`, with
the register's table in its inset) since 2026-12-10; the administration's other registers still stand as a card with a
toolbar and a table to its edges, and none of them has been read against the prototype. A tool's page has had its table compared with the prototype's tables as they are written
(`packages/modules/it-tjanster` there), not in the running prototype: what differs is in D130. The field in the ask pill is 14 px where the prototype's is 18. Personal's column
headings are two lines (the label and its source), so its table's head is 60 px where the prototype's is 32.
