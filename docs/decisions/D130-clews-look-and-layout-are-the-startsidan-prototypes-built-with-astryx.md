# D130 · Clew's look and layout are the startsidan prototype's, built with Astryx

**Status:** provisional (Oliver Borgström, 2026-11-18; first chosen 2026-11-11 and built on the branch `prototype-look`, PR #40, which did not land; accepted once a manager outside the team has used it); item 19 amended 2026-11-23: on a phone Att göra's queue is a list of rows, not a table (see the amendment); item 20 amended 2026-12-11 by [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md): the prototype's Min AI is taken · **Date:** 2026-11-18 · **Area:** ui, product

**Decision.** Clew is drawn after the startsidan prototype's Version 1.0 for managers (the portal in
`startsidan-prototype/apps/portal`): its type, its form, its colours as an example theme, and its layout. It is built
with Astryx: the look through the theme (`packages/ui/src/theme.ts`, `packages/ui/src/styles.css`), the layout by
Clew's own components composed of Astryx's (`apps/web/src/components/shell/shell.tsx`, `nav.tsx`, `page-frame.tsx`,
`packages/site-header`). What a page holds is still
[D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md)'s: one page per thing, a thing's name leads to
it, nothing opens over a page. The comparison this rests on is
[the prototype's Version 1.0 against Clew](../reviews/2026-11-11-startsidan-prototype-version-1-0-against-clew.md).

1. **Astryx only still holds.** The prototype is Tailwind, its own primitives and its own shell CSS; none of that comes
   into Clew. A Clew component is a composition of Astryx components. Where Astryx measures or draws differently,
   Astryx wins and the difference is recorded under "Astryx gaps"; an element drawn by hand is an exception named
   there, one at a time.
2. **Type.** Headings and buttons in Raleway at 800, body text in the system's `Arial, Helvetica, sans-serif`, on
   Astryx's scale at base 14: body text 14 px and supporting text 12 px, which the prototype's rows and lines also
   are (its 16 px is the document's default and its running text; measured in the running prototype on 2026-11-18).
   The headings are the prototype's: a page title 32 px, a section's or a card's heading 17 px with the level under it
   at 15, a key figure 30 px. A page title is 24 px below `md`, where Raleway's width would otherwise push a title's
   controls (the calendar's Förslag and Ny bokning) onto a row of their own. Raleway is
   built into the bundle (`@fontsource-variable/raleway`, OFL-1.1), in the web app and in the embedded header, so no
   font is fetched from another host: Astryx Neutral's `fonts.css`, which asked Google Fonts for Figtree on every page,
   is no longer imported.
3. **Form.** The container radius is 16 px with 8 and 6 inside it, and a card rests on the prototype's soft shadow as
   the low shadow, darker in the dark appearance.
4. **Colour stays an installation's own** ([D98](D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)).
   The prototype's colours are an example of their own, `themes/startsidan-prototype/`: a tinted page under white
   cards, the identity blue as the accent, a lighter blue for the assistant on the info and blue roles, and the darker
   blue of the prototype's header on the inverted background. The dark appearance is derived; the prototype draws
   none. `themes/sundsvall/` and `themes/clew/` are unchanged. The header's band reads a theme's inverted background
   when it sets one, else the accent, so the band can be darker than the accent as the prototype draws it.
5. **What the theme adds to Astryx's components.** The current place and page in a `TopNav` marked with a line under
   the word instead of a filled pill; the secondary button on the card's ground with an edge and the accent's words;
   an `eyebrow` text type, small capitals that wrap, for a key figure's label; and the status colours as `Text`
   colours, so a figure's value is drawn in its tone's colour with its word under it (1.4.1).
6. **No rail.** The shell is the shared header and a centred column of at most 1600 px, on the header's lines. The
   band is on every page: the logo and the name, and at its end the search, the reminders and the person; under them
   the places the header connector lists ([D88](D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)),
   where one answers. Where none does (no header connector is switched on) the band is the heading row alone, and
   Start stands first among Clew's own pages in the row under it (Oliver Borgström, 2026-11-18: until a header
   integration is on, Start moves down to the white row). The band and its places are the intranet's and are not
   changed. Under the band
   stand Clew's own pages, on every one of Clew's addresses: Att göra with its count, Kalender, for a manager Personal
   and Läget, Samtal, Administration for a person who holds a section of it, and at the row's end "Verktyg", a menu
   with the first tools and Alla verktyg. On a phone the header's own "Meny" lists every page and the places. Hem is
   the header's Start and the logo. The row marks the page that is open, Start on Hem and on a page opened from Hem;
   while a tool's page is open the menu's button is named by that tool, so the row still says where the person is.
   The person on the band opens their settings, and "Min sida" there leads to their own page, which the rail's foot
   led to before. Before the session is known the row already holds the pages every person has (Start and Att göra),
   so nothing under the header moves when the rest take their places.
7. **Hem is a board on the ground.** Its greeting, its line to ask and its cards stand on the page's ground, not on a
   sheet. In the prototype's order: the focus news, the unit's key figures, and then the board's two columns, the wide
   one with what needs the person and a narrower one with the day and the news. The latter grows from 360 to 400 px
   as space allows. At 1180 px and below the columns stack.
8. **Every page follows one pattern** (`PageFrame`). Where the window is wide, a page's way back, title, facts line,
   actions and tabs stand on the ground, on the header's lines, and what the page holds is a card under them. A
   register whose content is cards already (Att göra, Personal, Läget, Samtal, Alla verktyg) draws no card around
   them (`cards`); a page with a panel of the frame's (a thing's facts, Att göra's reading pane, the thing beside a
   conversation) keeps the frame's card, which those stand on. Every page stays in the shell's column, with or without
   a pane, so a title does not move when a pane opens. Hem and a register of cards scroll as one page under the
   shell's header, as the prototype's pages do, and nothing of them stays behind; a page with panels keeps its title
   while its column scrolls. A phone keeps the page as the window.
   **Amended 2026-11-21 (the product owner): a thing's page scrolls as one, and its tab row sticks.** Shown a
   person's page and then a work item's page in a window about 1000 px high, where the pinned way back, title,
   buttons and tabs left about 600 px for the content ("the content window gets quite small, height-wise"; "I am
   still seeing this page like this"), and asked for pages without tabs to scroll as one and pages with tabs to
   scroll as one with the tab row sticking, by one hand-written sticky recorded here, the owner answered: "yes do
   step 1, and allow the exception". So a page whose content is a read with facts or sections beside it (a work
   item, a record, a person, a unit, a plan, Administration) scrolls as one page under the shell's header, as a
   board does: its title and buttons scroll away and its panels scroll with it. Where such a page or a board has
   tabs (a person, a unit, a plan, Personal, Att göra's queue), the tab row alone stays at the top of the window
   once the title has scrolled past it. A fixed work surface keeps what it pins: Kalender's grid, Att göra with
   its reading pane, a conversation, the review with its footer, and every page while the assistant's pane stands
   beside it. A short screen pins nothing, as before (1.4.10). The sticking row is the exception recorded under
   "Astryx gaps" below.
   **Amended 2026-12-04 (the product owner): every page scrolls as one but Kalender, and what must stay in reach
   sticks.** Shown an entrance's workspace whose head stayed while its content scrolled inside the card, the owner
   said: "Även här behöver vi göra så hela contentdelen scrollar, det blir för trångt att scrolla inuti den vita
   containern, detta är generellt". Asked which of the surfaces the frame still pinned should scroll as one page, they
   chose the pages of one card (a list, a form, an empty or missing page), Att göra with its reading pane, the review
   and the conversation, and left Kalender as it was. Asked whether an editor's panel should stay in the window while
   the page scrolls, they answered "Ja, panelen stannar". So every page scrolls as one under the shell's header, its
   way back, title, buttons and tabs with it, and nothing scrolls inside the card; what must stay in reach sticks
   instead: the tab row at the top of the window, as before; an editor's panel (an entrance's workspace, a guidance
   page's editor) and a page's own pane at the column's end (Att göra's reading pane beside a long queue) beside the
   column; and a page's foot (the review's decision) at the window's foot. Kalender keeps its header while its grid
   scrolls in itself, in every state of its page. A content that is its own scroller keeps the header over it: the
   conversation scrolls as one where nothing stands beside its transcript (it says so itself) and keeps its header
   where the thing it is about stands beside it. A page beside the assistant's pane still keeps its header
   ([D138](D138-the-corners-fraga-ai-opens-the-assistants-pane-a-card-in-the-shells-column.md) item 4), since the
   pane is as high as the window and has its own scroll; the owner was not asked about it. A short screen pins
   nothing and nothing sticks (1.4.10). What sticks is recorded under "Astryx gaps" below.
