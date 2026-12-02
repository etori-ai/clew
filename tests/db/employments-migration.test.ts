import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import { employments } from '../../packages/db/src/schema';
import { journal, upgradeDatabase } from './upgrade';

test('the employment migration preserves each person’s ordered jobs and omits unreadable details', async () => {
  const own = await upgradeDatabase();
  try {
    const entries = await journal();
    const target = entries.find(entry => entry.tag === '0001_employments_as_rows')!;
    const previous = entries.filter(entry => entry.idx < target.idx);
    await own.migrate(previous);
    await own.db.execute(sql`
      insert into auth_person (id, organisation_id, name, employments) values
        ('anna', 'org', 'Anna', '[
          {"unitId":"school","title":"Teacher","employmentType":"Permanent","startDate":"2024-02-29","employmentPercentage":62.5},
          {"unitId":"office","title":"Tutor","startDate":"0000-01-01","employmentPercentage":"50%"},
          {"unitId":"school","startDate":"2025-02-29","employmentPercentage":101},
          {"title":"No unit"}
        ]'),
        ('bo', 'org', 'Bo', '[{"unitId":"library","startDate":"0001-01-01","employmentPercentage":0}]'),
        ('eva', 'org', 'Eva', '[]')`);

    const probe = { ...target, idx: target.idx + 1, when: target.when + 1, tag: 'probe_employment_tables' };
    await own.migrate([...previous, target, probe], {
      [probe.tag]:
        'ALTER TABLE auth_employment ADD COLUMN probe boolean;\n--> statement-breakpoint\nALTER TABLE auth_person ADD COLUMN probe boolean;',
    });

    // The columns this migration made: the table has more since (D159), which a database stopped here does not hold.
    const rows = await own.db
      .select({
        personId: employments.personId,
        position: employments.position,
        unitId: employments.unitId,
        managerId: employments.managerId,
        title: employments.title,
        employmentType: employments.employmentType,
        startDate: employments.startDate,
        employmentPercentage: employments.employmentPercentage,
      })
      .from(employments)
      .orderBy(employments.personId, employments.position);
    const emptyDetails = {
      managerId: null,
      title: null,
      employmentType: null,
      startDate: null,
      employmentPercentage: null,
    };
    expect(rows).toEqual([
      {
        ...emptyDetails,
        personId: 'anna',
        position: 0,
        unitId: 'school',
        title: 'Teacher',
        employmentType: 'Permanent',
        startDate: '2024-02-29',
        employmentPercentage: 62.5,
      },
      { ...emptyDetails, personId: 'anna', position: 1, unitId: 'office', title: 'Tutor' },
      { ...emptyDetails, personId: 'anna', position: 2, unitId: 'school' },
      {
        ...emptyDetails,
        personId: 'bo',
        position: 0,
        unitId: 'library',
        startDate: '0001-01-01',
        employmentPercentage: 0,
      },
    ]);
    expect(
      await own.db.execute(sql`select column_name from information_schema.columns
      where table_schema = 'public' and table_name = 'auth_person' and column_name = 'employments'`),
    ).toHaveLength(0);
  } finally {
    await own.drop();
  }
}, 60_000);

test('the id and mark migration (D159) takes a populated table as it is: no row gains an id or a mark, the order stands, and the rules hold from then on', async () => {
  const own = await upgradeDatabase();
  try {
    const entries = await journal();
    // Found by its name, so that it is still found when the migration is numbered again behind another change.
    const target = entries.find(entry => entry.tag.endsWith('_employment_id_and_main_mark'))!;
    const previous = entries.filter(entry => entry.idx < target.idx);
    await own.migrate(previous);
    await own.db.execute(sql`insert into auth_person (id, organisation_id, name) values ('anna', 'org', 'Anna')`);
    // Two rows that say the same, as a list from before the ids could hold, and one that says only its unit.
    await own.db.execute(sql`
      insert into auth_employment (person_id, position, unit_id, title) values
        ('anna', 0, 'school', 'Teacher'),
        ('anna', 1, 'school', 'Teacher'),
        ('anna', 2, 'office', null)`);
    await own.migrate([...previous, target]);

    const rows = await own.db
      .select({
        position: employments.position,
        unitId: employments.unitId,
        title: employments.title,
        externalId: employments.externalId,
        primary: employments.primary,
      })
      .from(employments)
      .orderBy(employments.position);
    expect(rows).toEqual([
      { position: 0, unitId: 'school', title: 'Teacher', externalId: null, primary: false },
      { position: 1, unitId: 'school', title: 'Teacher', externalId: null, primary: false },
      { position: 2, unitId: 'office', title: null, externalId: null, primary: false },
    ]);
    const refusedBy = (statement: ReturnType<typeof sql>) =>
      own.db.execute(statement).then(
        () => 'stored',
        (error: { constraint_name?: string; cause?: { constraint_name?: string } }) =>
          error.constraint_name ?? error.cause?.constraint_name ?? String(error),
      );
    expect(
      await refusedBy(sql`update auth_employment set is_primary = true where person_id = 'anna' and position = 1`),
    ).toBe('auth_employment_primary_first');
    expect(
      await refusedBy(sql`insert into auth_employment (person_id, position, unit_id) values ('anna', -1, 'school')`),
    ).toBe('auth_employment_position_from_zero');
    expect(
      await refusedBy(sql`update auth_employment set external_id = 'job-1' where person_id = 'anna' and position < 2`),
    ).toBe('auth_employment_external_id');
    expect(await refusedBy(sql`update auth_employment set is_primary = true where position = 0`)).toBe('stored');
  } finally {
    await own.drop();
  }
}, 60_000);
