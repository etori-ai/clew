# servicedesk: a generic IT service desk, as a fixture connector

A municipality's IT service desk as the development stack and the unit suite meet it: what a person ordered or
reported and waits for, a comment the person adds to one of their requests from its page, an order placed for a
person from the desk's catalogue, and the equipment the desk has registered to a person. A kind of system, not a product (D52); every request and device is made up. An independent Node
service behind the connector protocol that imports nothing from the rest of the repository (D21); the shape is
[incidents](../incidents/README.md)'s, with the same store and switches.

It is the first connector to answer the requests profile (D123): Clew lists its `servicedesk.requests` with every other
such read as `clew.requests`, "Beställningar och felanmälningar" on Hem.

The development stack's boarding layers (D124, `scripts/boarding-development.ts`) name two of its capabilities as what an
item is done with: `servicedesk.order` with the catalogue's item (`servicedesk.order?item=laptop`, `access-card`,
`system-access`), which the item's row on a plan starts for the plan's person on the same path the person's page uses,
and `servicedesk.equipment`, which the row of "Lämna tillbaka utrustning" opens with the person. The names are data in a
layers file; nothing of Clew imports the connector, and an order placed does not tick the item.

## Capabilities

| Capability | Kind | What |
|---|---|---|
| `servicedesk.requests` | read, the `requests` profile | The asking person's own orders and fault reports as `RequestRow`s: open ones and those closed in the last 30 days. Input `{}`. The label is the desk's number and the type ("SD-26110041 · Dator, Beställning"), never a subject, a description or a name. A row opens `servicedesk.request`. |
| `servicedesk.request` | read, detail | One request with its free text (subject, description, the desk's latest note, the person's own latest comment), the person's own only; anyone else's is not found. `model: false`, opens in the panel. |
| `servicedesk.comment` | execute, about a record | "Lägg till en kommentar" on the page of a request the person made (D137): `about: { record: 'servicedesk.request', params: { ref: 'ref' } }`, so Clew fills `ref` from the request's page and asks for the text (`long-text`). A comment on anyone else's request is not found. Deduplicated by Clew's operation id and read back through `servicedesk.lookup` (D45); the desk also keeps the comment under the operation id. The request's read shows it afterwards as "Din senaste kommentar". |
| `servicedesk.commentEffect` | read | "Det här händer": the comment is added to the request, and which group sees it. Checked as the comment is, written nowhere. |
| `servicedesk.order` | execute, about a person | Orders a laptop, a phone, an access card or access to a system for the person: the caller themself, or a direct report of a manager (`person.admits: ['self', 'managed']`, D117). Asks what (a choice) and an optional message. Deduplicated by Clew's operation id and read back through `servicedesk.lookup` (D45); the desk also files the order under the operation id. The request is the caller's: it shows in their list and on their cards, and records who it is for by user name. |
| `servicedesk.orderEffect` | read | "Det här händer": what is ordered, for whom ("till dig", "till medarbetaren"), which group handles it and the day it is expected. Checked as the order is, written nowhere. |
| `servicedesk.lookup` | read | The read-back of an order or a comment by operation id, for the person who made it. |
| `servicedesk.person` | read, about a person | One row per key: how many devices are registered to the person, and how many orders for them are not delivered. Read about oneself, every such order counts; read by anyone else (a manager), only the orders someone else placed on the person's behalf, never what the person ordered for themself. A section on the opened person; its row opens the equipment. |
| `servicedesk.equipment` | read, list | The devices registered to one person: type, model, inventory number, since when. |

The area `it-service` ("IT-service") is everyone's. The scan gives one card per open request the person made: waiting on
"IT-servicedesken" while it is the desk's move, the person's own work when the desk waits for them (it asked something,
or a delivery is ready to collect), due on the day the desk expects it, with "Se beställningen" or "Se felanmälan" as its
one action. A card for an order placed for someone else names that person by key (`subject`), never by name. Every scan
is a complete observation, so when the desk closes a request its card resolves.

Who may be asked about is Clew's (D117): the order, its effect, the summary and the equipment answer only a person the
verified request's `about` vouches for as the caller themself or a manager's direct report. What a person made is
theirs: the list, one request and the read-back answer the caller and nobody else. The desk knows a person by their
directory user name (`actor.userName`); a caller without one is refused ("IT-servicedesken känner inte igen dig."): the
list and the scan answer a failure, never an empty list or a complete scan of nothing, which would say that they ordered
nothing and resolve every card they have, and an order is refused.

