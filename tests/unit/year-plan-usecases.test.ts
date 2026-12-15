import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, UserAssignment, YearPlanEntryInput } from '@clew/contracts';
import { ForbiddenError, InputError } from '../../apps/server/src/context';
import { memoryYearPlanDirectory, memoryYearPlanStore } from '../../apps/server/src/modules/yearplan/adapters/memory';
import { unitChoices, unitsUpward } from '../../apps/server/src/modules/yearplan/domain';
import type { UnitNode } from '../../apps/server/src/modules/yearplan/model';
import { yearPlanUsecases } from '../../apps/server/src/modules/yearplan/usecases';

/**
 * The year plan's use cases on the memory adapters (D168): whom an entry reaches, what a manager's Hem and year hold on
 * a day, and that every change is the administrator's, takes the step-up and writes its audit row with the entry.
 */
const ORG = 'poc';
const TREE: UnitNode[] = [
  { id: 'kommun', label: 'Exempelkommunen', parentId: null },
  { id: 'vard', label: 'Vård och omsorg', parentId: 'kommun' },
  { id: 'hemtjanst', label: 'Hemtjänst norr', parentId: 'vard' },
  { id: 'skola', label: 'Barn och utbildning', parentId: 'kommun' },
  { id: 'grundskola', label: 'Grundskolan', parentId: 'skola' },
];
function stack(now = '2026-12-11T09:00:00.000Z') {
  const store = memoryYearPlanStore();
  const directory = memoryYearPlanDirectory({ [ORG]: TREE });
  let at = now;
  let n = 0;
  let stepUps = 0;
  const yearPlan = yearPlanUsecases({ store, directory, clock: () => new Date(at), ids: () => `entry-${++n}` });
  const persona = (
    overrides: Partial<Pick<AuthenticatedContext, 'id' | 'role' | 'unitId' | 'capabilities' | 'organisationId'>> & {
      assignments?: UserAssignment[];
    } = {},
  ): AuthenticatedContext => ({
    id: 'mikael',
    name: 'Mikael Lund',
    unitId: 'hemtjanst',
    unitLabel: 'Hemtjänst norr',
    role: 'employee',
    organisationId: ORG,
    principal: { id: 'person:mikael', kind: 'person' },
    capabilities: [],
    authorizationVersion: 'v',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => {
      stepUps++;
      return { version: 'v' };
    },
    ...overrides,
  });
  return {
    store,
    directory,
    yearPlan,
    persona,
    admin: persona({ id: 'anna', capabilities: ['admin.yearplan'] }),
    manager: persona({ id: 'maria', role: 'manager' }),
    stepUps: () => stepUps,
    on: (instant: string) => void (at = instant),
  };
}
const entry = (overrides: Partial<YearPlanEntryInput> = {}): YearPlanEntryInput => ({
  title: 'Löneöversyn',
  text: 'Sätt nya löner för dina medarbetare.',
  link: { label: 'Öppna löneöversynen', href: 'https://lon.example.org/oversyn' },
  time: { kind: 'yearly', month: 2, day: 1, days: 28 },
  showDaysBefore: 14,
  audience: { unitId: null },
  ...overrides,
});
const december = (title: string, unitId: string | null): YearPlanEntryInput =>
  entry({
    title,
    text: undefined,
    link: undefined,
    time: { kind: 'period', from: '2026-12-01', to: '2026-12-31' },
    audience: { unitId },
  });

