# D159 · An employment carries the directory's id and its mark on the main one

**Status:** provisional (Max Eriksson, product owner, 2026-12-02, after a masked copy of a real directory was loaded with every current employment: 298 of 11 562 people had several, 279 of them on several units, the directory marked a main employment for 11 317, and one pair of employments differed in nothing but the directory's id for them; built with scenario tests, the store contract on both adapters and the provisioner's suite; accepted once a provisioner has sent ids and marks from a real directory, that directory's owner has confirmed that its id stays with an employment as item 1 requires, and a person with two employments has signed in as the unit of the marked one); amended 2026-12-02 by [D160](D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md) (provisional): an audience that names a unit reaches everyone who belongs to the unit or leads it, so in item 6 the main employment no longer decides whom such an audience reaches, and moving the mark takes no connected system away and gives none; the rest of item 6 stands · **Date:** 2026-12-02 · **Area:** identity, integrations

**Decision.** An entry of the employment extension
(`urn:clew:params:scim:schemas:extension:employment:2.0:User`) may carry two things more, both optional: the
directory's own id for the employment, and its mark on the person's main employment. A directory that sends neither
is read as before.

1. **`externalId` is the directory's id for the employment, and it stays with the employment.** Text as a key is:
   not empty and not only space, at most 512 UTF-16 code units, compared exactly, case included. It is the
   employment's for as long as the employment lasts (product owner, 2026-12-02): the same id when the title, the
   extent, the unit or the manager changes, and never given to another employment, also after this one has ended, as
   a person's `externalId` is never given to another person. A source whose id for an employment does not hold
   through such a change sends none, and its entries are told apart by what they say. Clew cannot check this, so it
   is the provisioner's to meet. The id is stored with the employment (`auth_employment.external_id`) and told back
   to the organisation's provisioners. A person's profile does not carry it.
2. **An id names one employment of the person.** Entries that carry an id are told apart by it, so two that otherwise
   say the same are two. Entries without one are told apart by what they say, and two that say the same are one, as
   [D114](D114-person-profiles-show-employments-and-categorised-phone-numbers.md) item 1 decided. An entry with an id and one without are never the same entry. The rules are a list's: the
   list of a body, or the value of one PATCH operation. The same entry twice in one list is one. One id on two
   entries of a list that differ answers 400 `invalidValue`, since either could be the employment. The operations of
   one PATCH are read in order, each against what the one before left, so a later one may change the same employment
   again and the last one stands. The table holds the rule too: one row of a person at most carries a given id. Clew
   does not look for an id on anybody else: an id is the directory's to keep unique, and one person is never refused
   for another person's row.
3. **An `add` reads the ids.** An entry whose id the person holds is that employment as it reads now, and stands
   where the held one stood. The entry is whole: what it leaves out the employment no longer has, its manager and its
   mark among it. An entry sent again adds nothing. The employments it does not name stay in the order they are held
   in. No path picks one entry: a filter on the list still answers 400 `invalidPath`, and an employment is taken away
   by replacing the list with those that remain.
4. **`primary` marks the main employment.** It is SCIM's own sub-attribute (RFC 7643 §2.4), read as a boolean or the
   word for one in any case, with or without space around it. At most one employment of a list carries it: more
   answer 400 `invalidValue`, and an entry sent twice is one employment however many times it is marked. An entry
   added as the main one takes the mark from the one that held it (RFC 7644 §3.5.2), so two operations of one PATCH
   that each mark an employment move the mark twice and the last one stands. The employment that holds the mark,
   added again without it, gives the mark up and stays first: by the order it is the main one still.
5. **The list is held with the main employment first.** When a list is stored, the marked entry is moved to the front
   (`employmentsHeld` in `apps/server/src/modules/people/domain.ts`). So the first entry is the main one for every
   reader, marked or not, and nothing that reads the list changed. Where the marked entry stands in what is sent
   makes no difference: the same list with it sent in another place is no change and writes nothing. The others
   keep their order, which is the order sent where the list is replaced and the order held where an entry is added.
   That order is part of the list. A change of it is audited, and it says which unit the person acts as when the
   main employment's unit is one Clew no longer holds. Without a mark the first entry the directory sends is the
   main one, as [D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md) decided. `auth_employment.is_primary` holds the mark, and the table refuses it on any row but
   the first: positions count from 0 and the mark stands on 0 only.
6. **What the main employment decides, and what it does not.** It decides the one unit the person acts as: `unitId`
   of the grant, of the session and of the actor a connected system is told. What asks for one unit follows it
   ([D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md) item 6 and its known limits). A connector, a model or a job binding whose audience names units reaches the
   person through the unit they act as and through no other (`inAudience`). The unit is part of the person's
   authority (`authorizationVersion`), so moving it is a change of authority: a decision that is approved and not yet
   carried out when the unit moves is not carried out (`authority-revoked`), and background work begun for the
   person under the earlier unit stops. A capability's scope does not follow it: a scope asks whether the person is
   a manager, which is theirs whichever unit they act as ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)
   item 4), and a connected system is told every unit they lead (`leads`) and, where it asks, every unit they belong
   to (`assignments`). The links between units that the reporting line draws run to the unit of a manager's main
   employment. So moving the mark can take a connected system away from a person, give them another, and stop work
   they had approved. An audience that is to reach everyone placed on a unit names the unit's groups, `unit:<id>` and
   `unit-manager:<id>`, as D135 says. It decides nothing else. The person belongs to the unit of every current
   employment, leads every unit whose `unit-manager:` group they are in, and is the manager of every active person
   whose employment names them and whom they do not name back, whichever employment is the main one ([D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md), [D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)
   items 4, 9 and 10). Moving the mark is one audited change of the list, and the grant is derived in the same write.