9. **A key figure** is drawn as the prototype draws one, on Hem (`lage.tsx`) and on the unit's page (`FigureTile`):
   the label in small capitals with an arrow when the tile leads somewhere, the value large in its tone's colour, and
   a line with the tone's word and the comparison. No badge, outline or tint.
10. **A floating "Fråga AI"** stands in the lower corner of every page but a conversation's, which has its box. It
    starts a new question about the page the person is on, as the rail's "Ny fråga" did; on Hem see item 14. It
    stands over the page, so three rules keep it out of the way (WCAG 2.2 AA, 2026-11-19): it is the last stop of
    the page for the keyboard; while the keyboard's focus is on a control that more than half lies under it, it
    stands in the other lower corner (2.4.11); and it is not drawn on a page that pins controls of its own at the
    window's foot (the review's decision, `PageFrame`'s `footer`), which it would lie over.

11. **A badge is a chip**, as the prototype draws one: 6 px corners, the heading face in bold, and for a status a
    tint with its colour's own words in place of a filled surface (error on red, warning on yellow, success on green,
    info on blue: Astryx's own pair for a tinted badge, the hue's text on the hue's ground, with the hue's border as
    the chip's edge). Every pair holds 5.9:1 or more in every example theme and both appearances, which
    `tests/unit/branding.test.ts` keeps. This replaces the filled red badge of
    [D63](D63-hem-is-drawn-as-the-canvas-draws-it.md) item 15.
12. **A line closes every page**: the site's name and the organisation the installation's logo names. It ends the
    column on a board and on a phone, and stands under the card elsewhere; a conversation has none.

