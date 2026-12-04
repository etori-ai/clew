import { describe, expect, test } from 'bun:test';
import type { EntityGroup, EntityList, EntityRef, EntityRows, EntitySource, View, ViewField } from '@clew/contracts';
import {
  answerOf,
  cardLinkTexts,
  markText,
  marksFor,
  pageAsked,
  pageSet,
  peopleLine,
  rowOf,
  selectOf,
  silentOf,
  silentText,
  sizeAsked,
  sourcesRead,
  staffPages,
  staffReads,
  unitPage,
  valueCounts,
  wordsAsked,
  type Answer,
} from '../src/pages/staff-model';
import { compactField, groupFields, rowGroups, wholeRow } from '../src/view-fields';

/**
 * Personal (D97): a lens over five people, as the talks module declares its read about a person: the next talk is the
 * row in one value, the overdue points stand beside the open ones.
 */
const [state, next, open, overdue, risk]: ViewField[] = [
  { key: 'state', label: 'Samtal', format: 'status', tones: { Saknas: 'warn', Bokat: 'none', Hållet: 'ok' } },
  { key: 'next', label: 'Nästa samtal', format: 'status', tones: { 'Inte bokat': 'warn' }, compact: true },
  { key: 'open', label: 'Åtgärdspunkter' },
  { key: 'overdue', label: 'Försenade', format: 'status', tones: { '*': 'warn' }, beside: true },
  { key: 'risk', label: 'Risk', format: 'status', tones: { Hög: 'alert' } },
];
const view: View = { kind: 'list', title: 'state', fields: [state!, next!, open!, overdue!, risk!] };
const presenceField: ViewField = {
  key: 'presence',
  label: 'Närvaro',
  format: 'status',
  tones: { 'Sjuk · dag 1': 'none' },
};
const lens: EntitySource = {
  capability: 'talks.person',
  connector: 'talks',
  source: 'Utvecklingssamtal',
  title: 'Utvecklingssamtal',
  view,
  page: { title: 'Öppna samtalet', href: '?talk={id}' },
};
const presence: EntitySource = {
  capability: 'hr.person',
  connector: 'hr',
  source: 'Personalsystemet',
  title: 'Frånvaro',
  view: { kind: 'list', title: 'presence', fields: [presenceField] },
};
/** A person as the list gives them (D122): Clew's key is their id, and a source's rows name them by user name. */
const person = (userName: string): EntityRef => ({
  kind: 'person',
  key: 'p-' + userName,
  sourceKey: userName,
  name: userName,
  id: 'p-' + userName,
});
const people = ['anna', 'erik', 'johan', 'karin', 'maria', 'omar'].map(person);
const rows: EntityRows = {
  capability: lens.capability,
  status: 'ok',
  heading: 'Utvecklingssamtal 2026',
  rows: [
    { key: 'Anna', state: 'Bokat', next: 'mån 16 nov', open: 'Inga' },
    { key: 'erik', state: 'Bokat', next: 'tis 17 nov', open: '1 öppen', risk: 'Hög' },
    { key: 'johan', state: 'Bokat', next: 'tors 12 nov', open: '3 öppna', overdue: '2 försenade' },
    { key: 'karin', state: 'Saknas', next: 'Inte bokat', open: 'Inga' },
    { key: 'maria', state: 'Hållet', next: 'Hållet 4 nov', open: '2 öppna' },
  ],
};
const list: EntityList = {
  kind: 'person',
  attention: [],
  people: people.length,
  found: people.length,
  allGroups: [{ id: 'unit-skola', label: 'Bergsåkers skola', count: people.length }],
  groups: [
    {
      id: 'unit-skola',
      label: 'Bergsåkers skola',
      count: people.length,
      total: people.length,
      page: 1,
      entities: people,
    },
  ],
  columns: [
    { capability: presence.capability, source: presence.source, title: presence.title, field: presenceField },
    { capability: lens.capability, source: lens.source, title: lens.title, field: next! },
  ],
  lenses: [lens, presence],
  actions: [],
};
const answers = (talks: Answer, hr: Answer = answerOf({ capability: 'hr.person', status: 'ok', rows: [] }, false)) =>
  new Map<string, Answer>([
    [lens.capability, talks],
    [presence.capability, hr],
  ]);

