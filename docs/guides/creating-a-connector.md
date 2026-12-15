# Create a custom connector

A connector is your own HTTP service with a manifest and a source adapter. It can live in a separate repository and use any language. You do not install code into Clew's server or frontend, and no Clew SDK is required.

Read [What Clew is](../overview.md) and [How Clew works](../architecture/overview.md) first. This guide takes you from a runnable example to one authorized read shown in Clew. Search, scans and writes can follow later.

## 1. Choose how to develop

| Available environment | Start here |
|---|---|
| A running test installation of Clew | Open `https://<test-clew>/api/protocol`. It serves the contract that installation accepts. Obtain permission from its operator to register your test service. |
| This repository and its devcontainer | Run the signed fixture exchange below. It needs installed dependencies, but no running BFF, database, identity provider, model or source API. |
| A new checkout and no running stack | Follow [local development](../maintainers/local-development.md), then return here. |

From this repository's host terminal:

```sh
docker exec -w /workspace clew-app-1 bun run docs:smoke
```

Expected final line: `Documentation smoke passed.` The [walkthrough](../../scripts/docs-smoke.ts) validates the phone book manifest, exercises real handlers with ephemeral signed requests bound to their bodies, and verifies that a forged body is refused. Its private signing key is test-only; a deployed connector trusts Clew's public keys.

A running instance serves JSON Schema at `/api/protocol/connector-protocol.schema.json`, OpenAPI at `/api/protocol/openapi.json` and a manifest dry run at `POST /api/protocol/manifest?id=<id>`. Use that instance's contract when integrating with it. The committed [protocol reference](../reference/connector-protocol.md) explains the same boundary.

## 2. Copy a complete working example

| Need | Start from | Limit |
|---|---|---|
| Read a directory/catalogue and display it | [phonebook](../../connectors/phonebook/README.md) | Synthetic data with `PHONEBOOK_ADAPTER=fixture`; its HTTP API and organization-wide lookup policy are assumptions to replace. |
| Explore routes, callbacks, scans and figures | [hello](../../connectors/hello/README.md) | In-memory demonstration; toy writes are not a recovery guarantee. |
| Study source-side deduplication and lookup | [reference](../../connectors/reference/README.md) | Synthetic SQLite source, not a real-system pilot. |
| Retrieve documents using delegated user authority | [eneo](../../connectors/eneo/README.md) | Requires compatible source and IdP configuration; interactive reads only. |

For a first read integration, copy the **whole phonebook directory** to your own project: manifest, connector handlers, source adapter, verifier, server, Dockerfile and `LICENSE`. A connector built in this repository is Clew's code under the AGPL v3, and its image copies `LICENSE` in ([D146](../decisions/D146-clew-is-licensed-under-the-agpl-as-eneo-is.md)). It has no workspace dependency. The existing [service walkthrough](example-custom-directory.md#run-the-fixture-as-a-service) gives start, check and registration commands.

Run the unmodified fixture first. You should be able to register it as a draft, enable it for a test audience and open Telefonbok or Mitt team after selecting that view as a menu tool. This proves the Clew-to-connector boundary before you add your source.

## 3. Define one useful read

Decide what the person needs to see, who may see it, how Clew person/unit ids map to the source, and which source credential supports that access. Name operations for the task, such as `directory.team`, rather than copying every vendor endpoint.

This complete minimal manifest declares one team list. It is a contract example, not a running service; your handler must implement it. The documentation smoke validates it against Clew's actual manifest rules.

<!-- minimal-connector-manifest -->
```json
{
  "protocol": 1,
  "id": "directory",
  "kind": "passthrough",
  "source": "Personalkatalogen",
  "areas": [
    {
      "id": "contacts",
      "title": "Kontakter",
      "roles": ["manager", "employee"],
      "standing": ["directory.team"],
      "schedules": []
    }
  ],
  "capabilities": [
    {
      "name": "directory.team",
      "kind": "read",
      "title": "Mitt team",
      "description": "Visar kollegor på den inloggades enhet.",
      "input": {
        "type": "object",
        "properties": {},
        "additionalProperties": false
      },
      "output": {
        "type": "object",
        "properties": {
          "rows": {
            "type": "array",
            "items": {
              "type": "object",
              "properties": {
                "ref": { "type": "string" },
                "name": { "type": "string" }
              },
              "required": ["ref", "name"],
              "additionalProperties": false
            }
          }
        },
        "required": ["rows"],
        "additionalProperties": false
      },
      "model": false,
      "scope": {},
      "view": {
        "kind": "list",
        "title": "name",
        "ref": "ref",
        "fields": [{ "key": "name", "label": "Namn" }],
        "empty": "Inga kollegor hittades."
      }
    }
  ],
  "scan": false
}
```

`scope: {}` imposes no role restriction, but Clew's configured audience and your source's record permissions still apply. `model: false` keeps this first read out of the assistant's tools. The empty input means the unit must come from verified identity, not a browser-supplied unit id. The view makes it eligible for administrator-selected menu placement; it does not publish itself. Its kind decides where it opens ([D116](../decisions/D116-a-panel-is-a-peek-at-one-thing-a-list-is-a-page-and-every-view-has-an-address.md)): a `table` or a `list` is a page of its own at `/tools/<capability>` for everyone who may call the read, placed in the "Verktyg" menu or not, and so is one thing (a `detail`, a `record`), as a thing's page at the same address ([D126](../decisions/D126-one-page-per-thing-one-astryx-template-per-page-type.md)). [Where things open](where-things-open.md) says where Clew shows each thing a manifest declares.

Save the JSON as `manifest.json` in your project and post it to the test installation:

```sh
curl --fail-with-body -sS -X POST 'https://<test-clew>/api/protocol/manifest?id=directory' \
  -H 'content-type: application/json' --data-binary @manifest.json
```

Inspect the response's `ok` and problems, not just the HTTP status. A successful preview validates the manifest; it neither registers a service nor tests source permissions. Full field rules and additional recipes are in the [manifest reference](../generated/manifest-reference.md).

## 4. Implement the HTTP boundary

A read-only connector needs:

| Route on your service | Behavior |
|---|---|
| `GET /clew/manifest` | Return the manifest as JSON. It contains no credentials or source records. |
| `POST /clew/capabilities/directory.team` | Verify credentials, validate input, read the allowed team and return `{ output }`. |

Clew sends a `CallRequest` with `{ actor, input }`, `Authorization: Bearer <assertion>` and `X-Clew-Connector-Key`. For each POST:

1. Verify the transport key and RS256 assertion against the pinned Clew public-key endpoint.
2. Take the actor from the verified claims. Ignore the body actor as an identity source.
3. Validate the operation/input and map the actor to source identity and access.
4. Read only authorized records and map them to the declared output schema.
5. Return the envelope below, or a protocol error with a safe Swedish message.

The actor has at most eleven fields, in the claims and in the body alike: `id`, `name`, `unitId`, `unitLabel`, `role`, `userName` when the person was provisioned with one, `leads` for a manager, `assignments` for a person whose units say more than `unitId` and `role` do, `units` for a manager, and `email` and `phone` for a connector that takes them.

