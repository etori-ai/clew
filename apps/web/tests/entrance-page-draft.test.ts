import { describe, expect, test } from 'bun:test';
import { checkContract } from '@clew/contracts';
import {
  EntranceDocumentSchema,
  type EntranceDocument,
  type EntrancePage,
  type EntrancePageEntry,
} from '@clew/contracts/entrances';
import { keysOf, newKey } from '../src/pages/admin/entrance-draft';
import {
  ADDABLE,
  ADD_WORDS,
  ONE_RIGHT,
  addEntry,
  addEntryProblem,
  addPage,
  addPageProblem,
  changeEntry,
  changePage,
  draftPreview,
  entryProblem,
  entrySummary,
  firstWords,
  idMaker,
  idsOf,
  moveById,
  moveEntry,
  newEntry,
  pageByKey,
  pageBySlug,
  pageProblem,
  placeWords,
  pointerWords,
  pointersTo,
  removeEntry,
  removePage,
  roleWords,
  withScoring,
  type Entry,
} from '../src/pages/admin/entrance-page-draft';
import { cardOffersHref, exportHref, pageEditorHref } from '../src/pages/admin/entrance-address';

/**
 * A guidance page's draft as its editor changes it (D165 step 2): each change a new document that the contract takes,
 * the one given untouched; ids unique within the page and keys across the document; the browser's check in the
 * server's own words; and the page as the reader's page will get it, which the editor's canvas draws.
 */
const page = (): EntrancePage => ({
  key: 'page-a',
  slug: 'kom-igang',
  title: 'Kom igång',
  blocks: [
    { kind: 'text', id: 'text-a', text: 'Hej.' },
    { kind: 'part', id: 'part-a', heading: 'Första veckan', short: 'Veckan' },
    {
      kind: 'cards',
      id: 'cards-a',
      cards: [
        { id: 'card-a', title: 'Plan' },
        { id: 'card-b', item: { kind: 'view', key: 'item-budget', capability: 'finance.budget' } },
        { id: 'card-c', item: { kind: 'page', key: 'item-to-b', page: 'page-b' } },
      ],
    },
  ],
});
const doc = (): EntranceDocument => ({
  name: 'Chefer',
  audience: { mode: 'all' },
  views: [
    {
      key: 'view-a',
      name: 'Chef',
      opensFirstFor: { mode: 'all' },
      sections: [
        { key: 'section-a', heading: 'Ny som chef', items: [{ kind: 'page', key: 'item-a', page: 'page-a' }] },
      ],
    },
  ],
  pages: [page(), { key: 'page-b', slug: 'rehab', title: 'Rehabilitering', blocks: [] }],
});
const valid = (document: EntranceDocument) => expect(checkContract(EntranceDocumentSchema, document)).toBe(true);
/** Bytes that count up from `start`, so every draw differs and a test can name what it gives. */
const counting = (start = 0) => {
  let n = start;
  return (count: number) => Uint8Array.from({ length: count }, () => n++ % 256);
};
const blocksOf = (document: EntranceDocument, key = 'page-a') => pageByKey(document, key)!.blocks;