describe('Personal (D97)', () => {
  test('a row is found by its key without regard to case, and a source that did not answer has none', () => {
    const answer = answerOf(rows, false);
    expect(rowOf(answer, 'anna')?.state).toBe('Bokat');
    expect(rowOf(answer, 'ANNA')?.state).toBe('Bokat');
    expect(rowOf(answerOf({ capability: 'x', status: 'timeout', rows: [] }, false), 'anna')).toBeUndefined();
    expect(answerOf(undefined, true).status).toBe('failed');
    expect(answerOf(undefined, false).status).toBe('pending');
  });
  test('the page reads every lens and every column once, lenses first', () => {
    expect(sourcesRead(list)).toEqual(['talks.person', 'hr.person']);
  });
  test('the counts per state put what is done first, then the plain, then what needs the reader, and leave out what no row has', () => {
    // The counts are the server's, over everybody (D161), in the order the source's rows came; the wording is the page's.
    const counted = [
      { value: 'Bokat', count: 3 },
      { value: 'Saknas', count: 1 },
      { value: 'Hållet', count: 1 },
    ];
    expect(valueCounts(view, counted)).toBe('1 hållet, 3 bokat, 1 saknas');
    expect(valueCounts(view, [{ value: 'Bokat', count: 1465 }])).toBe('1465 bokat');
    // A value the view names no tone for stands with the plain ones, after those it names.
    expect(valueCounts(view, [...counted, { value: 'Flyttat', count: 2 }])).toBe(
      '1 hållet, 3 bokat, 2 flyttat, 1 saknas',
    );
    expect(valueCounts(presence.view, [{ value: 'I tjänst', count: 1 }])).toBe('1 i tjänst');
    expect(valueCounts(view, [])).toBe('');
    // A title that is no status is not counted in words.
    expect(valueCounts({ ...view, title: 'open' }, [{ value: 'Inga', count: 2 }])).toBe('');
  });
  test('a mark of the title field carries its label; any other is the source’s words', () => {
    expect(markText(view, state!, 'Saknas')).toBe('Samtal saknas');
    expect(markText(view, overdue!, '2 försenade')).toBe('2 försenade');
  });
  test('marks are the fields that need the reader and are not a column already', () => {
    // "Inte bokat" in the column Nästa samtal already says it for the talk: no "Samtal saknas" beside it.
    expect(marksFor(list, answers(answerOf(rows, false)), 'karin')).toEqual([]);
    // Without that column the missing talk is a mark.
    const noColumn = { ...list, columns: list.columns.filter(c => c.capability !== lens.capability) };
    expect(marksFor(noColumn, answers(answerOf(rows, false)), 'karin').map(m => m.text)).toEqual([
      'Samtal saknas',
      'Inte bokat',
    ]);
    // A plain value in the column ("tors 12 nov") leaves the late points as a mark.
    expect(marksFor(list, answers(answerOf(rows, false)), 'johan').map(m => m.text)).toEqual(['2 försenade']);
    expect(marksFor(list, answers(answerOf(rows, false)), 'erik')).toEqual([
      { id: 'talks.person:risk', tone: 'alert', text: 'Hög' },
    ]);
    expect(marksFor(list, answers({ status: 'unavailable' }), 'karin')).toEqual([]);
  });
  test('the systems that did not answer are named once, in one sentence, a late one said as late', () => {
    expect(silentText([])).toBe('');
    expect(silentText([{ source: 'Personalsystemet', status: 'unavailable' }])).toBe('Personalsystemet svarade inte.');
    expect(
      silentText([
        { source: 'A', status: 'failed' },
        { source: 'B', status: 'unavailable' },
        { source: 'C', status: 'unavailable' },
        { source: 'D', status: 'timeout' },
      ]),
    ).toBe('A, B och C svarade inte. D svarade inte i tid.');
    const silent = silentOf(list, answers({ status: 'timeout' }, { status: 'unavailable' }), sourcesRead(list));
    expect(silent).toEqual([
      { source: 'Utvecklingssamtal', status: 'timeout' },
      { source: 'Personalsystemet', status: 'unavailable' },
    ]);
    expect(silentOf(list, answers({ status: 'pending' }), sourcesRead(list))).toEqual([]);
  });
  test('"Just nu" links the cards that wait for the reader and the proposals, to the one card when there is one', () => {
    const withCards: EntityList = {
      ...list,
      // By Clew's key, the person's id (D122), compared exactly.
      attention: [
        { key: 'p-erik', act: 1, proposals: 0, threadId: 't-erik' },
        { key: 'p-johan', act: 2, proposals: 1 },
        { key: 'p-karin', act: 0, proposals: 1, threadId: 't-karin' },
      ],
    };
    expect(cardLinkTexts(withCards, 'p-erik')).toEqual([{ kind: 'act', text: '1 att agera på', threadId: 't-erik' }]);
    expect(cardLinkTexts(withCards, 'P-ERIK')).toEqual([]);
    expect(cardLinkTexts(withCards, 'erik')).toEqual([]);
    expect(cardLinkTexts(withCards, 'p-johan')).toEqual([
      { kind: 'act', text: '2 att agera på' },
      { kind: 'proposal', text: '1 förslag' },
    ]);
    expect(cardLinkTexts(withCards, 'p-karin')).toEqual([{ kind: 'proposal', text: '1 förslag', threadId: 't-karin' }]);
    expect(cardLinkTexts(withCards, 'p-anna')).toEqual([]);
  });
  test('the count line names the unit, or how many units there are', () => {
    // Board Personal: the unit first, then how many. The number is the server's: everybody, each once (D161).
    expect(peopleLine(list.allGroups, list.people)).toBe('Bergsåkers skola\u00a0· 6 medarbetare');
    // Anna is assigned to both units but remains one person in the register.
    expect(peopleLine([...list.allGroups, { label: 'Fritids' }], 7)).toBe('2 enheter\u00a0· 7 medarbetare');
  });
});

