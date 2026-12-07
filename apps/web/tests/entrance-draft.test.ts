import { describe, expect, test } from 'bun:test';
import { checkContract } from '@clew/contracts';
import {
  EntranceDocumentSchema,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceOffer,
} from '@clew/contracts/entrances';
import {
  KEY_PATTERN,
  addItem,
  addProblem,
  addSection,
  addView,
  cardOf,
  changeEntranceField,
  changeItemField,
  changeSection,
  changeSectionField,
  draftProblems,
  changeView,
  isAddress,
  isSlug,
  itemOf,
  itemOfOffer,
  itemWith,
  keysOf,
  linkItem,
  mayAddView,
  moveItem,
  moveItemToSection,
  moveProblem,
  moveSection,
  moveTo,
  moveView,
  newKey,
  newestOf,
  pageChoiceProblem,
  pageChoices,
  pageItem,
  placedRefs,
  problemId,
  removeItem,
  removeSection,
  removeView,
  sameDocument,
  sectionName,
  sectionOf,
  slugOf,
  tidyDocument,
} from '../src/pages/admin/entrance-draft';
import { ENTRANCES_PATH, entranceHref, leavingTo, readerHref, workspaceOf } from '../src/pages/admin/entrance-address';
import {
  cardMark,
  cardPlaceWords,
  offerLine,
  reachWords,
  sectionHoldsWords,
  workspaceMeta,
} from '../src/pages/admin/entrance-words';

/**
 * An entrance's draft as Administration › Ingångar changes it (D165 item 4): each change is a new document, the one it
 * was given untouched, and what it gives is still a document the contract takes. A new key is made from bytes the
 * caller draws, so a test names it and a render never draws one by chance.
 */
const doc = (): EntranceDocument => ({
  name: 'Chefer',
  line: 'Det du behöver som chef',
  audience: { mode: 'all' },
  views: [
    {
      key: 'view-a',
      name: 'Chef',
      opensFirstFor: { mode: 'all' },
      sections: [
        {
          key: 'section-a',
          heading: 'Din enhet',
          items: [
            { kind: 'figure', key: 'item-1', connector: 'hr', area: 'sickLeave' },
            { kind: 'view', key: 'item-2', capability: 'hr.absence', line: 'Per månad.' },
            { kind: 'link', key: 'item-3', name: 'Handboken', address: 'https://intranat.kommunen.se/handbok' },
          ],
        },
        { key: 'section-b', heading: 'Ta hjälp', items: [] },
        { key: 'section-c', heading: 'Lär dig mer', items: [] },
      ],
    },
    { key: 'view-b', name: 'Rektor', opensFirstFor: { mode: 'selected', groups: ['rektorer'] }, sections: [] },
  ],
});
/** Bytes that count up from `start`, as a test's chance. */
const counting = (start = 0) => {
  let n = start;
  return (count: number) => Uint8Array.from({ length: count }, () => n++);
};
const valid = (document: EntranceDocument) => expect(checkContract(EntranceDocumentSchema, document)).toBe(true);

describe('a new key', () => {
  test("matches the contract's pattern, starts with its kind and is made of the bytes given", () => {
    const key = newKey('section', new Set(), () => Uint8Array.from([0, 1, 2, 25, 26, 35]));
    expect(key).toBe('section-abcz09');
    expect(key).toMatch(KEY_PATTERN);
    expect(key.length).toBeLessThanOrEqual(40);
  });
  test('wraps a byte onto the 36 characters', () => {
    expect(newKey('item', new Set(), () => Uint8Array.from([36, 37, 71, 255, 0, 0]))).toBe('item-ab9daa');
  });
  test('is unlike every key the document holds, drawing again when it meets one', () => {
    const taken = new Set(['view-aaaaaa']);
    expect(newKey('view', taken, counting(0))).not.toBe('view-aaaaaa');
    let draws = 0;
    const same = (count: number) => {
      draws++;
      return new Uint8Array(count);
    };
    expect(newKey('view', taken, same)).toBe('view-1');
    expect(draws).toBe(32);
  });
  test('the keys of a document are every view, section and item key', () => {
    expect([...keysOf(doc())].sort()).toEqual(
      ['item-1', 'item-2', 'item-3', 'section-a', 'section-b', 'section-c', 'view-a', 'view-b'].sort(),
    );
  });
});

