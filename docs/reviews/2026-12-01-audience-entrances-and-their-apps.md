# Audience entrances and their apps: the communication guide against Clew · 2026-12-01

Asked by the product owner on 2026-12-01, who showed the communication department's guide
(`https://kommunikation.sundsvall.dev/`, a test site) as the example of a new concept, the audience entrance
("målgruppsingång"): a place per profession or task that gathers the guidance, tools and assistant help that group
needs. Entrances for other groups, developers among them, are to follow. The question was how such an entrance fits
Clew, and how it stands to connectors, to predefined tools and to MCP.

Method: every page of the guide was read in a browser on 2026-12-01 (29 pages, both of its views), with the scripts it
loads read for the services it calls. Clew's manifest, placements, audiences and assistant were read at `main`
(`70ec44f8`). Eneo's tool runtime was read at `tool-runtime/` in the Eneo repository (last commit `3170a9e23b`,
2026-12-01), and Eneo's Flows at `origin/feat/flows-core-integration`. The proposal was then drawn as a canvas from Clew's
and Astryx's own components. No code in `apps/`, `packages/` or `connectors/` was changed, and this review decides
nothing: it records what the product owner said, what was found and what a decision would have to settle.

**Since 2026-12-02:** the product owner chose that a tool ("app" in this review) is built and run in Eneo, and that
Clew places it on an entrance and draws it. Sections 4, 6, 10 and 11 describe functions and a tool editor inside Clew
and are overtaken by section 9 of
[the review of the entrances against Eneo](2026-12-02-entrances-against-eneo-do-they-fill-different-purposes.md).
What this review says of the entrance, its pages and how a tool's page is drawn stands.

Not verified: the guide's AI functions and its PDF creation were not run; whether the PDF renderer the tool runtime
uses can write CMYK was not looked up; the canvas was compared with the live boards before it was published and not
opened afterwards. The tool runtime and Flows were read by a delegated reading whose central facts were then checked in
the source (the tools, the form's field types, the step kinds, how a template's fields are read); whether a caller
outside Eneo can read a published Flow's form was not checked, and no Flow was run.

## 1. What the product owner said

In the order it was said, the same day:

1. Offered three paths (the entrance stays outside Clew and is linked and searched; a connector declares it, as the
   header is declared in [D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md);
   an administrator builds entrances in Clew), the lean was to the third, "whatever earlier decisions say".
2. Offered a narrow form of that (an entrance curates declared tools, assistants and links) and a broad one (the
   guidance pages are written in Clew too), the broad one: earlier decisions "get revised".
3. Creating a PDF, and other structured templates, are to be **underlying functions**, as Eneo has its tool runtime:
   what Clew exposes is, for example, a PDF generator. The guide's mailing (`/informationsutskick`) was named as an
   "app" Clew has to be able to hold.
4. Eneo and the start page must fill different purposes; the proposal was to be compared with Eneo's Flows so that the
   two do not build the same thing (section 7).
5. Asked whether Flows cover the same use as what is wanted here, and shown the line section 7 arrives at (an app in
   Clew is one function, one template and its fields, with nothing kept; a thing with steps, a model of its own, a
   review or a history of runs is a Flow in Eneo): the line holds.
6. An app, or a function, in Clew can be different things and is not necessarily a form. It can be "Granska avtal"
   (review a contract), or something else that is made of several other parts: "think of how skills package things
   in the MCP protocol" (section 11).
7. The guide is not the whole of it. It describes one entrance, a subset; there are more (one for development, one for
   water and waste, one for managers) and their tools can differ. The goal is to define a way, an interface, to hold
   them all (section 12).
8. Shown the managers entrance and "Granska avtal" as drawn (section 5, rows 6 and 7), and asked whether "Granska
   avtal" is the right direction for an app that is not a form: yes.
9. When an app is put together, an AI chat should be able to help the user from a description (section 5, row 8).

This moves lines the repository draws today. Section 8 lists the records.

## 2. What the guide is

A Next.js site with two views of the same content, chosen by the reader in the header ("Visa guiden som": Medarbetare
or Kommunikatör). Every page is reachable in both, so the audience decides order and relevance, never access. The
profession's view is mostly cards marked "Planerad", with no page behind them yet.