describe('pages', () => {
  test('a new page is made with its card in the section, one change, and its keys are unlike every other', () => {
    const before = doc();
    const taken = keysOf(before);
    // The pages' keys and those of their cards' items are the document's too.
    expect([...taken]).toEqual(
      expect.arrayContaining(['view-a', 'section-a', 'item-a', 'page-a', 'page-b', 'item-budget', 'item-to-b']),
    );
    const key = newKey('page', taken, counting());
    expect(key).toMatch(/^page-[a-z0-9]{6}$/);
    const after = addPage(
      before,
      { key, slug: ' kvalitet ', title: ' Kvalitet ' },
      { section: 'section-a', itemKey: 'item-new', line: ' Kort om kvalitet ' },
    );
    valid(after);
    expect(pageBySlug(after, 'kvalitet')).toEqual({ key, slug: 'kvalitet', title: 'Kvalitet', blocks: [] });
    expect(after.views[0]!.sections[0]!.items.at(-1)).toEqual({
      kind: 'page',
      key: 'item-new',
      page: key,
      line: 'Kort om kvalitet',
    });
    expect(before.pages).toHaveLength(2);
    // Without a place the page stands in no view, which the contract allows.
    valid(addPage(before, { key: 'page-c', slug: 'c', title: 'C' }));
  });
  test("a page's title, line and address, checked first in the server's words", () => {
    const changed = changePage(doc(), 'page-a', { title: ' Ny rubrik ', line: '', slug: 'ny-adress' });
    valid(changed);
    expect(pageByKey(changed, 'page-a')).toMatchObject({ title: 'Ny rubrik', slug: 'ny-adress' });
    expect(pageByKey(changed, 'page-a')!.line).toBeUndefined();
    expect(pageProblem(doc(), 'page-a', { title: ' ', slug: 'a' })).toEqual({
      field: 'title',
      message: 'Ge varje sida en rubrik.',
    });
    expect(pageProblem(doc(), 'page-a', { title: 'A', slug: 'Två ord' })?.field).toBe('slug');
    expect(pageProblem(doc(), 'page-a', { title: 'A', slug: 'rehab' })).toEqual({
      field: 'slug',
      message: 'Två sidor i ingången har samma adress.',
    });
    expect(pageProblem(doc(), 'page-a', { title: 'A', slug: 'kom-igang' })).toBeUndefined();
    expect(addPageProblem(doc(), 'section-a')).toBeUndefined();
    expect(addPageProblem(doc(), 'section-gone')).toBe('Avsnittet finns inte längre.');
  });
  test('a page removed takes every card that leads to it with it, and a group left with none', () => {
    const before = doc();
    const pointers = pointersTo(before, 'page-b');
    expect(pointers).toEqual([{ kind: 'card', page: 'Kom igång' }]);
    expect(pointerWords(pointers)).toBe('Kortet som leder till den tas bort med den: på sidan Kom igång.');
    expect(pointerWords(pointersTo(before, 'page-a'))).toBe(
      'Kortet som leder till den tas bort med den: i Chef › Ny som chef.',
    );
    expect(pointerWords([])).toBe('Inget kort leder till den.');
    const after = removePage(before, 'page-b');
    valid(after);
    expect(blocksOf(after)[2]).toMatchObject({ kind: 'cards', cards: [{ id: 'card-a' }, { id: 'card-b' }] });
    const gone = removePage(before, 'page-a');
    valid(gone);
    expect(gone.views[0]!.sections[0]!.items).toEqual([]);
    // A group whose only card led to the page goes with it.
    const lone: EntranceDocument = {
      ...before,
      pages: [
        {
          ...page(),
          blocks: [
            { kind: 'cards', id: 'cards-a', cards: [{ id: 'c', item: { kind: 'page', key: 'k', page: 'page-b' } }] },
          ],
        },
        before.pages![1]!,
      ],
    };
    expect(blocksOf(removePage(lone, 'page-b'))).toEqual([]);
  });
});

