# Audience entrances: routes, document and limits

The HTTP routes of audience entrances, of a person's stars on their things and of the tools an entrance places, who may call each and what it answers, the format of an entrance's document with a complete example, every limit, and the audit rows. For a developer calling the routes, an operator reading the audit trail, and anyone writing or reading an exported entrance. What an entrance is and how it is built is [Audience entrances](../architecture/entrances.md); how a department keeps one is the [guide](../guides/keeping-an-entrance.md); what works in this checkout is in [implementation status](status/entrances.md). The decision is [D178](../decisions/D178-an-entrance-is-a-page-per-profession-that-its-department-keeps-from-closed-kinds-of-item-and-block.md).

Every shape named below is a TypeBox schema in [`packages/contracts/src/entrances.ts`](../../packages/contracts/src/entrances.ts) (`@clew/contracts/entrances`). Every limit is an exported constant there unless the table says otherwise; the numbers in this page were read from them.

## Routes for a reader

Mounted at `/api/entrances` behind the session guard ([routes/entrances.ts](../../apps/server/src/routes/entrances.ts)). Each calls one use case, which decides what the reader may see. `<name>` is the entrance's address name and `<page>` a guidance page's. Who may read an entrance is one rule (`mayRead` in [usecases.ts](../../apps/server/src/modules/entrances/usecases.ts)): whoever is in its audience, and whoever keeps it, its editors and `admin.entrances`. Who it is listed for is another (`listedFor`): its audience alone. Every published entrance is named, by its name and line, to everyone signed in on the overview ([D171](../decisions/D171-every-published-entrance-is-named-to-everyone-on-an-overview-and-opened-only-by-those-it-is-for.md)), while its other routes still answer someone who may not read it as an address nobody made. Below, "a reader" is whoever may read the entrance.

| Route | Answers | Who gets what |
|---|---|---|
| `GET /api/entrances` | `EntranceListing`: the published entrances listed for the person, those whose audience they are in, by name (sorted in Swedish), each with its address name and line; one the person only keeps is not listed | Anyone signed in; an empty list for a person in no entrance's audience |
| `GET /api/entrances/overview` | `EntranceOverview`: `entrances`, every published entrance whose document fits the contract, by name (sorted in Swedish, then by address name), each an `EntranceOverviewRow`: its published `name`, `line`?, `access` (`reads`: the person is in its audience; `keeps`: they keep it and are outside its audience; `none`: neither) and `slug`, given only when `access` is not `none`. Nothing else of an entrance the person may not read: no address, audience, editors or counts. And `makes`, whether the person holds `admin.entrances`. An entrance with nothing published is in no overview. One read of the published names, lines, audiences and editors; nothing is written | Anyone signed in ([D171](../decisions/D171-every-published-entrance-is-named-to-everyone-on-an-overview-and-opened-only-by-those-it-is-for.md)). It stands before `/api/entrances/<name>`, and `overview` is no entrance's address |
| `GET /api/entrances/<name>` | `EntranceReading`: every view of the published entrance with what in it resolves for the reader, and `opensFirst`, the view that opens first for them. Every item carries its reference, `ref` (`entranceItemRef`). Figures carry their names, not their values; assistants and tools are not in it, and a section that holds one is kept even when nothing else in it resolves. `keeps` is true when the reader may change the entrance's draft (one of its editors, or `admin.entrances`), and `starred` is the references of its things the reader has starred, in the order starred, which may name a thing not drawn for them now | A reader: in the entrance's audience, or keeping it |
| `GET /api/entrances/<name>/figures/<key>` | `EntranceFigureValue`: one placed figure's value for the reader, read from its system then, with the time Clew read it; `unavailable` when the system did not answer, `figure: null` when it answered none. The entrance is read as its published outline, without its guidance pages' blocks | A reader, for a key that is a figure the reader may be shown |
| `GET /api/entrances/<name>/assistants` | `EntranceAssistants`: the entrance's assistants the reader may ask, each with its `ref` and the view, section and order it is drawn at. Asked of the sources within four seconds and kept two minutes | A reader |
| `GET /api/entrances/<name>/tools` | `EntranceTools`: the entrance's tools the reader may run, each with its `ref`, the view, section and order it is drawn at, `id` (`<connector>:<ref>`), `connector`, `tool` (the ref), `name`, `description`?, `model`, `kept`, `source` and the editor's `line`?. Each placed tool is checked by its declaration as the reader ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md) item 2), all within four seconds, and the answer kept two minutes unless a source failed; a tool the source does not let the reader run is left out | A reader |
| `GET /api/entrances/<name>/pages/<page>` | `EntrancePageReading`: one published guidance page with its cards resolved and its contact people read for the reader, the entrance as the way back, and every page of the entrance in the order it places them | A reader |

An entrance the person may not read (outside its audience and not keeping it), one not yet published, a page the published document does not hold and a name nobody made all answer the same 404, `{ "error": "Okänd adress." }`, so a route never tells which.

An action card is started through the routes for actions that stand by themselves, `GET /api/actions`, `POST /api/actions`, `POST /api/actions/effect` and `POST /api/actions/decide` ([where things open](../guides/where-things-open.md)), which ask the registry again whether the reader may start it.

