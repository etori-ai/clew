import { describe, expect, test } from 'bun:test';
import type { EntityList, EntityRef, EntityRows, EntitySource, View, ViewField } from '@clew/contracts';
import {
  answerOf,
  byNeed,
  cardLinkTexts,
  lensSummary,
  markText,
  marksFor,
  pageAsked,
  pageOf,
  pageSet,
  peopleLine,
  rowOf,
  silentOf,
  silentText,
  sizeAsked,
  sourcesRead,
  staffReads,
  valueCounts,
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
  groups: [{ id: 'unit-skola', label: 'Bergsåkers skola', entities: people }],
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
  test('under a lens a state that needs the reader comes first, then another field that does, then the rest, then nobody the source knows', () => {
    // Karin's talk is missing; Erik's risk and Johan's late points need the reader in another field; directory order within.
    // A source's row is found by the person's user name, whatever their id.
    expect(byNeed(people, lens, answerOf(rows, false)).map(p => p.sourceKey)).toEqual([
      'karin',
      'erik',
      'johan',
      'anna',
      'maria',
      'omar',
    ]);
    // An alert in the state goes before a warning in it.
    const alarmed: View = {
      ...view,
      fields: [{ ...state!, tones: { ...state!.tones, Akut: 'alert' } }, ...view.fields.slice(1)],
    };
    const akut = { ...rows, rows: [...rows.rows.filter(r => r.key !== 'maria'), { key: 'maria', state: 'Akut' }] };
    expect(
      byNeed(people, { ...lens, view: alarmed }, answerOf(akut, false))
        .map(p => p.sourceKey)
        .slice(0, 2),
    ).toEqual(['maria', 'karin']);
    // The compact field is not drawn under the lens, so it does not sort a row up by itself.
    const onlyNext = {
      ...rows,
      rows: [
        { key: 'anna', state: 'Bokat', next: 'Inte bokat' },
        { key: 'erik', state: 'Bokat' },
      ],
    };
    expect(byNeed(people.slice(0, 2), lens, answerOf(onlyNext, false)).map(p => p.sourceKey)).toEqual(['anna', 'erik']);
  });
  test('a lens counts only people it covers, once across units, keeping unknown distinct from no warnings', () => {
    const groups = [...list.groups, { ...list.groups[0]!, entities: [people[1]!] }];
    const data = { ...rows, rows: [...rows.rows, { key: 'outside', risk: 'Hög' }] };
    const summary = lensSummary(lens, answerOf(data, false), groups);
    expect(summary?.rows).toEqual(rows.rows);
    expect(summary).toMatchObject({ marked: 3, tone: 'alert' });
    const calm = { ...rows, rows: rows.rows.filter(r => r.key === 'maria') };
    expect(lensSummary(lens, answerOf(calm, false), groups)).toEqual({ rows: calm.rows, marked: 0, tone: null });
    expect(lensSummary(lens, answerOf({ ...rows, rows: [] }, false), groups)?.rows).toEqual([]);
    expect(lensSummary(lens, answerOf({ ...rows, status: 'unavailable', rows: [] }, false), groups)).toBeNull();
  });
  test('the counts per state put what is done first, then the plain, then what needs the reader, and leave out what no row has', () => {
    expect(valueCounts(view, rows.rows)).toBe('1 hållet, 3 bokat, 1 saknas');
    expect(
      valueCounts(
        view,
        rows.rows.filter(r => r.state === 'Bokat'),
      ),
    ).toBe('3 bokat');
    expect(valueCounts(presence.view, [{ key: 'a', presence: 'I tjänst' }])).toBe('1 i tjänst');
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
    // Board Personal: the unit first, then how many.
    expect(peopleLine(list.groups)).toBe('Bergsåkers skola\u00a0· 6 medarbetare');
    // Anna is assigned to both units but remains one person in the register.
    expect(
      peopleLine([...list.groups, { id: 'u2', label: 'Fritids', entities: [person('anna'), person('lena')] }]),
    ).toBe('2 enheter\u00a0· 7 medarbetare');
  });
});