| What the guide has | Where | How it works |
|---|---|---|
| Guidance pages: numbered parts with an anchor menu, text, cards, collapsible parts | 24 pages | Written in the site's code |
| A checklist with a counter and "Nollställ" | 13 pages | State in the browser; nothing is saved |
| A situation chooser: pick a situation, read what holds | 10 pages | In the browser |
| A test with answers, explanations and a result | 3 pages | In the browser |
| A filter or tabs over a page's own content | 4 pages | In the browser |
| Before and after, two versions side by side | 2 pages | In the browser |
| A text to copy (a prompt, a sentence, a file-name builder) | 5 pages | In the browser |
| A decision path with yes and no, and a level guide with scores | 1 page each | In the browser |
| Files: 18 Word templates, guides as PDF, a slide deck | 3 pages | Static files |
| A contact person per administration | 1 page | Names written on the page |
| Courses and tests elsewhere | 3 pages | Links to the competence platform |
| An assistant on every page, with three or four starter questions | Every content page | A service per page (`/api/assistenter`, `/api/klarsprak`, `/api/mallar`), an Eneo assistant behind it; an editor signed in may change the page's assistant in place |
| "Fråga guiden" on the start page | 1 page | `/api/ask`; the answer may end with a block naming tools by stable ids from a tool catalogue (`/verktygskatalog`), drawn as cards |
| The mailing: a form of some twenty fields with movable text blocks and a picture with a description, an A4 preview beside it, "Skapa med AI" | `/informationsutskick` | The draft in the browser; `/api/formular` fills the form from a description; `/api/utskick/pdf` returns the PDF; nothing is stored |
| Print material: three formats, four profile colours, a picture the person crops, a QR code, bleed, crop marks, CMYK | `/tryckmaterial` | `/api/tryckmaterial` |
| Illustrations in the organisation's manner | `/ai-inom-kommunikation/illustrationer` | `/api/illustration`, streamed, one to three minutes, behind an access code; or a ready prompt to copy |
| Sign-in by access code with the roles admin and reviewer, and comments per page | Every page | `/api/inloggning`, `/api/kommentarer` |

## 3. Where each part lands in Clew

| In the guide | In Clew | Standing |
|---|---|---|
| The entrance with two views, cards in sections | An owned domain: entrance, view, section, item | New |
| Guidance pages | Pages of blocks from a closed catalogue, drawn with Astryx | New: a content store and an editor |
| Checklist, situation chooser, test, filter, before and after, text to copy, decision path | Block kinds of that catalogue; their state stays in the browser, as in the guide | New (building block B3 of [the prototype parity page](../reference/prototype-parity.md)) |
| Files | A file store. Clew has none: the logo is text in a database row ([D98](../decisions/D98-the-installations-theme-and-logo-are-saved-in-clew-by-an-administrator.md)) and a connector's documents pass through unstored ([D79](../decisions/D79-semantic-views-and-versioned-document-review.md)) | New, a decision of its own |
| The contact person per administration | A block that reads the directory: the person card for the reader's own administration | Mostly there (Personal, the units) |
| Courses and tests elsewhere | Links | There |
| An assistant on every page, an Eneo assistant behind it | "Fråga AI" beside the page ([D141](../decisions/D141-the-assistant-is-asked-beside-every-page-through-one-button-and-one-pane-of-the-page-frame.md)), the page as what the question is about ([D136](../decisions/D136-the-thing-that-stands-open-on-its-page-is-told-to-the-assistant-by-clew.md)), and the hand-over to another system's assistant, which a manifest declares with `assistants` ([D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md)) | There, except the starter questions: suggestions on "Ny fråga" were removed on 2026-11-13 |
| "Fråga guiden" answering with tool cards | The assistant already has every read and proposal the person may use, whatever the page (`Registry.tools`); apps become tools it may suggest and fill in | Partly there |
| The access-code roles and comments per page | Editors per entrance, and reviewers' comments | New |
| The mailing, print material, illustrations | Apps over underlying functions, section 4 | New |

Three direct answers to what was asked:

- **An entrance is not a connector.** A connector is a system; an entrance is a profession. It is a selection across
  connectors: which of their declared tools, assistants and sources belong to a task. A developer's entrance would
  gather reads from the code forge, the build status, the service desk's requests, the system register and an
  assistant for the development guidelines.
- **The tools are predefined in the sense Clew already has.** A tool is a declared `read` or `propose`; the same
  declaration gives a page (`/tools/<capability>`), a tool for the model and a search source. An entrance adds no tool,
  only selection, heading and order. Clew has no saved prompts or skills.
- **MCP stays where it is.** Clew consumes no MCP server directly ([D4](../decisions/D04-foreign-mcp-servers-are-wrapped.md));
  a source that speaks MCP is reached through a connector. The lane for a tool that brings its own interface was
  [D81](../decisions/D81-mcp-apps-extend-ai-chat-with-provider-owned-interactions.md), withdrawn for want of a use case;
  the parity page already names the guide's poster and mailing tools as that use case.

