import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, YearPlanEntryInput } from '@clew/contracts';
import { actorOf, viewProblem } from '@clew/connectors';
import { Registry } from '../registry';
import { refreshScan } from '../refresh-scan';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { memoryYearPlanDirectory, memoryYearPlanStore } from '../../apps/server/src/modules/yearplan/adapters/memory';
import {
  YEAR_PLAN_AREA,
  YEAR_PLAN_LINK_READ,
  YEAR_PLAN_READ,
  yearPlanCapabilities,
} from '../../apps/server/src/modules/yearplan/capabilities';
import type { UnitNode } from '../../apps/server/src/modules/yearplan/model';
import { yearPlanUsecases } from '../../apps/server/src/modules/yearplan/usecases';

/**
 * The year plan as a read and as work items (D168 items 14 and 15), on the memory adapters: `clew.yearplan` through
 * the registry, and the scan as the server runs it, from an entry that asks the manager to do something to the work
 * item in their stream, its audit rows, and the item leaving when the occurrence is over.
 */
const ORG = 'poc';
const TREE: UnitNode[] = [
  { id: 'kommun', label: 'Exempelkommunen', parentId: null },
  { id: 'vard', label: 'Vård och omsorg', parentId: 'kommun' },
  { id: 'hemtjanst', label: 'Hemtjänst norr', parentId: 'vard' },
  { id: 'skola', label: 'Barn och utbildning', parentId: 'kommun' },
];
const persona = (id: string, role: 'manager' | 'employee', unitId: string): AuthenticatedContext => ({
  id,
  name: id,
  unitId,
  unitLabel: TREE.find(u => u.id === unitId)!.label,
  role,
  organisationId: ORG,
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const maria = persona('maria', 'manager', 'hemtjanst');
const sven = persona('sven', 'manager', 'skola');
const mikael = persona('mikael', 'employee', 'hemtjanst');
const personas = new Map([maria, sven, mikael].map(p => [p.id, p]));

const SALARY: YearPlanEntryInput = {
  title: 'Löneöversyn',
  text: 'Lägg in de nya lönerna för dina medarbetare.',
  link: { label: 'Öppna lönesystemet', href: 'https://lon.example.se/oversyn' },
  time: { kind: 'period', from: '2026-12-01', to: '2026-12-20' },
  showDaysBefore: 14,
  audience: { unitId: null },
  focus: true,
};
/** Something to know, on at the same time: never a work item. */
const CLOSING: YearPlanEntryInput = {
  title: 'Bokslutet stänger',
  time: { kind: 'period', from: '2026-12-05', to: '2026-12-31' },
  showDaysBefore: 7,
  audience: { unitId: null },
};
/** Asks the managers of one administration to do something, and has not begun. */
const BUDGET: YearPlanEntryInput = {
  title: 'Lämna budgetunderlag',
  time: { kind: 'period', from: '2027-01-10', to: '2027-01-31' },
  showDaysBefore: 30,
  audience: { unitId: 'vard' },
  focus: true,
};

function world(at = '2026-12-11T09:00:00.000Z') {
  let now = Date.parse(at);
  const clock = () => new Date(now);
  let n = 0;
  const yearPlan = yearPlanUsecases({
    store: memoryYearPlanStore(),
    directory: memoryYearPlanDirectory({ [ORG]: TREE }),
    clock,
    ids: () => `entry-${++n}`,
  });
  const part = yearPlanCapabilities(yearPlan, async actor => personas.get(actor.id)!);
  const registry = new Registry();
  registry.register({ id: 'clew', kind: 'core', source: 'Clew', ...part });
  const store = memoryThreadStore();
  const scanned = refreshScan({ store, registry, clock });
  const cards = (who: AuthenticatedContext) =>
    store
      .dump()
      .filter(r => r.personId === who.id)
      .map(r => r.thread);
  return {
    yearPlan,
    registry,
    store,
    part,
    cards,
    operator: yearPlan.operator(ORG),
    /** Moves the clock: a source is read again only a minute or more after its last read. */
    on: (instant: string) => void (now = Date.parse(instant)),
    scan: (who: AuthenticatedContext) => scanned(who),
    read: (who: AuthenticatedContext) =>
      registry.run<{ today: string; rows: Array<Record<string, string>>; omitted?: number }>(
        actorOf(who),
        YEAR_PLAN_READ,
        {},
      ),
  };
}
async function seeded(at?: string) {
  const w = world(at);
  for (const entry of [SALARY, CLOSING, BUDGET]) await w.operator.create(entry);
  return w;
}

describe('the year plan as a read (D168 item 15)', () => {
  test('a manager reads their year through `clew.yearplan`, what is on first, and the assistant is offered it', async () => {
    const w = await seeded();
    const answer = await w.read(maria);
    expect(answer.today).toBe('2026-12-11');
    expect(answer.rows).toEqual([
      {
        title: 'Löneöversyn',
        when: '1–20 december 2026',
        status: 'Pågår, 9 dagar kvar',
        kind: 'Att göra',
        audience: 'Alla chefer',
        text: 'Lägg in de nya lönerna för dina medarbetare.',
        link: 'https://lon.example.se/oversyn',
      },
      {
        title: 'Bokslutet stänger',
        when: '5–31 december 2026',
        status: 'Pågår, 20 dagar kvar',
        kind: 'Att känna till',
        audience: 'Alla chefer',
      },
      {
        title: 'Lämna budgetunderlag',
        when: '10–31 januari 2027',
        status: 'Börjar om 30 dagar',
        kind: 'Att göra',
        audience: 'Chefer i Vård och omsorg',
      },
    ]);
    // An entry for another administration's managers is not in a manager's year.
    expect((await w.read(sven)).rows.map(r => r.title)).toEqual(['Löneöversyn', 'Bokslutet stänger']);
    expect(w.registry.tools(actorOf(maria)).map(t => t.name)).toEqual([YEAR_PLAN_READ]);
    const reads = w.registry.connector('clew')!.capabilities;
    for (const c of reads) expect(viewProblem(c, reads)).toBeUndefined();
    expect(w.registry.find(YEAR_PLAN_READ)!.capability.page).toBe('/year-plan');
  });

  test('a link to a page of Clew’s own is not a link out, and someone who is no manager is out of scope', async () => {
    const w = world();
    await w.operator.create({ ...SALARY, link: { label: 'Personal', href: '/staff' } });
    expect((await w.read(maria)).rows[0]).not.toHaveProperty('link');
    await expect(w.read(mikael)).rejects.toThrow();
    expect(w.registry.tools(actorOf(mikael))).toEqual([]);
    expect((await w.registry.areas(actorOf(mikael))).map(a => a.id)).toEqual([]);
    expect((await w.registry.areas(actorOf(maria))).map(a => a.id)).toEqual([YEAR_PLAN_AREA]);
  });
});

describe('what the year plan asks a manager to do is a work item (D168 item 14)', () => {
  test('an entry that asks for something is a work item while it is on, with its last day, and nothing else is', async () => {
    const w = await seeded();
    await w.scan(maria);
    const cards = w.cards(maria);
    expect(cards).toHaveLength(1);
    expect(cards[0]).toMatchObject({
      kind: 'pushed',
      connector: 'clew',
      area: YEAR_PLAN_AREA,
      state: 'open',
      title: 'Löneöversyn',
      summary: 'Lägg in de nya lönerna för dina medarbetare.',
      deadline: '2026-12-20',
      trigger: { reason: 'Pågår i årshjulet', source: 'Clew' },
      // Where the work is done comes first: the entry's own link out of Clew, then the year's page.
      actions: [
        {
          id: 'link',
          label: 'Öppna lönesystemet',
          capability: YEAR_PLAN_LINK_READ,
          kind: 'read',
          role: 'primary',
          target: 'link',
          input: { entry: 'entry-1' },
        },
        { id: 'year', label: 'Visa i årshjulet', capability: YEAR_PLAN_READ, kind: 'read', role: 'secondary' },
      ],
    });
    // The browser finds the entry's item by its topic: the entry and the occurrence's first day.
    expect(cards[0]!.topic.startsWith('yearplan:entry-1:2026-12-01:')).toBe(true);
    expect(w.store.audit.filter(a => a.action === 'thread.pushed')).toMatchObject([
      { actor: 'assistant:scan', subject: `thread:${cards[0]!.id}`, details: { connector: 'clew', owner: 'maria' } },
    ]);
    // Someone the year plan is not for is scanned to nothing.
    await w.scan(mikael);
    expect(w.cards(mikael)).toEqual([]);
  });

  test('the item’s first button reads the address of the entry’s link when it is pressed, for its manager only', async () => {
    const w = await seeded();
    await w.scan(maria);
    const press = (who: AuthenticatedContext, entry = 'entry-1') =>
      w.registry.run<{ url: string }>(actorOf(who), YEAR_PLAN_LINK_READ, { entry });
    expect(await press(maria)).toEqual({ url: 'https://lon.example.se/oversyn' });
    // Never a tool: the assistant reads the year, it does not follow links.
    expect(w.registry.tools(actorOf(maria)).map(t => t.name)).not.toContain(YEAR_PLAN_LINK_READ);
    // An entry that is not the reader's task that day has no address: one for another administration, one that has
    // not begun, one that is something to know, and one that does not exist.
    await expect(press(sven, 'entry-3')).rejects.toThrow('Länken finns inte längre i årshjulet.');
    await expect(press(maria, 'entry-2')).rejects.toThrow('Länken finns inte längre i årshjulet.');
    await expect(press(maria, 'entry-9')).rejects.toThrow('Länken finns inte längre i årshjulet.');
    await expect(press(mikael)).rejects.toThrow();
    // The address is the entry's as it is now, not as it was scanned; a link taken away is not followed.
    const entry = (await w.yearPlan.exportOrganisation(ORG)).entries.find(e => e.title === SALARY.title)!;
    await w.operator.change(entry.id, entry.revision, {
      ...SALARY,
      link: { label: 'Öppna lönesystemet', href: 'https://lon.example.se/ny' },
    });
    expect(await press(maria)).toEqual({ url: 'https://lon.example.se/ny' });
    const { link: _link, ...unlinked } = SALARY;
    await w.operator.change(entry.id, entry.revision + 1, unlinked);
    await expect(press(maria)).rejects.toThrow('Länken finns inte längre i årshjulet.');
    // The next scan takes the button off the item, and the year's page is its one read again.
    w.on('2026-12-12T09:00:00.000Z');
    await w.scan(maria);
    expect(w.cards(maria)[0]!.actions).toMatchObject([{ id: 'year', role: 'primary' }]);
  });

  test('an entry whose link is a page of Clew’s own, or that has none, leads to the year’s page', async () => {
    const w = world();
    await w.operator.create({ ...SALARY, link: { label: 'Personal', href: '/staff' } });
    const { link: _link, ...unlinked } = SALARY;
    await w.operator.create({ ...unlinked, title: 'Inventera' });
    await w.scan(maria);
    expect(w.cards(maria).map(c => c.actions)).toMatchObject([
      [{ id: 'year', label: 'Visa i årshjulet', role: 'primary' }],
      [{ id: 'year', label: 'Visa i årshjulet', role: 'primary' }],
    ]);
    await expect(w.registry.run(actorOf(maria), YEAR_PLAN_LINK_READ, { entry: 'entry-1' })).rejects.toThrow(
      'Länken finns inte längre i årshjulet.',
    );
  });

  test('an entry without a text says its last day, and the same scan twice makes one item', async () => {
    const w = world();
    const { text: _text, link: _link, ...bare } = SALARY;
    await w.operator.create(bare);
    await w.scan(maria);
    w.on('2026-12-12T09:00:00.000Z');
    await w.scan(maria);
    expect(w.cards(maria).map(c => c.summary)).toEqual(['En uppgift i årshjulet. Senast 20 december.']);
  });

  test('the item is resolved by the first scan after the last day, and the audit says so', async () => {
    const w = await seeded();
    await w.scan(maria);
    const [card] = w.cards(maria);
    w.on('2026-12-20T22:00:00.000Z');
    await w.scan(maria);
    expect(w.cards(maria)[0]!.state).toBe('open');
    w.on('2026-12-21T06:00:00.000Z');
    await w.scan(maria);
    expect(w.cards(maria)).toMatchObject([{ id: card!.id, state: 'handled' }]);
    expect(w.store.audit.filter(a => a.action === 'thread.source_resolved')).toMatchObject([
      { actor: 'system:refresh', subject: `thread:${card!.id}` },
    ]);
  });

  test('a reworded entry rewrites the item, and a moved last day brings it back as changed', async () => {
    const w = await seeded();
    await w.scan(maria);
    const [card] = w.cards(maria);
    const entry = (await w.yearPlan.exportOrganisation(ORG)).entries.find(e => e.title === SALARY.title)!;
    w.on('2026-12-12T09:00:00.000Z');
    await w.operator.change(entry.id, entry.revision, { ...SALARY, title: 'Löneöversynen' });
    await w.scan(maria);
    expect(w.cards(maria)).toMatchObject([{ id: card!.id, title: 'Löneöversynen', deadline: '2026-12-20' }]);
    expect(w.store.audit.filter(a => a.action === 'thread.refreshed').map(a => a.details)).toEqual([
      { materialChange: false, connector: 'clew' },
    ]);
    w.on('2026-12-13T09:00:00.000Z');
    await w.operator.change(entry.id, entry.revision + 1, {
      ...SALARY,
      title: 'Löneöversynen',
      time: { kind: 'period', from: '2026-12-01', to: '2026-12-18' },
    });
    await w.scan(maria);
    expect(w.cards(maria)).toMatchObject([{ id: card!.id, state: 'open', deadline: '2026-12-18' }]);
    expect(w.store.audit.filter(a => a.action === 'thread.refreshed').at(-1)!.details).toEqual({
      materialChange: true,
      connector: 'clew',
    });
  });

  test('the next occurrence of a recurring entry is a new item', async () => {
    const w = world('2026-12-02T09:00:00.000Z');
    await w.operator.create({
      title: 'Attestera månadens fakturor',
      time: { kind: 'monthly', day: 1, days: 5 },
      showDaysBefore: 0,
      audience: { unitId: null },
      focus: true,
    });
    await w.scan(maria);
    w.on('2026-12-10T09:00:00.000Z');
    await w.scan(maria);
    w.on('2027-01-02T09:00:00.000Z');
    await w.scan(maria);
    expect(w.cards(maria).map(c => [c.state, c.deadline])).toEqual([
      ['handled', '2026-12-05'],
      ['open', '2027-01-05'],
    ]);
  });
});
