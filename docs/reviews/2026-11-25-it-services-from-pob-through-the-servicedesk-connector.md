# Implementation plan: IT services and their costs from POB, through the servicedesk connector · 2026-11-25

Oliver Borgström read the startsidan prototype's IT services and the notes from the start-up meeting on IT services
(2026-11-24), and asked on 2026-11-25 for the integration to be **an IT service desk connector with a POB adapter**, not
a POB connector. This is the plan for that. The decision it rests on is
[D151](../decisions/D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md), written with it.

He settled these in the same session, the last four after reading the plan's first version:

- **Where a person works, who reports to a manager, and that an employment has ended come from SCIM**, as everything
  about people does (D68, D99, D117). Clew knows them; the connector is never asked to work them out.
- **A write that POB cannot make in one call is made in several.** How that stays safe is in [Ending services nobody
  holds](#ending-services-nobody-holds-any-longer).
- **D61 is not edited.** A new record amends it for `servicedesk`, as D123 amended D35.
- **A manager sees the services of the units they are responsible for, and no further down.** Not the units below,
  which D117 otherwise lets a manager follow up.
- **When a person has moved to another unit, the cost of their services should move with them.** See [Moving a
  person's services](#moving-a-persons-services-to-their-new-unit).
- **A list or a sum that may be incomplete is never shown as complete.** See [Costs](#costs).
- **POB knows when a person has left.** As he has been told: POB's customer records are kept in step with the
  directory, a closed account shows in POB the same day, and the person's items stay on the unit's cost centre without
  an active employee. The plan assumes this until phase 0 has tried it (question 17); if it does not hold, the fallback
  is in [If POB does not know](#if-pob-does-not-know-who-has-left).
- **There is an API key for POB's test environment**, so phase 0 can start. POB's test environment has the same
  functions as production and holds test data, not production data.

It is in phases, each useful alone:

| Phase | Gives | Depends on |
|---|---|---|
| [0 · Verify](#phase-0--verify-against-pobs-test-environment) | The facts the rest is built on | POB's test environment (an API key exists) and its system administrator |
| [1 · One connector](#phase-1--pob-becomes-an-adapter-of-servicedesk) | `connectors/pob` folded into `servicedesk`; the same reads as today, from either source | Phase 0, questions 1 and 9 |
| [2 · Costs](#phase-2--what-a-person-and-a-unit-pay-for) | A person's IT services with their monthly cost; a unit's services and costs on the unit's page | Phase 1; the cost centre of a unit (question 13) |
| [3 · End and move](#phase-3--end-and-move-services) | A manager ends what nobody holds any longer on their unit, and moves a newcomer's services to their unit | Phase 2; question 17 |
| [4 · Remind](#phase-4--reminders) | The manager is told when their unit pays for what nobody holds, or a newcomer's services are billed elsewhere | Phase 3 |

## What it rests on

**The prototype** (`startsidan-prototype` at `c3128e4`, 2026-11-24), the module `packages/modules/it-tjanster`:

- **Mina IT-tjänster.** Everyone sees what is registered to them in POB: computers, screens, phones, subscriptions and
  licences, each with a monthly cost. Read with `GET configurationitems?Filter=Virtual.Phys_Customer=<user name>`.
- **IT-kostnader.** A manager sees everything on their unit's cost centre (`Filter=CostCentre=<responsibility number>*`),
  per person, per category and per article, people who have left included: that is where costs are forgotten.
- **A notice and a row in "Att agera på"** for everyone who has left and still carries active services, a warning at
  first and critical after 30 days.
- **"Säg upp"**, one button for the manager. The server decides everything: a manager, a person on their unit, an
  employment that has ended, services still active. It sends one `PUT cases` (`ServiceRequest`, category "Avslut av
  IT-tjänst", group "IT Beställning", the items in `CIInfo.Ci`, hardware to hand in named in the description), then one
  `POST configurationitems` per item (`Virtual.LeaseStatus` "Uppsägning begärd", `Virtual.TjanstSlut` the last day of the
  month, `LastCaseId`).
- **A quarterly review** through the prototype's yearly wheel. Marked as a demonstration of a form, not something to
  introduce, and Clew has no yearly wheel; it is not part of this plan.

Its POB types (`src/pob/typer.ts`) are read from the municipality's own integration
([api-service-supportcenter](https://github.com/Sundsvallskommun/api-service-supportcenter), MIT): the envelope
`{ Type, Data, Links, Memo }`, a reference as a nested envelope read by `Data.Id`, dates as `yyyy-MM-dd HH:mm:ss`,
amounts as text with a decimal comma (`"8270,00000"`), `Virtual.*` as the installation's own fields, and the filter
`Key=Value`, several joined by commas. The prototype marks two things as its own guesses: where the monthly price is
(`Virtual.Manadskostnad`), and that the same key twice means "or" and a trailing `*` means "starts with".

**The meeting on 2026-11-24** (`apps/projekt/…/2026-11-24-uppstart-it-tjanster`): the use case is an overview of a
unit's services and their cost from the IT department's service catalogue, and automated ending of a service. POB is
the IT department's system for cases, the CMDB and invoicing. The prototype's developers have direct contact with POB's
system administrator, and the integration is first verified technically against POB's test environment. That the IT
department might retire its present service portal was the meeting's assessment, not a decision.

**Clew today**, at `178b187a`:

- [`connectors/servicedesk`](../../connectors/servicedesk/README.md): a generic IT service desk, a fixture of the
  development stack (D61, D52). Requests (D123), a comment on one's own request (D137), an order for oneself or a direct
  report, the equipment registered to a person. Its source is behind a port in `desk.mjs` that speaks POB's envelope
  already, and whose comment says a real desk is a second implementation of the same functions. The boarding layers use
  `servicedesk.order` and `servicedesk.equipment`.
- `connectors/pob` (removed 2026-12-03, when it was folded into [servicedesk](../../connectors/servicedesk/README.md)): POB as an errand source and a request source, on a made-up POB,
  with a draft API adapter that has met no POB. Its identity check, its relation rule, its access log and its
  configuration are built and tested. It takes a ready `Authorization` value (`POB_AUTHORIZATION`) as well as a user
  name and password, so an API key in that header needs no change. It has never been registered outside a developer's
  machine.
- [The POB plan of 2026-11-13](2026-11-13-a-pob-connector-and-errands-from-two-case-systems.md): phase 0's questions,
  the trust boundary when POB takes one account, and what is code and what is configuration. All of it carries over.
- **Who the actor follows up.** Clew adds `units` (D117) to the actor on reads about an entity, on record actions and on
  the views `/api/cap` opens (`withFollowedUnits` in `composition/people.ts`), not on an execution the ledger
  dispatches and not on a scan. Nothing below relies on `units`.

## Design

### One connector for the IT service desk, POB as its adapter

`servicedesk` stays the connector and keeps its id, its capabilities and its refs. Its source becomes a choice of
configuration, `SERVICEDESK_SOURCE`, `fixture` by default and `pob` for POB, passed as `createConnector({ desk })` as
the port already allows. What `connectors/pob` built moves in:

| From `connectors/pob` | To `connectors/servicedesk` |
|---|---|
| `pob.mjs`, the API adapter | `pob/adapter.mjs`, behind the port in `desk.mjs`, extended with configuration items and writes |
| `identity.mjs`, the check of the person's token | `identity.mjs`, on whenever the source holds an account (below) |
| `cases.mjs`, the rule for which errands are a person's | `desk.mjs`, beside the rule for requests |
| `config.mjs`, the installation's field names, case types, statuses | `config.mjs`, read only when the source is `pob` |
| The access log | The connector, for every source |
| `pob.errands` and `pob.errand`, the errand profile | `servicedesk.errands` and `servicedesk.errand` |
| `pob.requests`, `pob.request`, the scan | Already `servicedesk`'s |
| `pob.reportFault` and `pob.createCase`, the fault report the assistant prepares | `servicedesk.reportFault` and `servicedesk.createCase`: a propose the model may call and its execute, moved as they are. `servicedesk.order` is an execute about a person and does not take their place |

`connectors/pob` is then removed in the same change, with its tests moved to `tests/unit/servicedesk-connector.test.ts`
and a closing note on the plan of 2026-11-13. No installation holds a `pob` ref, so nothing is migrated.

The fixture stays the default and keeps everything D61 asked of it (dates relative to the seed, the fault switches,
deduplication by operation id). It gains a handler's view, so the errand profile is exercised in the development stack:
two or three of its cases get a responsible group and a handler from the development directory.

### Who the person is

The fixture trusts Clew's signed assertion, as every fixture does. POB cannot: it takes one integration key and no
person's token. So when the source holds a credential, the connector is the trust boundary, as the plan of 2026-11-13
designed and `connectors/pob` built:

1. The manifest declares `delegation`. Clew trades the person's session for a token for the connector's audience.
2. The connector validates that token itself: signature, issuer, audience, expiry.
3. The account in the token must be the person Clew signed its assertion for.
4. The connector finds the person's records in POB, exactly one, and asks POB with its key, narrowed to them.
5. Every record that comes back is compared with the person again before anything is answered.

Without a valid token no call reaches POB. D151 records this as an amendment of D89 items 1 and 2, which the plan of
2026-11-13 said was needed and which was never written. The development stack runs the fixture with the check on, so
the path a real POB uses is the one developers see; this needs the audience `servicedesk` in `scripts/auth-setup.ts`.

### What Clew decides and what the connector decides

Clew knows from SCIM where each person is placed, who manages which unit, and whose account the directory has closed.
The connector knows none of that and is never asked to infer it. So every rule about **who** is Clew's, resolved before
the call and signed in it (D117); the connector's own rule is only about **which records** of POB belong to the person
or the unit Clew vouched for, and it compares every record again.

| Question | Decided by |
|---|---|
| Is the reader responsible for this unit? | Clew: `unit.admits: ['manages']`, the reader holds a manager's role on it |
| Is this person the reader's report today? | Clew: `person.admits: ['managed']` |
| Does an item still have an active employee? | POB, kept in step with the directory (question 17); the connector reads it and never works it out |
| Which of POB's items are on this unit's cost centre, or registered to this person? | The connector |

### A manager's view: the cost centre of the units they manage

`servicedesk.unitServices` is a read about a unit (`about: { entity: 'unit' }`, `unit.admits: ['manages']`), placed on
the unit's page as D97 places such reads. Clew sends only a unit the reader manages, so a unit below them is never
asked about, and the connector answers for that unit alone and ignores `units`. A manager of several units (D135) sees
each on its own page.

The connector reads POB by the unit's cost centre and answers rows that name the person each item is registered to with
`view.subject`. Clew resolves such a name among the organisation's people, active or deactivated (the protocol's
subject rule), so a person who has left is listed and linked like anyone else. Who is still placed on the unit is
Clew's to show; the read says what POB bills to the unit.

**The cost centre of a unit** is the installation's to state, never the connector's guess. In order of preference:

1. **The unit's id is the cost centre.** If the organisation's master data keys a unit by its responsibility number, the
   provisioner pushes `unit:90010100` and the connector reads the id. Nothing to configure.
2. **A table in the connector's configuration**, unit id to cost centre, for an organisation whose unit ids are
   something else. It has to be kept up to date by hand.
3. **A field in SCIM's unit extension.** A contract change in Clew for one connector's need; not proposed.

Which one holds, and how a unit's id compares with the `CostCentre` on an item, is phase 0's question 13. The prototype
filters with a trailing `*`, which suggests that an item's cost centre is longer than the responsibility number. The
comparison is configuration and is decided from what question 13 shows, never assumed: a prefix that reaches a unit
below the one Clew sent would show a manager costs they are not responsible for.

### Costs

POB invoices the internal prices, so the price is POB's. Where it is (on the item, on the article, or in a price list) is
phase 0's question 14; the prototype's `Virtual.Manadskostnad` is a guess. The connector converts the decimal comma,
sums per person, per category and per article, and answers rows. Clew runs no query across sources and adds no view
kind: the rows are a `table` and the sums are rows of their own, within the closed catalogue (D100). The sums are
labelled as the IT department's prices, since what is invoiced for a month can differ.

**An incomplete answer is never shown as complete.**

- **No sum over a cut list.** When POB's answer may have been cut (it fills the cap the connector asked for, or POB says
  so), the connector answers the rows it has, no sums, and a line saying that the list is incomplete. An installation
  raises the cap; the connector never pages silently past a limit it does not know.
- **The cost centre is named.** The read says which cost centre it read, so "Inga IT-tjänster på kostnadsställe
  90010100" can be checked by the person who sees it, and an empty list from a wrong mapping is not mistaken for no
  costs.
- **The start check reads.** With the `pob` source the connector checks at start that the configured fields exist on a
  configuration item, as `pob.mjs` checks the case fields, and refuses to start otherwise.
- **An item that cannot be read is an outage, not a skipped row.** As `pob.mjs` already treats an errand.

A person's own services are `servicedesk.equipment`, read about oneself as today, widened from devices to every kind of
item (subscriptions and licences too) and given the monthly cost. It keeps its name, which the boarding layer "Lämna
tillbaka utrustning" uses.

### Ending services nobody holds any longer

When a person leaves, POB's customer record follows the directory the same day, and their items stay on the unit's cost
centre without an active employee (question 17). The unit's read lists them as a group of their own, "Utan aktiv
medarbetare", with the sum they cost; the person they were registered to is named as the row's subject where POB still
says so, and Clew resolves a person who has left as it resolves anyone.

`servicedesk.terminate` is an execute about a unit (`about: { entity: 'unit', param: 'unit' }`, `unit.admits:
['manages']`), so Clew vouches that the reader manages the unit. Its input is the items the manager chose from that
group. Nobody is asked about, so no person who has left has to reach the connector, and Clew's core does not change.

- **The manager chooses.** Not every item without an employee should be ended: a screen in a meeting room, a shared
  phone or a licence for the whole unit has nobody registered either. So there is no "end everything without an
  employee"; the manager ticks what goes.
- **The connector checks every item it is sent** against POB, not against what the browser showed: on the cost centre
  of the unit the call is about, without an active employee, and still active. An item that fails any of them is not
  touched, and the receipt names it. A person who moved and is still employed is an active employee, so their items
  are never among these.

POB has no transaction across calls, so the write is several calls under D45. Clew commits the approved decision to the
ledger before it dispatches, and the connector makes every step safe to run again:

1. **Find or create the case.** Look for a case whose reference field holds Clew's operation id. If there is none,
   `PUT case` with the reference set. `PUT` creates in POB, so a create is never sent without that lookup first.
2. **Update each item** that does not already say "Uppsägning begärd": the lease status, the end date and the case.
   Setting the same values twice changes nothing.
3. **Read back** through `servicedesk.lookup`: the case's number and, per item, whether it now says so. A receipt says
   "3 av 4 tjänster" when one item failed, and the same decision run again finishes the rest.

If POB's own case flow updates the items from `CIInfo.Ci` (question 16), step 2 is dropped and the write is one call. If
POB has no reference field that a create can set and a read can filter on (question 11 of 2026-11-13), the create
cannot be found again: the execute is declared with a manual outcome, and an unclear answer is settled by a person, as
D45 provides.

`servicedesk.terminateEffect`, the "Det här händer" read, says what is ended, from which day, and which hardware is to
be handed in, and is checked as the execute is. The end date (the prototype says the last day of the month) is the IT
department's rule, and the connector reads it from configuration.

### If POB does not know who has left

If phase 0 shows that POB keeps a person who has left as an active customer on their items, as the prototype's made-up
data assumes, the connector cannot tell a leaver from anyone else, and Clew, which knows, cannot name a person who has
left to a connector: a deactivated person is never asked about (D117). The way out then is a relation of Clew's core,
`former`: a deactivated person, reached only by a capability that admits it by name and only by a manager they reported
to when their account was closed, which the people module would record at that moment. Ending would then be an action
about that person. It is a protocol change and an amendment of D117, and it is only taken up, in a record of its own, if
question 17 is answered no.

### Moving a person's services to their new unit

When a person moves to another unit, their items stay on the old unit's cost centre until someone moves them. The
manager who now has the person moves them: `servicedesk.moveServices`, an execute about a person,
`person.admits: ['managed']`, so Clew vouches that the person reports to the reader today.

- **To which cost centre.** The reader names the unit the person now belongs to, from the units they manage. The
  connector accepts only a unit that the signed actor holds a manager's role on (its `unitId` and role, or with
  `assignments: true` in the manifest, D135), and maps it to a cost centre as the unit read does. No unit comes from
  anything but the signed actor.
- **Which items.** Every active item registered to the person whose cost centre is not already that unit's. The
  effect read lists them with the cost centre each leaves.
- **How.** The same three steps as ending: a case with the reference if POB wants the move recorded as a case, the item
  updates, and the read-back. Whether the integration may change `CostCentre` directly, or a move is a case that IT
  carries out, is question 20.

The manager the person left sees the items on their own unit's page until they move, with the person linked, and can
see in Clew that the person now works elsewhere. They do not move them, and cannot end them: the person is no longer
theirs, and is still an active employee.

### Reminders

Both come from what Clew and POB already know, and neither names a person in a card's text (vision principle 7):

- **The unit pays for what nobody holds.** The unit's page says it with the group "Utan aktiv medarbetare" and its sum.
  A card from the connector's scan can say the same, "IT-tjänster utan aktiv medarbetare på enheten", with the unit as
  its subject and no name. A scan runs with the manager's token only while they are signed in, which is enough for a
  reminder. The leaving plan's layer (D124) can add an item "Säg upp IT-tjänster" that leads to the unit's page.
- **A newcomer's services are billed elsewhere.** The summary about a report (`servicedesk.person`, `managed`) counts
  the items whose cost centre is not one of the reader's units, and offers `servicedesk.moveServices`.

## What is code and what is configuration

As in the plan of 2026-11-13, with these additions for the configuration: the source (`fixture` or `pob`); the item
fields an installation names differently (the person, the cost centre, the lease status, the end date, the price); the
values of the lease status; how a unit maps to a cost centre and how a cost centre is compared; the cap on a list; the
type, category and group of a termination case and of a move; the end-date rule; the reference field. The relation
rule, the identity check, the completeness rule and the order of the steps stay code, the same for every installation.
The API key is a secret of the deployment (`POB_AUTHORIZATION`, or a file), never in the repository.

## Phase 0 · Verify against POB's test environment

An afternoon with POB's test environment and its system administrator, by hand, with the API key that now exists. Each
answer goes into the connector's README under "Verified", with the request that gave it. The environment holds test
data; an answer is still checked for anything that looks like a real person before it is recorded. Questions 1 to 12 of
[the plan of 2026-11-13](2026-11-13-a-pob-connector-and-errands-from-two-case-systems.md#phase-0--verify-against-a-running-pob)
still stand, question 10 now as: in which header does the key go, and is it the same key for reads and writes? These are
added:

| | Question | Who or how | If the answer is bad |
|---|---|---|---|
| 13 | Is a unit's id in the master data the cost centre POB holds? What does `CostCentre` on an item hold, and how does it compare with a responsibility number (equal, longer, nested)? | Whoever runs the provisioner; a sample of items | A table in the configuration; the comparison set from the sample |
| 14 | Where is an item's monthly internal price, and is it the price invoiced? | POB's system administrator | Phase 2 shows the items without cost |
| 15 | Which fields of `configurationitems` carry the person, the cost centre, the kind, the article, the lease status and the dates? Which lease statuses exist, and which mean "costs" and "ended"? | `GET /entity/configurationitem`, a sample | They become configuration |
| 16 | Does a case of the termination kind update its items itself? | A case in the test environment | The connector updates each item (step 2) |
| 17 | When the directory closes an account, does POB's customer record become inactive or go, and how soon? Does an item keep its cost centre and lose its active employee, and how is that told on the item (no customer, or an inactive one)? | A test account closed in the test environment's directory, and its items read before and after | The fallback in [If POB does not know](#if-pob-does-not-know-who-has-left) |
| 18 | May the integration key write lease statuses, and is there a read-only key for everything else? | POB's administration | Writes need a second key; reads use the read-only one |
| 19 | Does a list answer say that it was cut, and what is the largest cap POB accepts? How long does a large cost centre take? | Timed, on a large unit | The list says it is incomplete and shows no sums |
| 20 | May the integration change an item's `CostCentre`, or is a move a case that IT carries out? | POB's system administrator | A move is a case, and the receipt says it is ordered, not done |

**Done when** 1 to 10 of 2026-11-13 and 13 to 15 and 17 are answered in writing. Question 1 (one person, one record)
and question 9 (a token for the connector's audience) can stop the work, and are asked first. Question 17 decides
whether phase 3 needs a change in Clew's core.

### Found so far (2026-11-26)

Read from this installation's test POB with the key, by `GET` only. Field names, labels and counts are recorded here;
no record's values are. Nothing has been written to POB. The design sections above have not been changed to match yet.

**Reaching it (question 10)**

- The address has the shape `https://<host>:<port>/<instance>/api/v23`. The host and the port are the
  installation's and are kept outside the repository. The certificate is issued by the organisation's own authority,
  so the adapter needs a setting for a CA file.
- The key goes in `Authorization` with the prefix `POBApi ` and a space. Without one the API answers 401 with
  `WWW-Authenticate: Bearer`, which is not how it is sent.
- **The version is 2.3, not 1.10.** The description ("Wendia POB API v2.3 Core", Swagger 2.0, 777 paths) is read
  without a credential at `/doc`. The public code and the draft adapter were written against `v110`.
- Resource names are singular: `/case`, `/customer`, `/user`, `/account`, `/configurationitem`, `/sla`. `/cases`
  answers 404. `/entity/{Name}` and `/enum/{Name}` answer, with the entity's name in its own case
  (`ConfigurationItem`, not `configurationitem`), so the check at start is possible (question 8).

**Lists (questions 3, 4, 19)**

- A list answers a bare JSON array of `{Type, $id, Links, Data, Memo}`. **Nothing in it says that it was cut**: no
  count, no link, no header. The completeness rule therefore has to ask for one row more than it shows.
- `limit` 5 000 is accepted and takes about 20 s; 20 000 did not answer in 60 s. A row costs about 4 ms, so a large
  cost centre is slow and the adapter must name the `fields` it wants.
- `filter` is `Field=value`, several separated by commas, and it follows a join:
  `Contact.Virtual.IsLogicallyDeleted=1` works on an item. A boolean is written `True` or `False`; `1` is refused.
  `sorting` is the field followed by its sign (`ConfigurationItemPK-`).
- A bad `sorting` answers 400 with the query POB built from it. What is sent in a filter goes into that query, so the
  strict pattern for filter values in the draft adapter stays.
- Every value is a string (`"False"`, `"1"`, `"2403,00"`). A time has no zone and a space between date and time. A
  reference is `{Type, $id, Data: {Id, …}}`. Records with a `DeleteDate` are in a list unless filtered out.

**An item, its cost and its cost centre (questions 13, 14, 15)**

- On an item, `Account` is labelled "Kostnadsställe" and **`CostCentre` is labelled "Intäktskonto"**, the revenue
  account. The prototype and this plan took `CostCentre` for the cost centre; that is wrong for this installation.
- **The price is not on the item.** It is on the service agreement (`/sla`, entity `ServiceLevelAgreement`), which
  carries `Price` (decimal comma), `Quantity`, `PricePeriod` and `InvoicePeriod` (enumerations), `StartDate`,
  `ServiceMaster` (the service), `Contract`, `ConfigurationItem`, `Customer` and its own `Account` and `CostCentre`. An
  item says whether it has one in `Virtual.CIHarSLA`. No end date was seen on an agreement; how one ends is open.
  The meaning of the period values was not read (`/enum/SLM.Periods` did not answer under that name).
- **A cost centre's id is one text of fixed width**, 45 characters in seven groups of digits (8, 6, 6, 4, 5, 7, 3),
  later groups often blank. A unit's responsibility number is probably the first group, so the comparison is on that
  group, not equality. No cost centre in the sample had a parent.
- **The id is a whole accounting string, and it is the only text there is.** `Description` repeats `Id` on every row
  read, so POB has no readable name for a cost centre; a name comes from the unit in Clew. Older rows have a third
  group of four digits and are a character or two shorter, newer ones six. One responsibility number therefore has
  many rows, one for each combination of the later groups, and a unit's costs are every row that starts with its
  eight digits. `CostCentre` (the revenue account) has the same form, and its oldest rows carry a `DeleteDate`.
  A filter matches the start of `Account.Id` with `%` after the digits (see the comparison below).
- An item's person is `Contact` (a customer, answered with name and telephone). `Organization`, `Unit`, `Location`
  and `Virtual.Phys_Customer` exist beside it.
- Status is `CiStatus`: 0 Lager, 1 Drift, 2 Avställd, 3 Utgången, 4 Stulen, 5 Testutrustning, 6 Drift utan SLA,
  7 Karantän, 8 Avinstallerad. `Virtual.LeaseStatus` exists and was empty in the 2 000 oldest items.
- **POB says itself whether an item is personal or shared**: `Virtual.PersonligGemensam` (0 Personlig, 1 Gemensam).
  That is what tells a shared screen from an item whose person has left.

**A cost centre against the organisation (question 13)**

Read the same day from the installation's organisation master data in its test environment (the services `mdviewer` and
`company` behind the API gateway, by `GET` only), and compared with samples of POB's `Account.Id`.

- The master data holds a responsibility code of eight digits for a unit: 627 codes on 618 units, every one on a leaf
  of the tree. The first group of a POB cost centre is eight digits on every row read, and where the master data knows
  the code the two are equal. So the comparison is equality on the first group, and the unit's id in Clew must be, or
  carry, that code: the provisioner's to send (D151 item 4).
- A node above the leaves carries a short code of one to five characters, and it is a prefix of the codes below it
  (417 of 421 responsibility codes start with their node's code). A cost centre the master data does not know can
  therefore usually be placed at a department or an administration, not at a unit.
- Every node has an id, at all six levels; the eight-digit code is on the sixth only, which is every leaf and nothing
  else (625 leaves: 618 with a code, 7 without, 7 with more than one). A node above the leaves has no code of its
  own in the master data, so a manager of a department or an administration matches no cost centre by equality. What
  such a manager is shown is not decided.
- **Where a manager is placed does not say what they lead.** Every person read in three branches (1 513 people) is
  placed on a leaf, managers included, and in a sample of 36 employments the manager named was placed in the same
  unit as the person about as often as in another one. So who leads a unit, and with it who is shown a cost centre,
  cannot be read from the tree: the provisioner derives it from the employments placed on the unit and sends
  `unit-manager:<id>` for each unit a person leads. The master data's own employment names the manager by name only;
  a key for the manager has to come from the source that has one. Counts only were read; nothing about a person was
  kept. One unit read whole showed the trap in the derivation: of 14 employments placed there, 12 named the unit's
  own manager, one named a person outside the unit (the manager's own employment points at the manager above) and
  one named nobody. "Everyone named on an employment here leads the unit" would make the manager above a manager of
  the unit; the rule has to leave out the employment of the one who leads.
- **Nothing in the master data says who leads a node above the leaves.** The two services describe one field about
  a manager, the name on an employment; a node has none, and of 43 nodes asked on levels 1 to 5 none had a person
  placed on it. What can be read is a chain between people (a person, their manager, that manager's manager). Which
  node a manager above the units leads would have to be worked out from that chain, or come from a source that
  states it; neither has been tried.
- **A node above the leaves has a responsibility of its own, and the master data hangs it on a leaf below.** A
  leaf's eight digits are its short code filled out with zeros on 369 of 421 leaves. Filled out the same way, the
  short code of a node on levels 2 to 5 is the code of a leaf on 365 of 430 nodes (4 of 5, 16 of 20, 68 of 89, 277 of
  316), and that leaf always stands below the node. Those codes are in use in POB as cost centres. So the
  responsibility exists without a manager being recorded on the node, and it reaches Clew as that leaf's code:
  whoever leads the leaf is shown the costs. That leaf is not a rule for who leads the node. Tried on 15 nodes of
  level 5 (counts only): the leaf held between 0 and 49 people, so it is often an ordinary unit; of the 49 people
  asked in the other leaves under those nodes, 22 named a manager placed in that leaf and 27 named someone else. And
  27 of the 40 other leaves held nobody with a manager's title, so a unit is often led from another leaf. Who leads
  a node above the leaves still needs a source that states it.
- **The hierarchy of people is in the employments, not in the tree.** Followed upward from 40 people in one
  administration of 513 (counts only): 35 chains were three or four steps long, 36 stopped at one and the same person
  with no manager named, 4 left the administration through two people, and none looped. Twenty-four managers were
  met on the way, every one placed on a leaf. So who is manager over whom is a tree of its own, a few levels deep,
  that the organisation tree does not show. Clew works the reporting line out from the tree and `unit-manager:`
  ([D99](../decisions/D99-units-form-a-tree-pushed-over-scim-and-a-manager-works-with-their-direct-reports.md)) and
  ignores a person's `manager` when a provisioner sends it; drawing this hierarchy would need that to change, which
  is not decided. The chain is by name here, and four names in the 513 were shared by two people, so it needs a key.
- **A source states who leads a leaf, with a key.** The installation has a service of its own for it, published as
  open source (`api-service-manager-responsibility`, read from a view of the HR data), reached through the same
  gateway. Asked by organisation it answers each responsible manager's person id, login name and list of
  organisations; asked by person or login it answers the same. Tried on a sample of every level (counts only): 46 of
  60 leaves had a manager, 13 of them two or three, and none of 67 nodes on levels 1 to 5 had any. The 52 managers met
  had from one to more than ten organisations each, every one a leaf, and 12 ids that are not in the tree. So
  `unit-manager:<id>` on a leaf comes from this service by key, not from names on employments, and a node above the
  leaves is still led by nobody in any source read. The master data service's own source was not found among the
  installation's public repositories; another published service (`api-service-access-loader`) works out each unit's
  manager from the tree and the employments, the way described above.
- **The compressed tree is the better tree to push, and it is not the hierarchy of managers.** The `company`
  service answers the tree whole (1 242 nodes in this environment, against the master data service's 1 096) and
  compressed (824): the compressed one leaves out 418 nodes, 413 of which have exactly one node below them, keeps
  every id and level number and moves the parent of 336 nodes up past what was left out. Levels 3 to 5 go from 572
  nodes to 156, so most of the levels nobody is placed on were single-file chains. Asked for every leaf, the
  manager-responsibility service named 312 managers (0 to 4 a leaf; 135 leaves with none), and each manager's list of
  units was laid against both trees: 174 lists are one leaf, 15 are exactly the leaves under one node above the
  leaves, and 122 are several leaves that are no node's (two to more than six, spread under a node of which they hold
  a small part). Only 10 managers have another manager on a node above theirs. Laid against each other, 93 lists lie
  inside a larger list of another manager and 219 inside none, and 71 pairs of managers share a unit without either
  list holding the other. So neither tree, nor the lists, says who is manager over whom; the chain between people in
  the employments is the only thing read that does.
- **Placed by what they lead, managers do land on the compressed tree.** Tried for one administration (82 leaves,
  1 101 people, counts and titles only): take each leaf's responsible managers from the manager service, follow each
  manager's own manager through the employments, let a manager lead their own units and those of everyone who reports
  to them, and put them on the lowest node that holds all of it. All 50 managers were placed: 31 on a leaf, 6 on
  level 5, 9 on level 4, one each on levels 3 and 2 and two on the root. Of the 42 whose own manager is in the set,
  37 have that manager on a node above theirs, 5 on the same node and none anywhere else, so the result does not
  contradict itself. For the leaf tried, the unit's manager landed on the leaf, the manager above on the node above
  it and the one above that on the root. Limits: 35 lead every leaf under their node, 15 only part of it (3 less than
  half), and a manager put on a node they lead part of would be taken for the manager of the rest; 13 of the
  administration's 28 nodes above the leaves got nobody; the chain is still by name; and the two sources disagreed
  on one step of the line tried (two different people with one title), which fits the environments being of
  different ages. One administration in a test environment is not the organisation.
- **Across the whole organisation the placement holds together less well.** The same steps for all 657 leaves of
  the test environment: 335 managers, all placed (159 on a leaf, 47, 78, 14 and 17 on levels 5 to 2, 20 on the root).
  No manager's own manager stands on a node elsewhere (235 above, 53 on the same node), but only 177 lead every leaf
  under their node; 40 lead half or more and 118 less than half, the 20 on the root among them, because their units
  lie in different branches. 93 of the 167 nodes above the leaves got nobody, eight managers name a manager whose
  name two people share, and 30 name one outside the organisation read. A manager who leads part of a node must stay
  on their own units; lifted, they would be taken for the manager of the rest.
- **A leaf the manager service gives nobody still has a manager on its employments.** Of the 134 such leaves, 56
  have no people placed on them. In the other 78 (930 people; up to eight asked in each, counts only) the people
  name one manager in 67 and two in 11. In 34 of them the manager most name is one the manager service knows, who is
  responsible for other units close by (they meet this leaf on level 4 or 5 in 32), so the leaf is missing from that
  manager's list. In 41 it is a person the manager service does not list at all: placed in another unit close by in
  37, in the same leaf in 4. The rest name a name two people share or someone outside. So the manager service alone
  leaves a unit without a manager where the employments have one, and `unit-manager:<id>` has to be the two taken
  together: the managers the service states and the managers the unit's employments name. The nodes above the
  leaves have no people placed on them and so nobody to ask.
- **By key, the chain is whole.** The employee service gives each employment's manager as a person id with a login
  name, the kind of reference a directory keeps as a user's manager. Followed from the 311 managers the manager
  service names (counts and titles only): 339 people in the chain, every one found, 330 with a manager by id, no
  loops and nothing unresolved, at most five steps to the top. Nine people have no manager given, all of them heads
  of an administration or the chief executive, against 47 loose ends when the same chain was followed by name. An
  employment there also carries `isManager` and a manager code (316 of the 339). So who reports to whom is read from
  the employee service by key, never from names. It does not change where managers land on the organisation tree:
  with the keyed chain 17 managers are still put on the root and 117 lead less than half of their node, because
  their units lie in different branches.
- **People first, then the units, covers what the other order did not.** Tried for one administration (1 091
  people, counts only): each person's manager read by key from the employee service, and a unit taken to be led by
  the managers of the people placed in it, with nothing placed on a node. 923 people hang under one person at the
  top, at most five steps up; 78 people have someone reporting to them. Every one of the 68 staffed leaves gets a
  manager, the 11 the manager service gives nobody among them. A manager's units keep together: 42 of 65 have one
  unit, and the units of 61 meet on level 4 or lower. What does not come out clean: 159 people have no manager on
  their employment and stand alone; 46 leaves get two or more managers, mostly because the unit's own manager is
  placed in it and names the manager above (the trap noted earlier), so the rule must leave out the employment of
  whoever leads the unit; and against the manager service the two agree fully on 20 of 57 leaves, in part on 30 and
  not at all on 7. One read per person took about 0.27 seconds, so a whole organisation of ten thousand is most of an
  hour this way; a provisioner needs the service's list by company or by manager, not a read per person.
- **The two structures meet in the unit, and the cost centre stays on the unit.** A person is placed in a unit; the
  unit is a leaf of the tree and carries the responsibility code. Hanging units on people takes nothing out of the
  tree: it leaves undrawn the nodes above the leaves and the leaves with nobody placed (96 of the 657). Every one of
  the 561 leaves with people has a code, 15 empty leaves have one too, and 42 units with a code are not leaves of the
  compressed tree. Of the 1 191 sampled agreements with a cost centre, the 501 that land on a unit all land on one
  with people, so its managers are shown them; none lands on an empty unit and 3 on a unit outside the compressed
  tree. The 687 on a cost centre no unit has are the same gap as before, and who leads whom does not change it.
- **The employee service answers everyone in one read.** Its list of employments takes an interval of hire dates
  and a company. Asked from 1970 to today it answered 10 736 people with 10 986 employments in 32 seconds, where one
  read per person takes most of an hour. A row is the same record the per-person read gives: for 40 people of one
  month set side by side, the unit, the manager and the title of the main employment were the same on all 40. In
  that month (533 people) every unit is a leaf of the compressed tree and 517 have a manager by person id with a
  login name; the master data places 465 of them, 448 in the same unit. The list of new employments is another
  thing: it holds only the hiring events (830 people over the whole span, none before mid-2023), with the kind of
  event on each row (joiner, mover, rehire), which is what a provisioner would read for changes, not for the whole.
  Both lists carry each person's personal number and accounts, so they were read by script and only counted; a
  provisioner that reads them holds that data.
- **From that one read the whole organisation comes out in half a minute, and cleaner.** Built from the list alone
  (unit, title and manager from the main employment; no master data service, no read per person): 10 726 people on
  607 of the 657 leaves, 10 469 with a manager by key, 370 with someone reporting to them, 15 people at the top
  (the heads of administrations, who have no manager given in this environment). Ten people have a unit that is not
  in the compressed tree. For the one administration tried both ways, the list gives 1 202 people on 76 leaves with
  2 at the top and one leader on 70 leaves, against 1 091 on 68 with 7 at the top and one leader on 55 when the
  placement came from the master data: unit and manager now come from the same record, so the short chains that led
  out of the branch are gone. 4 989 of the 10 986 employments have an end date that has passed, which in this
  environment is its age; where the data is current the same count says whether the list holds ended employments.
- **Who leads the people is not the same answer as who is responsible for the unit, and the cost centre follows
  the second.** The list of employments carries no responsibility code: its manager code is two characters on the
  410 people marked as managers and matches no unit's code. The cost centre therefore still comes from the unit, so
  the unit structure is needed beside the tree of people. Laid side by side for the 576 leaves with a code (counts
  only): the managers the unit's people report to and the managers the manager service states are the same on 206,
  share someone on 121 and are different people on 155; 78 have a manager only by their people, one only a stated
  one, and 15 neither. Of the 293 stated managers the unit's people do not report to, 101 are the manager above
  the unit's own and 192 someone else. The two services may be of different ages in this environment, so the count
  is made again where both are current. Until then it is undecided which of the two gives `unit-manager:<id>`, and
  with it who is shown a unit's costs; which manager holds a cost centre in the accounts is a third fact that
  neither source states.
- **Only about half land on a unit.** Of the 1 500 newest service agreements, 1 191 have a cost centre: 504 equal a
  unit's code, 485 can only be placed higher by prefix, and 202 nowhere. Of the 216 distinct first groups, 105 are
  known. The master data's newest code in this environment became valid in 2024 and POB's agreements run to this
  month. The working assumption, given in the session on 2026-11-26 by the person who asked for the comparison, is
  that the gap is the test environment not holding all the data. It is not shown: cost centres no unit has as its own
  would look the same (one unmatched code is on 105 of the 1 500 agreements), so the comparison is made again where
  both sources are current before the unit view is called complete.
- **The cost centre is on the agreement, hardly ever on the item.** Of the 1 500 newest items in use, 3 have an
  `Account`. A unit's costs are read from `/sla`, and an item's cost centre is its agreement's.
- 1 500 agreements with one field took 27 seconds, against 6 for as many items. A unit's view must filter in POB, not
  read widely and sort here.
- **One unit's agreements are one filtered read.** `filter=Account.Id=<eight digits>%` on `/sla` answers only rows
  whose cost centre starts with the code (every row checked, four codes tried); `*` matches nothing. With price,
  quantity, period and cost centre asked for, the four answered 45 to 487 rows in 1.2 to 7 seconds, spread over 10 to
  26 cost centre rows each. That is slow for a page but not heavy for POB, so the unit view asks for one code at a
  time and never reads across units. Not tried: whether ended agreements are among the rows, and how to leave them
  out.

**People (questions 1 and 17)**

- A customer has `DomainUserId` ("Domän Användar-ID") and `Mail`; a user (a handler) has `DomainUserName`, `IsActive`
  and `UserGroup`. Among the 3 000 newest customers `DomainUserId` was empty on 1 034 and held by two records on none.
  Its form (with or without a domain part) was not looked at.
- **A customer who is gone is marked, not removed**: `Virtual.IsLogicallyDeleted` is 1. Of the 3 000 oldest customers
  2 271 carry it.
- **An item in use keeps pointing at such a customer.** At least 200 items with status Drift have a contact marked
  as logically deleted (the question was capped at 200). So "no active employee" is told by an inactive customer who
  is still linked, not by an empty field. This is the first half of question 17 answered as the plan assumed. How
  soon the mark follows the directory is not answered.
- A customer also carries `Virtual.CUS_CUS_PK` ("Chef") and a previous manager. Clew does not use them: who reports
  to whom is SCIM's to say (D151 item 4).

**To take up**

- Not tried: any write, what the key may write (question 18), a case of the termination kind (question 16), a change
  of `Account` (question 20), a reference field on a case (question 11), and everything about errands (questions 2
  and 5). Question 9 is the identity provider's and has not been asked.

**A person in POB, and what they hold (2026-11-27)**

Read the same way, and then through the connector from the development stack.

- A customer's account (`DomainUserId`) is kept with a domain before it, `DOMAIN\account`, one and the same domain on
  every record read; none was found by the bare account. Asked for by how the account ends, 22 of 24 and 39 of 40
  people in two samples of a masked copy of the directory were found, each as exactly one record. The connector asks that way and compares the
  record here, and an installation may name the domain.
- A filter on a reference's id works (`Customer.Id=…` on an agreement, `Contact.Id=…` on an item) and gave the same
  rows as the account did, so a person's rows are asked for by their record's id.
- What a person holds is best read from the service agreements: of 118 agreements read, every one had a service, a
  price and a start date, 74 named an item and 42 had an expiration date. Of 68 items in use, 67 had an agreement.
- The enumeration of periods answers at `/enum/SLM.Periods/`, with the slash at the end. The agreement's own
  `PricePeriod` says "styck" on most rows while the service's label for the web says a year. Which one a price is for
  is a question for POB's system administrator; the connector shows the service's label.
- **Built:** `servicedesk` with `SERVICEDESK_SOURCE=pob` answers `servicedesk.person` and `servicedesk.equipment` from
  POB, with the identity check of D151 item 3, and a manager signed in to the development stack read a report's
  services with their prices. Requests and orders over POB, the fold of `connectors/pob`, ending and moving are not
  built.
- **A unit's costs are a page of their own, not a tab of the unit, and name nobody.** A read about a unit takes
  `keys`, answers one row a key and has four seconds, and one cost centre takes about five, so `servicedesk.costs` is
  a read without input, "IT-kostnader" at `/tools/servicedesk.costs`, for the unit Clew signed the caller as manager
  of. This departs from the design above, which placed the read on the unit's page. An agreement read by cost centre
  carries its customer record's id but not the account, and a referenced record's fields cannot be asked for, so the
  rows are per service: how many, how many with nobody registered, the price for a year. Per person, and with it the
  group "Utan aktiv medarbetare" by name, needs a read from a customer record's id to an account, which is one call a
  person and not built. `servicedesk.mine` is the person's own page, "Mina IT-tjänster".
- **An open page reads its sources again every two seconds in the development stack**, because sources that do not
  answer are retried and every attempt wakes the page. Three calls to POB each time is what the test POB met before it
  stopped answering, twice. The connector now sends one call at a time, keeps what a person holds and a cost centre's
  services for five minutes, and leaves a POB that does not answer alone for a while. Whether the load was the cause
  is not established.
- **Per person is Personal's tab.** `servicedesk.person` is a read about a person, so Clew offers it on Personal as
  "IT-tjänster": each of the manager's people with how many services and their price for a year, named from Clew's own
  directory. It asks about everyone at once (49 keys in the unit tried), which a lookup a person could not answer in
  four seconds; POB reads the same field twice in a filter as "any of them", so the group is one call for the
  customer records and one for their agreements, under three seconds together. What that tab does not show is what the
  cost centre pays for people who are not the reader's.
- **Everyone on the cost centre is a page, "IT-kostnader per person"** (`servicedesk.costsByPerson`), asked for by
  Oliver Borgström on 2026-11-27: one row for each person POB has a service on the cost centre for, the reader's
  people or not, named as POB names them and linked to the person in Clew where POB's record carries an account, with
  POB's own mark of a record no longer in use. The accounts of the cost centre's records are one call by id. For the
  unit tried it was 49 people, 41 of them linked, in five seconds the first time.
- **A manager of several units sees them beside each other, without choosing first** (Oliver Borgström, 2026-11-27,
  after a colleague's note that IT ties its services to the responsibility and that a head of several preschools
  should see the costs for each). "IT-kostnader" (`servicedesk.costs`) is one row a unit Clew signed the reader as
  manager of (`assignments`, D135), with a sum; a row opens that unit's services (`servicedesk.costsByService` with
  `unit`), and the pages per service and per person take one unit or all. The connector takes a unit from the input
  only when the signed actor is its manager. Because the right follows the unit and not the person, a new manager
  reads the costs as soon as Clew has them as the unit's manager. Which source says who that is, the people's
  reporting line or the service that states who holds a responsibility, is still the installation's to decide.
- **The pages are records with key figures, as the prototype's are** (Oliver Borgström, 2026-11-27). "Mina
  IT-tjänster" and "IT-kostnader" are `record` views of the closed catalogue: the key figures (the price for a year,
  how many services, how many with nobody registered, how many people), for a unit the price by type of service as
  bars, and then the rows. The table a unit is "IT-kostnader per enhet", whose rows open "IT-kostnader" for the unit;
  the page per service is gone, since its rows are the record's. Two things in Clew's own page for a record changed
  with it, for every source: the key figures and the series stand before the item table, and a series over
  categories is drawn as bars. No source but this one has a record with either today. What the prototype has and
  this does not: the cost for a month, and the group of people who have left with a button that ends their
  services.
- **An entry of its own under the header (2026-11-30).** The prototype's IT services have a tab of their own in the
  row under the header. In Clew a connector's page was a tool under "Verktyg" and the row was Clew's own pages. Oliver
  Borgström asked for the entry, so an administrator may now move a view of the menu to the row, at most three in an
  installation ([D152](../decisions/D152-an-administrator-may-move-a-view-of-the-menu-to-the-row-under-the-header.md)).
  Which of the service desk's pages stands there is the installation's choice; nothing in the connector asks for it.
- **Ending and moving are orders to the desk (2026-11-30).** Oliver Borgström asked for the services of people who
  have left or changed unit to be seen on the unit, and to be ended or moved to another cost centre from there. Asked
  how, he chose: an order to the desk as a case, never a change of an agreement from Clew; the manager of the unit that
  pays may ask for a move; and nothing is written to a POB before the desk has said how. So "Ending services nobody
  holds any longer" and "Moving a person's services to their new unit" above are superseded where they differ: both are
  actions about one person's services on one unit (`servicedesk.holder`, opened from that person's row of
  "IT-kostnader per person"), the write is one case found again by a reference, no item or agreement is updated, and
  the paying manager orders the move. D151 item 7 is amended to say so.
- **What POB can and cannot tell (2026-11-30).** A person who has left is marked on their record, and their running
  agreements stay on the cost centre: in three cost centres read, 0, 1 and 2 people were so marked with running
  agreements. Whether a person has moved was first taken as something POB cannot tell: the cost centre on a person's
  record was empty on every record read, the agreements carry no organisation, and the organisation on a person's
  record carries no cost centre (72 people over five cost centres). That looked at cost centres only. Oliver Borgström
  asked whether POB does not show it anyway, and it does: the organisation on a person's record has the number the
  unit has in the directory. Of 116 people with running services on six units, POB had 80 on that unit, 29 on another
  unit of the directory and 7 on none it knows; where the directory knew the person too, the two agreed for 99 of 104.
  So the connector marks a person as belonging to another unit from POB and the unit Clew signed, with no read of
  Clew's core: the installation states which of POB's organisations are which unit, the person's row and page say
  "Hör till <organisationen> enligt IT-servicedesken", the key figure is "Slutat eller bytt enhet", and an order to
  move names the organisation to the desk. The organisation on a person's record carries its number and, on most
  records, its name.
- **POB's API as it describes itself.** `PUT /case` creates a case and `POST /sla` changes an agreement; a case has a
  field for an external case id and references to an agreement and an item. Which case type, category and group an
  order takes, whether the key may create cases, and whether a list can be filtered on the reference field are not
  known: orders are built against a made-up POB, are off by default, and have never been sent to a real one.
- **The page looks more like the prototype's (2026-11-30).** Four key figures stand directly under the title, across
  the page: the price for a month (a twelfth of the year's), for a year, how many services for how many people, and
  what is still paid for people who have left. A source's key figures are drawn with the tile every key figure in Clew
  has. The price by type of service is the prototype's list of bars, a row a type with how many services it is and
  its price in words, with no chart and no table under it. What the prototype has and the closed catalogue of views does not give: a list of people with a button on the
  unit's page, a row of a record's table that opens something, and two columns of cards. Those need a decision that
  opens the catalogue (D100).
- **The figure leads to what it counts (2026-11-30).** The way to act was four pages: the costs, a menu, everyone on
  the cost centre, and one person. Oliver Borgström asked why the page that says something needs him does not lead
  there. The key figure "Slutat eller bytt enhet" is now a link to a page of exactly those services, a row a service
  with who it is registered to and whether they have left or belong elsewhere, and a row opens that person's services,
  where the order is placed for all of them at once. A source's key figure may lead to a read of its own connector
  ([D157](../decisions/D157-a-sources-key-figure-may-lead-to-the-read-that-lists-what-it-counts.md)), and the page may
  be narrowed to one cost centre by a choice under its title
  ([D156](../decisions/D156-a-views-choice-may-take-its-options-from-the-answer-and-a-record-may-have-one.md)).
- **A page of services shows what is read (2026-11-30).** The first time a manager of three units opened
  "IT-kostnader" after the caches were cold, the page said that the desk did not answer: three cost centres read one
  at a time took longer than the seven seconds a page has. Oliver Borgström chose that the page shows the units that
  are read. It is then titled "2 av 3 enheter", names the others under "Hämtas fortfarande", and every key figure, the
  bars and the sum say how many of the units they are over, so a part is never read as the whole (D151 item 9). By
  person, a unit still being read is one row that says so and nothing is summed. With no unit read yet the page has
  nothing to show and says that the desk does not answer.
- **Whose a service is, checked.** The account led to a record with the person's own name in 41 of 44 cases and to
  one of the two names in the other 3. The customer on an agreement was the contact on its item in all 148 cases
  where both were there. A physical contact was set on 17 of 161 items and was someone else in 2. Shared equipment
  is registered on a contact too, and only 33 of 161 items said whether they are personal or shared, so a manager can
  stand with a row of screens that others use.
- **What an item is comes from the item, never from its description.** The kind, the article, the serial number and
  a designation are shown on a person's list. The description is a text about where the item stands that often
  names a person, and is not read.

**A comment on a case (2026-12-04)**

Tried on Clew's own test case 1150073 in the test environment, at Oliver Borgström's request. One comment was written.

- **There is no comment call.** POB's description (`/doc`) has no endpoint for a comment or a message on a case. Text
  is added by changing the case: `POST /case` with `{ Type: 'Case', Data: { Id }, Memo: { <type>: { Memo, Extension } } }`.
  It answered 200 with an empty body.
- **The text is added, not replaced.** Sent without `Style`, the comment became a new entry at the top of the memo, and
  the description under it was kept. POB stores the memo as HTML, one block per entry, newest first, even when the
  text was sent as `.txt`. What `Style` (0, 1 or 2) and `HandleSeparators` change is still not known.
- **The memo types in use are `Problem` and `Solution`.** All 40 newest cases had `Problem`, 39 had `Solution`. The
  person's own description is in `Problem`, so a comment from the person belongs there too.
- **POB does not say who wrote an entry or when.** The entry has no author or time, and the case's history got no
  row for it. Everything is written by the API's own user. A comment from Clew must therefore say in its own text who
  wrote it and when.
- **Nothing to find it again by.** An entry has no reference field. To avoid writing the same comment twice after a
  timeout, Clew would have to read the memo back and look for its own text, or put a short mark in the text.
- **Not tried yet:** whether the desk's handlers are told about a new entry, and whether a case that is closed takes a
  comment.

**Built 2026-12-04**, behind `POB_COMMENTS=on`. The comment goes into the `Problem` memo. Its first line says who
wrote it and when, and its last line is a mark made from Clew's operation id. The connector reads the memo before it
writes and does not write a mark that is already there. On the request's page the entries Clew wrote are the comments
and every other entry is the description. A closed case takes no comment (decided after the review of the same day). Sent from Clew the same day on test case 1150073, signed in: POB has
the entry with the name, the time and the mark, and the case's page shows it as "Din senaste kommentar". How it
works is in the
[connector README](../../connectors/servicedesk/README.md#a-comment-to-pob).

## Phase 1 · POB becomes an adapter of servicedesk

No new surface: the same reads and actions, from either source.

- The moves in the table above; `connectors/pob` removed; `connectors/README.md` says `servicedesk` is a product
  connector with a fixture as its default source.
- The identity check on whenever the source holds a credential, and in the development stack.
- The errand profile on the fixture, with handler records.
- The API adapter checks its configured fields against POB's description at start, as `pob.mjs` does.
- **Done when** the unit suite runs `servicedesk` on the fixture and on the adapter against recorded POB answers, the
  connector check passes, the development stack lists requests and errands, and D151 lands.

**Built 2026-12-03, after phases 2 and 3.** `connectors/pob` is removed and its rule, identity check, access log,
listener and case configuration are in `servicedesk` (`cases.mjs`, `http.mjs`, `POB_CASE_TYPES` and the settings
beside it); the fixture has a handler's view and a fault report, and POB answers requests and errands through the same
port. Not as planned: the identity check is on for POB and is not turned on in the development stack, whose fixture
knows the person by Clew's assertion; the fault report is not sent to POB; the case adapter's tests run against
answers written for them, not recorded ones, since no case has been read from a POB; and `pob.unitCosts`, built after
this plan was written, was not carried over ([D148](../decisions/D148-a-unit-carries-the-identifiers-other-systems-know-it-by.md)).

## Phase 2 · What a person and a unit pay for

- `servicedesk.equipment` with every kind of item and its cost.
- `servicedesk.unitServices` on the unit's page: per person, the group "Utan aktiv medarbetare", per category, per
  article.
- The cost-centre mapping and the completeness rule, with tests that a unit the reader does not manage is never asked
  about, an item on another cost centre is never answered, and a cut list carries no sums.
- **Done when** the reads answer from the adapter against recorded answers, a test in `tests/a11y` covers the unit's new
  table, and the page reflows at 320 px.

## Phase 3 · End and move services

- `servicedesk.terminate` (about the unit, the items the manager chose) and `servicedesk.moveServices` (about a report),
  their effect reads and the lookup; the steps; the receipt that can say "3 av 4".
- Tests: a decision run twice is one case; a failure after the case is created finishes on retry; an item with an
  active employee, on another cost centre, already ended or already on the right cost centre is never touched and is
  named in the receipt; a move to a unit the reader does not manage is refused.
- Nothing in Clew's core, as long as question 17 is answered yes.
- **Done when** an ending is seen from the unit's page and a move from the person's page, each to its receipt, in the
  development stack.

## Phase 4 · Reminders

The group and its sum on the unit's page, the scan's card about the unit, the summary on a report's page, and the
leaving layer's item "Säg upp IT-tjänster". Then the whole flow
against POB's test environment, signed in as a test manager, which is what makes D151 `accepted` under D102.

## What this does not settle

- **Should a person see the price of what is registered to them?** The prototype shows it to everyone.
- **What the desk is called.** `servicedesk` says "IT-servicedesken"; POB's connector said "IT-supporten". The source's
  label could be configuration.
- **Which area its cards are filed under.** `servicedesk` files them under `it-service`, `pob` under Clew's `requests`.
- **The service catalogue's article list and prices as a page of their own.** The prototype links to it; nothing here
  builds it.
- **A screen-reader pass** of the unit's page and the person's page with the new rows, as for every new flow.