13. **A board's blocks are cards with their heading inside** (`BoardCard`): the heading, how many it holds after it
    ("Behöver dig · 7") and the way to all of them on one line, and the content under it. A row that needs the person
    (`StatusRow`) stands on the ground's colour with a 4 px edge in its status colour, its title in bold, and at its
    end its due badge and "Öppna", the row's link. News is a card of rows with the headline in bold and the day first.
    The focus news is a card in the theme's blue tint: a line in small capitals saying what it is and when it was
    published, the headline large, and its buttons.
14. **The line to ask is one pill**, as the prototype draws its ask field: a round mark in the assistant's blue, the
    field, and "Fråga AI" inside it, on the card's ground with the card's shadow. The pill is a `Card` variant and the
    field inside it stands in a nested theme where it has no edge of its own, as the header's band is a nested theme;
    the pill shows focus with a 2 px outline that remains visible in forced colours. It takes the assistant's blue
    wherever that reaches 3:1 against the card and the theme's accent text colour elsewhere. The assistant's button is a `Button`
    variant, `ai`: a pill in the theme's info colour. The floating button of item 10 is the same button and reads
    "Fråga AI"; on Hem it is there too and leads to Hem's own line, which takes the focus, as the prototype's does.
    Hem then has two buttons that read "Fråga AI", so the floating one is named by what it does there ("Fråga AI:
    gå till frågefältet") for a screen reader.

15. **The band's end and a key figure's foot.** On the band the person is their name in bold over their unit with a
    mark that the row opens something, and the reminders' count is a badge beside the bell. Each is named by what
    it shows and what it opens (2.5.3): "Testa Testsson, Skönsmons skola, inställningar", "Påminnelser: 2". A key
    figure names the area it is from on a line of its own under its status.

16. **Personal is the prototype's register.** Over it the unit's key figures (`KeyFigure`, the tile Hem's figures
    share): how many people it lists, and for each lens how many of them need the reader, in that need's colour,
    leading to the lens. Under them one card with its heading inside, "Medarbetare" and how many, the search under the
    heading, and the table inside the card's inset, so its first column stands under the heading. The measures are
    the prototype's, read in its running page: 24 px between the figures and the card, 65 px rows (the table's
    `spacious` density), 40 px initials. A person's initials stand on the identity colour (the theme's accent with
    its `on-accent`), in every avatar, and the register's column headings are small capitals. The columns themselves
    are still what an administrator chose from the sources (D62), and a value without a tone is still ordinary text.