## Routes for a person's stars

Mounted at `/api/favourites` behind the session guard, which asks a `PUT` for the session's origin and its CSRF token ([routes/favourites.ts](../../apps/server/src/routes/favourites.ts); [D170](../decisions/D170-a-person-stars-single-things-of-entrances-and-they-stand-on-start.md)). A star is kept as the person, the entrance and the thing's `ref`, and nothing of the thing: everything is resolved for the person when it is read, so a star gives no access.

| Route | Body | Answers |
|---|---|---|
| `PUT /api/favourites` | `FavouriteInput`: `entrance`, the address name; `ref`, as the entrance's read gives it; `starred`, `true` to star and `false` to take the star away. At most `2 × ENTRANCE_ITEM_REF_MAX + 1000` characters | `FavouriteStarred`: `starred`, the person's stars in that entrance after the change, in the order starred |
| `GET /api/favourites` | | `FavouritesAnswer`: `items`, the person's starred things in the order starred, answered at once without asking a source. Each is a `FavouriteCard`: the card the entrance's read gives the thing (its `ref` included; an assistant or a tool with the view, section and order it is drawn at there), with `entrance`, the address name it was starred in, `entranceName`, the published entrance's name, and `position`, its place among all the person's stars, counted from 0 and not consecutive. A starred assistant or tool for which the module keeps no answer of the sources for the person is a `FavouritePending` in its place: `pending: true`, `position`, `entrance`, `entranceName`, `ref` and `kind` |
| `GET /api/favourites/sources` | | `FavouriteSourcesAnswer`: `items`, the person's starred assistants and tools asked of their sources as the entrance's own reads ask them (within their budgets, and kept two minutes unless a source failed, so the next `GET /api/favourites` has them), each a `FavouriteCard` at the `position` the first answer gave it. One the sources do not answer for the person is left out |

A star is added only to a thing that a view of the published entrance places and that resolves for the person now, as the entrance's read resolves it (an assistant or a tool by what is kept of the sources' answer for them, or asked afresh); anything else, an entrance the person may not read and an entrance removed while the star is added answer the 404 of an address nobody made. A star that is there already, and taking away one that is not, change nothing and answer the same. Taking a star away reads nothing of the entrance, which may be one the person no longer reads.

A star counts towards `FAVOURITES_MAX` (24) while its entrance is published, the person may read it (in its audience, or keeping it), the published document fits the contract and the thing is placed in its views; one that does not count is kept. A person holds at most `FAVOURITES_KEPT_MAX` (100) stars, counting or not. When a star is added, in its transaction: first every star of the person's whose thing is no longer placed in its entrance's published views is taken away (`reason: 'not-placed'`); then the stars that count are counted, and the star that would be the 25th to count is refused; then, when the person would hold more than 100, the oldest that do not count are taken away (`reason: 'not-readable'`). A star that does not resolve is left out of both reads and kept. Both reads read the person's stars, at most 100, and the published outlines of their entrances in one read, never a guidance page's blocks.

## Routes for whoever keeps an entrance

Mounted at `/api/admin/entrances` behind the administration's session guard, which asks a request that changes anything for the session's origin and its CSRF token ([routes/entrances-admin.ts](../../apps/server/src/routes/entrances-admin.ts)). "Keepers" are whoever holds `admin.entrances` and the entrance's editors.

| Route | Body | Answers | Who |
|---|---|---|---|
| `GET /api/admin/entrances` | | `EntranceAdminList`: a row per entrance the person keeps, without the documents (each with its draft's name, line, `audience` and views' names, its `editors`, `publishKept`, its state and what it holds), whether they may make one (`mayCreate`), and the names of the units and groups the rows name | Anyone signed in; empty for a person who keeps none |
| `POST /api/admin/entrances` | `EntranceCreateInput`: `slug`, never one of `ENTRANCE_SLUGS_RESERVED` (`new`, `overview`); `name`; optionally `audience`, who reads it (everyone signed in when left out and no document is given; with a document, given, it replaces the document's); optionally `editors`, who keeps it (roles, units or groups; left out or empty, nobody but `admin.entrances`); and optionally `document`, an exported entrance to take in. Without a document the entrance is made with one view, named as the entrance (cut to 40 characters), opened first for everyone and with no section. At most 3 000 000 characters | 201, `EntranceAdminView` | `admin.entrances`; anyone else is refused before the body is read |
| `GET /api/admin/entrances/<name>` | | `EntranceAdminView`: the entrance’s immutable `id`, the draft, its revision, the published revision, whether the person may publish (`mayPublish`) and manage (`mayManage`), each item's check for them (`items`) and the audiences' names | Keepers |
| `GET /api/admin/entrances/<name>/offers` | | `EntranceOffers`: every view, figure, action, assistant and tool the person may use and so place, each with `offered`, the count under "Erbjuds"; a tool also with `tool`, `model`, `kept` and `personal`, from the sources' listing for the person | Keepers |
| `GET /api/admin/entrances/<name>/export` | | The draft document as a download, `<name>.entrance.json` | Keepers |
| `PUT /api/admin/entrances/<name>/draft` | `EntranceChangeInput`: the entrance’s `id`, `revision`, the draft revision the change was made against, and the whole `document`; at most 3 000 000 characters. The browser sends it once for all the changes held on the entrance's pages (its workspace, its guidance pages' editors, the page that chooses cards for a page) when "Spara ändringar" is pressed on any of them | `EntranceAdminView` | Keepers |
| `POST /api/admin/entrances/<name>/publish` | `EntrancePublishInput`: the entrance’s `id` and its saved draft’s `revision` | `EntranceAdminView` | `admin.entrances`, and the editors unless publishing is kept |
| `PUT /api/admin/entrances/<name>/editors` | `EntranceEditorsInput`: `expected` holds the `id`, `editors` and `publishKept` read when the dialog opened. The top-level `editors` and `publishKept` are the new values. At most 3 000 000 characters | `EntranceAdminView` | `admin.entrances` |
| `DELETE /api/admin/entrances/<name>?id=<id>` | | 204 | `admin.entrances` |

