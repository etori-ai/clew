# Clew's components

A Clew component is a composition of Astryx components. It draws nothing of its own: no element written by hand, no
CSS, no second component system (`CLAUDE.md`, D130). This folder holds the ones that know nothing of Clew's data or
its router, so any page can use them and `@clew/ui` exports them beside Astryx's own. A component that reads a query,
the address or the session lives in the web app (`apps/web/src/components`, grouped by what it belongs to; see its
`README.md`).

| Component | File | Made of | For |
|---|---|---|---|
| `BoardCard` | `board-card.tsx` | `Card`, `Heading`, `HStack`, `VStack`, `Text`, `Skeleton`, `VisuallyHidden` | A card with its heading inside, how many it holds after it, an action at the end of that line, tools under it and the content. `list`, `flush` and `bare` say how the content is inset; `isHeadingHidden` keeps the heading and the count for a screen reader where what stands over the card already says them in view (Att göra's tab on a phone) |
| `BoardSections`, `BoardSection`, `CardGrid` | `board-section.tsx` | `VStack`, `Heading`, `Text`, `Grid` | A board of sections of cards on the ground (an audience entrance, canvas boards 10, 11 and 18): sections 32 px apart, a section's level-2 heading with its line and what it holds 12 px under, a named region; its cards in columns of at least 340 px, 12 px apart |
| `EditorPanel`, `EditorTabs`, `EditorCanvas`, `EditorBlock`, `EditorFold`, `focusEditorBlock` | `editor-workspace.tsx` | `LayoutPanel`, `Toolbar`, `SegmentedControl`, `TabList`, `Tab`, `Divider`, `Section`, `VStack`, `SelectableCard`, `Dialog`, `Layout`, `LayoutHeader`, `LayoutContent`, `Heading`, `IconButton` | The workspace a guidance page is written in (D165 step 2), after Astryx's page template `editor`: the side panel with the canvas's width and the tabs Block and Egenskaper beside a live canvas, each block a selectable card whose inside is `inert`, and on a phone the tabs folded into a dialog. Generic over what a block is. No inline style: Astryx has a prop or a component for each style the template writes by hand (D130, "Astryx gaps"). Wide, the canvas is the reader's column with each block's inset (`READING_COLUMN`) |
| `KeyFigure` | `key-figure.tsx` | `Card` or `ClickableCard`, `Text`, `Icon` | A key figure: the label in small capitals, the value in its status colour, a line and a foot |
| `ServiceCard` | `service-card.tsx` | `ClickableCard` or `Card` (the theme's `coming`), `Heading`, `Text`, `Icon`, `Card` (the theme's `service-arrow`), `Badge`, `Divider`, `Spinner`, `VisuallyHidden`, `HStack`, `VStack`, `StackItem` | The one service card (D167 item 7) that "Mina verktyg" on Start, Alla verktyg and an entrance's sections and guidance pages draw: the whole card one link or one press, its icon where it has one, its name as its heading, one line that says what it is, and Astryx's arrow at the end in a round quiet surface (the mark of a link out for one that leaves Clew); a count of what waits there as a badge, which the card's name says too; under a rule, when set, a grey badge "Ny" or "Kommer snart" and "Ägs av …". A card that is coming is a plain card with a dashed edge, no link and no tab stop. The card's name says the name, the count, the state and the owner |
| `StatusRow` | `status-row.tsx` | `Card` (the theme's `row-*` variants), `Text`, `Link`, `Button` | A row that needs the person: an edge in its status colour, the title, its badge and the button that names the next press ("Öppna", "Granska 3"); where that button runs on the row, the title is the link (D142) |
| `FigureRow`, `PersonAvatar`, `registerTable`, `SECTION_GAP`, `CARD_GAP`, `CARD_INSET`, `READING_COLUMN` | `measures.tsx` | `Grid`, `Avatar`, props for `Table` | The measures pages share (`docs/reference/layout-measures.md`) |
| `FigureTile`, `FigureLine`, `FigureTileSkeleton` | `figure.tsx` | `Card`, `ClickableCard`, `ProgressBar`, `Badge`, `StatusDot` | A figure as a connector declares it, drawn from `figure-items.ts`: with a bar, a silent source or a sentence. The unit's page uses it |
| `StatusNotice` and the status vocabulary's parts | `status.tsx` | `Banner`, `Badge`, `StatusDot`, `Spinner`, `Button`, `DropdownMenu` | One state said the same everywhere (D126 item 13), from `status-words.ts` |
| `AreaChip`, `AreaMark`, `AreaGlyph`, `AreaLine` | `mark.tsx` | `Badge`, `Icon` | The mark of an area: the grey badge with its icon and word, no colour per system (D71, D167) |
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
| The shell, the page frame, the band's field "Sök eller fråga" and its palette | `apps/web/src/components/shell` | They read the session, the address and queries |

## What is written by hand

Each is an exception a decision records. A new one needs its own line in a decision before it is written.

| What | Where | Decision |
|---|---|---|
| The installation's logo as a native `img` with its measure | `apps/web/src/components/shell/shell.tsx`, `packages/site-header/src/site-header.tsx` | D37, D38, D39 |
| The calendar's stylesheet, in Astryx tokens only | `../calendar-theme.css` | D27 |
| The document reader's stylesheet and class names | `../document.css`, `../document.tsx` | D79 |
| Page basics: the root's height and the body's ground | `../styles.css` | D31 |

## Adding one

1. Run `bun run astryx search <words>` and `bun run astryx template --list` first (the script runs Astryx's CLI in this
   package, where it finds the components). If Astryx has it, use that.
2. Compose it from Astryx components imported from their own modules (`@astryxdesign/core/Card`), never from this
   package's index, which would import itself.
3. Give it props for what varies. A measure a page would otherwise set goes in `measures.tsx`.
4. Export it from `../index.tsx` and add its row to the table above.
5. A value the theme must add for it (a `variant`, a text type) goes in `../theme.ts` and is typed in
   `../theme-variants.ts`.