17. **A place of its own opens with a trail**: the site's name and the page, Astryx's `Breadcrumbs`, over the title.
    A page reached from another keeps its named way back (D116).
    **Amended 2026-11-21 (the product owner): a page of the row "Mina sidor" has no trail.** Shown Att göra with an
    item picked in a window about 1000 px high, where the trail, the title, the counts line and the tabs took about
    250 px over the list and the reading pane, the owner said: "There is quite some wasted space in the top section
    of tha pge here, leaving very little to the chat and content". Offered four changes (no trail on a row's own
    page, no counts line that repeats the tabs, the tabs on the title's line while an item is picked, and the box
    under the item one line high until used), and warned that the trail and the facts line are the prototype's look,
    which the people testing it know, the owner answered: "yes all". So a page that is itself a page of the row
    (Att göra, Kalender, Personal, Läget, Samtal, and Administration's own list on a phone) opens with its title: the
    row right above marks it (`aria-current`), and its title and the document's title name it. The shell says which
    page that is (`RowPage`: the row's current page, at its own address or under its own name); no page says it of
    itself. A page under them (an Administration section, a tool, Alla verktyg) keeps its trail, and a page reached
    from another its way back.
18. **A page's facts line is running text** under its title, 17 px in the softer ink with the prototype's air around
    the title; Hem's day line stays the small line it is.
    **Amended 2026-11-21 (the product owner, "yes all", as under item 17): no facts line that repeats the page's
    tabs.** Att göra's "6 behöver dig · 3 väntar på andra" is gone: its tabs say both numbers. The others were read
    and stay, since none repeats its tabs or title: Kalender's (its controls, or the system that does not answer),
    Personal's (how many people on which units), Läget's ("3 enheter"), Samtal's ("12 samtal") and Alla verktyg's
    (how many tools, or how many of them the filter leaves).

19. **Att göra is the prototype's Mina aktiviteter.** Over the list the piles as key figures: what needs the person,
    how much of it is overdue, what waits on others and what is done, each leading to its pile, a plain count in the
    identity colour and a status in its own. Under them one card with its heading inside, the pile's name and how
    many it holds, the filters under the heading, and the table inside the card's inset with the register's rows.
    Beside the reading pane the figures are not drawn and the list stands in the frame's card without one of its own.
    The piles are still tabs and a row still opens beside the list (D112); the prototype stacks its piles as cards of
    rows with "Öppna".
    **Amended 2026-11-21 (the product owner, "yes all", as under item 17): the piles stand on the title's line.**
    From 1025 px of window the tabs stand right after "Att göra" on its line (`PageFrame`'s `tabsOnLine`), with and
    without an item picked, so the header is one row and does not move when an item is picked; they stand after the
    title and not at the line's end, so they also stay when "Fråga AI" leaves the line. At 1024 px and below and on
    a phone they keep their own row under the title, where they stick while the queue scrolls (item 8); on the
    title's line they scroll away with the title. With the trail and the counts line gone the header is 108 px
    lower at 1440 px: the picked item's read has 452 px of a 1000 px window and 172 px of a 720 px one. The fourth
    change, the box under a picked item one line high until it is used, is not built: Astryx's `ChatComposer` always
    draws its input over a footer row with the send button, and has no prop for its rows or its least height
    (`density="compact"` takes 12 px off and was the density the owner turned down on 2026-11-18); it waits for a
    decision on what to draw there instead.

20. **Läget and Samtal are registers of the same kind.** On Läget what to take up and each group of units is a card
    with its heading inside and, for a group, how many units it has, the table inside the card's inset with the
    registers' rows; on a phone a card per unit under the group's heading, as before. Its column headings stay in
    ordinary letters, since a measure's name can be one long word that spaced capitals push out of its column. On
    Samtal the conversations are one card, "Dina samtal" and how many, the table inside it, a list on a phone. The
    prototype's Min AI, a full-window mode with the conversations in a column of their own, is not taken: it is the
    conversation's question, below.

    **Amended 2026-12-11 (the product owner): the prototype's Min AI is taken.** [D176](D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 10: the place "Samtal" is
    named "Min AI" and is a window of its own, with the way back to Start in its band, the conversations in a column
    beside the conversation, and the pages Samtal, Uppdrag, Aktivitet and Minne. A question on Start opens a
    conversation there. Not built: until it is, Samtal is the register this item describes.

**Not taken yet.** The prototype answers a question under the field on its start page and keeps conversations in a
full-window mode (taken on 2026-12-11, item 20's amendment, and not built); Clew still opens the conversation's page ([D125](D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md),
[D128](D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md)). The
dot before a chip's word is not drawn: Astryx's `Badge` is one component for a status and for a count, and a dot
belongs to the first only, so it waits for the two to be told apart where they are used. "Anpassa startsidan" is not
built. The prototype's suggestions under the ask field are not drawn (D126 rule 8 took Hem's away). A piece of news
carries no lead and no picture in Clew's news contract, so the news card and the focus news show neither. Clew's own names stand: Att göra, Samtal, Behöver
dig.

**Astryx gaps.** Recorded here, not filed (the product owner decided on 2026-11-04 that Clew sends no gap reports).

- The rule the prototype draws between the logo and the site's name is not drawn: Astryx's vertical `Divider` takes
  no height in a `TopNavHeading`'s logo slot, and the slot holds nothing else that draws a line.
- Astryx places nothing in a corner of the window: `Button` has `elevation`, which the `ButtonFloating` template
  uses, and no position. The floating button of item 10 is that button in one element with one inline `style`
  (`position: fixed` and its two insets, `apps/web/src/components/shell/assistant-corner.tsx`), and the same file
  holds the rule that moves it off the control the keyboard is on (it reads where the focus is when the focus
  moves). This is the exception `CLAUDE.md` asks a decision to record before anything custom is written; nothing
  else is positioned by hand.
- Astryx has no sticky on its layout primitives (recorded 2026-11-21, Astryx 0.7.16). `Layout` pins a
  `LayoutHeader` from the start and cannot let a title scroll away and then hold the row under it; `LayoutContent`
  and `LayoutPanel` only document `isScrollable={false}` "for auto-height layouts where sticky positioning needs to
  work with parent containers", and `ScrollableArea` only `stickyContainment`: the sticking element is the
  caller's. Astryx's own `course-detail` page template says so ("no sticky prop on Astryx layout primitives —
  #2613") and writes `position: sticky` in an inline `style` on a `VStack`, as its
  `ScrollableAreaStickyGroupHeaders` block does in StyleX. The product owner allowed the same by hand, first on
  2026-11-21 ("yes do step 1, and allow the exception") for item 8's tab row, and again on 2026-12-04, when every
  page came to scroll as one (item 8 as amended 2026-12-04; "Ja, panelen stannar"). Three things stick now, each an
  inline `style` on one Astryx stack in `PageFrame` alone (`apps/web/src/components/shell/page-frame.tsx`), each
  only on a page that scrolls as one and never on a short screen (1.4.10):
  - *The tab row* (`STUCK_TABS`) at the top of the window: `position: sticky` at the top edge, a layer over the
    page's content (`z-index: 1`) and the ground's colour behind it (`--color-background-body`) on the `VStack`
    around the page's tabs, with the scroller's `scroll-padding-top` of the row's room in tokens (`STUCK_ROOM`,
    `--spacing-10` plus `--spacing-6`), set from the same file, so that a control the keyboard reaches is never
    hidden under the row (2.4.11).
  - *A panel that stays* (`STUCK_PANEL`, the component `Stays`) beside the column: an editor's panel before it (an
    entrance's workspace, a guidance page's editor, by `startStays`) and a page's own pane at its end (Att göra's
    reading pane, a tool's result beside its form), not on a phone. `position: sticky` on the `HStack` around the
    panel, at the top edge or under a sticking tab row (`STUCK_ROOM`), no higher than the room the window leaves
    there less the page's end (`PAGE_END`, `--spacing-12` plus `--spacing-3`, the closing line and the column's
    inset, so a panel as high as the room is not pushed up under the shell's header at the very end of the page),
    and the panel scrolls in itself. That room is the page's scroller's own height, which no token holds (the
    shell's header and any banner take the rest of the window), so each staying panel has one `ResizeObserver` on
    the scroller, which writes its height into a custom property of the panel's own (`--clew-window-room`) and
    writes it again when the scroller changes size; the panel's height is computed from it in CSS. The page's own
    pane is that high from its first frame, since what it holds measures itself against it.
  - *The page's foot* (`STUCK_FOOT`), the review's decision, at the window's foot: `position: sticky` at the
    bottom edge, a layer over the content and the colour of the surface it stands on behind it
    (`--color-background-card`, or `--color-background-body` on a phone, where the page is the window), on the
    `VStack` around the page's `LayoutFooter`, on a phone too. A control that takes the focus under it is brought
    up over it (2.4.11) by one `focusin` listener on the page's scroller, which scrolls it to the middle of the room
    above the foot and never past its own top. The tab row's way, a `scroll-padding-bottom` of the foot's height,
    was tried and not taken: it also lifted the foot's own buttons out of its room, and the review, which opens on
    its decision's verb, opened scrolled by half a window with its title gone.

  No stylesheet comes with them. The facts' panel does not stick. They go the day Astryx ships a
  sticky for a row and a panel in a scrolling `Layout`.
- Astryx's page template `editor` is the workspace a guidance page is edited in
  ([D178](D178-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md),
  step 2). The template writes inline styles of its own for what it says "Astryx has no prop for": a ring on the
  selected block, the canvas's width, the side panel's width, the workspace's height and a circle behind an icon.
  The product owner allowed them on 2026-12-02 ("record the gap in D130 and build the editor"), and when the
  workspace was built that day none was needed (Astryx 0.7.17): the selected block is `SelectableCard`, the
  canvas's width is `VStack maxWidth`, the panel's is `LayoutPanel width`, the height is the page frame's pinned
  layout, and no block is drawn with the circle. So no exception is taken and none stands:
  `packages/ui/src/components/editor-workspace.tsx` has no inline style, and one written there later needs a gap
  recorded here first, as everywhere. Since 2026-12-04 neither the page editor nor an entrance's workspace pins the
  frame (the product owner: the whole page scrolls, [D169](D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md)
  item 3), so the workspace has the page's height and still needs no style of its own; the panel stays in the
  window beside the canvas by the page frame's staying panel, recorded with the other sticky things above.
- Astryx has no card that is one choice of several (recorded 2026-12-03, Astryx 0.7.17). In the page editor a
  block on the canvas is chosen with `SelectableCard`, whose own guidance says not to use it for a single-select
  group: it is a checkbox, and here at most one is ever checked. Looked for and found unfit: `RadioList` (meant
  for two to seven options; its arrow keys would choose every block they pass; a radio cannot be let go, which is
  how the page's own fields are reached), `ToggleButtonGroup` (holds buttons, not content), `List` (marks a row
  current and has no selection or roving focus), the `editor` template's own `Card` with `onClick` (not reached by
  the keyboard), and `SelectableCardGroup`, which makes the card a radio and is the fitting pattern, but stands
  in Astryx's Lab package, published only as a placeholder version. The product owner allowed the exception on
  2026-12-03 ("record the SelectableCard gap in D130"), for the canvas of the page editor and nothing else
  (`packages/ui/src/components/editor-workspace.tsx`): each block is one stop for the keyboard, named by its
  kind, its place and its first words, and says whether it is chosen. It goes the day Astryx ships a
  single-select group of cards outside Lab.
- Astryx has no field that reads as the text it holds (recorded 2026-12-04, Astryx 0.7.17). An entrance's workspace
  writes a section's heading and the line under it where they stand
  ([D169](D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md) item 2, as
  amended): `TextInput` has no variant without its box, and `bun run astryx search` for in-place editing finds
  nothing. The product owner allowed Clew's own on 2026-12-04 ("Om astryx inte har det så får vi bygga redigerbara
  komponenter som ändå följer Astryx look n feel"). It is `InlineText`, in `packages/ui/src/components/inline-text.tsx`
  alone: a native `<input>` named by its label, with Astryx's `VStack`, `Text` (the problem under it), `Tooltip` (why
  it waits) and `VisuallyHidden` around it, drawn by its own stylesheet, `inline-text.css`, which only that file
  imports and which writes no value that is not an Astryx token: the heading's or the line's type tokens, a dashed
  rule in the emphasized border colour that says it can be written in, Astryx's hover overlay, focus ring and error
  border. The section's heading stays in the page's outline, visually hidden. It goes the day Astryx ships a text
  field that reads as its text.
- Astryx sorts only the rows of a `List` (recorded 2026-12-04, Astryx 0.7.17): `createReorderable` serves `List` and
  nothing else, so it cannot sort an entrance's sections and the cards in each section's grid, nor carry a card from
  one section to another (D169 item 2, as amended). The product owner allowed a library for it on 2026-12-04 and
  proposed dnd-kit. The sortable board is `SortableBoard`, `SortableGroup`, `SortableItem` and `SortableHandle` in
  `packages/ui/src/components/sortable-board.tsx` alone, the one file that imports dnd-kit (`@dnd-kit/core`
  6.3.1, `@dnd-kit/sortable` 10.0.0 and `@dnd-kit/utilities` 3.2.2, MIT; [licence record](../reference/licences.md)),
  as FullCalendar is imported in `calendar.tsx` alone. dnd-kit manages the dragging, the keyboard's moves and what is
  said, and draws nothing: the sections and cards are the page's Astryx components and each handle is Astryx's
  `IconButton`. What is drawn by hand is one `div` around each group and each thing, which dnd-kit moves with an
  inline `transform`; dnd-kit's overlay, holding the page's copy of what is carried, with the width and height of the
  place it would land in written inline; and a stylesheet, `sortable-board.css`, which only that file imports, in
  Astryx's tokens: the motion tokens for the slide, and, since Astryx has no opacity token, the place the carried
  thing would land in drawn as an empty slot of its size with a dashed outline in the emphasized border colour and
  the hover overlay, and a section's copy raised on the surface colour with Astryx's high shadow. The web app's
  content security policy already allows inline styles (`style-src 'self' 'unsafe-inline'`). The buttons that move a
  section or a card a place stay beside each handle, so dragging is never the only way (2.5.7). It goes the day
  Astryx ships sorting for groups of cards in a grid.
- Astryx's `ChatLayout` gives the dock of an external scroller no width of its own (recorded 2026-12-07, Astryx
  0.7.17). Given a `scrollRef`, which is how the conversation scrolls as one page where nothing stands beside its
  transcript (item 8), the box is docked against the window, as wide as the window less the dock's own inset of
  12 px a side, and no prop says otherwise. `apps/web/src/pages/conversation.tsx` alone therefore gives the box the
  shell's column with Astryx's stacks: the column's width less that inset (`DOCK_INSET`), then the column's and the
  card's insets, so that it stands where it stands under a pinned transcript. No style is written and nothing is
  positioned by hand. The product owner asked for the conversation to scroll as one on 2026-12-03 and again on
  2026-12-04. It goes the day the dock takes a width, or follows the element it is told scrolls.

