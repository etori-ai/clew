# D167 · The design proposal for the intranet and the start page is the reference for Clew's look and layout

**Status:** provisional (Alexander Andersson, product owner, 2026-12-03, who named the proposal "the truth we work toward" and answered the eleven choices of [the review](../reviews/2026-12-03-the-design-proposal-against-clew-and-a-plan-to-build-it.md) one at a time the same day; every item is built, see "As built", items 6 to 9 on the entrances' branch; accepted once the proposal's own open points are settled by those who own the graphic profile and a manager outside the team has used the header and Start as items 3 to 5 describe them) · **Date:** 2026-12-03 · **Area:** ui, product

**Decision.** Clew is drawn after the design and UX proposal for the intranet and the start page (step 3 of 4 in the
municipality's design portal, with the intranet's design file beside it). Where the proposal and the startsidan
prototype differ, the proposal holds; [D130](D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md)
stands for everything the proposal does not draw. Astryx is still the only way anything is drawn. The proposal gives
colours, roles and structure and no measures, so `docs/reference/layout-measures.md` holds until something else is
said.

1. **One frame.** The header, the menu under it and a footer are the same on the intranet and in Clew; between them a
   white surface is for reading and a grey-blue surface with white cards is for working.
2. **A colour means one thing.** The band's navy says where you are, the accent blue what you can do, green, yellow
   and red are status and always stand with a word, and the assistant is light purple: purple text and a thin purple
   border on a light purple surface with Astryx's sparkles icon, never a filled control. The assistant's button, its
   round mark, the ask pill's edge, its rows and its proposals in Kalender take the theme's purple family
   (`background-purple`, `border-purple`, `icon-purple`, `text-purple`) and leave the info role, which is information
   again. The theme file (`packages/contracts/src/theme-file.ts`) holds the purple text and icon to their surface and
   the border to the grounds it stands on. A system's mark is the grey badge with its icon and name: a category has no
   colour, which amends [D71](D71-three-type-levels-and-an-area-mark-whose-colour-is-the-system.md). In the band the
   selected entry is bold over a thick underline, and in the dark appearance the band is the cards' surface with a
   line under it, not a navy slab.
3. **The header has one height.** The row "Mina sidor" goes
   ([D116](D116-start-and-the-row-under-it-are-clews.md),
   [D152](D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md)). Its places are reached
   from "Mina verktyg" on Start, from the field and by the trail, which every work page then has; a view an
   administrator moved to the row stands in "Mina verktyg"; Administration is in the person menu; the count Att göra
   carried stands on its card in "Mina verktyg", and the reminders keep their own. The band holds one field, "Sök eller fråga": it searches what Clew has, and its first
   row hands what was typed to the assistant, which answers in a conversation and not in the list. Hits from the
   intranet come when a search connector for it exists. The menu stays the header connector's
   ([D88](D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)); a place in it may lead
   to an entrance in Clew, and the list of entrances under "Verktyg" goes with the row.
4. **Start.** The page is named Start. It has a part "Mina verktyg" with Att göra, Kalender, Personal, Samtal and the
   person's tools, which amends rule 8 of
   [D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md). What waits for the person is "Att agera på",
   on Start and as the pile's name in Att göra; "Behöver dig" is no longer used.
5. **The assistant's door.** A page's door reads "Fråga om sidan" and stands on the title's line. The floating button
   on Hem goes, and with it one of D130's two hand-written placements
   ([D138](D138-the-corners-fraga-ai-opens-the-assistants-pane-a-card-in-the-shells-column.md)).
6. **"Visa som".** One choice in the person menu, of an assignment the person has. It steers what Start and an
   entrance lift forward and never what a list holds:
   [D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md) stands. An entrance keeps its own
   choice of its views, named "Vy", and "Visa som" decides which of them opens first (product owner, 2026-12-04).
7. **One service card.** An entrance's cards, the tools' and "Mina verktyg" draw the same card: the whole card a link,
   a name, one line, an arrow, and under a rule who owns the service and whether it is new or coming. Owner and state
   are fields of an entrance's item, set by the administrator in the editor; a card that is coming is not a link. A
   news picture waits for a source that has one. The two fields have one source outside Clew, the proposal, where the
   narrowed vision asks for two before a presentation field is added; the product owner chose them with that said.
8. **Reading and working.** A guidance page under an entrance stands on the white surface with a row of what a reader
   does with it; every other page of Clew is a work page.
