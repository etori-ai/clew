import { describe, expect, test } from 'bun:test';
import { REPORTING_LINE_MAX, type AuthenticatedContext } from '@clew/contracts';
import { ForbiddenError } from '../../apps/server/src/context';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { directoryPhotoUsecase, staffUsecases } from '../../apps/server/src/modules/people/usecases';
import { nameManagers } from '../named-managers';
import { hold } from '../held-units';

/**
 * Personal (D94, D147): what a manager sees of the people who report to them, under the unit of the employment that
 * names them, and who is refused.
 */
const T = '2026-11-09T06:00:00.000Z';
function stack() {
  const store = memoryProvisionStore(),
    s = store.state;
  const person = (id: string, name: string, enabled = true) =>
    s.users.set(id, {
      id,
      organisationId: 'poc',
      externalId: 'dev:' + id,
      userName: id,
      name,
      email: id + '@clew.test',
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled,
      createdAt: T,
      updatedAt: T,
    });
  person('hillevi', 'Hillevi Berg');
  person('anna', 'Anna Lindqvist');
  person('zara', 'Zara Lind');
  person('orjan', 'Örjan Dahl');
  person('bo', 'Bo Ärlig', false);
  person('petra', 'Petra Nyström');
  person('karin', 'Karin Åberg');
  person('nils', 'Nils Öberg');
  person('mikael', 'Mikael Lund');
  /** A unit as a push leaves it: its row and its `unit:` group, where a card for a unit the reader does not lead takes its name. */
  const unit = (id: string, label: string) => {
    s.units.set(id, { organisationId: 'poc', label });
    s.groups.set('group-' + id, {
      unitIdentifiers: [],
      id: 'group-' + id,
      organisationId: 'poc',
      externalId: 'unit:' + id,
      label,
      parentUnitId: null,
      createdAt: T,
      updatedAt: T,
    });
  };
  unit('unit-skola', 'Bergsåkers skola');
  unit('unit-ekonomi', 'Ekonomiavdelningen');
  unit('unit-hr', 'HR-avdelningen');
  unit('unit-it', 'IT och digitalisering');
  hold(s, 'hillevi', [{ unitId: 'unit-skola', role: 'manager' }]);
  hold(s, 'anna', [{ unitId: 'unit-skola', role: 'employee' }]);
  hold(s, 'zara', [{ unitId: 'unit-skola', role: 'employee' }]);
  hold(s, 'orjan', [{ unitId: 'unit-skola', role: 'employee' }]);
  hold(s, 'bo', [{ unitId: 'unit-skola', role: 'employee' }]);
  hold(s, 'petra', [
    { unitId: 'unit-ekonomi', role: 'manager' },
    { unitId: 'unit-hr', role: 'manager' },
  ]);
  hold(s, 'karin', [{ unitId: 'unit-ekonomi', role: 'manager' }]);
  hold(s, 'nils', [{ unitId: 'unit-hr', role: 'employee' }]);
  hold(s, 'mikael', [{ unitId: 'unit-it', role: 'employee' }]);
  // Who reports to whom is on the employments (D147): each person placed on a unit names the one who leads it. Petra
  // and Karin lead Ekonomiavdelningen side by side and neither names the other; nobody leads IT, so Mikael names nobody.
  nameManagers(s);
  const persona = (id: string, role: 'manager' | 'employee', unitId: string): AuthenticatedContext => ({
    id,
    name: s.users.get(id)!.name,
    unitId,
    unitLabel: s.units.get(unitId)!.label,
    role,
    organisationId: 'poc',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities: [],
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2026-11-09T18:00:00.000Z',
    authorize: async () => ({ version: 'v1' }),
  });
  /** The directory sends this employment as the person's only one. */
  const employ = (id: string, unitId: string, managerId: string) =>
    s.users.set(id, { ...s.users.get(id)!, employments: [{ unitId, managerId }] });
  /** A further active person of the organisation, on no unit. */
  const add = (id: string, name: string) => person(id, name);
  return { store, staff: staffUsecases({ store }), persona, employ, add, state: s };
}
describe('Personal (D94, D147)', () => {
  test('a manager sees their reports under the unit they are employed on, in Swedish order, with role and a deactivated mark, never themselves', async () => {
    const { staff, persona } = stack();
    const view = await staff.overview(persona('hillevi', 'manager', 'unit-skola'));
    expect(view.units).toHaveLength(1);
    expect(view.units[0]).toMatchObject({ unitId: 'unit-skola', unitLabel: 'Bergsåkers skola' });
    // Z before Ö: the Swedish alphabet, not the English one where Ö sorts with O.
    expect(view.units[0]!.people.map(p => p.name)).toEqual(['Anna Lindqvist', 'Bo Ärlig', 'Zara Lind', 'Örjan Dahl']);
    expect(view.units[0]!.people.find(p => p.id === 'bo')).toEqual({
      id: 'bo',
      name: 'Bo Ärlig',
      userName: 'bo',
      email: 'bo@clew.test',
      role: 'employee',
      enabled: false,
    });
    expect(view.units[0]!.people.some(p => p.id === 'hillevi')).toBe(false);
  });
  test('a manager of two units sees both, by label in Swedish order; a co-manager is listed only when their employment names the reader', async () => {
    const { staff, persona, employ } = stack();
    const petra = persona('petra', 'manager', 'unit-ekonomi');
    // Karin leads Ekonomiavdelningen beside Petra and her employment names nobody. D94 listed everyone assigned to the
    // unit; D147 lists who reports to the reader, so the unit Petra leads has its card and nobody on it.
    expect((await staff.overview(petra)).units.map(u => [u.unitLabel, u.people.map(p => [p.name, p.role])])).toEqual([
      ['Ekonomiavdelningen', []],
      ['HR-avdelningen', [['Nils Öberg', 'employee']]],
    ]);
    // Once Karin's employment there names Petra she is a report, with the manager's role she has on the unit.
    employ('karin', 'unit-ekonomi', 'petra');
    expect((await staff.overview(petra)).units[0]!.people).toEqual([
      { id: 'karin', name: 'Karin Åberg', userName: 'karin', email: 'karin@clew.test', role: 'manager', enabled: true },
    ]);
  });
  test('someone who leads no unit and whom nobody reports to is refused by the server, whatever the browser shows', async () => {
    const { staff, persona, employ } = stack();
    await expect(staff.overview(persona('mikael', 'employee', 'unit-it'))).rejects.toBeInstanceOf(ForbiddenError);
    await expect(staff.overview(persona('mikael', 'employee', 'unit-it'))).rejects.toMatchObject({
      message: 'Sidan Personal är för den som är chef.',
    });
    // The role in the context is not what decides it: the directory is.
    await expect(staff.overview(persona('anna', 'manager', 'unit-skola'))).rejects.toBeInstanceOf(ForbiddenError);
    // Leading a unit is not what decides it either (D147): once an employment names Mikael he has a report, listed
    // under the unit of that employment, which he does not lead.
    employ('nils', 'unit-hr', 'mikael');
    expect((await staff.overview(persona('mikael', 'employee', 'unit-it'))).units).toEqual([
      {
        unitId: 'unit-hr',
        unitLabel: 'HR-avdelningen',
        people: [
          {
            id: 'nils',
            name: 'Nils Öberg',
            userName: 'nils',
            email: 'nils@clew.test',
            role: 'employee',
            enabled: true,
          },
        ],
      },
    ]);
  });
});

