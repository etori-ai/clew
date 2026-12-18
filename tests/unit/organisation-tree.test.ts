import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, Capability, ManagerGap, OrganisationPerson } from '@clew/contracts';
import { ForbiddenError, InputError } from '../../apps/server/src/context';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { SCIM, ScimError } from '../../apps/server/src/modules/people/contracts';
import {
  applyGroupPatch,
  organisationOf,
  reportingOf,
  resourceTypes,
  schemaDocuments,
} from '../../apps/server/src/modules/people/domain';
import {
  companyUsecases,
  organisationUsecases,
  scimUsecases,
  staffUsecases,
} from '../../apps/server/src/modules/people/usecases';
import { refusingNul } from '../refusing-nul';
import { hold } from '../held-units';

/**
 * The organisation tree (D99) on the memory adapter: a `unit:` group carries the unit above it, the server refuses
 * what would break the tree, and an administrator reads what a push left. A manager's reports are the people whose
 * employments name them, wherever the tree puts either of them (D147), and the administrator's page says who reports to
 * nobody.
 */
const BASE = 'https://clew.test/scim/v2';
const ORG = 'sundsvall';
function harness() {
  const store = memoryProvisionStore();
  let tick = 0,
    seq = 0;
  const scim = scimUsecases({
    store,
    clock: () => new Date(Date.UTC(2026, 10, 10, 6, 0, tick++)),
    ids: () => 'id-' + ++seq,
    digest: token => 'digest:' + token,
  });
  const p = { id: 'metakatalogen', organisationId: ORG, label: 'Metakatalogen' };
  const ids = new Map<string, string>();
  /** A person by a short name; the SCIM id is remembered under it. */
  const person = async (name: string, active = true) => {
    const user = await scim.createUser(
      p,
      {
        externalId: 'mk-' + name,
        userName: name,
        displayName: name[0]!.toUpperCase() + name.slice(1),
        emails: [{ value: name + '@sundsvall.test', type: 'work' }],
        active,
      },
      BASE,
    );
    ids.set(name, user.id);
    return user.id;
  };
  const id = (name: string) => ids.get(name)!;
  const groups = new Map<string, string>();
  /** A unit group, placed under `parent` when one is given, with the people named as members. */
  const unit = async (unitId: string, label: string, parent: string | null, members: string[] = []) => {
    const made = await scim.createGroup(
      p,
      {
        externalId: 'unit:' + unitId,
        displayName: label,
        members: members.map(m => ({ value: id(m) })),
        ...(parent ? { [SCIM.unit]: { parent: 'unit:' + parent } } : {}),
      },
      BASE,
    );
    groups.set(unitId, made.id);
    return made;
  };
  const managers = (unitId: string, members: string[]) =>
    scim.createGroup(
      p,
      {
        externalId: 'unit-manager:' + unitId,
        displayName: 'Chefer · ' + unitId,
        members: members.map(m => ({ value: id(m) })),
      },
      BASE,
    );
  /**
   * The directory sends the person's employments, the whole list in its order (D114): each on a unit, naming a manager
   * (D147) or none.
   */
  const employments = (name: string, jobs: ReadonlyArray<readonly [unitId: string, manager?: string]>) =>
    scim.patchUser(
      p,
      id(name),
      {
        schemas: [SCIM.patch],
        Operations: [
          {
            op: 'replace',
            path: SCIM.employment + ':employments',
            value: jobs.map(([unitId, manager]) => ({ unitId, ...(manager ? { managerId: id(manager) } : {}) })),
          },
        ],
      },
      BASE,
    );
  /**
   * The person's employments on one unit, one for each manager named (D147), which is how a directory says two
   * managers.
   */
  const employ = (name: string, unitId: string, ...managerNames: string[]) =>
    employments(
      name,
      managerNames.map(manager => [unitId, manager] as const),
    );
  const persona = (name: string, capabilities: Capability[] = [], organisationId = ORG): AuthenticatedContext => ({
    id: id(name) ?? name,
    name,
    unitId: 'unit',
    unitLabel: 'Unit',
    role: 'manager',
    organisationId,
    principal: { id: 'person:' + name, kind: 'person' },
    capabilities,
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2026-11-10T18:00:00.000Z',
    authorize: async () => ({ version: 'v1' }),
  });
  const refusal = async (attempt: Promise<unknown>) => {
    const error = await attempt.then(
      () => undefined,
      e => e,
    );
    expect(error).toBeInstanceOf(ScimError);
    return error as ScimError;
  };
  return { store, scim, p, person, id, unit, managers, employ, employments, groups, persona, refusal };
}

