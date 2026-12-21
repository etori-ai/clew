# hr: a generic HR and scheduling system, as a fixture connector

The HR system of a municipality, as Clew's development stack and unit suite meet it: absences, leave requests, delegations,
shifts, the sick-report fact and its follower. It stands for a kind of system, not a product (D52); every person and
record is made up. It is an independent Node service behind the connector protocol, registered in Clew like a vendor's
connector, and imports nothing from the rest of the repository (D21). Start with the
[integrator guide](../../docs/guides/creating-a-connector.md); for the shape of a small connector read
[hello](../hello/README.md) first.

| File                | Holds                                                                                                       |
| ------------------- | ----------------------------------------------------------------------------------------------------------- |
| `manifest.mjs`      | The contract: capabilities with schemas and views, the areas, the fact `hr:absence`, deduplicated execution |
| `connector.mjs`     | The handlers, the scan, the figures, the write log and the HTTP boundary                                    |
| `fixture.mjs`       | The records, generated relative to the day the store was seeded                                             |
| `state.mjs`         | The store: SQLite in the service, memory in tests                                                           |
| `verification.mjs`  | Identity and transport checks, the copy every connector carries                                             |
| `server.mjs`        | The Node HTTP service and its configuration                                                                 |

## What it answers

A manager who leads the unit (`unit-skola` after `FIXTURE_UNIT_MAP`, among the actor's `leads`, [D149](../../docs/decisions/D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)) gets the area `employees`. Two more units, the finance and the HR department (`unit-ekonomi`, `unit-hr`), hold a few people and one leave request each. A manager is answered for every unit they lead, never for one they are only employed on (`unitId` says where a person is employed, not what they lead), and for no unit when they lead none: the scan's cards for each unit and the reads and writes about their people. Its manifest sets `assignments: true` ([D135](../../docs/decisions/D135-a-person-with-several-assignments-sees-the-work-of-all-of-them.md)), so it can tell someone with several units, whose cards then each name their unit in `subjects`. The figure is one unit's: the unit the person is employed on when they lead it, else the first they lead. The area `employees` holds: who is at
work (`hr.whoIsOn`, below), absence per person with the rehab pattern (`hr.absenceOverview`, each row naming the employee by user name in
`person`, the view's `subject`, so the name leads to the person in Clew and the pattern is the row's own link, "Mönster";
its rows are `hr.person`'s asked for everyone, `byKey`, so where an administrator offers that lens on Personal whatever
opens the overview leads to Personal's Frånvaro tab,
[D127](../../docs/decisions/D127-a-read-can-say-its-rows-are-a-read-about-people-asked-for-everyone.md)),
the leave requests waiting (each row naming the employee by user name, `subject`), the figure "Sjukfrånvaro n %" against
the target, opening absence per person (D54), and the cards
the scan pushes (a rehab talk to book, each leave request to decide). The same manager is answered `hr.person`, a read about a person
([D97](../../docs/decisions/D97-a-source-says-what-its-rows-are-about-and-clew-places-them.md)): asked with a batch of
user names (`{ keys }`, at most 200), it gives one row per employee of the manager's unit here, `{ key, ref, presence,
today, upcoming, short, vab, long, periods }`, the key as it was asked: "I tjänst", or the absence ("Sjuk · dag 1",
"Sjukskriven", "VAB", "Semester") as the column Närvaro on Personal, today in a few words, the next known absence, a
leave request not yet decided saying so, and the last six months as the overview counts them. Anyone else, an unknown key and a key asked twice are no row; an employee is refused by the scope.
It declares `person: { admits: ['managed'] }`, so Clew sends it only the manager's own reports and tells it each key's
relation in the request body the assertion is bound to
([D117](../../docs/decisions/D117-the-core-decides-who-a-source-may-be-asked-about-on-every-call-and-signs-the-relation.md));
the system still narrows to its own unit as well.
A row opens the person's absence pattern. An employee's `personId` is their user name; the people on Bergsåkers skola in
the development directory carry the names it gives them, so every person on the manager's Personal has an answer. An employee the HR system knows (by person id
after `FIXTURE_PERSON_MAP`) gets `my-shift`: today's shift, the balance, a delegation about to expire, the own leave
request waiting on the manager. A manager of another unit gets the same reads over an empty unit, never a denial.

Two reads answer for the unit today, for anyone: the unit the person leads, else the one the HR system has them on.
`hr.whoIsOn` ("Vem är på plats i dag?") is the schedule, `{ date, onDuty, absent, rows }`: who works and when ("Hassan Ali
07:00–16:00"), and the absent with their reason, by name for the unit's manager and as "En kollega" for anyone else.
Its view is a `table` over `rows`, one per shift in the order of `onDuty` (`name`, `start`, `end`, "Namn", "Börjar",
"Slutar"); for the unit's manager each row has the employee's user name in `person`, the view's `subject`, and for anyone
else no key, so the name is text. It has no `ref`, so a row is told from the others by a digest of what is drawn of it.
`onDuty` and `absent` are answered as before for what reads them. The schedule is the roster: someone on it who is away
is still on it, and who is away is `hr.absentToday`'s. It stands among the standing reads of both areas.
`hr.absentToday` ("Frånvarande i dag") is who is away and why, a `table` over `{ date,
rows }`: for the unit's manager each absence by its ref (`hr:absence:<employee number>:<first day>`, the ref a sick
report registered through Clew has), the employee's user name in `person` (the view's `subject`), the name, the reason
("Sjuk", "Sjukskriven", "Vård av barn") and the first day ("Sedan"); for anyone else "En kollega" and the reason, with no
ref, no user name and no day. Both read the absences the HR system holds, not a sick report registered through Clew
today, which `hr.person` counts. Both are offered to the model with `modelReads: 'summary'`
([D38, declared views](../../docs/decisions/D38-views-are-declared-by-connectors-and-drawn-by-clew.md)): the schedule names everyone with their hours, and
who is away and why is health data, so the model is handed only that the result is shown and how many rows there are;
the names, hours and reasons reach the person through the view. Someone the system has on no unit
gets an empty answer from both.

Every `execute` is deduplicated by Clew's operation id (`X-Clew-Operation-Id`): the same id answers with the first
result, a different input under the same id is refused with 409, and `hr.lookup` finds the result afterwards (D45). The
writes are the leave decision and its undo, the rehab talk and its undo, the sick report and its withdrawal, the
delegation renewal. Each undo answers for the manager's own unit as the write it takes back does: a ref outside it is a
failed row and nothing is removed, and a sick report of someone else's answers as one that does not exist.
`hr.proposeAbsence` follows the fact `hr:absence` (D55): one `hr.reportAbsence` step when the report does not exist yet,
none when it does. A follower cannot also be an action about a person (D97), and `hr.reportAbsence` takes the HR
system's own employee ref (`hr:emp:N`), so the person's menu gets its own propose.

`hr.prepareAbsence` is "Registrera frånvaro" in a manager's menu on a person (D97): `about: { entity: 'person', param:
'person' }` with `person: { admits: ['managed'] }` (D117: Clew offers and starts it only on the manager's reports), and
`person`, the user name, is the only input it requires (`from`, the first day, is optional and today
when absent). It finds the employee as `hr.person` does, on the manager's own unit only, and refuses anyone else in
Swedish ("Medarbetaren finns inte i din enhet."), as it refuses a day the employee is already away. It writes nothing:
it answers a `ThreadDraft`, the card the manager reads before deciding, whose row names the employee (with the key as
`subject`) and whose button is `hr.reportAbsence` with the whole payload (that day, one day, 100 %), run after the
decision with the write safety above, undone by `hr.withdrawAbsence`. It declares no `creates`: the card is one write in
this system; telling time reporting and payroll is the job the fact `hr:absence` starts.

`hr.bookTalk` asks the manager for the talk (D112): `asks` names the time (`when`, a meeting of 45 minutes, required),
the place and an optional message to the employee, all optional properties of its input, and the write keeps them with
the talk. Its `effect`, `hr.bookTalkEffect`, takes the same input and answers what the booking will do, the talk
registered on the employee with its time and place, and the ten minutes it can be undone, without writing anything; it
refuses an employee outside the manager's unit as the write does. `hr.decideLeave` asks for an optional comment to the
employee; the decision itself is the card button's own input.

The scan's rows about one employee (the rehab talk, a leave request) carry `subject: { entity: 'person', key }`, the
employee's user name (D97 item 6), so the card shows on that person for the manager; their text still names nobody.
The same key is how Clew's assistant finds the rehab talk when a manager asks about the employee by name
([D115](../../docs/decisions/D115-the-assistant-resolves-a-person-the-asker-names-and-hands-the-model-the-work-about-them-not-health-rows.md)):
the model is handed the card's title, last day and buttons, never its summary or row.

`hr.rehabRoutine` ("Rehabiliteringsrutinen", D115) answers the municipality's rehabilitation routine as the HR system
holds it, the same for every manager and about nobody: `{ name, owner, reviewedAt, rows }`, one row per step with its
part of the routine (`section`: kort, upprepad korttidsfrånvaro, lång, tillbaka i arbete), when it is taken (`at`:
"Dag 1", "Dag 8", "Senast dag 30" …), its `title` and what the manager does (`detail`): contact on day 1 without asking
about a diagnosis, a doctor's certificate from day 8, an omtankesamtal within two weeks after the third short absence
in six months (rule 4.2, the one the scan's card follows), Försäkringskassan from day 15, a plan for the return to work
by day 30, follow-up on days 90 and 180, and a talk the first week back. The text is synthetic, written for the
fixture. It is a `list` view with a menu row ("Rehabrutinen") and `model: true` with the whole output handed to the
model: policy text is not health data, so the assistant can say what the routine asks for. Managers only.

## Running it

In the development stack it is one of the services in `.devcontainer/compose.yaml` and `bun run dev:connectors`
registers it. To run a separate instance inside the app container (the key and SQLite file below are for local development only):

```sh
docker exec -w /workspace -e CLEW_CONNECTOR_SECRET=local-docs-only-transport-key -e CLEW_URL=http://127.0.0.1:3000 -e FIXTURE_DB=/tmp/hr-standalone.sqlite clew-app-1 node connectors/hr/server.mjs
```

| Variable             | Meaning                                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `CLEW_CONNECTOR_SECRET` | The transport key shared with Clew, 16 characters or more. Required                                       |
| `CLEW_URL`           | The trusted Clew base URL, for the public keys that verify assertions. Required                              |
| `PORT`               | Default 4040                                                                                                 |
| `FIXTURE_DB`         | The SQLite file; the records are seeded into it on first start. Default `./hr.sqlite`                       |
| `FIXTURE_TODAY`      | A fixed day (`YYYY-MM-DD`) instead of the clock, for a repeatable demo or test                                |
| `FIXTURE_RESEED`     | `true` forgets every record and decision and seeds again from today                                          |
| `FIXTURE_FAULT`      | `unavailable`, `slow`, `unauthorized`, `conflict` or `crash-after-commit` (see below)                          |
| `FIXTURE_UNIT_MAP`   | JSON object, Clew unit id to the HR system's unit id, where they differ                                       |
| `FIXTURE_PERSON_MAP` | JSON object, Clew person id to the HR system's person id, where they differ                                   |
| `FIXTURE_FEED_KEY`   | The key the payroll fixture presents on `GET /fixture/absences`; without it the feed answers 401              |

## The realism switches

A real source fails in ways a fixture that always answers never shows. `FIXTURE_FAULT` is process configuration, never a
route (the rule the [reference source](../reference/README.md) set):

| Value                | What the connector does                                                                                      |
| -------------------- | ------------------------------------------------------------------------------------------------------------ |
| `unavailable`        | Every call answers 503; Clew shows "Personalsystemet svarar inte"                                            |
| `slow`               | Every call takes 1.5 seconds longer                                                                          |
| `unauthorized`       | Every call answers 401, as a source whose integration credential expired                                     |
| `conflict`           | Every write answers that the record changed under the person, with no write made                            |
| `crash-after-commit` | Every write is committed and then the answer is lost: Clew's read-back through `hr.lookup` finds it           |

## Checks

`tests/unit/hr-connector.test.ts` runs this connector in-process over the protocol with the memory store; the unit
suites run it the same way as the HR system of their scenarios. The Node lane boots `server.mjs` on a temporary SQLite
file and finds a write again after a restart. From a running stack:

```sh
docker exec -w /workspace clew-app-1 bun scripts/connector-check.ts http://hr:4040 --id hr --secret 'replace-with-configured-dev-secret' \
  --keys anna,erik,maria,johan,karin --as hillevi
```
