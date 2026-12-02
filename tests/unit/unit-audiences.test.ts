import { SCIM_EMPLOYMENT_SCHEMA, type ConnectorAudience } from '@clew/contracts';
import { describe, expect, test } from 'bun:test';
import { Registry } from '../registry';
import {
  actorOf,
  inAudience,
  unitsOf,
  UNKNOWN,
  type Actor,
  type AudiencedActor,
  type Connector,
} from '../../packages/connectors/src/index';
import { choicesFor } from '../../apps/server/src/assistant/domain';
import type { ModelRecord } from '../../apps/server/src/assistant/ports';
import type { FollowBinding } from '../../apps/server/src/modules/jobs/contracts';
import { applies } from '../../apps/server/src/modules/jobs/domain';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { scimUsecases } from '../../apps/server/src/modules/people/usecases';
import { personFields } from '../../apps/server/src/person-context';
import { scimRoutes } from '../../apps/server/src/routes/scim';

/**
 * Who an audience by unit reaches (D160): everyone who belongs to the unit or leads it, whichever unit they act as.
 * The rule is `inAudience`, so a connector, a model and a job binding all follow it, and so does the person a directory
 * pushed with two employments, whichever of them it marks as the main one (D159).
 */
const SCHOOL = { unitId: 'u-skola', unitLabel: 'Skolan' },
  AFTER = { unitId: 'u-fritids', unitLabel: 'Fritids' },
  OFFICE = { unitId: 'u-kansli', unitLabel: 'Kansliet' };
const person = (id: string, values: Partial<Actor>): Actor => ({
  id,
  name: id,
  ...SCHOOL,
  role: 'employee',
  ...values,
});
/** Fritids is the one unit they have. */
const onIt = person('onit', AFTER);
/** The main employment at the school and a second one on Fritids: they act as the school. */
const second = person('second', {
  assignments: [
    { ...AFTER, role: 'employee' },
    { ...SCHOOL, role: 'employee' },
  ],
});
/** Employed at the office, where they lead nothing, and the manager of Fritids. */
const leadsIt = person('leadsit', {
  ...OFFICE,
  role: 'manager',
  assignments: [
    { ...AFTER, role: 'manager' },
    { ...OFFICE, role: 'employee' },
  ],
});
/** On the school alone. */
const outside = person('outside', {});
/** A manager because people report to them, on the school alone: no tie to Fritids. */
const reportedTo = person('reportedto', { role: 'manager', assignments: [{ ...SCHOOL, role: 'employee' }] });
const forAfter: ConnectorAudience = { mode: 'selected', units: [AFTER.unitId] };

describe('an audience that names a unit (D160)', () => {
  test('reaches everyone who belongs to the unit or leads it, whichever unit they act as, and nobody else', () => {
    expect([onIt, second, leadsIt, outside, reportedTo].map(actor => [actor.id, inAudience(forAfter, actor)])).toEqual([
      ['onit', true],
      ['second', true],
      ['leadsit', true],
      ['outside', false],
      ['reportedto', false],
    ]);
    // Any unit of the audience against any unit of the person.
    const either: ConnectorAudience = { mode: 'selected', units: ['u-annan', OFFICE.unitId] };
    expect([onIt, second, leadsIt, outside].map(actor => inAudience(either, actor))).toEqual([
      false,
      false,
      true,
      false,
    ]);
    // The unit acted as counts as before, for a person with one unit and for one with several.
    const forSchool: ConnectorAudience = { mode: 'selected', units: [SCHOOL.unitId] };
    expect([onIt, second, leadsIt, outside, reportedTo].map(actor => inAudience(forSchool, actor))).toEqual([
      false,
      true,
      false,
      true,
      true,
    ]);
  });
  test('a person is on each of their units once, and an actor that says only what it leads is on those too', () => {
    expect(unitsOf(onIt)).toEqual([AFTER.unitId]);
    expect(unitsOf(second).sort()).toEqual([AFTER.unitId, SCHOOL.unitId]);
    expect(unitsOf(leadsIt).sort()).toEqual([AFTER.unitId, OFFICE.unitId]);
    // The published actor of a manager says `leads`; without the assignments it is still on what it leads.
    const told = person('told', { ...OFFICE, role: 'manager', leads: [AFTER] });
    expect(unitsOf(told).sort()).toEqual([AFTER.unitId, OFFICE.unitId]);
    expect(inAudience(forAfter, told)).toBe(true);
    // The units a person follows up (D117) are not units they are on.
    expect(inAudience(forAfter, person('follows', { units: [AFTER] }))).toBe(false);
  });
  test('the other parts of an audience are as before: a role is the person’s, a list without units names nobody', () => {
    const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
    expect([onIt, second, leadsIt, outside, reportedTo].map(actor => inAudience(managers, actor))).toEqual([
      false,
      false,
      true,
      false,
      true,
    ]);
    for (const nobody of [{ mode: 'selected' }, { mode: 'selected', units: [] }] as ConnectorAudience[])
      expect([onIt, second, leadsIt].some(actor => inAudience(nobody, actor))).toBe(false);
    expect([onIt, outside].every(actor => inAudience({ mode: 'all' }, actor))).toBe(true);
    const group: ConnectorAudience = { mode: 'selected', units: ['u-annan'], groups: ['g-1'] };
    expect(inAudience(group, { ...outside, groups: ['g-1'] })).toBe(true);
    expect(inAudience(group, { ...second, groups: ['g-2'] })).toBe(false);
  });
});