/** A manager of `ORG` signed in, by person id. */
const harnessPersona = (personId: string): AuthenticatedContext => ({
  id: personId,
  name: personId,
  unitId: 'unit',
  unitLabel: 'Unit',
  role: 'manager',
  organisationId: ORG,
  principal: { id: 'person:' + personId, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2026-11-10T18:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
/**
 * A person of a unit as Administration › Organisation lists them (D147), cut down to the line: the managers their
 * employments name, by name, and why they report to nobody. `gap` is absent where the page leaves it out.
 */
const lineOf = (q: OrganisationPerson): { name: string; managers: string[]; circle?: string[]; gap?: ManagerGap } => ({
  name: q.name,
  managers: q.managers.map(m => m.name),
  ...(q.circle ? { circle: q.circle.map(m => m.name) } : {}),
  ...(q.gap ? { gap: q.gap } : {}),
});
describe('the organisation tree over SCIM (D99)', () => {
  test('a tree is pushed from the root down, a node nobody is placed on included, and a unit answers the unit above it', async () => {
    const { scim, p, unit, person, store } = harness();
    await person('anna');
    const root = await unit('ksk', 'Kommunstyrelsekontoret', null);
    expect(root.schemas).toEqual([SCIM.group]);
    expect(SCIM.unit in root).toBe(false);
    const mid = await unit('ksk-avd', 'KSK Avdelningar', 'ksk'),
      leaf = await unit('ksk-it', 'Digitalisering och IT', 'ksk-avd', ['anna']);
    expect(leaf.schemas).toEqual([SCIM.group, SCIM.unit]);
    expect(leaf[SCIM.unit]).toEqual({ parent: 'unit:ksk-avd' });
    expect((await scim.getGroup(p, mid.id, BASE))[SCIM.unit]).toEqual({ parent: 'unit:ksk' });
    // The empty nodes are nodes: the tree is the groups, not the people.
    await store.transaction(async tx =>
      expect(await tx.unitTree(ORG)).toEqual([
        { id: 'ksk', label: 'Kommunstyrelsekontoret', parentId: null },
        { id: 'ksk-avd', label: 'KSK Avdelningar', parentId: 'ksk' },
        { id: 'ksk-it', label: 'Digitalisering och IT', parentId: 'ksk-avd' },
      ]),
    );
    expect(store.state.audit.find(a => a.subject === 'group:' + leaf.id)).toMatchObject({
      actor: 'provisioner:metakatalogen',
      action: 'scim.group.created',
      details: { externalId: 'unit:ksk-it', parent: 'ksk-avd', members: 1 },
    });
    expect(store.state.audit.find(a => a.subject === 'group:' + root.id)?.details).not.toHaveProperty('parent');
  });
  test("a manager of a unit nobody is placed on carries the unit group's name, and its new name when it is renamed (D101)", async () => {
    const { scim, p, unit, managers, person, id, store } = harness();
    await person('chef');
    await person('anna');
    // The unit first and empty, then its manager group: no unit row names it yet, and the head is no member of it.
    const forv = await unit('forv', 'Vård- och omsorgsförvaltningen', null);
    await unit('hemtjanst', 'Hemtjänst', 'forv', ['anna']);
    await managers('forv', ['chef']);
    expect(store.state.grants.get(id('chef'))).toEqual({
      unitId: 'forv',
      unitLabel: 'Vård- och omsorgsförvaltningen',
      role: 'manager',
      capabilities: [],
    });
    expect(store.state.units.get('forv')).toEqual({ organisationId: ORG, label: 'Vård- och omsorgsförvaltningen' });
    expect(store.state.audit.filter(a => a.subject === 'person:' + id('chef')).at(-1)).toMatchObject({
      actor: 'provisioner:metakatalogen',
      action: 'grant.derived',
      details: { unitId: 'forv', role: 'manager', assignments: 1 },
    });
    const staff = staffUsecases({ store });
    expect((await staff.overview(harnessPersona(id('chef')))).units.map(u => u.unitLabel)).toEqual([
      'Vård- och omsorgsförvaltningen',
    ]);
    await scim.patchGroup(
      p,
      forv.id,
      { schemas: [SCIM.patch], Operations: [{ op: 'replace', path: 'displayName', value: 'Omsorgsförvaltningen' }] },
      BASE,
    );
    expect(store.state.grants.get(id('chef'))?.unitLabel).toBe('Omsorgsförvaltningen');
    expect(store.state.audit.at(-1)).toMatchObject({ action: 'grant.derived', subject: 'person:' + id('chef') });
  });
  test('a unit belongs to the organisation that pushed it: another organisation names no manager of it and no unit for its managers, and Personal reads its own organisation (D101)', async () => {
    const { scim, unit, managers, employ, person, id, refusal, store } = harness();
    await person('anna');
    await person('karin');
    await unit('it', 'IT', null, ['anna']);
    await managers('it', ['karin']);
    await unit('hr', 'HR', null, ['anna']);
    await managers('ekonomi', ['karin']);
    const other = { id: 'other', organisationId: 'timra', label: 'Timrå' };
    const olle = await scim.createUser(
      other,
      { externalId: 'tm-olle', userName: 'olle', displayName: 'Olle', emails: [{ value: 'olle@timra.test' }] },
      BASE,
    );
    const audited = store.state.audit.length,
      stored = store.state.groups.size;
    // The unit's other key is free, and it is the same unit: neither is theirs to take.
    for (const externalId of ['unit-manager:hr', 'unit:ekonomi']) {
      const taken = await refusal(
        scim.createGroup(other, { externalId, displayName: 'Tagen', members: [{ value: olle.id }] }, BASE),
      );
      expect(taken).toMatchObject({ status: 400, scimType: 'invalidValue' });
      expect(taken.detail).toContain('is not a unit of this organisation (D101). The group was not stored.');
    }
    // Nor by giving a group of their own the key afterwards.
    const plain = await scim.createGroup(other, { externalId: 'ad:timra', displayName: 'Timrå', members: [] }, BASE);
    const rekeyed = await refusal(
      scim.patchGroup(
        other,
        plain.id,
        { schemas: [SCIM.patch], Operations: [{ op: 'replace', path: 'externalId', value: 'unit-manager:hr' }] },
        BASE,
      ),
    );
    expect(rekeyed.detail).toContain("The unit 'hr' is not a unit of this organisation (D101)");
    expect(store.state.groups.size).toBe(stored + 1);
    expect(store.state.audit.slice(audited).map(a => a.action)).toEqual(['scim.group.created']);
    expect(store.state.grants.get(olle.id)).toBeUndefined();
    // Anna's employment on the unit names Karin, and so does one of the other organisation's Olle, stored with his
    // assignment before the rules held (D147 refuses a manager of another organisation where it is written): the manager
    // is still shown their own organisation's people only.
    await employ('anna', 'it', 'karin');
    hold(store.state, olle.id, [{ unitId: 'it', role: 'employee' }]);
    store.state.users.set(olle.id, {
      ...store.state.users.get(olle.id)!,
      employments: [{ unitId: 'it', managerId: id('karin') }],
    });
    const staff = staffUsecases({ store });
    expect(
      (await staff.overview(harnessPersona(id('karin')))).units.find(u => u.unitId === 'it')?.people.map(q => q.name),
    ).toEqual(['Anna']);
  });
  test('a parent that does not exist, is written wrong, belongs to another organisation or stands on another kind of group is refused, and nothing is stored', async () => {
    const { scim, p, unit, refusal, store } = harness();
    const before = () => store.state.groups.size;
    const unknown = await refusal(unit('ksk-it', 'IT', 'ksk'));
    expect(unknown).toMatchObject({ status: 400, scimType: 'invalidValue' });
    expect(unknown.detail).toContain("'unit:ksk' is not a unit of this organisation");
    expect(unknown.detail).toContain('from the root down (D99)');
    for (const parent of ['ksk', 'Unit:ksk', 'unit:', 'unit: ksk', 'unit-manager:ksk']) {
      const wrong = await refusal(
        scim.createGroup(p, { externalId: 'unit:ksk-it', displayName: 'IT', [SCIM.unit]: { parent } }, BASE),
      );
      expect(wrong).toMatchObject({ status: 400, scimType: 'invalidValue' });
      expect(wrong.detail).toContain("'unit:<unitId>' (D99)");
    }
    // What is no text Clew can hold is refused as any stored attribute is, naming the parent (S10).
    for (const [parent, says] of [
      [7, 'needs a non-empty string of at most 512 characters.'],
      [{}, 'needs a non-empty string of at most 512 characters.'],
      ['', 'needs a non-empty string of at most 512 characters.'],
      ['unit:ksk\u0000', 'holds a NUL character, which cannot be stored.'],
      ['unit:\uD800', 'contains an invalid Unicode character.'],
    ] as const) {
      const wrong = await refusal(
        scim.createGroup(p, { externalId: 'unit:ksk-it', displayName: 'IT', [SCIM.unit]: { parent } }, BASE),
      );
      expect(wrong).toMatchObject({
        status: 400,
        scimType: 'invalidValue',
        detail: `Attribute '${SCIM.unit}:parent' ${says}`,
      });
    }
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    for (const externalId of ['unit-manager:ksk-it', 'capability:admin.users', 'ad:plain']) {
      const misplaced = await refusal(
        scim.createGroup(p, { externalId, displayName: 'Other', [SCIM.unit]: { parent: 'unit:ksk' } }, BASE),
      );
      expect(misplaced).toMatchObject({ status: 400, scimType: 'invalidValue' });
      expect(misplaced.detail).toContain("carried by a 'unit:' group only");
    }
    // A group without a key is no group a POST makes (S2), parent or not.
    expect(
      await refusal(scim.createGroup(p, { displayName: 'Other', [SCIM.unit]: { parent: 'unit:ksk' } }, BASE)),
    ).toMatchObject({ status: 400, scimType: 'invalidValue', detail: "Attribute 'externalId' is required." });
    expect((await refusal(unit('ksk-it', 'IT', 'ksk-it'))).detail).toContain('cannot be its own parent');
    // Another organisation's unit is no parent here, and the refusal does not say that it exists.
    const other = { id: 'other', organisationId: 'timra', label: 'Timrå' };
    const foreign = await refusal(
      scim.createGroup(
        other,
        { externalId: 'unit:timra-it', displayName: 'IT', [SCIM.unit]: { parent: 'unit:ksk' } },
        BASE,
      ),
    );
    expect(foreign.detail).toContain("'unit:ksk' is not a unit of this organisation");
    expect(before()).toBe(1);
    expect(store.state.audit.filter(a => a.action.startsWith('scim.group'))).toHaveLength(1);
  });
  test('a move is a change of parent: audited with the unit above before and after, and nobody is derived again', async () => {
    const { scim, p, unit, person, managers, groups, store } = harness();
    await person('anna');
    await person('bo');
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    await unit('bou', 'Barn och utbildning', null);
    await unit('skola', 'Bergsåkers skola', 'ksk', ['anna']);
    await managers('skola', ['bo']);
    const derived = () => store.state.audit.filter(a => a.action === 'grant.derived').length,
      was = derived(),
      rows = () => store.state.audit.filter(a => a.subject === 'group:' + groups.get('skola'));
    const put = (parent: string | null) =>
      scim.replaceGroup(
        p,
        groups.get('skola')!,
        {
          externalId: 'unit:skola',
          displayName: 'Bergsåkers skola',
          members: [{ value: store.state.users.keys().next().value! }],
          ...(parent ? { [SCIM.unit]: { parent } } : {}),
        },
        BASE,
      );
    const moved = await put('unit:bou');
    expect(moved[SCIM.unit]).toEqual({ parent: 'unit:bou' });
    expect(rows().at(-1)).toMatchObject({
      action: 'scim.group.replaced',
      details: { externalId: 'unit:skola', parent: { before: 'ksk', after: 'bou' }, added: 0, removed: 0 },
    });
    // The same push again writes nothing; a PUT without the extension makes the unit a root.
    await put('unit:bou');
    expect(rows()).toHaveLength(2);
    const root = await put(null);
    expect(root.schemas).toEqual([SCIM.group]);
    expect(rows().at(-1)?.details).toMatchObject({ parent: { before: 'bou', after: null } });
    expect(derived()).toBe(was);
    expect(store.state.grants.get(store.state.users.keys().next().value!)).toMatchObject({ unitId: 'skola' });
  });
  test('PATCH sets, replaces and removes the parent by its schema-qualified path and as the extension object', async () => {
    const { scim, p, unit, groups } = harness();
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    await unit('bou', 'Barn och utbildning', null);
    await unit('skola', 'Bergsåkers skola', null);
    const patch = async (Operations: Array<{ op: string; path?: string; value?: unknown }>) =>
      (await scim.patchGroup(p, groups.get('skola')!, { schemas: [SCIM.patch], Operations }, BASE))[SCIM.unit];
    expect(await patch([{ op: 'add', path: SCIM.unit + ':parent', value: 'unit:ksk' }])).toEqual({
      parent: 'unit:ksk',
    });
    expect(await patch([{ op: 'replace', value: { [SCIM.unit]: { parent: 'unit:bou' } } }])).toEqual({
      parent: 'unit:bou',
    });
    expect(await patch([{ op: 'replace', path: SCIM.unit, value: { parent: 'unit:ksk' } }])).toEqual({
      parent: 'unit:ksk',
    });
    await expect(patch([{ op: 'replace', path: 'parent', value: 'unit:ksk' }])).rejects.toMatchObject({
      status: 400,
      scimType: 'invalidPath',
    });
    // The same whatever the order of the keys: a bare parent beside the key that makes a plain group a unit is refused,
    // where it would otherwise leave a root behind an answer that says the place was stored.
    const plain = await scim.createGroup(
      p,
      { schemas: [SCIM.group], externalId: 'ad:lokal', displayName: 'Lokal' },
      BASE,
    );
    const onPlain = (operation: { op: string; path?: string; value?: unknown }) =>
      scim.patchGroup(p, plain.id, { schemas: [SCIM.patch], Operations: [operation] }, BASE);
    for (const value of [
      { parent: 'unit:ksk', externalId: 'unit:lokal' },
      { externalId: 'unit:lokal', parent: 'unit:ksk' },
    ])
      await expect(onPlain({ op: 'replace', value })).rejects.toMatchObject({ status: 400, scimType: 'invalidPath' });
    // On a group that is no unit it is an attribute Clew does not hold, accepted and ignored as any other.
    expect((await onPlain({ op: 'replace', path: 'parent', value: 'unit:ksk' })).externalId).toBe('ad:lokal');
    // A body is read the same way, with the bare parent before or after the extension.
    for (const body of [
      { externalId: 'unit:ny', displayName: 'Ny', [SCIM.unit]: { parent: 'unit:ksk' }, parent: 'unit:bou' },
      { externalId: 'unit:ny', displayName: 'Ny', parent: 'unit:bou', [SCIM.unit]: { parent: 'unit:ksk' } },
    ])
      await expect(scim.createGroup(p, { schemas: [SCIM.group, SCIM.unit], ...body }, BASE)).rejects.toMatchObject({
        status: 400,
        scimType: 'invalidPath',
      });
    // A patch of something else leaves the place alone; the URN is matched without regard to case.
    expect(await patch([{ op: 'replace', path: 'displayName', value: 'Skolan' }])).toEqual({ parent: 'unit:ksk' });
    expect(await patch([{ op: 'remove', path: SCIM.unit.toUpperCase() + ':parent' }])).toBeUndefined();
    const fields = { externalId: 'unit:skola', label: 'Skolan', parent: 'ksk', identifiers: [], members: [] };
    expect(applyGroupPatch(fields, [{ op: 'remove', path: SCIM.unit }]).parent).toBeNull();
    // `null` makes a unit a root, by the parent's path, the extension's and in a path-less value (Q1).
    for (const operation of [
      { op: 'replace', path: SCIM.unit + ':parent', value: null },
      { op: 'replace', path: SCIM.unit, value: null },
      { op: 'replace', path: SCIM.unit, value: { Parent: null } },
      { op: 'replace', value: { [SCIM.unit]: { parent: null } } },
      { op: 'add', value: { [SCIM.unit]: null } },
    ])
      expect(applyGroupPatch(fields, [operation]).parent).toBeNull();
    // An extension's object that names neither attribute says nothing, which an add or replace may not: it once made
    // the unit a root with a 200.
    for (const operation of [
      { op: 'replace', value: { [SCIM.unit]: {} } },
      { op: 'add', path: SCIM.unit, value: { other: 'x' } },
    ])
      expect(() => applyGroupPatch(fields, [operation])).toThrow("requires a value for 'parent' or 'identifiers'.");
    expect(() => applyGroupPatch(fields, [{ op: 'replace', path: SCIM.unit + ':parent', value: 'ksk' }])).toThrow(
      "'unit:<unitId>' (D99)",
    );
  });
  test('a move that would close a cycle is refused, directly and through the units between', async () => {
    const { scim, p, unit, groups, refusal } = harness();
    await unit('a', 'A', null);
    await unit('b', 'B', 'a');
    await unit('c', 'C', 'b');
    const move = (unitId: string, parent: string) =>
      scim.patchGroup(
        p,
        groups.get(unitId)!,
        {
          schemas: [SCIM.patch],
          Operations: [{ op: 'replace', path: SCIM.unit + ':parent', value: 'unit:' + parent }],
        },
        BASE,
      );
    for (const below of ['b', 'c']) {
      const cycle = await refusal(move('a', below));
      expect(cycle).toMatchObject({ status: 400, scimType: 'invalidValue' });
      expect(cycle.detail).toContain(`'unit:${below}' stands below the unit 'a' and would close a cycle (D99)`);
    }
    expect((await scim.getGroup(p, groups.get('a')!, BASE))[SCIM.unit]).toBeUndefined();
    // Sideways is no cycle.
    await unit('d', 'D', 'a');
    expect((await move('c', 'd'))[SCIM.unit]).toEqual({ parent: 'unit:d' });
  });
  test('a parent that a unit key written wrong names, stored before D96, ends the walk for a cycle where it ends the tree (D96)', async () => {
    const { store, scim, p, unit, groups, persona } = harness();
    await unit('a', 'A', null);
    await unit('b', 'B', null);
    // Stored before the server refused such a key and such a parent: a unit key with a space after the prefix, under
    // 'b', and 'a' under that row. The tree reads the row as no node, so 'a' is a root and nothing stands above it.
    store.state.groups.set('lone', {
      unitIdentifiers: [],
      id: 'lone',
      organisationId: ORG,
      parentUnitId: 'b',
      externalId: 'unit: lone',
      label: 'Stored before D96',
      createdAt: '2026-11-09T06:00:00.000Z',
      updatedAt: '2026-11-09T06:00:00.000Z',
    });
    store.state.groups.set(groups.get('a')!, { ...store.state.groups.get(groups.get('a')!)!, parentUnitId: ' lone' });
    const tree = async () =>
      (await organisationUsecases({ store }).overview(persona('admin', ['admin.users']))).units.map(u => [
        u.unitId,
        u.parentId,
      ]);
    expect(await tree()).toEqual([
      ['a', null],
      ['b', null],
    ]);
    // So 'b' goes under 'a' without closing a cycle through the row.
    const moved = await scim.patchGroup(
      p,
      groups.get('b')!,
      { schemas: [SCIM.patch], Operations: [{ op: 'replace', path: SCIM.unit + ':parent', value: 'unit:a' }] },
      BASE,
    );
    expect(moved[SCIM.unit]).toEqual({ parent: 'unit:a' });
    expect(await tree()).toEqual([
      ['a', null],
      ['b', 'a'],
    ]);
  });
  test('a unit with units below it is neither removed nor re-keyed: the tree is removed from the leaves up', async () => {
    const { scim, p, unit, groups, refusal, store } = harness();
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    await unit('it', 'IT', 'ksk');
    await unit('hr', 'HR', 'ksk');
    const kept = await refusal(scim.deleteGroup(p, groups.get('ksk')!));
    expect(kept.status).toBe(409);
    expect(kept.detail).toContain("still has 2 units below it ('unit:hr', 'unit:it')");
    expect(kept.detail).toContain('from the leaves up (D99). The group was not removed.');
    for (const externalId of ['unit:kommunstyrelsen', 'ad:ksk']) {
      const rekeyed = await refusal(
        scim.replaceGroup(p, groups.get('ksk')!, { externalId, displayName: 'Kommunstyrelsekontoret' }, BASE),
      );
      expect(rekeyed).toMatchObject({ status: 400, scimType: 'invalidValue' });
      expect(rekeyed.detail).toContain("The unit 'ksk' still has 2 units below it");
    }
    // A PATCH that takes the key away is refused the same way; a PUT that leaves it out keeps it, and the tree (S2).
    const unkeyed = await refusal(
      scim.patchGroup(
        p,
        groups.get('ksk')!,
        { schemas: [SCIM.patch], Operations: [{ op: 'remove', path: 'externalId' }] },
        BASE,
      ),
    );
    expect(unkeyed).toMatchObject({ status: 400, scimType: 'invalidValue' });
    expect(unkeyed.detail).toContain("The unit 'ksk' still has 2 units below it");
    for (const externalId of [undefined, null, ''])
      expect(
        (await scim.replaceGroup(p, groups.get('ksk')!, { externalId, displayName: 'Kommunstyrelsekontoret' }, BASE))
          .externalId,
      ).toBe('unit:ksk');
    expect((await scim.getGroup(p, groups.get('it')!, BASE))[SCIM.unit]).toEqual({ parent: 'unit:ksk' });
    expect(store.state.groups.get(groups.get('ksk')!)?.externalId).toBe('unit:ksk');
    await scim.deleteGroup(p, groups.get('it')!);
    expect((await refusal(scim.deleteGroup(p, groups.get('ksk')!))).detail).toContain(
      "still has a unit below it ('unit:hr')",
    );
    await scim.deleteGroup(p, groups.get('hr')!);
    await scim.deleteGroup(p, groups.get('ksk')!);
    expect(store.state.groups.size).toBe(0);
    // A unit that leaves the tree for a plain key gives up its place with it: the client named no parent, so none is
    // refused. A patch that names one for the plain key is refused where it stands.
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    await unit('it', 'IT', 'ksk');
    const rekey = (Operations: Array<{ op: string; path?: string; value?: unknown }>) =>
      scim.patchGroup(p, groups.get('it')!, { schemas: [SCIM.patch], Operations }, BASE);
    const named = await refusal(
      rekey([
        { op: 'replace', path: 'externalId', value: 'ad:it' },
        { op: 'replace', path: SCIM.unit + ':parent', value: 'unit:ksk' },
      ]),
    );
    expect(named.detail).toContain("carried by a 'unit:' group only");
    expect(store.state.groups.get(groups.get('it')!)?.parentUnitId).toBe('ksk');
    const plain = await rekey([{ op: 'replace', path: 'externalId', value: 'ad:it' }]);
    expect(plain.externalId).toBe('ad:it');
    expect(plain[SCIM.unit]).toBeUndefined();
    expect(store.state.groups.get(groups.get('it')!)?.parentUnitId).toBeNull();
    expect(store.state.audit.at(-1)).toMatchObject({
      action: 'scim.group.patched',
      details: { externalId: 'ad:it', parent: { before: 'ksk', after: null } },
    });
    // Another unit key is still a node, and keeps its place.
    await unit('hr', 'HR', 'ksk');
    const moved = await scim.patchGroup(
      p,
      groups.get('hr')!,
      { schemas: [SCIM.patch], Operations: [{ op: 'replace', path: 'externalId', value: 'unit:personal' }] },
      BASE,
    );
    expect(moved[SCIM.unit]).toEqual({ parent: 'unit:ksk' });
    const removed = await scim.patchGroup(
      p,
      groups.get('hr')!,
      { schemas: [SCIM.patch], Operations: [{ op: 'remove', path: 'externalId' }] },
      BASE,
    );
    expect(removed[SCIM.unit]).toBeUndefined();
  });
  test('attributes and excludedAttributes name the extension by its URN, whole or by its parent', async () => {
    const { scim, p, unit, groups } = harness();
    await unit('ksk', 'Kommunstyrelsekontoret', null);
    await unit('it', 'IT', 'ksk');
    const read = (projection: { attributes?: string; excludedAttributes?: string }) =>
      scim.getGroup(p, groups.get('it')!, BASE, projection);
    for (const attributes of [SCIM.unit, `externalId,${SCIM.unit}:parent`, SCIM.unit.toUpperCase() + ':parent']) {
      const got = await read({ attributes });
      expect(got[SCIM.unit]).toEqual({ parent: 'unit:ksk' });
      expect('displayName' in got).toBe(false);
    }
    const without = await read({ excludedAttributes: SCIM.unit });
    expect(SCIM.unit in without).toBe(false);
    expect(without.displayName).toBe('IT');
  });
  test('discovery names the extension on Group and describes its attributes', () => {
    expect(resourceTypes(BASE).find(r => r.id === 'Group')?.schemaExtensions).toEqual([
      { schema: SCIM.unit, required: false },
    ]);
    const schema = schemaDocuments(BASE).find(s => s.id === SCIM.unit);
    expect(schema?.attributes.map(a => a.name)).toEqual(['parent', 'identifiers']);
    expect(schema?.meta.location).toBe(`${BASE}/Schemas/${SCIM.unit}`);
  });
});

describe('a manager works with their direct reports (D147)', () => {
  /**
   * Kommunstyrelsekontoret (karin leads; stina is placed there)
   *   └ KSK Avdelningar (nobody leads; olle is placed there)
   *       ├ Digitalisering och IT (david leads; ida is placed there)
   *       │   └ Utveckling (ulla and uno lead; max and mia are placed there)
   *       └ HR (nobody leads; hanna is placed there)
   *           └ Lön (lars leads; lisa is placed there)
   *
   * Who reports to whom is said on the employments and read from nowhere else (D147). Everybody's employment is on the
   * unit they are placed on or lead, and names the nearest manager above them, which is the line D99 read from this
   * tree: max and mia have two employments each, since two people lead their unit.
   */
  async function organisation() {
    const h = harness();
    for (const name of ['karin', 'stina', 'olle', 'david', 'ida', 'ulla', 'uno', 'max', 'mia', 'hanna', 'lars', 'lisa'])
      await h.person(name);
    await h.unit('ksk', 'Kommunstyrelsekontoret', null, ['stina']);
    await h.unit('avd', 'KSK Avdelningar', 'ksk', ['olle']);
    await h.unit('it', 'Digitalisering och IT', 'avd', ['ida']);
    await h.unit('utv', 'Utveckling', 'it', ['max', 'mia']);
    await h.unit('hr', 'HR', 'avd', ['hanna']);
    await h.unit('lon', 'Lön', 'hr', ['lisa']);
    await h.managers('ksk', ['karin']);
    await h.managers('it', ['david']);
    await h.managers('utv', ['ulla', 'uno']);
    await h.managers('lon', ['lars']);
    const line: Array<[name: string, unitId: string, ...managers: string[]]> = [
      ['stina', 'ksk', 'karin'],
      ['olle', 'avd', 'karin'],
      ['david', 'it', 'karin'],
      ['ida', 'it', 'david'],
      ['ulla', 'utv', 'david'],
      ['uno', 'utv', 'david'],
      ['max', 'utv', 'ulla', 'uno'],
      ['mia', 'utv', 'ulla', 'uno'],
      ['hanna', 'hr', 'karin'],
      ['lars', 'lon', 'karin'],
      ['lisa', 'lon', 'lars'],
    ];
    for (const [name, unitId, ...managers] of line) await h.employ(name, unitId, ...managers);
    const staff = staffUsecases({ store: h.store });
    const reports = async (name: string) =>
      (await staff.overview(h.persona(name))).units.map(u => ({
        unit: u.unitLabel,
        people: u.people.map(q => [q.name, q.role, ...(q.below ?? []).map(b => b.unitLabel + ':' + b.role)].join(' ')),
      }));
    return { ...h, staff, reports };
  }
  /** Karin's list while the directory is as `organisation` pushed it. */
  const KARINS = [
    { unit: 'Digitalisering och IT', people: ['David manager'] },
    { unit: 'HR', people: ['Hanna employee'] },
    { unit: 'Kommunstyrelsekontoret', people: ['Stina employee'] },
    { unit: 'KSK Avdelningar', people: ['Olle employee'] },
    { unit: 'Lön', people: ['Lars manager'] },
  ];
  test('a manager high up sees those whose employments name them, each under the unit they are employed on, never the people those managers lead', async () => {
    const { reports } = await organisation();
    // Karin leads Kommunstyrelsekontoret alone. The other cards are units she does not lead, there because somebody
    // employed on them reports to her; D99 listed those four on her own unit's card, as reporting from below. David
    // and Lars lead the unit they are listed under, and Ida, Ulla, Uno and Lisa, who name them, are not hers.
    expect(await reports('karin')).toEqual(KARINS);
  });
  test('a deactivated manager is nobody’s manager, and those who name them are on no list until the directory names another: Administration › Organisation says meanwhile that they report to nobody', async () => {
    const h = await organisation();
    const admin = h.persona('karin', ['admin.users']),
      tree = organisationUsecases({ store: h.store });
    /** How many report to nobody in all, and on each unit that has somebody who does. */
    const unmanaged = async () => {
      const view = await tree.overview(admin);
      return {
        all: view.unmanaged,
        units: Object.fromEntries(view.units.filter(u => u.unmanaged).map(u => [u.unitId, u.unmanaged])),
      };
    };
    const linesOf = async (unitId: string) => (await tree.unit(admin, unitId)).people.map(lineOf);
    const fromElsewhere = async (unitId: string) => (await tree.unit(admin, unitId)).reports.map(q => q.name);
    // As pushed, nobody is counted as reporting to nobody: Karin, whom nobody is above and whose employments name
    // nobody, is at the top of the line, since others report to her. Ulla and Uno, employed on the unit they lead,
    // report to David from outside the unit he leads.
    expect(await unmanaged()).toEqual({ all: 0, units: {} });
    expect((await tree.overview(admin)).units.filter(u => u.top).map(u => [u.unitId, u.top])).toEqual([['ksk', 1]]);
    expect(await fromElsewhere('it')).toEqual(['Ulla', 'Uno']);
    // The directory deactivates David; his memberships stay, and so do the employments that name him.
    await h.scim.deleteUser(h.p, h.id('david'));
    // D99 passed the line through his unit and gave Karin Ida, Ulla and Uno. D147 reads nothing from the tree: her
    // list is who names her, David still among them and marked as deactivated.
    expect(await h.reports('karin')).toEqual(KARINS);
    const cardOf = async (unitId: string) =>
      (await h.staff.overview(h.persona('karin'))).units.find(u => u.unitId === unitId)!.people;
    expect((await cardOf('it')).map(q => [q.name, q.enabled])).toEqual([['David', false]]);
    // Meanwhile the three report to nobody: a guessed manager would be the wrong person with access.
    for (const name of ['ida', 'ulla', 'uno']) expect((await h.staff.reach(h.persona(name))).above).toEqual([]);
    // Administration › Organisation is where that shows (D147). Nobody leads IT, and no unit above lends it a line: D99
    // read IT's line as that of the nearest led unit above. The three are counted on the units they are placed on.
    // Ulla and Uno are counted though Max and Mia report to them: a deactivated manager is a gap, and only somebody
    // whose employments name nobody is at the top of a line, as Karin is.
    expect((await tree.overview(admin)).units.find(u => u.unitId === 'it')).toMatchObject({
      managers: [],
      placed: 1,
      line: 'none',
      unmanaged: 1,
    });
    expect(await unmanaged()).toEqual({ all: 3, units: { it: 1, utv: 2 } });
    // Each is said to name only somebody deactivated. David is listed as deactivated and given no reason of his own.
    expect(await linesOf('it')).toEqual([
      { name: 'David', managers: ['Karin'] },
      { name: 'Ida', managers: [], gap: 'inactive' },
    ]);
    expect(await linesOf('utv')).toEqual([
      { name: 'Max', managers: ['Ulla', 'Uno'] },
      { name: 'Mia', managers: ['Ulla', 'Uno'] },
      { name: 'Ulla', managers: [], gap: 'inactive' },
      { name: 'Uno', managers: [], gap: 'inactive' },
    ]);
    // And nobody reports to the leaders of IT from elsewhere, since nobody leads it.
    expect(await fromElsewhere('it')).toEqual([]);
    // The directory names Karin on Ida's employment, and Ida is hers, under the unit she is employed on.
    await h.employ('ida', 'it', 'karin');
    expect((await cardOf('it')).map(q => [q.name, q.enabled])).toEqual([
      ['David', false],
      ['Ida', true],
    ]);
    expect((await h.staff.reach(h.persona('ida'))).above).toEqual([h.id('karin')]);
    // Ida is no longer counted. Ulla and Uno, whom the directory has not come to yet, still are.
    expect(await unmanaged()).toEqual({ all: 2, units: { utv: 2 } });
    expect(await linesOf('it')).toEqual([
      { name: 'David', managers: ['Karin'] },
      { name: 'Ida', managers: ['Karin'] },
    ]);
  });
  test('a manager in the middle sees their own people and, under the unit below, its managers; a manager at the edge sees their reports and never the co-manager', async () => {
    const { reports } = await organisation();
    // David leads IT alone. Ulla and Uno are employed on Utveckling, which they lead, so that is the card they are on.
    expect(await reports('david')).toEqual([
      { unit: 'Digitalisering och IT', people: ['Ida employee'] },
      { unit: 'Utveckling', people: ['Ulla manager', 'Uno manager'] },
    ]);
    // D94 listed everyone assigned to the unit, a co-manager with their role. Uno's employment names David, so Uno is
    // not on Ulla's list nor Ulla on Uno's; Max and Mia name them both and are on each.
    for (const name of ['ulla', 'uno'])
      expect(await reports(name)).toEqual([{ unit: 'Utveckling', people: ['Max employee', 'Mia employee'] }]);
  });
  test('a manager who is also pushed as leading the units below, as a flat push did it, gains nobody by it: the cards are the same, and a report who leads another unit too carries it', async () => {
    const h = await organisation();
    const leaders = (unitId: string, names: string[]) =>
      h.scim.replaceGroup(
        h.p,
        [...h.store.state.groups.values()].find(g => g.externalId === 'unit-manager:' + unitId)!.id,
        {
          externalId: 'unit-manager:' + unitId,
          displayName: 'Chefer · ' + unitId,
          members: names.map(name => ({ value: h.id(name) })),
        },
        BASE,
      );
    // karin is also pushed as a manager of IT, beside david, and david as one of Utveckling, beside ulla and uno.
    await leaders('it', ['david', 'karin']);
    await leaders('utv', ['ulla', 'uno', 'david']);
    // Leading IT gives Karin nobody: Ida names David, and so do Ulla and Uno. David is on her list once, under the unit
    // of his employment, with the other unit he leads.
    expect(await h.reports('karin')).toEqual([
      { unit: 'Digitalisering och IT', people: ['David manager Utveckling:manager'] },
      ...KARINS.slice(1),
    ]);
    // Nor does leading Utveckling give David Max and Mia, who name Ulla and Uno.
    expect(await h.reports('david')).toEqual([
      { unit: 'Digitalisering och IT', people: ['Ida employee'] },
      { unit: 'Utveckling', people: ['Ulla manager', 'Uno manager'] },
    ]);
  });
  test('nothing is read from the place: someone on the reader’s unit is theirs once an employment says so, a unit the reader leads has its card with nobody on it, and someone with no unit to lead and no report is still refused', async () => {
    const h = harness();
    for (const name of ['hillevi', 'anna', 'petra']) await h.person(name);
    await h.unit('skola', 'Bergsåkers skola', null, ['anna']);
    await h.unit('ekonomi', 'Ekonomi', null, []);
    await h.managers('skola', ['hillevi']);
    await h.managers('ekonomi', ['petra']);
    const staff = staffUsecases({ store: h.store });
    // Anna is placed on the unit Hillevi leads, and no employment names Hillevi: the unit has its card, and nobody on it.
    expect((await staff.overview(h.persona('hillevi'))).units).toEqual([
      { unitId: 'skola', unitLabel: 'Bergsåkers skola', people: [] },
    ]);
    await h.employ('anna', 'skola', 'hillevi');
    expect((await staff.overview(h.persona('hillevi'))).units).toEqual([
      {
        unitId: 'skola',
        unitLabel: 'Bergsåkers skola',
        people: [
          {
            id: h.id('anna'),
            name: 'Anna',
            userName: 'anna',
            email: 'anna@sundsvall.test',
            role: 'employee',
            enabled: true,
          },
        ],
      },
    ]);
    expect((await staff.overview(h.persona('petra'))).units).toEqual([
      { unitId: 'ekonomi', unitLabel: 'Ekonomi', people: [] },
    ]);
    await expect(staff.overview(h.persona('anna'))).rejects.toBeInstanceOf(ForbiddenError);
  });
});

describe('Administration › Organisation (D99, D147)', () => {
  /**
   * Kommunstyrelsekontoret (karin leads; stina is placed there)
   *   └ KSK Avdelningar (nobody leads, nobody is placed there)
   *       └ Digitalisering och IT (david leads; ida and the deactivated gone are placed there)
   * Kultur och fritid (nobody leads; hanna is placed there)
   *   └ Arkivet (nobody leads, nobody is placed there)
   * okand (nils leads; no unit group was pushed for it)
   *
   * The tree says where people are placed (D99) and the employments say who they report to (D147): stina's names
   * karin, david's on IT names karin, and ida's names david. Karin, hanna, nils and gone have no employment, so they
   * name nobody.
   */
  async function organisation() {
    const h = harness();
    for (const name of ['karin', 'stina', 'david', 'ida', 'hanna', 'nils']) await h.person(name);
    await h.person('gone', false);
    await h.unit('ksk', 'Kommunstyrelsekontoret', null, ['stina']);
    await h.unit('avd', 'KSK Avdelningar', 'ksk');
    await h.unit('it', 'Digitalisering och IT', 'avd', ['ida', 'gone']);
    await h.unit('fritid', 'Kultur och fritid', null, ['hanna']);
    await h.unit('arkiv', 'Arkivet', 'fritid');
    await h.managers('ksk', ['karin']);
    await h.managers('it', ['david']);
    // A manager of a unit nobody pushed a unit group for.
    await h.managers('okand', ['nils']);
    await h.employ('stina', 'ksk', 'karin');
    await h.employ('david', 'it', 'karin');
    await h.employ('ida', 'it', 'david');
    return { ...h, organisation: organisationUsecases({ store: h.store }) };
  }
  test('reporting links the job’s unit to its manager’s home placement and merges repeated links', async () => {
    const h = await organisation();
    await h.employments('karin', [['ksk'], ['arkiv']]);
    await h.employments('ida', [
      ['it', 'karin'], // Same link as David's job.
      ['it', 'david'], // Both work on IT.
      ['fritid', 'david'], // Only this job links to IT.
      ['it', 'gone'], // Inactive manager.
      ['it', 'nils'], // Only leads a unit, with no placement of his own.
    ]);
    await h.employ('hanna', 'fritid', 'stina');
    await h.employ('stina', 'ksk', 'hanna'); // Reciprocal naming, excluded by D147.
    const { units } = await h.organisation.reporting(h.persona('karin', ['admin.users']));
    // Every unit someone is placed on is listed, and the cards name who leads it from the overview, so no people.
    expect(units).toEqual([
      { unitId: 'arkiv', managerUnitIds: [] },
      { unitId: 'fritid', managerUnitIds: ['it'] },
      { unitId: 'it', managerUnitIds: ['ksk'] },
      { unitId: 'ksk', managerUnitIds: [] },
    ]);
  });
  test('reporting keeps a manager placed on the job’s unit inside it, though their home placement is elsewhere', async () => {
    const h = await organisation();
    await h.employments('karin', [['ksk']]);
    // David's first employment is on Kultur och fritid, so that is his home placement; his second is on IT, where Ida
    // names him.
    await h.employments('david', [['fritid'], ['it', 'karin']]);
    await h.employ('hanna', 'fritid', 'david'); // Beside him on his home placement.
    await h.employ('stina', 'ksk', 'david'); // He is not placed on her unit, so his home placement is where it leads.
    const { units } = await h.organisation.reporting(h.persona('karin', ['admin.users']));
    // IT reports to Karin's unit through David's job there, and not to the unit of his first employment.
    expect(units).toEqual([
      { unitId: 'fritid', managerUnitIds: [] },
      { unitId: 'it', managerUnitIds: ['ksk'] },
      { unitId: 'ksk', managerUnitIds: ['fritid'] },
    ]);
  });
  test('the tree and the unit show employment titles in source order, with the core title as a fallback', async () => {
    const h = await organisation();
    await h.scim.patchUser(
      h.p,
      h.id('david'),
      {
        schemas: [SCIM.patch],
        Operations: [
          { op: 'replace', path: 'title', value: 'Katalogtitel' },
          {
            op: 'replace',
            path: SCIM.employment + ':employments',
            value: [
              { unitId: 'it', title: 'Enhetschef', managerId: h.id('karin') },
              { unitId: 'it', title: 'Gruppchef', managerId: h.id('karin') },
              { unitId: 'it', title: 'Enhetschef', managerId: h.id('karin') },
            ],
          },
        ],
      },
      BASE,
    );
    await h.scim.patchUser(
      h.p,
      h.id('ida'),
      { schemas: [SCIM.patch], Operations: [{ op: 'replace', path: 'title', value: 'Systemutvecklare' }] },
      BASE,
    );
    const admin = h.persona('ida', ['admin.users']);
    const { units } = await h.organisation.overview(admin);
    expect(units.find(unit => unit.unitId === 'it')?.managers).toEqual([
      { id: h.id('david'), name: 'David', title: 'Enhetschef, Gruppchef' },
    ]);
    const { people } = await h.organisation.unit(admin, 'it');
    expect(people.map(({ name, title }) => [name, title])).toEqual([
      ['David', 'Enhetschef, Gruppchef'],
      ['Gone', undefined],
      ['Ida', 'Systemutvecklare'],
    ]);
  });
  test('somebody with two employments is called, and reports, on each unit by the employment there', async () => {
    const h = await organisation();
    type Job = { unitId: string; title?: string; managerId?: string };
    const jobs = (name: string, title: string | null, list: Job[]) =>
      h.scim.patchUser(
        h.p,
        h.id(name),
        {
          schemas: [SCIM.patch],
          Operations: [
            ...(title ? [{ op: 'replace', path: 'title', value: title }] : []),
            { op: 'replace', path: SCIM.employment + ':employments', value: list },
          ],
        },
        BASE,
      );
    // Ida develops on IT under David and keeps the archive on Kultur och fritid under Hanna.
    await jobs('ida', 'Katalogtitel', [
      { unitId: 'it', title: 'Systemutvecklare', managerId: h.id('david') },
      { unitId: 'fritid', title: 'Arkivarie', managerId: h.id('hanna') },
    ]);
    // David leads IT, where he is employed, and Kultur och fritid, where he is not; his second employment is on KSK.
    await h.managers('fritid', ['david']);
    await jobs('david', null, [
      { unitId: 'it', title: 'Enhetschef', managerId: h.id('karin') },
      { unitId: 'ksk', title: 'Utredare', managerId: h.id('karin') },
    ]);
    // Stina's second employment has no title and names nobody: the directory's own title, and her manager all the same.
    await jobs('stina', 'Handläggare', [
      { unitId: 'ksk', title: 'Registrator', managerId: h.id('karin') },
      { unitId: 'fritid' },
    ]);
    const admin = h.persona('karin', ['admin.users']);
    const pick = (people: ReadonlyArray<{ name: string; title?: string; managers: ReadonlyArray<{ name: string }> }>) =>
      people.map(({ name, title, managers }) => [name, title, managers.map(m => m.name)]);
    const expected = {
      it: [
        ['David', 'Enhetschef', ['Karin']],
        ['Ida', 'Systemutvecklare', ['David']],
      ],
      fritid: [
        // No employment on the unit he leads: what he is called everywhere, and whom he reports to.
        ['David', 'Enhetschef, Utredare', ['Karin']],
        ['Hanna', undefined, []],
        ['Ida', 'Arkivarie', ['Hanna']],
        ['Stina', 'Handläggare', ['Karin']],
      ],
      ksk: [
        ['David', 'Utredare', ['Karin']],
        ['Karin', undefined, []],
        ['Stina', 'Registrator', ['Karin']],
      ],
    };
    for (const [unitId, people] of Object.entries(expected)) {
      // The administrator's read lists the deactivated too, who have no employment and are called nothing.
      const read = (await h.organisation.unit(admin, unitId)).people.filter(person => person.enabled);
      expect(pick(read)).toEqual(people);
      expect(pick((await h.organisation.directoryUnit(h.persona('ida'), unitId)).people)).toEqual(people);
      // Whom the employments on a unit name is the store's to tell the use case, and no reader's.
      for (const person of read) expect(person).not.toHaveProperty('managerIds');
    }
    // That somebody reports to nobody stays a fact of the person: Stina has a manager, on whichever unit she is read.
    const fritid = (await h.organisation.unit(admin, 'fritid')).people;
    expect(fritid.find(person => person.name === 'Stina')).not.toHaveProperty('gap');
    // A unit's card names its leader by the employment there, and by everything they are called where they have none.
    const { units } = await h.organisation.overview(admin);
    const leaders = (unitId: string) => units.find(unit => unit.unitId === unitId)?.managers;
    expect(leaders('it')).toEqual([{ id: h.id('david'), name: 'David', title: 'Enhetschef' }]);
    expect(leaders('fritid')).toEqual([
      {
        id: h.id('david'),
        name: 'David',
        title: 'Enhetschef, Utredare',
        home: { unitId: 'it', unitLabel: 'Digitalisering och IT' },
      },
    ]);
  });
  test('the tree with who leads each unit, how many are placed on it and below it, how many on it report to nobody, and what a push left wrong', async () => {
    const h = await organisation();
    const view = await h.organisation.overview(h.persona('karin', ['admin.users']));
    // Karin and Nils lead a unit and belong to none: they are not without a unit, having one to act as, and no unit's
    // count of people holds them (D149).
    expect(view.unplaced).toBe(0);
    expect(view.units.map(u => u.unitLabel)).toEqual([
      'Arkivet',
      'Digitalisering och IT',
      'Kommunstyrelsekontoret',
      'KSK Avdelningar',
      'Kultur och fritid',
      'okand',
    ]);
    const by = Object.fromEntries(view.units.map(u => [u.unitId, u]));
    expect(by.ksk).toEqual({
      unitId: 'ksk',
      unitLabel: 'Kommunstyrelsekontoret',
      parentId: null,
      managers: [{ id: h.id('karin'), name: 'Karin' }],
      // Stina. Karin leads the unit and the directory says of no unit that she belongs to it: who leads a unit and who
      // is of it are counted apart (D149).
      placed: 1,
      branch: 3,
      line: 'own',
      // Karin herself: nobody is above her, and no employment of hers names anybody. Stina names her, so she is at the
      // top of a reporting line and no gap in the directory.
      unmanaged: 0,
      top: 1,
      pushed: true,
    });
    // Nobody leads it and nobody is placed on it, yet it is a node; a deactivated person is counted nowhere. The unit
    // above is led, which says nothing of this one (D147): D99 read its line as the unit above's.
    expect(by.avd).toMatchObject({ parentId: 'ksk', managers: [], placed: 0, branch: 2, line: 'none', unmanaged: 0 });
    // David and Ida each name an active manager. Gone names nobody, and is deactivated, so is not counted for it.
    expect(by.it).toMatchObject({ parentId: 'avd', placed: 2, branch: 2, line: 'own', unmanaged: 0 });
    expect(by.fritid).toMatchObject({
      parentId: null,
      managers: [],
      placed: 1,
      branch: 1,
      line: 'none',
      unmanaged: 1,
    });
    expect(by.arkiv).toMatchObject({ parentId: 'fritid', placed: 0, branch: 0, line: 'none', unmanaged: 0 });
    expect(by.okand).toMatchObject({
      unitLabel: 'okand',
      parentId: null,
      // Nils leads it, and nobody belongs to it.
      placed: 0,
      line: 'own',
      unmanaged: 1,
      pushed: false,
    });
    // Hanna and Nils, whom nobody reports to. Karin is at the top and not among them.
    expect(view.unmanaged).toBe(2);
    expect(view.units.filter(u => u.top).map(u => u.unitId)).toEqual(['ksk']);
  });
  test('a person who is active and placed nowhere is counted as that alone, and the people of a unit are read on their own, each with the managers their employments name', async () => {
    const h = await organisation();
    await h.person('ny');
    const admin = h.persona('karin', ['admin.users']);
    // Ny names no manager either, and is not among those who report to nobody: that count is of people placed on a
    // unit, and what Ny lacks first is a place.
    expect(await h.organisation.overview(admin)).toMatchObject({ unplaced: 1, unmanaged: 2 });
    expect(await h.organisation.unit(admin, 'it')).toEqual({
      unitId: 'it',
      unitLabel: 'Digitalisering och IT',
      people: [
        {
          id: h.id('david'),
          name: 'David',
          userName: 'david',
          email: 'david@sundsvall.test',
          role: 'manager',
          enabled: true,
          managers: [{ id: h.id('karin'), name: 'Karin' }],
        },
        // Gone names no manager. That is said of nobody who is deactivated, so there is no `gap`.
        {
          id: h.id('gone'),
          name: 'Gone',
          userName: 'gone',
          email: 'gone@sundsvall.test',
          role: 'employee',
          enabled: false,
          managers: [],
        },
        {
          id: h.id('ida'),
          name: 'Ida',
          userName: 'ida',
          email: 'ida@sundsvall.test',
          role: 'employee',
          enabled: true,
          managers: [{ id: h.id('david'), name: 'David' }],
        },
      ],
      reports: [],
    });
    // Who reports to the unit's leader from elsewhere (D147): David, whose employment on IT names Karin, under the unit
    // he leads. D99 found him by walking down the tree through the unit nobody leads; now his employment says it, and
    // the people who name David are never Karin's. A unit nobody leads has no reports.
    const ksk = await h.organisation.unit(admin, 'ksk');
    expect(ksk.people.map(q => [q.name, q.role])).toEqual([
      ['Karin', 'manager'],
      ['Stina', 'employee'],
    ]);
    expect(ksk.reports).toEqual([
      {
        id: h.id('david'),
        name: 'David',
        userName: 'david',
        email: 'david@sundsvall.test',
        role: 'manager',
        enabled: true,
        below: [{ unitId: 'it', unitLabel: 'Digitalisering och IT', role: 'manager' }],
      },
    ]);
    expect((await h.organisation.unit(admin, 'avd')).reports).toEqual([]);
    expect((await h.organisation.unit(admin, 'avd')).people).toEqual([]);
    expect((await h.organisation.unit(admin, 'okand')).people.map(q => q.name)).toEqual(['Nils']);
  });
  test('the people of a unit each say whom they report to, by name, or why to nobody: no manager named, only a deactivated one, or one who names them back; a deactivated person is given no reason (D147)', async () => {
    const h = harness();
    // Ärla is made before Åke, so their ids and the code units of their names both put Ärla first: only Swedish order,
    // which a person's managers are listed in, puts Åke first.
    for (const name of ['rut', 'ärla', 'åke', 'anna', 'bo', 'cia', 'dan', 'eva', 'fia', 'slutat']) await h.person(name);
    await h.person('gone', false);
    await h.unit('skola', 'Bergsåkers skola', null, ['anna', 'bo', 'cia', 'dan', 'eva', 'fia', 'gone']);
    // The managers named are placed on another unit, or lead this one: where a manager stands is not asked.
    await h.unit('kansli', 'Kansliet', null, ['ärla', 'åke', 'slutat']);
    await h.managers('skola', ['rut']);
    await h.employ('anna', 'skola', 'rut');
    // Bo has an employment, and it names no manager.
    await h.employments('bo', [['skola']]);
    await h.employ('cia', 'skola', 'slutat');
    // Dan and Eva name each other, which no write refuses (D147 item 4).
    await h.employ('dan', 'skola', 'eva');
    await h.employ('eva', 'skola', 'dan');
    await h.employ('fia', 'skola', 'slutat', 'ärla', 'åke');
    // The directory deactivates one of the managers named; the employments that name them stay.
    await h.scim.deleteUser(h.p, h.id('slutat'));
    const admin = h.persona('rut', ['admin.users']),
      organisation = organisationUsecases({ store: h.store });
    const { people } = await organisation.unit(admin, 'skola');
    expect(people.map(lineOf)).toEqual([
      { name: 'Anna', managers: ['Rut'] },
      { name: 'Bo', managers: [], gap: 'none' },
      // The one manager Cia names is deactivated, and a deactivated manager is nobody's.
      { name: 'Cia', managers: [], gap: 'inactive' },
      // Each is shown whom the chain comes round with, apart from their managers, of whom they have none.
      { name: 'Dan', managers: [], circle: ['Eva'], gap: 'round' },
      { name: 'Eva', managers: [], circle: ['Dan'], gap: 'round' },
      // Two active managers beside the deactivated one, who is left out.
      { name: 'Fia', managers: ['Åke', 'Ärla'] },
      // Deactivated and naming no manager, which is said of nobody who is deactivated.
      { name: 'Gone', managers: [] },
      // Rut leads the unit and names nobody.
      { name: 'Rut', managers: [], gap: 'none' },
    ]);
    expect(people.find(q => q.name === 'Fia')?.managers).toEqual([
      { id: h.id('åke'), name: 'Åke' },
      { id: h.id('ärla'), name: 'Ärla' },
    ]);
    // Rut names nobody and Anna reports to her: she is at the top of a reporting line. Bo names nobody and nobody
    // reports to him, and a deactivated manager or a circle is a gap whoever reports to the person.
    expect(people.filter(q => q.top).map(q => q.name)).toEqual(['Rut']);
    // The tree counts the same people on the unit: Bo, Cia, Dan and Eva report to nobody, and Rut is at the top. Six
    // active people belong to it: Rut leads it and is of no unit, and is listed as its manager.
    const view = await organisation.overview(admin);
    expect(view.units.find(u => u.unitId === 'skola')).toMatchObject({ placed: 6, unmanaged: 4, top: 1 });
    expect(people.filter(q => q.elsewhere).map(q => q.name)).toEqual(['Rut']);
    // With Ärla and Åke on the other unit, whose employments name nobody: Fia reports to both, so they are at the top
    // of her line and not among the four.
    expect(view.unmanaged).toBe(4);
    expect(view.units.find(u => u.unitId === 'kansli')).toMatchObject({ unmanaged: 0, top: 2 });
    // A head is counted once, where they belong: with an employment on Kansliet, Rut is counted there and no longer on
    // the school she leads, whose own page still says it on her card.
    await h.employments('rut', [['kansli']]);
    const employed = await organisation.overview(admin);
    expect(employed.units.find(u => u.unitId === 'skola')).toMatchObject({ unmanaged: 4, top: 0 });
    expect(employed.units.find(u => u.unitId === 'kansli')).toMatchObject({ unmanaged: 0, top: 3 });
    expect((await organisation.unit(admin, 'skola')).people.filter(q => q.top).map(q => q.name)).toEqual(['Rut']);
  });
  test('who reports to the leaders of a unit from elsewhere is read from the employments that name them, each person once, under the units they lead or else the units of those employments, and never from the tree (D147)', async () => {
    /**
     * Förvaltningen (frida and felix lead; fia is placed there)
     *   ├ Bergsåkers skola (sven leads; sara is placed there)
     *   ├ Fritidshemmet (sven leads; nobody is placed there)
     *   ├ Köket (nobody leads; kim and kalle are placed there)
     *   ├ Matsalen (nobody leads; kajsa is placed there)
     *   └ Förrådet (nobody leads; folke is placed there)
     */
    const h = harness();
    for (const name of ['frida', 'felix', 'fia', 'sven', 'sara', 'kim', 'kalle', 'kajsa', 'folke'])
      await h.person(name);
    await h.unit('forv', 'Förvaltningen', null, ['fia']);
    await h.unit('skola', 'Bergsåkers skola', 'forv', ['sara']);
    await h.unit('fritids', 'Fritidshemmet', 'forv');
    await h.unit('kok', 'Köket', 'forv', ['kim', 'kalle']);
    await h.unit('matsal', 'Matsalen', 'forv', ['kajsa']);
    await h.unit('forrad', 'Förrådet', 'forv', ['folke']);
    await h.managers('forv', ['frida', 'felix']);
    await h.managers('skola', ['sven']);
    await h.managers('fritids', ['sven']);
    await h.employ('fia', 'forv', 'frida');
    await h.employ('sven', 'skola', 'frida');
    await h.employ('sara', 'skola', 'sven');
    // Kim has two employments that name Frida, on two units, the one on Matsalen first in the directory's order.
    await h.employments('kim', [
      ['matsal', 'frida'],
      ['kok', 'frida'],
    ]);
    // Kalle names both who lead Förvaltningen, an employment for each.
    await h.employ('kalle', 'kok', 'frida', 'felix');
    await h.employ('kajsa', 'matsal', 'kim');
    // Folke is on a unit below that nobody leads, and his employment names nobody.
    await h.employments('folke', [['forrad']]);
    const admin = h.persona('frida', ['admin.users']),
      organisation = organisationUsecases({ store: h.store });
    const listed = (name: string) => ({
      id: h.id(name),
      name: name[0]!.toUpperCase() + name.slice(1),
      userName: name,
      email: name + '@sundsvall.test',
      enabled: true,
    });
    const forv = await organisation.unit(admin, 'forv');
    // Fia names Frida and is placed on the unit itself: she is among its people, and so not among those from elsewhere.
    expect(forv.people.map(q => [q.name, q.managers.map(m => m.name)])).toEqual([
      ['Felix', []],
      ['Fia', ['Frida']],
      ['Frida', []],
    ]);
    // By name. Kalle once, though he names both leaders. Kim under the units of the two employments that name Frida, by
    // the units' names. Sven leads units, so he stands under those, by their names (their ids are the other way round),
    // as a manager. Not Sara, who names Sven; nor Kajsa, who names Kim; nor Folke, whom D99 listed here as placed on a
    // unit below that nobody leads: no employment of his names anybody, and the tree is not read.
    expect(forv.reports).toEqual([
      { ...listed('kalle'), role: 'employee', below: [{ unitId: 'kok', unitLabel: 'Köket', role: 'employee' }] },
      {
        ...listed('kim'),
        role: 'employee',
        below: [
          { unitId: 'kok', unitLabel: 'Köket', role: 'employee' },
          { unitId: 'matsal', unitLabel: 'Matsalen', role: 'employee' },
        ],
      },
      {
        ...listed('sven'),
        role: 'manager',
        below: [
          { unitId: 'skola', unitLabel: 'Bergsåkers skola', role: 'manager' },
          { unitId: 'fritids', unitLabel: 'Fritidshemmet', role: 'manager' },
        ],
      },
    ]);
    const fromElsewhere = async (unitId: string) => (await organisation.unit(admin, unitId)).reports.map(q => q.name);
    // Sara names Sven. On the unit she is placed on she is among its people; on the other unit Sven leads she is the
    // one who reports to its leader from elsewhere.
    expect(await fromElsewhere('skola')).toEqual([]);
    expect(await fromElsewhere('fritids')).toEqual(['Sara']);
    // A unit nobody leads has no reports. Kajsa's employment names Kim, who is placed on Köket and leads nothing: Kajsa
    // reports to Kim, and to no leader of the unit, since it has none.
    expect(await fromElsewhere('kok')).toEqual([]);
    expect(await fromElsewhere('forrad')).toEqual([]);
  });
  test('someone elsewhere who names two leaders of a unit, each on an employment on a unit of its own, is listed once under both units, whichever leader is read first (D147)', async () => {
    // The store hands over a unit's people by id, so the leader made first is read first: once each way.
    for (const leaders of [
      ['frida', 'felix'],
      ['felix', 'frida'],
    ] as const) {
      const h = harness();
      for (const name of [...leaders, 'kim']) await h.person(name);
      await h.unit('forv', 'Förvaltningen', null);
      await h.unit('kok', 'Köket', 'forv', ['kim']);
      await h.unit('matsal', 'Matsalen', 'forv');
      await h.managers('forv', ['frida', 'felix']);
      // Kim's employment on Köket names Frida and the one on Matsalen names Felix, Matsalen first in the directory.
      await h.employments('kim', [
        ['matsal', 'felix'],
        ['kok', 'frida'],
      ]);
      const forv = await organisationUsecases({ store: h.store }).unit(h.persona('frida', ['admin.users']), 'forv'),
        where = leaders[0] + ' made first';
      // One row for Kim, under both units by their names: the row of the leader read first alone would lose the unit
      // of the employment that names the other.
      expect([where, forv.reports]).toEqual([
        where,
        [
          {
            id: h.id('kim'),
            name: 'Kim',
            userName: 'kim',
            email: 'kim@sundsvall.test',
            enabled: true,
            role: 'employee',
            below: [
              { unitId: 'kok', unitLabel: 'Köket', role: 'employee' },
              { unitId: 'matsal', unitLabel: 'Matsalen', role: 'employee' },
            ],
          },
        ],
      ]);
    }
  });
  test('someone a leader of the unit names as their own manager is not among those who report to its leaders, though their employment names the leader back; where they also name a second leader, who does not name them, they are listed under the units of those employments alone (D147)', async () => {
    // Once with each leader read first, as above: what the second leader gives must not depend on the first.
    for (const leaders of [
      ['frida', 'felix'],
      ['felix', 'frida'],
    ] as const) {
      const h = harness();
      for (const name of [...leaders, 'bo']) await h.person(name);
      await h.unit('forv', 'Förvaltningen', null);
      await h.unit('lager', 'Lagret', null, ['bo']);
      await h.unit('depa', 'Depån', null);
      await h.managers('forv', ['frida', 'felix']);
      // Frida's employment names Bo and Bo's names Frida: the chain comes round, and neither is the other's report
      // (D147 item 7). Felix names nobody, and nobody names him yet.
      await h.employ('frida', 'forv', 'bo');
      await h.employ('bo', 'lager', 'frida');
      const admin = h.persona('frida', ['admin.users']),
        organisation = organisationUsecases({ store: h.store }),
        where = leaders[0] + ' made first';
      // Frida reports to nobody, and the page says with whom the chain comes round, apart from her managers.
      const leading: Array<ReturnType<typeof lineOf>> = [
        { name: 'Felix', managers: [], gap: 'none' },
        { name: 'Frida', managers: [], circle: ['Bo'], gap: 'round' },
      ];
      const round = await organisation.unit(admin, 'forv');
      expect([where, round.people.map(lineOf)]).toEqual([where, leading]);
      expect(round.people.find(q => q.name === 'Frida')?.circle).toEqual([{ id: h.id('bo'), name: 'Bo' }]);
      // Bo's employment names Frida, who leads the unit, and he is placed elsewhere. He is still not her report.
      expect([where, round.reports]).toEqual([where, []]);
      // The same from Bo's side, on the unit he is placed on.
      expect((await organisation.unit(admin, 'lager')).people.map(lineOf)).toEqual([
        { name: 'Bo', managers: [], circle: ['Frida'], gap: 'round' },
      ]);
      // Bo gets a second employment, on Depån, that names Felix. Felix does not name Bo, so Bo reports to him and is
      // listed for the unit Felix leads: under the unit of the employment that names Felix, and not under Lagret, where
      // the employment names Frida, whose report he is not.
      await h.employments('bo', [
        ['lager', 'frida'],
        ['depa', 'felix'],
      ]);
      const both = await organisation.unit(admin, 'forv');
      expect([where, both.reports]).toEqual([
        where,
        [
          {
            id: h.id('bo'),
            name: 'Bo',
            userName: 'bo',
            email: 'bo@sundsvall.test',
            enabled: true,
            role: 'employee',
            below: [{ unitId: 'depa', unitLabel: 'Depån', role: 'employee' }],
          },
        ],
      ]);
      // Frida's line is as it was. Bo has a manager now, and Frida is kept apart from him.
      expect([where, both.people.map(lineOf)]).toEqual([where, leading]);
      expect((await organisation.unit(admin, 'lager')).people.map(lineOf)).toEqual([
        { name: 'Bo', managers: ['Felix'], circle: ['Frida'] },
      ]);
    }
  });
  test('every reader of the organisation reads which units report into which and whom the people of a unit report to, without the administrator’s reasons and without a unit the directory did not push (D158)', async () => {
    const h = await organisation();
    const reader = h.persona('ida'),
      admin = h.persona('karin', ['admin.users']);
    // Karin is employed on the unit she leads, so those who name her report into it.
    await h.employments('karin', [['ksk']]);
    // With every placed-on unit pushed, the links are the ones the administrator reads.
    expect(await h.organisation.directoryReporting(reader)).toEqual({
      units: [
        { unitId: 'fritid', managerUnitIds: [] },
        { unitId: 'it', managerUnitIds: ['ksk'] },
        { unitId: 'ksk', managerUnitIds: [] },
      ],
    });
    expect(await h.organisation.reporting(admin)).toEqual(await h.organisation.directoryReporting(reader));
    // The people of a unit say whom they report to, as their own pages do (D155), and who is at the top of a line.
    // Nothing says why somebody reports to nobody, and nothing but the name and the title is told of anybody.
    const pick = (people: Awaited<ReturnType<typeof h.organisation.directoryUnit>>['people']) =>
      people.map(({ name, role, managers, top }) => ({ name, role, managers: managers.map(m => m.name), top }));
    expect(pick((await h.organisation.directoryUnit(reader, 'it')).people)).toEqual([
      { name: 'David', role: 'manager', managers: ['Karin'], top: undefined },
      { name: 'Ida', role: 'employee', managers: ['David'], top: undefined },
    ]);
    expect(pick((await h.organisation.directoryUnit(reader, 'ksk')).people)).toEqual([
      { name: 'Karin', role: 'manager', managers: [], top: true },
      { name: 'Stina', role: 'employee', managers: ['Karin'], top: undefined },
    ]);
    for (const unitId of ['it', 'ksk', 'fritid'])
      for (const person of (await h.organisation.directoryUnit(reader, unitId)).people)
        expect(
          Object.keys(person).filter(key => ['gap', 'circle', 'email', 'userName', 'enabled'].includes(key)),
        ).toEqual([]);
    // A placement on a unit no unit group was pushed for, as a row written before the directory refused one may
    // hold: Nils is on the unit he leads and names Karin, and Ida's second employment names him. The administrator
    // reads the unit and the link to it; another reader is told of neither.
    const nils = h.id('nils');
    h.store.state.assignments.set(nils, ['okand']);
    h.store.state.users.set(nils, {
      ...h.store.state.users.get(nils)!,
      employments: [{ unitId: 'okand', managerId: h.id('karin') }],
    });
    await h.employments('ida', [
      ['it', 'david'],
      ['it', 'nils'],
    ]);
    const all = (await h.organisation.reporting(admin)).units,
      told = (await h.organisation.directoryReporting(reader)).units;
    expect(all.find(unit => unit.unitId === 'okand')).toEqual({ unitId: 'okand', managerUnitIds: ['ksk'] });
    expect(all.find(unit => unit.unitId === 'it')).toEqual({ unitId: 'it', managerUnitIds: ['ksk', 'okand'] });
    expect(told.map(unit => unit.unitId)).toEqual(['fritid', 'it', 'ksk']);
    expect(told.find(unit => unit.unitId === 'it')).toEqual({ unitId: 'it', managerUnitIds: ['ksk'] });
    // A reader of another organisation is told of no unit of this one.
    expect(await h.organisation.directoryReporting(h.persona('ida', [], 'timra'))).toEqual({ units: [] });
    // The units every reader lists are the pushed ones, with who leads each and none of the administrator's counts.
    // Where a leader is employed is said by a pushed unit's name only: David leads Kultur och fritid from IT, and
    // Nils leads it from the unit nobody pushed, which the administrator reads and no other reader is told.
    await h.managers('fritid', ['david', 'nils']);
    h.store.state.assignments.set(nils, ['okand']);
    h.store.state.grants.set(nils, { ...h.store.state.grants.get(nils)!, unitId: 'okand', unitLabel: 'okand' });
    const homes = (units: Array<{ unitId: string; managers: Array<{ name: string; home?: { unitId: string } }> }>) =>
      units.find(unit => unit.unitId === 'fritid')!.managers.map(manager => [manager.name, manager.home?.unitId]);
    expect(homes((await h.organisation.overview(admin)).units)).toEqual([
      ['David', 'it'],
      ['Nils', 'okand'],
    ]);
    const listed = (await h.organisation.directoryOverview(reader)).units;
    expect(homes(listed)).toEqual([
      ['David', 'it'],
      ['Nils', undefined],
    ]);
    expect(listed.map(unit => unit.unitId).sort()).toEqual(['arkiv', 'avd', 'fritid', 'it', 'ksk']);
    for (const unit of listed)
      expect(Object.keys(unit).sort()).toEqual(['branch', 'managers', 'parentId', 'placed', 'unitId', 'unitLabel']);
    expect(await h.organisation.directoryOverview(h.persona('ida', [], 'timra'))).toEqual({ units: [] });
  });
  test('only an administrator of users reads it, and a unit of another organisation does not exist', async () => {
    const h = await organisation();
    await expect(h.organisation.overview(h.persona('karin'))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(h.organisation.overview(h.persona('karin', ['admin.connectors']))).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(h.organisation.unit(h.persona('karin'), 'it')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(h.organisation.reporting(h.persona('karin'))).rejects.toBeInstanceOf(ForbiddenError);
    const directory = await h.organisation.directoryUnit(h.persona('karin'), 'it');
    expect(directory.people.map(person => person.name)).toEqual(['David', 'Ida']);
    expect(directory.people.every(person => !('email' in person))).toBe(true);
    const elsewhere = h.persona('karin', ['admin.users'], 'timra');
    expect((await h.organisation.overview(elsewhere)).units).toEqual([]);
    expect(await h.organisation.reporting(elsewhere)).toEqual({ units: [] });
    await expect(h.organisation.directoryUnit(elsewhere, 'it')).rejects.toBeInstanceOf(InputError);
    await expect(h.organisation.unit(elsewhere, 'it')).rejects.toBeInstanceOf(InputError);
    await expect(h.organisation.unit(h.persona('karin', ['admin.users']), 'finns-inte')).rejects.toBeInstanceOf(
      InputError,
    );
    // A NUL names no unit: the same answer, and the store, which refuses one as PostgreSQL does, is never handed it.
    const refusing = organisationUsecases({ store: refusingNul(h.store) });
    expect(await refusing.unit(h.persona('karin', ['admin.users']), 'it')).toMatchObject({ unitId: 'it' });
    await expect(refusing.unit(h.persona('karin', ['admin.users']), 'it\u0000')).rejects.toThrow(
      new InputError('Enheten finns inte.'),
    );
  });
  test('a unit key written wrong, stored before D96, names no unit when one unit is read, as it names no node in the tree (D96)', async () => {
    const h = await organisation();
    const admin = h.persona('karin', ['admin.users']);
    // Stored before the server began refusing it: a unit key with a space after the prefix, under a unit of the tree.
    h.store.state.groups.set('lone', {
      unitIdentifiers: [],
      id: 'lone',
      organisationId: ORG,
      parentUnitId: 'ksk',
      externalId: 'unit: lone',
      label: 'Stored before D96',
      createdAt: '2026-11-09T06:00:00.000Z',
      updatedAt: '2026-11-09T06:00:00.000Z',
    });
    expect((await h.organisation.overview(admin)).units.map(u => u.unitId)).not.toContain(' lone');
    // Its id is answered as an id nobody holds is; a unit written right still reads.
    await expect(h.organisation.unit(admin, ' lone')).rejects.toThrow(new InputError('Enheten finns inte.'));
    await expect(h.organisation.unit(admin, 'nowhere')).rejects.toThrow(new InputError('Enheten finns inte.'));
    expect(await h.organisation.unit(admin, 'avd')).toEqual({
      unitId: 'avd',
      unitLabel: 'KSK Avdelningar',
      people: [],
      reports: [],
    });
  });
  test('a parent that names no node is read as no parent, and a chain that is a cycle still ends', () => {
    const view = organisationOf(
      [
        { id: 'a', label: 'A', parentId: 'b' },
        { id: 'b', label: 'B', parentId: 'a' },
        { id: 'c', label: 'C', parentId: 'missing' },
      ],
      [{ personId: 'p', name: 'P', enabled: true, unitId: 'a', role: 'employee', belongs: true, homeUnitId: null }],
    );
    expect(view.units.map(u => [u.unitId, u.parentId, u.branch, u.line])).toEqual([
      ['a', 'b', 1, 'none'],
      ['b', 'a', 1, 'none'],
      ['c', null, 0, 'none'],
    ]);
  });
  test('a unit led by someone employed on another says where, and of nobody who belongs to it (D149)', () => {
    const row = (personId: string, unitId: string, role: 'manager' | 'employee', belongs: boolean, home: string) => ({
      personId,
      name: personId,
      enabled: true,
      unitId,
      role,
      belongs,
      homeUnitId: home,
    });
    const view = organisationOf(
      [
        { id: 'ledning', label: 'Ledning', parentId: null },
        { id: 'stab', label: 'Stab', parentId: 'ledning' },
      ],
      [
        // The head is employed on Ledning and leads it, and leads Stab without being of it.
        row('head', 'ledning', 'manager', true, 'ledning'),
        row('head', 'stab', 'manager', false, 'ledning'),
        // Leads Stab and is employed on it.
        row('deputy', 'stab', 'manager', true, 'stab'),
        // Leads Ledning from outside, and the unit the grant names is one they do not belong to: nothing is said.
        row('guest', 'ledning', 'manager', false, 'ledning'),
      ],
    );
    expect(view.units.map(u => [u.unitId, u.managers])).toEqual([
      [
        'ledning',
        [
          { id: 'guest', name: 'guest' },
          { id: 'head', name: 'head' },
        ],
      ],
      [
        'stab',
        [
          { id: 'deputy', name: 'deputy' },
          { id: 'head', name: 'head', home: { unitId: 'ledning', unitLabel: 'Ledning' } },
        ],
      ],
    ]);
  });
  test('a person on two units of a branch is counted once in it, and on each unit they are on', () => {
    const view = organisationOf(
      [
        { id: 'top', label: 'Top', parentId: null },
        { id: 'a', label: 'A', parentId: 'top' },
        { id: 'b', label: 'B', parentId: 'top' },
      ],
      [
        { personId: 'p', name: 'P', enabled: true, unitId: 'a', role: 'manager', belongs: true, homeUnitId: null },
        { personId: 'p', name: 'P', enabled: true, unitId: 'b', role: 'employee', belongs: true, homeUnitId: null },
        { personId: 'q', name: 'Q', enabled: true, unitId: 'b', role: 'employee', belongs: true, homeUnitId: null },
      ],
    );
    expect(view.units.map(u => [u.unitId, u.placed, u.branch])).toEqual([
      ['a', 1, 1],
      ['b', 2, 2],
      ['top', 0, 2],
    ]);
    expect(view.unplaced).toBe(0);
  });
  test('whom a person reports to is the active people their employments name, and nobody when no manager is named, none named is active or each one named names the person back (D147)', () => {
    // `slutat` is named and not among the active: deactivated, or no person of the organisation.
    const reporting = reportingOf(new Set(['anna', 'bo', 'cia', 'dan', 'eva', 'fia', 'siv', 'gun', 'hugo', 'chef']), [
      { personId: 'bo', managerId: 'slutat' },
      { personId: 'cia', managerId: 'dan' },
      { personId: 'dan', managerId: 'cia' },
      { personId: 'eva', managerId: 'slutat' },
      { personId: 'eva', managerId: 'chef' },
      { personId: 'fia', managerId: 'fia' },
      { personId: 'siv', managerId: 'siv' },
      { personId: 'siv', managerId: 'chef' },
      { personId: 'gun', managerId: 'hugo' },
      { personId: 'gun', managerId: 'chef' },
      { personId: 'hugo', managerId: 'gun' },
    ]);
    // No employment of Anna's names a manager.
    expect(reporting('anna')).toEqual({ managers: [], round: [], gap: 'none' });
    // The one manager Bo names is not active, and a deactivated manager is nobody's.
    expect(reporting('bo')).toEqual({ managers: [], round: [], gap: 'inactive' });
    // Cia and Dan name each other, so neither is the other's manager. Each answer says whom the chain comes round
    // with, apart from the managers.
    expect(reporting('cia')).toEqual({ managers: [], round: ['dan'], gap: 'round' });
    expect(reporting('dan')).toEqual({ managers: [], round: ['cia'], gap: 'round' });
    // One active manager beside one who is not is a manager.
    expect(reporting('eva')).toEqual({ managers: ['chef'], round: [] });
    // Nobody is their own manager: naming oneself is naming nobody, alone or beside a manager, and is not a chain that
    // comes round.
    expect(reporting('fia')).toEqual({ managers: [], round: [], gap: 'none' });
    expect(reporting('siv')).toEqual({ managers: ['chef'], round: [] });
    // Hugo names Gun back and Chef does not, so Gun has one manager, Chef: Hugo is not hers, and the answer keeps him
    // apart. Hugo names only Gun, and has none.
    expect(reporting('gun')).toEqual({ managers: ['chef'], round: ['hugo'] });
    expect(reporting('hugo')).toEqual({ managers: [], round: ['gun'], gap: 'round' });
  });
  test('a person who reports to nobody is counted on each unit they are placed on and once for the organisation; a deactivated person and a person placed nowhere are not (D147)', () => {
    const view = organisationOf(
      [
        { id: 'top', label: 'Top', parentId: null },
        { id: 'a', label: 'A', parentId: 'top' },
        { id: 'b', label: 'B', parentId: 'top' },
      ],
      [
        {
          personId: 'boss',
          name: 'Boss',
          enabled: true,
          unitId: 'top',
          role: 'manager',
          belongs: true,
          homeUnitId: null,
        },
        { personId: 'two', name: 'Two', enabled: true, unitId: 'a', role: 'employee', belongs: true, homeUnitId: null },
        { personId: 'two', name: 'Two', enabled: true, unitId: 'b', role: 'employee', belongs: true, homeUnitId: null },
        { personId: 'led', name: 'Led', enabled: true, unitId: 'a', role: 'employee', belongs: true, homeUnitId: null },
        {
          personId: 'left',
          name: 'Left',
          enabled: true,
          unitId: 'b',
          role: 'employee',
          belongs: true,
          homeUnitId: null,
        },
        {
          personId: 'off',
          name: 'Off',
          enabled: false,
          unitId: 'a',
          role: 'employee',
          belongs: true,
          homeUnitId: null,
        },
        {
          personId: 'gone',
          name: 'Gone',
          enabled: false,
          unitId: 'b',
          role: 'manager',
          belongs: true,
          homeUnitId: null,
        },
        { personId: 'new', name: 'New', enabled: true, unitId: null, role: null, belongs: false, homeUnitId: null },
      ],
      {},
      // Two, Off and New name nobody. Left names only Gone, who is deactivated. Boss names New, who is active and
      // placed nowhere, and is a manager all the same.
      [
        { personId: 'boss', managerId: 'new' },
        { personId: 'led', managerId: 'boss' },
        { personId: 'left', managerId: 'gone' },
      ],
    );
    expect(view.units.map(u => [u.unitId, u.placed, u.unmanaged])).toEqual([
      // Two, and not Off, who is deactivated.
      ['a', 2, 1],
      // Two again, and Left.
      ['b', 2, 2],
      ['top', 1, 0],
    ]);
    // Two once, and Left. New reports to nobody too, and is counted as placed nowhere, not here.
    expect(view.unmanaged).toBe(2);
    expect(view.unplaced).toBe(1);
  });
});

/**
 * The tree in any order (D99). The cases above are orders somebody thought of; these are orders nobody did. A seeded
 * generator, so a failure names the seed and the step that reproduce it.
 */
const seeded = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
describe('the tree in any order (D99)', () => {
  const unitBody = (unit: string, parent: string | null) => ({
    externalId: 'unit:' + unit,
    displayName: unit.toUpperCase(),
    ...(parent ? { [SCIM.unit]: { parent: 'unit:' + parent } } : {}),
  });
  const stored = async (store: ReturnType<typeof harness>['store']) =>
    store.transaction(async tx => Object.fromEntries((await tx.unitTree(ORG)).map(u => [u.id, u.parentId])));
  test('units created, moved and removed in a random order: the server takes exactly what keeps the tree whole, refuses the rest, and writes one audit row per change', async () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f', 'g'];
    let taken = 0,
      refused = 0;
    for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
      const { scim, p, store } = harness(),
        random = seeded(seed),
        pick = <T>(list: readonly T[]) => list[Math.floor(random() * list.length)]!;
      // What the tree should be, kept beside the server: a unit and the unit above it.
      const model = new Map<string, string | null>(),
        ids = new Map<string, string>();
      /** Whether `unit` stands below `above`, however far. */
      const standsBelow = (unit: string, above: string) => {
        for (let at = model.get(unit) ?? null; at !== null; at = model.get(at) ?? null) if (at === above) return true;
        return false;
      };
      for (let step = 0; step < 400; step++) {
        const unit = pick(names),
          parent = random() < 0.25 ? null : pick(names),
          operation = pick(['create', 'create', 'move', 'move', 'move', 'remove'] as const),
          audited = store.state.audit.length;
        if (operation !== 'create' && !model.has(unit)) continue;
        const parentStands = parent === null || (model.has(parent) && parent !== unit);
        const allowed =
            operation === 'create'
              ? !model.has(unit) && parentStands
              : operation === 'move'
                ? parentStands && (parent === null || !standsBelow(parent, unit))
                : ![...model.values()].includes(unit),
          changes = allowed && (operation !== 'move' || model.get(unit) !== parent);
        const attempt: Promise<unknown> =
          operation === 'create'
            ? scim.createGroup(p, unitBody(unit, parent), BASE).then(made => ids.set(unit, made.id))
            : operation === 'move'
              ? scim.replaceGroup(p, ids.get(unit)!, unitBody(unit, parent), BASE)
              : scim.deleteGroup(p, ids.get(unit)!);
        const outcome = await attempt.then(
          () => true,
          error => {
            expect(error).toBeInstanceOf(ScimError);
            return false;
          },
        );
        const where = `seed ${seed}, step ${step}: ${operation} ${unit} under ${parent}`;
        expect([where, outcome]).toEqual([where, allowed]);
        if (allowed && operation === 'remove') model.delete(unit);
        else if (allowed) model.set(unit, parent);
        expect([where, store.state.audit.length - audited]).toEqual([where, changes ? 1 : 0]);
        expect([where, await stored(store)]).toEqual([where, Object.fromEntries(model)]);
        if (allowed) taken++;
        else refused++;
      }
    }
    // The orders were not all easy ones: a good share of each.
    expect(taken).toBeGreaterThan(500);
    expect(refused).toBeGreaterThan(500);
  });
  test('a client that sends a tree in the wrong order and sends again what was refused ends with the same tree, and removes it the same way', async () => {
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const { scim, p, store } = harness(),
        random = seeded(seed),
        shuffled = <T>(list: readonly T[]) =>
          list
            .map(value => [random(), value] as const)
            .sort((a, b) => a[0] - b[0])
            .map(([, value]) => value);
      // Twelve units, each under one of those before it or a root, so the tree is whole and its depth is the seed's.
      const target = new Map<string, string | null>();
      for (let i = 0; i < 12; i++)
        target.set('u' + i, i === 0 || random() < 0.15 ? null : 'u' + Math.floor(random() * i));
      const ids = new Map<string, string>();
      let refusals = 0;
      /** Every unit in `order`, again and again, until none is refused; each round has to get somewhere. */
      const untilTaken = async (order: string[], send: (unit: string) => Promise<unknown>) => {
        for (let pending = order; pending.length;) {
          const left: string[] = [];
          for (const unit of pending)
            await send(unit).catch(error => {
              expect(error).toBeInstanceOf(ScimError);
              refusals++;
              left.push(unit);
            });
          expect([`seed ${seed}`, left.length < pending.length]).toEqual([`seed ${seed}`, true]);
          pending = left;
        }
      };
      await untilTaken(shuffled([...target.keys()]), async unit => {
        ids.set(unit, (await scim.createGroup(p, unitBody(unit, target.get(unit)!), BASE)).id);
      });
      expect(await stored(store)).toEqual(Object.fromEntries(target));
      const created = refusals;
      await untilTaken(shuffled([...target.keys()]), unit => scim.deleteGroup(p, ids.get(unit)!));
      expect(await stored(store)).toEqual({});
      // Nothing that was refused left a trace: one row for each unit made and one for each removed.
      expect(store.state.audit.map(a => a.action).sort()).toEqual([
        ...Array<string>(12).fill('scim.group.created'),
        ...Array<string>(12).fill('scim.group.removed'),
      ]);
      // The order was wrong somewhere, or the test showed nothing.
      expect(created).toBeGreaterThan(0);
      expect(refusals).toBeGreaterThan(created);
    }
  });
});
describe('the companies of an organisation (D169)', () => {
  test('are the units with none above them, and every unit below one leads to it', async () => {
    const h = harness();
    await h.unit('kommun', 'Kommunen', null);
    await h.unit('forvaltning', 'Förvaltningen', 'kommun');
    await h.unit('skola', 'Skolan', 'forvaltning');
    await h.unit('bolag', 'Bolaget', null);
    const companies = companyUsecases({ store: h.store });
    expect(await companies.companies(ORG)).toEqual([
      { unitId: 'bolag', unitLabel: 'Bolaget' },
      { unitId: 'kommun', unitLabel: 'Kommunen' },
    ]);
    expect(await companies.companyOf(ORG, 'skola')).toBe('kommun');
    expect(await companies.companyOf(ORG, 'kommun')).toBe('kommun');
    expect(await companies.companyOf(ORG, 'bolag')).toBe('bolag');
    // A unit the directory never pushed, another organisation's and no unit id at all have none.
    expect(await companies.companyOf(ORG, 'okand')).toBeNull();
    expect(await companies.companyOf('annan', 'skola')).toBeNull();
    expect(await companies.companyOf(ORG, 'a\u0000')).toBeNull();
    expect(await companies.companies('annan')).toEqual([]);
  });
});