9. **Two gaps in Astryx, recorded here before anything is written.** Astryx ships no footer: Clew's is composed of
   Astryx's parts in an inverted theme, with no CSS of its own, and its content comes from the header connector's read
   (D88, [D98](D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)). And `ChatLayout`
   docks the box of a conversation that scrolls with its page against the window, as wide as the window: the
   conversation's page gives the box the shell's column with Astryx's stacks. Neither is filed as a gap report.

**Why.** The proposal is the municipality's own frame for two sites that a person moves between all day, and Clew was
already built on its base, the startsidan prototype: of its sixteen parts four were there, four are a theme change,
six are a trade-off with how Astryx does a thing and two are gaps. What it conflicts with is not Astryx but records
of our own, so each conflict was put to the product owner as a choice, with the alternative of keeping the record.
Purple for the assistant frees blue to mean action and information only, and because the profile's purple is as dark
as its blue, the form carries the meaning: the light surface, the border and the icon. The proposal calls that purple
preliminary itself; a theme file carries the values, so a change of colour is a change of file.

**Not decided.** Whether the header of a conversation with a pane beside it scrolls away; the footer's token in the
theme file; where a favourite would be kept. The proposal's changes to the graphic profile wait for its owners.

**As built.** Item 2, 2026-12-03, with unit tests of the theme file and the browser scenarios of Hem and the header
in both appearances; seen signed in on the development stack in the light appearance, read with no screen reader.

- `packages/ui/src/theme.ts`: the `ai` button is a pill on `background-purple` with a 1 px `border-purple` border and
  `text-purple`, so its boundary holds in forced colours; `ai-mark`, `ask` and the new `row-ai` draw their purple edge
  inside the card. Hover and pressed are Astryx's overlay. The base theme sets `border-purple` from Astryx Neutral's
  own purple scale (its 60 and 70 steps), because Neutral's light value is 1.5:1 on white.
- The theme file holds `text-purple` (4.5:1) and `icon-purple` (3:1) to `background-purple`, and `border-purple` (3:1)
  to the body, a surface, a card and a popover. A file that leaves the purple family out gets the base's.
- `themes/design-proposal` carries the proposal's values. Its purple border is one step darker than the proposal's,
  which measures 1.9:1 on white where a control's boundary needs 3:1; that is for the profile's owners to see.
- A system's mark (`mark.tsx`) is Astryx's neutral badge, Clew's own systems included: the outlined mark could not be
  told from the grey one without colour. `system-hues.ts`, the swatch and the colour's word on Administration are
  gone; `system-order.ts` keeps the ordinal's word.
- A proposal in Kalender is purple with a dashed edge. The badge "Förslag, inte bokat" marks a proposal the assistant
  made, so it is the assistant's purple too (product owner, 2026-12-03): the badge `ai` on `background-purple` with
  `text-purple` and a thin `border-purple` edge. Notices, "Skickas" and "Väntar" stay info.
- `packages/site-header`: the selected place is bold over a 4 px line and the others are lighter and dimmed, at
  4.5:1 or more; in the dark appearance the band is the card's surface with a line under it.

Items 3 to 5, 2026-12-03, on `main`'s pages, with the browser scenarios of the field, Start, the header and Att göra;
seen signed in on the development stack; read with no screen reader.

- The field is `apps/web/src/components/shell/search.tsx`: Astryx's `CommandPaletteInput` in the band's centre, the
  trigger of the one `CommandPalette`, and a search button on a phone. Before anything is typed the palette lists the
  pages, the person's tools and the sections of Administration they hold; typing also finds work items, conversations
  and areas, and its first row, in a group of its own, is "Fråga AI: «…»", which asks as Start's line does.
- The row and its "Verktyg" menu are gone from `packages/site-header` and `nav.tsx`; `places.ts` lists the places and
  the menu's views for "Mina verktyg" (`my-tools.tsx`, the card `tool-card.tsx`) and for the palette. Administration
  is in the person menu. The reminders' button keeps its own count, the reminders that are due, and Att göra's count
  stands on its card in "Mina verktyg" (product owner, 2026-12-03).
- Every page but Start opens with a trail from Start. A page with a subject has the door "Fråga om sidan"; a page
  with none, or an installation with no model, has no door, since the field asks. `assistant-corner.tsx` is deleted.