describe('an address name from a name', () => {
  test('takes the Swedish letters without their marks, small, with hyphens between words', () => {
    expect(slugOf('Ny som chef')).toBe('ny-som-chef');
    expect(slugOf('Vård & omsorg')).toBe('vard-omsorg');
    expect(slugOf('Öppna förskolan i Åre')).toBe('oppna-forskolan-i-are');
    expect(slugOf('  --IT 2026--  ')).toBe('it-2026');
    expect(slugOf('!!!')).toBe('');
  });
  test('is at most sixty characters and never ends with a hyphen', () => {
    const slug = slugOf(`${'a'.repeat(59)} b`);
    expect(slug.length).toBeLessThanOrEqual(60);
    expect(slug.endsWith('-')).toBe(false);
    expect(isSlug(slug)).toBe(true);
  });
  test("is checked against the contract's pattern", () => {
    expect(isSlug('ny-som-chef')).toBe(true);
    for (const bad of ['', '-a', 'a-', 'a--b', 'A', 'å', 'a b', 'a'.repeat(61)]) expect(isSlug(bad)).toBe(false);
  });
});

describe('moving', () => {
  test('puts the entry at the place it goes to, counted after the move', () => {
    const list = ['a', 'b', 'c', 'd'].map(key => ({ key }));
    expect(moveTo(list, 'a', 2).map(e => e.key)).toEqual(['b', 'c', 'a', 'd']);
    expect(moveTo(list, 'd', 0).map(e => e.key)).toEqual(['d', 'a', 'b', 'c']);
    expect(moveTo(list, 'b', 9).map(e => e.key)).toEqual(['a', 'c', 'd', 'b']);
    expect(moveTo(list, 'x', 0).map(e => e.key)).toEqual(['a', 'b', 'c', 'd']);
    expect(list.map(e => e.key)).toEqual(['a', 'b', 'c', 'd']);
  });
  test('a section moves within its own view, an item within its own section, a view among the views', () => {
    const before = doc();
    const sections = moveSection(before, 'section-c', 0);
    expect(sections.views[0]!.sections.map(s => s.key)).toEqual(['section-c', 'section-a', 'section-b']);
    const items = moveItem(before, 'item-3', 0);
    expect(items.views[0]!.sections[0]!.items.map(i => i.key)).toEqual(['item-3', 'item-1', 'item-2']);
    expect(moveView(before, 'view-b', 0).views.map(v => v.key)).toEqual(['view-b', 'view-a']);
    // The document given is untouched.
    expect(before).toEqual(doc());
    valid(sections);
    valid(items);
  });
});