test('only active colleagues share a published portrait, and list reads expose only its presence', async () => {
  const { staff, store, persona } = stack();
  const reader = persona('hillevi', 'manager', 'unit-skola');
  const anna = store.state.users.get('anna')!;
  const thumb = 'https://portraits.example/avatar.jpg';
  const photos = [
    { type: 'photo' as const, value: 'https://portraits.example/full.jpg' },
    { type: 'thumbnail' as const, value: thumb },
  ];
  store.state.users.set('anna', { ...anna, photos });
  const reads: string[] = [];
  const read = directoryPhotoUsecase({
    store,
    origins: new Map([
      ['poc', 'https://portraits.example'],
      ['elsewhere', 'https://elsewhere.example'],
    ]),
    readImage: async source => {
      reads.push(source);
      return { mediaType: 'image/png', bytes: new Uint8Array() };
    },
  });
  const signal = new AbortController().signal;
  expect(await read(reader, 'anna', signal)).toBeDefined();
  expect(await staff.person(reader, 'anna', false)).toHaveProperty('hasPhoto', true);
  const listed = (await staff.overview(reader)).units.flatMap(unit => unit.people).find(p => p.id === 'anna');
  expect(listed).toHaveProperty('hasPhoto', true);
  expect(JSON.stringify(listed)).not.toContain('portraits.example');
  expect(await read({ ...reader, organisationId: 'elsewhere' }, 'anna', signal)).toBeUndefined();
  expect(await read(reader, 'unknown', signal)).toBeUndefined();
  store.state.users.set('anna', { ...anna, photos, enabled: false });
  expect(await read(reader, 'anna', signal)).toBeUndefined();
  store.state.users.set('anna', { ...anna, photos: [] });
  expect(await read(reader, 'anna', signal)).toBeUndefined();
  expect(reads).toEqual([thumb]);
});
/**
 * A person's reporting line as their page draws it (D155): whom they report to all the way up, read from the
 * employments as Personal reads it (D147), what they lead and how many report to them.
 */