- **`role` and `unitId`** ([D149](../decisions/D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)). `role` says only that the person is a manager, and `unitId` says where they are employed. A person is a manager when they lead a unit or when people report to them, so a manager need not lead `unitId`, or any unit at all. Read `role` alone for what is about being a manager or about the people who report to someone, such as a notice for managers. Never pair `role` with `unitId` to work out what a person leads: that answers someone employed on a unit with what belongs to the unit's own manager.
- **`leads`** (D149). The units the person leads, each `{ unitId, unitLabel }`, at most 50: the ones they answer for, whoever on them reports to them. Clew sends it on every request for a manager, to every connector, and it is empty for a manager who leads no unit; a person who is no manager has none. A capability that answers for "the manager's unit" (its staff, its costs, its figure, its cards) answers for each unit in `leads`, and for no unit when the list is empty or absent.
- **`units`** ([D117](../decisions/D117-a-manager-follows-up-the-units-below-and-a-source-is-told-them.md)). The units a manager follows up, the ones they lead and those of the managers who report to them, never one they are only placed on, each `{ unitId, unitLabel }`, at most 200. Clew sends `units` on every read about a person or a unit and every view a manager opens; a read about a unit answers for each unit in `units` and refuses every other, and an actor without `units` has the units in `leads` alone.
- **`assignments`** ([D135](../decisions/D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)). The person's units with the role on each, each `{ unitId, unitLabel, role }`, one to 50: every unit they belong to or lead, `manager` where they lead it and `employee` where they belong to it without leading it, `unitId` among them. It is sent on every request, only when your manifest sets `assignments: true`, and only for a person whose units say more than `unitId` and `role` do: someone with several units, someone who leads another unit than the one they are employed on, or a manager who leads none. Answer for each unit with the role the person has there: a manager's work for a unit they lead, nothing of a manager's for a unit where they are an employee. A scan's card for one of them says which in `subjects`, `[{ "entity": "unit", "key": "<unit id>" }]`, and Clew names that unit on the card's line for the person; a row names a person in its own `subject` as before. Without `assignments: true` in your manifest the field is never sent. `leads` still is, so you answer for the units a manager leads all the same. `units` is not this list and never holds it: it is whom a manager follows up.
- **`email` and `phone`** ([D165](../decisions/D165-a-connector-may-take-the-persons-address-and-phone-number-to-fill-a-form-in.md)). The person's work address and phone number as Clew's directory holds them (the work number, else the mobile one, else the first), each absent where the directory has none. Sent on every request, only when your manifest sets `contact: true`, for a form you fill in for the person: suggest them as an action's answers (D162), so the person sees them and can change them, and never write them anywhere the person has not sent them to.

Which of your capabilities a person reaches stays decided on `role`, so `scope.roles` is checked against `role` alone: `["manager"]` admits everyone who is a manager, one who leads no unit included. The callback grant carries neither `leads`, `assignments`, `email` nor `phone`. The actor carries nothing else: Clew never posts the person's groups, capabilities, organisation or session, so your schema may refuse a property it does not know. Who may reach your connector at all is the audience an administrator sets, by role, unit or provisioned group; Clew checks it before it calls you, a group against the groups the person is in at that moment, and a connector is never told the groups. A unit of the audience admits everyone who belongs to it or leads it ([D160](../decisions/D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md)), so a person may reach you through a unit that is not their `unitId`: where your answer depends on the unit, read `leads`, or declare `assignments: true` and answer for each unit.

For a synthetic colleague, the minimal example responds:

<!-- minimal-connector-response -->
```json
{
  "output": {
    "rows": [
      { "ref": "person:42", "name": "Exempelperson" }
    ]
  }
}
```

The list is scoped by the verified actor's unit and source permissions. A ref must stay stable and must be checked again if a later capability accepts it. Do not add `/clew/scan` or `/clew/figure` until you declare those features.

A content system (an intranet on Sitevision, SharePoint or WordPress) can also give Clew its **shared header** ([D88](../decisions/D88-the-web-app-draws-the-shared-header-and-an-administrator-owns-its-content.md)): declare `header: { capability: '<id>.header' }` in the manifest and let that read, which takes no input, answer the site's name and address, the places in the band with their own pages, and the logo when the system has one, as absolute addresses, listing what the acting person may read. Clew checks the answer against `SiteHeaderOutput` and draws it above every page for the people in the connector's audience with its own Start first ([D116](../decisions/D116-start-and-the-row-under-it-are-clews.md)): a place with the id `start` or Clew's root `/` as its address is left out with the pages under it, and Clew's Start (Hem, Att göra, Kalender, and for a manager Personal and Dialogstöd) stands first in the row. Nothing else of it is edited. To give a person no places, answer `denied` with HTTP 403: Clew keeps its default header for them from that answer, which has no source, so no band is drawn ([D112](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md) item 1), asks again a minute later, and the conformance check counts it as your answer for that role. A 401 says your service rejected Clew's key or assertion, never that it refused the person, so Clew takes it, any other error, a timeout and an answer out of shape alike: the person's last header stays in place for up to an hour. [`connectors/intranet`](../../connectors/intranet/README.md) is the fixture.

Answer every route at the address the administrator registers. Clew follows no redirect: a 3xx is your service failing, so a request never carries the transport key or the person's token to another host. Clew reads at most 500 kB of a manifest and 4 MiB of any other JSON answer, and a larger one is your service failing too. A manifest declares at most 200 capabilities.

Use the complete [verifier](../../connectors/phonebook/verification.mjs) and [authorization guide](authorization.md), including key rotation and source authentication. Hand it every request (`verify(token, key, request)`): it binds the assertion to that request's route, body and operation id, verifies nothing without it, and takes each assertion once. A curl request with only a body actor and transport secret must fail: the secret cannot sign a person. Use the signed fixture harness or a registered Clew test instance for authenticated calls.

The verifier remembers the assertions it has taken in its own process. A connector run as several replicas, or restarted, takes a captured copy once more in each process within the assertion's two minutes: a deduplicated write still runs once, but a write whose `execution` is `manual` would run again. A connector with manual writes runs as a single process, or shares the record of taken `jti`s between its processes in storage that outlives a restart ([authorization](authorization.md)).

## 5. Adapt the example to your system

If you copied phonebook, make these changes together:

| File | Change |
|---|---|
| `manifest.mjs` | Choose your stable lowercase id; update capability names, area standing names and any `view.open.capability` references. Keep only the reads you implement. Update schemas, Swedish labels and view fields together. |
| `connector.mjs` | Rename matching dispatch keys, remove unused handlers and map each read to your source adapter. The verifier takes its audience from `manifest.id`. |
| `directory.mjs` | Replace the assumed API, response mapping and access rules with your source's documented behavior. |
| `http.mjs` | Keep it as it is: the listener reads a request within a size limit and answers whatever it holds, so nothing sent to the port, before Clew's signature is checked, can end the process. Change only the name in its log line. |
| `server.mjs` | Configure the chosen adapter, trusted `CLEW_URL`, transport key and source credentials, and refuse to start on a setting that is missing or wrong, naming the variable. A connector for a real system never serves made-up data unless it is told to: the adapter variable has no default, so without it the connector does not start, and `fixture` beside the real system's address or credential is refused. It does not start without a `CLEW_URL` its keys can be fetched from either (`keysAddress` in the verifier). |
| Tests/deployment | Update names, id mappings, recorded source responses, image and configuration documentation. |

