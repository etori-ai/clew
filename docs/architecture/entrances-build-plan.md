# Audience entrances: the build plan

Date: 2026-12-02

Status: step 1, and step 2 but for files and the assistant, are built on the branch `entrances-step-1`, cut from
`audience-entrances`, where the decisions are provisional; neither is on `main` yet. What works is in
[implementation status](../reference/status/entrances.md). This page is the order of work and what each step is
done against. It is a plan: when a step is built, what works goes to implementation status and this page keeps only
what is left.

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
3. [D175](../decisions/D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): the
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

Settled. The pull request [etori-ai/clew#177](https://github.com/etori-ai/clew/pull/177) is on `main`, so an audience
that names a unit reaches everyone who belongs to it or leads it (D160), the rule D165 item 5 builds on. Step 1 is
built on `entrances-step-1`, a branch cut from `audience-entrances`; D172, D175 and D165 take their numbers from the
index when that branch lands on `main`. Step 1 needs nothing from Eneo.

## The three steps

Each step is shown running before the next begins, and each slice within a step is a change that passes
`bun run check` on its own.

### Step 1 · The entrance, with things of connected systems

Boards 10, 11, 13 (the reader's page), 14, 15, 16 and 30 (Administration), 18 and 19 (the managers' entrance, on
assumed content).

Every slice is built, and the managers' entrance is seeded in the development stack by `bun run dev:connectors`.
The menu under Verktyg lists a person's entrances, which the product owner asked for on 2026-12-02 when the reader's
page had no way in.

Left before the step is finished: it is shown to the product owner; the pages are compared with the boards side by
side in the running stack; a manual pass with a screen reader. It is accepted, in D165's sense, when a real
administration has published one.

### Step 2 · Guidance pages

Boards 12 and 29 (a page), 17 and 17b (its editor).

Settled before files and pictures on a page: where a file or a picture on a page is kept. Clew stores a logo and
nothing else of the kind. (The `editor` template's own styles are recorded as a gap in
[D130](../decisions/D130-clews-look-and-layout-are-the-startsidan-prototypes-built-with-astryx.md); the workspace
needs none of them, since Astryx has a prop or a component for each.)

The server's part is built ([status](../reference/status/entrances.md#guidance-pages-on-the-server)): the page as
part of the entrance's document, all eleven kinds of block in the contract and its JSON Schema, files and an assistant
refused until the two questions are settled, the reader's read of a page, contact people by role, and export and
import. So is the reader's page with its menu ([status](../reference/status/entrances.md#guidance-pages-in-the-browser)),
whose blocks the editor's canvas draws (`PageEntries`), and the editor on the `editor` template
([status](../reference/status/entrances.md#the-page-editor)), with "Ny sida" and "Sida i ingången" on Innehåll and
export and import on Administration › Ingångar. What is left: showing the editor to the product owner and comparing it
with boards 17 and 17b side by side in the running stack, a manual pass with a screen reader, and files and the
assistant once their questions are settled.

Step 2 is finished when the communication department's guide is moved in and published by its own editors.

### Step 3 · Tools

Boards 1 to 5 (a tool that is a form and a document), 20 to 23 (a tool that takes a file and gives findings), 32
(Mina verktyg) and 33 to 35 (in the conversation). Boards 32 to 35 were redrawn after a design review on
2026-12-02. Two things that review found are not drawn and are the builder's to settle with the product owner: the
step where a person chooses the assistant a file goes to, and the pane where nothing fits beside the transcript.

It begins when Eneo has what D175 lists, which is work in Eneo's repository:

| In Eneo | State on 2026-12-03, as the session building Eneo's side reports it; not read in Eneo's code from here |
|---|---|
| Flows on `develop` | Still on `feat/flows-core-integration`; `develop` has no Flows package |
| Eneo served as a connector | The draft [eneo-ai/eneo#1438](https://github.com/eneo-ai/eneo/pull/1438) is to be closed and its code carried to a branch off the Flows branch (`feat/connector-on-flows`, not pushed). It names protocol 1, verifies the assertion's path and operation, accepts each assertion once, and has no hand-back. Clew's conformance check and Eneo's full backend suite are not run. Assistants only |
| The tools profile on the connector routes, a file in and a document out through the connector | Not built; Eneo builds it to D166 |
| A run that is not kept (D175 item 9) | Proposed: an ordinary run, erased when its result has been read and at the latest 15 minutes after it ended. Set by the Flow's author on the Flow, never by the caller. Eneo's audit keeps who, which Flow, when and the outcome, without content |

Eneo's proposal for the profile was handed over on 2026-12-03, and the product owner answered the same day that a
run erased after its result is read keeps D175 item 9. The profile is drafted from both as
[D166](../decisions/D166-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md),
which Eneo's builder accepted as drafted and the product owner took as provisional the same day.

And in Clew, in this order: the profile of D166 in
`packages/connectors/src/protocol.ts` (a form's fields, a file's bytes sent to a connector, a run that is started and
then asked about); the page that draws a tool from its declaration; then Mina verktyg and the conversation.

The mailing is the first tool, since it has no model in it.

Built in Clew against the communication fixture, and seen once against a local Eneo on 2026-12-03 (a Flow placed on
the managers' entrance, run by a manager, its PDF read in the page): the profile in
the protocol and the registry, and the server's part
([status](../reference/status/entrances.md#tools-on-the-server)): Clew's routes under `/api/tools` (what the person
may run, a tool's form, a start by the person's press with its audit row and nothing else of the run kept, a run's
state, its result, its documents and its release), and a tool as an entrance's item, offered to an editor from the
sources' listing and drawn for a reader the source lets run it. "Mina verktyg" is built as
[D170](../decisions/D170-a-person-stars-single-things-of-entrances-and-they-stand-on-start.md) has it, a person's
starred things of entrances on their Start, tools among them. Not built: a file handed in
and tools beside a conversation.

## What no step builds

Set aside by D175 and D165. A session that finds itself building one of these has left the plan.

- An editor of a tool in Clew, or instructions written in Clew.
- A module for documents, or a tool runtime in Clew's stack that makes or runs a tool.
- A page outside an entrance, news, a feed, or a layout an editor chooses.
- A kind of item or of block that D165 does not list.

Changed on 2026-12-11 by [D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md): a file given to Clew's own assistant, and an instance of the tool runtime behind a connector that computes on it, are no longer set aside. They are not a step of this plan: they are the fourth step of [the assistant and the catalogue](assistant-and-catalogue.md), as is the assistant preparing a tool's start (its second).

## Open, and who it waits for

Also listed in [open questions](../maintainers/open-questions.md), where an item is removed in the change that
settles it.

| Question | Waits for | Blocks |
|---|---|---|
| Where a file or a picture on a guidance page is kept | The product owner | Step 2 |
| May a published page's text be given to Clew's own assistant, which answers beside the page? | The product owner | The assistant on a guidance page |
| Are two views enough for a tool whose answer is findings beside a document (D166) | The product owner | The second tool |
| No manual pass with a screen reader has been made | Whoever builds each step | Acceptance of each step |
