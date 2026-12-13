# D165 · A connector may take the person's address and phone number to fill a form in

**Status:** provisional (Oliver Borgström, 2026-12-04, after comparing a fault report written in POB's own portal with one sent from Clew: the unit is set automatically, the street address is filled in where the unit matches one of POB's places or the person names a place, and is never required, the computer and whom to contact are filled in, the address and phone number come from the person in Clew, and no category is set because the desk's handlers categorise from a clear description; built with unit tests on the actor, the assertion and the `servicedesk` connector; accepted when a fault report filled in this way has reached the desk from a person signed in to a real directory) · **Date:** 2026-12-04 · **Area:** integrations, identity

**Decision.** Four things, in the authenticated context, the connector protocol and the `servicedesk` connector.

1. **The person's address and phone number are on the authenticated context** (`email`, `phone` on
   `AuthenticatedContext` in `packages/contracts/src/index.ts`), read from the same access record as the rest of it
   (`personFields` in `apps/server/src/person-context.ts`): the directory's work address, and of its numbers the work
   one, else the mobile one, else the first (`phoneOf`). Each is absent where the directory has none. They are never in
   `SessionUser`, so the browser's session never carries them.
2. **A connector that says so is told them** (`contact: true` in its manifest, `email` and `phone` on the protocol's
   `ActorSchema`). The published actor (`actorOf`) cuts them with the rest, and a remote connector without `contact` is
   posted the actor without them, in the body and in the request's assertion alike (`published` in
   `packages/connectors/src/remote.ts`), as D135's `assignments` are. The callback grant never carries them. The field
   is optional and the protocol's version stays 1.
3. **They fill a form in and are never sent past the person.** A connector suggests them as an action's answers
   ([D162](D162-a-source-may-suggest-the-answers-to-what-its-action-asks-and-the-assistant-is-told-what-a-draft-lacks.md)),
   so the person sees them in the form and can change or remove them before anything is sent.
4. **The fault report is laid out as POB's own portal form lays it out.** `servicedesk.createCase` asks whom to contact
   (`contactName`, `contactPhone`, `contactEmail`, none required), and `servicedesk.reportFault` fills them in with the
   person. The place is filled in where a unit the person is employed on has the name of one of the desk's places
   (several are a choice), which amends item 6 of
   [D163](D163-a-text-the-person-writes-may-be-searched-for-at-its-source.md). The text of the report has, each line
   only when it says something: what is wrong; `Datornamn`; `Avdelning/Arbetsplats` (the unit the person is employed
   on, always), `Plats`, and `Gatuadress`, `Postnummer` and `Postort` when the place is exactly one of the desk's;
   `Kontaktperson`, `Telefonnummer` and `E-postadress`. "Det här händer" says that the description also carries the
   unit, the place's address and the contact details. No category is set, and nothing of it is written into a field of
   its own: the desk's handlers read and categorise the text.

**Why.** A fault report written in POB's portal (case 1150076 in POB's test environment, seen 2026-12-04) carries the
reporter's unit, the place's street, postcode and town, and a contact person with a phone number and an address, as
lines of the text and as `Virtual.Shop_*` fields. One sent from Clew carried what was wrong, the computer and a place's
name. Clew knows most of the rest without asking: the unit is on every call, POB's places have their address, and the
directory has the person's address and phone number. POB's own customer record has them too, but was seen with an
address on both of two test accounts and a phone number on one, and an installation's directory is where they are kept
up to date. The product's user chose the directory.

Three alternatives were weighed. Reading them from POB's customer record needed no change to the protocol, and was left
for the reason above. Filling the ask in on Clew's side from a new kind of ask ("the person's phone number") would
keep them in Clew until the person sends the form, but every client of an ask would have to learn it, and the
connector would still be the one that writes them. Sending them to every connector was left for the rule of the actor:
a connector is told what it needs, and a connector built to refuse a property it does not know is never sent one.

Writing the portal's own fields (`Virtual.Shop_Adr_Gatuadress` and the others) was left for now: the names are an
installation's, the product's user said that a clear description is what matters, and a setting can add them later.

**Replaces.** Item 6 of
[D163](D163-a-text-the-person-writes-may-be-searched-for-at-its-source.md), in part: a unit that has the name of one of
the desk's places fills the place in. It adds to
[D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md) (what the actor carries for a connector
that asks) and to [D162](D162-a-source-may-suggest-the-answers-to-what-its-action-asks-and-the-assistant-is-told-what-a-draft-lacks.md)
(what a source suggests).
