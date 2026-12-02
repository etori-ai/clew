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
  peopleLine,
  rowOf,
  silentOf,
  silentText,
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

describe('the pages of the register', () => {
  /** A unit of `n` people, named by the unit and their place in it. */
  const unit = (id: string, n: number) => ({
    id,
    label: id,
    entities: Array.from({ length: n }, (_, i) => person(`${id}-${i + 1}`)),
  });
  const drawn = (page: ReturnType<typeof pageOf<ReturnType<typeof unit>>>) =>
    page.parts.map(part => [part.group.id, part.first, part.people.map(p => p.sourceKey)] as const);
  const range = (id: string, from: number, to: number) =>
    Array.from({ length: to - from + 1 }, (_, i) => `${id}-${from + i}`);

  test('the address asks for a page and a size, and anything it cannot mean is the first page of twenty', () => {
    const asked = (query: string) => pageAsked(new URLSearchParams(query));
    expect(asked('')).toEqual({ page: 1, size: 20 });
    expect(asked('page=3&size=50')).toEqual({ page: 3, size: 50 });
    expect(asked('size=100&unit=u1')).toEqual({ page: 1, size: 100 });
    for (const page of ['0', '-2', '1.5', 'abc', '']) expect(asked(`page=${page}`).page).toBe(1);
    for (const size of ['7', '0', '21', 'all', '']) expect(asked(`size=${size}`).size).toBe(20);
  });
  test('a page is twenty places of the one list, and a unit larger than a page continues on the next', () => {
    const groups = [unit('a', 25), unit('b', 30)];
    const first = pageOf(groups, 1, 20);
    expect({ page: first.page, pages: first.pages, places: first.places }).toEqual({ page: 1, pages: 3, places: 55 });
    expect(drawn(first)).toEqual([['a', 1, range('a', 1, 20)]]);
    // The rest of the first unit, then the next unit under its own heading, each saying where its rows stand in it.
    expect(drawn(pageOf(groups, 2, 20))).toEqual([
      ['a', 21, range('a', 21, 25)],
      ['b', 1, range('b', 1, 15)],
    ]);
    expect(drawn(pageOf(groups, 3, 20))).toEqual([['b', 16, range('b', 16, 30)]]);
    // The unit a part belongs to is the unit as the register holds it, so its card still counts everybody on it.
    expect(pageOf(groups, 3, 20).parts[0]!.group.entities).toHaveLength(30);
    // A larger page draws both units whole.
    expect(drawn(pageOf(groups, 1, 100))).toEqual([
      ['a', 1, range('a', 1, 25)],
      ['b', 1, range('b', 1, 30)],
    ]);
  });
  test('a list that fits a page is one page, drawn as it is', () => {
    const groups = [unit('a', 3), unit('b', 2)];
    const page = pageOf(groups, 1, 20);
    expect({ page: page.page, pages: page.pages, places: page.places }).toEqual({ page: 1, pages: 1, places: 5 });
    expect(page.parts.map(part => part.people)).toEqual(groups.map(g => g.entities));
    expect(pageOf([], 1, 20)).toEqual({ page: 1, pages: 1, places: 0, parts: [] });
  });
  test('a page that is not there is the nearest one that is, never an empty page', () => {
    const groups = [unit('a', 45)];
    expect(pageOf(groups, 9, 20).page).toBe(3);
    expect(drawn(pageOf(groups, 9, 20))).toEqual([['a', 41, range('a', 41, 45)]]);
    expect(pageOf(groups, 0, 20).page).toBe(1);
    // A search that leaves three people is read from its one page, whatever page the address still names.
    expect(drawn(pageOf([unit('a', 3)], 3, 20))).toEqual([['a', 1, range('a', 1, 3)]]);
  });
  test('a unit with nobody on it is one place, so its card is drawn once, where the unit stands', () => {
    const groups = [unit('a', 2), unit('empty', 0), unit('b', 2)];
    expect(pageOf(groups, 1, 2).places).toBe(5);
    expect(drawn(pageOf(groups, 1, 2))).toEqual([['a', 1, ['a-1', 'a-2']]]);
    expect(drawn(pageOf(groups, 2, 2))).toEqual([
      ['empty', 1, []],
      ['b', 1, ['b-1']],
    ]);
    expect(drawn(pageOf(groups, 3, 2))).toEqual([['b', 2, ['b-2']]]);
  });
  test('a person listed on two units has a place in each, as they have a row in each', () => {
    const groups = [
      { id: 'a', label: 'a', entities: [person('anna')] },
      { id: 'b', label: 'b', entities: [person('anna'), person('lena')] },
    ];
    expect(pageOf(groups, 1, 20).places).toBe(3);
    expect(drawn(pageOf(groups, 2, 2))).toEqual([['b', 2, ['lena']]]);
  });
  test('a lens orders the whole unit before its pages are cut, so the first page holds who needs the reader most', () => {
    // In the directory's order Karin is fourth; her missing talk puts her first under the lens, on the first page.
    const byneed = [
      { id: 'unit-skola', label: 'Bergsåkers skola', entities: byNeed(people, lens, answerOf(rows, false)) },
    ];
    expect(drawn(pageOf(byneed, 1, 2))).toEqual([['unit-skola', 1, ['karin', 'erik']]]);
    expect(drawn(pageOf(byneed, 3, 2))).toEqual([['unit-skola', 5, ['maria', 'omar']]]);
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