describe('what the address asks the server for (D161)', () => {
  const select = (query: string, words = '') => selectOf(new URLSearchParams(query), words);
  const written = (query: string, unitId: string, alone: boolean, page: number) => {
    const params = new URLSearchParams(query);
    pageSet(params, unitId, alone, page);
    return params.toString();
  };
  /** A unit's page as the server answers it: `total` people after the search, this page's people in `entities`. */
  const group = (page: number, entities: number, total: number): EntityGroup => ({
    id: 'a',
    label: 'A',
    count: 268,
    total,
    page,
    entities: Array.from({ length: entities }, (_, i) => person(`a-${i + 1}`)),
  });

  test('the size is twenty unless the address asks for fifty or a hundred', () => {
    const size = (query: string) => sizeAsked(new URLSearchParams(query));
    expect(size('')).toBe(20);
    expect(size('size=50&page=3')).toBe(50);
    expect(size('size=100')).toBe(100);
    for (const value of ['7', '0', '21', 'all', '']) expect(size(`size=${value}`)).toBe(20);
  });
  test('an address that narrows nothing asks for nothing: the first twenty of every unit', () => {
    expect(select('')).toEqual({});
    // The first page, twenty at a time and no words are what the server answers unasked.
    expect(select('page=1&size=20', '   ')).toEqual({});
    expect(select('size=7&page=0&page=a:1&page=abc')).toEqual({});
    expect(select('show=x&page=:2&unit=' + 'a'.repeat(257))).toEqual({});
    expect(select('page=1000001')).toEqual({ page: 1_000_000 });
  });
  test('the tab, the unit, the size and the pages are asked for as the address says them', () => {
    expect(select('show=talks.person&unit=a&size=50&page=3')).toEqual({
      lens: 'talks.person',
      group: 'a',
      size: 50,
      page: 3,
    });
    // Each unit past its first page by its own name; a unit's id may hold a colon, the page follows the last one.
    expect(select('page=a:3&page=org:7:2&page=b:1')).toEqual({
      pages: [
        { group: 'a', page: 3 },
        { group: 'org:7', page: 2 },
      ],
    });
    // A unit named twice is asked for once, as its first mention says; so is the number alone.
    expect(select('page=a:3&page=a:5&page=2&page=4')).toEqual({ page: 2, pages: [{ group: 'a', page: 3 }] });
    for (const page of ['a:0', 'a:x', 'a:', 'a:1.5', '-2', '1.5']) expect(select(`page=${page}`)).toEqual({});
  });
  test('the words of a search go to the server with the rest, so it looks through everybody and not through a page', () => {
    expect(select('page=3&size=50', '  Anna   Lind ')).toEqual({ words: 'Anna Lind', size: 50, page: 3 });
    expect(wordsAsked('  anna\t lind\n')).toBe('anna lind');
    expect(wordsAsked('   ')).toBe('');
    // Never more than the server takes.
    expect(wordsAsked('a'.repeat(300))).toHaveLength(100);
    // The same list is asked for the same way, however the words were typed: one request, one cached answer.
    expect(select('', 'anna  lind')).toEqual(select('', ' anna lind '));
  });
  test('a step writes that unit’s page and leaves the others where they are; the first page is not written', () => {
    expect(written('', 'a', true, 2)).toBe('page=2');
    expect(written('page=2&size=50', 'a', true, 3)).toBe('size=50&page=3');
    expect(written('page=2&size=50', 'a', true, 1)).toBe('size=50');
    expect(written('', 'b', false, 2)).toBe('page=b%3A2');
    expect(written('page=a%3A3&page=b%3A2', 'b', false, 5)).toBe('page=a%3A3&page=b%3A5');
    expect(written('page=a%3A3&page=b%3A2', 'a', false, 1)).toBe('page=b%3A2');
    // The number alone belongs to a page that showed one unit: it goes when a unit among several is stepped.
    expect(written('page=4', 'a', false, 2)).toBe('page=a%3A2');
    // A unit shown alone has no other unit's page beside it.
    expect(written('unit=a&page=b%3A2', 'a', true, 3)).toBe('unit=a&page=3');
  });
  test('a page is drawn as the server cut it, and says where its first person stands among those the search leaves', () => {
    const first = unitPage(group(1, 20, 268), 20);
    expect({ page: first.page, first: first.first, people: first.people.length }).toEqual({
      page: 1,
      first: 1,
      people: 20,
    });
    // The fourteenth page of twenty is the last eight of 268; of fifty, the page starts at 101.
    expect(unitPage(group(14, 8, 268), 20)).toMatchObject({ page: 14, first: 261 });
    expect(unitPage(group(3, 50, 268), 50).first).toBe(101);
    // The unit keeps what it holds and what the search leaves, so its card and its pager count from the server's numbers.
    const searched = unitPage(group(1, 3, 3), 20);
    expect([searched.group.count, searched.group.total, searched.people.length]).toEqual([268, 3, 3]);
  });
  test('a pager stands on the page the reader stepped to, as the server will read it, and never past the last', () => {
    // The page drawn and the page asked for are the same until a step is on its way.
    expect(unitPage(group(1, 20, 268), 20)).toMatchObject({ page: 1, asked: 1, first: 1 });
    // A step to the second page: the first page's people stand, counted from 1, and the pager is on the second.
    expect(unitPage(group(1, 20, 268), 20, 2)).toMatchObject({ page: 1, asked: 2, first: 1 });
    // An address past the last page is the last page, as the server answers it; none before the first.
    expect(unitPage(group(14, 8, 268), 20, 99).asked).toBe(14);
    expect(unitPage(group(1, 20, 268), 50, 99).asked).toBe(6);
    expect(unitPage(group(1, 20, 268), 20, 0).asked).toBe(1);
    expect(unitPage(group(1, 0, 0), 20, 3).asked).toBe(1);
    // The page named for the unit; the number alone where one unit is drawn; the first for any other unit.
    const several = select('page=a%3A3&page=b%3A2');
    expect([pageAsked(several, 'a', false), pageAsked(several, 'b', false), pageAsked(several, 'c', false)]).toEqual([
      3, 2, 1,
    ]);
    const alone = select('page=4');
    expect([pageAsked(alone, 'a', true), pageAsked(alone, 'a', false)]).toEqual([4, 1]);
    expect(pageAsked(select(''), 'a', true)).toBe(1);
  });
  test('a stepped page takes the place of its own unit alone: by the unit, never by where a group stands in an answer', () => {
    const unit = (id: string, page: number, names: string[]): EntityGroup => ({
      id,
      label: id,
      count: 40,
      total: 40,
      page,
      entities: names.map(person),
    });
    const waits = (userName: string) => ({ key: 'p-' + userName, act: 1, proposals: 0 });
    const answer = (groups: EntityGroup[]): EntityList => {
      const drawn = groups.flatMap(g => g.entities.map(e => e.sourceKey));
      return {
        ...list,
        people: 80,
        found: 80,
        allGroups: ['a', 'b'].map(id => ({ id, label: id, count: 40 })),
        groups,
        attention: drawn.map(waits),
        lens: {
          capability: lens.capability,
          status: 'ok',
          rows: drawn.map(key => ({ key, state: 'Bokat' })),
          summary: { capability: lens.capability, status: 'ok', of: 80, covered: 80, marked: 0, values: [] },
        },
      };
    };
    const base = answer([unit('a', 1, ['anna']), unit('b', 1, ['erik'])]);
    expect(staffPages(base, new Map())).toBe(base);
    // The second page of unit b, answered alone as it was asked for.
    const stepped = staffPages(base, new Map([['b', answer([unit('b', 2, ['karin'])])]]))!;
    expect(stepped.groups.map(g => [g.id, g.page, g.entities.map(e => e.name)])).toEqual([
      ['a', 1, ['anna']],
      ['b', 2, ['karin']],
    ]);
    // What "Just nu" and the lens say follow the people drawn: Erik left with the first page.
    expect(stepped.attention.map(a => a.key)).toEqual(['p-anna', 'p-karin']);
    expect(stepped.lens!.rows.map(r => r.key)).toEqual(['anna', 'karin']);
    // An answer that draws every unit (the unit asked for narrowed nothing) gives its page of b and nothing of a.
    const wide = staffPages(base, new Map([['b', answer([unit('a', 1, ['johan']), unit('b', 2, ['karin'])])]]))!;
    expect(wide.groups.map(g => [g.id, g.page, g.entities.map(e => e.name)])).toEqual([
      ['a', 1, ['anna']],
      ['b', 2, ['karin']],
    ]);
    expect(wide.attention.map(a => a.key)).toEqual(['p-anna', 'p-karin']);
    expect(wide.lens!.rows.map(r => r.key)).toEqual(['anna', 'karin']);
    // An answer without the unit leaves the unit's first page, with what was read for it.
    const without = staffPages(base, new Map([['b', answer([unit('a', 1, ['johan'])])]]))!;
    expect(without.groups).toEqual(base.groups);
    expect(without.attention.map(a => a.key)).toEqual(['p-anna', 'p-erik']);
    // Reads that disagree about what the list is are not combined: the page asks for the whole selection.
    expect(staffPages(base, new Map([['b', { ...answer([unit('b', 2, ['karin'])]), people: 79 }]]))).toBeUndefined();
  });
});