7. **Both are refused when Clew cannot read them.** A title, a form of employment or a date that Clew cannot read is
   left out and the person is stored ([D114](D114-person-profiles-show-employments-and-categorised-phone-numbers.md) item 4), because they are shown and decide nothing. The id says which
   entry is which and the mark says which unit the person acts as, so an id that is no text, only space or longer
   than a key, and a mark that is no boolean or word for one, answer 400. An id that is empty or `null`, and a mark
   that is `false` or `null`, are none. Beside a deactivation the refusal waits and what it refused changes nothing:
   a `PUT` keeps the list as it was held, and a `PATCH` keeps what its other operations made of it ([D113](D113-a-deactivation-is-never-refused-for-what-stands-beside-it.md)).
8. **The example provisioner sends both.** `Employment` in `scripts/provisioner/directory.ts` has `externalId` and
   `primary`, and the push sends them as the directory has them. The development directory carries an id on every
   employment and the mark on everybody's main one, with one person whose main employment the source lists second.
   Its ids are written on the rows, or made from the person's own id for the one employment a person is generated
   with, and never from where a row stands or from the account name: an employment that ends does not hand its id
   to the one that remains. The check says how many of the active users' employments carry an id and for how many of
   those users a main one is marked, when the directory sends either.

**Bringing it in.** The migration comes first, then the code that reads and writes the two fields, then the ids. A
directory that begins to send ids sends them in whole lists, as the example provisioner's `PUT` does: an entry with
an id is never the entry held without one, so an `add` would leave the employment standing twice. A writer that
later replaces a list without the fields takes them away again.

**Not built.** A path that picks one employment by its id. Nothing in Clew refers to an employment by its id yet: the
id is held so that a record about one employment can. A profile says which employment is the main one only by listing
it first, and lists two employments that say the same as two rows that read alike. Nothing checks that an id stays
with its employment: Clew is sent a list. In a list replaced whole, an id that changed reads as one employment ended
and another begun; added, it stands beside the employment it was. Whether the id Sundsvall's directory has for an
employment meets item 1 is asked of its owner in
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
in the guide and in the schema Clew serves, and a record about one employment may rely on it. An id that breaks it is
not free even while nothing refers to an employment by its id. In a list replaced whole it is an audited change on a
day when nothing about the employment changed, and added it leaves the employment standing twice until the list is
replaced.

An added entry is whole, its mark and its manager included, because the entry is what the directory says of the
employment now, and SCIM reads a `primary` that is left out as false. To keep a held mark or a held manager through an
entry that does not say it would be to hold what the directory has stopped saying. It asks nothing new of a writer:
on every other path the list is sent whole.

The refusals are a list's and not a request's, because a PATCH is a sequence (RFC 7644 §3.5.2): each operation is
applied to what the one before left. Two operations that each mark an employment are a mark moved twice, where one
list that marks two cannot be read at all.

The main employment was the first the directory sent, which makes the order of an export decide which unit a person
acts as. That is the order D114 would not trust for an e-mail address, where the `primary` address is taken before
the first, because no directory team chose the order. A directory that marks a main employment can now say so, and
one that marks none loses nothing. The unit a person acts as is not a detail: an audience that names units and an
approval follow it (item 6), so the directory's own word for it is the one to go by, and the consequences of moving it are
said where an operator reads them.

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
