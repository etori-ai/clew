# D170 · A person stars single things of entrances, and they stand on Start; nobody makes an entrance of their own

**Status:** provisional (product owner, 2026-12-04: "De ska inte kunna skapa egna ingångar", favourites of existing things lifted to the start page, "Enskilda saker"; accepted when people in an installation have used it and what stands on their Start is what they starred) · **Date:** 2026-12-04 · **Area:** product, ui

Written under the working number D170; the number is taken from the index on the day the record lands on `main`, by
[D102](D102-a-decision-is-provisional-until-something-outside-the-repository-has-tested-it.md)'s rule.

**Context.** Whether a person should have an entrance of their own was open since
[D164](D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md) set the personal
entrance edited in Clew aside. Asked on 2026-12-04, the product owner said that a person should have something of
their own, that it is a choice among what exists and not an entrance they make, and that what is chosen is single
things and not whole entrances.

**Decision.** The design is boards 10 to 12 of the canvas "Clew · an entrance is edited where it is read", rendered
from `.claude/canvas-apps/app/boards/Favoriter.tsx`.

1. **Nobody makes an entrance of their own.** An entrance is kept by a department for a group
   ([D165](D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md)).
   The personal entrance D164 set aside is not taken up again.
2. **A star on a thing.** Every card of an entrance (a view, a tool, a figure, an assistant, an action, a guidance
   page, a link) carries a star, a button of its own inside the card. A person stars at most 24 things.
3. **Mina verktyg on Start** holds what the person starred, first in Start's column, each drawn by the card it has on
   its entrance. Nothing starred is one line that says how.
   *Amended (product owner, 2026-12-05, asked whether a card whose star is taken away on Start may stay: "Ja det får
   stå kvar tills man lämnar").* A star taken away on Start is taken away at once, and its card stays where it is,
   its star unpressed, for as long as the person stays on Start, so a press by mistake is undone by pressing again. It
   is gone the next time Start is drawn.
4. **A star gives no access.** It is kept as the person, the entrance and the thing's reference, and is resolved for
   the person when Start is read, by the checks the entrance's own read makes. A thing that left the entrance, an
   entrance no longer published or readable, and a thing the person may no longer use are not drawn.
5. **It is the first thing the entrances module keeps about a person.** Each star and its removal writes an audit row
   (`favourite.add`, `favourite.remove`) with the entrance and the kind of thing, never a name or a text. The stars go
   when an operator erases the person, as every module's records about a leaver go, and with their entrance when it is
   removed (see "As built"). They are not read by a model, by search or by another person.
6. **Not in this build:** a star on a card under "Alla verktyg", an order the person chooses, and a star on a whole
   entrance.

**As built** (2026-12-04, on the branch `entrances-step-3`; `apps/server/src/modules/entrances/`,
`apps/server/src/routes/favourites.ts`, `packages/contracts/src/entrances.ts` and the web's `favourites.ts` and
`components/hem/my-tools.tsx` are what binds):

- Item 2. The star is Astryx's `ToggleButton`, its mark alone (the outline star, solid when pressed), at the end of the
  kind's line of every card and figure of an entrance's page, after a link's mark, named "Lägg till … i Mina verktyg"
  or "Ta bort … från Mina verktyg". It is drawn at once and said ("Tillagd i Mina verktyg", "Borttagen från Mina
  verktyg"), one request per star at a time; a refusal puts it back and says why in the card, "Det här finns inte
  längre i ingången." for a thing that has gone. A guidance page's own cards and the workspace carry none. Only what a
  view of the published entrance places may be starred (`PUT /api/favourites`, which answers anything else, and an
  entrance the person may not read, as an address nobody made), so a guidance page is starred by its card in a view. A
  starred figure with nothing to show is drawn as one whose system did not answer, so its star stays in reach.
- Who may star, and in which entrances. Whatever lets a person read an entrance's published page lets them star in
  it, and the same rule decides what counts and what Start draws: `mayRead` in
  `apps/server/src/modules/entrances/usecases.ts`, the entrance's audience and whoever keeps it (its editors and
  `admin.entrances`; the product owner, 2026-12-04, "Den som håller får läsa"). So a keeper outside an entrance's
  audience may star its things, and those stars count and are drawn on their Start like any other, while the menu
  does not list the entrance for them ("Bara i målgruppen"). A star in an entrance the person no longer keeps, and
  whose audience they are not in, stops counting and is not drawn, and is kept.
- What counts towards the 24 (`FAVOURITES_MAX`). A star counts while its entrance is published, the person may read
  it (`mayRead`), its published document fits the contract and the thing is placed in its views. Whether the person may
  still use the thing is not asked of the other stars when one is added, so adding asks no source but the one for the
  thing starred. A star that does not count is kept, so its card comes back when the rights do. The star that would
  be the 25th to count is refused: "Du kan ha högst 24 saker i Mina verktyg. Ta bort en stjärna innan du lägger till
  en ny."
- At most 100 are kept (`FAVOURITES_KEPT_MAX`), counting or not. A star that would pass it first takes away the
  person's oldest stars that do not count (whose entrance they may not read now, or whose published document no longer
  fits the contract), each with a `favourite.remove` row
  whose `reason` is `not-readable`.