describe('the pages of a unit', () => {
  /** A unit of `n` people, named by the unit and their place in it. */
  const unit = (id: string, n: number) => ({
    id,
    label: id,
    entities: Array.from({ length: n }, (_, i) => person(`${id}-${i + 1}`)),
  });
  const range = (id: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${id}-${from + i}`);
  const keys = (page: { people: Array<{ sourceKey: string }> }) => page.people.map(p => p.sourceKey);
  const asked = (query: string, unitId: string, alone: boolean) => pageAsked(new URLSearchParams(query), unitId, alone);
  const written = (query: string, unitId: string, alone: boolean, page: number) => {
    const params = new URLSearchParams(query);
    pageSet(params, unitId, alone, page);
    return params.toString();
  };

  test('the size is twenty unless the address asks for fifty or a hundred', () => {
    const size = (query: string) => sizeAsked(new URLSearchParams(query));
    expect(size('')).toBe(20);
    expect(size('size=50&page=3')).toBe(50);
    expect(size('size=100')).toBe(100);
    for (const value of ['7', '0', '21', 'all', '']) expect(size(`size=${value}`)).toBe(20);
  });
  test('one unit on the page is asked for by the number alone', () => {
    expect(asked('', 'a', true)).toBe(1);
    expect(asked('page=3', 'a', true)).toBe(3);
    // Named, it is still the unit's page; another unit's is not.
    expect(asked('page=a:4', 'a', true)).toBe(4);
    expect(asked('page=b:4', 'a', true)).toBe(1);
    for (const page of ['0', '-2', '1.5', 'abc', '']) expect(asked(`page=${page}`, 'a', true)).toBe(1);
  });
  test('among several units each is asked for by its own name, and the number alone is nobody’s', () => {
    const query = 'page=a:3&page=b:2';
    expect(asked(query, 'a', false)).toBe(3);
    expect(asked(query, 'b', false)).toBe(2);
    expect(asked(query, 'c', false)).toBe(1);
    expect(asked('page=3', 'a', false)).toBe(1);
    // A unit's id may hold a colon: the page is what follows the last one.
    expect(asked('page=org:7:2', 'org:7', false)).toBe(2);
    for (const page of ['a:0', 'a:x', 'a:', 'a:1.5']) expect(asked(`page=${page}`, 'a', false)).toBe(1);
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
  test('a page is twenty of the unit’s people, and says where its first stands in the unit', () => {
    const a = unit('a', 45);
    const first = pageOf(a, 1, 20);
    expect({ page: first.page, pages: first.pages, first: first.first }).toEqual({ page: 1, pages: 3, first: 1 });
    expect(keys(first)).toEqual(range('a', 1, 20));
    const last = pageOf(a, 3, 20);
    expect({ page: last.page, first: last.first }).toEqual({ page: 3, first: 41 });
    expect(keys(last)).toEqual(range('a', 41, 45));
    // The unit a page belongs to is the unit as the register holds it, so its card still counts everybody on it.
    expect(last.group.entities).toHaveLength(45);
    // A larger page draws the unit whole.
    expect(keys(pageOf(a, 1, 50))).toEqual(range('a', 1, 45));
    expect(pageOf(a, 1, 50).pages).toBe(1);
  });
  test('every unit is cut on its own: a small one stands whole beside a large one on its tenth page', () => {
    const [small, large] = [unit('small', 3), unit('large', 400)];
    expect(keys(pageOf(small, asked('page=large:10', 'small', false), 20))).toEqual(range('small', 1, 3));
    expect(keys(pageOf(large, asked('page=large:10', 'large', false), 20))).toEqual(range('large', 181, 200));
  });
  test('a page that is not there is the nearest one that is, never an empty page', () => {
    const a = unit('a', 45);
    expect(pageOf(a, 9, 20).page).toBe(3);
    expect(keys(pageOf(a, 9, 20))).toEqual(range('a', 41, 45));
    expect(pageOf(a, 0, 20).page).toBe(1);
    // A search that leaves three people is read from its one page, whatever page the address still names.
    expect(keys(pageOf(unit('a', 3), 3, 20))).toEqual(range('a', 1, 3));
    // A unit with nobody on it is one page with nobody: its card says so.
    expect(pageOf(unit('empty', 0), 2, 20)).toMatchObject({ page: 1, pages: 1, people: [], first: 1 });
  });
  test('a lens orders the whole unit before its pages are cut, so the first page holds who needs the reader most', () => {
    // In the directory's order Karin is fourth; her missing talk puts her first under the lens, on the first page.
    const school = {
      id: 'unit-skola',
      label: 'Bergsåkers skola',
      entities: byNeed(people, lens, answerOf(rows, false)),
    };
    expect(keys(pageOf(school, 1, 2))).toEqual(['karin', 'erik']);
    expect(keys(pageOf(school, 3, 2))).toEqual(['maria', 'omar']);
    expect(pageOf(school, 3, 2).first).toBe(5);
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