Removal requires the immutable `id` of the entrance shown in the confirmation dialog. The server checks it under the same lock as the deletion, so a replacement at that address survives an earlier confirmation.

Two routes of the administration serve keepers as well: `GET /api/admin/units` and `GET /api/admin/groups` list the directory's units and provisioned groups for choosing audiences and editors, for `admin.connectors`, `admin.entrances` and an editor of at least one entrance. `GET /api/auth/session` says `keepsEntrance: true` of whoever holds `admin.entrances` or keeps at least one entrance; it decides only what the browser draws, and every route checks again.

`offered` is `{ "count": n, "of": m }` for a view, a figure or an action: of the `m` enabled people the directory has pushed who are in the draft's audience, Clew would offer the thing to `n`. It is left out when the audience holds fewer than five people (`ENTRANCE_REACH_FLOOR`). An assistant and a tool always say `"source-decides"`. An item's check is `{ "resolves": boolean, "name"?, "source"?, "nobody"? }`; `name` and `source` come with an item that resolves for the person, and with a view, a figure or an action that does not when its connector is switched on, the person is in its audience and its manifest still has the capability or the area; `nobody: true` marks a view, a figure or an action that resolves for the person reading and that Clew would offer to none of the draft's audience, under the same floor.

## Status codes and messages

An error's body is `{ "error": "<Swedish message>" }`, a 403 also with `"code": "denied"`. The messages a page shows as they are:

| Code | Message | When |
|---|---|---|
| 404 | Okänd adress. | Reader: unknown, unpublished, not the person's to read (outside the audience and not keeping it), or a key or page the entrance does not have. Administration: an entrance the person does not keep, or nobody made. A star: a thing the published entrance's views do not place or that does not resolve for the person, or an entrance they may not read |
| 409 | Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen. | The draft revision changed or a new entrance now occupies the address |
| 409 | Inställningarna har ändrats. Stäng dialogen och öppna den igen för att läsa de aktuella inställningarna. | The entrance or its editor settings changed after the administrator opened the dialog |
| 409 | En annan ingång finns nu på adressen. Ingen ingång togs bort. | Removal after the address was reused |
| 403 | Du saknar behörighet för åtgärden. | Making, removing or setting the editors of an entrance without `admin.entrances` |
| 403 | Den här ingången publiceras av en administratör. | An editor publishing an entrance whose publishing is kept |
| 400 | Ogiltig förfrågan. | A body that is not JSON, not the route's envelope, a document that does not fit `EntranceDocumentSchema`, or a removal without exactly one nonempty `id` |
| 400 | För stor förfrågan. | A body over the route's bound |
| 400 | Du kan bara lägga till sådant som du själv får använda. | A change that places something the person may not use themselves |
| 400 | Välj vilka som får ändra ingången bland roller, enheter och grupper. | Editors set to everyone |
| 400 | Ingången behöver minst en vy för att kunna publiceras. | Publishing a draft with no view |
| 400 | … Utkastet kan inte publiceras som det är sparat. Spara det igen och publicera sedan. | Publishing a stored draft that no longer fits the contract or its rules, after what is wrong where that can be said |
| 400 | Adressen används redan av en annan ingång. | Making an entrance at an address that is taken |
| 400 | Den adressen används av Clew. Välj en annan adress för ingången. | Making an entrance at `new`, where the page that makes one stands, or at `overview`, where the overview's route stands |
| 400 | Ge ingången ett namn. | Making an entrance, or saving a draft, with an empty name |
| 400 | Du kan ha högst 24 saker i Mina verktyg. Ta bort en stjärna innan du lägger till en ny. | A star that would be the 25th to count |

A document that fits the schema and breaks a rule beyond it is refused with the first problem found, in a sentence that says what to change: "Två delar av ingången har samma nyckel.", "En vy kan visa högst 4 siffror.", "Ett kort leder till en sida som inte finns i ingången.", "En text får inte innehålla HTML.", and so on. Every such message is in `documentProblem` and the functions under it in [domain.ts](../../apps/server/src/modules/entrances/domain.ts). An unexpected failure is a 503, "Något gick fel. Försök igen.".

