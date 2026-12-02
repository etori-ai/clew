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
 * A person's reporting as their page draws it (D155): whom each employment reports to all the way up, read from the
 * employments as Personal reads it (D147) and carried by the profile, and beside it why they report to nobody, what
 * they lead and how many report to them.
 */
describe("A person's reporting line (D155)", () => {
  const step = (id: string, name: string, title?: string) => ({ id, name, userName: id, ...(title ? { title } : {}) });
  type Staff = ReturnType<typeof stack>['staff'];
  /** Whom each employment of a person's profile reports to, in the order of the employments. */
  const above = async (staff: Staff, reader: Parameters<Staff['person']>[0], id: string) =>
    (await staff.person(reader, id, true))!.profile!.employments.map(employment => employment.above);
  test('whom an employment reports to, nearest first, each with the title their page shows; any reader of the organisation is told', async () => {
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
    const reader = persona('mikael', 'employee', 'unit-it');
    const person = await staff.person(reader, 'anna', true);
    expect(JSON.stringify(person)).not.toContain('portraits.example');
    // The profile names the people above the employment and never the id the directory sent for its manager (D147).
    expect(person!.profile!.employments).toEqual([
      {
        unitId: 'unit-skola',
        unitLabel: 'Bergsåkers skola',
        title: 'Lärare',
        above: [
          [step('hillevi', 'Hillevi Berg', 'Rektor')],
          [{ ...step('petra', 'Petra Nyström', 'Ekonomichef'), hasPhoto: true }],
          [step('karin', 'Karin Åberg')],
        ],
      },
    ]);
    expect(await staff.line(reader, 'anna')).toEqual({ leads: [], reports: 0 });
    // Asked for without the profile, the person carries no line: only the page reads it.
    expect(await staff.person(reader, 'anna', false)).not.toHaveProperty('profile');
  });
  test('what a person leads, by label in Swedish order, and how many active people report to them', async () => {
    const { staff, persona, employ } = stack();
    const reader = persona('mikael', 'employee', 'unit-it');
    // Bo is deactivated: a deactivated person is nobody's report (D149).
    expect(await staff.line(reader, 'hillevi')).toEqual({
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
    expect(await staff.line(reader, 'mikael')).toEqual({ gap: 'none', leads: [], reports: 1 });
  });
  test('two employments under two managers are two lines, each with its own employment, and nobody stands on two steps of one', async () => {
    const { staff, persona, state, employ } = stack();
    // Anna has a manager per employment (D147 item 8). Zara reports to Örjan, so the line of the employment under
    // Zara passes Örjan on its way to Hillevi, and the line of the one under Örjan starts with him: the two are never
    // laid together, so a reader sees which manager answers for which employment.
    state.users.set('anna', {
      ...state.users.get('anna')!,
      employments: [
        { unitId: 'unit-skola', managerId: 'orjan' },
        { unitId: 'unit-hr', managerId: 'zara' },
        { unitId: 'unit-it' },
      ],
    });
    employ('zara', 'unit-skola', 'orjan');
    expect(await above(staff, persona('mikael', 'employee', 'unit-it'), 'anna')).toEqual([
      [[step('orjan', 'Örjan Dahl')], [step('hillevi', 'Hillevi Berg')]],
      [[step('zara', 'Zara Lind')], [step('orjan', 'Örjan Dahl')], [step('hillevi', 'Hillevi Berg')]],
      // An employment that names nobody reports to nobody, and the person still has managers: no gap is said.
      undefined,
    ]);
    expect(await staff.line(persona('mikael', 'employee', 'unit-it'), 'anna')).not.toHaveProperty('gap');
  });
  test('a manager with two managers of their own has both on the step above them, in Swedish order', async () => {
    const { staff, persona, state } = stack();
    state.users.set('hillevi', {
      ...state.users.get('hillevi')!,
      employments: [
        { unitId: 'unit-skola', managerId: 'petra' },
        { unitId: 'unit-skola', managerId: 'karin' },
      ],
    });
    // Anna's one employment names Hillevi, whose two name Petra and Karin: both stand on the step above her.
    expect(await above(staff, persona('mikael', 'employee', 'unit-it'), 'anna')).toEqual([
      [[step('hillevi', 'Hillevi Berg')], [step('karin', 'Karin Åberg'), step('petra', 'Petra Nyström')]],
    ]);
  });
  test('why a person reports to nobody: no manager named, the one named deactivated, or the two name each other', async () => {
    const { staff, persona, employ } = stack();
    const reader = persona('petra', 'manager', 'unit-ekonomi');
    expect(await staff.line(reader, 'mikael')).toMatchObject({ gap: 'none' });
    employ('mikael', 'unit-it', 'bo');
    expect(await staff.line(reader, 'mikael')).toEqual({ gap: 'inactive', leads: [], reports: 0 });
    expect(await above(staff, reader, 'mikael')).toEqual([undefined]);
    // Each names the other: neither is the other's manager or report (D147 item 7), and the page says whom with.
    employ('mikael', 'unit-it', 'nils');
    employ('nils', 'unit-hr', 'mikael');
    expect(await staff.line(reader, 'mikael')).toEqual({
      circle: [step('nils', 'Nils Öberg')],
      gap: 'round',
      leads: [],
      reports: 0,
    });
    expect(await above(staff, reader, 'mikael')).toEqual([undefined]);
  });
  test('a line ends at a deactivated manager, at a person it has passed, and after the steps a page is given', async () => {
    const { staff, persona, employ, add, state } = stack();
    const reader = persona('mikael', 'employee', 'unit-it');
    const ids = async (id: string) =>
      (await above(staff, reader, id)).map(line => line?.map(people => people.map(p => p.id)));
    // Anna, Hillevi and Petra name each other in a ring of three: the walk stops when it comes back to Anna.
    employ('hillevi', 'unit-skola', 'petra');
    employ('petra', 'unit-ekonomi', 'anna');
    expect(await above(staff, reader, 'anna')).toEqual([
      [[step('hillevi', 'Hillevi Berg')], [step('petra', 'Petra Nyström')]],
    ]);
    // Petra reports to Bo, who is deactivated and so nobody's manager: Anna's line ends at Petra.
    employ('petra', 'unit-ekonomi', 'bo');
    expect(await ids('anna')).toEqual([[['hillevi'], ['petra']]]);
    // A line longer than a page is given is cut at that many steps, the manager's own among them.
    const chain = Array.from({ length: REPORTING_LINE_MAX + 3 }, (_, i) => `chef-${String(i).padStart(2, '0')}`);
    chain.forEach(id => add(id, `Chef ${id}`));
    chain.forEach((id, i) => {
      if (chain[i + 1])
        state.users.set(id, {
          ...state.users.get(id)!,
          employments: [{ unitId: 'unit-it', managerId: chain[i + 1]! }],
        });
    });
    expect(await ids(chain[0]!)).toEqual([chain.slice(1, REPORTING_LINE_MAX + 1).map(id => [id])]);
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
    expect(await staff.line(reader, 'zara')).toMatchObject({ gap: 'inactive' });
    expect(await above(staff, reader, 'zara')).toEqual([undefined]);
  });
});
