import { describe, expect, test } from 'bun:test';
import { checkContract } from '@clew/contracts';
import {
  EntranceDocumentSchema,
  type EntranceDocument,
  type EntrancePage,
  type EntrancePageEntry,
} from '@clew/contracts/entrances';
import { keysOf, newKey, onAPage, problemId, tidyDocument } from '../src/pages/admin/entrance-draft';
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
  documentProblems,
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
  newOutcome,
  outcomeReach,
  outcomeReachWords,
  reachableValues,
  removalWords,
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
  test("a page's title, line and address, held as written, tidied as saved, checked first in the server's words", () => {
    // Held as written, so a field keeps the space being typed; tidied as the draft is saved.
    const changed = changePage(doc(), 'page-a', { title: ' Ny rubrik ', line: ' ', slug: 'ny-adress ' });
    expect(pageByKey(changed, 'page-a')).toMatchObject({ title: ' Ny rubrik ', line: ' ', slug: 'ny-adress ' });
    const tidy = tidyDocument(changed);
    valid(tidy);
    expect(pageByKey(tidy, 'page-a')).toMatchObject({ title: 'Ny rubrik', slug: 'ny-adress' });
    expect(pageByKey(tidy, 'page-a')!.line).toBeUndefined();
    expect(pageByKey(changePage(doc(), 'page-a', { title: 'A', line: '', slug: 'a' }), 'page-a')!.line).toBeUndefined();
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
  test('a whole draft is checked before it is saved: the entrance first, then each page and each of its entries', () => {
    expect(documentProblems(tidyDocument(doc()))).toEqual([]);
    let written = changePage(doc(), 'page-a', { title: ' ', line: '', slug: 'kom-igang' });
    const entry = pageByKey(written, 'page-a')!.blocks[0]!;
    written = changeEntry(written, 'page-a', entry.id, { kind: 'text', id: entry.id, text: '  ' });
    written = { ...written, name: ' ' };
    const found = documentProblems(tidyDocument(written));
    expect(found.map(p => problemId(p.at))).toEqual([
      'entrance:name',
      'page:page-a:title',
      `entry:page-a:${entry.id}:text`,
    ]);
    expect(found.map(p => p.message)).toEqual([
      'Ge ingången ett namn.',
      'Ge varje sida en rubrik.',
      'En text på en sida är tom.',
    ]);
    // Which page of the entrance draws each: the workspace the entrance's, the page's editor its own and its entries'.
    expect(found.map(p => onAPage(p.at))).toEqual([false, true, true]);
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
    // The outcome added holds every sum the answers can come to: here every answer gives 0.
    expect(points.outcomes).toEqual([{ id: 'outcome-a', title: 'Resultat', min: 0, max: 0 }]);
    expect(outcomeReachWords(points)).toEqual([]);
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
            ref: 'view:finance.budget',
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
            ref: 'page:page-b',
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
      person: { name: 'Läsarens chef' },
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

describe("questions' outcomes, as the editor is told before saving", () => {
  const points = (): Entry<'questions'> => ({
    kind: 'questions',
    id: 'q',
    scoring: 'points',
    questions: [
      {
        id: 'q1',
        text: 'A?',
        answers: [
          { id: 'a1', label: 'Ja', points: 2 },
          { id: 'a2', label: 'Nej' },
        ],
      },
      {
        id: 'q2',
        text: 'B?',
        answers: [
          { id: 'b1', label: 'Ja', points: 1 },
          { id: 'b2', label: 'Nej' },
          { id: 'b3', label: 'Vet inte', outcome: 'o-help' },
        ],
      },
    ],
    outcomes: [
      { id: 'o-low', title: 'Lågt', min: 0, max: 1 },
      { id: 'o-high', title: 'Högt', min: 5 },
      { id: 'o-help', title: 'Prata med HR' },
    ],
  });
  test('the values the answers come to: every sum over answers that lead to no outcome of their own', () => {
    expect(reachableValues(points())).toEqual([0, 1, 2, 3]);
    const test: Entry<'questions'> = { ...points(), scoring: 'correct', outcomes: [] };
    expect(reachableValues(test)).toEqual([0, 1, 2]);
  });
  test('which sums no outcome holds, and which outcome nothing reaches, in words', () => {
    expect(outcomeReach(points())).toEqual({ open: [[2, 3]], unreached: [points().outcomes[1]!], shared: [] });
    expect(outcomeReachWords(points())).toEqual([
      'Inget utfall gäller när summan är 2 till 3.',
      'Utfallet Högt nås aldrig: ingen summa hamnar i det, och inget svar leder dit.',
    ]);
    // Covered: nothing is said. An outcome named by an answer is reached even with no range.
    const covered = { ...points(), outcomes: [{ id: 'o-all', title: 'Alla', min: 0, max: 3 }, points().outcomes[2]!] };
    expect(outcomeReachWords(covered)).toEqual([]);
    // A test with no outcome has its number right as its result: nothing is missing.
    expect(outcomeReachWords({ ...points(), scoring: 'correct', outcomes: [] })).toEqual([]);
    // A test's page says the number right whatever happens: its outcomes need not hold every number.
    expect(
      outcomeReachWords({ ...points(), scoring: 'correct', outcomes: [{ id: 'x', title: 'Klart', min: 2, max: 2 }] }),
    ).toEqual([]);
    // Two ranges that share a sum are said; the second is reached by nothing, the first holding the sum.
    const shadowed = { ...covered, outcomes: [covered.outcomes[0]!, { id: 'o-two', title: 'Två', min: 2, max: 2 }] };
    expect(outcomeReachWords(shadowed)).toEqual([
      'Utfallen Alla och Två gäller för samma summan.',
      'Utfallet Två nås aldrig: ingen summa hamnar i det, och inget svar leder dit.',
    ]);
  });
  test("the browser's check holds the outcomes to the server's rule, in its words", () => {
    const at = (entry: Entry<'questions'>) => entryProblem(entry);
    expect(at(points())).toEqual({
      field: 'outcomes.o-high.min',
      message: 'Ett utfall gäller bara för resultat som svaren aldrig kan ge.',
    });
    const overlapping = {
      ...points(),
      outcomes: [{ id: 'a', title: 'A', min: 0, max: 2 }, { id: 'b', title: 'B', min: 2 }, points().outcomes[2]!],
    };
    expect(at(overlapping)?.message).toBe(
      'Två utfall gäller för samma resultat. Låt varje resultat höra till ett utfall.',
    );
    const unranged = { ...points(), outcomes: [...points().outcomes, { id: 'o-none', title: 'Ingen' }] };
    expect(
      at({
        ...unranged,
        outcomes: [{ id: 'all', title: 'Alla', min: 0, max: 3 }, points().outcomes[2]!, unranged.outcomes[3]!],
      })?.message,
    ).toBe('Ett utfall nås aldrig: ge det ett lägsta eller högsta värde, eller låt ett svar leda till det.');
    const short = { ...points(), outcomes: [{ id: 'low', title: 'Lågt', min: 0, max: 2 }, points().outcomes[2]!] };
    expect(at(short)).toEqual({
      field: 'outcomes',
      message:
        'Svaren kan ge 3 poäng, och inget utfall gäller för det. Låt utfallen täcka varje summa, eller låt ett svar leda till ett utfall.',
    });
    const fine = { ...points(), outcomes: [{ id: 'all', title: 'Alla', min: 0, max: 3 }, points().outcomes[2]!] };
    expect(at(fine)).toBeUndefined();
    // A new outcome goes where one is missing, so it is reached and shares nothing.
    expect(newOutcome(short, () => 'o-new')).toEqual({ id: 'o-new', title: 'Nytt utfall', min: 3, max: 3 });
    expect(newOutcome(fine, () => 'o-new')).toEqual({ id: 'o-new', title: 'Nytt utfall' });
    const unreachedTest = { ...points(), scoring: 'correct' as const, outcomes: [{ id: 't', title: 'T' }] };
    expect(
      at({
        ...unreachedTest,
        questions: [
          {
            id: 'q',
            text: 'Q',
            answers: [
              { id: 'r', label: 'R', correct: true },
              { id: 'w', label: 'W' },
            ],
          },
        ],
      })?.message,
    ).toBe('Ett utfall i ett test nås aldrig: ge det ett lägsta eller högsta antal rätt.');
  });
});

describe('the words of a removal and of a role', () => {
  test('a removal asks about the thing, every kind by its own name, with its place and first words under it', () => {
    expect(removalWords({ kind: 'notice', id: 'n', tone: 'info', title: 'Boka' }, 'Notis, 3 av 6', 'Boka')).toEqual({
      title: 'Ta bort notisen?',
      description: 'Notis, 3 av 6: Boka. Notisen tas bort ur sidan i utkastet.',
    });
    expect(
      removalWords({ kind: 'cards', id: 'c', cards: [{ id: 'x', title: 'X' }] }, 'Kort, 1 av 2', '1 kort').title,
    ).toBe('Ta bort korten?');
    expect(removalWords({ kind: 'part', id: 'p', heading: 'A', short: 'A' }, 'Del, 1 av 1', '').description).toBe(
      'Del, 1 av 1. Delen tas bort ur sidan i utkastet.',
    );
  });
  test('a contact person on the canvas is its role, and the block says it is left out where nobody holds it', () => {
    const document = doc();
    document.pages![0]!.blocks = [{ kind: 'contact', id: 'c', role: { kind: 'manager' } }];
    const [shown] = draftPreview(document, pageByKey(document, 'page-a')!, {
      entrance: 'e',
      checks: {},
      positions: {},
    });
    expect(shown!.marks).toEqual([
      'Läsaren ser den som har rollen närmast sig. Om ingen har rollen visas inte blocket.',
    ]);
  });
  test("a card to another page leads, in the editor's preview, to that page's editor", () => {
    const [, , cards] = draftPreview(doc(), pageByKey(doc(), 'page-a')!, {
      entrance: 'managers',
      checks: {},
      positions: {},
      pagePath: slug => `/admin/entrances/managers/pages/${slug}`,
    });
    expect(cards!.read).toMatchObject({ cards: [{}, {}, { item: { path: '/admin/entrances/managers/pages/rehab' } }] });
  });
});
