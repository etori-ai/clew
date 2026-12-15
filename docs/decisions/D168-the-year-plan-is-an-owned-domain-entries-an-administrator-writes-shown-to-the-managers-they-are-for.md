# D168 · The year plan is an owned domain: entries an administrator writes, shown to the managers they are for

**Status:** provisional (five statements by Oliver Borgström on 2026-12-11 and one on 2026-12-14, paraphrased below; everything else is this build's choice; built 2026-12-11 to 2026-12-15 on synthetic data, the server side and the three places a person meets it; nothing outside the repository has tested it and no screen reader pass has been made) · **Date:** 2026-12-11 · **Area:** product, people

**Decision.** The year plan (Swedish in the product: **Årshjul**; in code `yearplan`, in an address `year-plan`) is a
domain Clew owns under [D95](D95-clew-may-own-a-domain-by-choice-decided-with-the-core-or-connector-checklist.md): what
recurs over an organisation's year, such as the salary review, the development talks and the quarterly follow-up,
written by an administrator as entries and shown to the managers an entry is for. [Core or connector](../maintainers/core-or-connector.md)
already lists the annual plan as a candidate that passes the checklist, and [the vision](../vision.md) names it among
the domains Clew may own. The module is `apps/server/src/modules/yearplan/` with one table, `year_plan_entry`
(migration 0007).

Oliver Borgström decided on 2026-12-11, in substance (paraphrased, not quoted):

- The year plan is managed in Clew by an administrator.
- It is for everyone who has the role manager in Clew, with the possibility of entries of their own for one
  administration (förvaltning) in the organisation's tree.
- It does not come first on Hem when a person has other things to act on.
- On 2026-12-14, on seeing the build: what the manager actually has to act on has another place and another look on
  the first page than the rest, as in the startsidan prototype. This build reads that as the prototype's focus
  surface (item 13), and reads the statement above as being about every other entry.
- Notifications are not settled in Clew, so the year plan sends none for now.
- The shortcut beside the greeting and the suggestions in the question box, which the startsidan prototype draws from
  its year plan, are wanted later, when Hem has tool tiles and suggestion chips.

What this build chose within that:

1. **An entry** says what (a title of at most 80 characters, an optional text of at most 400 and at most one link),
   when, from how many days before its first day it shows (`showDaysBefore`, 0 to 90), for whom, and whether it asks
   the manager to do something (`focus`, item 13). It is template text an administrator wrote and names nobody. The contract, with the arithmetic the server and the
   administration's form both run, is `packages/contracts/src/year-plan.ts`.
2. **When** is one of five: `date` (one day), `period` (two dates, at most 366 days), `monthly`, `quarterly` (from a
   day of January, April, July and October) and `yearly` (from a day of a month), the last three for a number of days.
   An occurrence is never longer than its interval (28, 89 and 365 days), so two occurrences of one entry never
   overlap. A day the month lacks is the month's last day. A day is a calendar day in Swedish time
   (`stockholmDate`), counted in UTC without a time of day.
3. **For whom** is `audience.unitId`: null for every manager of the organisation, otherwise the managers of that unit
   and of every unit below it. A manager is a person whose role is `manager`
   ([D149](D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)): someone who leads a unit, and someone
   others report to who leads none. A manager is of a unit through the units they lead (`ledUnits`) and the unit they
   are employed on, and the tree is walked upward from those (`modules/yearplan/domain.ts`). There is no audience of
   named people, of employees, of a position or of a group; each is a later decision. An entry for a unit the
   directory no longer holds reaches nobody and the administration says so.
4. **Nothing is stored about a person.** Whom an entry reaches is worked out from the session and the organisation's
   tree on every read, so no person's erasure touches the table and there is no per-person state on the server
   (nothing is dismissed, muted or acknowledged there). That a person closed a lifted entry is kept in their
   browser alone (item 13). Who wrote an entry is in the audit trail alone.
5. **A new grant capability, `admin.yearplan`,** in the closed list of [D85](D85-capabilities-are-mapped-from-provisioned-groups-in-clew.md).
   Reading the administration's list, the preview and the export need it; a change also takes the step-up and writes
   its audit row in the same transaction (`yearplan.entry.created`, `yearplan.entry.changed`,
   `yearplan.entry.removed`). A row carries the entry's id, when it is on, the unit and the revision, never the title
   or the text. A change names the revision it was read at, and one that has moved since is refused.
6. **What a person reads.** `GET /api/year-plan/now` answers the entries that are on today or have begun to show, the
   ones that are on first; `GET /api/year-plan` answers every occurrence from today and twelve months on. Both answer
   someone who is not a manager with nothing instead of a refusal, so Hem asks the same of everyone. The
   administration is `/api/admin/year-plan` (the list with the units to choose from, create, change, remove, a preview
   of the year as a manager of a unit reads it on a named day, and the export `clew.yearplan/1`).
7. **A link** is an absolute `https://` address without credentials, or a page of Clew's own as a path from one `/`
   (`yearPlanLinkOf`). Nothing else is stored.
8. **A change reaches open pages** through a shared content counter of its own, `year-plan`, which everyone's
   revision folds in ([D46](D46-browser-updates-use-committed-revisions.md)).
9. **The module is not a connector and has no switch.** It is plain core, as the appearance is: an organisation with
   no entries shows nothing anywhere.

10. **Three places draw it, each a composition of Astryx components.** Administration › Årshjul
    (`/admin/year-plan`, its row in the administration's menu drawn for the one who holds `admin.yearplan`) lists the
    entries by the next occurrence, a table on a wide screen and a list on a phone, with what has passed and a unit
    that is gone said in words. An entry's title is its way in: a link to its dialog over the list
    (`?entry=<id>`, `new` for a new one, [D126](D126-one-page-per-thing-one-astryx-template-per-page-type.md) rule
    8), where it is changed or, on a second press, removed. The dialog says the next occurrence and the day Hem
    starts to show it before anything is saved, worked out with the arithmetic the server runs. Under the list a
    preview asks the server what Hem shows a manager on a chosen day, for every manager or for one unit's.
11. **Hem's block "Återkommande händelser"** stands in the narrow column under "I dag" and above "Nyheter", and only
    when something is on or has begun to show: at most three rows, the ones that end first, and "Årshjul", the way
    to the year's page. A row is the prototype's (2026-12-14; the first build named the block "Årshjulet" and gave
    each row its span, its text and its link on lines of their own, which Oliver Borgström saw was not the
    prototype's look): the title, one quiet line with the day it turns on ("Senast 20 december", "Börjar 21
    december") and the entry's link after it, and at the row's end a mark that says how far off that is, a warning
    in the last week of what is on and quiet otherwise. What the entry asks is on the year's page. Someone the year
    plan is not for, a day with nothing on and a read that fails leave no block and say nothing. It never stands
    above what needs the person.
13. **An entry that asks the manager to do something is lifted on Hem while it is on** (2026-12-14). The
    administrator says which in the entry's dialog ("Posten är": "Något att känna till" or "Något chefen ska göra");
    it is the entry's `focus`, a column of the same table, and the audit row carries it. While such an entry is on,
    Hem draws it on its focus surface, over Läget and the board, in the card the focus news has: "Årshjulet" and the
    day it ends in small capitals, the title, what it asks, how long is left and whom it is for, the entry's link as
    the filled button, "Hela årshjulet" and "Stäng". It is then not a row in "Återkommande händelser" too. An entry
    that has begun to show but is not on yet is a row until its first day.
    - **One thing on the surface, the newer**, as the prototype's surface has (`fokusFor`, newest first). A focus
      news ([D112](D112-the-interface-is-rebuilt-on-astryx-templates-a-queue-one-detail-shape-one-panel.md))
      published on the day the occurrence began or later has the surface and the entry is a row; an occurrence that
      began after the news was published has it, and the news then stands first under "Behöver dig", before Att
      göra's order (Oliver Borgström, 2026-12-15, asked whether it should), so a notice that asks for a read receipt
      never leaves Hem while an entry is lifted. Which of the two has the surface is the build's choice.
    - **Stäng** takes the card away for that occurrence and gives the focus to the question box. The entry is then
      a row with the rest, and the next occurrence is lifted again. What was closed is kept in the browser
      (`apps/web/src/year-plan-closed.ts`), so another browser lifts it until it is closed there; the prototype
      keeps it on the server, which would be the first thing the year plan stores about a person.
    - Nothing is lifted before what needs the person has been read, and a manager's focus news is not drawn before
      the year plan has answered or failed, so the surface never changes hands as the page fills. Someone who is no
      manager is answered with nothing and waits for nothing.
12. **The year's page** (`/year-plan`, reached from "Årshjul", with Hem as its way back and no row in the menu)
    is laid out as the prototype's "Året för dig" is (2026-12-14; the first build was a list of board cards, which
    Oliver Borgström saw was not the prototype's design, and asked to have rebuilt after it). First what is on now,
    set apart on the page's one tinted card with how long is left and each entry's link. Then "Året framåt", the year
    as a timeline: a day a column from today to the last day, the months over it and each occurrence a bar as long as
    it lasts, in as few rows as hold them. It is Astryx's `Grid` of as many columns as the year has days with a
    `GridSpan` for each bar and for the days between two, so nothing is placed by hand and no chart library is
    added; the two looks of a bar are values the theme adds to `Card` (`bar-ongoing`, `bar-upcoming`). The timeline
    is a picture of the list: hidden from a screen reader, which is told so, no bar a link, and not drawn below
    900 px of window. Then "Månad för månad", the list that carries everything: each month something stands in, its
    name beside its card, and each occurrence a row that opens (Astryx's `Collapsible` in a divided group) to what
    it asks, how far off it is, why the reader has it (whom the entry is for) and its link. An occurrence that
    started before today stands in today's month. The one who holds `admin.yearplan` has the way to the
    administration at the end of the title's line. It tells someone who is no manager that the year plan is for
    managers. What differs from the prototype's page is in D130.

Not built, and not decided here: an entry as a
row among what needs the person, the list as a view the assistant reads (`clew.yearplan`), entries for employees, an
administration's own dates that replace the organisation's, delegated administration per administration, a way to
export from the page (the route and `bun scripts/year-plan-export.ts` exist), and the import of an exported file.
The assistant's pane beside the year's page says it cannot read the year plan, since no view of it exists. The startsidan prototype's plan (`arshjul@1`, read at its commit `831f215`) is the
reference for what the pages should hold (its year plan is unchanged at `9aeebcc`, 2026-12-14, which only makes another design of Start the default); its bell notices, shortcut and suggestions are left out, the first by the
statements above. Of its focus surface the card is built (item 13); the list of things to do with a day each and the
reminder box, which a service's code gives the prototype's card, are not, since an entry here is a title, a text and
one link.

**Why.** The prototype ties an entry to a point that a service declares in its manifest, which gives the entry its
text and effects from code. Clew has no such declaration in the connector protocol, and adding one would make every
entry wait for a connector to declare it. An entry that carries its own short text and one link can be written the
day it is needed, by the person who knows the year, and still says nothing a connector would have to answer for. The
closed shape (a title, a text, a link) keeps it from becoming a page builder, which the vision rules out.

The audience is a unit and what is below it because that is what "per förvaltning" means in a tree, and because the
connector audience of [D160](D160-an-audience-that-names-a-unit-reaches-everyone-who-belongs-to-it-or-leads-it.md) names a unit
alone and not what is under it. Both the led units and the employment unit count because the measurement behind D149
found half of the managers acting as another unit than the one they lead: with the led units alone, a manager employed
on one administration and leading a unit of another would miss the first one's entries.

Computing on read instead of pushing cards keeps the table free of people and makes a changed date true at once. A
card per person, with a deadline, is what step "an entry as a row among what needs the person" will add, through the
scan that talks and boarding already use, and it needs no change to what is stored here.

**Replaces.** Nothing. It is the first build of the annual plan that Core or connector lists.
