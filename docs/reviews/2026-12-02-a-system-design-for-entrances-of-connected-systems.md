# A system design for entrances: how an editor places what connected systems declare · 2026-12-02

Asked by the product owner on 2026-12-02: how does an editor use connected Eneo assistants and other connectors in an
entrance, technically? It "needs a deep dive and a system design". This is a first design, a proposal to argue with.
It covers the entrance in its narrow form: views, sections and items that point at what connected systems declare.
Guidance pages and their blocks, and apps as packages of parts, are in
[the first review](2026-12-01-audience-entrances-and-their-apps.md) and
[the page-by-page check](2026-12-01-the-communication-guide-page-by-page-against-the-sketch.md), and are left out here
except where an entrance points at them.

Method: Clew's code and decision records were read at `main` (`70ec44f8`) by a delegated reading, whose central facts
were then checked in the source: the capability's fields, the registry's listings and audience test, where a view and
an action open, and the capability list. File names below are from that reading.

The parts and how they hang together are drawn as board 0 of the canvas ("Clew · audience entrances and their
tools", https://claude.ai/artifact/L8mwr114EDGhYVsR7Tnask): Clew's modules, the registry, the connectors and Eneo,
with what is proposed told apart from what exists.

**Changed on 2026-12-02 by a direction the product owner chose after this design was written:** a tool is built and
run in Eneo, and Clew places it and draws it. Sections 1 to 12 stand. Section 19 says what in sections 13 to 18 is
set aside, and each of those sections says so under its heading.

Not verified: nothing was built or run. The Eneo connector's own manifest was not read. Whether a Flow of Eneo's can be
offered as a capability was not checked in Eneo. The numbers in section 6 are reasoning, not measurements.

## 1. In short

- **Three of four kinds of item need nothing new from a connector.** A view, a figure and an assistant are already
  declared, already listed per person by the registry, and already have a place to open.
- **An action is the gap.** A propose or an execute that is not about a person, a unit or a work item is offered
  nowhere in Clew since 2026-11-13. An entrance is its natural home, and the path to start one exists for actions
  about a person.
- **An entrance stores references, never copies.** What a reader gets is resolved for that reader when the entrance
  is read, by the same checks as everywhere else. A reference that resolves to nothing is not drawn.
- **It is an owned domain**, a module of Clew's own with one document per entrance, a draft and a published one. It
  needs one new capability, and editors per entrance by the audience test that connectors already use.
- **There are three levels of making, and one rule between them** (section 13, added the same day at the product
  owner's word): what an editor writes in Clew, what is set up on a function Clew has built in, and what a separate
  connector brings. All three end as the same kind of thing in an entrance.
- **Two things in the sketch cannot be computed as drawn**: how many readers can reach an assistant, and whether a
  reader has access in the source system. Board 30's column says more than Clew can know (section 6).

## 2. What exists today

| Fact | Where |
|---|---|
| A capability is a `read`, a `propose` or an `execute`, with a `title` ("Swedish. A button label"), a `description` ("Swedish. What the model reads when `model` is true"), an input and output schema, a scope of roles, and optionally a `view`, `asks`, a `menu` row (a label of at most 24 characters and an icon) and `about` an entity | `packages/connectors/src/protocol.ts` |
| A manifest has no field that says where a thing is shown: "It never says where it shows; Clew places it from the declaration" | The same file's header |
| An area may declare a figure, and a figure may name the view it `opens` | The same file; `AreaFigureSchema` in `packages/contracts/src/index.ts` |
| A connector that has assistants declares one read, `assistants.list`; each assistant has a `ref`, a name and a description, and Clew names it `<connector>:<ref>` | `packages/contracts/src/handover.ts` |
| The registry answers per person: `views(actor)`, `menu(actor)`, `areas(actor, …)` with figures, `assistantsFor(actor)` (asks each source, within four seconds), `viewFor(actor, name)` | `packages/connectors/src/index.ts` |
| Who may see a connector is its audience: everyone, or roles, units or groups. A unit is matched against the person's primary unit only | `inAudience`, the same file |
| An administrator chooses per view whether it is in the menu, and for at most three, the row under the header. Stored on the connector's row, guarded by `admin.connectors`, audited as `connector.menu` and `connector.row` | `apps/server/src/connectors/usecases/admin.ts` |
| A view's page is `/tools/<capability>`, with `from` as its way back; its data is `POST /api/cap/<name>`, which refuses an execute | `apps/web/src/view-address.ts`, `apps/server/src/routes/capabilities.ts` |
| An action about a person or a unit is started before anything exists: the action dialog, then `POST /api/entities/<kind>/<key>/actions`, and its last button makes the work item | `apps/server/src/routes/entities.ts` |
| A propose or an execute that stands by itself is "offered nowhere since 2026-11-13" | `docs/guides/where-things-open.md` |
| Another system's assistant is asked in a conversation, never on a page of its own | [D128](../decisions/D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md) item 10; `GET /api/assistant/handover` |
| The smallest domain Clew owns is the installation's appearance: ports, a domain file, use cases, a Postgres and a memory adapter, one table with a revision, a capability check and an audit row in one transaction | `apps/server/src/modules/appearance/` |
| The capabilities are a closed list of five (`admin.connectors`, `admin.users`, `admin.appearance`, `admin.competence`, `admin.boarding`). There is no editor of anything | `packages/contracts/src/scim-group-key.ts` |

## 3. The kinds of item, and what each needs

| Item | Points at | Listed for a person by | Opens as | New |
|---|---|---|---|---|
| A view | A read with a view that needs no input, by its capability name | `views(actor)`, narrowed as the menu is | Its own page, `/tools/<capability>`, with the entrance as the way back | Nothing in the protocol |
| A figure | An area's figure, by connector and area | `areas(actor, { figures })` | A tile with its value; its `opens` leads to the view | Nothing in the protocol |
| An assistant | `<connector>:<ref>` | `assistantsFor(actor)` | A conversation with that assistant chosen | Nothing in the protocol |
| An action | A propose or an execute, by its capability name | Nothing today | The action dialog, then a work item on its page | **A way to start it, and a rule for which actions qualify** |
| A link | An address | | A new tab, as every link out | Stored in Clew |
| A guidance page, an app | A record of Clew's own | | Its own page | The first review |

A Flow of Eneo's is not a kind of its own here. As an item it is an action: something a person starts whose result
arrives later as a work item, which is where the vision already puts an app's run. How Eneo's connector would list
its Flows is section 9.

**The action.** The mechanism is there: the dialog asks what the action's `asks` name, shows "Det här händer", and the
last button makes the work item, whose execute goes through the human decision as every execute does. What is missing
is a start that is not about an entity. Proposed: one route, `POST /api/actions`, taking a capability and the answers,
beside the routes for entities and records, calling the same use case with no subject. Which actions may be placed: a
propose or an execute that is not `about` an entity and whose required input is filled entirely by its `asks`. That is
a check on the declaration, made when the editor's list is built and again when a reader's entrance is resolved.

## 4. A reference, and what happens when it breaks

An item stores what it points at and nothing of it: `{ kind: 'view', capability }`, `{ kind: 'figure', connector,
area }`, `{ kind: 'assistant', id }`, `{ kind: 'action', capability }`. Names, figures and access are read when the
entrance is.

- **The name is the source's.** A view's name is its menu label or its title, an assistant's its name in Eneo. An
  editor cannot rename a thing, so a thing has one name wherever it stands.
- **The line under the name is the editor's.** A capability's `description` is written for the model, not for a card.
  The editor writes the line; the declared description is what the field is first filled with.
- **A reference that resolves to nothing is not drawn**, for whatever reason: the connector is disabled or outside the
  reader's audience, the capability is switched off or gone, the assistant is removed in Eneo or not shared with the
  reader. To the reader it reads as if it were not there, which is how a hidden connector already reads.
- **The editor is told.** In Administration an item that resolves for nobody says so. And when an administrator takes
  in a connector's changed manifest (the row's `manifest_offered`), the page that shows the change says which placed
  items it would break, before it is accepted.

## 5. The module and its data

An owned domain: `apps/server/src/modules/entrances/`, shaped as the appearance module is.

- **One document per entrance, twice.** A table `entrance` with an id, an address name, a `draft` and a `published`
  document and a revision of each. A document holds the entrance's name and line, its views (each with the audience
  it opens first for), their sections and their items in order. A TypeBox schema in `@clew/contracts` is the document's
  contract, and the list of kinds of item is closed in it.