- The page is named Start, and "Att agera på" names the pile on Start, in Att göra ("Agera" on a phone's tab) and in
  the server's words for it.
- Left: Administration's page of a connected system still offers a view "its own tab under the header" (D152), which
  nothing draws; a moved view stands first in "Mina verktyg". Close to 768 px Astryx's `TopNav` wraps the reminders
  and the person under the field when the names are long.

Items 1 and 6 to 9, 2026-12-03, on the entrances' branch (pull requests 181 and 183), with the browser scenarios of
the entrances, their administration, the guidance page, the footer and a conversation; read with no screen reader.

- Item 7: `ServiceCard` (`packages/ui`) replaces `ToolCard`, `ToolTile` and what the entrance's `ItemCard` drew: one
  `ClickableCard` with an icon, the name as a heading, one line and Astryx's arrow in a round quiet surface. An item
  other than a figure carries `owner` (one line, 80 characters) and `state` (`new`, `coming`) in the entrance's
  document, with no migration; the editor sets them as "Ägare" and "Tillstånd", and the card shows them under a
  divider as "Ägs av …" and a grey badge. A coming card is a dashed plain card with no link and no tab stop, under
  the same audience rule. The audit rows `entrance.change` and `entrance.publish` carry `presentation`. The kind
  eyebrow over a card is gone.
- Item 8: `PageFrame surface="reading"`, used by the guidance page alone, nests a theme whose surface is the card's
  colour from the band to the footer, with no card around the text. Under the text a row says when the entrance was
  last published (a page has no time of its own) and holds "Dela" and "Skriv ut". In the dark appearance of the base
  theme the card and the body are one colour, so the page reads as a work page there.
- Items 1 and 9: `SiteFooter` (`packages/site-header`) is Astryx's Section, Grid, List, Heading, Link, Text and
  Divider in a theme of its own. It is a region named "Sidfot" inside `main`, since the shell scrolls inside `main`
  and a `contentinfo` nested there fails axe. The header read of the connector protocol may answer `footer` (one to
  four columns of a title and one to eight lines, each a text with an optional address; version 1 still), and the
  intranet fixture answers three. The footer scrolls with the page and replaces the closing line. It is left out on a
  wide window's fixed work surfaces: Att göra's pane, Kalender, the review, a conversation and a page beside the
  assistant's pane. A conversation with nothing beside it is unpinned and `ChatLayout` takes the shell's scroller.
- Item 6: "Visa som" is a radio group first in the person menu, of the person's assignments (the unit, the role
  under it), for a person with two or more. The browser keeps the choice and forgets it when the session ends; the
  server never reads it. An entrance's reading carries `opensFirstAs`, the view each of the session's assignments
  opens first, and the page draws the chosen one without a reload. The entrance's own control and `?view=` are gone;
  an old address still opens.
- Settled by the product owner on 2026-12-04. Start does not follow "Visa som": a source's figure read names no
  unit, and the protocol is not changed for it until a real source needs it. The fixed work surfaces (Att göra with
  its pane, Kalender, the review, a conversation) have no footer in a wide window, an exception to the proposal's
  footer on every page. The reminders' popover has no link to Att göra, which is reached from "Mina verktyg", the
  field and the trail. An entrance's view that none of a person's assignments opened first could not be reached:
  see below.

Item 6 again, 2026-12-04, on the entrances' branch, with the unit tests of the entrance's address and the browser
scenarios of the entrance and the guidance page; read with no screen reader.

- The entrance keeps a choice of its views, "Vy", never "Visa som", which names the person menu's choice: Astryx's
  `SegmentedControl` at the end of the title's line, under the title on a phone, while every view's name fits whole,
  else a `Selector` of the same name; none for a reader with one view. A choice replaces `?view=` in the address,
  keeps the focus on the control and is said once the view is drawn ("Visar vyn …"); the view that opens first needs
  no `view`.
- A view the address names wins over "Visa som" and stands in the way back from what a card opens; with none named,
  "Visa som" decides which view opens first. One the reader does not have is dropped from the address in place.

**Replaces.** D130 as the reference where the two differ; its item on the assistant's blue. D71's hue per system.
The row of D116 ("Start and the row under it are Clew's") and D152 once item 3 is built, rule 8 of D126 once item 4
is, and the floating door of D138 once item 5 is. D135 is clarified, not changed.