describe('entries', () => {
  test('every kind the editor may add is made as the contract and the server take it, its ids unique', () => {
    expect(ADDABLE).toEqual([
      'part',
      'text',
      'notice',
      'cards',
      'comparison',
      'checklist',
      'chooser',
      'questions',
      'copy',
      'contact',
    ]);
    // Files and an assistant are refused in a draft, so they are not offered.
    expect(ADDABLE).not.toContain('files' as never);
    expect(ADDABLE).not.toContain('assistant' as never);
    expect(ADD_WORDS.part.label).toBe('Ny del');
    let document = doc();
    for (const kind of ADDABLE) {
      const id = idMaker(pageByKey(document, 'page-a')!, counting(kind.length * 7));
      const entry = newEntry(kind, id);
      expect(entry.kind).toBe(kind);
      expect(entryProblem(entry)).toBeUndefined();
      document = addEntry(document, 'page-a', entry);
    }
    valid(document);
    const all = pageByKey(document, 'page-a')!;
    expect(all.blocks).toHaveLength(13);
    // An id unique within the page, across its parts, blocks and everything inside them.
    const ids = [...JSON.stringify(all).matchAll(/"id":"([^"]+)"/g)].map(m => m[1]);
    expect(new Set(ids).size).toBe(ids.length);
    expect(idsOf(all).size).toBe(ids.length);
  });
  test('an id maker never gives one the page holds, nor one it gave before', () => {
    // Bytes that always draw the same characters: the maker counts on after them.
    const same = () => new Uint8Array(6);
    const id = idMaker(page(), same);
    const first = id('text');
    const second = id('text');
    expect(first).toBe('text-aaaaaa');
    expect(second).not.toBe(first);
    expect(idsOf(page()).has(second)).toBe(false);
  });
  test('added after the selected entry, or last; moved and removed; the given document untouched', () => {
    const before = doc();
    const entry: EntrancePageEntry = { kind: 'copy', id: 'copy-a', text: 'Kopiera mig.' };
    expect(blocksOf(addEntry(before, 'page-a', entry, 'text-a')).map(e => e.id)).toEqual([
      'text-a',
      'copy-a',
      'part-a',
      'cards-a',
    ]);
    expect(
      blocksOf(addEntry(before, 'page-a', entry))
        .map(e => e.id)
        .at(-1),
    ).toBe('copy-a');
    expect(
      blocksOf(addEntry(before, 'page-a', entry, 'gone'))
        .map(e => e.id)
        .at(-1),
    ).toBe('copy-a');
    expect(blocksOf(moveEntry(before, 'page-a', 'text-a', 2)).map(e => e.id)).toEqual(['part-a', 'cards-a', 'text-a']);
    expect(blocksOf(moveEntry(before, 'page-a', 'cards-a', -5)).map(e => e.id)).toEqual([
      'cards-a',
      'text-a',
      'part-a',
    ]);
    expect(blocksOf(removeEntry(before, 'page-a', 'part-a')).map(e => e.id)).toEqual(['text-a', 'cards-a']);
    expect(blocksOf(changeEntry(before, 'page-a', 'text-a', { kind: 'text', id: 'text-a', text: 'Ny.' }))[0]).toEqual({
      kind: 'text',
      id: 'text-a',
      text: 'Ny.',
    });
    expect(blocksOf(before).map(e => e.id)).toEqual(['text-a', 'part-a', 'cards-a']);
    expect(moveById([{ id: 'a' }, { id: 'b' }], 'gone', 0)).toEqual([{ id: 'a' }, { id: 'b' }]);
    const full: EntrancePage = {
      ...page(),
      blocks: Array.from({ length: 80 }, (_, i) => ({ kind: 'text', id: `t${i}`, text: 'x' })),
    };
    expect(addEntryProblem(full)).toBe('En sida rymmer högst 80 delar och block.');
    expect(addEntryProblem(page())).toBeUndefined();
  });
});