## The source port

`desk.mjs` is the port and the one place the desk's records become Clew's rows. The port speaks the desk's own records,
envelopes `{ Type, Data, Memo }` as a typical service-desk API answers them: a case (`Service Request` for an order,
`Incident` for a fault report) with its number, status, category, responsible group, the contact it is for, the requester
who made it and the requester's description in `Memo`, and configuration items with an inventory and a serial number.
`listRequests`, `getRequest`, `createRequest`, `findByReference`, `listEquipment` and `catalogueItem` answer promises;
the in-memory fixture over the connector's store is the full implementation, and a real desk is another one passed as
`createConnector({ desk })`: `pobDesk` is the second one, for what a person holds (below). A desk names the capabilities
it stands behind in `supports`, and the connector declares no more. `STATUSES` says what each of the desk's statuses
means for the person who waits.

The seeded records (`fixture.mjs`) are relative to the day the store is seeded, for the development directory's people:
Hillevi (a manager) has an order for Anna on its way, a fault report the desk waits on her for, a new request and a phone
delivered two days ago; Anna a fault report being handled; Hassan a phone ready to collect and a solved fault report;
Mikael a request being handled. Each of them, Erik, Maria, Johan and Karin has two to four devices.

## POB as the source

With `SERVICEDESK_SOURCE=pob` the desk is POB, Wendia's service desk system, read through its own API
([D151](../../docs/decisions/D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md)). `pob.mjs` is
the only file that knows POB's paths and field names, and it only sends `GET`. This is the first part of what D151
describes: **what a person holds and what a unit pays for, with prices**. The connector then declares six reads and
nothing else, worded as "IT-tjänster": no requests, no orders, no scan. The rest of the port (cases, orders, ending and
moving a service) is not built for POB yet, and [connectors/pob](../pob/README.md) is not yet folded in.

| Capability | What |
|---|---|
| `servicedesk.person` | The section "IT-tjänster" on a person's page: how many services, and their price for a year. For the person themself and for their manager |
| `servicedesk.equipment` | The list behind it: service, type, what the item is (its kind, article, designation and serial number), the item's number, whether POB says it is the person's own or shared, price, what the price is for, since when |
| `servicedesk.mine` | The page "Mina IT-tjänster" (`/tools/servicedesk.mine`), a record: the caller's own services with the key figures first (the price for a year, how many, how many types), then the same rows as the list. An administrator may put it under Verktyg |
| `servicedesk.costs` | The page "IT-kostnader" (`/tools/servicedesk.costs`), for a manager, a record: the key figures (the price for a year, how many services, how many with nobody registered, how many people), the price by type of service as bars, and one row a service, the dearest first and a sum last. Every unit Clew signed the caller as manager of, or one of them (`unit`). No person is named |
| `servicedesk.costsByUnit` | The page "IT-kostnader per enhet": one row for each of those units, with its cost centres, how many services, how many with nobody registered and the price for a year, and a sum when every unit has its figures. A unit's name leads to the unit, and its row opens "IT-kostnader" for it. A unit whose cost centre is still being read, one without a cost centre and one whose list may have been cut say so and carry no figures |
| `servicedesk.costsByPerson` | The page "IT-kostnader per person": the same cost centres by who each service is registered to, everyone POB has a service there for, the manager's people today or not. The name is POB's own; where POB's record carries an account, the name leads to that person in Clew for a reader who may open them. A record POB marks as no longer in use says so. Services with nobody registered are one row, and the sum is last |

**Who the person is.** POB takes one key and no person's token, so the connector is the trust boundary (D151 item 3,
`identity.mjs`). Its manifest declares `delegation`, Clew trades the person's session for a token bound to the
connector's audience, and the connector checks that token itself against the identity provider's keys: signature,
issuer, audience, expiry, and that its account is the person Clew signed its assertion for. Without it no call reaches
POB. Who may be asked about is still Clew's (D117): the caller themself, or someone who reports to them.