**Why.** Oliver Borgström asked on 2026-11-18 for the same look and layout as the startsidan prototype, and whether
to build Clew's own components for it. Composing Clew's components from Astryx's keeps the rule that makes Clew one
system an outside municipality can theme and maintain, and keeps Astryx's keyboard, focus and role handling under
every surface; components drawn from nothing would give the same pixels and end both. Every page reaches Astryx
through `@clew/ui`, so a component that has to be replaced is replaced there.

**Replaces.** The rail of [D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md) (its item 10, the
sheet beside the rail of item 12 and the pane at the sheet's far edge, Hem's order and tile on its board) and of
[D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item 1; the type sizes
of [D71](D71-three-type-levels-and-an-area-mark-whose-colour-is-the-system.md) and
[D48](D48-one-next-step-the-rest-one-step-away.md) (their three levels and one filled button stand); Neutral's Figtree
in [D46](D46-astryx-neutral-is-the-default-theme.md); "typography, motion, radii" staying Astryx's in
[D38](D38-municipal-branding-uses-astryx-themes.md), for typography and radii.

**Amended 2026-11-21 by [D142](D142-an-item-reviewed-row-by-row-has-one-page-and-a-rows-button-names-the-next-press.md).** Item 13: the button at the end of a row of "Behöver dig" names the person's next press ("Granska 3", the item's one decision, else "Öppna"); on a row whose button runs, the title is the link to the item's page.
**Amended 2026-11-23: what a phone changes.** The reference is drawn for a wide window; the review of the phone view
([review](../reviews/2026-11-23-the-mobile-view.md)) found four places where following it there worked against the
person, and the product owner asked for them to be put right.

