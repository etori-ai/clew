# Audience entrances: how they are built

An audience entrance ("ingång") is a page per profession or task that gathers what that group needs from every connected system, with guidance pages written for it, kept by the department itself. This page explains how an entrance is built: what it stores, how what it points at is resolved for each reader, who may change it, and what Clew checks and records on the way. It is for a maintainer changing the module or a page that reads it. The rules are decided in [D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md); the line to Eneo is [D164](../decisions/D164-a-tool-is-built-and-run-in-eneo-and-clew-places-it-on-an-entrance-and-draws-it.md), and who is in an audience is [D160](../decisions/D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md). What works in this checkout, with its limits and evidence, is in [implementation status](../reference/status/entrances.md); the order of work and what is left is the [build plan](entrances-build-plan.md). How a department keeps one is the [guide](../guides/keeping-an-entrance.md), and the routes, the document and the limits are in the [reference](../reference/entrances.md).

## What an entrance is, and its bound

An editor in a department places things that connected systems declare (a view, a figure, an assistant, an action), links and guidance pages of the entrance's own, under headings, in views for the groups that read it. A reader sees only what they may use. Nothing is copied: an entrance stores what each item points at, and the name, the figure and the access are read when the entrance is read.

Clew authors no editorial content and composes no pages ([vision](../vision.md#what-clew-is-not)). An entrance is the one exception, and D165 item 1 bounds it:

- a guidance page exists only inside an entrance;
- a page is made of a closed list of kinds of block, and an entrance of a closed list of kinds of item;
- there is no news, no feed, no free layout and no page that stands outside an entrance.

A new kind of item or of block is a numbered decision. An entrance is not an intranet: the shared header's places and pages still come from a connector ([D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)). It is not a page builder: an editor chooses what goes under which heading and in which order, and never a layout. And it makes no tool: a tool is built and run in Eneo, and Clew only places it and draws it (D164), which is step 3 and not begun.

Where an entrance stands among Clew's places:

| Place | What it has of entrances |
|---|---|
| Start | A card for each entrance the person may read in "Mina verktyg", after the tools, with the entrance's own line ([D167](../decisions/D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md) item 4). There is no setting of where an entrance shows (D165 item 8). |
| The band's field "Sök eller fråga" | The entrances the person may read, in the palette's group "Ingångar" after the tools, listed before anything is typed and found by name (D167 item 3, which took away the row under the header and the list under its "Verktyg"). |
| `/entrances/<name>` | The entrance, a board as Start is ([interface spaces](../reference/interface-spaces.md)). |
| `/entrances/<name>/<page>` | One of its guidance pages. |
| Administration › Ingångar | The entrances the person keeps, their drafts, the page that places things of connected systems and the editor of a guidance page. |

## One document, held twice

The module is `apps/server/src/modules/entrances/`, an owned domain shaped as the appearance module is ([D20](../decisions/D20-modular-monolith-ports-and-adapters.md), [D25](../decisions/D25-use-cases-over-ports-fast-tests.md)). It has one table, `entrance` (migration `0006_audience_entrances.sql`): an id, the address name (`slug`, unique, fixed when the entrance is made), the `draft` and the `published` document, a revision of each, the editors and whether publishing is kept to an administrator. Editors are an audience of roles, units and groups; nothing about a person is stored, not even who changed what, which the audit rows say (D165 item 9).

The document's contract is `EntranceDocumentSchema` in [`packages/contracts/src/entrances.ts`](../../packages/contracts/src/entrances.ts) (`@clew/contracts/entrances`): a name and a line, an audience, at most six views, each with the audience it opens first for and its sections, each section with a heading and its items in order, and the guidance pages. Its editors change the draft; publishing copies the draft to the published document and records which draft revision it was. A reader is only ever given the published document. A draft revision never changes, and neither does what is published at one.

| Field | In the record | What changes it |
|---|---|---|
| `draft`, `draft_revision` | The document its editors work on, and a number that rises with every change | `PUT /api/admin/entrances/<name>/draft`, made against the revision the editor had |
| `published`, `published_revision` | The document its readers get, and the draft revision it was | `POST …/publish`, made against the draft revision the editor saw |
| `editors`, `publish_kept` | Who keeps it, and whether only `admin.entrances` publishes | `PUT …/editors`, by `admin.entrances` alone |

One document and not a table per item, so publishing is one write, order is the array's, and a reader never sees half of a change. What that costs is asking the database which entrances place a thing: with tens of entrances it is answered by reading them, as the manifest warning below does. A change made against a revision that has been saved since is refused (409), and two changes at once on PostgreSQL write one; the store reads and holds the row for the rest of the transaction (`EntranceTx.read`).

## The kinds of item

An item stores what it points at and the editor's line under it, and nothing of the thing itself. Its name is the source's, so a thing has one name wherever it stands. The line is the editor's; it is first filled with what the source declares about the thing.

Every item but a figure is drawn as the one service card ([D167](../decisions/D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md) item 7, `ServiceCard` in `packages/ui`), which "Mina verktyg" on Start and Alla verktyg draw too: the whole card one link or one press, its name a heading, the editor's line, and an arrow at the end. Two more fields of the item are the editor's, kept in the document as the line is: `owner`, who answers for the service ("HR-avdelningen", one line), and `state`, `new` or `coming`. The card says them under a rule, "Ägs av …" and a grey badge "Ny" or "Kommer snart". A card that is coming is drawn without a link and takes no focus. The server resolves it as any other item, so the audience rule stays the one gate, and nothing on the server knows whether a card was pressed. The change's audit row says both fields as they are now for each placement whose fields changed (`presentation`): the owner is the one text an audit row of an entrance holds.

| Kind | Stores | Resolves for a reader when | Opens as |
|---|---|---|---|
| `view` | A capability | It is a read with a view that opens without input ([D40](../decisions/D40-views-can-be-tools-in-the-menu-and-an-administrator-chooses-which.md)'s rule for the menu), which the reader may call. Named by its menu row's label, or its title | Its page, `/tools/<capability>` or the read's own page, with the entrance at the view shown as the way back |
| `figure` | A connector and an area | The reader has the area, its figure is declared and an administrator has not switched it off ([D54](../decisions/D54-figures-come-from-connectors-and-laget-draws-them.md)). Named by the area's title. At most four in a view, as on Hem | A tile; its value is read after the page's first answer |
| `assistant` | `<connector>:<ref>`, as the assistants profile names it | The source lists it for the reader when asked as them | A conversation with that assistant chosen ([D128](../decisions/D128-another-systems-assistant-is-talked-to-beside-the-conversation-and-the-box-only-goes-to-clew.md)) |
| `action` | A capability | It stands by itself and the reader may call it (`Registry.standaloneActions`) | The action dialog; its last button makes the work item ([where things open](../guides/where-things-open.md)) |
| `link` | An `http:` or `https:` address and its name | Always: a link has no source, so it is the one item that stores its own name | A new tab, as every link out |
| `page` | The key of a guidance page of the same document | The published document holds the page | `/entrances/<name>/<page>` |

An action stands by itself when its declaration passes `standaloneProblem` in [`packages/connectors/src/asks.ts`](../../packages/connectors/src/asks.ts): a propose or an execute that is about no person, unit or record, names no person in its input, answers no fact, reviews no rows, and whose required input its `asks` fill entirely, so the action dialog is all it needs. It is started through `POST /api/actions`, which asks the registry again, so nothing outside the rule is started. Clew's own search connector is skipped.

`entranceItemRef` gives what an item points at as one string (`view:<capability>`, `figure:<connector>/<area>`, `assistant:<connector>:<ref>`, `action:<capability>`, `link:<address>`, `page:<page key>`). Two items with the same reference point at the same thing; an offer is matched to an item by it, and the audit rows name placements by it. A tool, the seventh kind D165 names, comes with step 3 and is not in the contract.

## A reference is resolved when it is read

A reader's entrance is the published document resolved for them (`resolveReading` in [domain.ts](../../apps/server/src/modules/entrances/domain.ts)): the catalogue is asked what it answers for this person, only for the kinds the document holds, with the connectors' governance read once for the whole answer, and every item is matched against that answer. An item that resolves to nothing is left out, for whatever reason: the connector is disabled or the reader is outside its audience, the capability is switched off, renamed or gone, the area's figure is switched off, the assistant is removed or not shared with the reader. To the reader it reads as if it were never placed, as a hidden connector already does ([D23](../decisions/D23-connectors-are-managed-in-the-database.md)). A section with nothing left is left out, unless it holds an assistant, which is read after the first answer. Placing a thing gives nobody access to it: nothing in the module widens an audience or a scope.

What is not in memory is read after the first answer, so the page does not wait for it:

- **A figure's value**, `GET /api/entrances/<name>/figures/<key>`, one request per tile, reading that area alone, so a slow system costs one tile. A connector that did not answer gives the warning figure (`unavailable`); one that answered nothing gives null.
- **The assistants**, `GET /api/entrances/<name>/assistants`, asked of every source within the registry's four-second budget and kept for two minutes (`ASSISTANTS_KEPT_MS`) by the person, the version of their authority and their groups. An answer in which a source failed or ran out of time is used once and not kept.

The reader's page ([entrance.tsx](../../apps/web/src/pages/entrance.tsx)) draws once and stays put: the title, its line and "Vy" from the first answer; the sections all at once when the assistants have answered (the page waits six seconds at most); a row of figures once every figure in it has answered or five seconds have passed ("Svarar inte"). A later answer is used when the page is next drawn.

When a reference breaks, the editor is told and nothing is repaired:

- On the draft, each item carries its check for the editor reading it (`EntranceItemCheck`): whether it resolves for them, and `nobody` when it resolves for them and Clew would offer it to none of the draft's audience. The pages say "Visas inte för dig" and "Erbjuds ingen läsare".
- When a connector's service offers a manifest that differs from the approved one ([D144](../decisions/D144-a-connectors-manifest-goes-live-only-when-an-administrator-approves-it.md)), the offer carries `breaks`: every item of every entrance, draft and published, that points at something the offer takes away, each with the entrance, where it is placed, what it points at and why (`brokenPlacements`). The review dialog on Administration › Anslutna system says it above the changes. A narrower scope or role breaks nothing. Using the new manifest is still allowed.

## Views and audiences

Every audience in an entrance is a connector audience (`ConnectorAudienceSchema`): everyone, or any of roles, units and provisioned groups, tested by the one rule for audiences (`inAudience` in [`packages/connectors/src/index.ts`](../../packages/connectors/src/index.ts), D160). A unit admits everyone who belongs to it or leads it; a unit below it in the tree is another unit.

- **The entrance's audience** decides who may read it. Anyone outside it, an unpublished entrance and an address nobody made answer the same 404, "Okänd adress.", so an entrance cannot be probed.
- **A view's `opensFirstFor`** decides which view opens first for a reader (`opensFirst`): of the views whose audience names people, the first in order the reader is in; otherwise the first view for everyone; otherwise the first view. A view for a group is found before a view for everyone, wherever the editor put it. The page shows that view until the reader chooses another under "Vy", the page's own choice of every view, which names it in the address (`?view=`) and wins over "Visa som" ([D167](../decisions/D167-the-design-proposal-is-the-reference-for-clews-look-and-layout.md) item 6, product owner 2026-12-04); a view the reader does not have is dropped from the address.
- **"Visa som"** is one choice in the person menu, of an assignment the person holds, offered to a person with two or more ([D135](../decisions/D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)). For such a reader the answer carries `opensFirstAs`: for each of the session's own assignments, the view that opens first when the reader is taken as that assignment alone: its unit and the role there, with the reader's groups and none of their other units (`asAssignment`). While the address names no view the page shows the one for the chosen assignment, and another choice draws another view at once, from the answer it has. The choice is a display preference the browser keeps, as it keeps the appearance (`clew:view-as`, [view-as.ts](../../apps/web/src/view-as.ts)): a unit id and nothing else, which the server never reads, so nothing is written and nothing audited. Until the person chooses, and when the kept unit is no longer one of theirs, the choice is the unit Start's Läget is about (a unit they lead, the one they are employed on if they lead it), else the unit they act as. The narrowing decides which view opens and nothing else: every view holds what resolves for the reader's whole authority, and no list anywhere holds less for the choice. "Visa som" decides which view opens first; every view stays reachable under "Vy".
- **The editors** are an audience too, never everyone.

A draft may have no view; publishing needs at least one.

## Who may do what

| Who | May |
|---|---|
| A reader in the entrance's audience | Read the published entrance and its published guidance pages |
| Whoever holds `admin.entrances` | Everything below, on every entrance; make an entrance, take one in from a file, set its editors and whether publishing is kept, remove it |
| An editor of the entrance | Read and change its draft, see what they may place, export it, and publish it unless publishing is kept to `admin.entrances` |
| Anyone else | Nothing: the entrance answers 404 as an address nobody made |

`admin.entrances` is one of the closed list of grant capabilities in [`scim-group-key.ts`](../../packages/contracts/src/scim-group-key.ts) ([D85](../decisions/D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md)), "Administrera ingångar" on the page. Editors are named units, groups or roles, so a department keeps its entrance without being system administrators (D165 item 6); the server refuses editors who are everyone (a 400). An entrance made by `admin.entrances` is kept by nobody else until its editors are set.

**An editor is offered only what they may use themselves.** `offers` is the catalogue's answer for the editor as the person they are, so an entrance cannot be used to learn what exists. A change is checked placement by placement (`placedAnew`): every item with a new key, and every key that now points at something else, must resolve for the editor, an assistant asked of its source afresh, or the change is refused ("Du kan bara lägga till sådant som du själv får använda."). What another editor placed stays where it is whether this editor may use it or not, and cannot be placed again by them. A link and a page are the entrance's own and are not asked about. The price: a thing only another group may use is placed by someone of that group, or by an administrator in its audience.

**Keepers read the directory's units and groups.** `GET /api/admin/units` and `GET /api/admin/groups` answer `admin.connectors`, `admin.entrances` and an editor of at least one entrance, even one who holds no capability, so they can choose audiences and editors; nothing else of the administration is opened to such an editor. `GET /api/auth/session` says `keepsEntrance` of whoever holds `admin.entrances` or keeps at least one entrance, read from who keeps each (`EntranceStore.editors`) and never from a document, and the web then draws Administration with Ingångar for an editor who holds no capability.

## Ports and composition

The module imports no registry, no database and no other module. Its ports are in [ports.ts](../../apps/server/src/modules/entrances/ports.ts), and [composition/entrances.ts](../../apps/server/src/composition/entrances.ts) is the one place that binds them.

```mermaid
flowchart LR
  Routes["routes/entrances.ts<br/>routes/entrances-admin.ts"] --> Usecases["modules/entrances<br/>usecases.ts"]
  Usecases --> Store["store<br/>Postgres: entrance"]
  Usecases --> Catalogue["catalogue<br/>composition/entrance-catalogue.ts"]
  Usecases --> Reach["reach<br/>composition/entrance-reach.ts"]
  Usecases --> Directory["directory<br/>composition/entrance-contacts.ts"]
  Usecases --> Checks["checks<br/>adapters/checks.ts"]
  Catalogue --> Registry["Connector registry"]
  Reach --> Registry
  Reach --> People["People the directory pushed"]
  Directory --> People
```

| Port | What it answers | Bound to |
|---|---|---|
| `store` (`EntranceStore`) | The records, a reader's published document, the lists, and a transaction that writes a record and its audit row | `postgresEntranceStore`; `memoryEntranceStore` in the unit tests, both held to [the store's contract](../../tests/entrance-store-contract.ts) |
| `catalogue` (`EntranceCatalogue`) | What connected systems declare, for one person: views, figures, one figure's value, actions, assistants, and the audience rule | `registryCatalogue(registry)`, [entrance-catalogue.ts](../../apps/server/src/composition/entrance-catalogue.ts), with the registry's own checks, so an item resolves exactly where the thing would be offered anywhere else in Clew |
| `reach` (`EntranceReach`) | Of the people in an audience, how many there are and how many each thing would be offered to; or whether anyone is | `registryReach`, [entrance-reach.ts](../../apps/server/src/composition/entrance-reach.ts), over the people the directory has pushed, each built as their session would be and kept thirty seconds |
| `directory` (`EntranceDirectory`) | Who holds a contact block's role for one reader | `directoryContacts`, [entrance-contacts.ts](../../apps/server/src/composition/entrance-contacts.ts) |
| `names` | The names of the units and groups the audiences name | The directory's units and groups |
| `checks` (`EntranceChecks`) | Whether a value fits the document's contract, and a Markdown text's tree | `compiledChecks`, [adapters/checks.ts](../../apps/server/src/modules/entrances/adapters/checks.ts), pure computation |

Two other parts of the server reach the entrances without importing the module. The connectors' administration is handed `entrancePlacements` (`AdminDeps.placements`) for the manifest warning, after it has checked `admin.connectors`. The session's answer is handed the use case `keeps` (`entranceKeeping` in [session-entry-points.ts](../../apps/server/src/session-entry-points.ts)).

## What an editor is told

**"Erbjuds".** Every view, figure and action on the page that places things (its column "Erbjuds ingångens läsare") carries `offered: { count, of }`: `of` is how many enabled people the directory has pushed are in the draft's audience, and `count` how many of them Clew would offer the thing, by the checks that resolve an item for each of them as a reader (the connector's state and audience, the capability's switch and scope, an area's roles and its figure shown; `Registry.allowed`, `Registry.standaloneAction`, `Registry.areaFor`). It says who may be offered a thing, not who has access in the source, which answers only when asked as that person. An assistant says `source-decides`: only the source can tell, asked as each reader. The count is a sum, one pass over the people, and no answer, log line or audit row names whom it counted (D165 item 7).

**The floor.** A count, and `nobody` on the draft, is said only over an audience of at least five people (`ENTRANCE_REACH_FLOOR` in the module's domain), so an editor who sets the audience to a group of one learns nothing of what that person may use. Five is the builders' number; the product owner has not chosen it. Every change of an audience is in the audit row with its ids, so such probing can be read back; nothing stops two counts over audiences that differ by one person.

## Guidance pages

A guidance page is part of the entrance's document (`pages`), held as the draft and as the published one, so publishing a page is publishing its entrance. A page is a key, an address name inside the entrance, a title, a line and its entries in order: the parts that divide it and its blocks. A `page` item places it in a view, and a card on another page may lead to it; a page no view places is still published with the entrance, and is reached by such a card or by its address. A reader gets it from `GET /api/entrances/<name>/pages/<page>`, with its cards resolved, its contact people read, the entrance as the way back and every page of the entrance in the order the entrance places them. Outside the audience, before it is published and for a page nobody made, the answer is the entrance's 404.

**Parts.** A `part` is a heading of the second level and a short name of at most 24 characters for the page's own menu ("På den här sidan"). It is no block: everything after it until the next is the part's.

**The eleven kinds of block** are those the communication department's guide was found to need, page by page (D165 item 3). A figure, steps and a fold-out are options of a block, not kinds of their own.

| Kind | What it is | Drawn for the reader as |
|---|---|---|
| `text` | Markdown: paragraphs, lists, sub-headings, quotations, tables | Astryx's `Markdown` |
| `notice` | Something important to know (`info`), a tip or a warning, with a title and a text | Astryx's `Banner`, its tone said in words |
| `cards` | A group of cards, each written on the page (a title, a text, a figure drawn large) or leading to a view, an action, a link or another page; side by side, as numbered steps or as fold-outs | Cards, an ordered list or fold-outs; a card that leads somewhere is drawn as the entrance's card |
| `comparison` | Two titled columns, each with an optional mark, good or bad | Two cards, the mark an icon named in words |
| `checklist` | Groups under headings, each with points to tick | A checklist per group with a count and "Nollställ"; the ticks stay in the reader's browser |
| `chooser` | A question and two or more choices, each with what holds for it | A radio list or tabs |
| `questions` | A test with right answers, or answers with points, and outcomes | All questions at once, "Visa resultat" and "Börja om"; computed in the browser and sent nowhere |
| `copy` | A plain text to copy | A read-only field with "Kopiera" |
| `files` | Files to take | Refused in a draft: where a file or a picture is kept is not settled |
| `contact` | A contact person by role | The person who holds the role for this reader; left out where nobody does |
| `assistant` | An assistant with the page's knowledge | Refused in a draft: whether a page's text may be given to an assistant is not settled |

`files` and `assistant` are in the format and the published schema, and `ENTRANCE_BLOCKS_NOT_YET` refuses them in a draft, each with why. Both questions are in [open questions](../maintainers/open-questions.md); a reader is never served either kind.

**A card that leads somewhere** is stored as an entrance's item is, its key unique in the whole document, and resolved and checked as one: an editor places only what they may use themselves, placement by placement, and a card that resolves to nothing for a reader is left out, the block with it when none is left. A card may lead to a view, an action, a link or another page of the entrance; a figure and an assistant are not among them.

**The Markdown rule** (`ENTRANCE_MARKDOWN_RULE`) is CommonMark with GitHub Flavored Markdown's tables, strikethrough, autolinks and task lists, judged by the tree a text parses to, so a thing is judged however it was written. Refused: raw HTML, a picture, a heading of the first or second level (a part makes those), a task list (the checklist block is that), a tree deeper than 32 levels, and a link whose decoded address is anything but `https:` or `http:` with a host, `mailto:`, a path inside Clew that starts with one slash and is not under `/api/`, or a part of the same page. The server parses with `micromark` through `mdast-util-from-markdown`, behind `EntranceChecks.parse`, and bounds what a text may cost to parse before it parses it: counts of brackets, of emphasis runs and of underline lines, and how deep a line can nest. Most texts hold none of the characters that can make a refused thing and are not parsed at all; those that are hold at most 150 000 characters and 5 000 lines together in one document. The reader's page draws a text with Astryx's own parser and judges each link where it is drawn by the same allow-list (`markdownAddress` in [entrance-page.ts](../../apps/web/src/entrance-page.ts)); the two parsers are not the same parser. The exact rule and every number are in the [reference](../reference/entrances.md#what-a-text-may-hold).

**Questions with an outcome** are held to `ENTRANCE_QUESTIONS_RULES`, so every reader gets an answer: in a test, each question has exactly one right answer, the result is the number right and the outcome is the one whose range holds it; with points, the result is the sum, the first answer chosen in the questions' order that leads to an outcome of its own decides, and otherwise the range that holds the sum does. Ranges run the right way and share no result, every outcome is reached, and with points every sum the answers can give falls in a range unless an answer names an outcome. The browser computes the result by the same rule (`questionsResult`) and sends nothing.

**A contact person is a role, never a person** (D165 item 9), read from the directory when the page is read. `manager` is whoever leads the reader's own unit, or the nearest unit above it that someone other than the reader leads (`nearestLead`). `position` is the holder of a position the directory pushes (`position:<code>`, [D108](../decisions/D108-competence-is-an-owned-domain-one-holding-typed-against-a-catalogue.md) item 5) nearest the reader in the organisation's tree (`nearestHolder`). The reader is never their own contact. The person is read as the directory gives a colleague to the reader (name, title, unit, photo, e-mail, phone numbers), and linked to their page only when they have one. What every contact block of one page shares (the tree, who leads which unit, who holds a position) is read once for the page; a block whose person cannot be read is left out and said in the log, and the page stands.

**A checklist's ticks** stay in the reader's browser (`localStorage`), and nothing of them reaches the server.

## Validation and its cost

A document is checked once where it can change, by the module's checks:

1. The route reads the body within its bound (3 000 000 characters for a document, `ENTRANCE_BODY_MAX`) and checks the envelope only.
2. A save or an import validates the document once, with a validator Ajv compiles from `EntranceDocumentSchema` (`EntranceChecks.fits`); one that does not fit is "Ogiltig förfrågan.".
3. The document is trimmed (`normalizeDocument`: an optional text left empty is not kept) and held to the rules the schema cannot say (`documentProblem`): keys unique in the document and ids unique in a page, the figures per view and items and cards in all, every `page` item naming a page the document holds, no two pages at one address, required texts not empty, no block not usable yet, the questions' rules, the Markdown rule, and at most 2 000 000 characters of JSON. The first problem found is the 400's message, in Swedish, saying what to change.
4. A publish reads the draft as stored and checks it before it takes the lock, once per revision: a draft a later contract or rule no longer takes is refused, with "Utkastet kan inte publiceras som det är sparat. Spara det igen och publicera sedan."
5. A reader's read validates a published document once per revision, the first time `EntranceStore.published` returns it. Whether a document at a revision fits is remembered by entrance, revision and whether it is the draft or the published one, at most a thousand at a time (`DOCUMENTS_CHECKED_MAX`); every later read of that revision checks nothing. A published document that no longer fits is left out of the list and the pages alike, and said in the log once.

Every rule beyond the schema is listed in the published schema's description, generated from the contract (`ENTRANCE_DOCUMENT_RULES`), so the schema and the server cannot drift. What a save and a read cost, measured, is in [implementation status](../reference/status/entrances.md#guidance-pages-on-the-server). The reader's list of entrances reads only the name, line, audience and revision of each published document (`EntranceStore.listing`), and the administration's list only what its rows show (`EntranceStore.summaries`); neither reads a document.

## Audit rows

Every change is one transaction with its audit row ([D165](../decisions/D165-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md) item 4): `entrance.create`, `entrance.change`, `entrance.publish`, `entrance.editors` and `entrance.remove`, with the principal who acted as actor (`person:<id>`, or `operator:cli` for the development seed) and `entrance:<id>` as subject. A row names the entrance, the revision, the kinds touched, the reference of every placement added, removed or changed (once per placement, so a second placement of one thing is recorded), which parts of the entrance changed, and the pages added, removed and changed by key with the kinds of block touched. A change of an audience, the entrance's or a view's, is named with its ids (roles, unit ids, group external ids), so what an editor's counts were taken over can be read back. A row never carries a text, a title or a name, and a link is named by its origin alone, since the rest of an address an editor typed may carry anything. A change that changes nothing writes nothing. Once a change is written, a read for its answer that fails (the catalogue, the count or the names) leaves out what it would add and is logged, so the editor is never told to retry what was saved. The fields of each row are in the [reference](../reference/entrances.md#audit-rows).

## Export, import and the published schema

An entrance travels as its document (D165, answer 8), which is also how one municipality hands an entrance to another. `GET /api/admin/entrances/<name>/export` gives the draft as a file, `<name>.entrance.json`, to whoever keeps the entrance. `POST /api/admin/entrances` with `document` takes one in as a new entrance, by `admin.entrances` alone: held to every rule of a draft, under the name and address given, kept by nobody else yet, its audit row `entrance.create` with `imported: true`. Its references are kept as they are, and those that do not resolve in this installation are marked on the draft, as one placed by another editor is; the check that an editor places only what they may use is for an editor's own placements. Whether that should hold for an import is in [open questions](../maintainers/open-questions.md). The editors are the record's, not the document's, so they do not travel; an audience's unit and group ids do, and name nothing in another installation until they are changed.

The document is published as JSON Schema (draft 2020-12), [`docs/protocol/entrance-document.schema.json`](../protocol/entrance-document.schema.json), generated from the contract by `bun run docs:generate` (`entranceDocumentSchema`). It is what an export is and an import must be.

## The change signal and the session

The installation-wide counter `entrances` ([shared-content.ts](../../apps/server/src/shared-content.ts), [D46](../decisions/D46-browser-updates-use-committed-revisions.md)) is moved by a trigger on the `entrance` table when an entrance is made, published, given other editors or removed. A change of the draft alone moves nothing, since it draws nothing for a reader; an editor's page reads the draft when it is opened, and a stale change is refused by its revision. The counter reaches every person's browser, someone outside every audience included; it carries no name and no content. When it moves, the browser marks the entrances' reads stale and reads the session again, so a person made an editor, or no longer one, finds Administration › Ingångar there or gone (`keepsEntrance`, [entrance-keeper.ts](../../apps/web/src/entrance-keeper.ts)).

## The assistant beside an entrance

"Fråga AI" on an entrance or a guidance page is the page frame's ([D141](../decisions/D141-the-assistant-is-asked-beside-every-page-through-one-button-and-one-pane-of-the-page-frame.md)); its conversation is about the entrance whichever view is shown, or about the page. Every question asked there carries the page as what stands open (an `OpenThing` of kind `page`: `entrance:<name>` with the view shown, or `entrance-page:<name>/<page>`), and only which page: nothing the page shows is sent. The server reads it again on every turn, as the asker, through the entrances module (`shown` and `shownPage`, bound under `pages` in [composition/index.ts](../../apps/server/src/composition/index.ts)), and tells the model by name only:

- for an entrance, its name, the view shown, and every item of that view that resolves for the asker, in order, by its kind, its name, its system, the capability a view is read by or an action started by, and a link's address; never a figure's value, an editor's line or a section's heading, and no assistant;
- for a guidance page, its title and its entrance's name, and that its text is not given, since whether it may be is an open question.

An entrance or a page the asker may not read is told as nothing. The model's tools are still what the registry gives the person, entrance or not, and an action is started by the person from its card, never by the model.

## Where to look

| Question | Code | Test |
|---|---|---|
| What is the document, and what are its limits? | [entrances.ts](../../packages/contracts/src/entrances.ts) | [entrance-pages.test.ts](../../tests/unit/entrance-pages.test.ts) |
| Who may do what, and what does each change write? | [usecases.ts](../../apps/server/src/modules/entrances/usecases.ts) | [entrances.test.ts](../../tests/unit/entrances.test.ts), [entrances-checks.test.ts](../../tests/unit/entrances-checks.test.ts) |
| How is an item resolved, a document checked, a row summarised? | [domain.ts](../../apps/server/src/modules/entrances/domain.ts) | [entrance-pages.test.ts](../../tests/unit/entrance-pages.test.ts) |
| What does a route answer? | [entrances.ts](../../apps/server/src/routes/entrances.ts), [entrances-admin.ts](../../apps/server/src/routes/entrances-admin.ts) | [entrances-routes.test.ts](../../tests/unit/entrances-routes.test.ts), [entrance-pages-routes.test.ts](../../tests/unit/entrance-pages-routes.test.ts) |
| What does the registry answer for a reader, and how is "Erbjuds" counted? | [entrance-catalogue.ts](../../apps/server/src/composition/entrance-catalogue.ts), [entrance-reach.ts](../../apps/server/src/composition/entrance-reach.ts) | [entrance-catalogue.test.ts](../../tests/db/entrance-catalogue.test.ts), [entrance-reach.test.ts](../../tests/db/entrance-reach.test.ts) |
| Who is a contact person for a reader? | [entrance-contacts.ts](../../apps/server/src/composition/entrance-contacts.ts) | [entrance-contacts.test.ts](../../tests/db/entrance-contacts.test.ts) |
| How is it stored? | [adapters/](../../apps/server/src/modules/entrances/adapters/) | [the store's contract](../../tests/entrance-store-contract.ts), [two editors at once](../../tests/db/entrance-concurrency.test.ts) |
| What does a reader see? | [entrance.tsx](../../apps/web/src/pages/entrance.tsx), [entrance-page.tsx](../../apps/web/src/pages/entrance-page.tsx), [components/entrances/](../../apps/web/src/components/entrances/) | [entrance.spec.ts](../../tests/a11y/entrance.spec.ts), [entrance-page.spec.ts](../../tests/a11y/entrance-page.spec.ts) |
| What does an editor see? | [pages/admin/](../../apps/web/src/pages/admin/) (`entrance*.tsx`), [editor-workspace.tsx](../../packages/ui/src/components/editor-workspace.tsx) | [admin-entrances.spec.ts](../../tests/a11y/admin-entrances.spec.ts), [admin-entrance-page.spec.ts](../../tests/a11y/admin-entrance-page.spec.ts) |
| What does the development stack seed? | [entrance-seed.ts](../../scripts/entrance-seed.ts) | [entrance-seed.test.ts](../../tests/db/entrance-seed.test.ts) |

## What this does not do

Not built, and in no step yet: the files block and the assistant block, which wait for their questions; an entrance's own assistant; a choice of where an entrance shows; tools (step 3, when Eneo serves them, D164); and an assistant that changes a document, which the system design proposes as JSON Patch validated against the schema and published by a person. Search finds no entrance and no page. Nothing is undone and there is no history beyond the audit rows. What no step builds at all (an editor of a tool in Clew, a page outside an entrance, a kind of item or block D165 does not list) is in the [build plan](entrances-build-plan.md#what-no-step-builds).