**Which records.** A person is the one customer record (`/customer`) whose account (`DomainUserId`) is theirs. POB keeps
the account with a domain before it (`DOMAIN\account`), so the record is asked for by how the account ends and compared
here; with `POB_ACCOUNT_DOMAIN` set, a record under another domain is not the person. Two records for one account count
as none: nothing is shown. What the person holds is the service agreements (`/sla`) whose customer is that record and
whose expiration date has not passed: the service, its type, the item it is for, its price and what the price is for.
Every agreement that comes back is compared with the record again, and one that cannot be read is an outage, never a
skipped row.

**A unit's cost centres** are the installation's to state (D151 item 5): `SERVICEDESK_UNIT_ACCOUNTS` maps a unit's id
to the responsibility numbers of its cost centres, and a unit without one is told so. A cost centre's id in POB is one
accounting string whose first group is that number, so the agreements are asked for by how the id begins and each one
is compared here: its first group must be the number, exactly.

**Which units** is Clew's to say (D151 item 4). The manifest declares `assignments` (D135), so a person who leads
several units is answered for each of them: every assignment with the manager's role, or the one unit of a person who
has one. A `unit` in the input is taken only when it is one of those, and anything else is not found; no page follows a
unit below the caller's own. A new manager of a unit reads its costs as soon as Clew has them as its manager, since
nothing here is kept by person.

**Who has left, and what a manager can order.** "IT-kostnader" has the key figure "Har slutat men kostar": what the
unit still pays for people POB marks as no longer in use, with how many they are. The figure is a link (D157) to
"Slutat eller bytt enhet" (`servicedesk.attention`), narrowed as the page is: a row for each of those services with
the service, who it is registered to, whether that person has left or belongs to another unit, the price and the cost
centre, sorted by the person with those who have left first. "IT-kostnader per person" lists the same people first
among everyone. A row of either opens "IT-tjänster på enheten" (`servicedesk.holder`): the services registered to that
person on that unit, who they are registered to, whether POB still has the person, and what is ordered. The row leads
there by a word of the connector's own (a hash of the unit and POB's record), so no address carries an account. The
page's heading names the unit and the count and never the person, since a work item started from it carries the
heading.

With orders turned on (`POB_ORDERS`), that page has two actions, both orders to the desk (D151 item 7):

- **"Säg upp tjänsterna"** for a person POB no longer has.
- **"Begär byte av kostnadsställe"** for a person POB still has, when the manager says they no longer belong to the
  unit. The desk moves the services to where the person belongs; the manager may add a message.

An order is one case in POB (`PUT /case`) that names the agreements; nothing on an agreement is changed. The case is
found again by a reference made from Clew's operation id before anything is created, so a decision sent twice makes one
case, and a connector that lost its log reads the case back. What was ordered is remembered in the connector's store,
so the page says "Beställt: Uppsägning …, ärende …" and the same service is not ordered twice; with the store in memory
that is lost at a restart.

**Who belongs to another unit.** POB keeps no cost centre on a person, but it keeps an organisation. Where the
installation says which of POB's organisations are which unit (`SERVICEDESK_UNIT_ORGANISATIONS`, the unit's id to
their numbers), a person POB has in another organisation is marked "Hör till <organisationen> enligt
IT-servicedesken": on their row of "IT-kostnader per person", where they stand after those who have left, on their
own page, and in the key figure, which is then "Slutat eller bytt enhet". It is read with the same call that says who
has left. A person POB has in no organisation is not marked, and neither is anyone on a unit the table does not name.
A move can still be ordered for someone POB has on the unit; the dialog then says so, and an order names the
organisation POB has the person in.

`POB_ORDERS=dry` walks the whole way without sending: the dialog and the receipt say "Provläge", every row is answered
as skipped, Clew says that the decision did not go through, and nothing is remembered as ordered. **Nothing here has
been sent to a real POB.** How a case is written (its fields, that `PUT /case` answers the case with its `Id`, that a
list can be filtered on the reference field) is assumed from POB's API description and marked ASSUMED in `pob.mjs`.

**One cost centre at a time.** "IT-kostnader" and "IT-kostnader per person" take an optional `account`, a cost centre's
responsibility number, and answer that cost centre alone; with `unit` too, it must be that unit's. Their answers carry
`choices`, the cost centres of the units asked for (each named with its unit where there are several), and the views
bind a choice to `account` with them (D156), so the page has "Alla kostnadsställen" and each cost centre to choose
under its title. A manager with one cost centre gets no choice. A cost centre of no unit Clew signed the caller as
manager of is unknown, as a unit that is not theirs is.

