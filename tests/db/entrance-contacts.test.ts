import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';
import type { EntranceContactRole } from '../../packages/contracts/src/entrances';
import { closeDatabase, database, schema } from '../../packages/db/src/index';
import {
  colleagueOf,
  directoryContacts,
  postgresContactReads,
} from '../../apps/server/src/composition/entrance-contacts';
import { staff } from '../../apps/server/src/composition/people';

/**
 * Who holds a guidance page's contact role for a reader, as the server binds it (D165 item 9): the organisation's tree
 * of `unit:` groups, the holders of a position (`position:<code>`) with their units, and who leads which unit, read
 * from Postgres; the person then read as their page gives them to the reader. Every row is the test's own, under an
 * organisation of its own, and removed afterwards. `bun run test:db` inside the devcontainer.
 */
if (!process.env.DATABASE_URL)
  throw new Error('DATABASE_URL is not set. Run `bun run test:db` inside the devcontainer.');
const run = 'contacts-' + randomUUID().slice(0, 8);
const org = run;
const unit = (name: string) => `${run}-${name}`;
const person = (name: string) => `${run}-${name}`;
// The municipality › Children and education › the school and its staff; the municipality › Staff › Communication; Care.
const tree: Array<[string, string | null, string]> = [
  ['kommun', null, 'Kommunen'],
  ['bou', 'kommun', 'Barn och utbildning'],
  ['skola', 'bou', 'Skolan'],
  ['bou-stab', 'bou', 'Förvaltningsstab'],
  ['stab', 'kommun', 'Kommunstab'],
  ['kommunikation', 'stab', 'Kommunikation'],
  ['omsorg', 'kommun', 'Omsorg'],
];
const people: Array<{
  key: string;
  name: string;
  enabled?: boolean;
  email?: string;
  title?: string;
  userName?: string;
}> = [
  { key: 'hillevi', name: 'Hillevi Berg' },
  { key: 'hassan', name: 'Hassan Ali' },
  {
    key: 'sofia',
    name: 'Sofia Åberg',
    email: 'sofia.aberg@example.se',
    title: 'Kommunikatör',
    userName: `${run}.sofia`,
  },
  // Provisioned without a user name: no page of their own to lead to.
  { key: 'kim', name: 'Kim Central', title: 'Kommunikatör' },
  // A holder on the reader's own unit who has left: not anybody's contact.
  { key: 'gammal', name: 'Gammal Kommunikatör', enabled: false },
  { key: 'bo', name: 'Bo Chef', title: 'Förvaltningschef', userName: `${run}.bo` },
];
const reader = (key: string, unitKey: string): AuthenticatedContext => ({
  id: person(key),
  name: key,
  unitId: unit(unitKey),
  unitLabel: unitKey,
  role: 'employee',
  organisationId: org,
  principal: { id: 'person:' + person(key), kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v' }),
});
const ids = people.map(p => person(p.key));

beforeAll(async () => {
  await database().transaction(async tx => {
    for (const [key, parent, label] of tree) {
      await tx.insert(schema.units).values({ id: unit(key), organisationId: org, label });
      await tx.insert(schema.groups).values({
        id: `${run}-group-${key}`,
        organisationId: org,
        externalId: 'unit:' + unit(key),
        label,
        parentUnitId: parent ? unit(parent) : null,
      });
    }
    for (const p of people)
      await tx.insert(schema.people).values({
        id: person(p.key),
        organisationId: org,
        name: p.name,
        enabled: p.enabled ?? true,
        ...(p.email ? { email: p.email } : {}),
        ...(p.title ? { title: p.title } : {}),
        ...(p.userName ? { userName: p.userName } : {}),
      });
    await tx
      .insert(schema.positions)
      .values({ id: `${run}-pos`, organisationId: org, code: 'kommunikator', label: 'Kommunikatör' });
    for (const key of ['sofia', 'kim', 'gammal'])
      await tx.insert(schema.personPositions).values({ personId: person(key), positionId: `${run}-pos` });
    for (const [key, unitKey] of [
      ['hillevi', 'skola'],
      ['hassan', 'omsorg'],
      ['sofia', 'bou-stab'],
      ['kim', 'kommunikation'],
      ['gammal', 'skola'],
    ] as const)
      await tx.insert(schema.assignments).values({ personId: person(key), unitId: unit(unitKey) });
    await tx.insert(schema.unitLeads).values({ personId: person('bo'), unitId: unit('bou') });
  });
});
afterAll(async () => {
  await database().transaction(async tx => {
    await tx.delete(schema.personPositions).where(inArray(schema.personPositions.personId, ids));
    await tx.delete(schema.positions).where(inArray(schema.positions.organisationId, [org]));
    await tx.delete(schema.unitLeads).where(inArray(schema.unitLeads.personId, ids));
    await tx.delete(schema.assignments).where(inArray(schema.assignments.personId, ids));
    await tx.delete(schema.groups).where(inArray(schema.groups.organisationId, [org]));
    await tx.delete(schema.units).where(inArray(schema.units.organisationId, [org]));
    await tx.delete(schema.people).where(inArray(schema.people.id, ids));
  });
  await database().delete(schema.personChanges).where(inArray(schema.personChanges.personId, ids));
  await closeDatabase();
});

describe('a contact role read from the directory', () => {
  const directory = directoryContacts(postgresContactReads(colleagueOf(staff.person)));
  const contact = (persona: AuthenticatedContext, role: EntranceContactRole) =>
    directory.forReader(persona).contact(role);
  const position = { kind: 'position', code: 'kommunikator' } as const;
  test('the holder of a position nearest the reader, as their page gives them to the reader; one who left is nobody', async () => {
    expect(await contact(reader('hillevi', 'skola'), position)).toEqual({
      id: person('sofia'),
      name: 'Sofia Åberg',
      title: 'Kommunikatör',
      email: 'sofia.aberg@example.se',
    });
    // Two at the same distance, under the municipality: by name. Kim has no user name, so no page to lead to.
    expect(await contact(reader('hassan', 'omsorg'), position)).toEqual({ name: 'Kim Central', title: 'Kommunikatör' });
    expect(await contact(reader('hillevi', 'skola'), { kind: 'position', code: 'ingen' })).toBeUndefined();
  });
  test('the reader is never their own contact: the holder nearest after them is', async () => {
    // Kim holds the position on the communication unit itself; asked as Kim, the next holder is Sofia.
    expect((await contact(reader('kim', 'kommunikation'), position))?.id).toBe(person('sofia'));
    // Bo leads Barn och utbildning; asked as Bo from there, nobody above leads.
    expect(await contact(reader('bo', 'bou'), { kind: 'manager' })).toBeUndefined();
  });
  test("whoever leads the reader's unit or the nearest unit above it, and nobody where nobody does", async () => {
    expect(await contact(reader('hillevi', 'skola'), { kind: 'manager' })).toEqual({
      id: person('bo'),
      name: 'Bo Chef',
      title: 'Förvaltningschef',
    });
    expect(await contact(reader('hassan', 'omsorg'), { kind: 'manager' })).toBeUndefined();
  });
  test('a reader with no unit has nobody', async () => {
    expect(await contact({ ...reader('hillevi', 'skola'), unitId: '' }, { kind: 'manager' })).toBeUndefined();
  });
  test("one page's blocks read the tree, who leads and a position's holders once, however many blocks ask", async () => {
    const reads = postgresContactReads(colleagueOf(staff.person));
    const counted = { tree: 0, leads: 0, holders: 0 };
    const counting = directoryContacts({
      ...reads,
      tree: organisationId => (counted.tree++, reads.tree(organisationId)),
      leads: organisationId => (counted.leads++, reads.leads(organisationId)),
      holders: (organisationId, code) => (counted.holders++, reads.holders(organisationId, code)),
    });
    const page = counting.forReader(reader('hillevi', 'skola'));
    await Promise.all([page.contact(position), page.contact(position), page.contact({ kind: 'manager' })]);
    await page.contact({ kind: 'manager' });
    expect(counted).toEqual({ tree: 1, leads: 1, holders: 1 });
  });
});