What stands in the way of the hub today: an administrator may put a declared view under Verktyg or as one of at most
three places in the row under the header, and may not choose order, heading or group
([D40](../decisions/D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md),
[D152](../decisions/D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md)); a placed view has
no audience of its own, and an audience is access (a person outside it cannot tell the connector exists); and nothing is
stored per person, so a reader's own choice of view has nowhere to live.

## 4. Apps, and the functions under them

An app of the kind the mailing is, is three things: a function, a template and a schema of fields. No app carries an
interface of its own. Section 11 widens what an app is: a package of parts, of which these three are one combination.
Section 7 compares it with Eneo's Flows, which also define a form and a template, and finds that the two are for
different work.

| App in the guide | Function under it | In Eneo's tool runtime today |
|---|---|---|
| The mailing | A document from a layout template and data | Partly. `create_document` renders Markdown into a Word template and returns Markdown, DOCX or a tagged PDF; `fill_template` fills content controls or placeholders in a Word file, and with `inspect` lists the fields first. A designed page with repeated blocks and a picture is not there |
| Print material | The same, with a print profile, and a QR code | Not there |
| Illustrations | A picture from a description, with fixed style rules | Not in the runtime; in Eneo's backend |
| The communication plan in Word | Fill a template | There (`fill_template`) |
| "Skapa med AI" | The model fills the app's field schema | Clew's assistant already fills in proposals ([D140](../decisions/D140-the-assistant-is-asked-in-place-where-its-answer-is-drawn-on-the-page.md)) |
| Plain language | None: an assistant with an instruction | Not needed |

The runtime, as read: a separate Bun service with no database, one MCP endpoint per group of tools over stateless
Streamable HTTP, a static bearer between Eneo and it, every job in a fresh child process with no network, files
returned as embedded resources and kept by the host, never by the runtime. Its ten tools are `run_javascript`,
`inspect_table`, `query_table`, `assert_table`, `extract_images`, `create_document`, `edit_document`, `fill_template`,
`create_spreadsheet` and `create_chart`. It ships three interactive views (a table, a computation, a chart) built on
Astryx with the Neutral theme, which follow the host's theme and language.

How Clew would hold the mailing:

- **The form is drawn by Clew from the schema.** The five kinds of field a proposal may ask for today (`meeting`,
  `text`, `long-text`, `date`, `choice`; `ASK_KINDS` in `@clew/contracts`) do not hold it. It needs a repeated group, a
  picture with its description, a phone number and a web address.
- **The preview is the function's PDF** in the reader Clew already has (`DocumentSurface`). "Ryms på en sida" is the
  page count the function answers with, and what is missing is what the schema requires. The preview follows the
  form after a call, not letter by letter as in the guide.
- **Nothing is stored**, as in the guide: the file is streamed back. The audit row says who created which document
  from which template and version, never what it said.
- **One function, three callers**: the app's page, the assistant, and a connector through `/api/connectors/call`.
  That is what "the function Clew exposes is a PDF generator" comes to.
- **A tool with a workspace of its own**, such as cropping a picture, does not fit a drawn form. It belongs to the lane
  where the chat hosts the runtime's own views, which the product owner asked for on 2026-11-13.

Clew would run an instance of its own of the runtime (both are AGPL; sharing Eneo's was called possible but not
recommended, for security). Its tools are registered as functions in Clew's registry, so scope and audit hold as for
everything else. Two things have to change upstream in Eneo: the runtime takes input files only from Eneo's own
addresses, and it has no layout templates.

## 5. The proposal as drawn

Canvas: "Clew · audience entrances and their apps" (https://claude.ai/artifact/L8mwr114EDGhYVsR7Tnask, private until
shared), seventeen boards in five rows, rendered from boards written with `@clew/ui` in `.claude/canvas-apps`, which was an untracked scratch folder until it
was committed on this branch on 2026-12-02 at the product owner's word. One
thing in it is a stand-in: the A4 page itself, written by hand as the layout template would give it, printed to a real
PDF and shown by the real reader.

1. **The app** (boards 1 to 3). A new page type on Astryx's `form-two-column` template inside the page frame: the form
   in the column, the document in the end panel. "Skapa PDF" is the one primary action and is never disabled; a press
   too early says what is missing, under the title and on each field.
2. **Filled in by the assistant, and a phone** (4 and 5). The same pane as beside every page; the answer says what it
   filled and what it left empty, and the notice offers to undo. On a phone the form and the document take turns.
3. **How an app is made** (6 to 9). Administration › Appar: choose a function, upload a template, name it. The fields
   are read out of the template, and the editor gives each a label, a kind, a section and a help text. A field that
   came with a new version of the template has no label, is said in a notice and is left out of the form until it has
   one. Section 7 compares this row with Eneo's Flows editor: two of its screens do what the editor does, for a
   different kind of work, and the row stands with a limit on what an app may be.
