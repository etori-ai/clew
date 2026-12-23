# Connector protocol reference

This page describes the protocol implemented in this checkout. The version and field reference are [generated from source](../generated/README.md); the complete language-neutral contract is [connector-protocol.schema.json](../protocol/connector-protocol.schema.json), and the routes on both sides are [connector-protocol.openapi.json](../protocol/connector-protocol.openapi.json). Protocol 1 is current and the only number accepted (see [Contract changes](#contract-changes)). Implement the shapes under `$defs`; the bundle itself has no root request shape to validate against.

## Served by the instance

A running Clew serves the protocol it speaks under `/api/protocol`, public, without a session, generated from the same code that validates manifests ([D60](../decisions/D60-the-instance-serves-its-connector-protocol.md)). Build against the instance you will register with, not against this checkout.

| Route | What it answers |
|---|---|
| `GET /api/protocol` | A page that draws the OpenAPI document (Scalar, served from the image; nothing is fetched outside the installation). It sends a content security policy of its own, as strict as the web app's ([D145](../decisions/D145-the-web-app-is-served-under-a-content-security-policy-and-keeps-its-cookies-to-its-own-host.md)): no inline script, so the viewer starts from `/api/protocol/viewer.js`. The address with a trailing slash leads to it (308, cached for five minutes). |
| `GET /api/protocol/third-party-notices.txt`, `GET /api/protocol/LICENSE.txt` | What the page's script passes on and Clew's own licence, served beside it as every browser build of Clew writes them beside its files ([D146](../decisions/D146-clew-is-licensed-under-the-agpl-as-eneo-is.md) item 3): Scalar and every package its script bundles, each at the version the script holds (Scalar builds it from its own lockfile, so the script's source map is read for it), then the runtime dependencies they carry, each with its licence and licence text. |
| `GET /protocol/manifest` | The manifest field by field: what each field does, type, presence, constraints, an example and the rules between fields, with three recipes. Drawn by the web app from `GET /api/protocol/manifest-reference.json`; committed as [manifest-reference.md](../generated/manifest-reference.md). |
| `GET /api/protocol/openapi.json` | The OpenAPI 3.1 document: the routes a connector serves (tag Connector) and the routes Clew serves (tag Clew), with `components.schemas` equal to the bundle's `$defs` and `x-clew-protocol` naming the versions this instance loads. |
| `GET /api/protocol/connector-protocol.schema.json` | The JSON Schema bundle. |
| `POST /api/protocol/manifest?id=<id>` | A dry run: a manifest document in, a `ManifestPreview` out with every problem the loader would refuse it for, each placed in `issues` (its path in the document, its manifest reference entry, the rule it breaks), else what Clew would make of it (who may call what, what the model is offered, which views could be menu rows, what the conformance check would exercise and, for a capability about an entity or a record, its `places`, `audience`, `openedFrom` and sample rows). No service, registration or sign-in needed. |
| `GET /protocol/preview` | The manifest preview ([D97](../decisions/D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md)): paste a manifest or choose its file, and the web app posts it to the dry run and draws the answer, with the row mark, the section and the menu drawn by Clew's own components from sample rows. The samples come from the declaration; no connector is called. |

```sh
curl -s -X POST "http://localhost:3020/api/protocol/manifest?id=phonebook" -H 'content-type: application/json' --data @docs/generated/phonebook.manifest.json
```

In the development stack the Vite proxy forwards `/api` to the BFF, so `http://localhost:3020/api/protocol` is the address on the host.

## HTTP routes

Paths are relative to the registered connector base URL. Bodies and responses are JSON.

| Route | Request definition | Response definition | Required |
|---|---|---|---|
| `GET /clew/manifest` | No body | `ConnectorManifest` | Always; no user assertion required. Keep credentials and source data out of the manifest. |
| `POST /clew/capabilities/{name}` | `CallRequest` (`actor`, `input`) | `CallResponse` (`output` or `error`) | For declared capabilities; `{name}` is the full capability name. |
| `POST /clew/installation/{name}` | `InstallationCallRequest` (`input` only) | `CallResponse` | For a read declared under `installation` ([D119](../decisions/D119-the-installation-reads-as-itself-through-a-read-no-person-can-reach.md)): Clew reads as the installation, with no person behind the call. See [Reads the installation makes](#reads-the-installation-makes). |
| `POST /clew/settings` | `SettingsRequest` (`revision`, `values`) | `SettingsResponse` (`revision`, `state`, `problems`) | When the manifest declares `settings` ([D167](../decisions/D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md)): Clew hands over what an administrator filled in, as the installation. See [Settings an administrator fills in](#settings-an-administrator-fills-in). |
| `POST /clew/scan` | `ScanRequest` | `ScanResponse` (`drafts`, optional `observation`) | When `scan: true`. |
| `POST /clew/figure` | `FigureRequest` (`actor`, `area`) | `FigureResponse` (`figure` or null) | For an area declaring `figure: true`. |
| `POST /clew/tools/run` | `ToolRunStartRequest` (`actor`, `run`: `tool`, `version`, `values`, optional `files`), with `X-Clew-Operation-Id` | `ToolRunAnswer` (`run`, `state`, the `result` when it ended within the wait, a `code` when it failed), or `ToolRefusal` | When the manifest declares `tools` ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)): a person's start of a tool, repeat-safe on the operation id. See [The tools profile](#the-tools-profile). |
| `POST /clew/tools/run/state` | `ToolRunRequest` (`actor`, `run`) | `ToolRunState` (`state`, a `code` when failed) | With `tools`. Only to the person who started the run; anyone else `not-found`. |
| `POST /clew/tools/run/release` | `ToolRunRequest` | 204 | With `tools`. A run that is not kept is erased. |
| `POST /clew/tools/files` | The file's bytes; the assertion's `file` claim names the tool, the slot, the name and the media type | `ToolFileAnswer` (`file`: `ref`, `size`, `sha256`) | With `tools`. At most 25 MiB, a 60-second limit. |
| `POST /clew/workbench/put` | The item's bytes; the assertion's `material` claim names the space, the kind, the name and the media type | `WorkbenchPutAnswer` (`item`: `ref`, `kind`, `name`, `size`, `sha256`, `rows`, `columns`, optional `sheets`, `expires`) | When the manifest declares `workbench` ([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 5). At most 20 MiB, a 60-second limit. |
| `POST /clew/workbench/release` | `WorkbenchRelease` (`space`, optional `item`) | 204 | With `workbench`. One item, or the whole space, is erased now; one that is gone already is no error. |
| `POST /clew/capabilities/<header capability>` | `CallRequest` | `CallResponse` whose `output` is a `SiteHeaderOutput` (`site`, `items` with their `children`, optional `logo`; a place or page may say `purpose: "toolbox"`, the intranet's page of tools, which Hem links to under Verktygslådan) | When the manifest declares `header: { capability }` ([D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)): the read that gives Clew its shared header for the acting person. A read without input. Only the connector an administrator chose to hold the header answers, and only for a person in its audience, an audience of a provisioned group included; Clew keeps the last good header per person, authorization version and groups, so a changed membership is a new read. A holder that answers `denied` for the person, with HTTP 403, takes their places away at that answer: Clew serves its default and asks again a minute later, and the conformance check takes it as the holder's answer for that role. A holder that fails, answers 401 (it rejected Clew's key or assertion, whatever code it gives), is late or answers out of shape keeps its last good header in place for up to an hour and is asked again a minute later; the person gets the default when it never answered, and a header the person may no longer have is dropped at the next read. |

Every POST requires both `Authorization: Bearer <Clew assertion>` and `X-Clew-Connector-Key: <transport key>`. Trust the actor from the verified assertion, not the body, and check that the assertion was issued for this route, this body, this capability and this operation (its `path`, `body`, `capability` and `operationId` claims, D117) and is taken once (its `jti`). The actor is `id`, `name`, `unitId`, `unitLabel`, `role`, `userName` when the person was provisioned with one: the directory user name your system knows them by, and the key a read about a person is asked with, `leads` for a manager ([D149](../decisions/D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)): the units they lead, each `{ unitId, unitLabel }`, at most 50, on every request and to every connector, empty for a manager who leads no unit, which is someone people report to; `role` says only that the person is a manager and `unitId` where they are employed, so a capability that answers for a manager's unit answers for the units in `leads` and never pairs `role` with `unitId`, `units` for a manager ([D117](../decisions/D117-a-manager-follows-up-the-units-below-and-a-source-is-told-them.md)): the units they follow up, the ones they lead and those of the managers who report to them, never one they are only placed on, each `{ unitId, unitLabel }`, at most 200, set on every read about a person or a unit and every view they open; a read about a unit answers for each unit in `units` and refuses every other, and an actor without `units` has the units in `leads` and no other, never `unitId` because the role is manager, and `assignments` for a person whose units say more than `unitId` and `role` do ([D135](../decisions/D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)): each `{ unitId, unitLabel, role }`, one to 50, every unit they belong to or lead with `manager` where they lead it, `unitId` among them, on every request, and only to a connector whose manifest sets `assignments: true`; answer for each unit with its role. An actor without `assignments` says nothing of what the person leads: a connector that did not ask never gets the list, so the units a person leads are read from `leads` alone. The assertion's `actor` claim and the body's `actor` carry these nine fields at most and nothing else (a callback grant carries neither `leads` nor `assignments`), on every POST: a capability call, `/clew/documents`, `/clew/figure` and `/clew/scan`. The person's groups, capabilities, organisation and session never leave Clew, so a connector built from the schema may refuse a property it does not know. An administrator's audience for the connector ([D23](../decisions/D23-connectors-are-managed-in-the-database.md)) may name roles, units or provisioned groups. Clew checks it inside Clew before anything is posted, a group against the groups the person is in at that moment, and never sends the groups. See [authorization](../guides/authorization.md) for exact claims, callbacks and optional delegated tokens.

Clew validates capability input and output against the declaration. Your connector also validates inputs and enforces source access. The [remote transport](../../packages/connectors/src/remote.ts) defaults to a five-second manifest fetch and a ten-second POST timeout. It follows no redirect, so every request goes to the registered address only, and reads at most `MAX_MANIFEST_BYTES` (500 kB) of a manifest and `MAX_ANSWER_BYTES` (4 MiB) of any other JSON answer, stopping there ([protocol.ts](../../packages/connectors/src/protocol.ts)). A manifest declares at most `MAX_CAPABILITIES` (200) capabilities. A manifest address that answers with a redirect is refused once, by name, so the administrator registers the address the connector answers on itself. A timeout, a redirect, an answer over its limit, a malformed response or a server failure is unavailable to a caller; for a source write it does not establish whether the effect happened. Follow [actions and receipts](../guides/actions-and-receipts.md).

## Manifest semantics

The [manifest field reference](../generated/manifest-reference.md) covers every field with its rules; the [generated field table and complete examples](../generated/README.md) are the short form. The rules are enforced by [parseManifest](../../packages/connectors/src/remote.ts), [view validation](../../packages/connectors/src/views.ts) and the [registry](../../packages/connectors/src/index.ts):

- The id matches the registration. Every capability is prefixed by that id.
- Remote kinds are `passthrough` or `derived`; `core` is internal to Clew.
- An `execute` cannot be offered to the model. It is not invokable through generic capability REST routes or connector callbacks.
- An area's standing capabilities must exist. A view belongs to a read and opens a read of its own connector.
- Operator governance and the capability scope both have to allow the call. Missing governance denies access.
- Scan actions belong to the scanning connector and declare the actual capability kind. An undo belongs to the same connector and is an execute.
- A capability that declares `about` follows the rules in the next section.
- `asks` and `effect` follow the rules in [What a write asks, and what it says it will do](#what-a-write-asks-and-what-it-says-it-will-do).
- `undo`, on an `execute` only, declares that its write can always be taken back: `{ capability, minutes }`, the execute of the same manifest that undoes it and for how long. See [An execute that declares its undo](#an-execute-that-declares-its-undo).

JSON Schema validation alone does not prove these relationships or source authorization. Use the conformance checker and targeted behavioral tests.

## Reads the installation makes

Some reads have no person behind them: Clew reads them as the installation itself, on a schedule
([D119](../decisions/D119-the-installation-reads-as-itself-through-a-read-no-person-can-reach.md)). A manifest declares
them apart from its capabilities, under `installation`, as `{ name, title, description, input, output }`: a read is
implied, so is `model: false`, and there is no scope, view or `about`, since nobody is asked about and nobody looks.
Clew reads only the profiles it knows this way; today one, the holdings profile:

| Profile | Takes | Answers |
|---|---|---|
| `<id>.holdings` ([D108](../decisions/D108-competence-is-an-owned-domain-one-holding-typed-against-a-catalogue.md) item 9) | `HoldingsInput`: `{}` for the first page, `{ cursor }` with the `next` of the page before | `HoldingsOutput`: `rows`, each `{ key, holdings: [{ id, type, label, kind, issuedOn, expiresOn? }], partial? }` with `key` the value of your match field for the account; `next`, absent on the last page; `withdrawalsReported` |

An installation read is not a capability. Clew's registry keeps it apart, so no page, card, tool, job or other
connector's callback can name it, and a person who tries, an administrator included, is refused as for a name nobody
declared. Clew posts it to `/clew/installation/{name}` with `{ "input": … }` and nothing else, and an assertion that is
the installation's own: subject `clew:installation`, `caller: "installation"`, no `actor`, no `callback`, bound to the
body and the name as every assertion is. Answer it to that assertion only; answer a person's assertion there with 401,
and never accept the installation's assertion on `/clew/capabilities/{name}`. The [verifier](../../connectors/hello/verification.mjs)
does both: `verify(token, key, request)` is the person, `verify.installation(token, key, request)` the installation.

```json
{ "input": { "cursor": "27:25" } }
```

```json
{ "output": { "rows": [{ "key": "anna", "holdings": [{ "id": "course:2:user:6", "type": "clew-dev:brandskydd", "label": "Brandskydd, grundutbildning", "kind": "course", "issuedOn": "2026-10-03" }] }],
              "next": "52:50", "withdrawalsReported": false } }
```

A page carries at most 100 rows and a row at most 500 holdings. An account that holds nothing is a row without
holdings; an account the page does not answer for has no row. Say `withdrawalsReported: false` when your system leaves
things out without saying so: Clew then never reads a missing holding as revoked. Answer a cursor you no longer know as
`invalid`: Clew starts again from the first page. Keep a page well inside Clew's ten seconds. The loader refuses a
name that is not one of the profiles, and a declaration whose
input takes anything but an optional string `cursor` or whose output is not the profile's (no field it lacks, bounds no
wider). Clew checks every answer against the declaration and the profile; of a refusal it keeps the error's `code` and
says it in its own words, never your `message`. The conformance check reads the first two pages as Clew does, reports
counts only, and fails a connector that answers a person's assertion on the route. The verifier in the template binds
an assertion to the route exactly: the request's path must be `/clew/capabilities/<name>` or
`/clew/installation/<name>` from its start, so a connector served under a path prefix passes the verifier the request
with the prefix taken off. Example:
[connectors/moodle](../../connectors/moodle/README.md#the-installations-read-of-every-holding).

## Settings an administrator fills in

A connector may leave where its source system is, and the key to it, for an administrator to give on Administration ›
Anslutna system instead of in its deployment ([D167](../decisions/D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md)). It declares them in the manifest:

```json
"settings": [
  { "key": "source.url", "kind": "url", "label": "Källans adress", "required": true },
  { "key": "source.key", "kind": "secret", "label": "Källans nyckel", "required": true, "belongsTo": "source.url" }
]
```

- **Kinds** are `text`, `url` and `secret`, at most twenty settings. `label` and `description` are read by the
  administrator. A `secret` is sealed in Clew's database and never shown again; one that names a `url` setting in
  `belongsTo` is forgotten when that address moves to another host, as every secret is when the connector's own
  address does.
- **The hand-over.** `POST /clew/settings` carries `{ "revision": "…", "values": { "<key>": "<value>" } }` under the
  transport key and an assertion whose caller is the installation (`sub` is `clew:installation`, no capability, bound
  to this path and body). Verify it with `verifier.settings(token, key, request)` of the sample
  [verification.mjs](../../connectors/hello/verification.mjs); a person's assertion must be refused with 401. Answer
  `{ "revision", "state": "applied" | "refused", "problems": [{ "key"?, "message" }] }`: on `refused` the problems say
  why, per setting where they can, in the installation's language; on `applied` they are warnings about what you
  could not check (a source that did not answer). Never put a value in a message. Keep the values in memory only.
- **Asking for them.** Every other call from Clew to a connector that declares settings names the revision it holds in
  `X-Clew-Settings-Revision`. When you hold another revision, or none (you have just started), check the transport key
  and answer **428** without reading the assertion. Clew then hands the values over and sends the call once more,
  signed anew. A set you refused is not handed over again because you asked until a minute has passed; an
  administrator's save or check hands over at once. Nothing is handed over while a required setting has no value.
- **What is never a setting.** Clew's address, the transport secret, your identity provider's issuer and keys and
  anything else that decides whom you trust stay in your deployment. Do not declare a setting your environment
  already gives.

The conformance check hands the values over before it checks anything else; from a terminal, give them with
`--settings <file.json>` (an object of strings by key). Without every required value it reports "Inställningar saknas"
and checks nothing further. A wrapper that does all of the above around a connector's handler is
[connectors/servicedesk/settings.mjs](../../connectors/servicedesk/settings.mjs).

## Reads and actions about an entity

A capability may say what its rows are **about** ([D97](../decisions/D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md)): `about: { entity }` on a read, `about: { entity, param }` on a propose or execute. The entity kinds are `person`, keyed on the provisioned SCIM `userName` and compared without regard to case and in its composed form (NFC), and `unit`, keyed on the unit id and compared exactly. The user name is only the key on the wire: Clew keeps its own records about a person by the person's id, which never changes and is never given to anyone else, and a read or an action about a person is never asked with that id ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)). Only the talks profile keys a person on that id, for a person provisioned without a user name ([related profiles](#related-profiles)). The source says what, never where. Clew places it from the declaration:

| Declaration | Where Clew shows it |
|---|---|
| A propose or execute about the kind | The entity's menu, run after a human decision |
| A read about the kind | A section on the opened entity |
| The same read | A lens under "Visa" on the entity's list, when an administrator offers it; one field of it as a column on "Alla", when an administrator chooses it |
| A field of that read's view with a `warn` or `alert` tone | A mark on the entity's row, for a lens an administrator offers |

The loader refuses, with the field named ([validation.ts](../../packages/connectors/src/validation.ts)):

- A read about an entity that does not take `{ keys }`: an object input whose required `keys` is an array of strings with `maxItems` at most 200. A read declares no `param`.
- A read about an entity without a `table` or `list` view, or whose rows (`rows`, or the view's `rows`) are not an array whose items require a string `key`.
- A read about an entity with `model: true`. It is never a model tool.
- An action whose `param` is not a string property of its input, or whose input requires anything besides `param` that it does not ask for (`asks`). The menu starts it with the key and the person's answers.
- `about` together with `follows`, on a profile read (`<id>.search`, `<id>.fetch`, `<id>.errands`, `<id>.requests`, `<id>.talks`, `<id>.commitments`, `<id>.news`), on a capability with `kinds`, or on the header's read.
- `about.page` in a remote manifest. A page inside Clew where the person writes about the entity is named only by Clew's own core connectors.

A read about an entity is called with a batch of keys and answers one row per key it knows:

```json
{ "actor": { "id": "…", "name": "…", "unitId": "…", "unitLabel": "…", "role": "manager", "userName": "hillevi",
             "leads": [{ "unitId": "…", "unitLabel": "…" }] },
  "input": { "keys": ["johan", "maria", "okand"] } }
```

```json
{ "output": { "rows": [{ "key": "johan", "state": "Bokat", "at": "2026-11-12T08:00:00+01:00", "overdue": 0 }] } }
```

Each row carries `key` as it was asked. Clew matches a row to the key it asked as it compares keys: a person's without regard to case and in NFC, a unit's exactly. A key you do not know, and a key outside the acting person's scope in your system, is answered as no row, never as an error: a missing row stands for both "none" and "not allowed". Beside `rows` the output may hold `heading` and `note`, two strings your output schema declares, which Clew draws over a lens. Clew sends only keys of entities the person may be asked about under the relations the capability admits, at most 200 in one call, and keeps nothing; it drops a row for a key it did not ask and a second row for a key. What Clew does around the call is in [Entities](../architecture/entities.md#how-a-source-is-asked).

**Who may be asked about** ([D117](../decisions/D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)). `person: { param?, admits? }` on a capability says which relations of the caller to a person it answers: `self`, `managed` (a direct report under D99: placed without a manager's role on a unit the caller manages, or reporting to it from below; a co-manager only when their line runs to a unit above that the caller leads, never the caller's own manager), `colleague` (any other active person of the organisation); omitted, `["self", "managed"]`. On a capability about a person the key is in `keys` or `about.param`; any other capability names in `param` the input that takes one person's key. `unit: { admits? }` on a capability about a unit: `manages` (the caller holds a manager's role on it) and `member` (placed on it otherwise); omitted, `["manages"]`. Clew resolves every key before the call, on every path into the registry: a key in `keys` outside `admits` is left out, a call whose single key is outside it, or not a string, is refused as an unknown capability is (`not-found` on a callback), and a key that stays is written as Clew's directory spells it. The request body then carries `about` (`CallAbout`), each key sent and its relation:

```json
{ "actor": { "…": "…" }, "input": { "keys": ["johan", "maria"] },
  "about": { "entity": "person", "relations": { "johan": "managed", "maria": "managed" } } }
```

The assertion is bound to that body: its `body` claim is the SHA-256 of the exact bytes (base64url), its `path` claim the route the body was posted to and, on `/clew/capabilities/{name}`, its `capability` claim is that name. Verify them before you trust `input` or `about`; the [verifier](../../connectors/hello/verification.mjs) does when it is handed the request. A `<id>.commitments` read's `person`, a property a row of a read about a person fills from its `key` and an execute's effect read name a person whether declared or not, with `self` and `managed` (an effect read: what its execute admits) unless `person.admits` says otherwise. The loader refuses `person.param` on a capability about a person, `person` without `param` on any other, `person` on a capability about a unit and `unit` on any other, and any input that names a person or a unit, declared or not, that is not a plain string property of the input schema.

An action about an entity is started from the entity's menu with `{ "<param>": "<key>" }` and, for a propose that asks, the person's answers. For a person the key is the user name they hold at that moment. A propose answers a `ThreadDraft`, which becomes the person's card; an execute is not called until the person decides, in the action dialog where its asks are answered and its `effect` read says what it will do, before any card exists; the card is made with the decision and holds its outcome ([D126](../decisions/D126-one-page-per-thing-one-astryx-template-per-page-type.md) item 7). Until then the card keeps Clew's id for the person the action is about, not the name. The decision puts the user name that person holds then in the approved input; if they no longer have one, nothing is approved. Just before the write is sent, Clew checks that the name still belongs to the same person. After a rename or a reuse nothing is sent, and the execution settles with the reason `subject-changed`. It is `failed` when no send had been recorded before, and the one who decided decides again, on the user name the person holds then. It is `unknown` when a send had already been recorded and reading it back found nothing: it is not sent again, and the outcome is checked in your system. Refuse a key outside the person's scope as any call is refused, with a Swedish message.

Rows may also name an entity without being about one, so the name links to the person or unit in Clew: `subject: { entity, key }` on a scan's card row (`ThreadItem`) or a draft's row, `subject` on a `SearchHit` (hits from several sources with the same subject become one), and `view.subject: { entity, key }` on a `table`, `list` or `detail` view, where `key` names the record property that holds the entity's key. A person named this way is resolved when the row arrives, among the people of the reading person's organisation, active or deactivated, to whoever holds that user name then, and Clew keeps that person's id. A card's rows are resolved again each time your scan sends them, and a change in Clew's directory alone is not a change of the work ([scan observations](#scan-observations)). A name nobody there holds, or one that two people there hold in spellings that compare alike, names nobody: the row keeps its text and links nowhere. A unit is named by its id, as sent.

A `table` or `list` view whose rows name entities (`subject`) and that opens without input may also say that its rows are a read about those entities, asked for everyone: `view.byKey` names the read of the same connector about that kind of entity (`about`, with a `table` or `list` view) that answers the same rows asked by key ([D127](../decisions/D127-a-read-can-say-its-rows-are-a-read-about-people-asked-for-everyone.md)). Where an administrator offers that read as a lens, whatever opens yours without input (a figure's `opens`, a standing read, an answer's "Visa allt") opens the lens's tab of the list instead, and a name there the person's page at that tab; read with an input, or without the lens offered, your read keeps its own page, and it stays what the model is offered. The loader refuses `byKey` without `subject`, on a read that requires input, and naming anything but such a read. Declare it only when the two answer the same rows: the HR fixture's `hr.absenceOverview` names `hr.person`, which counts the same six months.

A user name is not a lasting key. The provisioner can rename a person, and an organisation may give a leaver's name to someone else later. Clew keeps its own records by the person's id, so a rename or a reuse moves nothing Clew has kept ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)). Rows your source sends under the old name after a rename name nobody, or the new holder once the name is given to someone else; only rows and actions that arrive after a reuse reach the new holder. Your source is always asked with the name the person holds now, so answer for whoever holds it now. If your system keys people on the user name, move a person's records to the new name when they are renamed, and move a leaver's records off the name before it is given to someone else, as the provisioner moves the name off the leaver's row in Clew ([writing a provisioner](../guides/writing-a-provisioner.md)). Whether the actor should also carry a lasting key, such as the SCIM `externalId`, is an [open question](../maintainers/open-questions.md#waiting-for-the-product-owner).

Three view additions serve these places, and any view may use them: the `tones` key `*` gives the tone of any other present value, so "2 försenade" can warn while an absent value stays neutral; `beside: true` draws a field in the same cell or line as the field before it, never on the first field; `compact: true` marks the one field that is the row in one value, drawn in a column or a one-line summary and left out where the whole row is drawn. At most one field of a view is `compact`.

The [conformance check](../../packages/connectors/src/check.ts) asks every read about an entity with an unknown key and with the same keys asked by the check's own people on a unit no installation has, sent past Clew's rule and without `about`, and expects no row and no error. With `--keys` and `--as` it also asks a batch of real keys signed as a person who may see them, through the installation's own rule (without `--as` it vouches for no key), and checks one row per key, each carrying a key it was asked with. It lists what each capability that names a person admits and warns when one declares nothing. `--as` signs that person's identity as Clew signs it, so your service and the system behind it record the reads as the person's own. It therefore requires `--id`, the id the service was registered under in that installation, never one of Clew's own connectors, checks the service only at the address it was registered at, and writes one audit row (`connector.checked_as`, actor `operator:cli`, about `person:<id>`, counts only) before the first signed request. Use a test installation or a test account, never a real colleague. The check hands Clew's registry its own two people in the fullest shape production uses, a whole signed-in context with a provisioned group, so a request body that carried more than the published actor would fail the check. See [Create a connector](../guides/creating-a-connector.md#8-say-what-your-rows-are-about) for a worked example and [testing and deployment](../guides/testing-and-deployment.md#live-conformance) for the refusals.

## Actions about a record

A `propose` or `execute` may instead be about one record of one of your own reads ([D137](../decisions/D137-an-action-says-which-record-it-is-about-and-the-assistant-fills-in-the-actions-of-what-stands-open.md)): `about: { record, params }`. `record` names a `read` of the same manifest whose view draws one record (`record`, `detail`, `text` or `document`); `params` maps the action's input properties to that read's input properties, as a view's `open.params` maps a row's properties to a read's. A record is that read and the input it was made with, as the record's page holds it in its address; your source makes up no key for it.

```json
{ "name": "servicedesk.comment", "kind": "execute", "title": "Lägg till en kommentar", "model": false,
  "about": { "record": "servicedesk.request", "params": { "ref": "ref" } },
  "asks": [{ "kind": "long-text", "property": "text", "label": "Kommentar", "required": true }],
  "effect": "servicedesk.commentEffect" }
```

Clew shows the action under the title of the record's page, for a person who may call it (its scope, the connector's audience, the capability switched on) and who can make the record's read with that input: Clew makes the read as the person before it lists the action and again before it starts it, so a record your source does not answer them has no actions. A list's rows get no menu; a row's name opens the record. Clew fills each property `params` maps from the page's input, never from the person (an answer for one is refused), asks the rest, and runs the action as an action about a person runs: a propose is called as the person and its `ThreadDraft` becomes their work item; an execute is called only after the person's decision, which goes through the execution ledger with your write safety and its audit row, and its `effect` read says beforehand what it will write. It is never offered to the model as a tool, whatever `model` says: the assistant may fill in what the action asks for the record that stands open beside it (`clew.draftAction`), and it never names the record and never sends it. Check on your side, as for any call, that the person may act on the record the input names.

The loader refuses the record form on a `read`; a `record` that is not a read of the manifest, whose view answers rows or that has no view; an empty `params`; a key of `params` that is not a property of the action's input, or a value that is not a property of the read's input; an action whose input requires anything but what `params` fills and what it asks; and an ask for a property `params` fills. The [manifest preview](#served-by-the-instance) gives such an action the place `record`, with who would see it there, a `record` start and the filler `record` for each mapped property, and the [conformance check](../../packages/connectors/src/check.ts) says on which record's page it stands for its two people and that it is not offered to the model. The service-desk fixture's `servicedesk.comment` is the worked example ([connectors/servicedesk](../../connectors/servicedesk/README.md)).

## What a write asks, and what it says it will do

A write passes one path from every place it starts ([D112](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item 10). Two optional capability fields decide which steps it draws; Clew draws them, the connector never sends a form.

`asks`, on a `propose` or an `execute`, lists what the person fills in, each naming one property of the capability's own input:

| `kind` | Takes | Clew draws and checks |
|---|---|---|
| `meeting` | a `string` property (format `date-time` when it declares one), with `durationMinutes` | Three free times of that length from the person's own calendar, "Annan tid" and the chosen day; the start as an ISO 8601 instant, not yet passed |
| `text`, `long-text` | a `string` property without `enum` or `format` | A field or a text area; trimmed |
| `date` | a `string` property (format `date` when it declares one) | A day as `YYYY-MM-DD` that exists |
| `choice` | a property with an `enum`, every value named once in `options` with a Swedish label | One of the values |

Each ask has a Swedish `label` and says whether it is `required`; a property the input requires is a required ask, and an optional ask left empty is not sent. The person meets only the asks the action does not already fill: the action's own `input` on a work item, the selected rows (`refs`), the review's evidence (`reviews`), the entity's key (`about.param`) and what the record fills (`about.params`) are never asked. A work item's propose or execute must leave nothing its input requires to nobody, or the scan's draft is refused.

`effect`, on an `execute`, names a `read` of the same connector whose input schema is the execute's own and which declares `model: false`. Before anything is written, Clew posts it as the person with exactly the input the execute would get, and expects an `EffectOutput`:

```json
{ "output": { "rows": [{ "label": "Omtankesamtalet registreras", "detail": "På medarbetaren, torsdag 19 november kl. 13:15, rum 12" }],
              "undoMinutes": 10 } }
```

Each row says one thing the write will do; a row's `source` names another system it is written in, when there is one. `undoMinutes` lets the dialog say how long the person can undo. Answer as the write would check (refuse an employee outside the person's scope), but write nothing. Without an `effect`, the dialog names your `source` and shows the capability's `description`.

When the person presses the last button, Clew merges the answers into the input, validates it against your input schema and approves it as every decision is approved: the answers are in the approved intent and the audit row, and your execute receives them in `input` with the operation id, as any approved write. An answer to anything the action does not ask is refused before anything is sent. A write without asks whose result can be undone stays one press.

The loader refuses, with the field named ([validation.ts](../../packages/connectors/src/validation.ts)): `asks` on a read or on a follower; an ask asked twice, naming no property of the input, the entity's key or what the record fills; an ask whose kind does not fit its property; an optional ask for a property the input requires; and an `effect` on anything but an execute, naming anything but a `model: false` read of the same connector with the same input. The [manifest preview](#served-by-the-instance) lists, for every propose and execute, where a person can start it, which steps of the path it draws and who fills each property of its input.


## An execute that declares its undo

An execute's result has always been able to name an undo (`undoCapability`, `undoMinutes`, `undoInput`), known only once the write is done. `undo` on the capability says it beforehand, for every input ([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 8):

```json
{ "name": "incidents.report", "kind": "execute",
  "undo": { "capability": "incidents.withdraw", "minutes": 10 } }
```

| Field | Rule |
|---|---|
| `undo.capability` | Another `execute` of the same manifest; never the execute itself |
| `undo.minutes` | A whole number from 1 to 1440; every result gives at least this many `undoMinutes` |

The loader refuses `undo` on a read or a propose and each breach of the table, in the manifest preview as at registration. Clew does not hold a connector to the declaration at run time: a result that names no undo gives a receipt that cannot be undone, whoever decided.

The declaration is what an administrator's switch "Får utföras av assistenten" needs (`ConnectorPatchInput.alone`, kept as `alone: true` in the capability's governance, audit row `connector.alone`). `Registry.aloneRule(connector, capability)` answers the rule, `{ minutes }`, only while the connection and the action are switched on, the action and its undo are open, the action is not closed to the assistant, the declaration stands in the approved manifest and the switch is on. Under the rule the server may decide a work item's action for Clew's assistant, as the person who asked, through the execution ledger; `execute` is still never a model tool. A manifest approved without the declaration takes the switch off in the same transaction.

## Document and semantic views

The protocol also supports `document`, `record`, `metrics`, `series` and `activity`. Document originals use the optional authenticated `POST /clew/documents` binary route, separate from metadata capabilities. An execute's optional `review` names its document read and requires version-bound evidence at human approval. See [document and semantic views](../guides/document-and-semantic-views.md) for payloads, preview limits, source-side version checks and compatibility.

## Scan observations

Scan drafts can include `occurrences: [{ key, revision, period }]`, and `subjects: [{ "entity": "unit", "key": "<unit id>" }]` for the unit a card is about when the actor has more units than the one they are employed on ([D135](../decisions/D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)): Clew keeps it on the card, names the unit on its line for the person and places the card on that unit's page; it is set when the card is made. The optional observation declares scope, observation time/version, completeness and pagination exhaustion; a delta can include tombstones. Only authoritative evidence may resolve missing work. Legacy topic-only drafts remain conservative. See [occurrence semantics](../guides/actions-and-receipts.md#scan-an-occurrence-into-a-card) and the generated `ScanResponse` definition; an empty response without a complete exhausted observation does not mean that the source has no outstanding work.

A draft without `occurrences` is revised by Clew from the draft as your source wrote it (its title, summary, rows, actions, deadline and `waitingOn`), with the user names in its rows as you sent them, never from the rows as Clew resolved them. So a rename, a reused name or an erasure in Clew's directory rewrites the card's rows and is not a change of the work: the card is not reopened, a snooze holds, nothing is delivered again, and a dismissed card or one with a receipt stays as it is. A user name your source changes in a row is a change of the work, and the card comes back. A draft with `occurrences` carries your own revision, so change it when the person a row names matters to the work.

A draft can carry `handOn: { label, waitingOn }` ([D139](../decisions/D139-a-card-with-nothing-to-decide-says-what-holds-and-the-person-can-say-the-next-step-is-taken.md)): an offer to the person to say that the next step, which is someone else's and is taken outside Clew, is taken. `label` is the button's words (Swedish, at most 60 characters), `waitingOn` whom the card then waits on, read after "Väntar på" (at most 80). Pressing it is no capability call and nothing is sent to the connector; Clew lists the card as waiting until the person takes it back, a reminder of theirs fires, the occurrence's `revision` changes or the scan stops raising it. A draft that sets `waitingOn` itself is believed over the person. See [a card with nothing to decide](../guides/actions-and-receipts.md#a-card-with-nothing-to-decide).

## Errors

Return `{ "error": { "code": "denied", "message": "Du saknar behörighet." } }` for a denied operation, with HTTP 403, and every other error with an appropriate non-success HTTP status. Supported codes are `invalid`, `denied`, `not-found`, `unavailable` and `unknown`. Messages are safe Swedish text for the person, without upstream stack traces or credentials. Invalid credentials must return HTTP 401; the checker probes this boundary. Use HTTP 503 for an unavailable source. Clew reads the status with the code: a `denied` refuses the person only with HTTP 403. A 401 is your service rejecting Clew's key or assertion, and Clew takes it, whatever the body's code, and a `denied` with any other status as your service failing (`unavailable`), never as a refusal of the person.

A successful execute's `output` has the `ExecuteResult` shape: a headline, per-ref outcomes and optional undo information. An uncertain source effect is not success; see the write guide.

## Related profiles

| Profile | Contract and guide |
|---|---|
| Search | `<id>.search` and `<id>.fetch`, `$defs.SearchOutput` and `$defs.SearchHit`; [walkthrough](../guides/example-custom-directory.md). |
| Errands | `<id>.errands`, `$defs.ErrandsOutput` and `$defs.ErrandRow`; every case system in the person's scope is shown as one list, `clew.errands` ([D89](../decisions/D89-an-errand-connector-acts-as-the-person-and-the-case-system-decides-access.md)). |
| Requests | `<id>.requests`, taking `{}`, `$defs.RequestsOutput` and `$defs.RequestRow`: what the person ordered or reported in a service desk and waits for, kept apart from the errands a person handles. A row is `ref` (`request:<id>:…`), `label` (the number and the type, never a title, a description or a name), `state` (`waiting-on-me`, `new`, `active`, `closed`), `status`, `since` (when it was ordered or reported) and an optional `expectedAt` and `link`, nothing else. Every system in the person's scope is shown as one list, `clew.requests`, of at most 200 rows: what waits on the person first, then what is open from the oldest, then what is closed from the newest. The first five are under "Beställningar och felanmälningar" on Hem, right after Mina ärenden, and the whole list is on `/tools/clew.requests`. An answer out of shape counts as no answer, and a system that does not answer is named. A row opens the read the view's `open` names, by convention `<id>.request`. One model tool, `clew.requests`, reading a summary ([D123](../decisions/D123-requests-are-a-profile-of-their-own-apart-from-the-errands-a-person-handles.md)); example [connectors/servicedesk](../../connectors/servicedesk/README.md). |
| News | `<id>.news`, taking `{}`, `$defs.NewsOutput` and `$defs.NewsRow`: a headline, its sender, when it was published and an optional `link`, nothing else. Every news source in the person's scope is shown as one list, `clew.news`, newest first: the three newest under "Nyheter" on Hem and all of them on "Alla nyheter". A source that fails or answers out of shape contributes nothing. A row with `link` leaves Clew; without one it opens the read the view's `open` names, by convention `<id>.newsItem`. One model tool, `clew.news`, reading a summary ([D112, amended 2026-11-11](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md)); example [connectors/communication](../../connectors/communication/README.md). |
| Read receipts | On a `ThreadDraft` action of kind `execute`, `acknowledgement: { publishedAt }` says the action is the person's read receipt for something published; at most one per draft. Hem lifts the most urgent open item with one above its blocks until it is pressed ([D112, amended 2026-11-11](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md)). A draft that marks a read, or two actions, is refused and reported. |
| Holdings | `<id>.holdings` under the manifest's `installation`, `$defs.HoldingsInput`, `$defs.HoldingsOutput`, `$defs.HoldingsRow`, `$defs.Holding`: every account and what it holds, read a page at a time by the installation itself, for Clew's competence register ([D119](../decisions/D119-the-installation-reads-as-itself-through-a-read-no-person-can-reach.md), [Reads the installation makes](#reads-the-installation-makes)); example [connectors/moodle](../../connectors/moodle/README.md). |
| Talks | `<id>.talks` (the round and one row per person a manager is due a talk with) and `<id>.commitments` (action points), `$defs.TalksOutput`, `$defs.TalkRow`, `$defs.CommitmentsOutput`, `$defs.CommitmentRow`. Rows are keyed on the SCIM user name, which Clew compares without regard to case and in NFC; a person provisioned without a user name is keyed on their Clew id, and `<id>.commitments` asked about such a person gets that id as `person` ([D96](../decisions/D96-talks-is-the-first-owned-domain-the-round-and-action-points-behind-a-profile.md) item 8). Clew maps each row to the person's id ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)); a name that two of the reader's people hold in spellings that compare alike names neither of them, and its rows are dropped. One system answers per installation: Clew's own module while it is enabled, otherwise the single connector that declares either read; Clew then shows that system read-only and a row opens its `link`. Neither read of a connector is ever a model tool; only the round of Clew's own module, `talks.talks`, is offered to the assistant ([D141](../decisions/D141-the-assistant-is-asked-beside-every-page-through-one-button-and-one-pane-of-the-page-frame.md) rule 4). `<id>.talks` may be limited to managers; `<id>.commitments` must be callable by everyone. [D96](../decisions/D96-talks-is-the-first-owned-domain-the-round-and-action-points-behind-a-profile.md); example [connectors/appraisals](../../connectors/appraisals/README.md). |
| Tools | Manifest `tools: { list, describe, result }`, `$defs.ToolProgress`, `$defs.SourceToolsOutput`, `$defs.ToolDeclaration`, `$defs.ToolField`, `$defs.ToolFileSlot`, `$defs.ToolAnswer`, `$defs.ToolRunStartRequest`, `$defs.ToolRunRequest`, `$defs.ToolRunAnswer`, `$defs.ToolRunState`, `$defs.ToolResult`, `$defs.ToolFileClaim`, `$defs.ToolFileAnswer`, `$defs.ToolRefusal`: tools a person fills in and runs as themselves, and nothing of a run kept in Clew ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)). See [The tools profile](#the-tools-profile). |
| Views and menu tools | `$defs.View` and `$defs.Menu`; [walkthrough](../guides/example-custom-directory.md). Menu placement is an administrator choice. |
| Callbacks | `uses: string[]`, `$defs.CallbackRequest`, a separate callback grant; [authorization](../guides/authorization.md). |
| User delegation | `$defs.Delegation`, `X-Clew-Delegated-Token`; [authorization](../guides/authorization.md). |
| Writes and recovery | Capability `execution`, `$defs.ExecuteResult`, `X-Clew-Operation-Id`; [actions](../guides/actions-and-receipts.md). |
| Jobs across systems | Manifest `facts`, capability `follows` and `creates`, `$defs.FactEnvelope`, `$defs.StepDraft`, `$defs.FollowResponse`; a follower's steps name its own connector only, and nothing runs until an administrator binds it and the person approves the job; [working across connectors](../architecture/working-across-connectors.md), [D55](../decisions/D55-a-job-is-assembled-from-what-connectors-follow-approved-once-and-run-per-system.md). Assembly/approval/read routes, the ledger and durable watches exist; job and binding administration screens do not. The job approval envelope must echo each assembled step's `binding` and source's `bindingRevision`; step ids are opaque. Current binding checks, stable watch retries and receipt authority are specified in [D77](../decisions/D77-job-approvals-preserve-intent-bindings-and-receipt-authority.md). These fields belong to Clew's job API, not the connector's `StepDraft`. |

## The tools profile

A manifest declares `tools: { list, describe, result }`, three of its own reads, each `model: false` ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)). `list` takes no input and answers a `SourceToolsOutput`, the tools the person may run now (at most 100). `describe` takes `{ tool }` and answers a `ToolDeclaration`; `result` takes `{ run }` and answers a `ToolResult`. Neither declares a view: their answers have shapes of their own, which Clew checks against the profile on every call, and the loader refuses the field when it names anything but three different reads of this manifest. Who may call `list` is who has tools: its scope, an administrator's switch and the connector's audience. A tool published or withdrawn in the source is no change to the manifest. The three reads are kept apart from every other capability, as the installation's reads are: only Clew's tools entry points reach them, and a person's own read, a view, the menu, the model and another connector's callback (whatever its `uses` names) find them as a capability that does not exist. An administrator still sees them on the connector's page and can switch them off.

A declaration holds at most 30 fields of the kinds `text` (4000 characters), `long-text` (20 000), `date` (`YYYY-MM-DD`), `number` (optional `minimum`, `maximum`, `integer`), `choice` and `choices` (2 to 50 options) and `list` (50 entries of 400 characters), at most 5 file slots (10 files of at most 25 MiB each, with their media types), and an `answer` of `text` (drawn as Markdown), `document` (PDF and Word only, fetched through `POST /clew/documents` with the `result` read as the request's capability, so the manifest declares `documents: true`) or `value` (a `detail` or a `table` of plain values). A value's schema is a closed part of JSON Schema that Clew checks itself and never compiles: an object of `type`, `properties`, `required`, `title` and `description`, each property of `type` (`string`, `number`, `integer` or `boolean`), `title` and `description`, and for a table an array of `type`, `items` (such an object), `maxItems` (at most 500), `title` and `description`; no other keyword, at any depth, and no nesting. A property that is not required may be left out of a value or be `null`. Clew refuses a declaration over these bounds as the connector failing.

A run is not an `execute`: the person's press is the decision, and Clew's model starts none and reads no result. The start carries `X-Clew-Operation-Id`, the same id as the assertion's `operationId` claim, and the same id gives the same run only for the same person, the same tool and the same values; a repeat by another person, or with another tool or other values, is refused (`invalid` or `not-found`) and never carries the first run or its result. The start sends back the `version` the form was drawn from, and a source whose tool was published again since answers `invalid` and runs nothing. A refusal of the values is `invalid` with `fields`, each with a Swedish line drawn at the field. The source waits at most 8 seconds before it answers a start; Clew then asks for the state at most every 2 seconds for at most 10 minutes. While the run is `running`, the start's answer and each state answer may carry `progress` (`ToolProgress`, amended 2026-12-03): `{ done, of, label? }`, `of` from 1 to 50 and `done` from 0 to `of`, `done` never going down and `of` never changing during one run, and `label` the author's own name of the step now running, plain text of at most 120 characters, never anything of the run's content. `done: 0` without a label is a run waiting to start. Clew keeps none of it, and refuses an answer with `progress` beside `done` or `failed`. A run is asked about, read and released only by the person who started it; anyone else is answered `not-found`. Clew releases a run of a tool that is not `kept` once its text or value has reached the person, or the person leaves its documents; the source then erases it, and at the latest 15 minutes after it ended. A file's bytes are the body of `POST /clew/tools/files`, the assertion's `body` claim their SHA-256 and its `file` claim the tool, the slot, the name and the media type; the [verifier](../../connectors/hello/verification.mjs) digests the bytes as they arrived, requires the claim on that route and no other, and returns it with the actor as `file`. None of the three reads and none of the four routes carries a callback grant.

Clew keeps nothing of a run: no value, file name or result is written to its database, a cache, a log line, a trace or a metric. The transport sends the content in request bodies only (the paths name no value), and what the registry reports of an answer out of shape names no value. The [conformance check](../../packages/connectors/src/check.ts) checks the listing and each declaration's bounds, then runs one tool that takes no file (one that is not kept when one is listed, else a kept one) and checks a repeated start, the same operation id from the other person and with other values, any progress the run says (in shape, only beside `running`, `done` never going down, `of` unchanged), a stale version, another person's state, result, document and release of the run, the result and its document once the run is `done` and, for a tool that is not kept, that a released run's state, result and document answer `not-found`. A kept run is released with a 2xx required and stays in the source after the check, which the output says. Every run the check learns of is released. The guide is [Offer tools a person runs](../guides/creating-a-connector.md#11-offer-tools-a-person-runs).

## The workbench profile

A manifest declares `workbench: { material, inspect, query, bars, lines }`, five of its own reads, each `model: false` ([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 5). A workbench holds a person's **working material** for a short time, a file they handed Clew's assistant and a table Clew kept from a read too long to hand a model, and answers small questions about it. Clew's database holds a reference that expires; the material is never written there, and the whole of it never enters a model's context. The shapes and bounds are `@clew/contracts/workbench`.

| Read | Input | Answers |
|---|---|---|
| `material` | `{ space }` | `WorkbenchMaterial`: the items of the space that still exist, oldest first |
| `inspect` | `{ space, item, sheet? }` | `WorkbenchInspection`: the columns with the engine's type and a short profile, the rows read, and at most five first rows |
| `query` | `{ space, item, sheet?, with?, sql }` | `WorkbenchResult`: `columns` and at most 500 `rows`, `truncated` when more matched, or `{ problem }` |
| `bars`, `lines` | the query's input with `title` and optional `unit` | `WorkbenchChart`: `{ series }`, a `Series` drawn by the read's `series` view, or `{ problem }` |

The loader refuses a manifest whose five names are not five different reads of its own, each `model: false`, `material`, `inspect` and `query` without a view, and `bars` and `lines` with a `series` view over the property `series` whose chart is `bar` and `line`. A **space** is Clew's key for the working material of one conversation, a random UUID bound to the person of its first put. Every call is made as the person, with no callback grant; a space or an item of another person does not exist to the caller, and the reads answer nothing or `not-found`, never a hint. A query is one SELECT: the item asked of is the table `t`, at most four others are joined under the names `with` gives them, and nothing else is run. A query the engine could not run is answered in the output as `{ problem }`, in the engine's words and at most 600 characters, because the one who wrote the query has to mend it; it may quote a value of the table, so it is material and is never logged or audited. `bars` and `lines` take the result's first column as the categories (at most 100) and every other column (at most six) as a series of numbers.

`POST /clew/workbench/put` takes one item: the body is the bytes, and the assertion's `material` claim, the only place the item is named, says its `space`, its `kind` (`file`, read by its name's ending, `.csv`, `.tsv` or `.xlsx`; or `table`, JSON Lines in UTF-8 that Clew wrote), its `name` and its `mediaType`. The answer names the bytes taken by size and SHA-256, which Clew compares with what it sent and refuses otherwise, the rows and columns as read, a workbook's sheets, and `expires`, when the connector erases the item by itself. A file that cannot be read as a table is refused with a Swedish message for the person and nothing is kept. `POST /clew/workbench/release` erases one item, or every item of a space, at once.

The five reads are reached only through the registry's own methods for the profile: they are in no menu, catalogue, entrance, search or index of a model's tools, and a nested call to one is refused. `bars` and `lines` alone can also be read by name with their input, as the person, which is how a chart stored under an answer is drawn again. The first enabled connector with the profile that a person is in the audience of, and whose `query` read a model may have the answers of, is that person's workbench; an administrator who closes the connector or that read to the assistant has closed the workbench. The [conformance check](../../packages/connectors/src/check.ts) puts a CSV of three rows as one of its people, expects it listed for that person only, counts its rows with a query, releases it and expects it gone.

## Contract changes

`protocol` in a manifest is the version of this contract, not of the connector ([D60](../decisions/D60-the-instance-serves-its-connector-protocol.md), item 4). Until the first release there is one version, 1, and the contract changes in place: a change, breaking or not, keeps the number and changes every connector in this repository in the same commit ([D129](../decisions/D129-the-connector-protocol-is-1-and-changes-in-place-until-the-first-release.md)). A manifest on any other number is refused, naming the number and the one this instance loads. The served documents carry `x-clew-protocol` with the current and accepted numbers.

From the first release a break (a removed or renamed field, a new required one, a changed meaning) is a new number, and Clew loads it and the one before it for a stated window, showing a connector on the older one with a warning in administration rather than refusing it. A security change retires the old number at once. An additive change (a new optional field, a looser constraint) keeps the number.

What a connector must do today, beyond the shapes:

- Validate request bodies against the published schema: `CallRequest` and `DocumentReadRequest` are closed objects and carry `about` when the input names people or units.
- Verify every request assertion against the request. Every assertion carries `path`, the path of the route it was posted to (without the registered address's own path), `body`, the SHA-256 of the exact request body (base64url), and a `jti`; on `/clew/capabilities/{name}` and `/clew/installation/{name}`, and only there, it carries `capability`, that name; on a request with an `X-Clew-Operation-Id` header, and only there, it carries `operationId`, the header's value; on `/clew/tools/files`, and only there, it carries `file` (the tool, the slot, the file's name and its media type); on `/clew/workbench/put`, and only there, it carries `material` (the space, the kind, the name and the media type), and `body` is the digest of the raw bytes ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md) item 11). Digest every body as the bytes that arrived, never as text read from them. Take each `jti` once. The [verifier](../../connectors/hello/verification.mjs) does all of it when it is handed the request, and verifies nothing without it: it refuses an assertion whose `path` or `body` is missing or differs from the request's, whose `capability` is missing on those two routes, present on another or names another, or whose `operationId` is missing beside the header, present without it or differs, a `file` claim missing on `/clew/tools/files` or present anywhere else, and a `jti` it has taken before; on `/clew/tools/files` it returns the claim with the actor as `file`.
- Make every input that names a person or a unit, declared or not (the `person` of a `<id>.commitments` read included), a plain string property of the input schema; the loader refuses a manifest otherwise, and the registry refuses anything but a string there at every call.

Update the verifier, trusted Clew URL and manifest before refreshing the registration. Keep the transport secret separate from signing authority.

Keep existing capability names and schemas compatible with stored cards and callers. Use a new capability name for a breaking contract and keep the old behavior while consumers migrate. This is integration guidance, not an automatic compatibility guarantee. The proposed capability deprecation metadata and dependency-aware compatibility UI are not implemented. There is no connector `version` or `deprecated` field in the current manifest. Version your deployment images independently.

## Source map

| Concern | Source | Behavioral evidence |
|---|---|---|
| Wire schemas and version | [protocol.ts](../../packages/connectors/src/protocol.ts), [contracts](../../packages/contracts/src/index.ts) | [remote connector tests](../../tests/unit/remote-connector.test.ts) |
| Served protocol, OpenAPI and dry run | [routes/protocol.ts](../../apps/server/src/routes/protocol.ts), [preview.ts](../../packages/connectors/src/preview.ts) | [served protocol tests](../../tests/unit/protocol-served.test.ts) |
| Validation and HTTP | [remote.ts](../../packages/connectors/src/remote.ts) | [remote connector tests](../../tests/unit/remote-connector.test.ts) |
| Scope and governance | [registry](../../packages/connectors/src/index.ts) | [authorization boundaries](../../tests/unit/authorization-boundaries.test.ts) |
| What leaves the process, and audiences of a group | `actorOf` and `audiencedActorOf` in the [registry](../../packages/connectors/src/index.ts), [remote.ts](../../packages/connectors/src/remote.ts) | [group audiences](../../tests/unit/group-audiences.test.ts) |
| Audiences of a unit | `unitsOf` and `inAudience` in the [registry](../../packages/connectors/src/index.ts), `organisationInAudiences` in [auth.ts](../../packages/db/src/auth.ts) | [unit audiences](../../tests/unit/unit-audiences.test.ts), [on PostgreSQL](../../tests/db/postgres-competence-copy.test.ts) |
| Signing and callbacks | [authority.ts](../../apps/server/src/connectors/authority.ts), [routes](../../apps/server/src/routes/connectors.ts), [the callback](../../apps/server/src/routes/connector-callback.ts) | [remote connector tests](../../tests/unit/remote-connector.test.ts), [callback answers](../../tests/unit/connector-callback.test.ts) |
| Source verification | [standalone verifier](../../connectors/hello/verification.mjs) | [executable documentation](../../scripts/docs-smoke.ts) |
| Conformance | [check.ts](../../packages/connectors/src/check.ts), [connector-check.ts](../../scripts/connector-check.ts), [connector-check-as.ts](../../scripts/connector-check-as.ts) | [phone book tests](../../tests/unit/phonebook-connector.test.ts), [`--as`](../../tests/unit/connector-check-as.test.ts), [`--as` on PostgreSQL](../../tests/db/connector-check-as.test.ts) |
| Reads and actions about an entity | [validation.ts](../../packages/connectors/src/validation.ts), [entities module](../../apps/server/src/modules/entities/) | [manifest rules](../../tests/unit/manifest-reference.test.ts), [remote connector tests](../../tests/unit/remote-connector.test.ts), [entities tests](../../tests/unit/entities.test.ts) |
| Actions about a record | [validation.ts](../../packages/connectors/src/validation.ts), [records module](../../apps/server/src/modules/records/) | [manifest rules](../../tests/unit/manifest-reference.test.ts), [record action tests](../../tests/unit/record-actions.test.ts) |
| A person's key: user name on the wire, id in Clew (D122) | `foldSourceKey` in [contracts](../../packages/contracts/src/index.ts), [arriving rows](../../apps/server/src/threads/usecases/keys.ts), [started actions](../../apps/server/src/threads/usecases/started.ts), [the dispatch check](../../apps/server/src/modules/executions/usecases.ts), [the talks seam](../../apps/server/src/modules/talk-seam/domain.ts) | [cards](../../tests/unit/entities-cards.test.ts), [actions](../../tests/unit/entities-actions.test.ts), [executions](../../tests/unit/executions.test.ts), [talks seam](../../tests/unit/talk-seam.test.ts) |
| What a write asks and its effect | [asks.ts](../../packages/connectors/src/asks.ts), [validation.ts](../../packages/connectors/src/validation.ts), [card decisions](../../apps/server/src/threads/usecases/decisions.ts) | [action path tests](../../tests/unit/action-path.test.ts) |
| The tools profile | [tools.ts](../../packages/contracts/src/tools.ts), [protocol.ts](../../packages/connectors/src/protocol.ts), [validation.ts](../../packages/connectors/src/validation.ts), [remote.ts](../../packages/connectors/src/remote.ts), the [registry](../../packages/connectors/src/index.ts), [check.ts](../../packages/connectors/src/check.ts) | [contract tests](../../tests/unit/tools-contract.test.ts), [profile tests](../../tests/unit/tools-profile.test.ts) |
| The workbench profile | [workbench.ts](../../packages/contracts/src/workbench.ts), [protocol.ts](../../packages/connectors/src/protocol.ts), [validation.ts](../../packages/connectors/src/validation.ts), [remote.ts](../../packages/connectors/src/remote.ts), the [registry](../../packages/connectors/src/index.ts), [authority.ts](../../apps/server/src/connectors/authority.ts), the [workbench connector](../../connectors/workbench/) | [profile tests](../../tests/unit/workbench-profile.test.ts), [connector tests](../../tests/unit/workbench-connector.test.ts) |

Settings an administrator fills in: `ManifestSettingSchema` and the `Settings*` schemas in [protocol.ts](../../packages/connectors/src/protocol.ts), `send` and `handOverSettings` in [remote.ts](../../packages/connectors/src/remote.ts), [settings.ts](../../apps/server/src/connectors/settings.ts) and `saveSettings` in the [connector use cases](../../apps/server/src/connectors/usecases/admin.ts); evidence in the [settings scenarios](../../tests/unit/connector-settings.test.ts) and the [verifier tests](../../tests/unit/connector-verifier.test.ts).

For intent and supersessions, see the [decision log](../decisions/README.md). For availability, see [implementation status](status.md).