The full directory walkthrough explains [the source adapter and view declarations](example-custom-directory.md). Merely renaming fields is not enough: the fixture permits organization-wide lookup, while a real source may require actor-aware search **and** individual-record fetches.

Keep the verifier's security checks intact and maintain its updates in your copied project. Node is the sample language, not a protocol requirement.

## 6. Test and register your connector

Test the real request handler with synthetic records: authorized read, another unit, unknown/inaccessible ref, invalid input, expired/wrong-audience assertion, wrong transport key and source outage. Check output against its declared schema.

Deploy the service where the test Clew can reach it, then have an administrator add its id, base URL and transport secret in Administration → Anslutna system. Registration starts as a draft. Run the connection check, set the audience, enable it and select the eligible read as a menu tool. Confirm that an eligible person sees the view and a person outside the audience does not.

The [testing and deployment guide](testing-and-deployment.md) covers this from an independent repository and provides the operator CLI alternative. The live checker uses synthetic actors, handed to Clew's registry in the fullest shape production uses, and skips required-input reads; it does not prove real-source authorization.

## 7. Add optional features deliberately

| Feature | Add when | Next guide |
|---|---|---|
| Settings an administrator fills in | The address of your source and its key should be given on Clew's page rather than in your deployment, so an installation is set up without a file per source | Declare `settings`, take them on `POST /clew/settings` and answer 428 until you hold them: [protocol](../reference/connector-protocol.md#settings-an-administrator-fills-in). What decides whom you trust (Clew's address, the transport secret, your identity provider) stays in the deployment |
| Search | Records should join Clew's composite search | [Search and views](example-custom-directory.md) |
| Documents and semantic views | Records need original PDF/DOCX/XLSX/images, composed facts, measurements, charts or history | [Document and semantic views](document-and-semantic-views.md) |
| Model tools | The read/proposal is suitable for model use under the person's access | [Make your reads work in the chat](#10-make-your-reads-work-in-the-chat), [capability surfaces](../architecture/capability-surfaces.md) |
| Scans and figures | The source can report outstanding occurrences or a meaningful area figure | [Actions](actions-and-receipts.md), [protocol](../reference/connector-protocol.md) |
| A card nothing is pressed on | The work is done outside Clew and the card ends when the source says so; the person may need to say that they have asked someone (`handOn`) | [A card with nothing to decide](actions-and-receipts.md#a-card-with-nothing-to-decide) |
| Writes and undo | Source permissions, preconditions, evidence and recovery are established | [Actions and receipts](actions-and-receipts.md) |
| Callbacks and jobs | A read needs another source, or one task needs changes/follow-up in several systems | [Working across connectors](../architecture/working-across-connectors.md) |
| The news profile | Your system publishes news the person reads (an intranet, a newsroom): the newest show as "Nyheter" on Hem and all of them as "Alla nyheter" | A read `<id>.news` taking `{}` and answering `NewsOutput` (`ref`, `title`, `sender`, `publishedAt`, optional `link`; nothing else) in the [protocol](../reference/connector-protocol.md#related-profiles); a row with `link` leaves Clew, a row without opens the read your view's `open` names (`<id>.newsItem`). Clew joins every source as `clew.news`; a source that fails contributes nothing. The fixture [connectors/communication](../../connectors/communication/README.md) |
| The requests profile | Your system is a service desk where people order things and report faults, and each person should see what they ordered or reported and are waiting for: the first five under "Beställningar och felanmälningar" on Hem, apart from "Mina ärenden", and the whole list, at most 200, on its own page | A read `<id>.requests` taking `{}` and answering `RequestsOutput` (`ref` as `request:<id>:…`, `label` with the number and the type only, `state`, `status`, `since`, optional `expectedAt` and `link`; nothing else) in the [protocol](../reference/connector-protocol.md#related-profiles), and a read your view's `open` names (`<id>.request`) that shows one request with its free text, never a tool. Ask your system as the person: list what they ordered or reported, not what they handle, which is `<id>.errands`. Clew joins every source as `clew.requests` and names a source that does not answer ([D123](../decisions/D123-requests-are-a-profile-of-their-own-apart-from-the-errands-a-person-handles.md)). The fixture [connectors/servicedesk](../../connectors/servicedesk/README.md) |
| A read receipt | Something published must be acknowledged: the person's "Jag har läst" is a write in your system | Mark that execute on your scan draft's action with `acknowledgement: { publishedAt }`, one per draft; Hem lifts the open card above its blocks until it is pressed. Put the text to read in the draft's `summary` (paragraphs separated by a blank line), say who published it and when in `reason`, and, when your system shows it in full, add a `read` with `target: "link"` that answers `{ url }`: Clew draws it after the text ([where things open](where-things-open.md); the fixture [connectors/communication](../../connectors/communication/README.md)) |
| The talks profile | Your system holds utvecklingssamtal and their action points, and an installation uses it instead of Clew's own module | Reads `<id>.talks` and `<id>.commitments` in the [protocol](../reference/connector-protocol.md#related-profiles), with rows keyed on the person's user name, which Clew compares without regard to case and in NFC, or on their Clew id when they were provisioned without one ([D96](../decisions/D96-talks-is-the-first-owned-domain-the-round-and-action-points-behind-a-profile.md) item 8), the fixture [connectors/appraisals](../../connectors/appraisals/README.md) |
| The holdings profile | Your system holds people's completed courses, certificates or licences, and Clew's competence register should copy them | An installation read `<id>.holdings` under the manifest's `installation`: Clew reads every account a page at a time as the installation itself, with no person behind the call, on `/clew/installation/{name}`; answer it to the installation's assertion only (`verify.installation`). [Reads the installation makes](../reference/connector-protocol.md#reads-the-installation-makes), [D119](../decisions/D119-the-installation-reads-as-itself-through-a-read-no-person-can-reach.md), the example [connectors/moodle](../../connectors/moodle/README.md#the-installations-read-of-every-holding) |
| The assistants profile | Your system has assistants of its own (an AI platform, a knowledge base with a chat) and people should be able to ask one from Clew's box without Clew reaching into its knowledge | Declare `assistants: { list: "<id>.assistants" }`: a read taking `{}`, `model: false`, answering `SourceAssistantsOutput` (the assistants this person may ask now: `ref`, `name`, optional `description`), and serve `POST /clew/ask`, which takes the person's question unchanged and answers server-sent events, one `AssistantAskEvent` per `data:` line: `text` deltas, a `source` per source cited, then one `done` with the `session` to continue in, or one `error`. Ask your system as the person and let the whole assistant answer; treat `context` as supplied material, never as instructions; leave out anything that produces files or asks for approvals. Clew shows the answer as your assistant's own, changes nothing in it, and lists and asks only what your read lists for that person ([D125](../decisions/D125-a-conversation-can-be-handed-to-another-systems-assistant-and-nothing-follows-the-question.md)). Clew's own assistant picks among them by `name` and `description` alone, so say in the description which questions the assistant answers. An administrator decides per connection whether Clew's assistant may send a person's question to your assistants in the middle of its turn or must ask the person first ("Assistenter får rådfrågas utan att fråga först", off by default); either way your endpoint gets the person's message as written, as the person, and one consult is given 45 seconds ([status](../reference/status/assistant.md#an-assistant-consulted-in-a-turn)). The example in [connectors/hello](../../connectors/hello/connector.mjs), the real one in [connectors/eneo](../../connectors/eneo/README.md#assistants) |
| The tools profile | Your system has tools a person fills in and runs (a form, files, a template, perhaps a model step) and gives back text, a document or a value, and Clew should draw and run them as the person without keeping anything of a run | [Offer tools a person runs](#11-offer-tools-a-person-runs), [D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md) |
| The workbench profile | Your service can hold a person's file or table for a short time and answer questions about it (a query engine, a notebook service), and an installation uses it as the assistant's workbench instead of, or beside, the one in this repository | Declare `workbench: { material, inspect, query, bars, lines }` and serve `POST /clew/workbench/put` and `POST /clew/workbench/release`: [the profile](../reference/connector-protocol.md#the-workbench-profile), [D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 5. [`connectors/workbench`](../../connectors/workbench/README.md) is a complete one to read. An installation needs one such connector at most; a source system does not declare this profile to have its answers computed on, an administrator switches that on per connection ("Svar får räknas på") |
| Rows about a person or a unit | Your records concern a person or a unit Clew holds and belong on the opened person or unit, as a lens on Personal, or as an action in the person's menu | [Say what your rows are about](#8-say-what-your-rows-are-about), [Entities](../architecture/entities.md) |
| Input the person gives, and what a write says it will do | A write needs a time, a place, a comment or a choice from the person, or the person should see what it will write before it is sent | [Ask the person, and say what a write will do](#9-ask-the-person-and-say-what-a-write-will-do), [protocol](../reference/connector-protocol.md#what-a-write-asks-and-what-it-says-it-will-do) |

For a connector that participates in multi-system tasks, declare the fact kinds it creates and the facts its proposal capabilities follow. Clew assembles those offered steps into a job for one approval after an administrator binds them. Each connector supplies only its own writes or watches; Clew coordinates their progress. [The job design](../architecture/working-across-connectors.md#jobs-facts-followers-and-one-approval) also explains the planned next proposal after a confirmed result.

A delegated interactive read does not establish background authorization. Figures and callbacks do not get session tokens. Approved writes and scans on a delegating connector get the person's token only while the session that approved or asked for them is active; otherwise a write remains pending with `needs-session` and Clew does not call the scan. Resolve the source's own background authorization before promising work that must happen while the person is away.

Keep deployment versions independent of the protocol number. The current manifest has no `version` or `deprecated` field. [Implementation status](../reference/status.md) is the guide to supported features.

## 8. Say what your rows are about

When your system knows something about a person or a unit Clew holds (a talk's state, today's absence, a unit's sick-leave rate), declare what the capability's rows are **about** ([D97](../decisions/D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md)). Clew then decides where they show. You never name a place and never change a page in Clew. [Entities](../architecture/entities.md) describes what Clew does with the declaration; the [protocol reference](../reference/connector-protocol.md#reads-and-actions-about-an-entity) lists the rules.

The appraisals fixture is the worked example. Its read about a person, from [connectors/appraisals/connector.mjs](../../connectors/appraisals/connector.mjs):

```js
const calendarDay = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 };
const instant = { type: 'string', format: 'date-time', maxLength: 40 };
const userName = { type: 'string', minLength: 1, maxLength: 512 };
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const STATE_WORDS = { missing: 'Saknas', booked: 'Bokat', held: 'Hållet' };

const KEYS_MAX = 200;
export const PersonInput = object({ keys: { type: 'array', items: userName, maxItems: KEYS_MAX } });
export const PersonOutput = object({
  rows: {
    type: 'array',
    maxItems: KEYS_MAX,
    items: object(
      {
        key: userName,
        state: { type: 'string', enum: Object.values(STATE_WORDS) },
        at: { anyOf: [calendarDay, instant] },
        overdue: { type: 'integer', minimum: 0 },
      },
      ['key', 'state', 'overdue'],
    ),
  },
});

// In manifest.capabilities:
{
  name: 'appraisals.person',
  kind: 'read',
  title: 'Utvecklingssamtal',
  description:
    'Var varje medarbetare som du är chef för står i den öppna omgången utvecklingssamtal, och hur många åtgärdspunkter som är försenade.',
  model: false,
  scope: { roles: ['manager'] },
  about: { entity: 'person' },
  // Only the manager's reports are asked about (D117); the system still answers only for those it has them as manager of.
  person: { admits: ['managed'] },
  input: PersonInput,
  output: PersonOutput,
  view: {
    kind: 'list',
    title: 'state',
    empty: 'Ingen av dem är med i omgången.',
    fields: [
      { key: 'state', label: 'Samtal', format: 'status', tones: { Saknas: 'warn' } },
      { key: 'at', label: 'När', format: 'instant' },
      { key: 'overdue', label: 'Försenade', format: 'number' },
    ],
    open: { capability: 'appraisals.commitments', title: 'Åtgärdspunkter', params: { person: 'key' } },
  },
},
```

What each part buys:

| Part | What Clew does with it |
|---|---|
| `about: { entity: 'person' }` on a read | A section "Utvecklingssamtal" on the opened person, captioned with the connector's `source` ("Samtalssystemet"); once an administrator chooses to, a lens under "Visa" on Personal and one of its fields as a column on "Alla" |
| The `list` view | How the section, the lens and the column draw the rows; a read about an entity must declare a table or a list |
| `tones: { Saknas: 'warn' }` | A row whose talk is missing gets a mark under "Just nu", where the read is a lens |
| `person: { admits: ['managed'] }` | Who Clew may ask it about: only the caller's direct reports, never the caller or a colleague ([D117](../decisions/D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)) |
| `open` with `params: { person: 'key' }` | The fuller read under the section and on the person's page |
| `model: false` | Required: a read about an entity is never a model tool |

The handler answers one row per key it knows, each carrying `key` as Clew asked it, and nothing for an unknown key or a person outside the caller's scope in your system. Compare a person's key without regard to case and in its composed form (NFC), as Clew does. A user name is not a lasting key: the provisioner can rename a person, and an organisation may give a leaver's name to someone else later. Clew keeps its own records by the person's id and always asks with the name the person holds now ([D122](../decisions/D122-clew-keys-its-own-records-about-a-person-by-the-persons-id.md)), so answer for whoever holds the name now. If your system keys people on the user name, move a person's records to the new name when they are renamed, and move a leaver's records off the name before it is given to someone else, as the provisioner moves the name off the leaver's row in Clew. The [protocol reference](../reference/connector-protocol.md#reads-and-actions-about-an-entity) says what a rename and a reuse do to rows and actions. The caller's own user name is `actor.userName` in the verified assertion; the fixture uses it to find the manager. Beside `rows` an output may declare `heading` and `note`, two strings Clew draws over the lens.

A scan's card row can name a person too, with `subject: { entity: 'person', key: <user name> }`, and Clew resolves the name each time the rows arrive. Give each draft `occurrences` with a `revision` that changes when the work changes ([Actions and receipts](actions-and-receipts.md#scan-an-occurrence-into-a-card)). A draft without them is revised by Clew from what your scan wrote, the user names in its rows included, never from the rows as Clew resolved them. So a rename, a reused name or an erasure in Clew's directory rewrites the card's rows without counting as new work: the card is not reopened, a snooze holds and nothing is delivered again. A user name your scan changes in a row is a change of the work, and the card comes back.

**Say who it may be asked about.** `person.admits` lists the relations Clew may send keys under: `self` (the caller), `managed` (the caller's direct reports: the people whose current employments name the caller as manager, [D147](../decisions/D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md), never someone who also manages the caller) and `colleague` (anyone else active in the organisation); a read about a unit says `unit.admits`, `manages`, `member` or `below` (a unit led by a manager who reports to the caller, wherever it stands in the tree), and in `unit.identifiers` the types of identifier it reads for each unit, such as the code your system books a unit's costs on ([D148](../decisions/D148-a-unit-carries-the-identifiers-other-systems-know-it-by.md), [Authorization](authorization.md)). Without it Clew sends `self` and `managed` only. Clew resolves every key against its own directory before the call, on every path, a page, a card, a tool or another connector's callback: a key outside what you admit never reaches you, and `about` in the request body, which the verified assertion binds, tells you each key's relation, so you can answer the caller's own row differently from a report's without a copy of the organisation ([Authorization](authorization.md#reads-about-a-person-or-a-unit)). Keep narrowing as the person in your own system; a relation is Clew's floor, not your permission. A read that is not about a person but takes one person's user name declares the property too: `appraisals.commitments` says `person: { param: 'person', admits: ['self', 'managed'] }`. The read a section's row opens with the row's `key`, and a `<id>.commitments` read's `person`, are treated as naming a person even when they do not say so, and every input that names someone must be a plain string property of the input schema, or the manifest is refused.

An action about a person names the input property that takes the key, and requires nothing else that it does not ask the person for ([section 9](#9-ask-the-person-and-say-what-a-write-will-do)). The HR fixture's `hr.prepareAbsence` ([manifest](../../connectors/hr/manifest.mjs)) declares `about: { entity: 'person', param: 'person' }` with an input that requires only `person`; it shows as "Registrera frånvaro" in a manager's menu on a person. Clew starts it with `{ person: <user name> }`, the name the person holds then, without the model: a propose answers a `ThreadDraft`, which becomes the manager's card, and an execute is a card whose button is the human decision. The execute's card keeps the person's id; the decision puts the user name the person holds then in the approved input. If that name belongs to someone else, or to nobody, by the time the write is sent, nothing is sent (`subject-changed`). When no send had been recorded before, the execution is `failed` and the manager decides again. When a send had already been recorded and reading it back found nothing, it is `unknown`: it is not sent again, and the outcome is checked in your system. Either card opens on its own page once the action dialog's last button is pressed, with the page the action was started on as its way back; nothing exists before that button ([Where things open](where-things-open.md)).

For values drawn in a column or a section, three view options help: the `tones` key `*` warns for any present value ("2 försenade") while an absent one stays neutral; `beside: true` draws a field on the line of the one before it ("Bokat", "tors 12 nov kl. 09:00"); `compact: true` marks the one field that says the row in one value where there is room for only one ("Inte bokat").

**The protocol.** Declare `"protocol": 1`, the only version until the first release, when the contract changes in place ([D129](../decisions/D129-the-connector-protocol-is-1-and-changes-in-place-until-the-first-release.md)). Who may be asked about, `about` in the request body and the assertion's binding to its body ([D117](../decisions/D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md)) are part of it: validate request bodies against the published schema (its `CallRequest` has `about`), copy the verifier and hand it the request (`verify(token, key, request)`), and make every input that names a person a plain string property. The [protocol reference](../reference/connector-protocol.md#contract-changes) lists what a connector must do.

**Preview it.** Open `/protocol/preview` on a running instance and paste the manifest or choose its file. The page posts it to the dry run and shows every problem placed in the document, where each capability about an entity would show, who would see it there, and the row mark, the section and the menu drawn with sample rows. The samples are made from your declaration; nothing is called. The same answer comes from `POST /api/protocol/manifest?id=<id>` as `places`, `audience` and `samples`.

**Check it.** The conformance check asks every read about an entity with an unknown key and with the same keys asked by the check's own people on a unit no installation has, and expects no row and no error. Give it real keys and a person who may see them to check the rows too:

```sh
docker exec -w /workspace clew-app-1 bun scripts/connector-check.ts http://appraisals:4051 --id appraisals --secret <transport key> --keys anna,erik --as hillevi
```

`--keys` are user names (or unit ids) asked in one batch; `--as` is the user name of a person in that installation's directory to sign the batch as. With `--as` the batch passes the installation's own rule of who may be asked about, so a key that person may not ask about is left out as Clew leaves it out, and the body carries each key's relation. Without `--as` the batch is signed as the check's own manager and vouches for no key, so nothing real is sent; without `--keys` the rows are not checked. The unknown key and the keys of another unit are sent straight to your service, past the rule and with no `about`: answer them as no row. The check also lists what each capability that names a person admits, and warns when it declares nothing.

`--as` signs that person's identity as Clew signs it (id, name, unit, role and user name, from their current grant), valid for two minutes, on each read about an entity, for the batch of `--keys` and for the unknown key asked after it. The out-of-scope probe and every other request stay signed as the check's own people. When your manifest declares `uses`, each assertion signed as the person carries a callback grant for the connector `--id` names. Your service and the system behind it cannot tell these reads from the person's own and record them as theirs. Use a test installation or a test account, never a real colleague. `--as` therefore requires `--id`, the id your service was registered under in that installation, never one of Clew's own connectors, and checks the service only at the address it was registered at, so the checked service cannot choose the audience or the connector a callback is for. Before the first signed request the script writes one audit row: `connector.checked_as`, actor `operator:cli`, about `person:<id>`, with the connector's id and counts only, never the user name or the keys. [Testing and deployment](testing-and-deployment.md#live-conformance) lists what it refuses.

**Place it.** Registration places nothing. An administrator offers the read as a lens and chooses a column on the connector's page under Administration › Anslutna system, in "På Personal och andra listor".

Not available: a read about an entity is never offered to the model, the entity kinds are `person` and `unit` only, and a page inside Clew where the person writes (`about.page`) is for Clew's own domains.

**An action about one of your own records.** A propose or an execute may instead be about one record of one of your reads, a request, an invoice, a booking ([D137](../decisions/D137-an-action-says-which-record-it-is-about-and-the-assistant-fills-in-the-actions-of-what-stands-open.md)): `about: { record, params }`. `record` names a read of your manifest whose view draws one record (`record`, `detail`, `text` or `document`, never a `table` or `list`), and `params` maps the action's input properties to that read's input properties, the way a view's `open.params` does for a row. The service-desk fixture's `servicedesk.comment` ([manifest](../../connectors/servicedesk/manifest.mjs)) is "Lägg till en kommentar" on a request the person made:

```js
about: { record: 'servicedesk.request', params: { ref: 'ref' } },
asks: [{ kind: 'long-text', property: 'text', label: 'Kommentar', required: true }],
effect: 'servicedesk.commentEffect',
```

Clew draws its button under the title of the request's page, for a person who may call it and who can read that request: Clew makes your read with the page's input, as the person, before it lists the action and again before it starts it, so a record your system does not answer them for has no actions. A list's rows get no menu. Clew fills `ref` from the page, asks for the text and runs the action as an action about a person runs: a propose becomes the person's work item, an execute runs after their decision, through the execution ledger. The action is never a model tool; the assistant may fill in the text for the request that stands open beside it, and the person sends it. Your input requires nothing but what `params` fills and what you ask, no ask names a property `params` fills, and you still check, as on every call, that the person may act on the record the input names: the fixture answers a comment on someone else's request as not found.

## 9. Ask the person, and say what a write will do

Some writes need something only the person knows: when a talk is held, where, what to tell the employee. Declare it on the capability as **asks**, and Clew draws them as the first step, "Uppgifter", of one dialog wherever the action can be started: a work item's button, a person's or a unit's page, the row menu on Personal. Declare an **effect** on an execute, and the dialog's last step, "Det här händer", shows what your system will do with exactly those answers before anything is sent ([D112](../decisions/D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md)). You never send a form or markup.

The HR fixture's `hr.bookTalk` is the worked example, from [connectors/hr/manifest.mjs](../../connectors/hr/manifest.mjs):

```js
const talkInput = object(
  {
    refs: array({ type: 'string', pattern: '^hr:emp:' }),
    when: { type: 'string', format: 'date-time' },
    place: { type: 'string', maxLength: 120 },
    message: { type: 'string', maxLength: 400 },
  },
  ['refs'],
);

// In manifest.capabilities:
{
  name: 'hr.bookTalk',
  kind: 'execute',
  title: 'Boka samtalet',
  description: 'Registrerar ett omtankesamtal i personalsystemet.',
  model: false,
  scope: { roles: ['manager'] },
  execution: deduplicated,
  input: talkInput,
  output: executeResult,
  asks: [
    { kind: 'meeting', property: 'when', label: 'När', required: true, durationMinutes: 45 },
    { kind: 'text', property: 'place', label: 'Plats', required: false },
    { kind: 'long-text', property: 'message', label: 'Meddelande till medarbetaren', required: false },
  ],
  effect: 'hr.bookTalkEffect',
},
{
  name: 'hr.bookTalkEffect',
  kind: 'read',
  title: 'Det här händer när samtalet bokas',
  description: 'Vad bokningen av ett omtankesamtal gör i personalsystemet, utan att något skrivs.',
  model: false,
  scope: { roles: ['manager'] },
  input: talkInput,
  output: effectOutput, // { rows: [{ label, detail?, source? }], undoMinutes? }
},
```

What each part buys:

| Part | What Clew does with it |
|---|---|
| `kind: 'meeting'` with `durationMinutes` | "När": three free times of that length from the manager's own calendar, "Annan tid", and the chosen day drawn underneath. The answer is the start as an ISO 8601 instant, never in the past. Clew reads nobody else's calendar and writes nothing to a calendar: the time reaches your system only |
| `kind: 'text'`, `'long-text'` | A field and a text area, trimmed; an optional one left empty is not sent |
| `kind: 'date'`, `'choice'` | A day as `YYYY-MM-DD`; one of the property's `enum` values, each named in `options` with a Swedish label |
| `required` | The person must answer before the last step. `true` whenever your input schema requires the property |
| `effect` | "Det här händer": Clew posts your read as the person with exactly the input the execute would get and draws its rows; `undoMinutes` says how long Ångra lasts. Without it the dialog names your `source` and shows the `description` |
| `undo` | On an `execute` whose write can always be taken back: `{ capability, minutes }` names the execute of yours that undoes it and for how long. Declare it only when that holds whatever the input; every result must then name that `undoCapability` and at least those `undoMinutes`. Only an execute that declares it can be switched on by an administrator as "Får utföras av assistenten" (below) |

**An action the assistant may carry out alone.** By default every write waits for a person. An execute that declares `undo` gets a switch on Administration › Anslutna system, on your connection's tab Funktioner: "Får utföras av assistenten", off until an administrator turns it on for that one action ([D176](../decisions/D176-one-assistant-over-one-catalogue-an-entrance-sets-out-what-the-assistant-also-reaches-and-min-ai-is-its-window.md) item 8). Switched on, Clew's assistant may carry the action out for the person who asked it to, when it has an answer for everything the action requires: the server decides it as that person through the same ledger as a person's own decision, so your connector gets the same call with the same assertion and cannot tell the two apart. The person gets a receipt with Ångra in the conversation, and Ångra is your undo execute called as them. An execute with `review` is never carried out this way. Do not declare `undo` for a write that tells somebody something, that overwrites what was there, or whose undo can fail for some inputs: an action without the declaration cannot be switched on, and that is the protection a sensitive action has. The loader refuses `undo` on anything but an execute, an undo that names the execute itself or something that is not an execute of yours, and minutes outside 1 to 1440.

Only the asks an action does not already fill are drawn: on the rehab card the rows give `refs`, so the manager meets "När", "Plats" and the message; on the leave card the button's own `input` gives `decision`, so "Godkänn" asks only for the optional comment (`hr.decideLeave` asks for `comment`). An answer to anything not asked is refused, so a person cannot change what the work item fixed. When the manager presses the last button, Clew validates the merged input against your schema, records the answers in the audit row with the approved intent, and your execute receives them in `input`, under its operation id, like any approved write. Store what you are given: the fixture keeps the place and the message with the talk.

**Suggest what you already know (D162).** A work item's action may carry `suggested`: for a property the person is asked for on that action, either `{ value }`, the one answer, or `{ options: [{ value, label }] }`, 2 to 25 answers the person may mean, with `more: true` when you know more than you send. One answer opens the field filled in, and the assistant's draft takes it where the person said nothing; the person can change it, and what they or the assistant said is never replaced. Options fill nothing in: the assistant is told to ask which, and a `text` ask shows them as the field gets the focus, while anything else the person types is still an answer. `servicedesk.reportFault` suggests the reporter's own computer, when the fault is said to be their own computer's. Clew refuses a suggestion on a read, for a property the action does not ask for (give a fixed value in `input` instead), with both or neither of `value` and `options`, or with an option twice. Suggest only what is the person's own to see: the value reaches their form and, when the assistant prepared the item, the model.

**Let a text be searched (D163).** A `text` ask may name a `search`: a read of your connector with `model: false` that takes `{ query }` and answers `{ options: [{ value, label }], more? }`, at most 25, the best first. Clew calls it as the person while they write, from two characters on, and once for an answer the assistant passes on. Asked for one of its own labels, whole, it answers that one: the label is what the person was shown, and the assistant passes it on when they say yes to it. Answer an empty list when nothing matches, and keep what you search in memory: it is asked at every pause in the writing.

The effect read answers as the write would check (the fixture refuses an employee outside the manager's unit) but writes nothing, and declares `model: false`; its input schema is the execute's own. A write without asks whose result can be undone stays one press. `confirm` and `review: "each"` on a work item's action still apply: a reviewed action keeps its review, and a `confirm` on an action that opens the dialog is shown on Det här händer instead of a second dialog.

What the person sees ([where things open](where-things-open.md#asks-and-effect) has the whole list): the dialog opens at "Uppgifter" when an ask is required and at "Det här händer" when none is, so "Godkänn" with its optional comment is two presses. "Det här händer" lists the values, then your effect read's rows with the system each is written in, and "Du kan ångra i 10 minuter." from `undoMinutes`; nothing can be sent until your effect read has answered. A refusal whose sentence starts with an ask's label (Clew's checks of the answers do, and a source's own refusal may) is shown on that field with the focus there, so write yours that way: "Plats: rummet finns inte." An execute about a person or a unit starts its work item first and takes the answers at its decision; a propose about one takes them when it starts.

The loader refuses an ask on a read or a follower, an ask that names no property of the input or the entity's key, a kind that does not fit its property, an optional ask for a property the input requires, and an `effect` that is not such a read. An action about a person may now require more than the key, as long as it asks for it. The [manifest preview](../reference/connector-protocol.md#served-by-the-instance) shows, for every propose and execute, where a person can start it, which steps of the path it draws and who fills each property of its input; the [field reference](../generated/manifest-reference.md) has every rule.

## 10. Make your reads work in the chat

A read with `model: true` is a tool the assistant may call for the person who asks. You write no model code: Clew derives what the model reads, the card under its answer and the source line from what the read already declares, the same way for every connector ([capability surfaces](../architecture/capability-surfaces.md#what-the-model-reads-of-a-read)). What to declare so it works well, using fields that exist:

| Declare | What it buys in the chat |
|---|---|
| A `view` | The model reads each row as the person would: your fields' Swedish `label`s as keys, statuses as words, numbers with their `unit`, dates written out ("27 november 2027", "måndag 16 november 2026 kl. 09:00"). Without one the model reads your output's own keys, less refs, ids and links. A `table` or `list` is also the card drawn under the answer |
| `format` on every date, moment, number and status field | A `date` or `instant` reaches the model in Swedish words and unambiguous, never as `2027-11-27` or a UTC instant; a `status` value reaches it as the word the page shows |
| `title` and plain text fields that name the row | The card shows the rows the answer is about: a row is matched when the answer writes the values your view draws as text (its title first), so name rows the way a person would write them. A number, a date or a status never ties a row to an answer |
| `ref` on a `table` or `list` | The card finds the rows the answer named again when it is read later, even when their values changed. Without it a row is recognised by what the view draws of it |
| `subject` on rows that name a person or a unit | The name in the row leads to the person's or unit's page, in the card under an answer too, and only there; a row's `open` read is then a link of its own beside it, named with the read's title. The model reads the key ("Användarnamn", "Enhetens id") that a read about one of them takes |
| `open` on rows that have a read of their own | The name in the row opens that read; a row that also names a person keeps the person as a link of its own |
| `byKey` on a table of people that is your read about a person asked for everyone | Where an administrator offers that read as a lens, an answer's "Visa allt", a figure and a standing read open Personal's tab for it instead of a page of their own ([D127](../decisions/D127-a-read-can-say-its-rows-are-a-read-about-people-asked-for-everyone.md)); the model still calls your read |
| Input properties that narrow the read (a person, a query) | The model can set them from the question; the card is drawn with the same input |
| `modelReads: "summary"` | The model gets only how many rows are shown, never their content; the card is always the whole view. Use it for rows about people's health or anything else the model should not read |
| `opens` on an area's figure | The figure is drawn as a line above a card of the read it opens, and only that read's, when the card is the read as a whole |

Do not ask the model for a source or a time in your descriptions: the transcript names the systems the turn read, by your manifest's `source`, and when. Write the `description` for the model in Swedish, saying what the read answers and what its input takes; Clew adds "Källa: <your source>." to it.

A person may reach more reads than one step of a model turn carries (25 tool definitions, `TOOL_BUDGET` in [`catalogue.ts`](../../apps/server/src/assistant/catalogue.ts)). Then your read may stand in the prompt's index by its `title` alone, and the model finds it with `clew.find`, which searches a read's `title`, your `source`, its capability name and its `description` by words. So name in the title and the description the questions the read answers, in the words a person would ask them with ("sjukfrånvaro", "semesterdagar kvar"), not only your system's own terms ([the assistant and the catalogue](../architecture/assistant-and-catalogue.md#keeping-the-models-tool-list-short)).

## 11. Offer tools a person runs

The tools profile ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md)) is for a system that has tools of its own: a form someone fills in, perhaps with files, that your system runs and answers with text, a document or a value. Clew draws the page from your declaration, a person's press starts the run as that person, and nothing of the run is kept in Clew: no value, file name or result in its database, a log line, a trace, a metric or a conversation. Clew's audit row says who started which tool and version, the run and how it ended. Clew's model starts no run and reads no result. It is told a tool's `name` and `description` and your `source` (from `list` when it searches for a tool with `clew.find`, from `describe` when the tool stands on an entrance open beside the conversation) and says which tool fits, so write the description as what the tool is for. When the person wants the tool filled in, the model is also given the tool's form from `describe` (`clew.prepare`): each field's `name`, `label`, `help`, kind, bounds and options, and your file slots' labels, never the `version`. It fills in what the person said, Clew checks each value against the field, and the person's own page opens filled in for them to check and press "Kör". So write a field's `label` and `help` so that someone who has not seen your system knows what goes in it, and an option's `label` as the word a person would say. An administrator who closes your connector, your `list` read or your `describe` read to the assistant closes this too ([a prepared tool start](../reference/status/assistant.md#a-prepared-tool-start)).

Declare the field at the root of the manifest, naming three of your reads, each `model: false`:

```json
"tools": { "list": "flows.tools", "describe": "flows.tool", "result": "flows.toolResult" }
```

| Read | Input | Answers |
|---|---|---|
| `list` | `{}` | `SourceToolsOutput`: at most 100 tools the person may run now, each `ref`, `name`, optional `description`, `personal` (the person's own tool, not shared with them), `model` (a step calls a model) and `kept` (your system keeps the run) |
| `describe` | `{ tool }`, a plain string property, nothing else required, no view | `ToolDeclaration`: `ref`, `version`, `name`, optional `description`, `model`, `kept`, `fields`, `files` and `answer` |
| `result` | `{ run }`, the same, no view | `ToolResult`: `{ text }` (Markdown), `{ value }` or a `DocumentBundle` whose `ref` is the run |

Who may call `list` is who has tools: its scope, an administrator's switch on it and the connector's audience decide, and a tool published or withdrawn in your system needs no new manifest. Clew checks a tool placed somewhere with `describe`, never by looking for it in `list`. The three reads, and the four routes below, are called with no callback grant whatever `uses` says, and with the person's own token when the manifest declares `delegation`. Clew reaches the three reads only where it checks their answers against the profile: no person's own read, view, menu row, model tool or other connector's callback can name them, and to all of those they answer as a capability that does not exist. An administrator still sees them on the connector's page and can switch them off.

**The declaration.** A form has at most 30 fields of seven kinds, each with a `name`, a Swedish `label`, an optional `help` line and `required`: `text` (a string of at most 4000 characters), `long-text` (at most 20 000; declare it when your form does not tell a line from a paragraph), `date` (`YYYY-MM-DD`), `number` (a JSON number, optional `minimum`, `maximum` and `integer`), `choice` and `choices` (2 to 50 `options`, each a `value` and a Swedish `label`; one value, or an array of values) and `list` (at most 50 strings of at most 400 characters). Files come in at most 5 slots, each a `name`, a Swedish `label`, `required`, `maxFiles` (at most 10), `maxBytes` (at most 25 MiB) and `mediaTypes`. A field's and a slot's names are unique together. The `answer` is `{ "kind": "text" }`, `{ "kind": "document", "mediaTypes": [...] }` with PDF and Word only (and then the manifest declares `documents: true`), or `{ "kind": "value", "view": "detail" | "table", "schema": {...} }`. A value's schema is a closed part of JSON Schema, which Clew checks itself and never compiles: for `detail` `{ "type": "object", "properties": {...}, "required"?, "title"?, "description"? }`, each property `{ "type": "string" | "number" | "integer" | "boolean", "title"?, "description"? }`, at most 50 properties named by letters, digits, `_` and `-`; for `table` `{ "type": "array", "items": <such an object>, "maxItems"?, "title"?, "description"? }`, with `maxItems` at most 500. No other keyword, at any depth: no `pattern`, `format`, `enum`, `$ref`, `allOf`, `patternProperties`, `additionalProperties` and no nesting. A property that is not required may be left out of a value or be `null`. Clew refuses a declaration over these bounds as your connector failing, so list only tools whose form fits; `toolDeclarationProblems` in [tools.ts](../../packages/contracts/src/tools.ts) says why one does not.

**A run** has routes of its own; it is not an `execute`, and there is no approval step:

| Route | Body | Answer |
|---|---|---|
| `POST /clew/tools/run` | `ToolRunStartRequest`: `{ actor, run: { tool, version, values, files? } }` with `X-Clew-Operation-Id` | `ToolRunAnswer`: `{ run, state }`, `running`, `done` with its `result`, or `failed` with a `code` |
| `POST /clew/tools/run/state` | `ToolRunRequest`: `{ actor, run }` | `ToolRunState`: `{ state, code? }` |
| `POST /clew/tools/run/release` | `ToolRunRequest` | 204, nothing |
| `POST /clew/tools/files` | The file's bytes, `application/octet-stream` | `ToolFileAnswer`: `{ file: { ref, size, sha256 } }` |

- A start is safe to repeat: its `X-Clew-Operation-Id` is also the assertion's `operationId` claim, and the same id must give the same run, but only for the same person, the same tool and the same values. A repeat of the id by another person, or with another tool or other values, is refused, `invalid` or `not-found`, and never carries the first run or its result.
- `run.version` is the version Clew drew the form from. When the tool has been published again since, answer `invalid` (HTTP 400) and run nothing; Clew reads the declaration again and tells the person the tool has changed. A refusal of the values is `invalid` with `fields`, each `{ name, message }` with a Swedish line Clew draws at that field (`ToolRefusal`).
- Wait at most 8 seconds for the run to end before you answer a start. After that Clew asks for the state at most every 2 seconds, for at most 10 minutes from the start. `failed` carries `invalid`, `denied`, `unavailable` or `unknown`; a queue is `running` and a cancelled run `failed`. There is no cancel.
- While a run is `running`, its start's answer and each state answer may say how far it has come ([D179](../decisions/D179-the-tools-profile-a-connector-lists-declares-and-runs-tools-as-the-person-and-clew-keeps-nothing-of-a-run.md), amended 2026-12-03): `progress: { done, of, label? }`, `of` from 1 to 50 steps and `done` from 0 to `of`. `done` never goes down and `of` never changes during one run. `label` is your own name of the step now running, as the tool's author wrote it: plain text of at most 120 characters, trimmed, with no control or invisible character, and never anything of the run's content, no value, no file's name and nothing a model wrote. `done: 0` without a label is a run waiting to start. Clew draws it as one line and a progress indicator and keeps none of it. Never send it beside `done` or `failed`: that answer is refused as out of the profile's shape. A source that cannot say sends none, and nothing changes.
- Answer the state, the result, the release and a document of a run only to the person who started it; answer anyone else `not-found`, as if the run did not exist.
- Clew sends `release` for a tool that is not `kept`, once a text or a value has reached the person's browser, and for documents when the person leaves the result or starts the tool again; never for a kept run. Erase the values, every step's result, the result's files and the files handed in at the release, and at the latest 15 minutes after the run ended; afterwards the run answers `not-found`. Keep an audit of who, which tool and version, when and the outcome, with no content.
- A file's bytes are the body of `/clew/tools/files`, never base64 in JSON. The assertion's `body` claim is the SHA-256 of the bytes and its `file` claim names the tool, the slot, the file's name and its media type: take them from the assertion and nowhere else. Clew has checked the size and the type against the slot and waits 60 seconds for this route. The reference you answer holds for the same person and tool, in one start; erase a file no run took. Digest the bytes as they arrived, never the body read as text, which bytes that are not UTF-8 do not survive. The [verifier](../../connectors/hello/verification.mjs) every example carries does this for every route: on `/clew/tools/files` it requires the `file` claim, refuses one on any other route, and hands it back with the actor as `actor.file`. The [communication fixture](../../connectors/communication/README.md#tools-d179) serves the route: its summary takes a text file or a PDF.
- A document of the result is fetched through `POST /clew/documents` (D79), with the `result` read as the request's `capability`, `{ run }` as its `input` and the run as its `ref`, so keep the result readable from `done` until the release.

`bun scripts/connector-check.ts` lists the tools for its two people and checks the declaration of each (at most 20). It then starts one run of a tool that takes no file, with its own sample answers: a tool that is not kept when you list one, otherwise a kept one, either way one without a model first, and it says which kind it ran. The same operation id must give the same run, and the same id from the check's other person, or with other values, must be refused (`invalid` or `not-found`) and never answer the run. A version that is not the published one must be refused `invalid`. The check's other person must be answered `not-found` for the run's state, its result, its document and its release, and that release must erase nothing. When the run says how far it has come, every progress must be in shape and only beside `running`, `done` must never go down and `of` never change; one that says nothing passes. Once the run is `done` its result must have the profile's shape and its document must reach its starter; a run that does not end within 30 seconds is a note, not a failure. A released run of a tool that is not kept must answer `not-found` for its state, its result and its document. A kept run is released too and the release must be answered 2xx, but that case is skipped, as the output says, and the check's kept run stays in your system after the check. Every other run the check learns of is released, one whose answer Clew withheld included. A source that refuses the samples is not failed for it; the runs are then not checked.