1. *The band is one row down to 320 px.* On a phone the band's controls, "Meny" included, are marks alone, each a
   44 px target on a touch screen, standing edge to edge (item 6). With "Meny" labelled and gaps between them the row
   needed exactly 375 px, so under that the controls fell to a second row.
2. *Hem's work comes before Läget on a phone* (item 13). The reference has the key figures first; one under the other
   they are a screen, which put "Behöver dig" a screen and a half down on the page that exists to show it.
3. *A key figure has a row to itself under 480 px* (`FigureRow`). Two to a row, as the reference has them, left each a
   154 px card: a value broke over two lines, and a label was clipped behind a scrollbar of the card's own (1.4.10).
4. *The floating "Fråga AI" is the mark alone on a phone* (item 14): a round 48 px button named "Fråga AI". With its
   label it was 139 px wide and lay over a row's "Öppna", a figure's value or a heading wherever the page stood.

## Amendment, 2026-11-23: on a phone Att göra's queue is a list

A review of the phone view on 2026-11-23 measured Att göra signed in as a manager on the development stack. Item 19
draws the pile as a table at every width, and below 768 px that did not hold. At 375 px the title column was 157 px
and the Status column 120 px, which in four rows of six held one lowercase word or a dot alone; titles wrapped to
three to five lines, so a row was 119 to 155 px tall, and only the title, 133 px wide (96 px at 320 px), was the link.
At 320 px the table's wrapper was the page's one sideways scroller. Over the first row stood the page's title, "Fråga
assistenten", the tabs, the card's heading saying the current tab's name a second time, and the filter and the system
on a row each. The state was a dot in the warning colour with "försenad", where Hem draws the same state of the same
work item as a red badge, "Försenad".

Below 768 px (`mobileQuery`, the line every phone decision follows) the pile is drawn like this. A wide window keeps
item 19 as it stands, the table included, and so does the window between 768 px and the 900 px of column under which
a row leads to the item's page.