describe('the whole row and the row in one value (D97)', () => {
  test('a field beside another shares its cell, the compact one is left out, and the first of each cell names it', () => {
    const groups = rowGroups(view.kind === 'list' ? view.fields : []);
    expect(groups.map(g => groupFields(g).map(f => f.key))).toEqual([['state'], ['open', 'overdue'], ['risk']]);
    expect(groups.map(g => g.lead.label)).toEqual(['Samtal', 'Åtgärdspunkter', 'Risk']);
    expect(compactField(view.kind === 'list' ? view.fields : [])?.key).toBe('next');
    expect(wholeRow(view.kind === 'list' ? view.fields : []).map(f => f.key)).toEqual([
      'state',
      'open',
      'overdue',
      'risk',
    ]);
  });
  test('a field beside one that is left out starts its own cell, and a declared title is always its own cell', () => {
    const [a, b, c] = [
      { key: 'a', label: 'A', compact: true as const },
      { key: 'b', label: 'B', beside: true as const },
      { key: 'c', label: 'C', beside: true as const },
    ];
    expect(rowGroups([a, b, c]).map(g => groupFields(g).map(f => f.key))).toEqual([['b', 'c']]);
    const title = { key: 't', label: 'T' };
    expect(
      rowGroups([{ key: 'x', label: 'X' }, { ...title, beside: true as const }, c], { lead: 't' }).map(g =>
        groupFields(g).map(f => f.key),
      ),
    ).toEqual([['x'], ['t', 'c']]);
  });
});

