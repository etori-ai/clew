# Audience entrances: the build plan

Date: 2026-12-02

Status: nothing is built. The decisions are provisional and on the branch `audience-entrances`, not yet on `main`.
This page is the order of work and what each step is done against. It is a plan: when a step is built, what works
goes to [implementation status](../reference/status.md) and this page keeps only what is left.

For a maintainer, or a session, that is about to build audience entrances ("ingångar") and was not part of the
exploration that designed them.

## What is being built

A page per profession or task that gathers what that group needs from every connected system, with guidance written
for it, kept by the department itself. An editor places things that connected systems declare; a reader sees only
what they may use. Tools, anything a model or a template touches, are built and run in Eneo and drawn by Clew.

## Read first, in this order

1. [D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md):
   what an entrance is, its bounds, who may do what. It binds the build.
2. [The system design](../reviews/2026-12-02-a-system-design-for-entrances-of-connected-systems.md), sections 1 to
   12: the kinds of item, a reference and what happens when it breaks, the module and its data, reading an entrance,
   who may do what. Sections 13 to 18 are history; section 19 says what of them still holds.
3. [D164](../decisions/D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): the
   line to Eneo. Needed for step 3, and for knowing what step 1 must not build.
4. The canvas "Clew · audience entrances and their tools", https://claude.ai/artifact/L8mwr114EDGhYVsR7Tnask. It is
   drawn from Clew's own components and is the reference for what a page looks like: build each board as drawn.
   Its sources are in `.claude/canvas-apps/app/boards/` (see that folder's `README.md`), and the notes beside the
   boards are in `.claude/canvas-apps/canvas.json`.
5. For step 2, [the guide checked page by page](../reviews/2026-12-01-the-communication-guide-page-by-page-against-the-sketch.md):
   the eleven kinds of block and the component each is drawn with.

The repository's own rules are in `CLAUDE.md` and are not repeated here. Three of them decide most of this work:
Astryx components only, the backend structure of D20 and D25, and an audit row in the same transaction as every
change.

## Before the first step

| What | State on 2026-12-02 |
|---|---|
| The pull request [etori-ai/clew#177](https://github.com/etori-ai/clew/pull/177) is on `main`: an audience that names a unit reaches everyone who belongs to it or leads it. D165 item 5 builds on that rule | Open |
| The branch `audience-entrances` is on `main`, so that D161, D164 and D165 have their numbers from the index | Local, not pushed |

Nothing else is waited for. Step 1 needs nothing from Eneo.

## The three steps

Each step is shown running before the next begins, and each slice within a step is a change that passes
`bun run check` on its own.

### Step 1 · The entrance, with things of connected systems

Boards 10, 11, 13 (the reader's page), 14, 15, 16 and 30 (Administration), 18 and 19 (the managers' entrance, on
assumed content).

| Slice | What | Done when |
|---|---|---|
| 1a | The module `apps/server/src/modules/entrances/`, shaped as `modules/appearance/` is: the document's schema in `@clew/contracts`, `domain.ts`, `ports.ts` (a `store` and a `catalogue`), `usecases.ts` (`list`, `read`, `offers`, `change`, `publish`, `remove`), a memory and a Postgres adapter, one table with a draft and a published document, and `apps/server/src/composition/` binding the catalogue to the registry. The capability `admin.entrances` joins `CAPABILITIES` with the check that enforces it | A scenario test per use case asserts its audit row; the store's contract runs on both adapters; `bun run deps` and `bun run purity` pass |
| 1b | The reader's page `/entrances/<name>`: views, headings, cards for views and links, the view that opens first by audience, and the way back from a view's page | A reader outside the audience gets what an unknown address gives; an item that resolves to nothing is not drawn; specs in `tests/a11y` for the page at desktop width and at 320 px |
| 1c | Administration › Ingångar: the list, what a view holds, adding from connected systems, and publishing | An editor is offered only what they may use themselves; a draft is not readable by a reader; specs in `tests/a11y` |
| 1d | Figures and assistants as items, fetched after the page's first answer | A slow system costs one tile and not the page |
| 1e | Actions: a way to start a propose or an execute that is about nobody, and the rule for which may be placed (the system design, section 3) | The action's dialog opens from a card and makes a work item, as from every other place |
| 1f | Editors per entrance, publishing kept to fewer, the column "Erbjuds", and the warning when a connector's changed manifest would break a placed item | The count names nobody; a thing of Eneo's says "Avgörs i Eneo" |

Step 1 is finished when a managers' entrance can be made, published and read in the development stack from the
fixture connectors, and has been shown to the product owner. It is accepted, in D165's sense, when a real
administration has published one.

### Step 2 · Guidance pages

Boards 12 and 29 (a page), 17 and 17b (its editor).

Settled before it begins:

- Where a file or a picture on a page is kept. Clew stores a logo and nothing else of the kind.
- Astryx's `editor` page template carries four styles of its own. Either they are recorded as a gap in
  [D130](../decisions/D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md), or the editor
  waits for Astryx.

Then: the page's document as one JSON document of blocks, the reader's page with its menu (Astryx's `Outline`), the
editor on the `editor` template, and the blocks in the order the guide needs them: text, notice, cards, checklist,
chooser and comparison first, then questions with an outcome, text to copy, files, contact person and assistant.

Step 2 is finished when the communication department's guide is moved in and published by its own editors.

### Step 3 · Tools

Boards 1 to 5 (a tool that is a form and a document), 20 to 23 (a tool that takes a file and gives findings), 32
(Mina verktyg) and 33 to 35 (in the conversation). Boards 32 to 35 were redrawn after a design review on
2026-12-02. Two things that review found are not drawn and are the builder's to settle with the product owner: the
step where a person chooses the assistant a file goes to, and the pane where nothing fits beside the transcript.

It begins when Eneo has what D164 lists, which is work in Eneo's repository:

| In Eneo | State on 2026-12-02 |
|---|---|
| Flows on `develop` | On `feat/flows-core-integration`; the product owner says they land very shortly |
| Eneo served as a connector, the draft [eneo-ai/eneo#1438](https://github.com/eneo-ai/eneo/pull/1438), finished | 37 commits behind `develop`, in conflict, names protocol 3 where it is 1, assistants only |
| The tools profile on the connector routes, a file in and a document out through the connector | New |
| A run that is not kept (D164 item 9) | New, and not designed: who allows it, what Eneo's audit holds, what becomes of the files |

And in Clew, in this order: a numbered decision for the tools profile of the connector protocol, written together
with whoever builds Eneo's side; the profile in `packages/connectors/src/protocol.ts` (an ask that is a number,
several choices, a list or a file; bytes sent to a connector; a run that is started and then asked about); the page
that draws a tool from its declaration; then Mina verktyg and the conversation.

The mailing is the first tool, since it has no model in it.

## What no step builds

Set aside by D164 and D165. A session that finds itself building one of these has left the plan.

- An editor of a tool in Clew, instructions written in Clew, or a file given to Clew's own assistant.
- A module for documents or a tool runtime in Clew's stack.
- A page outside an entrance, news, a feed, or a layout an editor chooses.
- A kind of item or of block that D165 does not list.

## Open, and who it waits for

Also listed in [open questions](../maintainers/open-questions.md), where an item is removed in the change that
settles it.

| Question | Waits for | Blocks |
|---|---|---|
| Where a file or a picture on a guidance page is kept | The product owner | Step 2 |
| May a published page's text be given to Clew's own assistant, which answers beside the page? | The product owner | The assistant on a guidance page |
| Who continues the draft in Eneo, and who designs the tools profile with them | The product owner | Step 3 |
| How a run that is not kept is built in Eneo | Eneo's maintainers | A tool whose page says nothing is saved |
| No manual pass with a screen reader has been made | Whoever builds each step | Acceptance of each step |