/** A connector for the people of Fritids: one read for everyone in the audience and one for its managers. */
function afterSchool(heard: Actor[]): Connector {
  const schema = { type: 'object' } as never;
  const read = { kind: 'read' as const, description: 'd', input: schema, output: schema, model: true };
  return {
    id: 'after',
    kind: 'core',
    source: 'Fritidssystemet',
    areas: [],
    capabilities: [
      {
        ...read,
        name: 'after.groups',
        title: 'Grupper',
        scope: {},
        run: async actor => {
          heard.push(actor);
          return { rows: [] };
        },
      },
      { ...read, name: 'after.staffing', title: 'Bemanning', scope: { roles: ['manager'] }, run: async () => ({}) },
    ],
  };
}

describe('a connector whose audience names a unit', () => {
  test('is there for the people on the unit and reads like an unknown capability to everyone else (D23)', async () => {
    const heard: Actor[] = [];
    const r = new Registry().register(afterSchool(heard));
    r.govern('after', {
      state: 'enabled',
      audience: forAfter,
      scanEnabled: true,
      toolsEnabled: true,
      capabilities: {},
    });
    for (const inside of [onIt, second, leadsIt]) {
      expect([inside.id, r.visible(inside, 'after')]).toEqual([inside.id, true]);
      expect(r.listFor(inside).map(c => c.id)).toContain('after');
      expect(r.tools(inside).map(t => t.name)).toContain('after.groups');
      expect(await r.run(inside, 'after.groups', {})).toEqual({ rows: [] });
    }
    for (const stranger of [outside, reportedTo]) {
      expect([stranger.id, r.visible(stranger, 'after')]).toEqual([stranger.id, false]);
      expect(r.listFor(stranger).map(c => c.id)).not.toContain('after');
      expect(r.tools(stranger).some(t => t.name.startsWith('after.'))).toBe(false);
      await expect(r.run(stranger, 'after.groups', {})).rejects.toThrow(UNKNOWN);
      await expect(r.run(stranger, 'after.staffing', {})).rejects.toThrow(UNKNOWN);
    }
    // The connector is told who asks as before: the unit they act as, with what they lead and their units beside it.
    // The audience opened the door; `unitId` is still the unit of the main employment, not the unit of the audience.
    expect(heard.map(a => actorOf(a))).toEqual([onIt, second, { ...leadsIt, leads: [AFTER] }]);
    expect(heard.map(a => a.unitId)).toEqual([AFTER.unitId, SCHOOL.unitId, OFFICE.unitId]);
  });
  test("the audience opens the connector and no more: a capability's own scope is still asked on top", async () => {
    const r = new Registry().register(afterSchool([]));
    r.govern('after', {
      state: 'enabled',
      audience: forAfter,
      scanEnabled: true,
      toolsEnabled: true,
      capabilities: {},
    });
    await expect(r.run(second, 'after.staffing', {})).rejects.toThrow(/behörighet/);
    expect(r.tools(second).map(t => t.name)).not.toContain('after.staffing');
    expect(await r.run(leadsIt, 'after.staffing', {})).toEqual({});
  });
});

describe('a model and a job binding whose audience names a unit', () => {
  const T0 = '2026-12-02T08:00:00.000Z';
  test('a model for a unit is a choice for everyone on the unit', () => {
    const row = (id: string, audience: ConnectorAudience, isDefault = false): ModelRecord => ({
      id,
      providerId: 'p',
      model: id,
      title: id,
      description: '',
      state: 'enabled',
      audience,
      isDefault,
      tools: true,
      reasoning: 'provider-default',
      createdBy: 'x',
      updatedBy: 'x',
      createdAt: T0,
      updatedAt: T0,
      version: 1,
    });
    const models = [row('alla', { mode: 'all' }, true), row('fritids', forAfter)];
    const choices = (actor: AudiencedActor) => choicesFor(models, new Set(['p']), actor).map(m => m.id);
    for (const inside of [onIt, second, leadsIt]) expect(choices(inside)).toEqual(['alla', 'fritids']);
    for (const stranger of [outside, reportedTo]) expect(choices(stranger)).toEqual(['alla']);
  });
  test('a binding for a unit is there for everyone on the unit, inside its connector’s audience', () => {
    const binding: FollowBinding = {
      id: 'b1',
      kind: 'hr:absence',
      capability: 'payroll.followAbsence',
      audience: forAfter,
      enabled: true,
      createdAt: T0,
      updatedAt: T0,
    };
    expect([onIt, second, leadsIt, outside, reportedTo].map(actor => applies(binding, actor, () => true))).toEqual([
      true,
      true,
      true,
      false,
      false,
    ]);
    expect(applies(binding, second, () => false)).toBe(false);
  });
});