## The document

`EntranceDocumentSchema` is what the draft and the published entrance each are, what an export is and what an import must be. It is published as JSON Schema (draft 2020-12), [`docs/protocol/entrance-document.schema.json`](../protocol/entrance-document.schema.json), `$id` `https://clew.dev/entrances/1/entrance-document.schema.json`, generated from the contract by `bun run docs:generate`. Its description lists every rule the server holds a document to beyond the schema (`ENTRANCE_DOCUMENT_RULES`). Every object is closed (`additionalProperties: false`), and text a person reads is Swedish.

| Part | Fields |
|---|---|
| The document | `name`; `line`?; `audience`, who may read it; `views`, at most six, in order; `pages`?, the guidance pages, in no order of their own |
| A view | `key`; `name`, as "Visa som" shows it; `opensFirstFor`, an audience; `sections`, in order |
| A section | `key`; `heading`; `line`?; `items`, in order |
| An item | `kind` and `key`, the editor's `line`?, and what it points at: `view` and `action` a `capability`; `figure` a `connector` and an `area`; `assistant` and `tool` an `id`, `<connector>:<ref>`; `link` an `address` (`http://` or `https://`) and its `name`; `page` the `page` key of a guidance page of the document. A card of a page leads to a `view`, an `action`, a `link` or a `page`, never a tool |
| A guidance page | `key`; `slug`, its address name; `title`; `line`?; `blocks`, its entries in order |
| An entry | `kind` and `id`, and the fields of its kind: a `part` (`heading`, `short`) or one of the eleven kinds of block below |
| An audience | `{ "mode": "all" }`, or `{ "mode": "selected", "roles"?, "units"?, "groups"? }`, roles `manager` and `employee`, units by id and groups by external id |

A `key` is unique in the whole document, across views, sections, items, pages and the items of cards; an `id` is unique within its page. Both are 1 to 40 characters of `a`–`z`, digits and hyphens, not starting with a hyphen, chosen by the page that writes the document and never shown. An address name is 1 to 60 characters of lower-case letters and digits in words joined by single hyphens.

| Block `kind` | Fields |
|---|---|
| `text` | `text`, Markdown |
| `notice` | `tone`: `info`, `tip` or `warning`; `title`; `text`?, Markdown |
| `cards` | `layout`?: `grid` (the default), `steps` or `folds`; `cards`, 1 to 24, each written (`id`, `title`, `text`?, Markdown, `figure`?) or leading somewhere (`id`, `item`, an item of kind `view`, `action`, `link` or `page`) |
| `comparison` | `columns`, exactly two, each `title`, `mark`?: `good` or `bad`, and `text`, Markdown |
| `checklist` | `groups`, each `id`, `title` and `items`, each `id`, `label` and `description`? |
| `chooser` | `question`; `as`?: `list` (the default) or `tabs`; `options`, 2 or more, each `id`, `label`, `title`? and `text`, Markdown |
| `questions` | `title`?; `scoring`: `correct` or `points`; `questions`, each `id`, `text` and `answers` (2 to 8, each `id`, `label`, `correct`?, `points`?, `outcome`?, `explanation`?, Markdown); `outcomes`, each `id`, `title`, `text`?, Markdown, `min`? and `max`? |
| `copy` | `title`?; `text`, plain text |
| `files` | `files`, each `id`, `name`, `description`? and `file`. Refused in a draft |
| `contact` | `role`: `{ "kind": "manager" }` or `{ "kind": "position", "code": "<code>" }`; `line`? |
| `assistant` | `assistant`, `<connector>:<ref>`; `line`?. Refused in a draft |

Questions are scored by `ENTRANCE_QUESTIONS_RULES`:

- `correct`: each question has exactly one right answer and no answer gives points or leads to an outcome; the result is the number right, and the outcome is the one whose range holds it. Every outcome has a range some number right falls in, and no two ranges share a number.
- `points`: each answer gives its points (0 when it gives none) and the result is their sum. The first answer chosen, in the questions' order, that leads to an outcome of its own decides the outcome; otherwise the range that holds the sum does. Every outcome is reached, by a range some sum falls in or by an answer; no two ranges share a sum; and every sum the answers can give, when no chosen answer leads to an outcome of its own, falls in a range.

### An example

A complete document: the entrance "Chef" for managers, one view with a figure, a view of a connected system, an action, a card to its guidance page and a link, and the page with a text, a part, a notice, a checklist and the reader's manager as contact person. The references are the development stack's fixtures; in another installation those that do not resolve are kept and not drawn.