describe('views, sections and items', () => {
  test('a view is added last with no section, changed in place and removed with what it holds', () => {
    const added = addView(doc(), { key: 'view-c', name: ' Kommunikatör ', opensFirstFor: { mode: 'all' } });
    expect(added.views.at(-1)).toEqual({
      key: 'view-c',
      name: 'Kommunikatör',
      opensFirstFor: { mode: 'all' },
      sections: [],
    });
    const changed = changeView(added, 'view-a', {
      name: 'Chefer',
      opensFirstFor: { mode: 'selected', roles: ['manager'] },
    });
    expect(changed.views[0]!.name).toBe('Chefer');
    expect(changed.views[0]!.sections).toHaveLength(3);
    expect(removeView(changed, 'view-a').views.map(v => v.key)).toEqual(['view-b', 'view-c']);
    valid(changed);
  });
  test('a view fits only six', () => {
    const six = { ...doc(), views: Array.from({ length: 6 }, (_, i) => ({ ...doc().views[1]!, key: `v-${i}` })) };
    expect(mayAddView(doc())).toBe(true);
    expect(mayAddView(six)).toBe(false);
  });
  test('a section is added last in its view, and an empty line is not kept', () => {
    const added = addSection(doc(), 'view-b', { key: 'section-d', heading: ' Planera ', line: '  ' });
    expect(added.views[1]!.sections).toEqual([{ key: 'section-d', heading: 'Planera', items: [] }]);
    const changed = changeSection(added, 'section-d', { heading: 'Planera', line: 'Inför året.' });
    expect(sectionOf(changed, 'section-d')?.section.line).toBe('Inför året.');
    const cleared = changeSection(changed, 'section-d', { heading: 'Planera', line: '' });
    expect('line' in sectionOf(cleared, 'section-d')!.section).toBe(false);
    expect(removeSection(cleared, 'section-d').views[1]!.sections).toEqual([]);
    valid(cleared);
  });
  test("an item's line is the editor's; a link's name and address are its own, kept as written until saved", () => {
    const lined = changeItemField(doc(), 'item-1', 'line', ' Sjukfrånvaro i år. ');
    // As written while the editor writes (a space typed last stays), and tidied when the draft is saved.
    expect(itemOf(lined, 'item-1')?.item.line).toBe(' Sjukfrånvaro i år. ');
    expect(itemOf(tidyDocument(lined), 'item-1')?.item).toEqual({
      kind: 'figure',
      key: 'item-1',
      connector: 'hr',
      area: 'sickLeave',
      line: 'Sjukfrånvaro i år.',
    });
    const unlined = changeItemField(lined, 'item-2', 'line', '');
    expect('line' in itemOf(unlined, 'item-2')!.item).toBe(false);
    const link = changeItemField(
      changeItemField(doc(), 'item-3', 'name', ' Chefshandboken '),
      'item-3',
      'address',
      ' https://a.se/b ',
    );
    expect(itemOf(tidyDocument(link), 'item-3')?.item).toEqual({
      kind: 'link',
      key: 'item-3',
      name: 'Chefshandboken',
      address: 'https://a.se/b',
    });
    // A name or address offered for something that is not a link is not kept.
    expect(itemOf(changeItemField(doc(), 'item-2', 'name', 'y'), 'item-2')?.item).not.toHaveProperty('name');
    expect(removeItem(doc(), 'item-2').views[0]!.sections[0]!.items.map(i => i.key)).toEqual(['item-1', 'item-3']);
    valid(tidyDocument(link));
  });
  test('a link is added last in its section', () => {
    const added = addItem(
      doc(),
      'section-b',
      linkItem('item-4', { name: 'Kalendern', address: 'https://kalender.kommunen.se', line: '' }),
    );
    expect(added.views[0]!.sections[1]!.items).toEqual([
      { kind: 'link', key: 'item-4', name: 'Kalendern', address: 'https://kalender.kommunen.se' },
    ]);
    valid(added);
  });
});

describe('an offer placed', () => {
  const offer = (o: Partial<EntranceOffer> & Pick<EntranceOffer, 'kind'>): EntranceOffer =>
    ({ ref: '', name: 'X', connector: 'hr', source: 'Personalsystemet', ...o }) as EntranceOffer;
  test('points at what the offer is and takes no line: what a source declares is written for the model', () => {
    expect(
      itemOfOffer(offer({ kind: 'figure', area: 'sickLeave', description: ' Senaste månaden. ' }), 'item-9'),
    ).toEqual({ kind: 'figure', key: 'item-9', connector: 'hr', area: 'sickLeave' });
    expect(itemOfOffer(offer({ kind: 'view', capability: 'hr.absence' }), 'item-9')).toEqual({
      kind: 'view',
      key: 'item-9',
      capability: 'hr.absence',
    });
    expect(itemOfOffer(offer({ kind: 'assistant', id: 'eneo:hr', offered: 'source-decides' }), 'i')).toEqual({
      kind: 'assistant',
      key: 'i',
      id: 'eneo:hr',
    });
    expect(
      itemOfOffer(offer({ kind: 'action', capability: 'it.order', description: 'x'.repeat(300) }), 'i'),
    ).not.toHaveProperty('line');
  });
  test('is marked as already there by the reference an offer carries, in the section it is added to only', () => {
    expect([...placedRefs(doc(), 'section-a')].sort()).toEqual(
      ['figure:hr/sickLeave', 'link:https://intranat.kommunen.se/handbok', 'view:hr.absence'].sort(),
    );
    // The same tool in another section or another view, as the boards place one tool in two views.
    expect([...placedRefs(doc(), 'section-b')]).toEqual([]);
    const twice = addItem(doc(), 'section-b', { kind: 'view', key: 'item-9', capability: 'hr.absence' });
    expect([...placedRefs(twice, 'section-b')]).toEqual(['view:hr.absence']);
    expect(placedRefs(doc(), 'gone').size).toBe(0);
  });
  test('is refused at the bounds the server keeps: forty in a section, four figures in a view', () => {
    expect(addProblem(doc(), 'section-b', 'figure')).toBeUndefined();
    const figures = addItem(
      addItem(addItem(doc(), 'section-b', { kind: 'figure', key: 'f2', connector: 'a', area: 'b' }), 'section-b', {
        kind: 'figure',
        key: 'f3',
        connector: 'a',
        area: 'c',
      }),
      'section-c',
      { kind: 'figure', key: 'f4', connector: 'a', area: 'd' },
    );
    expect(addProblem(figures, 'section-c', 'figure')).toBe('En vy kan visa högst 4 siffror.');
    expect(addProblem(figures, 'section-c', 'view')).toBeUndefined();
    const full = {
      ...doc(),
      views: [
        {
          ...doc().views[0]!,
          sections: [
            {
              key: 's',
              heading: 'Full',
              items: Array.from({ length: 40 }, (_, i) => ({ kind: 'view' as const, key: `i${i}`, capability: 'a.b' })),
            },
          ],
        },
      ],
    };
    expect(addProblem(full, 's', 'link')).toBe('Ett avsnitt rymmer högst 40 kort.');
    expect(addProblem(doc(), 'gone', 'link')).toBe('Avsnittet finns inte längre.');
  });
});