- A star whose thing has left. When a person adds a star, in its transaction and before anything is counted, every
  star of theirs whose thing is no longer placed in its entrance's published views is taken away, each with a
  `favourite.remove` row whose `reason` is `not-placed`. Nothing takes them away at any other time; until then they
  are kept and not drawn. A star goes with its entrance when the entrance is removed, under the entrance's own
  `entrance.remove` row.
- Start never waits on a source. `GET /api/favourites` answers at once and asks no source: a view, a figure, an
  action, a link and a page resolved as the entrance's read resolves them, and a starred assistant or tool from what
  the module keeps of the sources' last answer for the person (two minutes), or else `pending` at its place. Start
  draws every card and the tiles' loading shape for each pending one, and only then asks `GET /api/favourites/sources`,
  which asks the sources within the entrance's own budgets and keeps their answer as the entrance's reads do; each
  loading tile becomes its card or leaves its place. When that read fails the loading tiles go and the section says
  "Några av dina verktyg kunde inte läsas. Försök igen." A figure's value is read through its entrance, one request
  each, as on the entrance's page.
- Item 3. "Mina verktyg" is the first of Start's blocks, under the answer to the line to ask when there is one, with
  "Alla verktyg" at the end of its heading's line, leading where the menu's does. A card leads where it leads on its
  entrance, with Start as the way back. The starred things stand in one grid, as an entrance draws a section
  (`SectionGrid`, [D169](D169-an-entrance-is-edited-where-it-is-read-in-the-workspace-its-guidance-pages-have.md)
  item 2 as amended): in the figures' columns, each card one cell among them, when a figure is starred, and in the
  card grid's columns otherwise. One thing starred in two entrances stands twice, its name followed by its entrance's
  ("Telefonbok (Chef)"), the names kept while one of them is unstarred. A star taken away on Start is told to the
  server at once and said ("Borttagen från Mina verktyg"), and its card stays in its place with its star unpressed, the
  focus on the star, until the person leaves Start (item 3 as amended); pressed again, it is starred again ("Tillagd i
  Mina verktyg"). What one visit has drawn is the page's own (`visitWith` in `apps/web/src/favourites.ts`), never the
  query cache's, so no read of the stars meanwhile takes a card away or moves one; the next visit, after another page
  or a reload, draws the stars as they are. A starred figure with nothing to show is drawn as one whose system did not
  answer, starred or not. Nothing starred is "Stjärnmärk ett verktyg i en ingång, så står det här. Alla finns under
  Ingångar.", the last word a link to the overview of entrances
  ([D171](D171-every-published-entrance-is-named-to-everyone-on-an-overview-and-opened-only-by-those-it-is-for.md)).
- Item 4. The entrance's read says which of its things the reader has starred (`starred`, by `ref`), and every card it
  gives carries its `ref` (`entranceItemRef`), so the page never builds one. A star is a row of `entrance_star`
  (migration 0007): the person, the entrance, the reference and its SHA-256, by which it is unique, and when it was
  starred. A star moves its person's own content counter ([D46](D46-browser-updates-use-committed-revisions.md)).
- Item 5. The stars go by `scripts/entrances-erase.ts --person <id> --confirm`, one of the steps of the runbook's
  erasure of one person, run before `person-erase.ts`. As every module's erasure, it refuses an id the installation
  does not hold and a person who is still active, writing nothing, and otherwise writes one `entrances.person_erased`
  row about `person:<id>` that holds the count alone. The table's foreign key to the person cascades, but Clew never
  deletes a person's row (`person-erase.ts` keeps it), so the script is what removes them. `favourite.add` names the
  kind of thing; `favourite.remove` names it too, with `reason` when Clew took the star away and not the person.

**Why.** What a person wants one press away is the thing they do every day, "Fakturor att attestera", not the page
it stands on: an entrance is already one press away in the menu. A choice among what exists needs no editor, no
audience and no publishing, and cannot show a person anything their department did not place and their rights do
not allow.

**Not established.**

- A refusal to star a thing that is placed but that the person may not use can take longer than a refusal to star
  one that is not placed, since the first asks the catalogue, or the thing's source, and the second asks nothing. How
  long a refusal takes can so tell whether a thing is placed in an entrance the person reads.
- A thing placed in an entrance the person reads, that they may no longer use, still counts towards the 24 while it
  is not drawn. Neither Start nor the entrance draws its card, so nothing shows its star and the person cannot take it
  away until the thing is theirs to use again or leaves the entrance.
- Whether 100 kept is the right bound: it is the builders' number.
- The browser scenarios run on a mocked API. Migration 0007 is applied to the development database, which holds stars
  set in the running stack, but what was looked at there, and against which boards, is not recorded.
- No manual pass with a screen reader has been made.

**Replaces.** Two lines of D165: item 8's "nothing on Start" (a starred thing of an entrance stands on the person's
Start; the entrance itself still does not) and item 9's "It holds nothing about people" (it holds a person's stars,
and nothing else). Settles the personal entrance of D164's set-aside list. The plan of 2026-12-03 for the design
proposal puts "Mina verktyg" on Start with the places of the menu's row; where the stars and those places stand
together is settled when that plan is built.
