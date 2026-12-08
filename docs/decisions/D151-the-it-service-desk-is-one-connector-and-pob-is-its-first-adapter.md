# D151 · The IT service desk is one connector and POB is its first adapter; the connector checks the person itself when its source takes one account

**Status:** provisional (Oliver Borgström, 2026-11-25; the reads are built, 2026-11-30: a person's services, a manager's people and the cost centres of the units they manage, with tests against a made-up POB and tried by hand against a test environment; ending and moving a service are built as orders to the desk and tried against a made-up POB only, never sent to a real one; the fold of `connectors/pob` is built, 2026-12-03: its rule, identity check, access log and configuration are in `servicedesk`, requests and errands are read from POB's cases when the installation names the case types: what a person reported was read from POB's test environment as a signed-in person on 2026-12-03, with a case of someone else's refused, and what a handler has is tried against a made-up POB only and does not yet fit how POB lists a handler's groups; the fault report is written to POB as a case when the installation says what a reported fault becomes, built 2026-12-03 against a made-up POB and sent to no real one, and the former connector's cost read about a unit (`pob.unitCosts`, D148) went with it; item 6 rests on what POB is said to do and is tried first; accepted when the POB adapter has read, ended and moved a service in POB's test environment as a signed-in test manager; item 3 amended by [D167](D167-a-connector-declares-the-settings-an-administrator-fills-in-and-clew-hands-them-over.md) on 2026-12-08: POB's address and key may be given on Clew's page and handed to the connector) · **Date:** 2026-11-25 · **Area:** integrations, identity

**Decision.** IT services, their costs and the IT service desk's cases reach Clew through one connector,
`connectors/servicedesk`, whose source is an adapter. The plan is
[IT services and their costs from POB, through the servicedesk connector](../reviews/2026-11-25-it-services-from-pob-through-the-servicedesk-connector.md).

1. **`servicedesk` is a product connector with a fixture as its default source.** It keeps its id, capabilities and
   refs. Its source is chosen by configuration (`SERVICEDESK_SOURCE`, `fixture` by default) behind the port in
   `desk.mjs`. The fixture stays in the development stack with everything D61 asks of a fixture. This amends
   [D61](D61-fixture-sources-are-independent-connectors.md) for `servicedesk` alone: it is no longer only a fixture,
   and a real source plugs in where D61 said one would.
2. **POB is its first adapter, and `connectors/pob` is folded into it.** The API adapter, the identity check, the
   relation rule, the access log, the configuration and the fault report of `connectors/pob` move to `servicedesk`,
   and its errand profile becomes `servicedesk.errands` and `servicedesk.errand`. `connectors/pob` and the `pob` id are
   removed; no installation holds a ref of it.
3. **When the source takes one credential, the connector is the trust boundary.** When a source cannot accept the
   person's token and the installation cannot change it, the connector declares `delegation`, validates the person's
   token itself (signature, issuer, audience, expiry), requires its account to be the person Clew signed, matches the
   person to exactly one record in the source, holds the source's credential, uses it only behind a valid token, and
   compares every record with the person again before answering. Two records for one account count as none. This
   amends [D89](D89-an-errand-connector-acts-as-the-person-and-the-case-system-decides-access.md) items 1 and 2 for such
   a source. D89 item 5 stands: no read without a signed-in person.
4. **Who is Clew's; which records is the connector's.** Clew decides from SCIM whether the reader manages a unit and
   whether a person reports to them, and signs it in the call (D117). The connector never infers either. Its own rule
   only says which of the source's records belong to the person or the unit Clew vouched for: a record registered to
   them, reported by them, handled by them or waiting in their group's queue with no handler, or on the cost centre of
   the unit the call is about. It compares every record again, and is never wider than the
   source's own permissions.
5. **A manager sees what the units they manage pay for, and no further down.** A read of a unit's services is about the
   unit and admits `manages` only, so a unit below the reader is never asked about; the connector answers for that unit
   and does not use the actor's `units`. A unit's cost centre is the installation's to state: the unit's id is the cost
   centre, or the connector's configuration maps unit ids to cost centres. How a cost centre is compared (equal or by
   prefix) is configuration set from what the source holds, never assumed. Clew's SCIM profile gains nothing.
6. **Whether an item still has an active employee is the source's fact.** POB keeps its customer records in step with
   the directory, so when a person leaves, their items stay on the unit's cost centre without an active employee, the
   same day. The connector reads that and never works it out. No person who has left is asked about, and D117 is not
   changed. If POB's test environment shows otherwise, a relation of Clew's core for a person who has left is needed,
   and it is a decision of its own.