describe('what Medarbetare shows, as the reads the assistant could make for it (D141 rule 4)', () => {
  const field: ViewField = { key: 'state', label: 'Samtal' };
  const view: View = { kind: 'list', title: 'state', fields: [field] };
  const lens = (capability: string, source: string, overviews?: string[], own = false): EntitySource => ({
    capability,
    connector: capability.split('.')[0]!,
    source,
    title: source === 'Utvecklingssamtal' ? 'Utvecklingssamtal' : 'Frånvaro',
    view,
    ...(overviews ? { overviews } : {}),
    ...(own ? { own: true as const } : {}),
  });
  test('the people, then each column through its lens’s overviews; a column with none is a read the assistant cannot make', () => {
    const talks = lens('talks.person', 'Utvecklingssamtal', ['talks.talks'], true);
    const presence = lens('hr.presence', 'Personalsystemet');
    const reads = staffReads({
      lenses: [talks, presence],
      columns: [
        { capability: 'talks.person', source: 'Utvecklingssamtal', title: 'Utvecklingssamtal', field, own: true },
        { capability: 'hr.presence', source: 'Personalsystemet', title: 'Frånvaro', field },
        // A column whose read is no lens: the list carries no overview for it.
        { capability: 'qlik.person', source: 'Qlik', title: 'Sjukfrånvaro', field },
      ],
    });
    expect(reads).toEqual([
      { capability: 'people.reports', own: true, label: 'Medarbetare' },
      {
        capability: 'talks.talks',
        source: 'Utvecklingssamtal',
        own: true,
        label: 'Utvecklingssamtal',
        about: 'talks.person',
      },
      { capability: null, source: 'Personalsystemet', own: false, label: 'Frånvaro', about: 'hr.presence' },
      { capability: null, source: 'Qlik', own: false, label: 'Sjukfrånvaro', about: 'qlik.person' },
    ]);
  });
  test('with no columns, the people alone', () => {
    expect(staffReads({ lenses: [], columns: [] })).toEqual([
      { capability: 'people.reports', own: true, label: 'Medarbetare' },
    ]);
  });
});