```json
{
  "name": "Chef",
  "line": "Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.",
  "audience": { "mode": "selected", "roles": ["manager"] },
  "views": [
    {
      "key": "chef",
      "name": "Chef",
      "opensFirstFor": { "mode": "all" },
      "sections": [
        {
          "key": "din-enhet",
          "heading": "Din enhet",
          "line": "Nyckeltalen för det du leder.",
          "items": [
            { "kind": "figure", "key": "sjukfranvaro", "connector": "qlik", "area": "sick-leave" }
          ]
        },
        {
          "key": "verktyg",
          "heading": "Verktyg",
          "items": [
            {
              "kind": "view",
              "key": "ledighet",
              "capability": "hr.leaveRequests",
              "line": "Ansökningar som väntar på ditt beslut."
            },
            { "kind": "action", "key": "rapportera", "capability": "incidents.report" },
            {
              "kind": "page",
              "key": "rehab-kort",
              "page": "rehab",
              "line": "Från första sjukdagen till återgång i arbete."
            },
            {
              "kind": "link",
              "key": "chefsstod",
              "address": "https://intranat.example.se/chef",
              "name": "Chefsstöd på intranätet"
            }
          ]
        }
      ]
    }
  ],
  "pages": [
    {
      "key": "rehab",
      "slug": "rehabilitering",
      "title": "Rehabilitering steg för steg",
      "blocks": [
        {
          "kind": "text",
          "id": "inledning",
          "text": "När någon i ditt team blir sjuk ansvarar du för att **rehabiliteringen** kommer i gång. Kommunens egen rutin gäller före det som står här."
        },
        { "kind": "part", "id": "sjukperioden", "heading": "Under sjukperioden", "short": "Sjukperioden" },
        {
          "kind": "notice",
          "id": "plan",
          "tone": "warning",
          "title": "Planen för återgång har en tidsgräns",
          "text": "Väntas frånvaron bli minst 60 dagar ska planen vara klar senast dag 30."
        },
        {
          "kind": "checklist",
          "id": "att-gora",
          "groups": [
            {
              "id": "forsta-veckan",
              "title": "Första veckan",
              "items": [
                { "id": "registrera", "label": "Frånvaron är registrerad" },
                { "id": "kontakt", "label": "Du har hört av dig och frågat hur det går" }
              ]
            }
          ]
        },
        {
          "kind": "contact",
          "id": "din-chef",
          "role": { "kind": "manager" },
          "line": "Din närmaste chef, om ett ärende blir svårt."
        }
      ]
    }
  ]
}
```

This document was checked in the development container against the code it describes: it fits the contract by the server's compiled validator (`compiledChecks().fits`), breaks none of the rules beyond it (`documentProblem`, its text parsed by the server's Markdown parser) and can be published (`publishProblem`); it is valid against the published JSON Schema by Ajv's 2020-12 validator; and, through the use cases on the memory store with a catalogue that answers for the three references, it was taken in by `create` as an import, published, read by a manager with every item resolved, refused to an employee as an address nobody made, and its page read with its five entries.

What an item points at is written as one string by `entranceItemRef`: `view:<capability>`, `figure:<connector>/<area>`, `assistant:<connector>:<ref>`, `tool:<connector>:<ref>`, `action:<capability>`, `link:<address>` and `page:<page key>`, at most `ENTRANCE_ITEM_REF_MAX` characters. The offers and every card of a reader's read carry it as `ref`, the audit rows name placements by it, and a star is kept by it.

## What a text may hold

Text marked Markdown above is held to `ENTRANCE_MARKDOWN_RULE` when a draft is saved, taken in or published:

> Markdown is CommonMark with GitHub Flavored Markdown's tables, strikethrough, autolinks and task lists (not its footnotes, which the page does not draw), judged by the tree it parses to. Not kept: raw HTML of any kind; a picture, inline or by reference; a heading of the first or second level (a part of the page makes those); a task list (a checklist block does that); and a link, autolink or link reference definition whose address, as decoded, is anything but https: or http: with a host, mailto:, a path inside Clew that starts with a single slash and is not under /api/, or #part on the same page. An address with a backslash, white space or a control character is refused wherever it is. A text's tree is at most 32 levels deep, and a text holds at most 200 of [ and of ], at most 400 runs of *, _ and ~ that touch a character other than white space, and at most 20 lines of nothing but = or nothing but -.

And to `ENTRANCE_MARKDOWN_PARSED_RULE`, which bounds how much of one document the server parses:

> A text is parsed only when it holds any of <, [, #, \\, *, _, ~, a control character other than a line break or a tab, or xmpp:, a line of nothing but list or quotation marks and spaces with = or - among them, or a line nested deeper than 13 quotations and list items; the texts of one document that are parsed hold at most 150000 characters and 5000 lines together, each | counting as one more line, and the others are not counted.

A link to a part, `#<id>`, leads to the part with that `id` on the same page; the reader's page draws it only when the page has that part. Each refusal has its own Swedish message, from "En text får inte innehålla HTML." to the one for the parsed total.

## Limits

| Constant | Value | What it bounds |
|---|---|---|
| `ENTRANCE_SLUG_MAX` | 60 | An entrance's or a guidance page's address name, in characters |
| `ENTRANCE_NAME_MAX` | 80 | The entrance's name |
| `ENTRANCE_LINE_MAX` | 200 | A line under a name, a heading or a title, and a contact person's line |
| `ENTRANCE_VIEW_NAME_MAX` | 40 | A view's name |
| `ENTRANCE_HEADING_MAX` | 120 | A section's heading and a part's heading |
| `ENTRANCE_LINK_NAME_MAX` | 120 | A link's name |
| `ENTRANCE_ADDRESS_MAX` | 2000 | A link's address |
| `ENTRANCE_VIEWS_MAX` | 6 | Views in an entrance |
| `ENTRANCE_SECTIONS_MAX` | 20 | Sections in one view |
| `ENTRANCE_SECTION_ITEMS_MAX` | 40 | Items in one section |
| `ENTRANCE_ITEMS_MAX` | 200 | Items in the views, every view counted |
| `ENTRANCE_VIEW_FIGURES_MAX` | 4 | Figures in one view |
| `ENTRANCE_PAGES_MAX` | 40 | Guidance pages in one entrance |
| `ENTRANCE_PAGE_BLOCKS_MAX` | 80 | Entries of one page, its parts and blocks |
| `ENTRANCE_PAGE_REFERENCES_MAX` | 200 | Cards that lead somewhere, every page counted |
| `ENTRANCE_PAGE_TITLE_MAX` | 120 | A page's title |
| `ENTRANCE_PART_SHORT_MAX` | 24 | A part's short name in the page's menu |
| `ENTRANCE_TEXT_MAX` | 12000 | The Markdown of a text block |
| `ENTRANCE_BLOCK_TEXT_MAX` | 4000 | The Markdown of any other block's text: a notice's, a card's, a column's, a choice's, an explanation's, an outcome's |
| `ENTRANCE_BLOCK_TITLE_MAX` | 200 | A title or a label inside a block |
| `ENTRANCE_COPY_MAX` | 4000 | A text to copy |
| `ENTRANCE_CARDS_MAX` | 24 | Cards in one group |
| `ENTRANCE_CARD_FIGURE_MAX` | 24 | A card's figure, such as "70 %" |
| `ENTRANCE_CHECKLIST_GROUPS_MAX` | 12 | Groups in a checklist |
| `ENTRANCE_CHECKLIST_ITEMS_MAX` | 40 | Points in one group of a checklist |
| `ENTRANCE_CHOICES_MAX` | 20 | Choices of a chooser, which has at least two |
| `ENTRANCE_QUESTIONS_MAX` | 30 | Questions in one block |
| `ENTRANCE_ANSWERS_MAX` | 8 | Answers to one question, which has at least two |
| `ENTRANCE_OUTCOMES_MAX` | 10 | Outcomes of one block |
| `ENTRANCE_ANSWER_POINTS_MAX` | 100 | Points one answer gives or takes, so an outcome's `min` and `max` lie within 3000 either way |
| `ENTRANCE_FILES_MAX` | 40 | Files in a files block, which no draft may hold yet |
| `ENTRANCE_DOCUMENT_MAX` | 2000000 | The whole document, in characters of its JSON as kept |
| `ENTRANCE_BODY_MAX` | 3000000 | The request body for creation, draft changes or editor settings, in characters |
| `ENTRANCE_MARKDOWN_DEPTH_MAX` | 32 | Levels of a text's tree |
| `ENTRANCE_MARKDOWN_BRACKETS_MAX` | 200 | Each of `[` and `]` in one text |
| `ENTRANCE_MARKDOWN_EMPHASES_MAX` | 400 | Runs of `*`, `_` and `~` in one text that touch a character other than white space |
| `ENTRANCE_MARKDOWN_UNDERLINES_MAX` | 20 | Lines of nothing but `=` or `-` in one text |
| `ENTRANCE_MARKDOWN_UNPARSED_DEPTH_MAX` | 13 | How deep a line may nest in a text that is left unparsed |
| `ENTRANCE_MARKDOWN_PARSED_MAX` | 150000 | Characters of the parsed texts of one document, together |
| `ENTRANCE_MARKDOWN_PARSED_LINES_MAX` | 5000 | Lines of the parsed texts of one document, together, each `\|` counting as one more |
| `ENTRANCE_ITEM_REF_MAX` | 2005 | An item's reference, a link's being `link:` and its address |
| `ENTRANCE_SLUGS_RESERVED` | `new`, `overview` | Addresses no entrance may have, since Clew's own pages and routes stand there: `/admin/entrances/new` and `/api/entrances/overview` |
| `FAVOURITES_MAX` | 24 | A person's stars that count, every entrance counted |
| `FAVOURITES_KEPT_MAX` | 100 | A person's stars kept, counting or not |

The schema also bounds a column's title (80 characters), a checklist point's line, a question and a file's line (500 each), a position's code (200), a capability name (3 to 120), a connector id (1 to 60) and an area (1 to 80). Bounds outside the contract:

| Where | Value | What it bounds |
|---|---|---|
| `ENTRANCE_REACH_FLOOR`, [domain.ts](../../apps/server/src/modules/entrances/domain.ts) | 5 | The fewest people an audience must hold for `offered` and `nobody` to be said |
| `ASSISTANTS_KEPT_MS`, [usecases.ts](../../apps/server/src/modules/entrances/usecases.ts) | 120000 ms | How long a reader's assistants are kept, for at most 2000 readers at once |
| `TOOLS_KEPT_MS`, [usecases.ts](../../apps/server/src/modules/entrances/usecases.ts) | 120000 ms | How long whether a reader may run each placed tool is kept, for at most 2000 readers at once |
| `TOOL_DESCRIBE_MS`, [connectors/tools.ts](../../apps/server/src/connectors/tools.ts) | 4000 ms | The budget within which every placed tool's declaration is asked for a reader |
| `DOCUMENTS_CHECKED_MAX`, [usecases.ts](../../apps/server/src/modules/entrances/usecases.ts) | 1000 | Documents whose check is remembered by entrance and revision |
| `PEOPLE_KEPT_MS`, [composition/entrances.ts](../../apps/server/src/composition/entrances.ts) | 30000 ms | How long the directory's people are kept for the count |
| The publish route | 4000 characters | The body of `POST …/publish` |
| The registry | 4000 ms | The budget within which every source is asked for its assistants |
| `ENTRANCE_FIGURE_BOUND_MS`, `ENTRANCE_ASSISTANTS_BOUND_MS`, [queries.ts](../../apps/web/src/queries.ts) | 5000 ms, 6000 ms | How long the reader's page waits for a figure, and for the assistants, before it draws without them |

## Audit rows

Every change is one transaction with its audit rows, written by the use case ([usecases.ts](../../apps/server/src/modules/entrances/usecases.ts)). The actor is the principal who acted; the subject is `entrance:<id>`, and for an erasure `person:<id>`. A change that changes nothing writes no row. A row never carries a text, a title or a name; a link is named by its origin alone.

| Action | Written when | `details` |
|---|---|---|
| `entrance.create` | An entrance is made, or taken in from a file | `slug`; `revision`, 1; for one taken in, `imported: true`; and what a change's row names, from nothing to the new draft (for one made without a file, its first view) |
| `entrance.change` | The draft is replaced | `revision`, the new draft revision, and the summary below of the old draft and the new |
| `entrance.publish` | The draft is published | `revision`, the draft revision published; `from`, the revision published before, or null; and the summary of what was published before and the draft |
| `entrance.editors` | The editors or `publishKept` change, and when an entrance is made with editors chosen, in the same transaction as its `entrance.create` | `revision`; `from` and `to`, each `{ editors, publishKept }`; on a new entrance `from` is nobody, `{ editors: { mode: 'selected' }, publishKept: false }` |
| `entrance.remove` | The entrance is removed, and every star on it with it | `slug`; `revision`; `publishedRevision`; `kinds`, the kinds of item its draft's views held |
| `favourite.add` | A person stars a thing | `kind`, the kind of thing starred |
| `favourite.remove` | A person takes a star away, or Clew takes one away when the person adds a star | `kind`, the kind of thing, or null when the reference names none; `reason` when Clew took it away: `not-placed` (its thing has left the published views) or `not-readable` (it did not count, and was among the oldest such when the person would have held more than 100) |
| `entrances.person_erased` | An operator erases a person's stars (`scripts/entrances-erase.ts`, actor `operator:cli`), about `person:<id>` | `stars`, how many were removed, also 0 |

The summary (`changeSummary` in [domain.ts](../../apps/server/src/modules/entrances/domain.ts)) holds:

- `kinds`: the kinds of item touched.
- `added` and `removed`: the reference of every placement whose key is new or gone, or that now points at something else, once per placement, in the views and on the cards of pages.
- `changed`: the references of placements that stayed and moved or got another line.
- `parts`: which of `name`, `line`, `audience`, `views` and `sections` changed.
- `audience` and `opensFirstFor` (by view key), as they are now, when they changed: roles, unit ids and group external ids.
- `pages` (`added`, `removed`, `changed`, by key) and `blocks`, the kinds of entry added, removed, changed or moved, when a page changed.

The row of a change that added a link to a section and changed a notice on the page `rehab`, as the use case wrote it:

```json
{
  "action": "entrance.change",
  "subject": "entrance:e1",
  "details": {
    "revision": 2,
    "kinds": ["link"],
    "added": ["link:https://intranat.example.se"],
    "removed": [],
    "changed": [],
    "parts": [],
    "pages": { "added": [], "removed": [], "changed": ["rehab"] },
    "blocks": ["notice"]
  }
}
```

The link's address was `https://intranat.example.se/rehab/rutin?v=2`; the row keeps its origin. A tool is named `tool:<connector>:<ref>`.

## Routes for a tool

A tool an entrance places opens on the tool's page, which reads and runs it through Clew's own routes under `/api/tools` ([routes/tools.ts](../../apps/server/src/routes/tools.ts), over the module `apps/server/src/modules/tools/`), as the signed-in person and behind the session guard, which asks a `POST` for the session's origin and its CSRF token. They serve any tool the person may run, placed on an entrance or not. Every shape is a TypeBox schema in [`packages/contracts/src/tools-api.ts`](../../packages/contracts/src/tools-api.ts) (`@clew/contracts/tools-api`), over the profile's own in `@clew/contracts/tools` ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)). `<connector>` is the connector's id, `<tool>` the tool's `ref` and `<run>` the run's, both the source's own.