describe("the browser's check, in the server's words", () => {
  const questions = (): Entry<'questions'> => ({
    kind: 'questions',
    id: 'q',
    scoring: 'correct',
    questions: [
      {
        id: 'q1',
        text: 'Vem?',
        answers: [
          { id: 'a1', label: 'Jag', correct: true },
          { id: 'a2', label: 'Du' },
        ],
      },
    ],
    outcomes: [],
  });
  test('what is required and empty, on its field', () => {
    expect(entryProblem({ kind: 'part', id: 'p', heading: 'A', short: ' ' })).toEqual({
      field: 'short',
      message: 'Ge varje del av en sida en rubrik och ett kort namn.',
    });
    expect(entryProblem({ kind: 'text', id: 't', text: '  ' })).toEqual({
      field: 'text',
      message: 'En text på en sida är tom.',
    });
    expect(entryProblem({ kind: 'notice', id: 'n', tone: 'tip', title: '' })?.message).toBe(
      'Ge varje notis en rubrik.',
    );
    expect(
      entryProblem({
        kind: 'cards',
        id: 'c',
        cards: [{ id: 'l', item: { kind: 'link', key: 'k', name: 'Rutiner', address: 'intranat' } }],
      }),
    ).toEqual({ field: 'cards.l.address', message: 'Skriv en adress som börjar med http:// eller https://.' });
    expect(
      entryProblem({
        kind: 'comparison',
        id: 'c',
        columns: [
          { title: 'Gör', text: 'x' },
          { title: 'Undvik', text: '' },
        ],
      }),
    ).toEqual({ field: 'columns.1.text', message: 'Ge båda kolumnerna en rubrik och en text.' });
    expect(entryProblem({ kind: 'contact', id: 'c', role: { kind: 'position', code: ' ' } })).toEqual({
      field: 'role',
      message: 'Välj en befattning.',
    });
    expect(entryProblem({ kind: 'copy', id: 'c', text: '' })?.message).toBe('En text att kopiera är tom.');
  });
  test('a test has one right answer a question; an outcome runs from low to high; points need an outcome', () => {
    expect(entryProblem(questions())).toBeUndefined();
    const two = questions();
    two.questions[0]!.answers[1]!.correct = true;
    expect(entryProblem(two)).toEqual({ field: 'questions.q1.answers', message: ONE_RIGHT });
    const none = questions();
    delete none.questions[0]!.answers[0]!.correct;
    expect(entryProblem(none)?.message).toBe(ONE_RIGHT);
    const range = questions();
    range.outcomes = [{ id: 'o', title: 'Bra', min: 3, max: 1 }];
    expect(entryProblem(range)).toEqual({
      field: 'outcomes.o.max',
      message: 'Ett utfall gäller från ett värde som är högre än det det gäller till.',
    });
    const points = withScoring(questions(), 'points', () => 'outcome-a');
    expect(entryProblem(points)).toBeUndefined();
    expect(points.outcomes).toEqual([{ id: 'outcome-a', title: 'Resultat' }]);
    expect(points.questions[0]!.answers.some(a => a.correct)).toBe(false);
    expect(entryProblem({ ...points, outcomes: [] })).toEqual({
      field: 'outcomes',
      message: 'Frågor med poäng behöver minst ett utfall.',
    });
    const led = {
      ...points,
      questions: [
        {
          ...points.questions[0]!,
          answers: [
            { id: 'a1', label: 'Ja', outcome: 'gone' },
            { id: 'a2', label: 'Nej' },
          ],
        },
      ],
    };
    expect(entryProblem(led)?.message).toBe('Ett svar leder till ett utfall som inte finns.');
    // Back to a test: the points and an answer's own outcome go, and the first answer is right where none is.
    const back = withScoring(
      {
        ...points,
        questions: [
          {
            ...points.questions[0]!,
            answers: [
              { id: 'a1', label: 'Ja', points: 3, outcome: 'outcome-a' },
              { id: 'a2', label: 'Nej' },
            ],
          },
        ],
      },
      'correct',
      () => 'x',
    );
    expect(back.questions[0]!.answers).toEqual([
      { id: 'a1', label: 'Ja', correct: true },
      { id: 'a2', label: 'Nej' },
    ]);
    expect(entryProblem(back)).toBeUndefined();
  });
});

