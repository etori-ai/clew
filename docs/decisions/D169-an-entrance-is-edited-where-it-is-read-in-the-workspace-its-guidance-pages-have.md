# D169 · An entrance is edited where it is read, in the workspace its guidance pages have

**Status:** provisional (product owner, 2026-12-04: "Ersätt radlistan helt, rita canvasen", then "börja bygg"; accepted when the editors of two entrances have filled and published them in an installation with it) · **Date:** 2026-12-04 · **Area:** ui, product

Written under the working number D169, since branches not yet on `main` use numbers up to D168; the number is taken
from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Context.** The product owner walked through the entrances as built
([D165](D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md),
steps 1 to 3) in the running app on 2026-12-04 and said that editing should be closer to WYSIWYG. What the walk
showed:

- an editor changed an entrance as rows under Administration (the tabs Innehåll and Inställningar, and the page
  "Lägg till från anslutna system"), which do not look like what the reader gets, and a guidance page in a workspace
  of another kind;
- the reader's page had no way to its editing;
- making an entrance asked for a name and an address and left a shell with no view, no readers and no editors;
- the list of what may be added showed the descriptions connectors write for the model.

**Decision.** The design is the canvas "Clew · an entrance is edited where it is read", boards 1 to 9, rendered from
`.claude/canvas-apps/app/boards/Redigera.tsx`.

1. **One workspace.** An entrance is edited in the workspace a guidance page is written in (`EditorPanel`,
   `EditorTabs`, `EditorCanvas`, `EditorBlock` of `packages/ui/src/components/editor-workspace.tsx`, after Astryx's
   `editor` template): the entrance on the canvas as its reader meets it, a card selected on it, its fields in the
   panel. The tabs Innehåll and Inställningar and the page "Lägg till från anslutna system" are gone.