**Several cost centres take time.** They are read one at a time, a cost centre can take five seconds and Clew waits
twenty-five for this connector, so a page waits for all of them and answers after twenty seconds with what it has: a unit still being read says "Hämtas
fortfarande" and the sum is left out. The units are read in turn, each whole (its cost centres, then the records of the
people on them) before the next begins, in as many lanes as `POB_IN_FLIGHT` allows: asked for all together, every
unit's first call stood before any unit's last, so no unit was whole until the last cost centre was read and a page
over three units had nothing to show in the seven seconds it then had. The read goes on and is kept, so the page asked again has it. The pages of
services show the units that are read and say what is missing: "IT-kostnader" is titled "2 av 3 enheter", names the
units still being read under "Hämtas fortfarande", and every key figure, the bars and the sum say how many of the units
they are over; "IT-kostnader per person" has a row for each unit still being read and no sum. With no unit read yet
they answer that the desk does not answer, since there is nothing to show. A cost centre is read once for everyone who asks within five minutes, since POB answers about
eighty agreements a second and a page waits for the read; what a person holds is kept as long.

**A group of people is two calls, not two a person.** A page about many people, such as Personal with "IT-tjänster"
chosen, asks `servicedesk.person` about all of them at once. POB reads several conditions on one field as "any of
them", so the connector finds the customer records of up to fifty accounts in one call and their agreements in a
second, and a person asked about alone goes the same way.

**What an item is** comes from the item itself (`/configurationitem`, asked for by id, fifty in a call): the kind of
thing, the article, the serial number, a short designation and POB's mark of personal or shared. The designation is
shown only when it is one word of letters and digits. An item's free-text description is never read: it says where the
item stands and often names a person.

**Whose a service is.** The person on an agreement is its customer, which POB labels as the contact person. Against a
running POB the account led to the record with the person's own name in every case that could be compared (41 of 44
the same, 3 with one of the two names the same, none another), and the customer on an agreement was the contact on
its item wherever both were there (148 of 161; in 9 only one of them was, in 4 neither). An item's physical contact
was set on 17 of the 161 and was another record in 2. So a service is shown on the person POB holds as its contact:
for equipment that is shared, that is whoever stands as contact, often a manager, and only 33 of the 161 items said
whether they are personal or shared.

**Completeness.** POB's list answer does not say that it was cut, so one row more than `POB_LIST_LIMIT` is asked for.
A list that may have been cut is not shown and not counted, a cost centre's included (`POB_UNIT_LIST_LIMIT`). A sum
is there only when the list is whole. On a person's page it also needs every agreement to have a price for a year. On
the cost pages the sum is over the services with a price for a year, and the row says how many have another price
and are left out. A group whose agreements together fill `POB_UNIT_LIST_LIMIT` is an outage for the question, since which of them
lost rows cannot be told.

Seen against a running POB 2.3 in a test environment (2026-11-27), by `GET` only:

- The key goes in `Authorization` as `POBApi <key>`. Resource names are singular (`/customer`, `/sla`).
- A list is a bare array of `{ Type, Data, … }`; every value is a string; a reference is `{ Data: { Id, … } }`; an
  amount has a decimal comma; a time has no zone. `filter=Field=value`, `%` for "anything", follows a join
  (`Customer.Id=…`); `fields` names what is answered.
- An agreement carries `Price`, `ServiceMaster` (the service), `ServiceType`, `ConfigurationItem`, `Customer`,
  `StartDate` and `ExpirationDate`. The enumeration of periods (`/enum/SLM.Periods/`, a constant of the product) is the
  table in `pob.mjs`.
- A cost centre's id is one accounting string of fixed width, and a unit's responsibility number of eight digits is
  its first group. One cost centre of 354 agreements, 180 of them not ended, answered in under five seconds.
- A field of a referenced record cannot be asked for (`fields=Customer.DomainUserId` is ignored), so an agreement read
  by cost centre says which customer record it is for, with the person's name, and not whose account that is. The
  accounts of a cost centre's records are one more call, by id.
