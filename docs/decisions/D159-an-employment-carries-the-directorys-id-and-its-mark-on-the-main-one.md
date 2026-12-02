# D159 · An employment carries the directory's id and its mark on the main one

**Status:** provisional (Max Eriksson, product owner, 2026-12-02, after a masked copy of a real directory was loaded with every current employment: 298 of 11 562 people had several, 279 of them on several units, the directory marked a main employment for 11 317, and one pair of employments differed in nothing but the directory's id for them; built with scenario tests, the store contract on both adapters and the provisioner's suite; accepted once a provisioner has sent ids and marks from a real directory, that directory's owner has confirmed that its id stays with an employment as item 1 requires, and a person with two employments has signed in as the unit of the marked one) · **Date:** 2026-12-02 · **Area:** identity, integrations

**Decision.** An entry of the employment extension
(`urn:clew:params:scim:schemas:extension:employment:2.0:User`) may carry two things more, both optional: the
directory's own id for the employment, and its mark on the person's main employment. A directory that sends neither
is read as before.

1. **`externalId` is the directory's id for the employment, and it stays with the employment.** A string as a key
   is: not empty, at most 512 characters. It is the employment's for as long as the employment lasts (product owner,
   2026-12-02): the same id when the title, the extent, the unit or the manager changes, and never given to another
   employment afterwards, as a person's `externalId` is never given to another person. A source whose id for an
   employment does not hold through such a change sends none, and its entries are told apart by what they say. Clew
   cannot check this, so it is the provisioner's to meet. The id is stored with the employment
   (`auth_employment.external_id`) and told back to the organisation's provisioners. A person's profile does not
   carry it.
2. **An id names one employment of the person.** Entries that carry an id are told apart by it, so two that otherwise
   say the same are two. Entries without one are told apart by what they say, and two that say the same are one, as
   [D114](D114-person-profiles-show-employments-and-categorised-phone-numbers.md) item 1 decided. An entry with an id
   and one without are never the same entry. The same entry twice in one request is one. One id on two entries of a
   request that differ answers 400 `invalidValue`, since either could be the employment. The table holds the rule too:
   one row of a person at most carries a given id. Clew does not look for an id on anybody else: an id is the
   directory's to keep unique, and one person is never refused for another person's row.
3. **An `add` reads the ids.** An entry whose id the person holds is that employment as it reads now, and stands
   where the held one stood. An entry sent again adds nothing. No path picks one entry: a filter on the list still
   answers 400 `invalidPath`, and an employment is taken away by replacing the list with those that remain.
4. **`primary` marks the main employment.** It is SCIM's own sub-attribute (RFC 7643 §2.4), read as a boolean or the
   word for one in any case. At most one entry of a request carries it: more answer 400 `invalidValue`. An entry added
   as the main one takes the mark from the one that held it (RFC 7644 §3.5.2).
5. **The list is held with the main employment first.** When a list is stored, the marked entry is moved to the front
   and the others keep the directory's order (`employmentsHeld` in `apps/server/src/modules/people/domain.ts`). So the
   first entry is the main one for every reader, marked or not, and nothing that reads the list changed. Without a
   mark the first entry the directory sends is the main one, as
   [D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md) decided. `auth_employment.is_primary` holds the
   mark, and the table refuses it on any row but the first.
6. **What the main employment decides, and what it does not.** It decides the one unit the person acts as: `unitId`
   of the grant, of the session and of the actor a connected system is told, where exactly one unit is asked for. It
   limits nothing. The person belongs to the unit of every current employment, leads every unit whose `unit-manager:`
   group they are in, and has as reports everyone whose employment names them, whichever employment is the main one
   ([D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md),
   [D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md) items 4, 9 and 10). Moving the mark is one audited
   change of the list, and the grant is derived in the same write.
7. **Both are refused when Clew cannot read them.** A title, a form of employment or a date that Clew cannot read is
   left out and the person is stored ([D114](D114-person-profiles-show-employments-and-categorised-phone-numbers.md)
   item 4), because they are shown and decide nothing. The id says which entry is which and the mark says which unit
   the person acts as, so an id that is no string and a mark that is no boolean answer 400. An empty id, and a mark
   that is `false` or `null`, are none. Beside a deactivation the refusals wait and the list is left as it was
   ([D113](D113-a-deactivation-is-never-refused-for-what-stands-beside-it.md)).
8. **The example provisioner sends both.** `Employment` in `scripts/provisioner/directory.ts` has `externalId` and
   `primary`, and the push sends them as the directory has them. The development directory carries an id on every
   employment and the mark on everybody's main one, with one person whose main employment the source lists second.
   The check says how many employments carry an id and for how many of the people with several a main one is marked,
   when the directory sends either.

**Not built.** A path that picks one employment by its id. Nothing in Clew refers to an employment by its id yet: the
id is held so that a record about one employment can. A profile says which employment is the main one only by listing
it first, and lists two employments that say the same as two rows that read alike. Nothing checks that an id stays
with its employment: Clew is sent a list, and an id that changed reads as one employment ended and another begun.
Whether the id Sundsvall's directory has for an employment meets item 1 is asked of its owner in
[open questions](../maintainers/open-questions.md#who-reports-to-whom-d147).

**Why.** D114 left "how the source tells two employments on one unit apart" to the first real mapping. The directory
it was asked of has an id for every employment, and holds two employments of one person that say the same in every
field Clew reads. Without the id Clew holds the pair as one and cannot say which of two employments changed when one
does. A record about one employment, when one is built, needs an id that outlives a new title: matched on what the
row says, it would lose its employment at the first change. Holding the id now is a column. Adding it later is a push
of everybody, and until then nothing could have referred to an employment. It is called `externalId` because that is
the word for the same thing on a User and a Group: the id the provisioning client has for the resource.

So the id is required to stay with the employment, and a source that cannot promise it sends none. An id that changes
with the title says no more than the title does, and it would be held as if it could be relied on: a record tied to it
would lose its employment without anything saying so. Clew cannot test the promise, because a changed id and a new
employment look the same in a list. The requirement is therefore written where the author of a provisioner reads it,
in the guide and in the schema Clew serves, and a record about one employment may rely on it. An id that breaks it
costs nothing while nothing refers to an employment by its id: the list then says what a list without ids says at
every change.

The main employment was the first the directory sent, which makes the order of an export decide which unit a person
acts as. That is the order D114 would not trust for an e-mail address, where the `primary` address is taken before
the first, because no directory team chose the order. A directory that marks a main employment can now say so, and
one that marks none loses nothing.

The list is held main first, and the mark is not read where the list is, because many readers take the first entry
as the main one: the grant's derivation, the links between units, the order a person's titles are listed in. One rule
where the list is stored, and a check in the table, replace a rule each reader would have to repeat. Two marks are
refused, and not read as the first of them, because the mark decides something.

Three things were weighed and left. An id of Clew's own for each employment: the list is replaced whole on every
push, so such an id would survive a push only by the directory's id anyway. A required id: a directory that has none,
and a standard SCIM client, must go on working. An id unique across the organisation: it would refuse one person for
a fault in another person's row.

**Replaces.** Nothing whole. It refines
[D114](D114-person-profiles-show-employments-and-categorised-phone-numbers.md) item 1, where an entry "has no id of
its own" and "two entries that say the same are one": still so for an entry without an id. It refines the third
answer under "Decided" in [D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md), "the main one, which is the
first the directory sends": the main one is the one the directory marks, and the first where it marks none. It
settles the first of the three facts D114's amendment of 2026-11-12 left to the first municipal mapping.
