# D160 · An audience that names a unit reaches everyone who belongs to it or leads it

**Status:** provisional (Max Eriksson, product owner, 2026-12-02, who asked whether an audience ought to count every unit a person is a manager of or answers for, where it counted the unit of their main employment alone; built with unit tests of the rule, of a connector, a model and a job binding under it, a scenario from a directory's push to the audience, and the same rule asked of PostgreSQL; accepted once an administrator on a real installation has set an audience by unit, and a person with a second employment on that unit and a manager of it who is employed elsewhere have both reached what it opens) · **Date:** 2026-12-02 · **Area:** identity, integrations

**Decision.** An audience ([D23](D23-connectors-are-managed-in-the-database.md)) that names units is decided on every
unit of the person, where it was decided on the one unit they act as.

1. **A person's units are the units they belong to and the units they lead.** They belong to the unit of every current
   employment and to every `unit:` group they are in, and they lead every unit whose `unit-manager:` group they are in
   ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)). The grant holds them already: the unit the person
   acts as in `unit_id` and, whenever that one unit and the role do not say it all, every one of them in `assignments`
   ([D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md) item 2). `unitsOf` in
   `packages/connectors/src/index.ts` lists them, and nothing else pairs an audience with a unit.
2. **An audience by unit admits a person when one of their units is one it names.** The rule is `inAudience`, so it
   holds wherever an audience is asked: a connector (D23), a model
   ([D24](D24-model-endpoints-are-administered-in-the-product.md)), a job binding
   ([D55](D55-a-job-is-assembled-from-what-connectors-follow-approved-once-and-run-per-system.md)), and the copy of
   competence holdings, which asks it of a batch of people (`readAudienceFacts`) and of an organisation in one query
   (`organisationInAudiences` in `packages/db/src/auth.ts`). By role and by group an audience is decided as before, and
   its parts are still any-of.
3. **The unit named, and no other.** A unit below it in the tree is another unit, and the units a manager follows up
   ([D117](D117-a-manager-follows-up-the-units-below-and-a-source-is-told-them.md)) are not units the manager is on: a
   manager above a unit is in its audience only when they lead it or belong to it themselves.
4. **A capability's scope is as it was.** A scope asks whether the person is a manager, which is theirs whichever unit
   they act as (D149 item 4). The audience says that a system is there for a person; the scope and the source still
   say what they may do in it.
5. **What a connector is told is as it was.** `unitId` of the actor is the unit the person acts as, so it need not be
   a unit of the audience that let the person in. A connector is told what the person leads (`leads`) on every call,
   and every unit with the role there (`assignments`) when its manifest asks (D135 item 5). An audience never said
   what a system answers, and a connector cannot read its own audience: it answers on the actor, as before.
6. **The main employment no longer decides an audience.** Moving the mark
   ([D159](D159-an-employment-carries-the-directorys-id-and-its-mark-on-the-main-one.md)) moves the unit the person
   acts as and their authority with it, so a decision approved and not yet carried out is still not carried out. It
   takes no connected system, model or job binding away and gives none: the person belongs to both units before and
   after.
7. **A unit left is an audience left, in the same write.** The grant is derived in the transaction of the change that
   ends an employment or takes a person out of a manager group, and the person's authority version changes with it.

**Bringing it in.** There is no migration and no new push: the grant has held `assignments` since D135. From the
deploy a person reaches what names another of their units at their next request. Nobody's authority version changes.
An administrator who named a unit to mean only the people whose main employment is there now reaches the others on it
too; an audience that is to stay narrower names a provisioned group.

**Known limits.**

- A connector that answers for `unitId` alone answers a person let in through another unit for the unit they act as.
  One that is to answer for the unit it was opened to reads `leads`, or declares `assignments: true`.
- The audience pickers on Administration say "Enheter" and no more. Nothing in the product says through which unit a
  person reaches a system.
- An audience that names a unit and means everything below it is not built
  ([D99](D99-units-form-a-tree-pushed-over-scim-and-a-manager-works-with-their-direct-reports.md) item 5).
- Two employments on one unit are one unit of the person, as they are one assignment (D135).

**Why.** D135 kept audiences on the primary unit "so that no source is reached by someone it was not reached by
before", and named the cost as its first known limit: a person is not reached through a unit that is not the primary
one. D149 then made the primary unit the unit of the main employment, and D159 let the directory mark which that is.
Together they made a mark in the directory decide which systems a person has. A masked copy of a real directory
showed how many that touches: 279 of 11 562 people were employed on several units (D159), and in the load D149
measured, 186 of 374 managers acted as a unit they did not lead. A manager of Fritids who is employed at the office
was outside a system opened to Fritids, and a teacher with a second employment there lost it the day the directory
called the other employment the main one.

The answer D135 gave such an audience was to name the unit's groups, `unit:<id>` and `unit-manager:<id>`. It works,
and it asks the administrator to know that "Enheter" on the page means less than the unit's people. Nothing on the
page says so. An administrator who picks a unit means the people on it.

Everything else in Clew already counts every unit: whom a manager leads, whose manager they are, where a person
belongs, the work a person sees (D135), and what a connector is told. The audience was the one place left that asked
for a single unit. It was the place where a single unit was least meant.

D135's worry was a source that meets a person it did not meet before. That is now so, and it is what the
administrator asked for by naming the unit. The source is told the same actor as on every other call, and a
connector never knew its audience, so none was written to rely on `unitId` being a unit of it.

The decision approved under one unit and stopped when the unit moves (D159 item 6) is left as it is. It follows from
the unit being part of the person's authority, which is what makes a lost unit stop what was approved under it.
Keeping what was approved for as long as the unit is still held is D135's "covered by" step, and is not this one.

**Replaces.** In [D135](D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md): the audience half of
item 6 (a capability's scope stays as item 6 says, read with D149), its first known limit, and in "Why" the sentence
"Audience and scope stay on the primary assignment". In
[D159](D159-an-employment-carries-the-directorys-id-and-its-mark-on-the-main-one.md) item 6: that an audience which
names units reaches the person through the unit they act as and no other, and that moving the mark can take a
connected system away or give another. It refines
[D23](D23-connectors-are-managed-in-the-database.md), where an audience names "units": the units are every unit the
person belongs to or leads.