describe('a page the entrance already has, placed in a section', () => {
  /** Two pages, the first with a card in Din enhet. */
  const withPages = (): EntranceDocument => {
    const document = addItem(doc(), 'section-a', { kind: 'page', key: 'item-4', page: 'page-a' });
    return {
      ...document,
      pages: [
        { key: 'page-a', slug: 'kom-igang', title: 'Kom igång', blocks: [] },
        { key: 'page-b', slug: 'rehabilitering', title: 'Rehabilitering', line: 'Steg för steg.', blocks: [] },
      ],
    };
  };
  test("is a card to the page by its key, its line the editor's and empty at first, not the page's own", () => {
    expect(pageItem('item-9', { page: 'page-b', line: '' })).toEqual({ kind: 'page', key: 'item-9', page: 'page-b' });
    expect(pageItem('item-9', { page: 'page-b', line: ' Läs först. ' })).toEqual({
      kind: 'page',
      key: 'item-9',
      page: 'page-b',
      line: 'Läs först.',
    });
    const before = withPages();
    const placed = addItem(before, 'section-b', pageItem('item-9', { page: 'page-b', line: '' }));
    expect(placed.views[0]!.sections[1]!.items).toEqual([{ kind: 'page', key: 'item-9', page: 'page-b' }]);
    // The page itself is untouched, and so is the document given.
    expect(placed.pages).toEqual(before.pages);
    expect(before).toEqual(withPages());
    valid(placed);
  });
  test('offers every page in the entrance’s order, one the section already leads to marked, in that section only', () => {
    const offered = (document: EntranceDocument, section: string) =>
      pageChoices(document, section).map(({ page, placed }) => [page.key, placed]);
    expect(offered(withPages(), 'section-a')).toEqual([
      ['page-a', true],
      ['page-b', false],
    ]);
    // The same page may stand in another section and another view.
    expect(offered(withPages(), 'section-b')).toEqual([
      ['page-a', false],
      ['page-b', false],
    ]);
    expect(offered(withPages(), 'gone')).toEqual([
      ['page-a', false],
      ['page-b', false],
    ]);
    expect(pageChoices(doc(), 'section-a')).toEqual([]);
  });
  test('says why there is nothing to offer: no page yet, or a card to every page in the section already', () => {
    expect(pageChoiceProblem([])).toBe('Ingången har ingen sida ännu.');
    expect(pageChoiceProblem(pageChoices(withPages(), 'section-a'))).toBeUndefined();
    const both = addItem(withPages(), 'section-a', pageItem('item-9', { page: 'page-b', line: '' }));
    expect(pageChoiceProblem(pageChoices(both, 'section-a'))).toBe(
      'Avsnittet har redan ett kort till varje sida i ingången.',
    );
    expect(pageChoiceProblem(pageChoices(both, 'section-b'))).toBeUndefined();
  });
  test("its new card's key is unlike every key the document holds, the pages' among them", () => {
    const taken = keysOf(withPages());
    expect(taken.has('page-a')).toBe(true);
    expect(taken.has('item-4')).toBe(true);
    const key = newKey('item', taken, counting(0));
    expect(taken.has(key)).toBe(false);
    expect(key).toMatch(KEY_PATTERN);
  });
});

describe("the entrance's own fields", () => {
  test('an address outside Clew is http or https with no space', () => {
    expect(isAddress('https://a.se')).toBe(true);
    expect(isAddress(' http://a.se/b?c=d ')).toBe(true);
    for (const bad of ['', 'a.se', 'ftp://a.se', 'https://a .se', 'javascript:alert(1)'])
      expect(isAddress(bad)).toBe(false);
  });
});