describe('from the directory to the audience', () => {
  const USER = 'urn:ietf:params:scim:schemas:core:2.0:User',
    GROUP = 'urn:ietf:params:scim:schemas:core:2.0:Group',
    urn = SCIM_EMPLOYMENT_SCHEMA;
  function directory() {
    const store = memoryProvisionStore();
    let seq = 0,
      tick = 0;
    const scim = scimUsecases({
      store,
      clock: () => new Date(Date.UTC(2026, 11, 2, 6, 0, tick++)),
      ids: () => 'id-' + ++seq,
      digest: token => 'digest:' + token,
    });
    store.state.provisioners.set('digest:tok', { id: 'mk', organisationId: 'org', label: 'Metakatalogen' });
    const hono = scimRoutes(scim, () => undefined);
    const json = async (method: string, path: string, body: unknown) => {
      const response = await hono.request('https://clew.test' + path, {
        method,
        headers: { authorization: 'Bearer tok', 'content-type': 'application/scim+json' },
        body: JSON.stringify(body),
      });
      return { status: response.status, body: await response.json() };
    };
    const user = (n: number, employments: unknown[]) => ({
      schemas: [USER],
      externalId: 'e-' + n,
      userName: 'user' + n,
      displayName: 'User ' + n,
      emails: [{ value: `user${n}@x.se`, type: 'work', primary: true }],
      active: true,
      [urn]: { employments },
    });
    const group = (externalId: string, displayName: string, members: string[] = []) =>
      json('POST', '/Groups', {
        schemas: [GROUP],
        externalId,
        displayName,
        members: members.map(value => ({ value })),
      });
    /** The person as a session and as background work hold them: built from the stored grant, as `authenticate` does. */
    const context = (id: string) => {
      const held = store.state.users.get(id)!,
        grant = store.state.grants.get(id)!;
      return personFields({ person: held, grant: { personId: id, ...grant } } as never, [], 'v1');
    };
    return { store, json, user, group, context };
  }
  const audience = (unitId: string): ConnectorAudience => ({ mode: 'selected', units: [unitId] });

  test('a person with two employments is in the audience of both units, and moving the main mark takes neither away', async () => {
    const { store, json, user, group, context } = directory();
    await group('unit:school', 'Skolan');
    await group('unit:after', 'Fritids');
    await group('unit:office', 'Kansliet');
    const teacher = { unitId: 'school', title: 'Lärare', externalId: 'job-1' },
      leader = { unitId: 'after', title: 'Fritidsledare', externalId: 'job-2' };
    const created = await json('POST', '/Users', user(1, [{ ...teacher, primary: true }, leader]));
    const id = created.body.id as string,
      reach = () => ['school', 'after', 'office'].map(unit => inAudience(audience(unit), context(id)));
    expect(context(id)).toMatchObject({ unitId: 'school', role: 'employee' });
    expect(reach()).toEqual([true, true, false]);
    // The directory marks the other employment as the main one (D159): the unit acted as moves, the audiences do not.
    const count = store.state.audit.length;
    await json('PUT', '/Users/' + id, user(1, [teacher, { ...leader, primary: true }]));
    expect(context(id)).toMatchObject({ unitId: 'after', role: 'employee' });
    expect(reach()).toEqual([true, true, false]);
    expect(store.state.audit.slice(count)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id, details: { changed: ['employments'] } },
      { action: 'grant.derived', subject: 'person:' + id, details: { unitId: 'after', assignments: 2 } },
    ]);
    // The employment at the school ends: the grant is derived in the same write, and the school's audience is left.
    const before = store.state.audit.length;
    await json('PUT', '/Users/' + id, user(1, [{ ...leader, primary: true }]));
    expect(reach()).toEqual([false, true, false]);
    expect(store.state.audit.slice(before)).toMatchObject([
      { action: 'scim.user.replaced', subject: 'person:' + id },
      { action: 'grant.derived', subject: 'person:' + id, details: { unitId: 'after', assignments: 1 } },
    ]);
  });
  test('the manager of a unit who is employed on another is in the audience of both, until they no longer lead it', async () => {
    const { store, json, user, group, context } = directory();
    await group('unit:after', 'Fritids');
    await group('unit:office', 'Kansliet');
    const created = await json('POST', '/Users', user(2, [{ unitId: 'office', title: 'Verksamhetschef' }]));
    const id = created.body.id as string,
      reach = () => ['after', 'office'].map(unit => inAudience(audience(unit), context(id)));
    expect(reach()).toEqual([false, true]);
    const managers = await group('unit-manager:after', 'Chefer · Fritids', [id]);
    expect(context(id)).toMatchObject({ unitId: 'office', role: 'manager' });
    expect(reach()).toEqual([true, true]);
    const count = store.state.audit.length;
    await json('PATCH', '/Groups/' + managers.body.id, {
      schemas: ['urn:ietf:params:scim:api:messages:2.0:PatchOp'],
      Operations: [{ op: 'remove', path: 'members' }],
    });
    expect(context(id)).toMatchObject({ unitId: 'office', role: 'employee' });
    expect(reach()).toEqual([false, true]);
    expect(store.state.audit.slice(count).map(a => a.action)).toContain('grant.derived');
  });
});