- The same field twice in a filter is "any of them" (`Id=a,Id=b`, and with `%` too). Fifty accounts answered in
  under a second, and the agreements of their records in about two.
- From the development stack: a signed-in manager read a report's services, their own, their unit's costs, and the
  services of all 49 people who report to them on Personal, with Clew's token exchange and the check above.

Assumed, and to be confirmed with POB's system administrator:

- **What the price is for.** The agreement's own `PricePeriod` says "styck" on most rows, while the service's label
  for the web (`Virtual.PricePeriodWebLabelFromServiceCalc`) says a year. The connector shows the service's label and
  falls back to the agreement's. Whether the price is what is invoiced is not confirmed.
- **An agreement whose expiration date has passed is no longer held.** How an agreement ends has not been seen.
- **The customer on an agreement is the person who holds the service.** An item's own contact was the same record in
  every row read, but an agreement without an item has only its customer.
- `Virtual.*` fields are an installation's own; `POB_FIELDS` renames them.

POB's certificate is often issued by the organisation's own authority: start Node with `NODE_EXTRA_CA_CERTS` pointing at
that authority's certificate. Certificate checking is never turned off.

| Variable | Meaning |
|---|---|
| `SERVICEDESK_SOURCE` | `fixture` (default) or `pob` |
| `SERVICEDESK_IDP_ISSUER`, `SERVICEDESK_IDP_JWKS_URL` | The identity provider the person's token must come from, and where its keys are. Required with `pob`; with the fixture they turn the same check on |
| `SERVICEDESK_AUDIENCE` | The audience the person's token is bound to. Default `servicedesk` |
| `SERVICEDESK_ACCOUNT_CLAIM` | The claim that carries the directory account. Default `preferred_username` |
| `SERVICEDESK_INSECURE_HTTP_HOSTS` | Hosts that may be reached over plain HTTP, for development. Default `localhost,127.0.0.1` |
| `POB_URL` | POB's API base with the installation's path and version (`https://…/api/v23`). Required with `pob` |
| `POB_AUTHORIZATION`, or `POB_API_KEY` or `POB_API_KEY_FILE` | The whole `Authorization` value, or the key alone, sent as `POBApi <key>`. A secret of the deployment |
| `POB_ACCOUNT_DOMAIN` | What stands before the backslash in a customer's account. Optional |
| `POB_LIST_LIMIT` | The most agreements one person's list holds. Default 200 |
| `POB_UNIT_LIST_LIMIT` | The most agreements one cost centre holds. Default 700; more needs a longer `POB_TIMEOUT_MS` |
| `SERVICEDESK_UNIT_ACCOUNTS`, or `SERVICEDESK_UNIT_ACCOUNTS_FILE` | A JSON object, or a file with one: a unit's id to the list of its cost centres' responsibility numbers, digits only (`{"unit-skola":["90010100"]}`). Without it "IT-kostnader" answers that the unit has no cost centre |
| `POB_TIMEOUT_MS` | How long one call to POB may take. Default 15000, below the 20 seconds a page waits and the 25 Clew waits for this connector (`CONNECTOR_CALL_MS` in Clew's connector registry), so deploy the two together. A read the page gave up on goes on and is kept for the next time it is asked. A POB that has not answered by then is left alone for 15 seconds; one that cannot be reached at all for 15 seconds, twice as long each time up to two minutes. The connector's log says which |
| `POB_IN_FLIGHT` | How many calls to POB may run at once. Default 1; the rest wait, and more than twelve waiting is an outage at once |
| `POB_TRACE` | `true` logs every call to POB: its path, how many rows and how long. Never a value |
| `SERVICEDESK_UNIT_ORGANISATIONS`, or `SERVICEDESK_UNIT_ORGANISATIONS_FILE` | A JSON object, or a file with one: a unit's id to the numbers of the organisations POB has its people in (`{"unit-skola":["840"]}`). Without it nobody is marked as belonging to another unit |
| `POB_ORDERS` | Whether a manager may order the desk to end services or move them to another cost centre: `off` (default, nothing is offered), `dry` (walked without sending) or `send` |
| `POB_ORDER_REFERENCE_FIELD` | With `send`: the case field that holds Clew's reference, which the case is found by again. Required |
| `POB_ORDER_END`, `POB_ORDER_MOVE` | With `send`: a JSON object each of the case fields that make a case an order to end services, and to move them (its type, category, group), as the installation's POB names them. Required |
| `POB_ORDER_DESCRIPTION_FIELD` | The case field for what the order is about. Default `Description` |
| `POB_ORDER_CONTACT_FIELD` | The case field that links the manager who asked, by their own record in POB. Optional |
| `POB_ORDER_MEMO_TYPE` | The memo the full text goes in. Without it the text follows the description |
| `POB_FIELDS` | A JSON object renaming the fields in `pob.mjs`'s `DEFAULT_FIELDS` |

`tests/unit/servicedesk-pob.test.ts` runs the connector over a made-up POB that answers in these shapes.

## Moving a request forward

A real desk moves its requests itself. The fixture has a route of its own for that, outside the protocol and behind its
key, as the HR fixture's feed is: `POST /fixture/requests/<number>` with `{ "to": "active" | "waiting-on-me" | "closed" }`
and the header `x-fixture-key`. Without `FIXTURE_KEY` the route answers 401. In the development stack:

```sh
docker exec clew-app-1 curl -s -X POST http://servicedesk:4054/fixture/requests/<number> \
  -H 'x-fixture-key: clew-dev-only-servicedesk-key' -H 'content-type: application/json' -d '{"to":"closed"}'
```

`<number>` is the desk's number as the list and the card show it (`SD-…`); the key is the development stack's
`CLEW_DEV_SERVICEDESK_KEY`, a key of its own (never the HR feed's, which carries health data). A number that is not a
valid path segment answers 400. The answer is the request's new state and status. After a closing
move the next scan no longer has the request's draft, and its card on Hem resolves; after `waiting-on-me` the card is the
person's to act on.

## Running it

In the development stack it is the compose service `servicedesk` on port 4054, and `bun run dev:connectors` registers
and enables it. To run a separate instance inside the app container (the keys and the SQLite file are for local
development only):

```sh
docker exec -w /workspace -e PORT=4154 -e CLEW_CONNECTOR_SECRET=local-docs-only-transport-key -e CLEW_URL=http://127.0.0.1:3000 \
  -e FIXTURE_DB=/tmp/servicedesk-standalone.sqlite -e FIXTURE_KEY=local-docs-only-fixture-key clew-app-1 node connectors/servicedesk/server.mjs
```

| Variable | Meaning |
|---|---|
| `CLEW_CONNECTOR_SECRET` | The transport key shared with Clew, 16 characters or more. Required |
| `CLEW_URL` | The trusted Clew base URL, for the public keys that verify assertions. Required |
| `PORT` | Default 4054 |
| `FIXTURE_DB` | The SQLite file; the records are seeded into it on first start. Default `./servicedesk.sqlite` |
| `FIXTURE_TODAY` | A fixed day (`YYYY-MM-DD`) instead of the clock, for a repeatable demo or test |
| `FIXTURE_RESEED` | `true` forgets every record and order and seeds again from today |
| `FIXTURE_FAULT` | `unavailable`, `slow`, `unauthorized`, `conflict` or `crash-after-commit`, as the [HR fixture](../hr/README.md#the-realism-switches) has them |
| `FIXTURE_KEY` | The key of `POST /fixture/requests/<number>`; without it the route answers 401 |

## Checks

`tests/unit/servicedesk-connector.test.ts` runs it in process over the protocol with the memory store: the conformance
check, the list joined into `clew.requests`, a person seeing only their own, closed requests leaving the list after 30
days, an order for a direct report and one refused by Clew for someone else, one order per operation id and its
read-back (with the log entry lost too, where another caller or another input under the id is still refused), the
desk's refusal logged as a failed receipt, the card waiting, becoming the person's, waiting again and resolving, no card
resolved by a caller the desk cannot know or a desk that does not answer, the fixture's route, and the summary and the
equipment within what they admit, counted for the person and for their manager. The unit suites build it with the other fixtures through
`tests/fixture-connectors.ts`. From a running stack:

```sh
docker exec -w /workspace clew-app-1 bun scripts/connector-check.ts http://servicedesk:4054 --id servicedesk \
  --secret 'replace-with-configured-dev-secret' --keys anna,erik,hassan --as hillevi
```