describe('the addresses of Ingångar', () => {
  test('are English, and a dialog over a page is a part of its query', () => {
    expect(entranceHref('managers')).toBe(`${ENTRANCES_PATH}/managers`);
    expect(entranceHref('managers', { view: 'view-a', item: 'item-1' })).toBe(
      '/admin/entrances/managers?view=view-a&item=item-1',
    );
    expect(entranceHref('managers', { view: 'view-a', place: 'section-b' })).toBe(
      '/admin/entrances/managers?view=view-a&place=section-b',
    );
    expect(entranceHref('managers', { view: 'view-a', add: 'section-b' })).toBe(
      '/admin/entrances/managers?view=view-a&add=section-b',
    );
    expect(entranceHref('managers', { changeView: 'new' })).toBe('/admin/entrances/managers?change-view=new');
    expect(readerHref('managers')).toBe('/entrances/managers');
  });
  test("an address from before the workspace leads to it; a guidance page's cards keep their page of offers", () => {
    expect(workspaceOf('managers', 'settings', new URLSearchParams('view=new'))).toBe('/admin/entrances/managers');
    expect(workspaceOf('managers', 'add', new URLSearchParams('view=view-a&section=section-b&kind=figure'))).toBe(
      '/admin/entrances/managers?view=view-a&add=section-b',
    );
    expect(workspaceOf('managers', 'add', new URLSearchParams())).toBe('/admin/entrances/managers');
    expect(workspaceOf('managers', 'add', new URLSearchParams('page=page-a&block=cards-a'))).toBeNull();
  });
  test("a link pressed while editing an entrance leaves it only for another of Clew's pages, which is asked about first", () => {
    const origin = 'https://clew.kommunen.se';
    const here = '/admin/entrances/managers';
    expect(leavingTo(`${origin}/entrances/managers`, origin, here)).toBe('/entrances/managers');
    expect(leavingTo('/admin/entrances?x=1#y', origin, here)).toBe('/admin/entrances?x=1#y');
    // Another entrance whose address begins with this one's is another entrance.
    expect(leavingTo(`${origin}/admin/entrances/managers-2`, origin, here)).toBe('/admin/entrances/managers-2');
    // The entrance's guidance pages and its page of offers keep the held draft: the editor stays with the entrance.
    expect(leavingTo(`${origin}/admin/entrances/managers/pages/kom-igang`, origin, here)).toBeNull();
    expect(leavingTo(`${origin}/admin/entrances/managers/add?page=p&block=b`, origin, here)).toBeNull();
    // The workspace's own address with another query stays; a file and another site are not asked about here.
    expect(leavingTo(`${origin}/admin/entrances/managers?view=view-a&link=section-b`, origin, here)).toBeNull();
    expect(leavingTo(`${origin}/api/admin/entrances/managers/export`, origin, here)).toBeNull();
    expect(leavingTo('https://intranat.kommunen.se/a', origin, here)).toBeNull();
  });
});