4. **The entrance** (10 to 13). One page of sections and cards; a card says what it leads to (a guidance page, an app,
   a tool of a connected system, another system's assistant, a link, a test, files). A view per audience behind a
   segmented control. A guidance page written in Clew from blocks.
5. **How an entrance is made and kept** (14 to 17). Administration › Ingångar: the register; what a view holds, in
   order, moved by buttons; the views and the group each opens first for, the editors as a unit or a group, the
   assistant that has the entrance's knowledge; and the page editor, a list of blocks beside the whole catalogue of ten
   kinds.

Choices made in the drawing, each the product owner's to reverse:

- "Fråga guiden" is the page's ordinary "Fråga AI", not a box of its own in the middle of the page.
- The guide's switch "Skapa manuellt / Skapa med AI" is gone, since the assistant is asked beside the page as
  everywhere, and so is "Visa ett exempel".
- Cards marked "Planerad" are drafts and are not shown to readers.
- The contact person is read from the directory for the reader's own administration instead of being written on the
  page.
- The editors are the department, so it owns its entrance without holding an administrator's capability for the rest.

Two rows were added the same day, after sections 11 and 12 (the canvas then has twenty-three boards in seven rows):

6. **A second entrance, managers, on assumed content** (18 and 19). The same record with other content: four items of
   connected systems that show their figure for the reader's own unit, then apps, tools of systems, a Flow of Eneo's,
   an assistant and guidance pages as cards. Nothing that waits is on it.
7. **An app that is not a form, "Granska avtal"** (20 to 23). The page type of boards 1 to 5, taking in a file, a
   choice among the organisation's checklists and one free line; the result is findings beside the contract, grouped
   by what the person has to do, each turning the reader to its page. The contract is a stand-in with invented
   parties.

A last row was added after the direction was confirmed (twenty-eight boards in eight rows):

8. **How an app is put together from parts** (24 to 28). Administration › Appar as the general builder, which the
   builder of boards 6 to 9 becomes: the register by what each app is made of and gives; an app as a description and
   parts, each a card, beside the closed catalogue of kinds of part; an overview that says where each part comes from,
   whether it answers, and how many of the entrance's readers can reach it; the mailing held by the same builder; and
   the parts drafted by the assistant from a description, in the pane beside the page, as a draft the person reads and
   publishes. The instructions are chosen as a skill of a connected system with its version and are not written there.

On 2026-12-02 the product owner answered six open questions
([the system design](2026-12-02-a-system-design-for-entrances-of-connected-systems.md), section 15). Two of them
change the canvas: what is set up in Clew is called "verktyg" in the product, so the boards say that where they said
"app", and boards 6, 7 and 9 are removed, with board 8 kept beside the general builder. "Granska avtal" has an
assistant of Eneo's as its part where it had instructions.

Boards 12 and 17 were redrawn on 2026-12-02 with eleven kinds of block where ten were drawn, after
[the guide was checked page by page](2026-12-01-the-communication-guide-page-by-page-against-the-sketch.md).
Board 29 is the guidance page on a phone, and board 30 the page where an editor chooses things of connected systems
for an entrance; the design behind it is
[a system design for entrances](2026-12-02-a-system-design-for-entrances-of-connected-systems.md).

Not drawn: reviewers' comments and a page's version history; the dialog where one field is edited; the blocks
situation chooser, test, before and after, text to copy and files, which are names in the catalogue so far.

## 6. What it needs that Clew does not have

| Need | Why | Size |
|---|---|---|
| An owned domain for entrances, views, sections, items, pages and blocks | The record lives in Clew, so its retention, export and erasure do too. [D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) asks for the [checklist](../maintainers/core-or-connector.md) to be answered, and part 1 of it says no today | The largest part: an editor for some ten block kinds, each of which must hold WCAG 2.2 AA as written by an editor (a picture cannot be saved without its description, headings keep their levels) |
| A file store | Templates, files to hand out, pictures on pages | A decision: where, how long, who may read |
| A function runtime registered in Clew | The functions under the apps | Clew's side is a registry entry, scope and audit; Eneo's runtime needs the two changes in section 4, a designed layout to PDF, a print profile, a QR code and picture generation |
| New kinds of field | Section 4 | A contract change ([D112](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item 10) |
| Editors per entrance | The department owns its content | A new name in the closed list `CAPABILITIES` ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)), and a relation from an entrance to a unit or a group |
| An audience that is relevance | Which view opens first, and for whom the entrance stands on Start | A group the directory pushes, as [D110](../decisions/D110-a-persons-title-is-pushed-as-scims-title-and-kept-apart-from-the-role.md) points to; a reader's own choice needs settings per person, which do not exist |
| Reviewers' comments and versions | The guide has comments; a published page must stay up while its changes are a draft | Not designed |
| A frame for the runtime's views | Only for a tool with a workspace of its own | Widens [D145](../decisions/D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md) |