| Route | Body | Answers |
|---|---|---|
| `GET /api/tools` | | `ToolsListing`: `tools`, every tool the person may run now across connectors (`ListedTool`), and `complete`, false when a source failed or did not answer within four seconds |
| `GET /api/tools/<connector>/<tool>` | | `ToolPage`: `declaration`, the tool's form as the person may run it, read now, and `source`, its system's name |
| `POST /api/tools/<connector>/<tool>/runs` | `ToolRunInput`: `version`, the declaration's the form was drawn from; `values`, the answers by field name; `operationId`, a UUID the browser makes for the press and sends again with a retry of it; at most 4 MiB (`TOOL_RUN_BODY_MAX`) | 200 `ToolRunStarted`: `run` and `state`, `running`, `done` with the `result`, or `failed` with its `code`. 400 `ToolRunRefused`: `error` and the `fields` it is about, each with a Swedish line, at most `TOOL_REFUSAL_FIELDS_MAX`, 37: every field and slot of the largest form and the names it does not have, as one. 409 `ToolRunChanged`: `error`, `changed: true` and the `declaration` as it is now |
| `GET /api/tools/<connector>/runs/<run>` | | `ToolRunStateAnswer`: `state`, and `code` when it failed. Ask at most every two seconds and for at most ten minutes from the start |
| `GET /api/tools/<connector>/<tool>/runs/<run>/result?version=…` | | The run's `ToolResult`: `{ text }` (Markdown), `{ value }` or a DocumentBundle whose `ref` is the run, checked against the declaration as it is now. `version` (`ToolResultQuery`, optional) is the version of the form the run was started from: a result that no longer fits a declaration of another version is the 409 `ToolRunChanged` of a start |
| `GET /api/tools/<connector>/<tool>/runs/<run>/documents/<document>?revision=…&documentRevision=…` | | The document's bytes, with its media type, `Content-Disposition: attachment` with its file name (well formed, without a control character, a quote or a slash, cut at 200 characters as code points), `X-Content-Type-Options: nosniff`, `Cache-Control: private, no-store` and `Content-Security-Policy: default-src 'none'; sandbox`, as the document route serves a document ([D79](../decisions/D79-semantic-views-and-versioned-document-review.md)). The revisions are the result's and the document's; the document is held to the media types the declaration as it is now names |
| `POST /api/tools/<connector>/runs/<run>/release` | | 204. Asked again, or of a run erased already, still 204. The browser sends it for a tool that is not `kept`, when a text or a value has reached the person, and for documents when they leave the result or start the tool again (D179 item 9) |