describe('the workspace changes the draft', () => {
  test('a card moved to another section of its view stands last there, and nowhere else', () => {
    const before = doc();
    const moved = moveItemToSection(before, 'item-2', 'section-c');
    expect(sectionOf(moved, 'section-a')!.section.items.map(i => i.key)).toEqual(['item-1', 'item-3']);
    expect(sectionOf(moved, 'section-c')!.section.items.map(i => i.key)).toEqual(['item-2']);
    expect(itemOf(moved, 'item-2')!.item).toEqual(itemOf(before, 'item-2')!.item);
    expect(before).toEqual(doc());
    valid(moved);
    // To the section it is in, or one that is not there: the document as it was.
    expect(moveItemToSection(before, 'item-2', 'section-a')).toBe(before);
    expect(moveItemToSection(before, 'item-2', 'section-gone')).toBe(before);
    expect(moveItemToSection(before, 'item-gone', 'section-b')).toBe(before);
  });
  test('a move is refused where the section is full or gone, never for the figures it already counts', () => {
    const full = addSection(doc(), 'view-a', { key: 'section-d', heading: 'Full', line: '' });
    const filled = Array.from({ length: 40 }, (_, i) =>
      linkItem(`item-l${i}`, { name: 'L', address: 'https://a.se', line: '' }),
    ).reduce((d, item) => addItem(d, 'section-d', item), full);
    expect(moveProblem(filled, 'section-d')).toBe('Ett avsnitt rymmer högst 40 kort.');
    expect(moveProblem(doc(), 'section-gone')).toBe('Avsnittet finns inte längre.');
    expect(moveProblem(doc(), 'section-b')).toBeUndefined();
  });
  test("a card's field is written alone: the line, and a link's name and address", () => {
    const lined = changeItemField(doc(), 'item-2', 'line', 'Varje månad. ');
    expect(itemOf(lined, 'item-2')!.item.line).toBe('Varje månad. ');
    expect('line' in itemOf(tidyDocument(changeItemField(doc(), 'item-2', 'line', '  ')), 'item-2')!.item).toBe(false);
    const named = changeItemField(doc(), 'item-3', 'name', 'Chefshandboken');
    expect(itemOf(named, 'item-3')!.item).toMatchObject({
      name: 'Chefshandboken',
      address: 'https://intranat.kommunen.se/handbok',
    });
    const moved = changeItemField(doc(), 'item-3', 'address', 'https://a.se/b');
    expect(itemOf(moved, 'item-3')!.item).toMatchObject({ name: 'Handboken', address: 'https://a.se/b' });
    // A view's name is its source's: nothing to write.
    expect(itemWith(itemOf(doc(), 'item-2')!.item, 'name', 'Annat')).toEqual(itemOf(doc(), 'item-2')!.item);
    valid(named);
  });
  test("the entrance's name and line, and a section's heading and line, are written one at a time", () => {
    expect(changeEntranceField(doc(), 'name', 'Chefer i ').name).toBe('Chefer i ');
    expect('line' in changeEntranceField(doc(), 'line', '')).toBe(false);
    expect(changeEntranceField(doc(), 'line', 'Ny rad').line).toBe('Ny rad');
    const headed = changeSectionField(doc(), 'section-a', 'heading', 'Din ');
    expect(sectionOf(headed, 'section-a')!.section.heading).toBe('Din ');
    const lined = changeSectionField(headed, 'section-a', 'line', 'Siffror.');
    expect(sectionOf(lined, 'section-a')!.section).toMatchObject({ heading: 'Din ', line: 'Siffror.' });
    // The heading changed keeps the line; an emptied line goes.
    expect(sectionOf(changeSectionField(lined, 'section-a', 'heading', 'X'), 'section-a')!.section.line).toBe(
      'Siffror.',
    );
    expect('line' in sectionOf(changeSectionField(lined, 'section-a', 'line', ''), 'section-a')!.section).toBe(false);
  });
  test('a card dropped in another section stands where it was dropped', () => {
    const placed = moveItemToSection(
      addItem(doc(), 'section-b', linkItem('item-9', { name: 'L', address: 'https://a.se', line: '' })),
      'item-2',
      'section-b',
      0,
    );
    expect(sectionOf(placed, 'section-b')!.section.items.map(i => i.key)).toEqual(['item-2', 'item-9']);
    expect(sectionOf(placed, 'section-a')!.section.items.map(i => i.key)).toEqual(['item-1', 'item-3']);
  });
});

describe('the draft held until saved', () => {
  test('is tidied as it is kept: names, headings, lines and addresses trimmed, an empty line left out', () => {
    const written = changeSectionField(
      changeEntranceField(changeEntranceField(doc(), 'name', ' Chefer '), 'line', '  '),
      'section-b',
      'heading',
      ' Ta hjälp ',
    );
    const tidy = tidyDocument(written);
    expect(tidy.name).toBe('Chefer');
    expect('line' in tidy).toBe(false);
    expect(sectionOf(tidy, 'section-b')!.section.heading).toBe('Ta hjälp');
    valid(tidy);
    // What was saved, tidied, is the same draft: nothing is left unsaved.
    expect(sameDocument(tidyDocument(doc()), doc())).toBe(true);
    expect(sameDocument(tidy, doc())).toBe(false);
  });
  test('says what the server would refuse at the field it stands at, before anything is sent', () => {
    const written = changeItemField(
      changeItemField(
        changeSectionField(changeEntranceField(doc(), 'name', ' '), 'section-b', 'heading', ''),
        'item-3',
        'name',
        '',
      ),
      'item-3',
      'address',
      'intranat',
    );
    const problems = draftProblems(tidyDocument(written));
    // In the page's order: the entrance's own, then each view's sections and cards as they stand.
    expect(problems.map(p => problemId(p.at))).toEqual([
      'entrance:name',
      'item:item-3:name',
      'item:item-3:address',
      'section:section-b:heading',
    ]);
    expect(problems.map(p => p.message)).toEqual([
      'Ge ingången ett namn.',
      'Ge länken ett namn.',
      'Skriv en adress som börjar med http:// eller https://.',
      'Ge avsnittet en rubrik.',
    ]);
    expect(draftProblems(doc())).toEqual([]);
    expect(sectionName({ heading: ' ' })).toBe('utan rubrik');
    expect(sectionName({ heading: 'Din enhet' })).toBe('Din enhet');
  });
});