2. **The canvas is the reader's page.** A card on it is drawn by what draws it for the reader. A section carries its
   tools at its heading. A thing is moved by buttons; dragging is never the only way.
   *Amended (product owner, 2026-12-04, on the built workspace: "Helst vill jag inte ha en knapp för att redigera
   detta, man bör kunna redigera titel, sortera om block inline", and "kan vi få till så korten ändrar storlek när man
   drar mellan sektioner").* A section's heading and the line under it are written where they stand on the canvas,
   with no button or dialog for them. Sections and cards are sorted by dragging them on the canvas, a card also into
   another section of the view, as well as by the buttons, which stay, so dragging is still never the only way. A
   section's things stand in one grid, so a card carried into a section of figures takes a figure's cell before it is
   let go, and the reader's page draws a section the same way. Where Astryx has no component for these, Clew builds
   its own in Astryx's look ("Om astryx inte har det så får vi bygga redigerbara komponenter som ändå följer Astryx
   look n feel"), each recorded under D130's Astryx gaps. "Förhandsvisa" draws everything the view places (product
   owner, 2026-12-04, to the builder's proposal: "Ja så ska det nog vara"): what the editor may not use themselves is
   marked and leads nowhere, and says why, and one line at its top says what a preview cannot show.
3. **The panel.** "Innehåll" holds what may be added (a section, a thing of a connected system, a guidance page, a
   link), the view's sections in order and the entrance's pages. "Egenskaper" holds the selected card's line, its
   section, what its editor is told of it and its place; with nothing selected it holds the entrance's name and line,
   its readers and its views.
   *Amended (product owner, 2026-12-04, on the built workspace: "Även här behöver vi göra så hela contentdelen
   scrollar, det blir för trångt att scrolla inuti den vita containern, detta är generellt").* The panel is not held
   beside the canvas while the canvas scrolls on its own: the whole page scrolls under the shell's header, the panel
   with it, here and in the guidance page's editor. A section added from the panel stands on the canvas at once, its
   heading written there.
   *Amended again (product owner, 2026-12-04, asked whether the panel should stay in the window while the page
   scrolls: "Ja, panelen stannar").* The panel stays in the window beside the canvas while the page scrolls as one, in
   the workspace and in the guidance page's editor, so the fields of a card selected far down are in reach; it
   scrolls in itself where it holds more than the window.
4. **Adding from connected systems stands in the panel**, the entrance beside it. A row says the thing's name, its
   kind, its system and how many readers it is offered. It does not show the source's description, which is written
   for the model. A line for people in a connector's manifest would be a change to the connector protocol and is not
   made here.
5. **The way in is on the entrance.** The reader's page shows "Redigera" to whoever keeps the entrance (one of its
   editors, or `admin.entrances`); the read says so (`keeps`). Nobody else is shown it.
   *Amended (product owner, 2026-12-04, asked whether a keeper outside the entrance's audience may read its page:
   "Den som håller får läsa", and whether the menu lists it for them: "Bara i målgruppen").* Whoever keeps an entrance
   may read its published page and its guidance pages, whatever its audience says, so the way in is there for every
   keeper; the menu's "Verktyg › Ingångar" lists an entrance for its audience alone, and a keeper outside it reaches
   the page from Administration › Ingångar and by its address.
6. **Making an entrance asks what it cannot be used without**: its name and address, who reads it, who keeps it. It
   is a page (`/admin/entrances/new`) and ends in the workspace. An entrance not taken in from a file is made with
   one view, named as the entrance and first for everyone.
7. **Administration › Ingångar keeps what only an administrator does**: making an entrance, choosing its editors and
   whether publishing is kept to an administrator, exporting and removing. An editor reaches an entrance from its own
   page.
8. **Addresses stay.** The workspace is at `/admin/entrances/<name>`; `/settings` and `/add` under it lead there
   ([D43](D43-addresses-are-english.md)).
9. **Unchanged:** the document and its contract, the closed kinds of item and of block, that every change is saved
   at once against the draft's revision with its audit row, that an editor places only what they may use, the
   guidance page's editor, publishing, and export and import as a document.
   *Amended (product owner, 2026-12-04, on the built workspace: "när man gör en ändring så får man en dirty state som
   visar en spara ändringar knapp").* In the workspace a change is no longer saved at once. It is held in the page and
   drawn at once, and nothing is sent until "Spara ändringar", which sends the whole draft once against the revision
   the first held change was made over, with one `entrance.change` row; a draft saved by someone else since is still
   refused. While something is held the head says so and offers "Ångra ändringar", "Publicera" waits until nothing is
   held, and leaving the workspace asks first. The guidance page's editor still saves each change at once, as before.
   *Amended again (product owner, 2026-12-04, asked whether the guidance page's editor should work the same way: "Ja,
   samma läge").* The guidance page's editor holds its changes as the workspace does. One held draft per entrance goes
   with the editor between the workspace, the editors of its guidance pages and the page that chooses cards for a
   page, unsaved, and any of them saves it with "Spara ändringar"; an entry's own "Spara" is gone. Moving between the
   entrance's pages does not ask; leaving the entrance's pages with something held does. A page made in the workspace
   can be written in its editor before the first save.

**As built** (2026-12-04, on the branch `entrances-step-3`, rebuilt the same day after the product owner tried it in
the running stack, and changed again on their answers to the questions that left; the code is what binds: `apps/web/src/pages/admin/entrance-*.tsx`, and in
`packages/ui/src/components/` the files `editor-workspace.tsx`, `inline-text.tsx`, `sortable-board.tsx` and
`board-section.tsx`):

- Items 1 and 2. The workspace is drawn in Administration's frame in place of its sections' panel (`AdminShell`'s
  `workspace`), not pinned (`pinned: false`), so the page scrolls as one, and its panel stays in the window beside the
  canvas (`startStays`, which `AdminFrame` passes for every workspace, the page editor's too; the page frame's staying
  panel, recorded in D130's Astryx gaps), scrolling in itself; not on a phone, where the panel is folded, nor on a
  short screen. `EditorTabs` takes the first tab's name
  (`first`, "Block" unless a page says otherwise), so the page editor keeps its word and the entrance's tab is
  "Innehåll". `EditorCanvas` has a fourth width, `board`, the whole width beside the panel, which "Dator" shows for an
  entrance; "Platta" and "Telefon" are as before. Each card is an `EditorBlock` holding what the reader's card says
  (`ItemCardWords`, and `KeyFigureWords` for a figure), inert, named by its kind, its name and its place ("Verktyg,
  Fakturor, 2 av 6 i Verktyg"), with its handle "Flytta …" at its top end. A section's heading and line are two
  `InlineText` fields, Clew's own (D130's Astryx gaps): every keystroke is the held draft at once, Enter keeps what is
  written, Escape puts back what the field held when the focus came, and the heading stays in the page's outline,
  visually hidden. A section's tools stand at the end of its heading's line (`BoardSection`'s `end`): "Lägg till" (a
  menu of "Från anslutna system", "Vägledningssida", "Sida i ingången" and "Länk"), its handle "Flytta avsnittet …",
  "Flytta upp avsnittet …", "Flytta ned avsnittet …" and "Ta bort avsnittet …". The canvas sorts with dnd-kit
  (`SortableBoard`, `packages/ui/src/components/sortable-board.tsx`, D130's Astryx gaps): a pointer takes a card
  anywhere on it, and a section by its handle, once it has moved 6 px, so a click still selects; a finger holds still
  for a quarter of a second; the keyboard picks up on the handle with Space or Enter, moves with the arrow keys and
  drops with Space or Enter or puts back with Escape, each step said in the page's words. A card may be dropped in
  another section of the view, at a place. The copy that follows the pointer takes the size of the cell it would land
  in. A card is also moved earlier or later by buttons in Egenskaper, and to another section by the selector
  "Avsnitt", which puts it last there; the panel's rows of sections are sorted by Astryx's reorderable list. A
  section's things stand in one grid (`SectionGrid`): the figures' columns where it holds a figure, the card grid's
  otherwise. The views are chosen with the reader's own "Visa som" on the canvas, with "Ny vy" beside it. The head
  holds the state, "Förhandsvisa", and either "Publicera" or, while a change is held, the badge "Osparade ändringar"
  with "Ångra ändringar" and "Spara ändringar"; on a phone "Redigera ingången" opens the tabs in a dialog over the
  window. Its way back is "Till ingången", or "Ingångar" while the entrance was never published. The card selected,
  the view shown, the section added to and each dialog are in the address.
- Item 2, the preview. "Förhandsvisa" draws the draft as it is held, unsaved changes too, at the page's width with no
  panel: every section of the view that holds something and every thing it places. A thing the editor may not use is
  marked "Visas inte för dig", and its card is a button named with its reason ("Du får inte använda det här själv, så
  kortet leder ingenstans i förhandsvisningen."), which says it in the card when pressed; a figure the editor may not
  use is a tile with the mark and no link. A thing offered to no reader keeps "Erbjuds ingen läsare". The line at the
  top is "Varje läsare ser bara det som hen själv får använda. I siffrorna ser varje läsare sitt eget värde."
- Item 3. Egenskaper with nothing selected holds the entrance's name and line ("Beskrivning"), "Vem får läsa
  ingången", its views (each opened in a dialog to change its name and whom it opens first for, moved by buttons,
  removed, "Ny vy"), and its editors shown and not changed, with the line that an administrator changes them under
  Administration › Ingångar. A section added from the panel's "Avsnitt" or the canvas's "Nytt avsnitt" stands last in
  the view with an empty heading, which takes the focus.
- Item 9, saving. One held draft per entrance and session lives in the entrance's one saving
  (`EntranceSaving` in `entrance-save.ts`), and every page of the entrance edits it: the workspace, each guidance
  page's editor and the page that chooses cards for a page. Their unsaved state is one implementation
  (`useHeldEditing` in `entrance-parts.tsx`): the badge "Osparade ändringar" beside the state, "Ångra ändringar" and
  "Spara ändringar" at the end of the title's line, the conflict's banner and the line of a refused save, and the two
  questions. Every change, on the canvas, in the panel, in a dialog and in a guidance page's fields as they are
  written, is held and drawn at once; an entry's own "Spara" is gone. "Spara ändringar", on any of the pages, first
  checks the whole draft for what the browser can see the server would refuse (`documentProblems`: an empty name of
  the entrance or a view, an empty heading, a link's name or address, and a guidance page's own fields and entries,
  a test's one right answer and the outcomes' rule among them); the first is said at its field with the focus there,
  and one that another page of the entrance draws is shown there, which the editor is taken to. Nothing is sent
  then. Otherwise the whole draft goes once, tidied, against the revision the first held change was made over
  (`PUT …/draft`), "Ändringarna är sparade i utkastet." is said and the focus goes to the title; what was written
  while the save was on its way stays held. The server's refusal is said under the head ("Ändringarna sparades
  inte. … Det du har ändrat står kvar.") with the focus there, and nothing written is thrown away. "Ångra ändringar"
  asks first ("Ångra ändringarna?") and then draws the draft as saved. A draft saved by someone else since stops
  every change and keeps what was written until "Läs in igen", which lets it go. A link pressed on the page that
  leads out of the entrance's pages (anything not under `/admin/entrances/<name>`, the entrance's own page and its
  way back among them) with something held asks "Spara ändringarna?" with "Stanna kvar", "Gå vidare utan att spara"
  and "Spara och gå vidare"; a link between the entrance's pages does not ask, since the draft goes along; closing or
  reloading the tab gets the browser's own question. A new guidance page made in the workspace is held with its card,
  and its editor, opened from its row or "Öppna sidan", writes it before anything is saved. "Publicera" stands in the
  workspace while nothing is held, disabled with why when there is nothing to publish ("Det som är sparat är redan
  publicerat.") or when an administrator publishes ("Den här ingången publiceras av en administratör.").
- Item 4. In the panel the offers have a search by name or system and a filter "Från" by system, and a row is the
  thing's name, its kind and system ("Verktyg · Ekonomisystemet") and "Erbjuds …". A thing added stands in its section
  at once, selected, and the focus stays on its row, which says "Tillagd". Its line under the name starts empty
  (`itemOfOffer` in `entrance-draft.ts`): the source's description is not put on the card either, so the editor
  writes the line a reader gets. The page that chooses things of connected
  systems for a group of cards on a guidance page (`/admin/entrances/<name>/add?page=<key>&block=<id>`, from the page
  editor's "Lägg till kort" › "Något som redan finns") is still a page of its own, a table with "Klar" back to the page
  editor; its rows now say what the panel's say (the name, "Sort", "Från", "Erbjuds ingångens läsare"), never the
  source's description, and its search is by name and system. So the second sentence of item 4 holds there too; the
  first does not.
- Item 5. The reader's read carries `keeps`, true for the entrance's editors and for `admin.entrances`. "Redigera"
  stands between "Visa som" and "Fråga AI", under the title with "Visa som" on a phone. Who may read the published
  page is one rule on the server, `mayRead` in `apps/server/src/modules/entrances/usecases.ts`: the entrance's
  audience and whoever keeps it. Every reader's route asks it (the page, its figures, assistants and tools, its
  guidance pages, what the assistant beside the page is told), and so do the stars. Who it is listed for, in
  `GET /api/entrances` and so in the menu, is `listedFor`: its audience alone.
- Item 6. `/admin/entrances/new` is for `admin.entrances` alone and asks, in three numbered parts, "Namn" and "Adress"
  (offered from the name, fixed once made), "Vem den är för" and "Vem som håller den" (none chosen: only an
  administrator changes it), and optionally "Från en exporterad fil", whose name and readers are offered until the
  administrator writes their own. "Skapa och börja redigera" sends one request, `POST /api/admin/entrances` with
  `audience` and `editors`; the server makes the entrance in one transaction with its `entrance.create` row and, when
  editors are chosen, an `entrance.editors` row from nobody. Without a file the first view is named as the entrance
  (cut to a view name's 40 characters) and opens first for everyone. The address `new` is refused
  (`ENTRANCE_SLUGS_RESERVED`). The workspace replaces the page in the history, so Back from it is the list. The list's
  `?entrance=new` from before leads to the page.
- Item 7. The list has the columns "Ingång" (the name, which leads to the workspace, with what it holds under it),
  "Läsare" (the draft's audience, now in each row), "Redaktörer", "Läge", "Ändrad" and "Hantera", a menu of "Ändra
  redaktörer för …", "Exportera" and "Ta bort". "Ändra redaktörer" is a dialog at `?editors=<name>` with the editors'
  fields and the switch "Bara en administratör publicerar", saved together with "Spara". Exporting stays open to every
  keeper of the entrance, as before: an editor without `admin.entrances` finds "Exportera" alone under "Hantera".
  Item 7 lists exporting among what only an administrator does; the build does not narrow it.
- Item 8. `/settings` leads to the workspace. `/add` with a view and a section leads to the workspace with the panel
  adding to that section. `/add` with a page and a group of cards is the page above.

**Why.** An editor in a department is no administrator and should not learn two editors and a table to keep one
page. The guidance page's workspace already existed, was built from Astryx's template and had its keyboard use and
its phone form worked out, so the entrance takes it and nothing new is invented. A list in a panel was chosen over
the full page for adding because the editor then sees the thing land where it will stand; an installation with very
many things may need the page back, which is noted below.

**Not established.**

- The canvas is narrower than the reader's page by the panel's 320 px, so cards wrap earlier than for the reader.
  "Förhandsvisa" draws the page at its width.
- Whether a list of sixty offers is usable in the panel.
- An entrance still names three audiences: its readers, whom each view opens first for, and its editors.
- The browser's Back and Forward are not guarded: with something unsaved they leave the entrance's pages without
  asking. What was held is not lost: it stays held for the session and is there when the editor comes back to the
  entrance's pages, but nothing says so on the page they went to. The app's router is a `BrowserRouter`, where React
  Router's blocker is not available; links pressed on the page and closing the tab are guarded.
- A refusal of the server's names no field: the whole draft is one request, so what the browser did not catch
  before sending is said under the head, in the server's words, and the editor finds the field themselves.
- The way back from a tool or a view opened from an entrance is named after the entrance only for a reader it is
  listed for; for a keeper outside its audience it is "Tillbaka", since the listing no longer holds the entrance.
- In the preview, the reason a card leads nowhere is part of its accessible name, since Astryx's `ClickableCard`
  gives no way to describe its target: a screen reader hears it with the name every time.
- Whether dragging feels right is the product owner's to say, and they have not tried the version built after their
  walk of 2026-12-04; it has run only in the browser scenarios, on a mocked API.
- Whether a guidance page's group of cards should also be filled from the panel, as a section is.
- No manual pass with a screen reader has been made.

**Replaces.** The administration pages of D165 item 8's "Administration gets one section", as built in its steps 1
and 2: the section stays and holds less. Nothing else of D165 changes with this record;
[D170](D170-a-person-stars-single-things-of-entrances-and-they-stand-on-start.md) changes two of its lines.