7. **Ending and moving are orders to the desk, placed by the manager of the unit that pays** (amended 2026-11-30 by
   Oliver Borgström; first written as an action about the unit that changed the items, and a move by the manager who
   received the person). Both are actions about a record, the services registered to one person on one unit
   (`servicedesk.holder`), so they stand on that page and Clew fills the unit and the person from it.
   - **An order is a case in the desk, never a change of an agreement.** The connector creates one case that names the
     agreements; the desk ends or moves them, and the receipt says ordered, with the case's number. Clew changes no
     price, date or cost centre itself, so the desk sees every change before it is made and handles the hardware.
   - **Ending is for a person the desk no longer has** (item 6); **moving is for a person it still has**, whom the
     manager says no longer belongs to the unit. The desk moves the services to the cost centre the person belongs to
     now; the manager names none, and may add what they know.
   - **The manager who pays may ask**, for the units Clew signed them as manager of and no other. The manager who
     received the person does not have to: the cost stands with the one who has reason to act.
   - **Whether a person has moved is the source's fact too.** POB keeps no cost centre on a person, but it keeps an
     organisation, and its number is the unit's in the directory: of 116 people with running services on six units
     of a test environment, POB had 80 on that unit, 29 on another unit and 7 on none the directory knows, and where
     the directory knew the person the two agreed for 99 of 104 (2026-11-30). The installation states which of
     POB's organisations is which unit (`SERVICEDESK_UNIT_ORGANISATIONS`), and the connector marks a person POB has
     in another organisation as belonging to another unit, with nothing asked of Clew's directory. Without that
     table, and for a person POB has in no organisation, nobody is marked.
   - **A move is still offered for anyone the desk has**, also one it has on the unit: the desk may be behind, and
     the manager is told where it has the person before they decide. The order names that organisation to the desk.
   - **Orders are off until the installation turns them on** (`POB_ORDERS`), with the case fields its desk uses. `dry`
     walks the whole way and sends nothing, and says so before and after.
   - The person is named in the page's facts and never in its heading, since a work item started from the page
     carries the heading (item 10). A row leads to the page by a word of the connector's own, never an account.
8. **A write the source cannot make in one call is made in several, under
   [D45](D45-approved-intent-precedes-source-dispatch.md).** Each step is safe to repeat: a create is found again by
   Clew's operation id in a reference field before it is sent, an update sets values that are the same the second time,
   and the read-back says what holds, partly done included. A source without a reference field that a create can set
   and a read can filter on gets a manual outcome for that write.
9. **An answer that may be incomplete is never shown as complete.** A list that may have been cut carries no sums and
   says that it is incomplete; a read names the cost centre it read; a record that cannot be read is an outage, not a
   skipped row.
10. **No person is named in a card's text** (vision principle 7).

**Why.** Oliver Borgström, 2026-11-25, after reading the startsidan prototype's IT services and the notes from the
start-up meeting on 2026-11-24: the integration should be an IT service desk connector with a POB adapter. Clew is
shared with other municipalities, which run other service desks; with the desk as the connector, an installation writes
an adapter and keeps the rows, the rules and the steps. `servicedesk`'s port was written for this, already speaks POB's
envelope, and is used by the boarding layers, the development stack and the browser specs, while `connectors/pob` has
never been registered outside a developer's machine. The trust boundary of item 3 is the one the POB plan of 2026-11-13
designed and `connectors/pob` built, which needed a numbered record and had none.

He settled the rest the same day. Where a person works and who reports to whom come from SCIM, so they are Clew's to
decide and not the connector's. A manager sees the services of the units they are
responsible for and not those below. A person's services should follow them when they move. A write POB cannot make in
one call is made in several. An incomplete list must not look complete. D61 is amended by a new record rather than
edited.

A first version of this record guarded the ending by the cost centre alone and passed the person as text Clew did not
resolve, because a deactivated person never reaches a connector. A review the same day found that it let a manager end
the services of someone who had moved to another unit and was still employed, and that it went around D117's rule that
the core decides who a source may be asked about. A relation of the core for a person who has left was drafted next.
Oliver Borgström then pointed out that POB itself shows that a service is paid for while no employee is linked to it:
he has been told that POB follows the directory the same day and that the item stays on the unit. That makes the
ending a question about the unit's items, which needs no change in Clew's core, and a person who moved stays an active
employee, so their items cannot be ended by the manager they left. It is to be tried against POB's test environment
first. Carrying a cost centre in SCIM's unit extension was weighed and set aside: it is a contract change for one
connector, and an organisation whose master data keys units by responsibility number needs nothing at all.

**Replaces.** Amends D61 for `servicedesk` (item 1) and D89 items 1 and 2 for a source that takes one credential
(item 3). The POB
plan of 2026-11-13 is superseded where the two differ: there is no `pob` connector, and a manager's view of a unit is
item 5's rule.