describe("a draft item drawn as the reader's card", () => {
  const place = { view: 'view-a', section: 'section-a', order: 1 };
  test("is named by the editor's check, from the system it names, with the item's reference", () => {
    const view = itemOf(doc(), 'item-2')!.item;
    expect(
      cardOf(doc(), view, { resolves: true, name: 'Frånvaro', source: 'Personalsystemet' }, place, {
        entrance: 'managers',
      }),
    ).toEqual({
      kind: 'view',
      key: 'item-2',
      ref: 'view:hr.absence',
      order: 1,
      line: 'Per månad.',
      capability: 'hr.absence',
      name: 'Frånvaro',
      connector: 'hr',
      source: 'Personalsystemet',
      path: '/tools/hr.absence',
    });
    // Just added, before its check comes: by its offer.
    const offer = {
      kind: 'view' as const,
      ref: 'view:hr.absence',
      capability: 'hr.absence',
      connector: 'hr',
      name: 'Frånvaro per enhet',
      source: 'Personalsystemet',
    };
    expect(cardOf(doc(), view, undefined, place, { entrance: 'managers', offers: [offer] })).toMatchObject({
      name: 'Frånvaro per enhet',
      source: 'Personalsystemet',
    });
    // Unchecked, or one the editor may not know of: by what it points at, from the system its reference names.
    expect(cardOf(doc(), view, undefined, place, { entrance: 'managers' })).toMatchObject({
      name: 'hr.absence',
      source: 'hr',
    });
  });
  test('a link by its own name, a guidance page by its title leading where the workspace says, a tool by its offer', () => {
    const link = itemOf(doc(), 'item-3')!.item;
    expect(cardOf(doc(), link, { resolves: true }, place, { entrance: 'managers' })).toMatchObject({
      kind: 'link',
      name: 'Handboken',
      ref: 'link:https://intranat.kommunen.se/handbok',
    });
    const withPage: EntranceDocument = {
      ...doc(),
      pages: [{ key: 'page-a', slug: 'kom-igang', title: 'Kom igång', blocks: [] }],
    };
    const page = { kind: 'page' as const, key: 'item-p', page: 'page-a' };
    expect(cardOf(withPage, page, undefined, place, { entrance: 'managers' })).toMatchObject({
      name: 'Kom igång',
      slug: 'kom-igang',
      path: '/entrances/managers/kom-igang',
    });
    expect(
      cardOf(withPage, page, undefined, place, {
        entrance: 'managers',
        pagePath: slug => `/admin/entrances/managers/pages/${slug}`,
      }),
    ).toMatchObject({ path: '/admin/entrances/managers/pages/kom-igang' });
    const tool = { kind: 'tool' as const, key: 'item-t', id: 'communication:mailing' };
    expect(
      cardOf(doc(), tool, { resolves: true, name: 'Utskick', source: 'Kommunikation' }, place, {
        entrance: 'managers',
      }),
    ).toMatchObject({
      kind: 'tool',
      view: 'view-a',
      section: 'section-a',
      connector: 'communication',
      tool: 'mailing',
      ref: 'tool:communication:mailing',
    });
  });
});

