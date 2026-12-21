# servicedesk: the IT service desk, on a fixture or on POB

A municipality's IT service desk: what a person ordered or reported and waits for, the errands a handler at the desk
has, a fault report the assistant prepares and the person sends, a comment the person adds to one of their requests
from its page, an order placed for a person from the desk's catalogue, and the equipment the desk has registered to a
person. One connector whose source is an adapter
([D151](../../docs/decisions/D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md)): the fixture
by default, as the development stack and the unit suite meet it, where the desk is a kind of system and not a product
(D52) and every request and device is made up; or POB ([POB as the source](#pob-as-the-source)). An independent Node
service behind the connector protocol that imports nothing from the rest of the repository (D21); the shape is
[incidents](../incidents/README.md)'s, with the same store and switches.

It answers two profiles, and nothing relates the two lists. The requests profile (D123): Clew lists its
`servicedesk.requests` with every other such read as `clew.requests`, "Mina beställningar". The errand profile (D35,
D89): its `servicedesk.errands` is listed with every other case system's as `clew.errands`, "Mina ärenden". **The same
case is a request for the person who reported it and an errand for the person who handles it**, under two refs
(`request:servicedesk:<id>`, `errand:servicedesk:<id>`), and each opens it in their own role only.

The development stack's boarding layers (D124, `scripts/boarding-development.ts`) name two of its capabilities as what an
item is done with: `servicedesk.order` with the catalogue's item (`servicedesk.order?item=laptop`, `access-card`,
`system-access`), which the item's row on a plan starts for the plan's person on the same path the person's page uses,
and `servicedesk.equipment`, which the row of "Lämna tillbaka utrustning" opens with the person. The names are data in a
layers file; nothing of Clew imports the connector, and an order placed does not tick the item.

## Capabilities

| Capability | Kind | What |
|---|---|---|
| `servicedesk.requests` | read, the `requests` profile | The asking person's own orders and fault reports as `RequestRow`s: open ones, then the 100 closed last, however long ago that was. Input `{}`. The label is the desk's number and the type ("SD-26110041 · Dator, Beställning"), never a subject, a description or a name. A row opens `servicedesk.request`. |
| `servicedesk.request` | read, detail | One request with its free text (subject, description, the desk's latest note, the person's own latest comment), the person's own only; anyone else's is not found. `model: false`, opens in the panel. |
| `servicedesk.comment` | execute, about a record | "Lägg till en kommentar" on the page of a request the person made (D137): `about: { record: 'servicedesk.request', params: { ref: 'ref' } }`, so Clew fills `ref` from the request's page and asks for the text (`long-text`). A comment on anyone else's request is not found. Deduplicated by Clew's operation id and read back through `servicedesk.lookup` (D45); the desk also keeps the comment under the operation id. The request's read shows it afterwards in the case's history, "Beskrivning och kommentarer": over POB as the memo entry it is, from the fixture after the case's text under "Din kommentar" and when. |
| `servicedesk.commentEffect` | read | "Det här händer": the comment is added to the request, and which group sees it. Checked as the comment is, written nowhere. |
| `servicedesk.order` | execute, about a person | Orders a laptop, a phone, an access card or access to a system for the person: the caller themself, or a direct report of a manager (`person.admits: ['self', 'managed']`, D117). Asks what (a choice) and an optional message. Deduplicated by Clew's operation id and read back through `servicedesk.lookup` (D45); the desk also files the order under the operation id. The request is the caller's: it shows in their list and on their cards, and records who it is for by user name. |
| `servicedesk.orderEffect` | read | "Det här händer": what is ordered, for whom ("till dig", "till medarbetaren"), which group handles it and the day it is expected. Checked as the order is, written nowhere. |
| `servicedesk.lookup` | read | The read-back of an order or a comment by operation id, for the person who made it. |
| `servicedesk.errands` | read, the `errands` profile | What the asking person **handles**: the cases assigned to them, and those waiting in a group of theirs with no handler. Closed ones are not listed. What waits on the person first, then the oldest. The label is the same as a request's; a row has the shared `state`, the desk's own status, who it waits on ("Dig", "Din grupp", "Anmälaren", "Parkerat till 12 nov."), the group and when it last changed. The profile's `reported` view answers no rows: what a person reported is a request. |
| `servicedesk.errand` | read, detail | One errand with its title, the reporter's own description and a link out where the desk has one, for its handler only; anyone else's is not found. `model: false`. |
| `servicedesk.reportFault` | propose, `model: true` | "Felanmäl IT". A fault of any kind in IT; the tool tells the assistant that a fault in the premises is not one and that nothing is prepared for it. Writes nothing: answers a work item with one button, "Skicka felanmälan". The assistant calls it with what the person has said, and Clew shows that as a draft of the button's answers, which the person can change. The button carries what the desk suggests (D162): the person's own computer as `computer`, filled in when there is one, or several (at most 25) for the person to choose between; only when the assistant says that the fault is in the person's own computer (`about: 'own-computer'`, the assistant's alone, which the form does not ask). The place is filled in only where a unit the person is employed on has the name of one of the desk's places, and the assistant never asks for it; one the person names is looked up (D163). Whom to contact is filled in with the person, and the address and phone number Clew's directory has for them (D165). |
| `servicedesk.createCase` | execute, never a tool | "Skicka felanmälan": files the fault report. Asks what is wrong, which is all it requires, and takes a computer's name, a place and whom to contact (name, phone number, address) from whoever wants to give them. The text names the unit the person is employed on, and the place's address when the place is one of the desk's (D165). What kind of fault it is and whose it is are not asked. The reporter is the person who sends it and never an input. `manual`: Clew does not send it again by itself, and the desk keeps the operation id, so one decision is one case. The receipt names the new request. |
| `servicedesk.createEffect` | read | "Det här händer" for exactly that input: what is filed, in which category and with which group. Written nowhere. |
| `servicedesk.person` | read, about a person | One row per key: how many devices are registered to the person, and how many orders for them are not delivered. Read about oneself, every such order counts; read by anyone else (a manager), only the orders someone else placed on the person's behalf, never what the person ordered for themself. A section on the opened person; its row opens the equipment. |
| `servicedesk.equipment` | read, list | The devices registered to one person: type, model, inventory number, since when. |

