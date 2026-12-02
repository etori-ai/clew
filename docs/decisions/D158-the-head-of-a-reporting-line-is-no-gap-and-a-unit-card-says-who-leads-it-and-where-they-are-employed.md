# D158 · The head of a reporting line is no gap, and a unit's card says who leads it and where they are employed

**Status:** provisional (Max Eriksson, 2026-12-01, after reading the organisation of a real directory in Administration › Organisation, masked: a company's head was shown with the warning of a missing manager, and somebody who leads two units was read as employed on both; built with unit tests, the store contract on both adapters and the accessibility suite; accepted when an administrator of a real installation has used the page to find what the directory left wrong); amended 2026-12-02 (product owner): on a unit, a person is called and reports by the employment there · **Date:** 2026-12-01 · **Area:** identity, ui

**Decision.** Six things on Organisation and Administration › Organisation, the unit tree and the reporting chart alike.

1. **Somebody at the top of a reporting line is counted apart from those who report to nobody.** A person is at the
   top of a line when no current employment of theirs names a manager and an active person reports to them
   (`topOfLine` in `apps/server/src/modules/people/domain.ts`, over the same `reportingOf` that reads every line). The
   count of people who report to nobody leaves them out, per unit and for the organisation (`unmanaged` of
   `OrganisationUnit` and `OrganisationOverview`), and a unit carries how many of them it has (`top`): each is
   counted on the units they belong to, and on the units they lead only when they belong to none, so a head who leads
   three units is not read as three heads. A person on a unit's page carries `top` beside `gap: 'none'`. The page
   says "Överst i rapporteringen" in a neutral badge on the person, in place of "Utan chef" as a warning and of the
   line "Ingen chef angiven", and as a count on a unit's card. The opened unit has no count of its own, since its
   people say it on their cards. "Att rätta i katalogen" no longer lists them.
2. **A unit's card names its leaders under "Chef" or "Chefer".** The card showed a portrait, a name and a title, which
   read as the people placed on the unit. A leader without a title has the heading alone, where the word "Chef" stood
   in the title's place. The card starts with the building that Personal's card of a unit has before its
   name (Astryx `Icon`, Heroicons' `BuildingOfficeIcon`, hidden from assistive technology), so that a unit's card and
   a person's card, which starts with the portrait, are told apart at a glance: a chart draws both, and "Chef" inside
   a unit's card was read against the heading "Chef för …" above a person's. In the reporting chart the heading over a
   group of unit cards says that they are units, and how many: "Rapporterar till 1 enhet" over the units the opened
   unit reports to and "3 enheter rapporterar till <enhet>" over those that report to it, where "Rapporterar till · 1"
   beside the unit's people could as well have named a person. The group is still named "Rapporterar till" and
   "Rapporterar till <enhet>" to assistive technology.
3. **A leader employed on another unit is said to be, by that unit's name.** A manager in `managers` of
   `OrganisationUnitSummary` carries `home`, the unit they act as ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)),
   when they lead the unit without belonging to it and their home is a unit they belong to. The card and the leader's
   card on the unit's page say "Anställd på <enhet>"; without it the page says "Anställd på en annan enhet" as before.
   The store's `placements` read carries the home from the grant projection (`homeUnitId` of `Placement`), which is
   Clew's own fact and is not worked out from the employments again.
4. **The leaders of a unit are one list, and a card says "Rapporterar till".** The reporting chart drew the leaders
   who report to another leader of the unit under a heading of their own ("Chef som rapporterar till …"), and a
   person's card said "Chef: …" for whom they report to. Beside the "Chef" of item 2 the word then meant three things
   on one page, and a leader under such a heading was not read as leading the unit. Everybody who leads the unit
   stands under "Chefer för <enhet>", those who report out of the unit or to nobody first and then, a level down,
   those who report to them (`leaderLevels`), with the chart's line between two levels so that the eye reads the
   lower as under the upper and not beside it. A card says "Rapporterar till …" where nothing else on the page does.
   Under a heading that already names whom ("Rapporterar till Emil Holmdahl" among Medarbetare) the card leaves it
   out. In the reporting chart a leader's card does not draw it where the chart draws exactly that (`drawnAbove`):
   everybody the leader reports to stands right above them, on the level above or as the leaders named on the cards
   of the units the unit reports to, and nobody else does. The words then stay in the card for a screen reader, which
   has no line. A manager who is not above, or somebody above who is not the manager, and the card says it.
5. **What is wrong on an opened unit is one notice above its chart.** People without a manager, a unit with people
   and no leader and a unit without its group were marks under the unit's leaders ("2 personer utan chef"), as on a
   card. On the unit's own page they are an Astryx `Banner` above the chart, in both views, that says what the problem
   is, that the people are marked "Utan chef" below, and that it is mended in the directory; several problems are one
   notice. The marks stay on a unit's card among other units, where they lead an administrator to the unit. Somebody whose only manager is deactivated, or who reports in a circle, is a gap
   whoever reports to them, and so is somebody nobody reports to.