A start reads the declaration again first. When its version is not the form's, nothing is sent and the answer is 409. The answers are checked against it, and values that do not fit are 400 with a line at each field, nothing sent. Then the start goes to the source with the operation id, so a repeated press gives the same run; a source's refusal of the values is 400 with the fields it names. Only a person's press starts a run: none of these routes is a tool of Clew's model, and the registry refuses a model's call to any of its tools entry points.

| Code | Message | When |
|---|---|---|
| 404 | Okänd adress. | A tool, a run or a connector the person may not reach, or that nobody made: a connector that gives them no tools, a tool the source answers `not-found` or `denied`, another person's run, a run erased, and a document of a tool that answers none |
| 400 | Formuläret behöver rättas. | A start's values refused, by Clew or by the source, with `fields` |
| 400 | Ogiltig förfrågan. | A body that is not JSON or not a `ToolRunInput`, a document's query without its revisions, and a refusal without fields (then in the source's words where it gave some) |
| 400 | För stor förfrågan. | A start's body over 4 MiB |
| 400 | Underlaget har ändrats. Öppna dokumentet igen. | A document asked for at revisions the result no longer has |
| 409 | Verktyget har ändrats sedan formuläret öppnades. Formuläret har lästs in på nytt. | A start of a form drawn from another version of the tool |
| 503 | `<system>` svarar inte just nu. | The source failed, did not answer, or answered out of the profile's shape |

Every answer carries `Cache-Control: no-store`. Nothing of a run is kept in Clew (D179 item 9): no value, file name or result is written to the database, a cache, a log line or a trace. A failure is logged by its route's template and a request's span records the path alone, never a body or a query. A start writes two rows, each in a transaction of its own ([modules/tools/usecases.ts](../../apps/server/src/modules/tools/usecases.ts)): `tool.sent` in the registry's last step before anything leaves Clew (`beforeDispatch`), once per person, tool and operation id, and nothing is sent when it cannot be written; and `tool.ended` after the source answered, once per way the start ended. When `tool.ended` cannot be written the person still gets what Clew has for them and the log says so without a value. Clew's own refusals before anything is sent, and the reads and the release, write none.

| Action | Subject | `details` |
|---|---|---|
| `tool.sent` | `tool:<connector>:<ref>` | `connector`; `tool`, the ref; `version`; `operation`, the press's operation id |
| `tool.ended` | `tool:<connector>:<ref>` | What `tool.sent` holds, and `outcome`, the run's state (`running`, `done`, `failed`), or `refused`, `changed`, `not-found`, `unavailable` or `error`; `run`, when the source or the registry's error named one; `code`, the protocol's code of a failed run or of a refusal; `fields`, how many fields a refusal named; `ms`, how long the source took |