The mailing as a first app needs neither the content store nor the file store, and can be built before the entrance.

## 7. Eneo's Flows

Read at `origin/feat/flows-core-integration` (`97f5d2692f`, 2026-11-30), which is not merged into Eneo's `develop`.
Flows are off per organisation until an operator turns them on. What a Flow is for and how a run proceeds are taken
from the branch's own guide and maintainer pages (`flows.mdx`, `run-lifecycle.mdx`, `key-decisions.mdx` in its
documentation site).

A Flow is a versioned pipeline of steps that an editor of a space builds in that space, and that the space's members,
its service keys and module sessions run. There are twelve kinds of step (a model step, a structured extraction, a
composition, a document, a Word template, transcription, speakers, a human review, fetching and sending over HTTP, one
tool call, sending the run's result). A step reads the form and earlier steps by reference. Every run is stored with
its step results, files and evidence, and follows the space's retention.

| Part | Flows | The proposal here | Overlap |
|---|---|---|---|
| What it is for | "A multi-step AI pipeline" (the branch's own guide): material in, steps that read, extract, write and are reviewed, a result out, traceable to the version that made it | A tool a person works in: a form, and the document it gives, at once | **Differs** |
| How it answers | A run is committed as queued, claimed by a worker, and ends completed, failed or cancelled; its status is polled | One call to a function, answered while the person waits, repeated as the form changes | **Differs** |
| What is kept | Every run, with each attempt's inputs, results, files and evidence, an audit record, and the space's retention | Nothing but the audit row | **Differs** |
| Seeing the document while filling in | No | The document beside the form | **Differs** |
| A form the builder defines | `form_schema`, field by field: text, multiselect, number, date, select, list | A schema of fields, labelled in Administration › Appar | The same kind of screen in both |
| A Word template whose fields are read out of it | The template step: content controls read by the shared tool runtime, the tag the field's identity and the title its label; the author binds each to a form field, an earlier step's result or a date | The same reading, by the same function of the runtime | One function under both; the binding screen in both |
| A document with no model in the run | The template step, the verbatim rendering and the composition call no model. A Flow of a form and a template step alone looks possible; no test of exactly that was found | A function with no model | Meets here, and only here |
| Free text to a filled template | An extraction step, then the template step | The assistant fills the form, and the person creates the document | Close |
| A designed PDF, a repeated group, a picture with its description | None: a filled template is a Word file, a PDF is plain text in the runtime's own layout, the form has no repeated group or picture, and a template with a picture control, or a control in a table cell, header or footer, is refused | None, section 4 | A gap in the runtime, closed once for both |
| Where a person finds it | In its space. No catalogue and no page per profession; the branch's own decision record leaves a registry or marketplace out | On an entrance | None: they complete each other |
| Guidance pages, views per audience, the contact person from the directory, other systems' tools | Nothing | Sections 3 and 5 | None |
| Reached from outside | A runtime API with service keys per space, module sessions that call Flows as the signed-in person, an SDK | | The way a Flow can be an item on an entrance |

**They are for different work.** The first four rows are what a Flow is: a job that is queued, run by a worker,
recorded attempt by attempt and kept until the space's retention removes it, so that a result made by model steps can
be reviewed and traced. That is right for a recording that becomes minutes or documents that become a plan. The
mailing is none of it. A person writes, looks at the page, changes a heading, looks again, and takes the file; no
model is needed, nothing is reviewed, and nothing is to be kept. Run as a Flow, each look at the document would be a
queued run with its evidence stored under a retention rule, for a document the organisation has decided not to keep.
The entrance, its pages and its views overlap with nothing in Flows either.

**Where they meet is narrow.** Two screens of boards 6 to 9, the fields of a form and the binding of a template's
fields, are the same kind of screen as two parts of the Flows editor, and a Flow of a form and one template step would
give the same Word file as an app on `fill_template`. The function under both is one and the same, which is what the
product owner asked for in section 1, item 3. What is built twice is a list of fields with labels, which Clew already
has in the fields a proposal asks for.

The vision's line is about AI: "Clew owns the AI that manipulates Clew; Eneo owns the AI that is a product in itself",
and it gives Eneo "transcription, summarisation, structured prompts". A form and a document with no model in it is on
neither side of that line by the sentence itself. The line is kept by what an app may not become.

**The line, which the product owner confirmed on 2026-12-01 (section 1, item 5).** An app in Clew is one function,
one template and its fields, answered at once, with nothing kept. It has no steps, calls no model of its own (the assistant beside the page fills the form, as on every page), has no
review and no history of runs. A thing that needs any of those is a Flow, built in Eneo, and is placed on an entrance
as an item of a connected system through Eneo's connector, in the direction
[D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md)
item 9 sets. Boards 6 to 9 then stand, inside that limit. Both read a template through the same function of the
runtime, so one template follows one convention in both, and what the mailing lacks (a designed page as PDF, a
repeated group, a picture) is added to the runtime once.

Section 11 widens what an app is. What this line says an app never has (steps, a queue, a review, a history of runs)
holds for every kind; "one function, one template" describes only the kind drawn here.

An earlier version of this section, written the same day, recommended building every app as a Flow and withdrawing
boards 6 to 9. It compared the parts and not what they are for, and was changed when the product owner asked whether
Flows cover the same use. What it found still holds for one case: a plain form to a Word file, such as the
communication plan, can be made either way, and the line above is what says which.

Two things this leaves open. Whether Clew's own assistant should call the tool runtime's functions in a conversation
(the product owner's "what Clew exposes is a PDF generator") is a separate question, and overlaps with Eneo's chat, not
with Flows. And the word: Eneo already has a feature called Apps (a prompt with a text, audio or picture input), so
"app" for this in Clew would name two different things.

## 8. Records a decision would revise

- [The vision](../vision.md): "Not an intranet, a news site or a document store" and "Not a page builder", and the
  sentence that gives document ingestion to the AI platform if templates and files are kept here.
- [Core or connector](../maintainers/core-or-connector.md), part 1: authoring editorial content, and letting an
  operator compose pages or forms, give the outcome "Not Clew" today.
- [D40](../decisions/D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md) and
  [D152](../decisions/D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md): what an
  administrator may not choose (order, heading, group, a place per role).
- [D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md)
  item 9, which leaves Eneo's file-producing functions out "since Clew's conversation cannot carry a generated file".
- [D145](../decisions/D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md),
  if a runtime view is shown in a frame.
- [The prototype parity page](../reference/prototype-parity.md): the rows under Målgruppsingång ("Not made for", "Line
  decision") and the section on tools with their own interface.
- [Open questions](../maintainers/open-questions.md): whether a file is Clew's or the AI platform's, whose default is
  "not now".

[D100](../decisions/D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md)'s closed catalogue of view kinds can
stand: an entrance, an app and a guidance page are page types, and a block is not a connector's view. The catalogue of
blocks is a second closed list, which needs the same rule for how it grows.

## 9. Questions for the product owner

1. What is an app called here, since Eneo has Apps? (The line of section 7 is answered: it holds.)
2. Does a guidance page's text live in Clew (the broad solution, as said), and if so are its pages public documents,
   and what do the archive rules say about keeping and weeding them?
3. Who edits and who publishes: the department alone, or with a reviewer's step in between?
4. Is the audience a group the directory pushes, or also something the reader chooses and Clew remembers?
5. Is a tool with a workspace of its own (cropping a picture) a new kind of form field, or the runtime's own view in a
   frame?
6. Where are the files an entrance hands out kept: in Clew's database, in object storage, or in a document system
   behind a connector?
7. Are starter questions on a page wanted back, now written by the page's editor?
8. Should Clew's own assistant call the tool runtime's functions in a conversation, and if so from an instance of
   Clew's own?

## 10. A possible order

Not a plan; the order of work is the product owner's.

1. The app's page in Clew, with the document in the reader and the assistant filling it in, on a function runtime
   registered in Clew. The communication plan (a form and a Word template) is within what `fill_template` does today;
   the mailing waits for a repeated group, a picture and a designed PDF.
2. The entrance in its narrow form: views, sections and items that lead to apps, tools, assistants and links.
3. Pages and blocks: the editor, the file store, the first block kinds (text, checklist, app, contact person).
4. The remaining blocks, reviewers' comments, picture generation.

## 11. An app is a package of parts

Added the same day, after the product owner's sixth statement (section 1, item 6). Read for it: the Agent Skills
format and the Skills extension of MCP (`https://agentskills.io/specification`,
`https://modelcontextprotocol.io/extensions/skills/overview`, read through a delegated fetch), and Eneo's own Skills
at `origin/develop` (`df2df4af80`, 2026-12-01: the guide `skills.mdx` and the decision record on package portability).
Nothing was run.

**How a skill packages things.** A skill is a folder with one required file, `SKILL.md`, whose head carries a name and
a description that "should describe both what the skill does and when to use it", and whose body is the instructions.
Beside it may lie scripts, reference documents and assets. It is loaded in three steps: the name and description
always, the instructions when the skill is used, the other files only when they are needed. Over MCP a server offers
its skills as resources (`skill://…`), listed with `skills/list`; the extension is final, and the pages say client
support is still being built. Three things in it matter here. A skill is chosen by the model from its description, or
by the person. A skill grants nothing: it explains how to use what the host already has. And the host treats it as
untrusted: it verifies what it read and asks for approval before a skill may run code or widen what is allowed. The
pages say nothing about an interface.

**Carried over to Clew.** An app is a described package whose parts come from where each is owned. Clew holds the
description and the list of parts, shows the app on an entrance, opens it as a page whose shape follows its parts,
and lets the assistant know of it by its description.

| Part | What it is | Owned by |
|---|---|---|
| The description | A name and what it does and when to use it: what the card on the entrance says, and what the assistant chooses by | The package, in Clew |
| What it takes in | Fields, a file | The package's schema, drawn by Clew |
| Instructions | How a model does the task | A skill: Eneo's, or one a connector offers. Never written in Clew (below) |
| Functions | What may be called: a function of the runtime, a declared capability of a connected system | The runtime or the connector. The package names them and grants nothing |
| Templates and reference material | A Word or layout template, a checklist, a policy | The file store, or the system where it lives |
| What comes out | A document in the reader, a list of findings beside a document, a proposal | One of Clew's surfaces, from a closed list |
| A job behind it | A Flow | Eneo (section 7) |
| An assistant with knowledge of its own | Handed to, as [D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md) sets | Eneo |

The mailing is fields, one function, a template, and a document out. "Granska avtal" would be a file in, instructions,
the functions that read the file and write the report, the organisation's own checklist as reference material, and
findings out beside the contract. Plain language is instructions alone. The list of kinds of part is closed, as the
catalogues of views and blocks are, and grows by decision.

Two rules come with the model. The description is all the assistant carries of an app until it is used, so a person
may reach many apps without the model carrying them all. And a package grants nothing: each part is reached with the
person's own access, as an item on an entrance already is (section 5).

**Eneo already has Skills, so the instructions are not written in Clew.** On `develop`, "Skills are named, versioned
instructions that add one focused capability to an Assistant, App, or Personal Chat". A Skill "does not choose a
model, grant access, add a tool, or own a knowledge source"; it may refer to a function of the tool runtime or to a
tool of an MCP connection; it has versions, an organisation catalogue with an administrator's approval, and a way to
block one everywhere. Eneo's Apps can bind Skills and take an uploaded document, so "Granska avtal" as a run exists
in Eneo's shapes today. Eneo's decision record also plans portable packages of Flows, Assistants, Apps and Skills
shared between municipalities. An editor for instructions in Clew would be a second Skills editor, a larger overlap
than the one section 7 looked for. What Clew adds is the package: where a person finds the thing by profession, the
page it opens as, its result beside the rest of the person's work, and the guidance around it.

**Open: where the instructions run.** Either Clew's own assistant loads a skill a connector offers (general
machinery, a new thing a connector may declare, in the Agent Skills format, with the host's duties above), or the
task is handed to Eneo (a conversation by D125, or an App's run as a capability whose result lands as a card, which
the vision's table already names). Suggested, not decided: both, split as Eneo's own guide splits them. Instructions
alone are loaded by Clew's assistant; a separate identity, model or knowledge is an assistant of Eneo's and is handed
to. Clew then works without Eneo for a skill some other connector offers, and writes none itself.

**What this does to the rest.** Section 7's line stands in what an app never has. Boards 6 to 9 draw the builder for
one kind of app; the builder that chooses parts is drawn in boards 24 to 28, and an app that takes a file and gives
findings in boards 20 to 23 (section 5). The questions of section 9 gain two: is the list of kinds of part the right one, and where do instructions
run.

## 12. The interface, for any entrance

Added after the product owner's seventh statement (section 1, item 7). It changes what this review is for: the guide
is the example the interface was read off, and not the thing to be rebuilt.

**A caution about everything above.** The ten kinds of block (section 5), the kinds of field (section 4) and the kinds
of part (section 11) were all read off one entrance, and that one is unusual: it is mostly written guidance and
document tools. Lists read off one case fit that case. They are to be tested against the other entrances before any
of them is closed, and the other entrances were not seen.

**The interface is three contracts, none of which names a profession.**

1. **The entrance**, a record in Clew: the groups it is for, its views, their sections and items in order, and who
   edits it. An editor makes one; nothing is deployed.
2. **The item**, a reference by kind to a thing: a guidance page written in Clew, an app, a view or an action a
   connected system declares, an assistant another system offers, a Flow, a link, files. The list of kinds is closed.
3. **The app**, a described package of parts (section 11), with a closed list of kinds of part.

Under them is the contract Clew already has, the connector protocol, and it is where the tools of a profession come
from: the systems of water and waste, of development, of personnel are connectors that declare their views, actions,
fields and assistants (and, if section 11's question is answered so, their skills). A new entrance is then records an
editor makes and connectors an administrator registers. Code in Clew is needed only when an entrance needs a kind
that is not in a list (of item, of part, of view, of block, of field), and that is a decision each time, as
[D100](../decisions/D100-the-vision-is-narrowed-to-what-clew-can-keep-today.md) already makes it for views.

**The test, on assumed content.** Asked for material on the other entrances, the product owner answered that there
is none to read and that their content is to be assumed (2026-12-01). What follows is therefore an assumption about
three entrances, from what such departments in a Swedish municipality ordinarily work with and from what Clew's
connectors already declare, walked through the three contracts. It is as good as the assumptions; the real entrances
will correct it.

| Entrance | Assumed content | Holds | Breaks or strains |
|---|---|---|---|
| Communication (read) | Written guidance; document apps; plain language; templates and files | Items, pages, blocks | The kinds of field (a repeated group, a picture, a phone number, a web address); a designed PDF; the file store |
| Managers | Guidance on rehabilitation, recruitment, pay review and the work environment. From connected systems: sick-leave figures, staff, budget, incidents, staffing, orders for a new employee. Apps: prepare a talk with an employee, write a note from a template, "Granska avtal" | Almost all of it is items of systems Clew already connects; the guidance fits the blocks | An app that takes **a person or a unit** as what it is about; an item that **shows a figure** on the entrance and does not only lead somewhere; the line to Hem and Att göra |
| Development | Principles and requirements as pages, many links, the service catalogue and deployments as views, access and environments as orders. Apps: a decision record from a template, a review against the guidelines | Items and links; orders are actions with fields, as the service desk's already are | What comes out is **text** (Markdown, code) to copy, not a Word or PDF file; the audience may want the entrance **from its own tools** and not from a browser |
| Water and waste | Two audiences, the field and the office. Routines for leaks, sampling and disturbances. From connected systems: fault reports and work orders, readings from the plants, sample results, collection routes, customers. Apps: write a disturbance notice, report a sample | Views per audience; errands, readings (`metrics`, `series`), tables; a phone as the first screen | **A map**, which no kind of view is; **a place** and **a photograph from the phone** as what an app takes in; a **checklist that must be kept** as a record; a result that is **sent**, not downloaded |

**What the test changes.**

1. **The kinds of item hold for all four.** A guidance page, an app, a view or an action of a connected system, an
   assistant, a Flow, a link and files are enough. One thing is added: an item of a connected system may show its
   figure on the entrance, as an area's `figure` in the connector protocol already does on Start.
2. **What an app takes in was read too narrowly.** Beside what the mailing needs: a person or a unit from the
   directory (Clew's two kinds of entity), a file, a photograph, a place. The first two are within reach; a place is
   not in the contracts at all.
3. **What comes out is four things, not one.** A document, findings beside a document, text to copy, and a proposal.
   The last is the important one: an app whose result changes something elsewhere (a notice sent, a sample
   registered) ends in a proposal a person decides, by the rule Clew already has that the assistant's proposals are
   executed only through the human decision. No app writes to a system by itself.
4. **A checklist that must be kept is not a block.** The guide's checklists live in the browser and are nobody's
   record. A control that has to be shown afterwards is a form of the system that keeps it, reached as an action of
   its connector; drawn as a block in Clew it would make Clew the keeper of operational records, which
   [D95](../decisions/D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md) asks to be
   decided on its own.
5. **One kind of view is missing: a map.** Readings over time, tables, lists, records and documents are covered. A
   map is a decision under D100's two-source rule, and until then a link to the map system.
6. **What waits is not on the entrance.** A manager's approvals are in Att göra and stay there. An entrance holds
   what a person can do and look up, never a second queue.
7. **Reach from outside the browser is open.** A development entrance is the case where skills over MCP are meant
   literally: the same items and skills offered to a developer's own agent. Clew does not serve that today, and
   nothing above depends on it.
8. **The guide weighs written pages more than the others would.** In three of four, most of an entrance is items of
   connected systems. Section 10's order is then better turned: the entrance in its narrow form first (useful to all
   four, and needing neither the page editor nor the file store), a first app second, and pages and blocks third.

The interface holds in its shape: three contracts over the connector protocol, with closed lists. What the test
moved is the content of two lists (what an app takes in, what comes out) and one rule (what is kept is kept by its
system).