6. **The reporting chart is the first view, and every reader has it (product owner, 2026-12-01).** Organisation and
   Administration › Organisation open in "Rapportering"; "Enhetsträd" is the second view, at `view=units`, and the
   reporting chart is in no address. Read against the masked organisation, the directory's tree places every unit
   with people outermost, in a folder without people: no unit with people has another under it, so the tree says
   where a unit is sorted and never which unit answers to which. The employments do: 714 of the 721 units with people
   report into another, each company but one has a single top, and where a folder and the unit named as it are read
   as one, the tree and the reporting agree for 58 % of the links; in most of the rest the managers are placed in a
   folder beside those they lead, which a tree draws as beside. The unit tree stays for what only it has: the
   folders' names (the administration, the area), the units without people, and what the directory pushed.
   Every signed-in person of the organisation reads which units report into which (`directoryReporting`,
   `GET /api/organisation/reporting`: the units the directory pushed, no person) and, on a unit's page, whom each
   person there reports to and who is at the top of a line (`directoryUnit`), which is what the person's own page
   already tells every reader ([D155](D155-a-persons-page-shows-whom-they-report-to-all-the-way-up.md)). The
   administrator's reads alone carry what the directory left wrong: why somebody reports to nobody, the counts and
   the notice of item 5, a unit without a leader or a group, a unit nobody pushed, e-mail addresses and deactivated
   people. Somebody without a manager is headed "Ingen chef angiven" for a reader who is no administrator, in the
   words of the person's page, and "Utan chef" as a warning for the administrator. "Att rätta i katalogen" stands
   under either view on the administrator's overview.

The person's own page and Personal are unchanged: a head's page still says "Ingen chef angiven.", which is what the
directory says, and `scripts/provisioner/check.ts` keeps its own reading of who heads the organisation, from the tree.

**Amended 2026-12-02 (product owner): on a unit, a person is read by the employment there.** Somebody with two
employments on two units had the titles of both on each unit ("Lärare, Fritidsledare") and stood under both managers
on each ("Rapporterar till Anna och Bertil"), so a unit's page said of a person what is true of them on another unit.

7. **The title is that of the employment on the unit.** On a unit's page, in both views and both reads, and for a
   leader named on a unit's card, a person is called by the titles of their employments on that unit, each once in the
   directory's order, and by the directory's own title where none of those carries one (`titleOnUnit`). Somebody with
   no employment on the unit, placed there by its group or leading it from another, is called what they are called
   everywhere, as before.
8. **Whom they report to is whom the employment on the unit names.** Of the people who manage a person as the
   reporting line reads it, a unit's page lists those the employments on that unit name (`managersOnUnit`; the store's
   `unitPeople` carries `managerIds`). Where they name none of them (no employment there, none that names a manager,
   or only somebody deactivated or who names the person back) the page lists everybody who manages the person. That
   somebody reports to nobody stays a fact of the person and not of an employment: the warning, its reason, the counts
   and "Överst i rapporteringen" are as before, since both managers stand in the same relation to the person
   ([D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md) item 8) and a unit's page
   must not call somebody unmanaged whom another employment gives a manager.

The person's own page is where both employments are read together: every title under the name, each employment with
its unit, form, start and share under "Anställning", and the whole reporting line. Personal, the search and
Administration › Användare still read every title of a person.

**Why.** [D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md) counted the
organisation's own head with the people whom a gap in the directory leaves without a manager, as a known limit. In a
directory with several companies every company's top unit then carried a warning that nothing can mend, and the warning
that matters, a person on nobody's list, stood beside it in the same colour. The line the employments draw already
says who is at its top: somebody others report to who names nobody. That is read from Clew's own rows, not guessed
from a title or the tree. A manager in the middle whose employment lost its manager is at the top of a line too, and
is shown as that on their unit, in words and in a count, so the page still leads an administrator there; what it no
longer does is call a head a fault.

Items 2 and 3 came from the same reading. Somebody who leads two units was on two cards with the same title and
nothing to tell the cards apart, and was taken to hold two employments; the cards named people without saying that
they lead the unit, and were taken to list who works there.

Weighed and left: a head named by the directory (no directory sends one). Counting a head on every unit they belong to
or lead was built first and changed the same day (product owner, 2026-12-01): one head stood as "1 person överst i
rapporteringen" on the unit they are employed on, on the unit they lead and on their own card, and read as three.

**Replaces.** The last sentence of the first known limit of
[D147](D147-an-employment-is-a-row-of-its-own-and-names-the-person-it-reports-to.md) ("The organisation's own head
reports to nobody and is counted with them") for Administration › Organisation.