describe("A person's reporting line (D155)", () => {
  const step = (id: string, name: string, title?: string) => ({ id, name, userName: id, ...(title ? { title } : {}) });
  test('whom a person reports to, nearest first, each with the title their page shows; any reader of the organisation is told', async () => {
    const { staff, persona, state } = stack();
    // Anna reports to Hillevi (the fixture), Hillevi to Petra and Petra to Karin. An employment's titles are the
    // person's title, each once; the directory's own title stands in where no employment carries one.
    state.users.set('anna', {
      ...state.users.get('anna')!,
      employments: [{ unitId: 'unit-skola', managerId: 'hillevi', title: 'Lärare' }],
    });
    state.users.set('hillevi', {
      ...state.users.get('hillevi')!,
      title: 'Skolledare',
      employments: [
        { unitId: 'unit-skola', managerId: 'petra', title: 'Rektor' },
        { unitId: 'unit-skola', managerId: 'petra', title: 'Rektor' },
      ],
    });
    state.users.set('petra', {
      ...state.users.get('petra')!,
      title: 'Ekonomichef',
      employments: [{ unitId: 'unit-ekonomi', managerId: 'karin' }],
    });
    // Petra has a portrait in the directory: the line says that she has one, never where it is (D153).
    state.users.set('petra', {
      ...state.users.get('petra')!,
      photos: [{ type: 'photo' as const, value: 'https://portraits.example/petra.jpg' }],
    });
    const line = await staff.line(persona('mikael', 'employee', 'unit-it'), 'anna');
    expect(JSON.stringify(line)).not.toContain('portraits.example');
    expect(line!.above[1]![0]).toHaveProperty('hasPhoto', true);
    expect(line).toEqual({
      above: [
        [step('hillevi', 'Hillevi Berg', 'Rektor')],
        [{ ...step('petra', 'Petra Nyström', 'Ekonomichef'), hasPhoto: true }],
        [step('karin', 'Karin Åberg')],
      ],
      leads: [],
      reports: 0,
    });
  });
  test('what a person leads, by label in Swedish order, and how many active people report to them', async () => {
    const { staff, persona, employ } = stack();
    const reader = persona('mikael', 'employee', 'unit-it');
    // Bo is deactivated: a deactivated person is nobody's report (D149).
    expect(await staff.line(reader, 'hillevi')).toEqual({
      above: [],
      gap: 'none',
      leads: [{ unitId: 'unit-skola', unitLabel: 'Bergsåkers skola' }],
      reports: 3,
    });
    expect((await staff.line(reader, 'petra'))!.leads).toEqual([
      { unitId: 'unit-ekonomi', unitLabel: 'Ekonomiavdelningen' },
      { unitId: 'unit-hr', unitLabel: 'HR-avdelningen' },
    ]);
    // Leading a unit is not what makes a report (D147): Mikael leads none and has one once an employment names him.
    employ('nils', 'unit-hr', 'mikael');
    expect(await staff.line(reader, 'mikael')).toEqual({ above: [], gap: 'none', leads: [], reports: 1 });
  });
  test('two employments under two managers are two people on the first step, in Swedish order, and nobody stands on two steps', async () => {
    const { staff, persona, state, employ } = stack();
    // Anna has a manager per employment (D147 item 8). Zara reports to Örjan, who is thereby on the first step and
    // not again on the second; both report on to Hillevi, who stands once.
    state.users.set('anna', {
      ...state.users.get('anna')!,
      employments: [
        { unitId: 'unit-skola', managerId: 'orjan' },
        { unitId: 'unit-hr', managerId: 'zara' },
      ],
    });
    employ('zara', 'unit-skola', 'orjan');
    const line = await staff.line(persona('mikael', 'employee', 'unit-it'), 'anna');
    // Z before Ö: the Swedish alphabet.
    expect(line!.above).toEqual([
      [step('zara', 'Zara Lind'), step('orjan', 'Örjan Dahl')],
      [step('hillevi', 'Hillevi Berg')],
    ]);
  });
  test('why a person reports to nobody: no manager named, the one named deactivated, or the two name each other', async () => {
    const { staff, persona, employ } = stack();
    const reader = persona('petra', 'manager', 'unit-ekonomi');
    expect(await staff.line(reader, 'mikael')).toMatchObject({ above: [], gap: 'none' });
    employ('mikael', 'unit-it', 'bo');
    expect(await staff.line(reader, 'mikael')).toEqual({ above: [], gap: 'inactive', leads: [], reports: 0 });
    // Each names the other: neither is the other's manager or report (D147 item 7), and the page says whom with.
    employ('mikael', 'unit-it', 'nils');
    employ('nils', 'unit-hr', 'mikael');
    expect(await staff.line(reader, 'mikael')).toEqual({
      above: [],
      circle: [step('nils', 'Nils Öberg')],
      gap: 'round',
      leads: [],
      reports: 0,
    });
  });
  test('a line ends at a deactivated manager, at a person it has passed, and after the steps a page is given', async () => {
    const { staff, persona, employ, add, state } = stack();
    const reader = persona('mikael', 'employee', 'unit-it');
    // Anna, Hillevi and Petra name each other in a ring of three: the walk stops when it comes back to Anna.
    employ('hillevi', 'unit-skola', 'petra');
    employ('petra', 'unit-ekonomi', 'anna');
    expect((await staff.line(reader, 'anna'))!.above).toEqual([
      [step('hillevi', 'Hillevi Berg')],
      [step('petra', 'Petra Nyström')],
    ]);
    // Petra reports to Bo, who is deactivated and so nobody's manager: Anna's line ends at Petra.
    employ('petra', 'unit-ekonomi', 'bo');
    expect((await staff.line(reader, 'anna'))!.above.map(people => people.map(p => p.id))).toEqual([
      ['hillevi'],
      ['petra'],
    ]);
    // A line longer than a page is given is cut at that many steps.
    const chain = Array.from({ length: REPORTING_LINE_MAX + 3 }, (_, i) => `chef-${String(i).padStart(2, '0')}`);
    chain.forEach(id => add(id, `Chef ${id}`));
    chain.forEach((id, i) => {
      if (chain[i + 1])
        state.users.set(id, {
          ...state.users.get(id)!,
          employments: [{ unitId: 'unit-it', managerId: chain[i + 1]! }],
        });
    });
    const long = await staff.line(reader, chain[0]!);
    expect(long!.above.map(people => people.map(p => p.id))).toEqual(
      chain.slice(1, REPORTING_LINE_MAX + 1).map(id => [id]),
    );
  });
  test('nobody has a line who has no page: a deactivated person, a person of another organisation, an id that names nobody', async () => {
    const { staff, persona, state } = stack();
    const reader = persona('mikael', 'employee', 'unit-it');
    expect(await staff.line(reader, 'bo')).toBeUndefined();
    expect(await staff.line(reader, 'nobody')).toBeUndefined();
    expect(await staff.line(reader, 'an\u0000na')).toBeUndefined();
    state.users.set('anna', { ...state.users.get('anna')!, organisationId: 'other' });
    expect(await staff.line(reader, 'anna')).toBeUndefined();
    // And a manager of another organisation, as a row written before the check may name one, is nobody's manager.
    state.users.set('zara', {
      ...state.users.get('zara')!,
      employments: [{ unitId: 'unit-skola', managerId: 'anna' }],
    });
    expect(await staff.line(reader, 'zara')).toMatchObject({ above: [], gap: 'inactive' });
  });
});
