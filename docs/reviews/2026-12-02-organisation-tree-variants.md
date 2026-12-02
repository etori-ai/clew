# Four drawings of the organisation tree, compared on a real directory

2026-12-02. The product owner asked how the organisation tree could be looked over as a whole, and for the candidates
to be tried in Clew on the test data, since a sketch alone "can be a bit misleading and far from reality". Four
drawings were built as a lab page under Organisation, on a branch, and read against a real directory, masked. The lab
is not in the code: the canvas was chosen and built as
[D162](../decisions/D162-the-unit-tree-has-a-canvas-beside-its-cards-and-react-flow-draws-its-surface.md), and the
other three were left.

## The shape a drawing has to hold

Counted on the directory, as a signed-in employee reads it. No name or id from it is in the repository.

| | |
|---|---|
| Companies (trees) | 8 |
| Units in all | 1,052 |
| Units in the largest company | 881 |
| Units in the other seven | 15 to 36 each |
| Levels in the largest company | 6 |
| Most units directly under one unit | 40 |
| Units with ten or more directly under them | 16 |
| Units with none under them | 692 |

So the tree is wide and not deep: a drawing must hold a level of forty beside the level above it, and the whole of
the largest company is too much for one window at a size that can be read.

## The four

| Variant | What it is | What reading it on the directory showed |
|---|---|---|
| A · Tree table | The tree as rows of an Astryx table, a unit's units indented under it | Reads and scans well, on a phone too. A level of forty is a long list, and the level above it scrolls out of sight |
| B · Tree and cards | An Astryx `TreeList` beside the chosen unit's card and the cards of its direct units | The tree gives the place and the cards the facts. `TreeList` keeps what a reader has folded and has no controlled expansion, so following a unit chosen elsewhere needed the list drawn anew |
| C · Columns | One column per level, the chosen unit's units in the next | With every level drawn, the fourth ran out of the window. Reworked to the last levels with the way up as breadcrumbs, which holds, but shows one branch at a time |
| D · Canvas | The tree on a surface that is dragged and zoomed (React Flow), cards joined by lines | The only one that shows several branches at once. Fitted to the window, a level of ten was already drawn at 45 % and could not be read: the surface must start at a place, not at everything |

Sketches of the same four were made beside the lab, with invented data. The first columns sketch looked right and was
the one that failed on the real company; the canvas sketch cut a long level to a few cards and "+ 6 enheter".

## What was chosen

The author's recommendation was B, with A for a phone. The product owner chose otherwise (2026-12-02): today's views
stay, and the canvas, "the only one that is interesting here", is built as an alternative beside them, the two kept
in parallel until one is retired or both are kept. The "+ 6 enheter" stub was turned down: a reader misses units and
asks why some are shown and others not, so a unit shows all of its units or none.

What that became, and what it binds, is in D162. Two things from the lab went into it: the surface starts at the
reader's own unit and not at the whole company, and a unit's units stand in a column from the unit's top, so that
opening a unit moves nothing above it.