1. **Each work item is one row of Astryx's `List`**, the app's one link row (`LinkRow`, as Samtal's phone list of
   item 20): the title, which is the row's one link and tab stop and is named by the title alone, and the row around
   it that link's target, so a press anywhere on it opens the item's page. Under the title one supporting line: the
   system (none for an item from Clew itself), the unit for a person with several
   ([D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)), and what the table's row says
   under its title (whom it is about, or why it is here, and "kan vara gammal" at its end when the system does not
   answer). Neither line is cut: at 320 px they take the lines they need. Rows are divided by a rule.
   [D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) first built the
   queue's rows as `List` and `ListItem` too (its Astryx gap 2), before
   [D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md) rule 2 made them a table.
2. **Where it stands is said in words under that line**, since there is no Status column. A plain to-do says when it
   is due as the badge its row on Hem and its own page draw ("Försenad", "I dag", "Fredag", "Vecka 48"), so one state
   of one work item is one badge in the three places. Every other state is the vocabulary's mark with its word
   ([D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md) item 13: "Väntar · inte nu", "Klart · i dag
   08.13", "Obekräftat · 1 av 3"). A to-do with no day and nothing else to say draws none: the pile says that it needs
   the person. A dot never stands alone. D126 item 13's Status column, and the dot that carries the whole mark as its
   name under Behöver dig, are the wide window's.
3. **The card's heading is not drawn.** The current tab stands directly over the card and says the same words. The
   heading and how many rows the filter left stay for a screen reader, the heading still names the region, and the
   outline keeps its level 2 (`BoardCard`'s `isHeadingHidden`, Astryx's `VisuallyHidden`).
4. **The filter and the system share a row where they fit**: the menu's button keeps its own width and the field
   takes what it leaves (131 px beside "Alla system" at 375 px at touch size). Below 360 px (`tightQuery`), or under a
   system whose name is longer than twelve characters, the menu stands under the field, which then has the card's
   width.

What narrows the rows, what is said aloud when it does, the addresses, where a row leads and where the focus goes are
unchanged. Not changed either, and still over the first row on a phone: the four key figures of item 19, one under
the other below 480 px (item 3 of the amendment above).

The choices in items 2 to 4 are the build's own; nobody outside the repository has used them. The two canvases that
draw Att göra on a phone (boards PhoneInbox of D112's canvas and the phone frames of D126's) could not be opened from
the account this was built with, so the row follows what the repository records of them and what Hem and Samtal
already draw.

Built in `apps/web/src/pages/todo.tsx`, `apps/web/src/components/work/work-row.tsx` (`LinkRow`'s `below` and
`titleLines`), `packages/ui/src/components/board-card.tsx` and `apps/web/src/media.ts`. `tests/a11y/queue.spec.ts`
has the phone's cases (the row, its one link and its target, the tab order and the focus ring, the filter's row at
375 and 320 px, the count said and kept, a silent system); `reflow.spec.ts`, `axe.spec.ts` and `optimistic.spec.ts`
name the list where they named the table on a phone.

**Amended 2026-11-30: a source's key figures are key figures.** Oliver Borgström asked for the page of IT costs to
look more like the prototype's. Two things changed, for every source:

1. A source's declared key figures (`MetricView`, a `metrics` view and a record's `metrics`) are drawn with `KeyFigure`
   in a `FigureRow`, the tile item 9 gives every key figure: the label in small capitals, the value in its tone's
   colour, under it the tone in words, what the value is compared with and its target, and last what the figure is
   about and when it was read. Before, they were plain cards three to a row with a badge for the tone. Figures that
   are all about the same thing and read at the same minute say so once, in a line under the row: four tiles with the
   same last line read as noise (the same day).
2. On a record's page the key figures stand directly under the title, across the page (`part="figures"` of
   `DeclaredView`, the page frame's `below`), where four fit on one line; beside the facts' panel a value like
   "623 244 kr" broke over two. Under an answer and beside a conversation they stay in the column.

   A record whose answer has no fact has no panel of facts, where it would say only "Inget att visa." (`hasFacts`).

3. One series over categories is drawn after the prototype's "Per kategori" (Oliver Borgström, the same day, after
   seeing the chart with its table under it): a row a category with its name, its value in words at the row's end
   and a bar under them, each row Astryx's `ProgressBar` with its label and value text shown (`CategoryBars` in
   `presentation.tsx`). Unlike the prototype's, the bar is the category's share of the sum of them all, and the share
   is said in per cent beside the value: drawn against the largest, the largest stood full, which Oliver Borgström
   read as a ceiling that was reached where there is none. So such a series is read as the parts of a whole; one in
   per cent is drawn of a hundred. The list is its own table, so no chart is drawn and no table repeats it;
   the bounded SVG chart with its table (D79) stays for a series over time, for several series, and for values below
   zero. Before, such a series was outlined bars with a name under the first and the last only and no value, so the
   table under it had to be read to understand it.