describe('what the editor reads', () => {
  test('an entry says its kind and place, and what it holds in a few words', () => {
    const [text, part, cards] = page().blocks;
    expect(placeWords(text!, 0, 9)).toBe('Text, 1 av 9');
    expect(placeWords(part!, 1, 9)).toBe('Del, 2 av 9');
    expect(entrySummary(cards!)).toBe('3 kort');
    expect(entrySummary(part!)).toBe('Första veckan');
    expect(
      entrySummary({
        kind: 'checklist',
        id: 'c',
        groups: [
          {
            id: 'g1',
            title: 'Före',
            items: [
              { id: 'i1', label: 'A' },
              { id: 'i2', label: 'B' },
            ],
          },
          { id: 'g2', title: 'Efter', items: [{ id: 'i3', label: 'C' }] },
        ],
      }),
    ).toBe('2 grupper, 3 punkter');
    expect(firstWords('## \n- **Viktigt:** läs [handboken](https://a.se) först')).toBe('Viktigt: läs handboken först');
    expect(firstWords('x'.repeat(80), 10)).toBe('xxxxxxxxx…');
    expect(roleWords({ kind: 'manager' }, {})).toBe('Läsarens chef');
    expect(roleWords({ kind: 'position', code: 'kommunikator' }, { kommunikator: 'Kommunikatör' })).toBe(
      'Kommunikatör, närmast läsaren',
    );
    expect(roleWords({ kind: 'position', code: 'okand' }, {})).toBe('okand, närmast läsaren');
  });
  test("the page as the reader's page gets it: cards by their sources' names, the role in words, and what is told", () => {
    const document = doc();
    document.pages![0]!.blocks.push({ kind: 'contact', id: 'contact-a', role: { kind: 'manager' }, line: 'Din chef' });
    const preview = draftPreview(document, pageByKey(document, 'page-a')!, {
      entrance: 'managers',
      checks: { 'item-budget': { resolves: true, name: 'Budgetuppföljning', source: 'Ekonomisystemet' } },
      positions: {},
    });
    expect(preview.map(p => p.id)).toEqual(['text-a', 'part-a', 'cards-a', 'contact-a']);
    expect(preview[0]).toEqual({ id: 'text-a', read: { kind: 'text', id: 'text-a', text: 'Hej.' }, marks: [] });
    expect(preview[1]!.marks).toEqual(['I sidans meny: Veckan']);
    expect(preview[2]!.read).toEqual({
      kind: 'cards',
      id: 'cards-a',
      cards: [
        { id: 'card-a', title: 'Plan' },
        {
          id: 'card-b',
          item: {
            kind: 'view',
            key: 'item-budget',
            order: 1,
            capability: 'finance.budget',
            name: 'Budgetuppföljning',
            connector: 'finance',
            source: 'Ekonomisystemet',
            path: '/tools/finance.budget',
          },
        },
        {
          id: 'card-c',
          item: {
            kind: 'page',
            key: 'item-to-b',
            order: 2,
            page: 'page-b',
            slug: 'rehab',
            name: 'Rehabilitering',
            path: '/entrances/managers/rehab',
          },
        },
      ],
    });
    expect(preview[2]!.marks).toEqual([]);
    expect(preview[3]!.read).toEqual({
      kind: 'contact',
      id: 'contact-a',
      line: 'Din chef',
      person: { id: '', name: 'Läsarens chef' },
    });
  });
  test('a card that does not resolve is drawn and said; a group a reader would not get says so', () => {
    const lost: EntrancePage = {
      key: 'p',
      slug: 'p',
      title: 'P',
      blocks: [
        {
          kind: 'cards',
          id: 'c',
          cards: [{ id: 'x', item: { kind: 'view', key: 'item-x', capability: 'hr.salaryReview' } }],
        },
      ],
    };
    const mine = draftPreview(doc(), lost, { entrance: 'e', checks: { 'item-x': { resolves: false } }, positions: {} });
    expect(mine[0]!.marks).toEqual([
      'Visas inte för dig: inget av korten leder till något du får använda.',
      'Kortet hr.salaryReview visas inte för dig.',
    ]);
    // The card is drawn all the same, by what it points at.
    expect(mine[0]!.read).toMatchObject({ cards: [{ item: { name: 'hr.salaryReview' } }] });
    const nobody = draftPreview(doc(), lost, {
      entrance: 'e',
      checks: { 'item-x': { resolves: true, name: 'Lön', nobody: true } },
      positions: {},
    });
    expect(nobody[0]!.marks).toEqual([
      'Visas inte för läsarna: inget av korten leder till något de får använda.',
      'Kortet Lön erbjuds ingen av ingångens läsare.',
    ]);
  });
  test("the editor's addresses", () => {
    expect(pageEditorHref('managers', 'kom-igang')).toBe('/admin/entrances/managers/pages/kom-igang');
    expect(pageEditorHref('managers', 'kom-igang', { block: 'cards-a' })).toBe(
      '/admin/entrances/managers/pages/kom-igang?block=cards-a',
    );
    expect(cardOffersHref('managers', { page: 'page-a', block: 'cards-a' })).toBe(
      '/admin/entrances/managers/add?page=page-a&block=cards-a',
    );
    expect(exportHref('managers')).toBe('/api/admin/entrances/managers/export');
  });
});
