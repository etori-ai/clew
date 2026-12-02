# D162 · The unit tree has a canvas beside its cards, and React Flow draws its surface

**Status:** provisional (product owner, 2026-12-02, after comparing four drawings of the unit tree on a real directory, masked: the canvas was the one worth having, as an alternative beside today's views, the two kept in parallel until one is retired or both are kept; built with a unit test of the layout and the accessibility suite on the fixture organisation; accepted when people of a real installation have used both drawings, the product owner has said which stays, and a manual pass with a screen reader has been made) · **Date:** 2026-12-02 · **Area:** ui

**Decision.** Eight things on Organisation and Administration › Organisation.

1. **The page has a third view, "Karta"** (`?view=canvas`): the unit tree of one company as one surface that is
   dragged and zoomed. Each unit is a card that says what its card in Enhetsträd says (its name, who leads it with
   their title and where they are employed, how many people are placed on it or in its branch, the marks of
   `UnitMarks`), a unit's direct units stand in a column to its right, and a line leads from the unit to each
   (`OrganisationCanvas` in `apps/web/src/pages/admin/organisation-canvas.tsx`). Rapportering is still the view the
   page opens in (D158) and Enhetsträd is unchanged. The two drawings of the unit tree are kept in parallel: the
   product owner retires the one that proves less useful, or keeps both.

2. **A unit shows all of its direct units or none of them.** The button on a unit's card says how many units it has
   ("Visa 12 underenheter") and draws every one; "Visa alla enheter" draws the whole company, "Fäll ihop alla" leaves
   the company with its direct units, and a status line says how many of the company's units are drawn. No card ends
   in a stub such as "+ 6 enheter", and no list is cut: a reader who sees some of a unit's units and a count of the
   rest cannot tell why those were chosen, and misses units.

3. **The surface starts where the reader is.** At the unit the address names (`unit=`), marked "Vald", otherwise at
   the reader's own unit, marked "Din enhet", with the way down to it open; where neither is in the company, at the
   company with its direct units. In this view `unit` is a place on the surface and the page is the same one: the
   title stays "Organisation", no people are read and the focus stays where the reader has it. "Gå till enhet" (an
   Astryx `Typeahead` over the company's units) moves the surface and the keyboard focus to that unit's card. A
   unit's name on its card is a link to the unit's page in Enhetsträd (D126: a thing has one page and its name leads
   there), and changing view keeps the unit.

4. **React Flow draws the surface, in one file.** `@xyflow/react` 13 (MIT) is imported in
   `packages/ui/src/tree-canvas.tsx` alone (`TreeCanvas`), as FullCalendar is in `calendar.tsx` (D27). It owns the
   moving and zooming, the lines between the cards and the small overview. Its structural stylesheet
   (`dist/base.css`) is imported and its stock theme (`dist/style.css`) is not; `packages/ui/src/tree-canvas-theme.css`
   gives the surface its colours and measures as Astryx tokens only (no hex, no px), so dark mode and an
   installation's theme (D98) follow. The cards, the zoom buttons and the tools above the surface are Astryx
   components. Nothing on the surface is dragged into place, connected or selected. React Flow's attribution label is
   left visible.

5. **The layout is Clew's own and pure.** `treeLayout` in `packages/ui/src/tree-layout.ts` places an item one column
   to the right of the item it is under, and the items under one item in a column that starts at that item's top.
   Heights are the ones React Flow measures, so a card is as tall as what it says. Opening a unit therefore moves
   neither it nor anything above it. No layout library is added.

6. **Not on a phone or in a short window.** "Karta" is offered where the window is neither `mobileQuery` (767 px and
   narrower) nor `shortQuery` (480 px and lower). Elsewhere the control does not have it and the address
   `view=canvas` draws the unit tree's cards, which hold the same facts and reflow at 320 px.

7. **Dragging is never the only way, and the cards are the canvas's equivalent.** The wheel or two fingers move the
   surface, buttons zoom and fit it, Tab reaches every card's link and button in reading order, and the surface
   follows the focus so that a focused control is never outside what is seen (2.4.11); a move is not animated for a
   reader who has asked for less motion. React Flow marks its surface `role="application"`, and the role cannot be
   changed (it is written after the caller's attributes). A screen reader therefore reads the surface by the focus
   and not by browsing its text, so each card is a `group` named with the unit, the unit it is under, who leads it
   and how many people it has (`TreeCanvasItem.label`). Enhetsträd's cards are what a screen reader browses and what a
   phone draws: **they are not retired while the canvas is the only other drawing of the tree**, unless something
   takes their place for those readers.

8. **The surface is the page's frame**, as Kalender's grid is: `PageFrame`'s `bleed`, which `AdminShell` and
   `AdminFrame` pass on as `fill`. The administrator's lists of what the directory left wrong stay under the other
   two views and are not drawn beside the surface; a card's marks still say what is wrong with that unit.

**The Astryx gap.** `bunx astryx search` (canvas, zoom, pan, tree, graph, diagram, organisation chart) and
`bunx astryx template --list` find two things. The `canvas-editor` template is an artboard editor: it scales one
frame of a fixed size, and has no lines between items, no layout of a tree and no overview. The hook `usePanGesture`
moves a surface, and would leave the placing of the cards, the lines, the zoom and the overview to be written by
hand, which is what the rule against hand-rolled elements forbids. Astryx's `TreeList` and tree table draw a tree as
rows; both were among the variants compared, and neither shows a level of forty units beside the level above it. No
gap report is filed (product owner, 2026-11-04). The exception goes when Astryx ships a surface with connected items.

**Why.** The product owner asked for drawings of the organisation tree to be tried in Clew on the test data and not
only sketched, and chose the canvas after reading four of them on a directory whose largest company has 881 units,
six levels deep and up to 40 directly under one unit
([comparison](../reviews/2026-12-02-organisation-tree-variants.md)). The sketch of the canvas cut a long level to a
few cards and a "+ 6 enheter" stub; item 2 is the product owner's answer to that. For a large organisation the
surface starts at the reader's own unit, since the whole company at once is too small to read: "Visa alla enheter"
draws all 881 cards, which took about 0.6 seconds on a development machine. React Flow is not a headless library
(it draws the surface, the lines and the overview), so it is a second drawing library and is bounded as FullCalendar
is: one file imports it, one stylesheet of tokens themes it, and everything a person reads or presses on it is
Astryx. Writing the same by hand would mean placed elements, lines in SVG and handlers for the wheel, a pinch and a
drag in Clew's own code.

**Replaces.** Nothing. D27 called the calendar the one sanctioned component gap; the tree canvas is a second, under
the same bounds, and `CLAUDE.md` names both.