4. A source's table on a page of its own has the register's measure (2026-12-01; `registerTable`, as Personal's,
   Att göra's and Samtal's tables have): a declared view's rows on their own page and a record's rows on the record's
   page. It was Astryx's compact table everywhere, 30 px rows with 4 by 8 px in a cell, where the prototype's tables
   have 21 px over and under a cell's content. Oliver Borgström saw it on the page of IT costs: a price ended against
   the start of the next column, and a type stood beside a service's name where it fitted and under it where it did
   not, so the rows were of two heights. In such a table a value beside a name now stands under it, on a line of its
   own, as the prototype sets a name with a line under it, and a number ends its cell. Under a section, in the panel
   and under an answer the table is compact as before. Read in Clew at 1440 px: rows of 65 px with two lines and 46 px
   with one, 12 px over and under a cell's content. The table stands inside its card's inset (24 px on every side,
   `CARD_INSET`) and its column headings are small capitals, as Personal's, Samtal's and Att göra's are: flush to
   the card with Astryx's own headings, a heading stood 8 px from the card's edge in 14 px text, which Oliver Borgström
   saw as the wrong padding in the table's head. What still differs from the prototype's tables, read in its source
   since it was not running: its cells have 21 px over and under where the register's measure has 12, and its table
   stands in a card with a heading and a count where a record's rows stand in a card without one.

What the prototype's IT-kostnader has and Clew's page does not: the people who have left as a list with a button on
the unit's page (Clew has the key figure, which leads to the list of those services, D157);
the table by person with initials and a chip on that same page (it is a page of its own, since a record's item table
cannot open a row); and the two columns of cards. Each of those is the closed catalogue of views (D100), not a
measure.


## The year plan's page, 2026-12-14

The year's page ([D168](D168-the-year-plan-is-an-owned-domain-entries-an-administrator-writes-shown-to-the-managers-they-are-for.md)
item 12) was first built as a list of board cards. Oliver Borgström saw that it was not the prototype's design and
asked to have it rebuilt after the prototype's "Året för dig" (`packages/modules/arshjul` there, at its commit
`831f215`). It was compared with the prototype's source and not in the running prototype, which could not be started
on the machine (its installed packages were older than its lockfile and it asks for a Yarn that was not installed),
so no measure has been read in both.

What the page now has from the prototype: what is on now set apart on a tinted surface, the year ahead as a timeline
of bars under the months, the list month by month with the month's name in a column beside its card, and rows that
open to the text and to why the reader has the occurrence.

What still differs, and why:

1. **The timeline starts today**, where the prototype's starts at the first of the month and marks today with a line.
   Clew's year is read from today and twelve months on, so nothing has passed and there is no "Har passerat"; today
   is the timeline's left edge, which the line under it says.
2. **One band of rows**, where the prototype has a row per service. An entry in Clew is written by an administrator
   and belongs to no service, so there is no choice of service over the page either.
3. **No lines down the months and no name on hover.** Astryx's `Grid` places the bars; a line through the rows and a
   tooltip on a bar would be drawn by hand. A bar too narrow for its name is named by the list.
4. **What is on now has no inner cards.** The prototype's panel holds white cards; Astryx's guidance is that a card
   does not stand in a card, so each is a column of text on the tinted card.
5. **Measures.** 24 px between the sections where the prototype has 32, since the sections of a page share
   `SECTION_GAP`; the title is the page's name, "Årshjulet", with a facts line, where the prototype has a small
   label over "Året för dig" and a paragraph under it.
6. **The administration is a dialog over the list**, as Clew's other administration pages are, where the prototype
   has a page per entry. Its mark of who changed an entry and when, and its "Vem som förvaltar vad", are not built.

### The year plan on Hem, 2026-12-14

Hem's block was rebuilt the same day after the prototype's "Återkommande händelser" (`packages/modules/kalender`,
`Aterkommande.tsx`, read in the source at `831f215`): a card in the narrow column with that name and the way to the
year beside it, and rows of a bold title, one quiet line and a mark at the row's end. Read in the browser at 1440 px, a
row is 56 px high, as a row of "Nyheter" under it is.

What still differs, and why:

1. **The mark says only how far off the day is** ("6 dagar kvar", "Om 7 dagar"), a warning in the last week of what
   is on. The prototype's also says "Ej påbörjad" and "Klar"; Clew stores nothing about a person in the year plan
   (D168), so there is no progress to mark.
2. **The quiet line carries the entry's link** after the day, where the prototype's carries a comment. What the entry
   asks is a sentence or more and stands on the year's page.
3. **The way to the year reads "Årshjul"**, with no arrow, as "Kalender" and "Alla nyheter" beside it have none.
4. **No tool tile and no suggestion.** Hem has neither (D126).

The same day the prototype's focus surface was built for the year plan too, after Oliver Borgström said that what the
manager has to act on has another place and look on the first page (D168 item 13). An entry the administrator marks as
something to do takes the surface while it is on, in the card the focus news has (`YearPlanFocus`), read in the
browser at 1440 px and at 375 px. What differs from the prototype's `FokusYta`:

1. **No list of things to do and no reminder box.** The prototype's card holds "Din att göra-lista", numbered links
   with a day each, and a reminder with a button, both given by the service's code. An entry in Clew is a title, a
   text and one link, so the card holds those: the link is the filled button.
2. **Stäng stands with the buttons**, where the prototype's is in the card's corner; nothing is placed by hand.
   What was closed is kept in the browser, where the prototype keeps it on the server.
3. **No picture and no highlights**, as Clew's focus news has none.

