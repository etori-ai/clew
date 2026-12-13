# Clew's components

A Clew component is a composition of Astryx components. It draws nothing of its own: no element written by hand, no
CSS, no second component system (`CLAUDE.md`, D130). This folder holds the ones that know nothing of Clew's data or
its router, so any page can use them and `@clew/ui` exports them beside Astryx's own. A component that reads a query,
the address or the session lives in the web app (`apps/web/src/components`, grouped by what it belongs to; see its
`README.md`).

| Component | File | Made of | For |
|---|---|---|---|
| `BoardCard` | `board-card.tsx` | `Card`, `Heading`, `HStack`, `VStack`, `Text`, `Skeleton`, `VisuallyHidden` | A card with its heading inside, how many it holds after it, an action at the end of that line, tools under it and the content. `href` makes the heading the way to the page of the thing the card is about (a model provider); `list`, `flush` and `bare` say how the content is inset; `pending` draws a skeleton where the content will stand, and `busy` leaves the content before in place and says on the region that its replacement is on its way (`aria-busy`: a step to another page of a list); `isHeadingHidden` keeps the heading and the count for a screen reader where what stands over the card already says them in view (Att göra's tab on a phone) |
| `BoardSections`, `BoardSection`, `SectionGrid`, `CardGrid` | `board-section.tsx` | `VStack`, `HStack`, `StackItem`, `Heading`, `Text`, `VisuallyHidden`, `Grid` | A board of sections of cards on the ground (an audience entrance, canvas boards 10, 11 and 18): sections 32 px apart, a section's level-2 heading with its line and what it holds 12 px under, a named region, and at the end of the heading's line what is done to the section where there is something (`end`: the tools of an entrance's workspace, D169). `head` draws the fields an editor writes the heading and line in (`InlineText`) in their place, the heading kept in the outline, visually hidden. What a section holds stands in one grid in its order (`SectionGrid`), figures and cards alike, a cell each, the cells of a row one height: the figures' columns where it holds a figure (`hasFigures`), else the cards' of at least 340 px, 12 px apart (`CardGrid`), as `sectionMeasure` says. The reader's page, the workspace's canvas and preview and Start's "Mina verktyg" use it |
| `InlineText` | `inline-text.tsx`, `inline-text.css` | a native `input`, `Text`, `Tooltip`, `VisuallyHidden` | A section's heading or line written where it stands on an entrance's canvas (D169): a real text field with its label, drawn as the text it holds with a dashed underline that says it can be written in, Astryx's field hover and focus ring, Enter keeps and Escape puts back what it held. Astryx's `TextInput` has no quiet variant (see "What is written by hand") |
| `SortableBoard`, `SortableGroup`, `SortableItem`, `SortableHandle`, `useSortableLifted` | `sortable-board.tsx`, `sortable-board.css` | dnd-kit (`@dnd-kit/core`, `@dnd-kit/sortable`, MIT), which draws nothing; the page's Astryx components | Groups of things sorted by dragging (an entrance's sections and their cards, D169): a pointer takes a thing anywhere on it and a group by its handle, a finger after a hold; the keyboard takes either by its handle, an Astryx button; a copy follows the pointer at the size of the place it would land in, which an empty slot keeps; what is said goes through the page's live region. Astryx's `createReorderable` sorts a `List`'s rows only. dnd-kit is imported in this file alone |
| `EditorPanel`, `EditorTabs`, `EditorCanvas`, `EditorBlock`, `EditorFold`, `focusEditorBlock` | `editor-workspace.tsx` | `LayoutPanel`, `Toolbar`, `SegmentedControl`, `TabList`, `Tab`, `Divider`, `Section`, `VStack`, `SelectableCard`, `Dialog`, `Layout`, `LayoutHeader`, `LayoutContent`, `Heading`, `IconButton` | The workspace a guidance page is written in (D178 step 2) and an entrance is edited in (D169), after Astryx's page template `editor`: the side panel with the canvas's width and two tabs (the first named by the page: Block, or Innehåll) and Egenskaper beside a live canvas, each block a selectable card whose inside is `inert`, and on a phone the tabs folded into a dialog. Generic over what a block is. No inline style: Astryx has a prop or a component for each style the template writes by hand (D130, "Astryx gaps"). Wide, the canvas is the reader's column with each block's inset (`READING_COLUMN`); an entrance's is a board (`board`, which `EditorPanel`'s `wide` makes "Dator"), the whole width beside the panel, drawn with the reader's `BoardSection`s, each card an `EditorBlock` with a key figure's inset where it holds one (`inset`), the height of its row (`isFill`), its drag handle at its top end, outside what is inert (`handle`), and raised while it is the copy that follows the pointer (`isLifted`) |
| `KeyFigure`, `KeyFigureWords` | `key-figure.tsx` | `Card` or `ClickableCard`, `Text`, `Icon` | A key figure: the label in small capitals, the value in its status colour, a line and a foot. `end` puts a control of its own at the end of the label's line, in the arrow's place (a reader's star on an entrance, D170); `marks` stand under it in its tile (an entrance's preview: "Visas inte för dig"). `KeyFigureWords` is what it says without its card, which an entrance's workspace draws in a selectable card |
| `StatusRow` | `status-row.tsx` | `Card` (the theme's `row-*` variants), `Text`, `Link`, `Button` | A row that needs the person: an edge in its status colour, the title, its badge and the button that names the next press ("Öppna", "Granska 3"); where that button runs on the row, the title is the link (D142) |
| `FigureRow`, `sectionMeasure`, `PersonAvatar`, `registerTable`, `SECTION_GAP`, `CARD_GAP`, `CARD_INSET`, `LIST_INSET`, `READING_COLUMN` | `measures.tsx` | `Grid`, `Avatar`, props for `Table` | The measures pages share (`docs/reference/layout-measures.md`); `sectionMeasure` is a section's grid's columns and gap, a figure's where it holds one |
| `FigureTile`, `FigureLine`, `FigureTileSkeleton` | `figure.tsx` | `Card`, `ClickableCard`, `ProgressBar`, `Badge`, `StatusDot` | A figure as a connector declares it, drawn from `figure-items.ts`: with a bar, a silent source or a sentence. The unit's page uses it, and so does an entrance's figure whose system did not answer or that answers a sentence. `end` puts a control of its own at the end of the label's line, after "Svarar inte" and in the arrow's place (a reader's star, D170) |
| `StatusNotice` and the status vocabulary's parts | `status.tsx` | `Banner`, `Badge`, `StatusDot`, `Spinner`, `Button`, `DropdownMenu` | One state said the same everywhere (D126 item 13), from `status-words.ts` |
| `AreaChip`, `AreaGlyph`, `AreaLine`, `SystemSwatch` | `mark.tsx` | `Badge`, `Icon` | The mark of an area and its system (D71) |
| `ProviderMark` | `provider-mark.tsx` | `Icon` with a Tabler Icons outline glyph | The mark beside a model provider's name (Administration › Modeller): the service's own where the host of the provider's address is one of those `../provider-brand.ts` lists, a server otherwise. Decoration, beside the name |
| `CompletionMark`, `CompletionFeedback` | `completion.tsx` | `Icon`, `Text`, `HStack`, `VStack` | That something was done |
| `MetricView`, `SeriesView`, `ActivityView` | `presentation.tsx` | `KeyFigure` in a `FigureRow`, `ProgressBar`, `List`, `Table`, `Text` | A connector's declared presentation (D38); a key figure is drawn as every key figure is, with what the figures are about and when they were read said once under the row where it is the same for all, and one series over categories as a list of bars, each row a `ProgressBar` with its name and value |
| `UntrustedMarkdown` | `untrusted-markdown.tsx` | `Markdown` with its `components.image` | Markdown Clew did not write (an answer, another system's assistant's, a source's text view): an image is drawn as its alternative text, so nothing is fetched from an address the text names |
| `EnglishWords` | `../index.tsx` | `InternationalizationProvider` (`locale="en"`) | A page Clew writes in English (the protocol pages, D60): Astryx's own words in it, a copy button's or a tab list's, are English too (WA-L13) |
| `SwedishPart` | `../index.tsx` | `InternationalizationProvider` with Clew's Swedish catalogue, around a `span` or `div` that carries only `lang="sv"` | A Swedish part of an English page (a sample of what Clew draws, a word of its interface quoted in a sentence): read as Swedish (3.1.2), with Astryx's words in it in Swedish. The element draws nothing: Astryx has no component that marks a part's language (`bun run astryx search lang`) |

`FigureTile` and `KeyFigure` draw the same kind of thing from two models. They become one when the unit's page is
gone through against the prototype.

## Outside this folder

| What | Where | Why it is not here |
|---|---|---|
| The theme, and every value it adds to an Astryx component | `../theme.ts`, typed in `../theme-variants.ts` | A look, not a component. `theme-variants.ts` is the only file that augments an Astryx module |
| The calendar family | `../calendar.tsx`, `../calendar-embeds.tsx`, `../week-agenda.tsx`, `../calendar-theme.css` | The one sanctioned second library (FullCalendar, D27), kept in its own files |
| The document reader | `../document.tsx`, `../document.css` | Draws PDF pages and office files with their own libraries |
| The shared header | `packages/site-header` | A package of its own: the intranet embeds it without the web app |
| The shell, the page frame, the navigation, the floating "Fråga AI" | `apps/web/src/components/shell` | They read the session, the address and queries |

## What is written by hand

Each is an exception a decision records. A new one needs its own line in a decision before it is written.

| What | Where | Decision |
|---|---|---|
| One inline `style` that places the floating button in the window's corner | `apps/web/src/components/shell/assistant-corner.tsx` | D130, Astryx gaps |
| The installation's logo as a native `img` with its measure | `apps/web/src/components/shell/shell.tsx`, `packages/site-header/src/site-header.tsx` | D37, D38, D39 |
| The calendar's stylesheet, in Astryx tokens only | `../calendar-theme.css` | D27 |
| The document reader's stylesheet and class names | `../document.css`, `../document.tsx` | D79 |
| Page basics: the root's height and the body's ground | `../styles.css` | D31 |
| A text field drawn as the text it holds: a native `input` with its label, and its stylesheet in Astryx tokens only (the type of a level-2 heading or a supporting line, a dashed underline in the emphasised border colour, Astryx's hover overlay and focus ring, the error border while refused, the fast duration and standard ease, none under reduced motion), imported by the component alone | `inline-text.tsx`, `inline-text.css` | D130, the product owner's exception of 2026-12-04 |
| Sorting by dragging: one `div` around each group and thing that dnd-kit moves with an inline `transform` (sliding with `--duration-fast` and `--ease-move`, not under reduced motion), the empty slot where it would land (its content hidden, a dashed outline in the emphasised border colour on the hover overlay, the container radius; its handle kept in sight while it holds the focus), and dnd-kit's fixed overlay holding the page's copy, sized to that slot (its width and height moving with the same tokens) and held under the pointer at the share it was taken by; a section's copy on the surface colour with the high shadow, a step beyond the section on every side | `sortable-board.tsx`, `sortable-board.css` | D130, the product owner's exception of 2026-12-04 |

## Adding one

1. Run `bun run astryx search <words>` and `bun run astryx template --list` first (the script runs Astryx's CLI in this
   package, where it finds the components). If Astryx has it, use that.
2. Compose it from Astryx components imported from their own modules (`@astryxdesign/core/Card`), never from this
   package's index, which would import itself.
3. Give it props for what varies. A measure a page would otherwise set goes in `measures.tsx`.
4. Export it from `../index.tsx` and add its row to the table above.
5. A value the theme must add for it (a `variant`, a text type) goes in `../theme.ts` and is typed in
   `../theme-variants.ts`.