describe('an administrator writes the year plan', () => {
  test('a new entry is stored as written, after the step-up, with one audit row that carries no title', async () => {
    const { yearPlan, admin, store, stepUps } = stack();
    const view = await yearPlan.create(admin, entry({ title: '  Löneöversyn  ', audience: { unitId: 'vard' } }));
    expect(stepUps()).toBe(1);
    expect(view.today).toBe('2026-12-11');
    expect(view.entries).toEqual([
      {
        id: 'entry-1',
        revision: 1,
        updatedAt: '2026-12-11T09:00:00.000Z',
        ...entry({ audience: { unitId: 'vard' } }),
        unitLabel: 'Vård och omsorg',
        unitMissing: false,
        next: { from: '2027-02-01', to: '2027-02-28' },
      },
    ]);
    expect(await store.entries(ORG)).toHaveLength(1);
    expect(store.audit).toEqual([
      {
        actor: 'person:anna',
        action: 'yearplan.entry.created',
        subject: 'yearplan:entry:entry-1',
        details: {
          revision: 1,
          time: { kind: 'yearly', month: 2, day: 1, days: 28 },
          showDaysBefore: 14,
          unitId: 'vard',
          focus: false,
          hasText: true,
          hasLink: true,
        },
      },
    ]);
    expect(JSON.stringify(store.audit)).not.toContain('Löneöversyn');
  });

  test('an entry that asks the manager to do something says so where it is listed, read and audited; another says nothing', async () => {
    const { yearPlan, admin, manager, store } = stack();
    await yearPlan.create(admin, december('Bokslut', null));
    const view = await yearPlan.create(admin, { ...december('Inventering', null), focus: true });
    expect(view.entries.map(e => [e.title, e.focus])).toEqual([
      ['Bokslut', undefined],
      ['Inventering', true],
    ]);
    expect((await store.entries(ORG)).map(e => e.focus)).toEqual([false, true]);
    expect(store.audit.map(a => a.details?.focus)).toEqual([false, true]);
    expect((await yearPlan.now(manager)).items.map(i => [i.title, i.focus])).toEqual([
      ['Bokslut', undefined],
      ['Inventering', true],
    ]);
    expect((await yearPlan.year(manager)).items.filter(i => i.focus).map(i => i.title)).toEqual(['Inventering']);
    // Taking the mark away is a change like any other: a new revision and its row.
    const changed = await yearPlan.change(admin, 'entry-2', 1, { ...december('Inventering', null), focus: false });
    expect(changed.entries.find(e => e.id === 'entry-2')).toMatchObject({ revision: 2 });
    expect(changed.entries.find(e => e.id === 'entry-2')).not.toHaveProperty('focus');
    expect(store.audit.at(-1)).toMatchObject({ action: 'yearplan.entry.changed', details: { focus: false } });
    expect((await yearPlan.exportOrganisation(ORG)).entries.map(e => e.focus)).toEqual([undefined, undefined]);
  });
  test('someone without the capability is refused before anything is read, and no step-up is asked', async () => {
    const { yearPlan, manager, persona, store, stepUps } = stack();
    const others = persona({ capabilities: ['admin.users', 'admin.boarding'] });
    for (const who of [manager, others]) {
      await expect(yearPlan.create(who, entry())).rejects.toBeInstanceOf(ForbiddenError);
      await expect(yearPlan.change(who, 'entry-1', 1, entry())).rejects.toBeInstanceOf(ForbiddenError);
      await expect(yearPlan.remove(who, 'entry-1', 1)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(yearPlan.adminRead(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(yearPlan.adminExport(who)).rejects.toBeInstanceOf(ForbiddenError);
      await expect(yearPlan.preview(who, { today: '2027-02-01', unitId: null })).rejects.toBeInstanceOf(ForbiddenError);
    }
    expect(stepUps()).toBe(0);
    expect(await store.entries(ORG)).toEqual([]);
    expect(store.audit).toEqual([]);
  });

  test('an entry that does not hold is refused in Swedish before the step-up, and nothing is written', async () => {
    const { yearPlan, admin, store, stepUps } = stack();
    const refused = async (input: YearPlanEntryInput, message: string) => {
      const error = await yearPlan.create(admin, input).catch(e => e);
      expect(error).toBeInstanceOf(InputError);
      expect((error as Error).message).toBe(message);
    };
    await refused(entry({ audience: { unitId: 'okänd' } }), 'Enheten finns inte i organisationen.');
    await refused(entry({ title: ' ' }), 'Skriv en rubrik.');
    await refused(
      entry({ time: { kind: 'period', from: '2027-03-10', to: '2027-03-01' } }),
      'Sista dagen kan inte vara före första dagen.',
    );
    expect(stepUps()).toBe(0);
    expect(await store.entries(ORG)).toEqual([]);
    expect(store.audit).toEqual([]);
  });

  test('a change names the revision it was read at: it moves the revision and writes its row, or is refused', async () => {
    const { yearPlan, admin, store, on } = stack();
    await yearPlan.create(admin, entry());
    on('2026-12-12T10:00:00.000Z');
    const stale = await yearPlan.change(admin, 'entry-1', 2, entry({ title: 'Lönesamtal' })).catch(e => e);
    expect(stale).toBeInstanceOf(InputError);
    expect((stale as Error).message).toBe(
      'Posten har ändrats sedan sidan lästes. Läs in sidan igen och gör ändringen på nytt.',
    );
    const view = await yearPlan.change(
      admin,
      'entry-1',
      1,
      entry({ title: 'Lönesamtal', text: '', link: undefined, showDaysBefore: 30, audience: { unitId: 'skola' } }),
    );
    expect(view.entries[0]).toMatchObject({
      id: 'entry-1',
      revision: 2,
      updatedAt: '2026-12-12T10:00:00.000Z',
      title: 'Lönesamtal',
      showDaysBefore: 30,
      unitLabel: 'Barn och utbildning',
    });
    expect(view.entries[0]).not.toHaveProperty('text');
    expect(view.entries[0]).not.toHaveProperty('link');
    expect((await store.entries(ORG))[0]).toMatchObject({
      createdAt: '2026-12-11T09:00:00.000Z',
      text: null,
      link: null,
    });
    expect(store.audit.at(-1)).toEqual({
      actor: 'person:anna',
      action: 'yearplan.entry.changed',
      subject: 'yearplan:entry:entry-1',
      details: {
        revision: 2,
        time: { kind: 'yearly', month: 2, day: 1, days: 28 },
        showDaysBefore: 30,
        unitId: 'skola',
        focus: false,
        hasText: false,
        hasLink: false,
        titleChanged: true,
      },
    });
    const gone = await yearPlan.change(admin, 'entry-9', 1, entry()).catch(e => e);
    expect((gone as Error).message).toBe('Posten finns inte längre.');
    expect(store.audit).toHaveLength(2);
  });

  test('a change that says what the entry already said writes nothing', async () => {
    const { yearPlan, admin, store } = stack();
    await yearPlan.create(admin, entry());
    const view = await yearPlan.change(admin, 'entry-1', 1, entry({ title: ' Löneöversyn ' }));
    expect(view.entries[0]!.revision).toBe(1);
    expect(store.audit).toHaveLength(1);
  });

  test('a removal takes the entry away with its row; one already gone is no error and writes nothing', async () => {
    const { yearPlan, admin, store } = stack();
    await yearPlan.create(admin, entry());
    const stale = await yearPlan.remove(admin, 'entry-1', 3).catch(e => e);
    expect(stale).toBeInstanceOf(InputError);
    expect((await yearPlan.remove(admin, 'entry-1', 1)).entries).toEqual([]);
    expect(store.audit.map(a => a.action)).toEqual(['yearplan.entry.created', 'yearplan.entry.removed']);
    expect((await yearPlan.remove(admin, 'entry-1', 1)).entries).toEqual([]);
    expect(store.audit).toHaveLength(2);
  });

  test("another organisation's entry is neither listed, changed nor removed", async () => {
    const { yearPlan, admin, persona, store, directory } = stack();
    directory.set('other', [{ id: 'x', label: 'X', parentId: null }]);
    await yearPlan.create(admin, entry());
    const elsewhere = persona({
      id: 'eva',
      organisationId: 'other',
      capabilities: ['admin.yearplan'],
      role: 'manager',
    });
    expect((await yearPlan.adminRead(elsewhere)).entries).toEqual([]);
    expect((await yearPlan.year(elsewhere)).items).toEqual([]);
    await expect(yearPlan.change(elsewhere, 'entry-1', 1, entry({ title: 'Annan' }))).rejects.toBeInstanceOf(
      InputError,
    );
    await yearPlan.remove(elsewhere, 'entry-1', 1);
    expect((await store.entries(ORG)).map(e => e.title)).toEqual(['Löneöversyn']);
  });

  test('the list is by the next occurrence, what has passed last, and an entry for a unit that is gone says so', async () => {
    const { yearPlan, admin, directory } = stack();
    await yearPlan.create(admin, entry({ title: 'Passerat', time: { kind: 'date', on: '2026-06-01' } }));
    await yearPlan.create(admin, entry({ title: 'Februari', audience: { unitId: 'grundskola' } }));
    await yearPlan.create(admin, december('December', null));
    directory.set(
      ORG,
      TREE.filter(u => u.id !== 'grundskola'),
    );
    const view = await yearPlan.adminRead(admin);
    expect(view.entries.map(e => [e.title, e.next?.from ?? null, e.unitLabel, e.unitMissing])).toEqual([
      ['December', '2026-12-01', null, false],
      ['Februari', '2027-02-01', null, true],
      ['Passerat', null, null, false],
    ]);
    expect(view.units.map(u => [u.id, u.path])).toEqual([
      ['kommun', []],
      ['skola', ['Exempelkommunen']],
      ['vard', ['Exempelkommunen']],
      ['hemtjanst', ['Exempelkommunen', 'Vård och omsorg']],
    ]);
  });

  test('the operator at the command line writes the same entry and row, as bootstrap:yearplan', async () => {
    const { yearPlan, store, stepUps } = stack();
    await yearPlan.operator(ORG).create(entry());
    expect(stepUps()).toBe(0);
    expect(store.audit.map(a => [a.actor, a.action])).toEqual([['bootstrap:yearplan', 'yearplan.entry.created']]);
    expect(await yearPlan.exportOrganisation(ORG)).toEqual({
      format: 'clew.yearplan/1',
      exportedAt: '2026-12-11T09:00:00.000Z',
      entries: [{ id: 'entry-1', revision: 1, updatedAt: '2026-12-11T09:00:00.000Z', ...entry() }],
    });
  });
});

describe('whom an entry reaches', () => {
  async function written() {
    const s = stack();
    await s.yearPlan.create(s.admin, december('Alla chefer', null));
    await s.yearPlan.create(s.admin, december('Vård och omsorg', 'vard'));
    await s.yearPlan.create(s.admin, december('Barn och utbildning', 'skola'));
    await s.yearPlan.create(s.admin, december('Hemtjänst norr', 'hemtjanst'));
    const titles = async (who: AuthenticatedContext) => (await s.yearPlan.now(who)).items.map(i => i.title);
    return { ...s, titles };
  }
  test('a manager is reached by the entries for everyone and for their unit and every unit above it', async () => {
    const { titles, manager } = await written();
    expect(await titles(manager)).toEqual(['Alla chefer', 'Hemtjänst norr', 'Vård och omsorg']);
  });
  test('a manager of a whole administration is not reached by an entry for a unit below it', async () => {
    const { titles, persona } = await written();
    expect(await titles(persona({ role: 'manager', unitId: 'vard' }))).toEqual(['Alla chefer', 'Vård och omsorg']);
  });
  test('a manager is of a unit through the units they lead and the unit they are employed on', async () => {
    const { titles, persona } = await written();
    const both = persona({
      role: 'manager',
      unitId: 'grundskola',
      assignments: [
        { unitId: 'grundskola', unitLabel: 'Grundskolan', role: 'employee' },
        { unitId: 'hemtjanst', unitLabel: 'Hemtjänst norr', role: 'manager' },
      ],
    });
    expect(await titles(both)).toEqual(['Alla chefer', 'Barn och utbildning', 'Hemtjänst norr', 'Vård och omsorg']);
  });
  test('someone people report to is a manager though they lead no unit', async () => {
    const { titles, persona } = await written();
    const lead = persona({
      role: 'manager',
      unitId: 'grundskola',
      assignments: [{ unitId: 'grundskola', unitLabel: 'Grundskolan', role: 'employee' }],
    });
    expect(await titles(lead)).toEqual(['Alla chefer', 'Barn och utbildning']);
  });
  test('someone who is not a manager is answered with nothing, the administrator included', async () => {
    const { yearPlan, persona, admin } = await written();
    for (const who of [persona(), admin]) {
      expect(await yearPlan.now(who)).toEqual({ today: '2026-12-11', items: [] });
      expect(await yearPlan.year(who)).toEqual({ today: '2026-12-11', until: '2027-12-10', applies: false, items: [] });
    }
  });
  test('a manager of a unit the directory does not hold is still reached by the entries for everyone', async () => {
    const { titles, persona } = await written();
    expect(await titles(persona({ role: 'manager', unitId: 'ny-enhet' }))).toEqual(['Alla chefer']);
  });
  test('the units above are walked to the top, and a loop in the tree ends', () => {
    expect([...unitsUpward(TREE, ['hemtjanst'])]).toEqual(['hemtjanst', 'vard', 'kommun']);
    const loop: UnitNode[] = [
      { id: 'a', label: 'A', parentId: 'b' },
      { id: 'b', label: 'B', parentId: 'a' },
    ];
    expect([...unitsUpward(loop, ['a'])].sort()).toEqual(['a', 'b']);
    expect(
      unitChoices(loop)
        .map(u => u.id)
        .sort(),
    ).toEqual(['a', 'b']);
  });
});

describe("what a manager's Hem and year hold", () => {
  async function written() {
    const s = stack();
    await s.yearPlan.create(s.admin, entry());
    await s.yearPlan.create(
      s.admin,
      entry({
        title: 'Kvartalsuppföljning',
        text: undefined,
        link: undefined,
        time: { kind: 'quarterly', day: 1, days: 14 },
        showDaysBefore: 0,
      }),
    );
    await s.yearPlan.create(
      s.admin,
      entry({
        title: 'Bokslut',
        link: undefined,
        time: { kind: 'period', from: '2026-12-01', to: '2026-12-20' },
        showDaysBefore: 0,
        audience: { unitId: 'vard' },
      }),
    );
    return s;
  }
  test('Hem holds nothing on a day when nothing is on or has begun to show', async () => {
    const { yearPlan, manager, on } = await written();
    on('2026-12-21T09:00:00.000Z');
    expect(await yearPlan.now(manager)).toEqual({ today: '2026-12-21', items: [] });
  });
  test('Hem holds what is on, by the day it ends, then what has begun to show', async () => {
    const { yearPlan, manager, on } = await written();
    expect((await yearPlan.now(manager)).items).toEqual([
      {
        id: 'entry-3',
        title: 'Bokslut',
        text: 'Sätt nya löner för dina medarbetare.',
        time: { kind: 'period', from: '2026-12-01', to: '2026-12-20' },
        from: '2026-12-01',
        to: '2026-12-20',
        state: 'ongoing',
        days: 9,
        unitLabel: 'Vård och omsorg',
      },
    ]);
    on('2027-01-20T09:00:00.000Z');
    expect((await yearPlan.now(manager)).items.map(i => [i.title, i.state, i.days])).toEqual([
      ['Löneöversyn', 'upcoming', 12],
    ]);
    // 23:30 UTC on 31 January is half past midnight on 1 February in Sweden: the day is Stockholm's.
    on('2027-01-31T23:30:00.000Z');
    expect((await yearPlan.now(manager)).items.map(i => [i.title, i.state, i.days])).toEqual([
      ['Löneöversyn', 'ongoing', 27],
    ]);
  });
  test('the year is every occurrence from today and twelve months on, by first day', async () => {
    const { yearPlan, manager } = await written();
    const year = await yearPlan.year(manager);
    expect(year).toMatchObject({ today: '2026-12-11', until: '2027-12-10', applies: true });
    expect(year.items.map(i => [i.title, i.from, i.state, i.days])).toEqual([
      ['Bokslut', '2026-12-01', 'ongoing', 9],
      ['Kvartalsuppföljning', '2027-01-01', 'upcoming', 21],
      ['Löneöversyn', '2027-02-01', 'upcoming', 52],
      ['Kvartalsuppföljning', '2027-04-01', 'upcoming', 111],
      ['Kvartalsuppföljning', '2027-07-01', 'upcoming', 202],
      ['Kvartalsuppföljning', '2027-10-01', 'upcoming', 294],
    ]);
  });
  test('the preview is the year and the day as a manager of a unit reads them on a day the administrator names', async () => {
    const { yearPlan, admin } = await written();
    const school = await yearPlan.preview(admin, { today: '2026-12-11', unitId: 'grundskola' });
    expect(school.now.items).toEqual([]);
    expect(school.items.map(i => i.title)).not.toContain('Bokslut');
    const care = await yearPlan.preview(admin, { today: '2027-02-10', unitId: 'hemtjanst' });
    expect(care.now.items.map(i => [i.title, i.days])).toEqual([['Löneöversyn', 18]]);
    expect(care.until).toBe('2028-02-09');
    const nobody = await yearPlan.preview(admin, { today: '2026-12-11', unitId: null });
    expect(nobody.items.map(i => i.title)).not.toContain('Bokslut');
    await expect(yearPlan.preview(admin, { today: '2027-02-30', unitId: null })).rejects.toBeInstanceOf(InputError);
    await expect(yearPlan.preview(admin, { today: '2027-02-10', unitId: 'okänd' })).rejects.toBeInstanceOf(InputError);
  });
});