- **Why documents and not a table per item.** Publishing is then one write, order is the array's, and a reader never
  sees half of a change. What is lost is asking the database which entrances place a thing; with tens of entrances
  that is answered by reading them.
- **Use cases**, the actor first: `list`, `read` (a reader's resolved entrance), `offers` (what an editor may place),
  `change` (the draft), `publish`, `setEditors`, `remove`. Each write is one transaction with its audit row:
  `entrance.change`, `entrance.publish`, `entrance.editors`, with the entrance's id, the revision and the kinds and
  references touched, never a text.
- **Ports.** The module does not import the registry. Its `ports.ts` declares a `catalogue` (views, figures, actions
  and assistants for an actor) and a `store`; `apps/server/src/composition/` binds the catalogue to the registry.
- **What it holds about people: nothing.** Editors are groups and units. A contact person is a role read from the
  directory when the entrance is read.

## 6. Reading an entrance

`GET /api/entrances/<name>` calls `read(actor, name)`:

1. The published document. An entrance the actor is outside the audience of reads as unknown.
2. The view that opens first: the first whose audience the actor is in, by the test connectors use; otherwise the
   entrance's default.
3. One pass over what the registry answers for this actor (`views`, `areas` with figures) and a check per action.
   These are in memory.
4. Each item is resolved against that, or dropped.

Two things are not in memory, and the page must not wait for them:

- **Figures** are reads of connected systems. Hem shows at most four. An entrance's view is given the same bound, and
  its figures are fetched after the page's first answer, each in its own request, so a slow system costs one tile.
- **Assistants** are asked of each source with a budget of four seconds. An entrance asks once per reader and keeps
  the answer for a short time; an assistant's card appears when the answer says the reader may use it.

**What Clew cannot know.** Board 30 shows, per thing, how many of the entrance's readers can reach it. For a view, a
figure and an action that can be counted from what Clew holds: the connector's audience and the capability's scope,
against the people the directory has pushed. It says who may be offered the thing, not who has access in the source
system, which answers only when asked as that person. For an assistant it cannot be counted at all without asking
Eneo as every reader. The column is to say "Avgörs i Eneo" for assistants, and its heading is to say "offered to",
not "reached by".

## 7. Who may do what

- **A new capability, `admin.entrances`**, in the closed list: make and remove an entrance, set its editors.
- **Editors per entrance** are an audience (roles, units, groups), tested with `inAudience`: the mechanism is there,
  and no new kind of grant is made. An editor changes the draft and, unless the entrance keeps it to
  `admin.entrances`, publishes.
- **An editor is offered only what they may use themselves.** `offers` is the registry's answer for the editor as
  actor, so an entrance cannot be used to learn what exists. The price: a thing only another group may use is placed
  by someone of that group, or by an administrator who is in its audience.
- **Placing gives no access.** Nothing in this module widens an audience or a scope.

## 8. The assistant

- **"Fråga AI" on an entrance** is the page's ordinary one. What the page tells the model is which entrance is open
  and which capabilities its items name, so "the tool for orders" resolves; the model's tools are still what the
  registry gives the person, entrance or not.
- **The entrance's own assistant** (board 16) is one more reference of the kind `assistant`. The pane offers to
  continue with it, as "Fortsätt med" does today.

## 9. What a connector has to add

- **For views, figures and assistants: nothing.**
- **For an action: nothing in the manifest**, if the rule of section 3 holds. Otherwise a field that says an action
  may be started by itself.
- **For Eneo's Flows, and later its Skills: a listing, not a manifest entry.** A Flow is published and withdrawn in
  Eneo without the connector being registered again, as an assistant is. The pattern is the one assistants use: the
  manifest names one read that lists them for the person. That is an addition to the protocol and a new version of
  it, and it is not needed for the first slices.

## 10. A possible order

1. The module, the reader's page and the editor's pages for views and links: the document, `read`, `offers`, `change`
   and `publish`, `admin.entrances`, the audit rows, and the tests the repository asks for (a scenario per use case
   with its audit row, the store's contract on both adapters, the accessibility specs).
2. Figures and assistants, fetched after the first answer.
3. Actions: the route, the rule for which qualify.
4. Editors per entrance; the warning when a connector's change would break an item.
5. Flows as a listing; apps and guidance pages as items.

## 11. What a decision would have to say

- **One numbered decision for the owned domain**, with the answers [D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md)
  asks for. Part 1 of [the checklist](../maintainers/core-or-connector.md) says no today ("letting an operator
  compose pages"), so the checklist changes in the same decision.
- **[D40](../decisions/D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md) and
  [D152](../decisions/D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md)**: an
  administrator "cannot choose a row's place, order, section, label or icon". An editor would choose place, order and
  section; the label and the icon stay the source's. D152's "one place its name leads from" becomes several places
  and still one page.
- **[D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)**: the list grows by
  `admin.entrances`, with the check that enforces it.
- **The standalone action**: where a propose or an execute that is about nobody is offered, which the removal of
  2026-11-13 left without a place.

## 12. Open, and risks

- **A person with two assignments.** The audience test matches the primary unit only, so a reader may miss the view
  meant for their second unit, and an editor of a second unit is not an editor. The same limit holds for connectors
  today.
- **What the count shows.** A count of how many are offered a thing says something about a group's access to
  whoever edits the entrance. It is an aggregate; whether it is shown at all is a question for the product owner.
- **A name that changes.** A connector that renames a capability breaks every item that points at it. The warning of
  section 4 says so; nothing repairs it.
- **Latency of the assistants' list.** Four seconds is the budget today. Keeping the answer for a short time means a
  reader may see an assistant for some minutes after it was withdrawn; asking it then fails as it does today.
- **Two lists of tools.** The menu under Verktyg and an entrance may hold the same view. Whether the menu stays as it
  is, or becomes what the entrances hold, is not decided.

## 13. Three levels of making, and the standards at each seam

> **Since 2026-12-02:** the middle level, a tool set up in Clew on a function built into Clew, is set aside. A tool is built and run in
> Eneo. The first and the third level stand. See section 19.

Added on 2026-12-02, after the product owner said what the design has to hold:

> Clew is a general platform that several municipalities and organisations are to use, and they will want to set up
> their own entrances. Some of them are only text guides, others are more complex. What is built is to be thought
> through and follow standards where that is possible. Something as common as generating a PDF may be a core
> function, as Eneo has some functions built in. Something more advanced is to be possible by building a separate
> connector.

**The three levels.**

| Level | Who makes it | What it is | Needs code |
|---|---|---|---|
| 1. Written | An editor, in Clew | An entrance, its sections and items, and guidance pages from the closed catalogue of blocks. A text guide is this and nothing more | No |
| 2. Set up | An editor or an administrator, in Clew | An app on a function Clew has built in: a template, its fields, and what comes out. Generating a PDF, filling a Word template | No |
| 3. Connected | Whoever builds the connector: the organisation, a supplier, the Clew team | Anything with data, logic or a system of its own, or a function Clew does not have built in. It declares views, actions and assistants, and an editor places them | Yes, outside Clew |

**The rule between them.** Take the lowest level that holds the thing. If it can be written from blocks, it is
written. If it is a function Clew has built in with a template, it is set up. Otherwise it is a connector. Nothing
is added to Clew's code for one organisation's entrance.

**What makes a function core.** The test is the one Clew already has for owning a domain and for adding to a closed
catalogue, applied to a function:

- It is the same everywhere: it can be described without naming an organisation, a supplier or a sector.
- Two sources that were not written for each other need it ([D100](../decisions/D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)'s
  rule for a new kind). The guide alone has three for a document from a template: the mailing, the communication
  plan and the print material.
- It keeps no record and needs no system behind it. Whatever has to remember belongs to a system, and so to a
  connector.
- It runs with open-source parts only, and with the model off.

By that test a document from a template (PDF and Word) is core. Asked which functions are built in from the start,
the product owner answered on 2026-12-02: a PDF and a Word template. So Clew's first two core functions are a PDF
from a template and a filled Word template. They are not the first thing built on the runtime: the order of
[D174](../decisions/D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md)
stands, by the product owner's answer the same day, and document generation is its last step. A picture from a description is not core: it needs a
model. A print profile with crop marks, a picture the person crops and a QR code are a connector's until a second
source asks for them.

**The seam that keeps the levels one thing.** A core function is offered as a capability in Clew's own registry, in
process, as an owned domain's reads and effects already are
([D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) item 4), and
a connector's function is a capability too. An app, the assistant and an editor's list see no difference between
them. Three things follow. An organisation that needs another PDF engine answers the same capability from a connector
and switches the built-in one off (D95 item 5). A function that starts in a connector and turns out to be common
moves into core by a decision, and nothing that used it changes. And the first review's proposal that Clew run an
instance of Eneo's tool runtime becomes a question of how the core function is built, not of what Clew offers.

**The standards, seam by seam.** Where a standard exists it is used; where none does, the format is Clew's own,
open and published.

| Seam | Standard | State |
|---|---|---|
| Text in a block | Markdown (CommonMark) | In use, through Astryx's Markdown |
| An app's fields | JSON Schema, with Clew's `asks` as hints over it | A capability's input is JSON Schema today; the kinds of `asks` are too few (the first review, section 4) |
| A template | A Word file (Office Open XML) with content controls | What Eneo's runtime reads today |
| A generated document | PDF/UA-1 (ISO 14289), since what is published must be accessible | Eneo's runtime writes it; whichever engine Clew uses has to |
| Instructions for a model | The Agent Skills format, served as MCP's Skills extension defines | Eneo has Skills; Clew reads none yet |
| A source that speaks MCP | MCP, through a connector ([D4](../decisions/D04-foreign-mcp-servers-are-wrapped.md)) | In force |
| A connector's own interface, where a declared view is not enough | MCP Apps | Not decided; it widens the content security policy |
| People and groups | SCIM 2.0 and OIDC | In force |
| The theme | Design Tokens | In force |
| The interface | WCAG 2.2 AA | In force; a block's shape is what makes an editor's page hold it |
| A connector | Clew's own protocol, published as a JSON Schema | In force. No standard exists for it |
| An entrance, to move it between installations | No standard exists. Proposed: the entrance's document with a published JSON Schema, and an export and import of it | New. It is what lets one municipality share an entrance with another |

**What this changes above.** The app's "function" (the first review, section 11) is a core function or a
connector's, with no third thing called a function runtime. Section 5's module gains nothing: a core function is a
module of its own, since an entrance only points at it. And sharing between installations is a reason for the
document of section 5 that was not given there: an entrance that is one document is one file to hand over, with its
references to connectors resolved, or left unresolved, where it lands.

**How the two core functions are built.** Asked whether the engine should be investigated, the product owner
answered on 2026-12-02 that built in means using the tool runtime: "den äger vi och är open source". So the engine
is not a choice to make. What that means, as the runtime stands in Eneo's repository (`tool-runtime/`, last commit
`d50349e71a`, 2026-12-01; the repository's licence is the AGPL v3):

- **What it is.** A separate service, stateless, reached over MCP with a bearer between the host and it. Every job
  runs in a fresh child process, and a file it makes is returned to the host, which keeps it or does not. Its own
  description of what belongs in it matches the three levels: "New tools belong here only when they need
  platform-owned isolation. Domain integrations stay separate MCP services."
- **What it gives today.** `fill_template` fills the content controls of a Word file and can list them first: the
  filled Word template is there. `create_document` renders running text into a Word template and returns Word or a
  tagged PDF/UA-1, written by WeasyPrint: a PDF from a template is there for a document of text. A designed page with
  blocks that repeat and a picture in a fixed place, which the mailing is, is not.
- **How Clew uses it.** A module of Clew's own, `documents`, with a port and two adapters: the runtime, spoken to
  over MCP, and one in memory for the unit suite, which must run without it. The module offers the two functions as
  capabilities in the registry. The runtime is one more container of Clew's stack, a process of its own. An
  installation without it has two functions that say they are unavailable, and nothing else fails.
- **What has to change in the runtime, upstream.** It takes a file only as a signed address at the calling host's
  own origin and on one of Eneo's two file paths (`src/tools/files/reference.ts`), and it names a file
  `eneo-file:<id>`. A host that is not Eneo cannot hand it a template. The path it accepts has to be the host's to
  say. A designed page as PDF, and a template whose part repeats, are new work there too. These are changed in the
  runtime and not worked around in Clew.
- **What a decision has to say.** Two earlier decisions bear on this, and the product owner has since said how each
  is meant (section 14). The image and what it holds get their licences recorded in `docs/reference/licences.md`
  before it is pinned, as every service is.

**Open.** Whether a template may also be an OpenDocument file. And how an entrance that is handed over names
connectors the receiving installation calls something else.

## 14. Two earlier decisions, as the product owner reads them now

Shown the two decisions this design leans against, the product owner answered on 2026-12-02, and asked for the
revisions to be written. They are two provisional records:
[D172](../decisions/D172-clews-base-runs-without-eneo-and-eneo-is-where-its-superpowers-come-from.md) and
[D173](../decisions/D173-for-ai-capabilities-clew-is-an-mcp-host-and-a-source-system-still-comes-through-a-connector.md).
What follows is the reasoning behind them.

**An earlier draft was found while they were written.** The worktree `tool-servers` holds one file that was never
committed, dated 2026-11-13: a draft decision, "Tool servers are a second lane: the chat hosts their views, and a
person's files are working files that expire". At the product owner's word it was brought in on 2026-12-02 as
[D174](../decisions/D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md), as
drafted, with what has been found since added under a heading of its own. It works out the tool runtime in Clew in nine items, among them an
instance of Clew's own that is not shared with Eneo, read-only tools for the model, views in a sandboxed frame, and
working files a person attaches that expire after 24 hours. Three things in this design are changed by it. D173 takes
its rule that a tool which changes something is not offered in this lane. Its working files are a first answer to
the file a person hands an app, which section 12 of the first review left without a store; a template that is kept
is still without one. And section 13's finding stands beside it: the runtime accepts a file only on Eneo's two file
paths, which the draft does not mention.

**[D14](../decisions/D14-clew-stands-alone-eneo-enhances.md), Clew stands alone and Eneo enhances it.** The record
says that Clew "runs, builds and tests with no Eneo installation present and nothing in the repository depends on
Eneo: no import, no build-time call, no required endpoint". The product owner: that is worded a little hard. The
purpose is that Clew in its basic form can be run without Eneo; Eneo will of course stand for a large part of Clew's
"superpowers".

Read that way, the decision is about what an installation needs, not about every feature:

| | Needs | Without it |
|---|---|---|
| The base: sign-in, Att göra and work items, connectors and their views, entrances with pages and items, the two document functions | Clew's own stack, of which the tool runtime is one container | |
| Clew's own assistant | A model endpoint of any kind | The pages work; the assistant is not offered |
| The superpowers: assistants with knowledge, Skills as an app's instructions, Flows, retrieval | Eneo, through its connector | The feature says it is not available; nothing else fails |

Two things stay as the record has them: nothing in the repository imports Eneo or calls it to build or to test, and
the unit suite runs without it. One thing is added: a component that Eneo's project builds and Clew ships in its own
stack, as the tool runtime would be, is a dependency on that component, pinned and with its licence recorded, and not
on an installation of Eneo. And a feature may be designed with Eneo as its first source, as an app's instructions
are, when what Clew reads is a standard or the connector protocol, so that another platform can answer.

**[D4](../decisions/D04-foreign-mcp-servers-are-wrapped.md), foreign MCP servers are wrapped.** The record's rule:
"A vendor's MCP tools are their contract. Default is a Clew adapter implementing the Clew capability by calling
them. Passing a foreign tool straight to the model is a per-tool allowlist entry with a `scope` rule, never
automatic." This review's earlier wording, that Clew does not use MCP servers directly, said more than the record
does. The product owner: the thought was that a connector should not use MCP, since MCP did not fit the model well;
for the AI use case it is worth revising.

So the rule splits by what is on the other side:

- **A source system: unchanged.** Records, work and decisions come through the connector protocol, which carries
  what MCP's tools do not: the person the call is made as, a scope, a view, a draft that a person decides and an
  execute that runs only after. A connector may still speak MCP to its own source.
- **An AI capability: Clew is an MCP host.** That covers the tool runtime (functions for an app and for the
  assistant), Skills served as resources, the runtime's interactive views in a conversation (which the product owner
  asked for on 2026-11-13), and later an organisation's own MCP servers as tools for the assistant.

What has to hold for the second lane is what Clew holds everywhere, and what the removed prototype of
[D81](../decisions/D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md) showed can be kept around a
tool that is not Clew's ([its closing note](2026-11-11-external-mcp-chat-services-exploration.md)):

- An administrator registers a server, with an audience. Discovering a tool does not allow calling it.
- Identity and scope are checked on Clew's server on every call, and nothing of it is in the browser.
- A tool that reads may be given to the model. A tool that changes something is never run by the model: it becomes a
  proposal, decided by a person, through the execution ledger. The prototype used a table of its own for this, and
  its note says to decide this first.
- What a server sends (descriptions, resources, an interface) is untrusted. An interface runs in a sandbox, which
  widens the content security policy by decision.
- A call is audited, without its content.

**The order follows from who is on the other side.** The tool runtime is Clew's own container, reached with one
secret, and acts only on what Clew hands it: it needs no sign-in per person, which is what the prototype's note
names as the large missing part for a real vendor's server. So the runtime comes first, Skills and its views after,
and another party's server last, starting from sign-in per person. D81 was withdrawn because "consuming a vendor's
own MCP server is not a use case now"; the runtime is not a vendor's server, so its withdrawal does not speak
against this.

## 15. Six questions, answered one by one

> **Since 2026-12-02:** the third answer, where the tool runtime lives, no longer has a question behind it: Clew does not run it. The
> other five stand. See section 19.

Put to the product owner on 2026-12-02, each with its alternatives.

| Question | Answer | What follows |
|---|---|---|
| Where do the instructions of a tool such as "Granska avtal" run? | "Osäker i just detta fall. Det kanske hör hemma i eneo som en assistent som har kunskap etc kopplad till sig och clew kallar på den assistenten" | This tool's part is an assistant of Eneo's, which Clew calls. Whether Clew's own assistant should ever load a skill stays open. Not solved: an assistant answers with text and sources today, and findings beside a document need an answer in a fixed shape |
| May an action that is about nobody be started from an entrance? | Yes, with a way of its own to start | Section 3's route and its rule for which actions qualify are to be built. The place such an action lost on 2026-11-13 is an entrance |
| Where does the tool runtime live? | It stays in Eneo's repository, published as an image of its own | Clew pins a version of that image and runs an instance of its own ([D174](../decisions/D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md) item 3). What Clew needs changed is changed there |
| What is a thing set up in Clew called? | "Verktyg" | To a reader everything is a tool, and its card says where it is from. In Administration the section is "Egna verktyg". Eneo's Apps keep their word. These reviews go on saying "app" for a tool set up in Clew |
| How do the menu under Verktyg and the entrances stand to each other? | The menu stays, and entrances are added | Nothing built changes. A view may stand in the menu and in an entrance and still has one page. [D40](../decisions/D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md) and [D152](../decisions/D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md) stand for the menu |
| What happens to boards 6 to 9 of the canvas? | They are removed | Boards 6, 7 and 9 are gone. Board 8, the table of a template's fields, is kept beside the general builder, where "Visa fälten" leads to it |

## 16. The editors: one document, one template of Astryx's, and an assistant that edits the same document

> **Since 2026-12-02:** the editor of a page stands as written here. The editor of a tool is set aside: a tool is built in Eneo. See
> section 19.

Asked by the product owner on 2026-12-02 about the editor of board 25: is it built from the ground, or are there
libraries, and should it not rest on a JSON format that the assistant can edit as well?

**Astryx ships the editor.** Its page template `editor` is "a two-pane authoring workspace: a side panel with Blocks
and Properties tabs beside a live canvas. Add blocks from the Blocks tab, select one to edit it in Properties and see
it render immediately, and reorder blocks with move up and move down." The repository's rule makes it the only
allowed shape. Boards 17 and 25 were drawn before it was found, as a list of forms beside a catalogue, and are to be
redrawn on it: the page as its reader meets it in the canvas, the selected block's fields in the panel. The template
keeps its blocks as `{ id, type, label, props }` in a list, moves them by buttons and never by dragging, and folds
the panel into a dialog on a phone. It carries four styles of its own (the ring on the selected block, the canvas's
width, an icon's circle, the phone fold), which Clew's rule against custom styles has to allow by a recorded
exception or get from Astryx.

**The format is one JSON document per page, and one per tool.** A list of blocks, each with an id, a kind from the
closed list and the fields of that kind; a tool is the same with parts. A TypeBox schema in `@clew/contracts` is its
contract and is published as JSON Schema, as the connector protocol is; the repository already validates with Ajv.
Text inside a block is Markdown. It is the document of section 5, and what an export hands to another installation.

**The assistant edits the same document.** It proposes a change as operations on the document, in the standard
form for that (JSON Patch, RFC 6902), or as a whole draft. Either is validated against the schema before it becomes
the draft, shown as what changed, and published by a person, never by the assistant. Board 28 draws this for a tool.

**Libraries, looked up on 2026-12-02** (`npm view`, version and licence). None is pinned; a licence is recorded in
`docs/reference/licences.md` when one is.

| For | Candidate | Licence | Verdict |
|---|---|---|---|
| The workspace | Astryx's `editor` template | Astryx's own | Use |
| The document's schema and its check | TypeBox, Ajv 8 | In the repository | Use |
| Changes by the assistant | `fast-json-patch` 3.1.2, or a few lines of Clew's own | MIT | Use the standard; the library is optional |
| A block's fields in the panel | Written per kind with Astryx inputs, eleven kinds | | Start here |
| A form drawn from a schema, which a tool's own form needs | Clew's drawing of `asks`, widened; `@jsonforms/core` and `@jsonforms/react` 3.8.0 with renderers of Astryx components if the kinds grow | MIT | Widen what exists first |
| Text without Markdown, for editors who do not write it | `lexical` 0.53.0 with `@lexical/markdown`, or `@tiptap/core` 3.35.1 with `@tiptap/markdown`: both draw nothing, so the toolbar is Astryx's | MIT | Later, after a trial judged by keyboard and screen reader; a Markdown text area first. The editing surface is not an Astryx component and needs a recorded exception, as the calendar has |
| Moving by drag as well as by buttons | `@dnd-kit/core` 6.3.1 | MIT | Not needed |

Not to be used, because each brings a component system of its own, which the repository's rule excludes:
`@blocknote/core` (MPL-2.0; its AI package is "GPL-3.0 OR PROPRIETARY"), `@editorjs/editorjs` (Apache-2.0),
`@measured/puck` and `@craftjs/core` (MIT, page builders), `@portabletext/editor` (MIT, with a format of its own).

## 17. A stress test: the tools in the ordinary chat, and a conversation that becomes a tool

> **Since 2026-12-02:** Clew's assistant still knows the tools a person may reach and opens one beside the conversation. A file is
> not read by it and a tool is not made in Clew: both are handed to Eneo. See section 19.

The product owner, 2026-12-02: the underlying tools should be available in the ordinary assistant chat too. A manager
goes to their chat and uploads a document for a review of the moment. It would be good if they are then asked, or
can ask, to turn it into a tool, and if the chat can use the tools.

**The chat uses the tools: this holds.** Each piece exists or is already decided.

- The assistant knows a tool by its description, and only the tools the person may reach (section 13's rule from
  skills; board 26's switch).
- A file attached to a conversation is a working file (D174 item 8), and a tool that takes a file takes that one.
- The assistant does not run a tool behind the person's back. It opens the tool beside the conversation with what the
  conversation has filled in, and the person presses the tool's own button, as it fills a form today (board 4) and
  as a draft it prepares becomes a work item. One way to show a thing holds: the tool's page is the thing, beside
  the transcript.
- A tool whose part is an assistant of Eneo's is a hand-over, which Clew already suggests and asks before
  ([D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md)).
- The built-in functions reach the chat through the tool-server lane (D174 item 4), since making a file changes
  nothing outside the conversation.

It waits for D174's first step: a conversation in Clew cannot take a file today.

**A conversation becomes a tool: four things strain.**

1. **The instructions were written in Clew.** What the manager typed is the recipe. Sections 11 and 13 say an
   instruction for a model is a Skill of Eneo's and is never written in Clew, so that Clew does not grow a second
   Skills editor; and Eneo already has a person's own Skills for its personal chat. Three ways out. The conversion
   makes the Skill, or the assistant, in Eneo through its connector, and the tool in Clew points at it: one place for
   instructions, and no conversion without Eneo. Or Clew keeps a person's own recipe as a private thing, run by
   Clew's assistant, and it becomes Eneo's when it is shared: it works without Eneo, and there are two stores for a
   while. Or the conversion is only a proposal to an entrance's editors, who set the tool up.
2. **What the conversation leaned on does not last.** A working file is gone after 24 hours, so a checklist that was
   attached cannot be a tool's reference material. The tool keeps the recipe and never the document, and what it
   needs for longer has to live in a system.
3. **The result has no shape.** The chat answered in text. Findings beside a document need an answer in a fixed
   shape, which a recipe from a chat does not have. A tool made this way gives text, until someone gives it a shape.
4. **Whose tool it is.** A tool only its maker sees needs no approval, and Clew has no records a person owns for
   themselves yet. A tool that others see goes through the entrance's editors, as Eneo's Skills go from a space to
   the organisation's catalogue.

**Being asked.** The interface does not offer suggestions by itself: no chips under an answer, and the transcript
does not move. The offer is therefore an action on the answer ("Gör till verktyg"), and a sentence from the assistant
only when the person asks whether this can be used again.

**The cleanest case** is the one the product owner pointed at in section 15: the review was done by an assistant of
Eneo's with knowledge attached. Turning that conversation into a tool is one file in and that assistant; nothing is
written in Clew, nothing that expires is leaned on, and only the result's shape is missing.

**Answered on point 1.** The product owner, 2026-12-02: "Jag tänker mig att det skapas i clew enbart, ej eneo." A
tool made from a conversation is made in Clew alone, its instructions with it. That reverses what sections 11 and 13
proposed, that an instruction for a model is never written in Clew. An instruction written in Clew is run by Clew's
own assistant and needs a model and no Eneo. A Skill of Eneo's and an assistant of Eneo's stay possible parts of a
tool; they are no longer the only way.

**Open.** Whether a person may have tools of their own, and where a tool made this way first shows: section 18
proposes an answer to both.

## 18. Entrances and tools in one place

> **Since 2026-12-02:** one section in Administration and one place to add things stand. A tool is not made there, and "Mina verktyg"
> lists what a person has in Eneo. See section 19.

The product owner, 2026-12-02, looking at the administration boards: "Det känns lite rörigt med ingångar vs egna
verktyg nu."

**What is muddled, as drawn.**

- A tool is made in one section of Administration ("Egna verktyg") and placed in another ("Ingångar"), so an editor
  who wants a tool in their entrance works in two places.
- Things of connected systems are chosen on a third page.
- A tool made from a conversation (section 17) is a fourth origin and has nowhere to live.
- "Del" means two things: a part of a page ("Ny del", a heading and its short name) and a part of a tool ("Delar").

**Proposed: everything lives in an entrance.**

1. **One section in Administration: Ingångar.** "Egna verktyg" goes as a section.
2. **A tool is made where it is to stand.** "Lägg till" in an entrance offers a new page, a new tool, something from
   a connected system or from another entrance, and a link. A tool is owned by the entrance it was made in and
   edited by that entrance's editors, as a page is. No capability of its own is needed for making tools.
3. **Another entrance may show it.** The page for choosing things lists the tools of other entrances beside the
   things of connected systems, to the editors who may use them. The tool has one owner and one page, and several
   places it is reached from.
4. **A person's own tools are a personal entrance.** "Mina verktyg" is an entrance with one reader, who is also its
   editor. A tool made from a conversation lands there. "Föreslå till en ingång" hands it to that entrance's
   editors, who take in a copy and answer for it from then on. The original stays the person's.
5. **The words.** A page has sections ("avsnitt"), a tool has parts ("delar"), an entrance has headings with cards
   under them.

**What it does to the design above.** Section 5's module holds entrances, and a tool is a document owned by one of
them. Section 7's capability `admin.entrances` covers making an entrance; editors make its tools. Section 16's
editor is opened from an entrance's content for a page and for a tool alike. A personal entrance is the first record
a person owns for themselves in this domain, so what happens to it when the person leaves has to be said before it
is built ([D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md)
item 3).

**Confirmed and drawn.** Asked whether a tool is made inside an entrance, so that "Egna verktyg" goes as a section,
the product owner answered on 2026-12-02: yes, everything in the entrance. The canvas was redrawn the same day:

- **Administration has one section, Ingångar** (boards 14 to 16). "Lägg till" in an entrance offers a new page, a new
  tool, something that already exists, and a link; the page for what already exists (board 30) lists the things of
  connected systems and the tools of other entrances.
- **A page and a tool are edited in one workspace**, Astryx's `editor` template (section 16): the page editor in
  boards 17 and 17b, the tool editor in boards 24 to 28. On the canvas the thing stands as its reader meets it; a
  click selects a block or a part and opens its fields in the panel.
- **A person's own tool** has instructions written in Clew (board 31) and lives in "Mina verktyg", a personal
  entrance (board 32).

- **The ordinary conversation** (boards 33 to 35, drawn at the product owner's word the same day). A review of the
  moment: a file attached, an answer in text, and one action under it, "Gör till verktyg". Pressed, it puts the tool
  as a draft beside the transcript, with the person's own words as its instructions and nothing of the file or the
  answer; it exists once the person saves it to "Mina verktyg". And the assistant, asked for what a tool does, names
  the tool and the entrance that owns it and opens it beside the conversation with the conversation's file filled in;
  the tool's button is the person's to press.

**When the person leaves, their own tools are removed.** Asked on 2026-12-02 what happens to a person's own tools
when the person leaves, the product owner answered: they are removed. So a personal entrance and what is in it are
erased with the person's other records, and nothing is handed to a manager. A tool that an entrance's editors took in
is a copy the entrance owns (point 4 above), and stays. The erasure is a use case with its scenario test from the
first slice, as
[D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) item 7 asks.

A conversation in Clew cannot take a file today, so
the three boards wait for the first step of
[D174](../decisions/D174-tool-servers-are-a-second-lane-the-chat-hosts-their-views-and-working-files-expire.md).

## 19. What the direction of 2026-12-02 changes in this design

The product owner, shown [an honest review of the entrances against Eneo](2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md),
chose its section 9: Eneo makes and runs everything a model or a template touches, and Clew is where it is found,
filled in and where the result is seen.

| Section | What stands | What is set aside |
|---|---|---|
| 1 to 12 | All of it. A tool is one more thing a connected system declares, chosen by an editor as a view or an assistant is | Nothing |
| 13 | Written in Clew: entrances and pages. A separate connector: the things of other systems. The standards at the seams | A tool set up in Clew on a built-in function, the module for documents, and the tool runtime in Clew's stack. Such a tool is built in Eneo |
| 14 | The product owner's reading of D14, and of D4 for source systems | Clew as a host to a tool runtime of its own is not started |
| 15 | The word "Verktyg", the route that starts an action from an entrance, the menu, the removed boards, and "Granska avtal" as something of Eneo's that Clew calls | Where the tool runtime lives, as a question for Clew |
| 16 | The editor of a page: Astryx's template, one JSON document, changes as patches, the assistant editing the same document | The editor of a tool |
| 17 | The assistant knows the tools a person may reach and opens one beside the conversation | A file read by Clew's assistant, and a tool made from a conversation in Clew. Both are Eneo's, shown in its pane beside the conversation |
| 18 | One section, "Ingångar"; one "Lägg till" in an entrance, now with three things: a page, something of a connected system, a link | A tool owned by an entrance and edited by its editors; a personal entrance edited in Clew. "Mina verktyg" lists what the person has in Eneo, and Clew stores nothing of it |

The direction is recorded as
[D175](../decisions/D175-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md): a tool
is a published Flow of Eneo's, reached through a tools profile of the connector protocol. What Eneo has to build
for it, and what Clew has to, is in that record. The canvas is redrawn
to it: the boards of the tool editor are removed, and boards 0, 15, 30 and 32 to 35 are drawn anew.
