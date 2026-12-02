import { expect, test } from 'bun:test';
import { sql } from 'drizzle-orm';
import type { AuthenticatedContext } from '@clew/contracts';
import { postgresProvisionStore } from '../../apps/server/src/modules/people/adapters/postgres';
import { staffUsecases } from '../../apps/server/src/modules/people/usecases';
import { upgradeDatabase } from './upgrade';

test('PostgreSQL pages each unit, counts shared employees once, and restricts a lookup to the requested keys', async () => {
  const own = await upgradeDatabase();
  try {
    await own.migrate();
    const db = own.db;
    await db.execute(
      sql`insert into auth_person(id,organisation_id,name,user_name) values ('boss','org','Chef','boss')`,
    );
    await db.execute(sql`insert into auth_person(id,organisation_id,name,user_name)
      select 'p'||i,'org',case when i=2000 then 'Åsa %_' when i=21 then 'Person 0020' else 'Person '||lpad(i::text,4,'0') end,'user'||i from generate_series(1,2000) i`);
    await db.execute(sql`insert into auth_employment(person_id,position,unit_id,manager_id)
      select 'p'||i,0,case when i<=1000 then 'A' else 'B' end,'boss' from generate_series(1,2000) i`);
    await db.execute(
      sql`insert into auth_employment(person_id,position,unit_id,manager_id) values ('p1',1,'B','boss'),('p1',2,'A','boss')`,
    );
    await db.execute(sql`insert into auth_person(id,organisation_id,name,user_name,enabled) values
      ('above','org','Also my manager','above',true), ('inactive','org','Deactivated','inactive',false),
      ('external','other','Same unit id','external',true), ('nameless','org','No source key',null,true)`);
    await db.execute(sql`insert into auth_employment(person_id,position,unit_id,manager_id) values
      ('boss',0,'A','above'),('above',0,'A','boss'),('inactive',0,'B','boss'),
      ('external',0,'B','boss'),('nameless',0,'A','boss')`);
    const staff = staffUsecases({ store: postgresProvisionStore({ db: () => db }) });
    const reader: AuthenticatedContext = {
      id: 'boss',
      name: 'Chef',
      unitId: 'A',
      unitLabel: 'A',
      role: 'manager',
      organisationId: 'org',
      principal: { kind: 'person', id: 'boss' },
      capabilities: [],
      authorizationVersion: '1',
      sessionBinding: 'test',
      expiresAt: '2099-01-01T00:00:00Z',
      authorize: async () => ({ version: '1' }),
    };
    const select = { pages: [{ group: 'A', page: 2 }] };
    const { list: all, members } = await staff.peoplePage(reader, select, {
      fingerprint: true,
      includeLensMembers: true,
    });
    expect(members).toHaveLength(2000);
    expect(members[0]).toEqual({ key: 'p1', sourceKey: 'user1' });
    expect(members.at(-1)).toEqual({ key: 'p2000', sourceKey: 'user2000' });
    expect(all.people).toBe(2000);
    expect(all.groups.map(g => [g.id, g.page, g.total, g.entities.length])).toEqual([
      ['A', 2, 1000, 20],
      ['B', 1, 1001, 20],
    ]);
    expect(all.groups[0]!.entities[0]!.id).toBe('p21');
    const { list: last } = await staff.peoplePage(reader, { group: 'B', page: 500 });
    expect([last.people, last.groups[0]!.page, last.groups[0]!.entities.map(p => p.id)]).toEqual([1001, 51, ['p2000']]);
    const { list: justA } = await staff.peoplePage(reader, { ...select, pageUnit: 'A' });
    expect(justA.groups).toEqual([all.groups[0]!]);
    const { list: search } = await staff.peoplePage(reader, { words: 'ÅSA %_' });
    expect([search.found, search.groups[1]!.entities[0]!.id]).toEqual([1, 'p2000']);
    const { list: ranked } = await staff.peoplePage(reader, { group: 'B' }, { ranks: new Map([['p2000', 0]]) });
    expect(ranked.groups[0]!.entities[0]!.id).toBe('p2000');
    const wanted = await staff.reach(reader, { ids: ['p21', 'boss', 'missing'] });
    expect(wanted.managed.flatMap(g => g.people.map(p => p.id))).toEqual(['p21']);
    const renamed = await staff.reach(reader, { names: ['user21'] });
    expect(renamed.managed.flatMap(g => g.people.map(p => p.id))).toEqual(['p21']);
  } finally {
    await own.drop();
  }
}, 30000);
