# timesheet: a generic time-reporting system, as a fixture connector

The time and scheduling system of a municipality as the development stack and the unit suite meet it: the day's roster
and the follower that marks a day as absence when the HR system reports a sick leave (D55). A kind of system, not a
product (D52). An independent Node service behind the connector protocol that imports nothing from the rest of the
repository (D21); the shape is [hr](../hr/README.md)'s, with the same files, store, switches and environment (`PORT`
is 4044, `FIXTURE_DB` defaults to `./timesheet.sqlite`, there is no feed and no scan).

A manager of the unit gets the area `staffing` with `timesheet.today`, the day's shifts as a table with who is marked
absent, each row naming the employee by user name in `person` (the view's `subject`, the key the HR fixture's rows
carry; someone on the roster who is not on the staff of a unit the manager leads is "En kollega", with no key), and the
figure "Vikarier i dag n" (D54), warn while a shift marked absent has no one. `timesheet.followAbsence` follows
`hr:absence` with one execute step, `timesheet.markAbsence` for the day of the fact, which is deduplicated by Clew's
operation id and read back through `timesheet.lookup`; `timesheet.unmarkAbsence` undoes it. Both writes answer for the
unit's staff as the time system registers them (`staffOf` in `fixture.mjs`): anyone else is a failed row, and the
follower's step names a shift of a unit the manager leads only. The units are the actor's `leads`
([D149](../../docs/decisions/D149-a-manager-is-who-leads-a-unit-or-is-reported-to.md)), which Clew sends every
connector for a manager: someone who leads several gets the roster and the writes of every one of them, nothing of a
unit they are only employed on, and nothing at all when they lead none. The figure is one unit's: the unit they are
employed on when they lead it, else the first they lead, which is the unit Clew says Läget of. The manifest does not
take `assignments`, which it has no use for. The roster is the same ward the HR fixture schedules, generated for three
weeks around the seed day, because a municipality's HR and time systems share the roster, not because the two services
share code.

`tests/unit/timesheet-connector.test.ts` runs it over the protocol with the memory store.
