# The design proposal against Clew, and a plan to build it

Date: 2026-12-03. Branch read: `entrances-step-3`.

On 2026-12-03 the product owner named the design and UX proposal for the intranet and the start page (step 3 of 4 in the design portal, with the intranet's own design file beside it) as what Clew is built toward, with Astryx used as far as it goes. This review maps what Clew has today onto the proposal and sets out the order to build the difference in. The boards are on the private canvas "Clew · designförslaget mot dagens Clew"; they are hand-drawn principle sketches, not renders of real components.

The eleven choices this review found were answered by the product owner the same day and are in the table before the plan. The record that carries them is [D167](../decisions/D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md).

## What the proposal is

One frame for two sites: the editorial intranet and the start page. A navy header with the sender, one field "Sök eller fråga", reminders and the person, and under it the intranet's menu (Start and five entrances). A footer on every page. Between them a white surface for reading and a grey-blue surface with white cards for working. Seven colour roles, each with one meaning: navy is where you are, blue is what you can do, light purple with ✦ is what the assistant made, green, yellow and red are status and always carry text, and everything else is neutral. Five page templates: Start, Ingång, Innehållssida, Nyhet and Verktyg. Light and dark values for every token.

## What Clew already has

Clew follows the start page's prototype (D130), which is also the proposal's base, so most of the frame is in place.

| Part of the proposal | In Clew today |
| --- | --- |
| Navy header, no side rail | `SiteHeader`, rows of Astryx `TopNav` in `AppShell`; the theme `themes/startsidan-prototype` |
| Grey-blue work surface, white cards | `AppShell variant="wash"`, `BoardCard`, `StatusRow`, `KeyFigure` |
| Raleway headings, Arial body | `packages/ui/src/theme.ts` |
| A large line to ask on Start | `HemQuestion` and `HemAnswer` |
| Ingång: trail, title, cards in groups | `/entrances/:slug` (D165): `BoardSections`, `CardGrid`, `ItemCard` |
| Innehållssida: left menu, reading column | `/entrances/:slug/:page`: Astryx `Outline`, 860 px column |
| Verktyg as a page of its own | `/tools/:connector/:tool` (D166) and every work page |
| Light and dark in every token | the theme file's `[light, dark]` pairs and its contrast check (D98) |
| Person menu with the appearance choice | `SiteHeaderPerson` (D39) |

## What differs

| Part | Proposal | Clew today | Astryx | Verdict |
| --- | --- | --- | --- | --- |
| Tool row | Gone; the header has one height everywhere | The row "Mina sidor" under the band | `TopNav` | Rewrites D116, D130, D152 |
| Tools on Start | "Mina verktyg" is a part of Start | No tool tiles on Start | `Grid`, `ClickableCard` | Rewrites D126 rule 8, D165 |
| Search and ask | One field in the header, the same field large on Start | A search icon that opens a palette; a line on Hem; "Fråga AI" on the title's line | `CommandPaletteInput` in `TopNav`'s `centerContent` | Trade-off: a question goes on to a conversation, it is not answered in the palette |
| The assistant's colour | Light purple, thin border, ✦ and the word AI; never filled | The info role, blue, filled | Theme variants | Theme change; the purple family is already in the theme file's closed list |
| The assistant's doors | "Fråga om sidan" on content pages; no floating button | "Fråga AI" on the title's line; a floating button on Hem | `Button` | Rewrites D138; removes one of the two hand-written placements |
| Service card | One card for every service: whole card a link, round arrow, new or coming soon, owner | `ItemCard` and `ToolTile` | `ClickableCard` | Trade-off: the arrow is an icon in a round surface, not a button of its own |
| Category labels | Neutral grey | A hue per system (D71) | `Badge` | Rewrites D71 |
| Selected menu entry | Bold with a thick white underline; light blue in dark mode | Astryx default | Theme target `astryx-top-nav-item` | Theme change |
| Header in dark mode | The cards' dark surface, no navy slab | The band is the same in both modes | Theme | Theme change in `createHeaderBandTheme` |
| Reading surface | White for pages that are read | Every page on the grey-blue ground | `AppShell`, `Layout` | The page frame gets a reading mode; rewrites D130 |
| Footer and action row | A graphite footer with contact on every page; "Senast uppdaterad", share, favourite, print on content pages | A closing line | No footer component | Gap: composed from `Section`, `Grid`, `Link` in an inverted `Theme`; content from the header connector (D88) |
| "Visa som" | One choice in the person menu that steers Start and what is lifted | No switch (D135); "Visa som" only on an entrance | `Selector` | Conflicts with D135 |
| New fields on cards | New, coming soon, owner; news with a picture | Not in the entrance's contract | — | Contract change (D165, D100) |
| One search for both sites | Hits from the intranet and the services | Conversations and work items | `CommandPalette` | Needs a search connector for the intranet |

Of the proposal's sixteen parts four are there, four are a theme change, six are trade-offs with how Astryx does it and two are gaps (the footer, "Visa som").

## Where Astryx is left

Two places need something Astryx does not ship, and each is recorded in the decision that allows it before it is written:

- The footer. Composed from Astryx parts; no custom CSS expected.
- The docked box of a conversation that scrolls with the page. Astryx docks it against the window, as wide as the window. The conversation's page gives it the shell's column with Astryx stacks (built 2026-12-03, see "Behaviour" below). With a classic scrollbar the box stands half a scrollbar's width off the column's centre.

The floating "Fråga AI" on Hem, one of D130's two hand-written placements, goes away with the proposal.

## The choices, as the product owner answered them

Asked one at a time on 2026-12-03. Ten answers follow the recommendation; the tenth goes further than it, to the proposal's own words.

| # | Choice | Answer | Rewrites |
| --- | --- | --- | --- |
| 1 | The row "Mina sidor" | It goes. Its places move to "Mina verktyg", search and the trail; Administration to the person menu | D116, D130, D152 |
| 2 | Tools on Start | "Mina verktyg" on Start, with Att göra, Kalender, Personal, Samtal and the person's tools | D126 rule 8, D165 |
| 3 | Entrances in the main menu | The menu stays the header connector's; a place in it may lead to an entrance in Clew; the list under "Verktyg" goes with the row | D165 |
| 4 | The assistant's colour and doors | The proposal in full: light purple, never filled, ✦ drawn with Astryx's sparkles icon, "Fråga om sidan" on the title's line, no floating button | D138, D130 |
| 5 | "Visa som" | In the person menu; it steers what Start and entrances lift, never what the lists hold | D135, clarified |
| 6 | Category labels | Grey; a system's name stays as text | D71 |
| 7 | Footer | Composed from Astryx parts, the gap recorded; content from the header connector | D88, D98, D130 |
| 8 | White reading surface | Guidance pages only | D130 |
| 9 | New fields on cards | Owner and state (new, coming soon) in the entrance's contract, set in the editor; the news picture waits for a source that has one | D165, D100 |
| 10 | Words | "Start" and "Att agera på"; the pile in Att göra takes the same name, so "Behöver dig" goes | D130 |
| 11 | One search | The field is built in phase 2 over what Clew has; intranet hits when a search connector exists | — |

D167 is the record of these answers.

## Plan

Each phase is shown live on the main checkout before the next starts. A phase's boards are rendered from real Astryx components first (the scratch renderer, as for earlier canvases) and built as drawn. Each phase runs the accessibility specs it touches and adds one for any new route, view or state; a new flow gets a manual screen-reader pass before it counts as done.

### Phase 0 · The decision

One provisional record that names the proposal as the reference for look and layout, in D130's place where they differ, and carries the answers to the eleven choices as amendments to the records in the table. The two gaps are written into it. No code.

### Phase 1 · The theme

Visible on every page without a page changing.

- `packages/ui/src/theme.ts`, `theme-variants.ts`: the `ai` button, the `ask` and `ai-mark` cards and the `row-info` edge move from the info role to the purple family, light surface with a border, never filled.
- `packages/ui/src/system-hues.ts` and the area mark: purple leaves the system hues; category marks become the grey badge.
- `packages/ui/src/agenda-items.ts`, `calendar-theme.css`: the assistant's proposals in the calendar follow.
- `packages/site-header`: the selected entry (bold, thick underline) and the band's dark-mode surface in `createHeaderBandTheme`.
- `packages/contracts/src/theme-file.ts`: contrast pairs for the assistant's text on its surface, both modes.
- `themes/`: a theme folder with the proposal's values, applied with `scripts/appearance-set.ts`.
- Tests: the theme file's unit cases; `axe.spec.ts`, `shell.spec.ts`, `hem.spec.ts` in both modes.

### Phase 2 · The header and Start

- `packages/site-header/src/site-header.tsx`: `CommandPaletteInput` in the band; the palette's first row asks the assistant what was typed, apart from the hits. Below 768 px the field is the search icon.
- `apps/web/src/components/shell/nav.tsx`, `shell.tsx`: the row "Mina sidor" and the "Verktyg" menu go; Administration moves into the person menu; the count on Att göra moves to the bell.
- `apps/web/src/components/shell/page-frame.tsx`: the trail on every work page (the exception for the row's own pages goes); the door reads "Fråga om sidan".
- `apps/web/src/components/shell/assistant-corner.tsx`: removed.
- `apps/web/src/pages/start.tsx`: "Mina verktyg" after the board, with the row's places and the person's tools; Hem is named Start, and "Behöver dig" becomes "Att agera på" there and in Att göra's pile.
- Tests: `menu.spec.ts`, `shell.spec.ts`, `hem.spec.ts`, `keyboard.spec.ts`, `reflow.spec.ts`, `ask-pane.spec.ts`; a new spec for the field and the palette.

### Phase 3 · The service card and the entrances

- `packages/ui/src/components`: one service card in place of `ItemCard` and `ToolTile` (name, one line, the arrow, the state and the owner under a rule; coming soon is dashed and not a link). Listed in the components' README.
- `packages/contracts`: `owner` and `state` on an entrance's item; the administration editor's fields for them.
- `apps/web/src/pages/entrance.tsx`, `tools.tsx`, `start.tsx`: the three places draw the same card.
- Tests: the entrance and tools specs; a contract case for the new fields; a scenario test with its audit row for the editor's write.

### Phase 4 · The reading surface and the footer

- `page-frame.tsx`: a reading mode that stands the page on the card's colour; used by the guidance page.
- An action row on the guidance page (Astryx `Toolbar`): last updated, share, print. Favourite waits: it is a function Clew does not have.
- `packages/site-header`: a footer beside the header, in an inverted theme; `Closing` goes.
- The connector protocol: the header read answers the footer's columns; the schema, the `intranet` fixture and the conformance check follow. `theme-file.ts` gets the footer's token.
- Tests: `structure.spec.ts`, `reflow.spec.ts`, the protocol's contract cases.

### Phase 5 · "Visa som"

The entrance's own "Visa som" moves to the person menu and steers Start and the entrances. The lists are untouched.

### Behaviour, alongside the phases

- Done 2026-12-03: a conversation with nothing beside it scrolls as one page; the trail and the title scroll away and the box stays at the window's foot (`conversation.tsx`, `ChatLayout`'s `scrollRef`). With a pane beside the transcript the header still stays; whether it should is open.
- A conversation's title is the whole question at 32 px, cut mid-word, and said again in the trail: a short title of two lines at most.
- An empty result is drawn as a whole card in the transcript: one line instead.
- The other fixed work surfaces (Att göra with its pane, Kalender, the review) are tried in a low window; the grid and the decision bar have reason to stay, the title has not.

## What the proposal leaves open itself

The assistant's purple is preliminary: it is as dark as the action blue, so the shape carries the meaning. The changes to the municipality's colour rules wait for those who own the graphic profile. The sketches give colours, roles and structure and no measures; Clew's measures (`docs/reference/layout-measures.md`) hold until something else is said.