The area `it-service` ("IT-service") is everyone's. The scan gives one card per open request the person made: waiting on
"IT-servicedesken" while it is the desk's move, the person's own work when the desk waits for them (it asked something,
or a delivery is ready to collect), due on the day the desk expects it, with "Se beställningen" or "Se felanmälan" as its
one action. A card for an order placed for someone else names that person by key (`subject`), never by name. Every scan
is a complete observation, so when the desk closes a request its card resolves.

The area `it-costs` ("IT-kostnader") is a manager's, and is declared only by a desk that takes a manager's orders
(`POB_ORDERS` `dry` or `send`): without them there would be nothing to do about a card. For each unit Clew signed the
person as manager of, the scan gives:

- **a card a person who has left** and still has services on the unit's cost centres, "Säg upp IT-tjänster för en
  person som har slutat": how many services and what they cost a year, a row a service, "Säg upp tjänsterna" as its
  button (the order `servicedesk.endServices`, which asks where the equipment is and whom to contact) and "Visa
  tjänsterna" beside it;
- **one card for those the desk has in another unit**, "IT-tjänster för personer som har bytt enhet": how many people
  and services and what they cost, a row a person (where the desk has them, how many services, the price; the fifty
  dearest), "Begär byte av kostnadsställe" as its button and "Visa tjänsterna" beside it, which opens the list
  "Slutat eller bytt enhet" for the unit. They are one card because they can be many (most of a unit, where the desk's
  organisations and Clew's units differ). A row is ticked by the manager and never beforehand: the desk may be
  behind, and each person is the manager's to judge. The button is the order `servicedesk.moveSelected` for the
  people ticked, sent their rows' words as `refs`: a case a service as for one person, each saying whose it is and
  where the desk has them, and a receipt of a row a person under the row's own word, so the card knows whom the order
  is done for. Only a person the desk has on another unit is taken; one ticked who is no longer that, or whose
  services are all ordered, is said before the manager decides and nothing is ordered for them. An order is at most
  twenty cases here too: a person is taken whole while they fit, the rest are rows that say "inte beställd än", and
  the next press takes them.

**The assistant can prepare both, and is never told who** (Oliver Borgström, 2026-12-21). Three capabilities are the
model's where orders are on, each for a manager only and none taking anything:

- `servicedesk.toActOn`, a read ("IT-tjänster att säga upp eller flytta"): a table a unit of how many people have
  left, how many the desk has elsewhere, their services and a yearly sum, with the totals and `advice` beside the
  rows: one string in words the assistant can pass on (which tool prepares what, or the way to a person's page when
  the desk has nobody elsewhere). No name, account or word of a person is in it. It is a table so that a person who
  is shown it without a model reads rows under Swedish labels (a row opens "Slutat eller bytt enhet" for the unit);
  the advice is a fact beside the rows, which the model is given and a table does not draw.
- `servicedesk.prepareMove`, a propose: the work item "Begär byte av kostnadsställe för IT-tjänster" (topic
  `servicedesk:move`), which is the card above about **every** unit the person is manager of: a row a person, said
  which unit where there are several, nobody ticked, and `servicedesk.moveSelected` as its button with no `unit`, so
  the order finds each person's unit by the row's word.
- `servicedesk.prepareEnd`, a propose: the work item of the **one** person who has left (topic
  `servicedesk:end:<word>`), with `servicedesk.endServices` as its button, which asks for the place and the contact.
  With several who have left it prepares nothing and says each has a card in Att göra: the assistant is told nothing
  that could pick one of them.

A propose answers a work item or is refused, and Clew tells the model of a refusal in its own words, never in the
connector's. So each propose's description says what a refusal means (nobody to choose among) and to read the advice
of `toActOn` then.

The work item the assistant prepares stands beside the scan's cards, since a propose's item is the one the person
asked for, and the scan does not keep it: its rows are as the desk had them when it was prepared. It is handled when
an order placed from it goes through, and asked for again while it is open and undecided, Clew brings it up to date
with what the desk has now. A row that is no longer current (ordered from the unit's own card since, or moved by the
desk) is said in the dialog before the manager decides, and nothing is ordered for it.

A unit is taken on its own by these three, as by the scan. One that is not read in time, or cannot be read, is
answered with what the scan last kept of it; where the scan has every unit kept the wait is five seconds, not the
twenty a page has. A unit that is still missing, or whose list may be cut, is left out and said (in `advice`, and on
the prepared work item), never an error the model is told to correct; with nobody found it is an outage, since
"nobody" cannot be said of a unit that was not read, and an ending is prepared only when every unit was read, since
only then is the one who has left known to be the only one. An order from the work item about several units reads
the units its ticked rows were last seen on, not every unit, and is held up by an unread unit only when a ticked row
was not found among those that were read.

The orders themselves are never the model's (D8), and the pages that name people stay closed to it.

No card names a person in its text (D151 item 10): a row names the person by their account where POB's record carries
one, which Clew shows to a reader who may open them, and the card says which unit it is about (`subjects`). A service
that is already ordered is left out, and a person with nothing left to order raises no card, so the card the order was
placed from stands as its receipt and the card about the others changes. The startsidan prototype gives a notice and a
row in "Att agera på" for a person who has left; a card is both in Clew.

The scan keeps what a unit pays for an hour, in memory, so a manager's visits do not each read every cost centre again
(Clew asks for a scan at most once a minute while a person is there; the pages keep a cost centre five minutes). What
this connector has ordered is read from its own store each time, so an order shows at once. Each unit is read and kept
on its own, and the reads are background work to the adapter: every call to POB they make waits in a line of its own,
behind the calls a person is waiting for, so a morning of managers' scans neither fills the line a fault report or an
order waits in nor stands before them in it.

A unit that is not read within the time a scan has makes the answer `partial`: its cards are neither made nor
resolved, the read goes on and is kept when it comes, and the next scan has it. A unit that cannot be read, or whose
list may be cut, takes nothing from the other units. It is answered with what was last read of it for up to a day, so
its cards stand as they were; it is tried again after five minutes, not at every scan. One that was never read here
keeps the answer `partial` for an hour from the first failure, and after that the scan answers without it (the
operator's log says so once): a unit that is never read must not keep a person's other cards, a closed request's
among them, from ever being resolved.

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
`listRequests`, `getRequest`, `listErrands`, `getErrand`, `reportFault`, `createRequest`, `findByReference`,
`listEquipment` and `catalogueItem` answer promises; the in-memory fixture over the connector's store is the full
implementation, and a real desk is another one passed as `createConnector({ desk })`: `pobDesk` is the second one
(below). A desk names the capabilities it stands behind in `supports`, and the connector declares no more. `STATUSES`
says what each of the fixture's statuses means, for the person who waits and for the one who handles; a desk whose
statuses are an installation's own says it on the record (`StatusKind`, `StatusWord`).

`listErrands(account)` answers each case with how the person stands to it (`assigned` or `group`), and `getErrand` and
`getRequest` take the person too: which records are a person's is the desk's to say, and the connector never filters a
desk's answer into one. `cases.mjs` holds that rule for a desk whose API takes one credential (`caseDesk`, below).

The seeded records (`fixture.mjs`) are relative to the day the store is seeded, for the development directory's people:
Hillevi (a manager) has an order for Anna on its way, a fault report the desk waits on her for, a new request and a phone
delivered two days ago; Anna a fault report being handled; Hassan a phone ready to collect and a solved fault report;
Mikael a request being handled. Each of them, Erik, Maria, Johan and Karin has two to four devices. Mikael is also the
desk's handler: Hillevi's and Anna's fault reports are assigned to him, and he is in the groups Klientsupport and
Mobilsupport, so a case there without a handler is in his queue. A fault report is filed as an `Incident` in the
category Dator with Klientsupport. A fixture seeded before this has no handler on its records until it is seeded again
(`FIXTURE_RESEED=true`).

## POB as the source

With `SERVICEDESK_SOURCE=pob` the desk is POB, Wendia's service desk system, read through its own API
([D151](../../docs/decisions/D151-the-it-service-desk-is-one-connector-and-pob-is-its-first-adapter.md)). `pob.mjs` is
the only file that knows POB's paths and field names. It reads with `GET`, and creates a case only for an order to
the desk (`POB_ORDERS=send`, below). Two parts of what D151 describes are built for POB: **what a person holds and what
a unit pays for, with prices** (the reads below, worded as "IT-tjänster"), and, when the installation names the case
types (`POB_CASE_TYPES`), **the cases**: what a person reported and what a handler has
([Cases from POB](#cases-from-pob)). The former `connectors/pob` is folded in here (D151 item 2); there is no `pob`
connector. A fault report is written to POB as a case where the installation says what a reported fault becomes
(`POB_FAULT_TYPE`, [A fault report to POB](#a-fault-report-to-pob)). A person can comment on a case they reported
where the installation turns it on (`POB_COMMENTS=on`, [A comment to POB](#a-comment-to-pob)). Not built for POB: an
order from the catalogue.

| Capability | What |
|---|---|
| `servicedesk.person` | The section "IT-tjänster" on a person's page: how many services, and their price for a year. For the person themself and for their manager |
| `servicedesk.equipment` | The list behind it: service, type, what the item is (its kind, article, designation and serial number), the item's number, whether POB says it is the person's own or shared, price, what the price is for, since when |
| `servicedesk.mine` | `model: true`: the assistant may read it, to say what the person has. The page "Mina IT-tjänster" (`/tools/servicedesk.mine`), a record: the caller's own services with the key figures first (the price for a year, how many, how many types), then the same rows as the list. An administrator may put it under Verktyg |
| `servicedesk.costs` | The page "IT-kostnader" (`/tools/servicedesk.costs`), for a manager, a record: the key figures (the price for a year, how many services, how many with nobody registered, how many people), the price by type of service as bars, and one row a service, the dearest first and a sum last. Every unit Clew signed the caller as manager of, or one of them (`unit`). Narrowed by two choices under the title, the cost centre (`account`, D156) and the type of service (`kind`, D166). A row opens the service (`servicedesk.service`). No person is named |
| `servicedesk.service` | The page "IT-tjänst", opened from a row of "IT-kostnader" (D166): one service on one cost centre of the caller's unit. Key figures: the price, how many for how many people, how many with nobody registered (a link to those alone) and how many registered to someone who has left or moved. A row each: whom it is registered to (the name leads to the person in Clew where POB's record carries their account), whether they have left or belong elsewhere, what the item is called (its designation, a computer's name), its model and, for a thing, its serial number (read from POB's item as a person's list reads them), since when, the price; a registered row opens "IT-tjänster på enheten" for that person. Shows all, those registered to a person, or those registered to nobody (`who`) |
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

An order is a case a service in POB (`PUT /case`), as the desk's own forms file one a device; nothing on an agreement
is changed. Each case names its agreement and what the item is (its name, model and serial number) in its text, and
refers to the item where the installation names the field (`POB_ORDER_ITEM_FIELD`). Its title is the form's own,
"Uppsägning <tjänsten>" or "Byte av kostnadsställe <tjänsten>". A case is found again by a reference made from Clew's
operation id and the agreement before anything is created, so a decision sent twice makes each case once, and a
connector that lost its log reads the cases back by how their references begin. A reference is
`clew-<the decision>-<e or m>-<the agreement>`, so a case read back says what was ordered for which agreement.

- **One order is at most twenty cases.** Each is read by the desk's first line and answered with the desk's own mail.
  A person with more services has the first twenty ordered; the dialog and the receipt say how many are left, and the
  next order takes them. The number is this connector's own and has not been agreed with a desk.
- **The cases are made in as many lanes as POB is sent calls in** (`POB_IN_FLIGHT`; one after another by default). A
  POB that takes none of them is an outage and nothing is ordered. One that answers no part of the way is not asked
  for the rest, which are answered as failed, and the manager orders those again.
- **The answer is given within twenty seconds.** Clew waits twenty-five for this connector and a case takes several
  (2026-12-18, POB's test environment: eight seconds for one case, eighteen for four). An order that is not done by
  then is answered as an outage, which Clew records as an outcome it does not know and reads back; the cases go on
  being made, the read-back says the desk does not answer until they are, and then it answers with the receipt.
- **A case that was sent and not answered is never called failed.** POB may have made it all the same (a call that
  timed out, a connection that broke, an answer that could not be read). The order is then answered as an outage and
  the read-back says, a row a service, which cases the desk has: one that is there is ordered, and one that is not is
  "inte bekräftad än" for two minutes after it was sent and only then "inte beställd, försök igen".
- **A connector that lost what an order was about** (its store is in memory and it was started again) reads back the
  cases the desk has and says how many there are, never that the order is whole, and remembers each agreement as
  ordered again from its reference.

What was ordered is remembered in the connector's store, so the page says "Beställt: Uppsägning …, ärenden …", each
row says its own case, and the same service is not ordered twice; with the store in memory that is lost at a restart,
except for what a read-back restores.

Ending asks what the desk's own form for ending a service asks: where the equipment is ("Var finns utrustningen?",
searched among POB's places where `POB_PLACES` is on, and then the case says the place's address and refers to the
place where `POB_ORDER_PLACE_FIELD` names the field) and whom the desk contacts about fetching it. The contact is the
manager who asks, with the phone number and the address Clew's directory has for them (D165); a manager who names
someone else gives that person's number, and nothing of the manager's own is filled in for them. Without a number
nothing is ordered. The text of a case is laid out under the form's headings ("UPPGIFTER INFÖR INHÄMTNING",
"KONTAKTUPPGIFTER VID UPPHÄMTNING"), so the handlers read it as they read the rest. A move carries the manager as its
contact and asks nothing more than the optional message.

**What the desk's own cases look like** (read in POB's test environment 2026-12-18, a copy of production up to May
2026): ending and changing a service come in from the e-service's forms, opened by the group `EU Group` with `Origin`
3 and the form's answers as HTML in the memo `Problem`. Ending a computer, a screen, a dock, a tablet or a printer is
a `Service Request` in the category "IT Ny- & avbeställning av standardiserad tjänst" with the group "IT Support",
titled "Uppsägning Dator/docka/skärm/Chromebook" and the like; ending a phone is the category "Tel Mobil SR
Uppsägning" (`SSR` or `Service Request`; "IT Support", "Tele Inne" or "Mobilsupport"). A change of user, description
or cost centre is a `Service Request` in "IT Frågor & Information från användare & kunder" with "IT Support", titled
"Förändring Dator/Docka/skärm" or "Förändring Mobiltelefon och Abonnemang"; there is no form for a cost centre alone.
POB has no case type for ending a service, so the two categories with "IT Support" are where an installation's
`POB_ORDER_END` and `POB_ORDER_MOVE` point, and the desk sorts the cases on from there. Such a case always carries
`Contact.Customer`, `Contact.Organization`, `SLAInfo.Contract` (a contract, not the agreement), a priority (mostly
`IT4`) and the e-service's own `Virtual.Shop_…` fields for the contact; one about a known device carries `CIInfo.Ci`,
`CIInfo.Item` and `CIInfo.Type`, and some `Contact.Location`. A newer flow, seen only on test cases of November 2026,
files an `SSR` in "Uppsägning av Hårdvara Advania" as a parent with one child case a device, the child naming the
agreement in `Virtual.Shop_JoinSLA` and carrying the supplier's id in `Virtual.ExternalCaseId`; whether it runs in
production was not seen.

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
list can be filtered on the reference field and on how it begins, that an item and a place are written by their id)
is assumed from POB's API description and marked ASSUMED in `pob.mjs`. Not asked of the desk yet: which `Origin` a case
from Clew should carry, whether Clew's reference may stand in `Virtual.ExternalCaseId`, which the newer flow above
uses for the supplier's id, and how many cases one order may make (twenty today).

One case has been created in the test environment, by hand and not by the connector (2026-12-03), which showed how a
create answers: `PUT /case` with `{ Type: 'Case', Data, Memo }` and each reference given as its id answers 201 with a
list of one record whose `Data.Id` is the case's number, where the adapter reads a record and so falls back to the
reference; this POB refuses a case without a priority (`PriorityInfo.Priority`); and a create fires the desk's mail
triggers, which the answer lists.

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
- An agreement carries `Price`, `Quantity`, `ServiceMaster` (the service), `ServiceType`, `ConfigurationItem`,
  `Customer`, `StartDate` and `ExpirationDate`. `Price` is for one, and `Quantity` says how many the agreement is for
  (seen 2026-12-04: the same price for one service whatever the quantity, and 28 of 4 998 agreements in force for more
  than one, every quantity a whole number). An agreement for several is counted as that many services and priced for
  all of them, and its row says how many ("Antal"); a quantity that is not a whole number from one up is an outage, and
  none written is one. The enumeration of periods (`/enum/SLM.Periods/`, a constant of the product) is the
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
| `SERVICEDESK_SOURCE` | `fixture` (default) or `pob`. An address or a credential of POB's beside the fixture is refused at start, so made-up records are never served where POB was meant. With `pob`, a `CLEW_URL` that Clew's keys cannot be fetched from is refused at start too |
| `SERVICEDESK_IDP_ISSUER`, `SERVICEDESK_IDP_JWKS_URL` | The identity provider the person's token must come from, and where its keys are. Required with `pob`; with the fixture they turn the same check on |
| `SERVICEDESK_AUDIENCE` | The audience the person's token is bound to. Default `servicedesk` |
| `SERVICEDESK_ACCOUNT_CLAIM` | The claim that carries the directory account. Default `preferred_username` |
| `SERVICEDESK_INSECURE_HTTP_HOSTS` | Hosts that may be reached over plain HTTP, for development. Default `localhost,127.0.0.1` |
| `POB_URL` | POB's API base with the installation's path and version (`https://…/api/v23`). Without it, an administrator gives it on Clew's page ([below](#address-and-key-from-clews-page)) |
| `POB_AUTHORIZATION`, or `POB_API_KEY` or `POB_API_KEY_FILE` | The whole `Authorization` value, or the key alone, sent as `POBApi <key>`. A secret of the deployment; without any of them, an administrator gives the key on Clew's page |
| `POB_ACCOUNT_DOMAIN` | What stands before the backslash in a customer's account. Optional |
| `POB_LIST_LIMIT` | The most agreements one person's list holds. Default 200 |
| `POB_UNIT_LIST_LIMIT` | The most agreements one cost centre holds. Default 700; more needs a longer `POB_TIMEOUT_MS` |
| `SERVICEDESK_UNIT_ACCOUNTS`, or `SERVICEDESK_UNIT_ACCOUNTS_FILE` | A JSON object, or a file with one: a unit's id to the list of its cost centres' responsibility numbers, digits only (`{"unit-skola":["90010100"]}`). Without it "IT-kostnader" answers that the unit has no cost centre |
| `POB_TIMEOUT_MS` | How long one call to POB may take. Default 15000, below the 20 seconds a page waits and the 25 Clew waits for this connector (`CONNECTOR_CALL_MS` in Clew's connector registry), so deploy the two together. A read the page gave up on goes on and is kept for the next time it is asked. A POB that has not answered by then is left alone for 15 seconds; one that cannot be reached at all for 15 seconds, twice as long each time up to two minutes. The connector's log says which |
| `POB_IN_FLIGHT` | How many calls to POB may run at once, and so how many cases of one order are made at once. Default 1; the rest wait, a manager's scan in a line of its own behind everyone else's calls, and more than sixty waiting in a line is an outage at once |
| `POB_TRACE` | `true` logs every call to POB: its path, how many rows and how long. Never a value |
| `SERVICEDESK_UNIT_ORGANISATIONS`, or `SERVICEDESK_UNIT_ORGANISATIONS_FILE` | A JSON object, or a file with one: a unit's id to the numbers of the organisations POB has its people in (`{"unit-skola":["840"]}`). Without it nobody is marked as belonging to another unit |
| `POB_ORDERS` | Whether a manager may order the desk to end services or move them to another cost centre: `off` (default, nothing is offered), `dry` (walked without sending) or `send` |
| `POB_ORDER_REFERENCE_FIELD` | With `send`: the case field that holds Clew's reference, which the case is found by again. Required |
| `POB_ORDER_END`, `POB_ORDER_MOVE` | With `send`: a JSON object each of the case fields that make a case an order to end a service, and to move one (its type, category, group and priority), as the installation's POB names them: where the desk's first line takes such cases in. Required |
| `POB_ORDER_ITEM_FIELD` | The case's reference to the item the agreement is for (`CIInfo.Ci`), written by the item's id for an agreement that has one. Optional |
| `POB_ORDER_PLACE_FIELD` | The case's reference to the place the equipment is fetched from (`Contact.Location`), written when the manager chose one of POB's places. Optional |
| `POB_ORDER_DESCRIPTION_FIELD` | The case field for what the order is about. Default `Description` |
| `POB_ORDER_CONTACT_FIELD` | The case field that links the manager who asked, by their own record in POB. Optional |
| `POB_ORDER_MEMO_TYPE` | The memo the full text goes in. Without it the text follows the description |
| `POB_FIELDS` | A JSON object renaming the fields in `pob.mjs`'s `DEFAULT_FIELDS` |

| `POB_CASE_TYPES` | Turns the case reads on: a JSON array of the case types Clew may read (`["Incident","Service Request"]`). No default: a POB can hold several desks, some of them sensitive |
| `POB_STATUS_KINDS` | Required with it: a JSON object, POB status to `new`, `open`, `waiting-reporter`, `waiting-other` or `closed` |
| `POB_STATUS_LABELS` | A JSON object, POB status to what a person reads, where POB's own value is not a display name |
| `POB_TYPE_LABELS` | A JSON object, case type to what a person reads (`{"Incident":"Felanmälan"}`), where the installation has a word of its own. A type without one reads as POB names it. `POB_CASE_TYPES` still takes POB's names |
| `POB_PROBLEM_MEMO` | The memo type that holds the reporter's own description. Default `Problem` |
| `POB_FAULT_TYPE` | Turns the fault report on: the case type a reported fault is filed as, one of `POB_CASE_TYPES`. No default: what a fault becomes is the desk's to say |
| `POB_FAULT_CATEGORY` | The category a reported fault gets. Optional |
| `POB_FAULT_GROUP` | The group a reported fault is assigned to, by its id (`IT Support`). Optional |
| `POB_FAULT_FIELDS` | A JSON object of further case fields and their values (`{"PriorityInfo.Priority":"IT4"}`): POB refuses a case without a priority. Never the type, the category, the group, the reporter or the title |
| `POB_FAULT_REFERENCE_FIELD` | The case field that holds Clew's operation id, which a fault report sent again is found by. Without it a repeated send is a second case |
| `POB_FAULT_PLACE_FIELD` | The case's reference to a place (`Contact.Location`), written with the place's id when the place said is exactly one of POB's. Empty: the place is in the text alone. Needs `POB_PLACES=on` |
| `POB_FAULT_COMPUTER_FIELD` | The case's reference to an item (`CIInfo.Ci`), written with the item's id when the computer said is exactly one of the reporter's own. Empty: the computer is in the text alone |
| `POB_PLACES` | `on` lets the place of a fault report be searched among POB's places (D163). Everyone who may report a fault then finds every place POB has in use, flats included. Default `off`. Only with `POB_FAULT_TYPE` |
| `POB_COMMENTS` | `on` lets a person comment on a case they reported (D137). The comment is added to the memo in `POB_PROBLEM_MEMO`. Default `off` |
| `POB_CASE_LINK` | The address of one case in POB's own interface, with `{id}` or `{number}` in it |
| `POB_CASE_LIMIT` | The most cases one question may answer with. Default 500. More is an answer that was cut, and the desk then has no answer |
| `POB_TIMEZONE` | The zone POB writes times in, since it writes them without one. Default `Europe/Stockholm` |
| `POB_START_CHECK` | `warn` (default), `strict` or `off`: what happens at start when POB's description of a case lacks a configured field |

`POB_WRITES`, the former connector's switch for the fault report, is refused at start: a fault report is switched on
with `POB_FAULT_TYPE`. `tests/unit/servicedesk-pob.test.ts` runs the connector over a made-up POB that answers in these shapes.

### Address and key from Clew's page

With `SERVICEDESK_SOURCE=pob` and `POB_URL`, the credential variables or both left out, the connector starts all the
same and declares what is missing as settings in its manifest ([D167](../../docs/decisions/D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md)): `pob.url` ("POB:s adress") and
`pob.key` ("POB:s API-nyckel"), each only when the environment does not give it. An administrator fills them in under
Administration › Anslutna system › IT-servicedesken › Inställningar. Until then every call is answered 428 and Clew
shows "Inställningar saknas".

- Clew hands the values over on `POST /clew/settings` as the installation ([settings.mjs](settings.mjs)); a person's
  assertion there is refused. They are kept in this process's memory and written nowhere. After a restart the
  connector answers 428 to the first call, Clew hands them over again and sends the call once more.
- Given the values, the connector asks POB once, within six seconds. A key POB refuses refuses the settings, said at
  the key's field ("POB godtar inte nyckeln."). A POB that does not answer, or answers with an error status, is a
  warning: the settings apply, since they may be right and POB down. An address that is not `https` (or a host in
  `SERVICEDESK_INSECURE_HTTP_HOSTS`), or that carries a user name, is refused at the address's field.
- The key is sent to POB as `POBApi <key>`. A whole `Authorization` value of another form is given in the deployment
  (`POB_AUTHORIZATION`), not on the page.
- What decides whom the connector trusts is never a setting: `CLEW_URL`, `CLEW_CONNECTOR_SECRET`, the identity
  provider's variables and `SERVICEDESK_INSECURE_HTTP_HOSTS` stay in the deployment, as do the unit maps and the
  case settings below.
- With `POB_START_CHECK=strict`, a POB whose cases lack a configured field refuses the settings, as it refuses the
  start when the address and key are in the environment.

### Cases from POB

With `POB_CASE_TYPES` set, the connector over POB also declares `servicedesk.requests`, `servicedesk.request`,
`servicedesk.errands` and `servicedesk.errand`, and its scan gives a card for each open request the person reported.
POB takes one key, so everything about whose a case is happens here (`cases.mjs`), behind the identity check above.

**The rule for which cases are a person's** is three lines (`holds`), and it is deliberately smaller than POB's own
permissions:

| Relation | A case is the person's when |
|---|---|
| `assigned` | they are its handler |
| `group` | it has no handler and belongs to a group they are a member of |
| `reported` | they reported it |

It can show fewer cases than POB would. It must never show more. A colleague's case, a manager's view of a unit's
cases or free search would each mean rebuilding a part of POB's permissions here, and each is a decision of its own.

**Exactly one record.** The person is the account in the token the identity provider signed. It is matched to one
handler record (`/user`) and one customer record (`/customer`) in POB. Two records for one account count as none, and
the person is told that their details in the desk are not unambiguous. A person with no record gets empty lists, and
POB is asked nothing more.

**What keeps a wrong assumption from becoming someone else's case:**

- **One condition per question.** POB is asked for the cases of one handler, one group or one customer. Open or
  closed, the case type and "no handler" are decided here for each case, whatever POB answers.
- **Every record is compared again.** A handler or customer record is kept only if its account is the person's, and a
  case only if the rule holds for it, in the list and again when one is opened. A filter POB ignored adds nothing.
- **What cannot be read is an outage.** An answer that is not a list, a case without an id, a status, a type or a
  time, and a list that may have been cut (`POB_CASE_LIMIT`) make the desk unavailable. Nothing is skipped, since a
  skipped case is a list that looks whole.
- **Only the case types in `POB_CASE_TYPES`.** A case of another type is not listed and not found by its id, also
  when it is the person's own.
- **The description is the reporter's own text and nothing else.** One memo type is read; an internal note never is,
  for a reporter or for a handler. Text stored as HTML is answered as plain text.

**How a status becomes a state.** Statuses are an installation's own, so the meaning of each is `POB_STATUS_KINDS`. A
status with no entry counts as `open`.

| Kind | State for the handler | State for the reporter |
|---|---|---|
| `new` | `waiting-on-me` when assigned to the person, `new` in the group's queue | `new` |
| `open` | `waiting-on-me` when assigned to the person, `active` in the group's queue | `active` |
| `waiting-reporter` | `waiting-on-others` | `waiting-on-me` |
| `waiting-other` | `waiting-on-others` | `active` |
| `closed` | `closed` | `closed` |

A case suspended until a time in the future is `waiting-on-others` for its handler whatever its status, where the
installation names the field (`caseSuspendedTo` in `POB_FIELDS`).

**The access log.** POB's own log shows the connector's key for every read, so the connector says who looked. With POB
as the source, one JSON line on standard output per call:

```json
{"at":"2026-12-03T09:00:00.000Z","capability":"servicedesk.requests","account":"hillevi","outcome":"answered","rows":3,"ms":412}
{"at":"2026-12-03T09:00:04.000Z","capability":"servicedesk.errand","account":"hassan","case":"48211","outcome":"not-found","ms":95}
```

`account` is the one the identity provider vouched for, `case` the id in the ref that was opened, and `outcome` is
`answered`, `not-found`, `ambiguous`, `refused`, `unavailable` or `failed`. Never a title, a description or a name
from POB, and nothing of what a person wrote. How long the lines are kept is the operator's; they are personal data.

**What a case's fields are called** is in `DEFAULT_FIELDS` with the rest, and `POB_FIELDS` renames them:

| Concept | Default | From |
|---|---|---|
| `caseNumber` | `Id` | POB's description of a case (`/entity/Case`), read 2026-11-27 |
| `caseTitle` | `Description` | The same |
| `caseStatus`, `caseType`, `caseCategory` | `CaseStatus`, `CaseType`, `CaseCategory` | The same |
| `caseHandler`, `caseGroup` | `Responsible`, `ResponsibleGroup` | The same |
| `caseCustomer` | `Contact.Customer` | The same |
| `caseOpened`, `caseClosed` | `Times.OpenedDate`, `Times.ClosedDate` | The same |
| `caseChanged` | empty | The description names no field for the last change. Empty means a case says when it was opened |
| `caseSuspendedTo` | empty | Empty means no case counts as parked |
| `userAccount`, `userGroups` | `DomainUserName`, `UserGroupList` | POB's description of a user |

**What a reporter reads has met a POB; what a handler reads has not.** Seen against POB 2.3 in a test environment on
2026-12-03, signed in on the development stack as one person with the token exchange and the check above:

- The start check found every configured case field in POB's description of a case.
- The person's customer record was found by the account, and the cases were asked for by `Contact.Customer.Id`: seven
  came back, each compared with the person again, all closed long ago, so the list, which then held what was closed in the last
  thirty days, was empty. It holds closed cases whatever their age since (D123, amended 2026-12-03).
- One of them opened with its text: `GET /case/{id}`, then `GET /case/{id}/memo?type=Problem&scope=all`, which answers
  `{ Memo: { Problem: { Memo, Extension } } }` when JSON is asked for; the texts are `.html`.
- A case of someone else's, which POB answers with the one key, was not found for the person, and its memo was not
  read. Both are lines in the access log, with the account and the case.
- **A case's status is the enumeration's number as text** (`"3"`), not its name: `POB_STATUS_KINDS` and
  `POB_STATUS_LABELS` are keyed on the numbers of `/enum/SDM.CaseStatus/` (here 5 new, 0 opened, 1 in process, 2
  solved, 3 closed). A case type's id is its name (`Service Request`).
- **A type, a category and a group are named by the reference's id.** In POB the id of such a record is its name
  (`Service Request`, `IT Support`) and its `Description` is a text about it, for a category often a help text for the
  one who files a case. The row of a case created that day first read "1150071 · Fyll gärna i frågan/informationen i
  ärenderubriken, Beställningar, frågor"; the adapter now shows the ids, and a description is never read as a name.
  The names are an installation's own and partly English, and this POB has both a type `Service Request` and a type
  `Beställning`, so the Swedish word for a type is a setting (`POB_TYPE_LABELS`) and never a table in the code.
- **A case can be without a type.** One of a person's 93 reported cases had a type reference with an empty id, and
  the whole list was then an outage ("A case that could not be read"). Such a case is of none of the types Clew may
  read: it is left out, as a case of another type is, and with `POB_TRACE` the log names it. A case whose type POB did
  not answer at all is still an outage.
- A time has no zone, and a case carries no field for its last change.

#### A fault report to POB

With `POB_FAULT_TYPE` the connector declares `servicedesk.reportFault`, `servicedesk.createCase` and
`servicedesk.createEffect` over POB as it does on the fixture: the assistant prepares, the person sends, and the
reporter is the one customer record that carries the account of the person's own token. A person without exactly one
is told so before anything is prepared.

- **What is written.** `PUT /case` with `{ Type: 'Case', Data, Memo }`: the type, the category and the group from the
  settings, the reporter in `Contact.Customer`, the first sentence of what is wrong as the title, the installation's
  further fields (`POB_FAULT_FIELDS`), and the report's text as the memo `POB_PROBLEM_MEMO`, with the extension
  `.txt`: the memo the request's page reads it from again. The text is laid out as POB's own portal form lays a fault
  report out (D165), each line only when it says something: what is wrong; `Datornamn`; then where, with
  `Avdelning/Arbetsplats` (the unit the person is employed on, always), `Plats`, and `Gatuadress`, `Postnummer` and
  `Postort` when the place is one of POB's (its `Addr1`, and its `Addr2` split into postcode and town); then whom to
  contact, `Kontaktperson`, `Telefonnummer` and `E-postadress`. Nothing of it is written into a field of its own: the
  portal's `Virtual.Shop_*` fields are not.
- **What is read back.** POB answers a create with a list of the one record it made; only its id is taken, and the
  case is read as any case is and compared with the reporter before it is a receipt.
- **Once.** With `POB_FAULT_REFERENCE_FIELD` the operation id is looked for before anything is created and written
  into the case, so the same decision sent again answers the case it made; two cases under one reference are an outage
  (D151 item 8). Without the setting a repeated send is a second case. Either way Clew never sends a fault report
  again by itself (`manual`).
- **At start** the fields of `POB_FAULT_FIELDS` and the reference field are checked against POB's description of a
  case, with the fields that are read (`POB_START_CHECK`).

**What is asked.** As little as possible (decided by the product's user, 2026-12-03): what is wrong, and for a computer
its name. The place is there for who wants to say it. The kind of fault, a category and whose fault it is were asked
for a part of that day and are not any more: the desk's handlers categorise the case, and a question that changes nothing only makes
the form longer. POB takes a case without a category (seen the same day). `POB_FAULT_CATEGORY` gives
every fault one category where an installation wants that. The assistant is told that where a thing is, or that it is to be
reported, does not say what is wrong, and to ask; the first trial of a printer gave "Skrivaren står på våning 5." as
the fault. It asks for a computer's name once, and never for the place. The name of a printer or of a colleague is in
the person's own words.

A fault in the premises (a lamp, a lock, heating, water) belongs to another system: the item says that it is not
reported here, and the assistant is told to prepare nothing for it. None of the 129 categories in use in the test
environment is for premises.

**What the report is prepared with (D162).** The work item's button carries `suggested`, which Clew fills the form
in with and tells the assistant about:

- **The computer**, when the fault is in the person's own, is what POB has registered to the reporter: the items of their service agreements whose kind of
  equipment is a computer, each named by the designation POB keeps a computer's name in, else by its item number. One is filled in; several are a choice: the field lists them and takes anything else that is typed, and the assistant asks which (the first 25, saying when there are more). ASSUMED: the kind is a word ending in "dator"
  or "datorarbetsplats" ("Bärbar datorarbetsplats"), and a screen or an accessory is none ("Datorskärm",
  "Datorarbetsplats Tillbehör"). Seen 2026-12-03: one account held five computers and twenty screens, and the first
  rule, any kind with "dator" in it, counted all 25 and so suggested nothing. A person with none, or whose services POB did not answer in full gets no suggestion and writes the name.
- **The place** is filled in where a unit the person is employed on has the name of one of POB's places, and is a
  choice where several places have it (D163 item 6 as amended, D165). That is seldom: on 2026-12-03, 77 of 10 713
  organisations shared a name with a place, and no unit of the trial persons'. POB is given six seconds to say; past
  that nothing is filled in. Otherwise the place is the person's to say, in the conversation or in the form. It is not
  required and the assistant does not ask for it. One the person names is looked up among POB's places; not exactly
  one of them, and the assistant asks which is meant.
- **Whom to contact** is the person: their name, and the address and phone number Clew's directory has for them, which
  Clew signs into the actor because the manifest says `contact: true` (D165). Each is an answer the person can change or
  remove, for a case where someone else is to be contacted. The fixture desk does the same.
- **Whose fault it is** was asked in the form until 2026-12-03 and is not any more: it changed neither the reporter nor
  anything else POB reads. The assistant says it (`about`), and only `'own-computer'` brings the person's own computer, so a
  report for a colleague, and one where nobody has said, gets no suggestion. Clew brings the open work item up to date
  when the assistant asks again. The colleague is named in the person's own words.

**The place is searched (D163).** With `POB_PLACES=on` the field "Plats" searches POB's places
(`servicedesk.places`) by name, description, street and town. POB is asked once an hour for `/location`, whole, with
the fields that are shown: `placeId`, `placeDescription`, `placeStreet`, `placeTown` and `placeDeleted` in
`POB_FIELDS`. A removed place is left out and every other one is there. A place whose id is a number is called by its
description; one POB also has under its name in the same town is shown once. The name is written in the text of the
report. Seen 2026-12-03: 1 054 places, 966 in use, read in under three
seconds.

**What the case refers to.** With `POB_FAULT_PLACE_FIELD` the case also refers to the place, when what the person sent
is exactly one of POB's places, and with `POB_FAULT_COMPUTER_FIELD` to the computer, when it is exactly one of the
reporter's own (the items the suggestion comes from; its id is the item's number). Anything else, a name two records
share and someone else's computer are in the text alone, as everything always is. "Det här händer" says what the case
will be linked to. POB is given six seconds to answer what that is; then the report is sent with the text. ASSUMED: POB
takes both by their id, as it takes the customer; no case has been sent with them. Seen in the test environment
2026-12-03: POB's description of a case makes only the type mandatory; 400 of the desk's fault cases from before 2020
all had a category, 341 an item and 114 a place, and of nine from 2023 on eight had a category, five an item and none a
place; every place on a case was one with a name of its own, none a number. Not written: the category, unless
`POB_FAULT_CATEGORY` gives every fault the same.

**Whose the case is.** The reporter is POB's contact person (`Contact.Customer`), also for someone else's computer:
that person is named in the text, as the reporter wrote it and tied to no account. The case is then in
the reporter's list, the desk answers the reporter, and the person it is about sees nothing of it in Clew. The
connector reads and writes that one field for a person. POB's description of a case has others that may name a person, among them
the collection `CustomerList` ("Kundlista") and the flag `AllCustomers` (seen 2026-12-03); what they mean for who sees
a case is not known. What a manager's report for someone who reports to them should be is an open question
(`docs/maintainers/open-questions.md`).

Seen in POB's test environment 2026-12-03: a case is refused without `PriorityInfo.Priority` ("Du måste prioritera
ärendet korrekt innan det tas vidare!"); a case was created by hand with the fields above, as a `Service Request`,
and opened as the person's request with its text; the desk's own fault cases carry the group `IT Support` and the
priorities `IT2` to `IT5`; `Virtual.ExternalCaseId` ("Externt ärende-id") can be filtered on and answered no rows for
a value no case carries. The settings were then `POB_FAULT_TYPE=Incident`, `POB_FAULT_GROUP=IT Support`, the lowest
priority, and that field as the reference. Signed in, "Felanmäl dator" (since 2026-12-03 "Felanmäl IT") answered the work item, and "Det här händer"
said that a case is created with the person as reporter, of the type "Felanmälan". With a model, the same question
gave a draft with the unit's name as the place (no longer suggested, D163 item 6) and the designation of the person's one
computer as its name, and the form opened with both. One fault report has been sent through the connector to the test environment
(2026-12-03): the case has the type, the group, the priority and Clew's reference as configured, no category, and the
place and the computer in its text alone, since it was sent before they could be references. Which type, group and priority a fault gets in production, and whether
that reference field is the connector's to use, are the desk's to say.

**Not working for a handler yet**, from what the same environment showed:

- **A handler's groups are not a field of the user record.** `UserGroupList` is a collection of its own
  (`GET /user/{id}/UserGroupList`), and a list of users leaves it out, so the adapter finds a handler with no groups and
  the group's queue is empty.
- **A group's id is its name, with spaces** (`IT Support`), which the adapter does not send in a filter.
- **A group's cases are too many to ask for whole.** One group answered more than 500 cases, in 46 seconds. Conditions
  on different fields are read as "all of them" (`ResponsibleGroup.Id=…,CaseStatus=0,CaseStatus=1` answered only that
  group's open cases), so the question can say "open only", which the adapter does not do yet. That answer still took
  18 seconds for 268 cases, more than `POB_TIMEOUT_MS`.
- A handler's account is in `DomainUserName` as `DOMAIN\account`, as a customer's is; a user record without one is a
  system's. Nobody who handles cases has been signed in, so `Responsible.Id` as the filter for one's own cases and a
  suspension's field are still ASSUMED in `pob.mjs`.

Because POB is asked one condition at a time, it answers with a person's closed cases too and the connector drops
them: a person or a group with more than `POB_CASE_LIMIT` cases over the years gets no list until the question can
say "open only".

#### A comment to POB

With `POB_COMMENTS=on` the connector declares `servicedesk.comment`, `servicedesk.commentEffect` and
`servicedesk.lookup`. Only the person who reported a case can comment on it, by the same rule that lets them read it.

POB has no call for a comment. The comment is sent as a change to the case (`POST /case` with a `Memo` part) and
POB adds it as a new entry at the top of the memo that holds the person's description (tried on a test case on
2026-12-04). POB does not record who wrote an entry or when, so the comment carries both itself:

```text
Kommentar från Hillevi Berg via Clew, 9 november 2026 kl. 10:00:
Felkoden är E07.

Clew-referens: 3f9a0c1d2b4e
```

- **The name** is the one Clew's assertion gives for the person. The time is in Swedish time.
- **The mark** on the last line is a short hash of Clew's operation id, not the id itself.
- **Written once.** Before it writes, the connector reads the memo. If the mark is already there, it does not write
  again. So a comment whose answer was lost on the way is never written twice, even after a restart.
- **Found again.** The connector keeps, in memory, which case each operation's comment went to, so
  `servicedesk.lookup` can find it. After a restart it does not know, and the lookup answers "not found". Clew then
  sends the comment again under the same operation id (D45), and the mark keeps it from being written twice.
- **Read back.** The request's page shows the case's history under "Beskrivning och kommentarer": every entry of the
  memo, oldest first, apart by a line of `---`, where the page draws a divider (D164). That is what the case was
  reported with, anything added to it later outside Clew (in POB's own portal or by the desk), and the comments Clew
  wrote, each under its first line, who and when, with the mark left out. The oldest entry is never a comment. An entry that
  starts with POB's line saying when and by whom, written in POB's own interface or above a mail taken into POB, keeps
  that line as a paragraph of its own; the closing rule of underscores of one written in the interface is left out.
  In POB's HTML a `\n` between words, as a text sent through the API keeps it, is a line
  break; `\r\n` and a line break beside a tag, as in a mail taken into POB, are only how the source was laid out.
- **Only on an open case.** A closed case takes no comment, since nobody at the desk works on it any more: "Det här
  händer" and the comment both answer that the case is closed and that a new fault report or order is the way on.

Not tried yet: whether the desk's handlers are told about a new entry.

`tests/unit/servicedesk-cases.test.ts` runs the connector over a made-up POB case source (`tests/made-up-pob.ts`):
the identity check, the rule, the rows, the log, the configuration, and the case adapter against answers in the shape
it assumes. `tests/unit/errands.test.ts` has this connector and `sm` in one list, each with the token for its own
audience.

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
