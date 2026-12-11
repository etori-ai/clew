import { entranceEditorSettings } from '@clew/contracts/entrances';
import { afterAll, beforeAll, describe, expect, test } from 'bun:test';
import { randomUUID } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import type { AuthenticatedContext, ConnectorAudience } from '../../packages/contracts/src/index';
import type { EntranceDocument } from '../../packages/contracts/src/entrances';
import {
  Registry,
  audiencedActorOf,
  openGovernance,
  type AudiencedActor,
  type Capability,
  type Connector,
} from '../../packages/connectors/src/index';
import { database, schema } from '../../packages/db/src/index';
import { registryCatalogue } from '../../apps/server/src/composition/entrance-catalogue';
import { directoryPeople, keptPeople, registryReach } from '../../apps/server/src/composition/entrance-reach';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';

/**
 * The count under "Erbjuds" as the server binds it (D165 item 7; the system design for entrances, section 6), over a
 * registry of the test's own with in-process connectors: of the people in an audience, how many Clew would offer a
 * view, a figure and an action, by the checks that resolve an item for each of them as a reader (the connector's
 * audience and state, the capability's switch and scope, an area's roles and its figure). People are asked about by the
 * one rule for audiences (D160): a unit reaches who belongs to it or leads it. The first part runs on people of the
 * test's own and the memory entrance store and needs no database; the last reads the people the directory has pushed
 * from Postgres, where a disabled person is not among them.
 */