describe('what the workspace says', () => {
  test('an offer: how many of the readers it is offered to, or that its source decides', () => {
    expect(offerLine({ count: 212, of: 212 }, 'Personalsystemet')).toBe('Erbjuds alla 212');
    expect(offerLine({ count: 14, of: 112 }, 'Personalsystemet')).toBe('Erbjuds 14 av 112');
    expect(offerLine('source-decides', 'Eneo')).toBe('Avgörs i Eneo');
    expect(offerLine(undefined, 'Eneo')).toBe('För få läsare för att räknas');
  });
  test("a card's mark on the canvas, and what Egenskaper tells of it", () => {
    const view = itemOf(doc(), 'item-2')!.item;
    const link = itemOf(doc(), 'item-3')!.item;
    expect(cardMark(view, { resolves: false }, null)).toBe('Visas inte för dig');
    expect(cardMark(view, { resolves: true, nobody: true }, { count: 0, of: 12 })).toBe('Erbjuds ingen läsare');
    expect(cardMark(view, { resolves: true }, { count: 14, of: 112 })).toBe('Erbjuds 14 av 112 läsare');
    expect(cardMark(view, { resolves: true }, { count: 112, of: 112 })).toBeNull();
    expect(cardMark(view, { resolves: true }, 'source-decides')).toBeNull();
    expect(cardMark(link, { resolves: true }, null)).toBeNull();
    expect(reachWords(view, { resolves: true }, { count: 112, of: 112 }, 'Personalsystemet')?.title).toBe(
      'Erbjuds 112 av 112 läsare',
    );
    expect(reachWords(view, { resolves: true }, 'source-decides', 'Eneo')?.title).toBe('Avgörs i Eneo');
    expect(reachWords(view, { resolves: false }, null, '')?.title).toBe('Visas inte för dig');
    expect(reachWords(link, { resolves: true }, null, '')).toBeNull();
    // Said of the kind of thing the card leads to, as board 3 says it of a tool.
    const figure = itemOf(doc(), 'item-1')!.item;
    expect(reachWords(view, { resolves: true }, { count: 112, of: 112 }, '')?.about).toBe(
      'Alla som får läsa ingången får också använda verktyget.',
    );
    expect(reachWords(figure, { resolves: true }, { count: 12, of: 112 }, '')?.about).toBe(
      'Bara de som får se siffran i sitt system ser kortet.',
    );
    expect(reachWords(figure, { resolves: false }, null, '')?.about).toMatch(
      /^Siffran kan vara avstängd eller borttagen/,
    );
  });
  test('where a card stands, what a section holds, and the line under the title', () => {
    expect(cardPlaceWords(0, 6, 'Verktyg')).toBe('Kort 1 av 6 i Verktyg');
    expect(sectionHoldsWords(sectionOf(doc(), 'section-a')!.section)).toBe('1 siffra, 2 kort');
    expect(sectionHoldsWords({ items: [] })).toBe('Inget ännu');
    const names = { units: {}, groups: {} };
    expect(workspaceMeta({ publishedAt: '2026-12-03T09:00:00.000Z' }, doc(), names)).toBe(
      'Du redigerar ingången. Läsarna ser det som publicerades 3 dec. 2026.',
    );
    expect(workspaceMeta({ publishedAt: null }, { views: [doc().views[0]!] }, names)).toBe(
      'Ingången är inte publicerad ännu. Den har vyn Chef, som visas först för alla.',
    );
    expect(workspaceMeta({ publishedAt: null }, doc(), names)).toBe(
      'Ingången är inte publicerad ännu. Den har 2 vyer.',
    );
  });
});

describe('the draft drawn', () => {
  const answer = (revision: number, name = 'Chefer', id = 'original'): EntranceAdminView => ({
    id,
    slug: 'chefer',
    revision,
    draft: { ...doc(), name },
    editors: { mode: 'selected' },
    publishKept: false,
    published: false,
    changed: true,
    publishedRevision: null,
    publishedAt: null,
    updatedAt: '2026-01-01T00:00:00Z',
    mayPublish: true,
    mayManage: true,
    items: {},
    names: { units: {}, groups: {} },
  });
  test('draws the replacement entrance read at the same address even after a higher revision was saved there', () => {
    const replacement = answer(1, 'Ny ingång', 'replacement');
    expect(newestOf(replacement, answer(6))).toEqual(replacement);
  });
  test('is the newer by revision of a read and the last save, so a read that lands after a save never wins', () => {
    expect(newestOf(answer(5, 'read'), answer(6, 'saved'))).toEqual(answer(6, 'saved'));
    expect(newestOf(answer(7, 'read'), answer(6, 'saved'))).toEqual(answer(7, 'read'));
    // On an equal revision the read wins: it also says what a publish or the editors' change did.
    expect(newestOf(answer(6, 'read'), answer(6, 'saved'))).toEqual(answer(6, 'read'));
    expect(newestOf(undefined, answer(6, 'saved'))).toEqual(answer(6, 'saved'));
    expect(newestOf(answer(6, 'read'), null)).toEqual(answer(6, 'read'));
    expect(newestOf(undefined, null)).toBeUndefined();
  });
});