const actor = (
  id: string,
  role: 'manager' | 'employee',
  unitId: string,
  more: Partial<AudiencedActor> = {},
): AudiencedActor => audiencedActorOf({ id, name: `Namn ${id}`, unitId, unitLabel: unitId, role, ...more });
const people: AudiencedActor[] = [
  /** A manager on the school. */
  actor('p-hillevi', 'manager', 'unit-skola'),
  /** A manager one level up, who leads the school besides acting as her own unit (D160). */
  actor('p-ingrid', 'manager', 'unit-grundskola', {
    assignments: [
      { unitId: 'unit-grundskola', unitLabel: 'Grundskola', role: 'manager' },
      { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' },
    ],
  }),
  /** An employee in care with a second employment at the school. */
  actor('p-otto', 'employee', 'unit-omsorg', {
    assignments: [
      { unitId: 'unit-omsorg', unitLabel: 'Omsorg', role: 'employee' },
      { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'employee' },
    ],
  }),
  /** An employee in care: outside the statistics' audience. */
  actor('p-hassan', 'employee', 'unit-omsorg'),
  /** A manager in care, in the statistics' audience by group. */
  actor('p-greta', 'manager', 'unit-omsorg', { groups: ['ad:rektorer'] }),
];
const object = (properties: Record<string, unknown> = {}, required: string[] = []) =>
  ({ type: 'object', properties, required }) as never;
const capability = (name: string, title: string, more: Partial<Capability> = {}): Capability => ({
  name,
  kind: 'read',
  title,
  description: `${title}.`,
  input: object(),
  output: object({ rows: { type: 'array', items: object({ label: { type: 'string' } }) } }),
  model: false,
  scope: {},
  run: async () => ({ rows: [] }),
  ...more,
});
const list = { kind: 'list' as const, title: 'label', fields: [{ key: 'label', label: 'Rad' }] };
const order = (name: string, title: string, more: Partial<Capability> = {}) =>
  capability(name, title, {
    kind: 'propose',
    input: object({ text: { type: 'string' } }, ['text']),
    asks: [{ property: 'text', kind: 'text', label: 'Vad gäller det?', required: true }],
    output: object(),
    ...more,
  });
/** Statistics for managers, its connector only for the school and the principals' group. */
const qlik: Connector = {
  id: 'qlik',
  kind: 'passthrough',
  source: 'Beslutsstödet',
  areas: [
    {
      id: 'sick-leave',
      title: 'Sjukfrånvaro',
      roles: ['manager'],
      figure: async () => ({ label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn' }),
      standing: [],
      schedules: [],
    },
    {
      id: 'switched-off',
      title: 'Avslagen',
      roles: ['manager', 'employee'],
      figure: async () => ({ label: 'Avslagen', tone: 'ok' }),
      standing: [],
      schedules: [],
    },
  ],
  capabilities: [
    capability('qlik.byUnit', 'Sjukfrånvaro per enhet', { view: list, scope: { roles: ['manager'] } }),
    capability('qlik.overview', 'Översikt', { view: list }),
    capability('qlik.off', 'Avslagen vy', { view: list }),
    order('qlik.order', 'Beställ rapport'),
  ],
};
/** Deviations, for everyone; one view only some may call, by a scope of the connector's own. */
const incidents: Connector = {
  id: 'incidents',
  kind: 'passthrough',
  source: 'Avvikelsesystemet',
  areas: [],
  capabilities: [
    order('incidents.report', 'Rapportera avvikelse'),
    capability('incidents.mine', 'Mina avvikelser', { view: list, scope: actor => actor.unitId === 'unit-omsorg' }),
  ],
};
/** A system switched off: nothing of it is offered to anyone. */
const finance: Connector = {
  id: 'finance',
  kind: 'passthrough',
  source: 'Ekonomisystemet',
  areas: [],
  capabilities: [capability('finance.budget', 'Budget', { view: list })],
};
function registry() {
  const r = new Registry();
  r.register(qlik);
  r.register(incidents);
  r.register(finance);
  r.govern('qlik', {
    ...openGovernance(),
    audience: { mode: 'selected', units: ['unit-skola'], groups: ['ad:rektorer'] },
    capabilities: { 'qlik.off': { enabled: false } },
    areas: { 'switched-off': { figure: false } },
  });
  r.govern('incidents', openGovernance());
  r.govern('finance', { ...openGovernance(), state: 'disabled' });
  return r;
}
const all: ConnectorAudience = { mode: 'all' };
const targets = [
  { kind: 'view', capability: 'qlik.byUnit' },
  { kind: 'view', capability: 'qlik.overview' },
  { kind: 'view', capability: 'qlik.off' },
  { kind: 'figure', connector: 'qlik', area: 'sick-leave' },
  { kind: 'figure', connector: 'qlik', area: 'switched-off' },
  { kind: 'action', capability: 'qlik.order' },
  { kind: 'action', capability: 'incidents.report' },
  { kind: 'view', capability: 'incidents.mine' },
  { kind: 'view', capability: 'finance.budget' },
  // A read is no action, and a name nobody declared is offered to nobody.
  { kind: 'action', capability: 'qlik.overview' },
  { kind: 'view', capability: 'nobody.declared' },
] as const;

describe('the count over the registry', () => {
  test("each thing is counted by the connector's audience, the capability's switch and scope, and an area's roles", async () => {
    const reach = registryReach(registry(), async () => people);
    // In the statistics' audience: Hillevi on the school, Ingrid who leads it, Otto employed there too, Greta by group.
    expect(await reach.count(all, targets)).toEqual({ of: 5, counts: [3, 4, 0, 3, 0, 4, 5, 3, 0, 0, 0] });
  });
  test('only the people of the audience are counted, by the one rule for audiences (D160)', async () => {
    const reach = registryReach(registry(), async () => people);
    const school: ConnectorAudience = { mode: 'selected', units: ['unit-skola'] };
    // Hillevi, Ingrid who leads the school, and Otto, who belongs to it by his second employment.
    expect(await reach.count(school, targets)).toEqual({ of: 3, counts: [2, 3, 0, 2, 0, 3, 3, 1, 0, 0, 0] });
    const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
    expect((await reach.count(managers, targets)).of).toBe(3);
    expect(await reach.count({ mode: 'selected' }, targets)).toEqual({ of: 0, counts: targets.map(() => 0) });
    expect(await reach.anyone(school, targets)).toEqual({
      of: 3,
      anyone: [true, true, false, true, false, true, true, true, false, false, false],
    });
  });
  test('the people are read once for a count, and kept a short time across counts', async () => {
    let reads = 0;
    let now = 0;
    const kept = keptPeople(
      async () => {
        reads++;
        return people;
      },
      () => new Date(now),
      30_000,
    );
    const reach = registryReach(registry(), kept);
    await reach.count(all, targets);
    await reach.anyone(all, targets);
    expect(reads).toBe(1);
    now += 30_001;
    await reach.count(all, targets);
    expect(reads).toBe(2);
    // A read that fails is not kept.
    let failing = true;
    const flaky = keptPeople(
      async () => {
        if (failing) throw new Error('down');
        return people;
      },
      () => new Date(now),
      30_000,
    );
    await expect(flaky()).rejects.toThrow('down');
    failing = false;
    expect(await flaky()).toHaveLength(5);
  });
});

describe('"Erbjuds" through the use cases, on the memory entrance store', () => {
  const persona = (who: AudiencedActor, capabilities: string[] = []): AuthenticatedContext => ({
    ...who,
    groups: [...(who.groups ?? [])],
    organisationId: 'org',
    principal: { id: 'person:' + who.id, kind: 'person' },
    capabilities,
    authorizationVersion: 'v',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v' }),
  });
  /** The people above, three more managers on the school, three more employees in care and one alone in a group. */
  const crowd = [
    ...people,
    ...['p-m1', 'p-m2', 'p-m3'].map(id => actor(id, 'manager', 'unit-skola')),
    ...['p-e1', 'p-e2', 'p-e3'].map(id => actor(id, 'employee', 'unit-omsorg')),
    actor('p-solo', 'employee', 'unit-omsorg', { groups: ['ad:solo'] }),
  ];
  test('an editor is shown how many of the audience each thing is offered to; the answers name nobody', async () => {
    const r = registry();
    const store = memoryEntranceStore();
    const logs: unknown[][] = [];
    const entrances = entranceUsecases({
      checks: compiledChecks(),
      store,
      catalogue: registryCatalogue(r),
      reach: registryReach(r, async () => crowd),
      clock: () => new Date('2026-12-02T08:00:00.000Z'),
      ids: () => 'e1',
      log: (...line) => logs.push(line),
    });
    const admin = persona(actor('p-mikael', 'employee', 'unit-it'), ['admin.entrances']);
    const hillevi = persona(people[0]!);
    const created = await entrances.create(admin, { slug: 'chef', name: 'Chef' });
    await entrances.setEditors(admin, 'chef', {
      expected: entranceEditorSettings(created),
      editors: { mode: 'selected', units: ['unit-skola'] },
      publishKept: false,
    });
    const document: EntranceDocument = {
      name: 'Chef',
      audience: { mode: 'selected', roles: ['manager'] },
      views: [
        {
          key: 'chef',
          name: 'Chef',
          opensFirstFor: { mode: 'all' },
          sections: [
            {
              key: 'verktyg',
              heading: 'Verktyg',
              items: [
                { kind: 'view', key: 'sjuk', capability: 'qlik.byUnit' },
                { kind: 'figure', key: 'tal', connector: 'qlik', area: 'sick-leave' },
                { kind: 'action', key: 'tillbud', capability: 'incidents.report' },
              ],
            },
          ],
        },
      ],
    };
    const changed = await entrances.change(hillevi, 'chef', { id: created.id, revision: 1, document });
    // Of the six managers, Hillevi, Ingrid, Greta and three more on the school, each is offered all three.
    expect(Object.values(changed.items).some(check => check.nobody)).toBe(false);
    const { offers } = await entrances.offers(hillevi, 'chef');
    expect(offers.map(o => [o.ref, o.offered])).toEqual([
      ['view:qlik.byUnit', { count: 6, of: 6 }],
      ['view:qlik.overview', { count: 6, of: 6 }],
      ['figure:qlik/sick-leave', { count: 6, of: 6 }],
      ['action:incidents.report', { count: 6, of: 6 }],
      ['action:qlik.order', { count: 6, of: 6 }],
    ]);
    // For the employees alone, the statistics for managers reach nobody, and the draft says so of what Hillevi placed.
    const employees = await entrances.change(hillevi, 'chef', {
      id: changed.id,
      revision: changed.revision,
      document: { ...document, audience: { mode: 'selected', roles: ['employee'] } },
    });
    expect(employees.items).toMatchObject({
      sjuk: { resolves: true, nobody: true },
      tal: { resolves: true, nobody: true },
      tillbud: { resolves: true },
    });
    expect(employees.items.tillbud).not.toHaveProperty('nobody');
    // In care, Greta is a manager in the statistics' audience by her group: they reach her, so nothing is for nobody.
    const care = await entrances.change(hillevi, 'chef', {
      id: employees.id,
      revision: employees.revision,
      document: { ...document, audience: { mode: 'selected', units: ['unit-omsorg'] } },
    });
    expect(Object.values(care.items).some(check => check.nobody)).toBe(false);
    // An audience of one says nothing of what that one person is offered: no count, and nothing for nobody, under the
    // floor of five (ENTRANCE_REACH_FLOOR); the audit row of the change names the audience, so the probe is on record.
    const solo = await entrances.change(hillevi, 'chef', {
      id: care.id,
      revision: care.revision,
      document: { ...document, audience: { mode: 'selected', groups: ['ad:solo'] } },
    });
    expect(Object.values(solo.items).some(check => check.nobody)).toBe(false);
    expect((await entrances.offers(hillevi, 'chef')).offers.map(o => o.offered)).toEqual([
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ]);
    expect(store.audit.at(-1)).toMatchObject({
      action: 'entrance.change',
      details: { parts: ['audience'], audience: { mode: 'selected', groups: ['ad:solo'] } },
    });
    const said = JSON.stringify([
      offers,
      changed,
      employees,
      care,
      solo,
      await entrances.draft(hillevi, 'chef'),
      logs,
      store.audit,
    ]);
    for (const who of crowd.filter(p => p.id !== 'p-hillevi')) {
      expect(said).not.toContain(who.id);
      expect(said).not.toContain(who.name);
    }
    expect(logs).toEqual([]);
  });
});

describe('the people the directory has pushed, from Postgres', () => {
  const run = randomUUID().slice(0, 8);
  const unit = `reach-unit-${run}`;
  const other = `reach-other-${run}`;
  const group = `reach:group-${run}`;
  const ids: string[] = [];
  const groupId = `reach-group-${run}`;
  beforeAll(async () => {
    const person = async (
      key: string,
      grant: { unitId: string; role: 'manager' | 'employee'; assignments?: unknown[] },
      enabled = true,
    ) => {
      const id = `reach-${key}-${run}`;
      ids.push(id);
      await database()
        .insert(schema.people)
        .values({ id, organisationId: 'test', name: `Syntetisk ${key}`, enabled });
      await database()
        .insert(schema.accessGrants)
        .values({
          personId: id,
          unitId: grant.unitId,
          unitLabel: grant.unitId,
          role: grant.role,
          capabilities: [],
          assignments: (grant.assignments ?? []) as never,
        });
      return id;
    };
    await person('manager', { unitId: unit, role: 'manager' });
    // Leads the unit from another one: counted by the unit she leads (D160).
    await person('leader', {
      unitId: other,
      role: 'manager',
      assignments: [
        { unitId: other, unitLabel: other, role: 'manager' },
        { unitId: unit, unitLabel: unit, role: 'manager' },
      ],
    });
    const member = await person('member', { unitId: other, role: 'employee' });
    // Deactivated: the directory no longer pushes them as someone who works here.
    const gone = await person('gone', { unitId: unit, role: 'manager' }, false);
    await database()
      .insert(schema.groups)
      .values({ id: groupId, organisationId: 'test', externalId: group, label: 'Syntetisk grupp' });
    await database()
      .insert(schema.groupMembers)
      .values([
        { groupId, personId: member },
        { groupId, personId: gone },
      ]);
  });
  afterAll(async () => {
    await database().delete(schema.groupMembers).where(inArray(schema.groupMembers.personId, ids));
    await database()
      .delete(schema.groups)
      .where(inArray(schema.groups.id, [groupId]));
    await database().delete(schema.accessGrants).where(inArray(schema.accessGrants.personId, ids));
    await database().delete(schema.people).where(inArray(schema.people.id, ids));
    // The rows the change signal wrote for them, so a run leaves nothing behind in a shared database.
    await database().delete(schema.personChanges).where(inArray(schema.personChanges.personId, ids));
  });
  test('every enabled person with a grant, as their session would be, with their groups; a disabled one is not there', async () => {
    const mine = (await directoryPeople()).filter(p => ids.includes(p.id));
    expect(mine.map(p => p.id).sort()).toEqual([`reach-leader-${run}`, `reach-manager-${run}`, `reach-member-${run}`]);
    const leader = mine.find(p => p.id === `reach-leader-${run}`)!;
    expect(leader).toMatchObject({ role: 'manager', unitId: other });
    expect(leader.leads?.map(u => u.unitId).sort()).toEqual([other, unit].sort());
    expect(mine.find(p => p.id === `reach-member-${run}`)!.groups).toEqual([group]);
  });
  test('the count over them takes the unit one leads and a group, and never the disabled person', async () => {
    const reach = registryReach(registry(), directoryPeople);
    const asked = [{ kind: 'action', capability: 'incidents.report' }] as const;
    expect(await reach.count({ mode: 'selected', units: [unit] }, asked)).toEqual({ of: 2, counts: [2] });
    expect(await reach.count({ mode: 'selected', groups: [group] }, asked)).toEqual({ of: 1, counts: [1] });
  });
});
