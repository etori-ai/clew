import { describe, expect, test } from 'bun:test';
import { checkContract } from '@clew/contracts';
import { EntranceDocumentSchema, type EntranceDocument, type EntranceOffer } from '@clew/contracts/entrances';
import {
  KEY_PATTERN,
  addItem,
  addProblem,
  addSection,
  addView,
  changeItem,
  changeSection,
  changeView,
  isAddress,
  isSlug,
  itemOf,
  itemOfOffer,
  keysOf,
  linkItem,
  mayAddView,
  moveItem,
  moveSection,
  moveTo,
  moveView,
  newKey,
  newestOf,
  pageChoiceProblem,
  pageChoices,
  pageItem,
  placedRefs,
  removeItem,
  removeSection,
  removeView,
  sectionOf,
  slugOf,
  withDetails,
} from '../src/pages/admin/entrance-draft';
import {
  ENTRANCES_PATH,
  entranceHref,
  entrancesHref,
  offersHref,
  readerHref,
  settingsHref,
} from '../src/pages/admin/entrance-address';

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
  test("an item's line is the editor's; a link's name and address are its own", () => {
    const lined = changeItem(doc(), 'item-1', { line: ' Sjukfrånvaro i år. ' });
    expect(itemOf(lined, 'item-1')?.item).toEqual({
      kind: 'figure',
      key: 'item-1',
      connector: 'hr',
      area: 'sickLeave',
      line: 'Sjukfrånvaro i år.',
    });
    const unlined = changeItem(lined, 'item-2', { line: '' });
    expect('line' in itemOf(unlined, 'item-2')!.item).toBe(false);
    const link = changeItem(doc(), 'item-3', { line: '', name: ' Chefshandboken ', address: ' https://a.se/b ' });
    expect(itemOf(link, 'item-3')?.item).toEqual({
      kind: 'link',
      key: 'item-3',
      name: 'Chefshandboken',
      address: 'https://a.se/b',
    });
    // A name or address offered for something that is not a link is not kept.
    expect(itemOf(changeItem(doc(), 'item-2', { line: 'x', name: 'y' }), 'item-2')?.item).not.toHaveProperty('name');
    expect(removeItem(doc(), 'item-2').views[0]!.sections[0]!.items.map(i => i.key)).toEqual(['item-1', 'item-3']);
    valid(link);
  });
  test("a card's owner and state are set trimmed, kept when not given, and taken away empty or with none; a figure has neither (D167 item 7)", () => {
    const set = changeItem(doc(), 'item-3', { line: '', owner: '  IT-avdelningen ', state: 'coming' });
    expect(itemOf(set, 'item-3')?.item).toMatchObject({ owner: 'IT-avdelningen', state: 'coming' });
    valid(set);
    // The line alone changed: the two stay.
    expect(itemOf(changeItem(set, 'item-3', { line: 'Ny rad' }), 'item-3')?.item).toMatchObject({
      line: 'Ny rad',
      owner: 'IT-avdelningen',
      state: 'coming',
    });
    const cleared = changeItem(set, 'item-3', { line: '', owner: '   ', state: null });
    expect(itemOf(cleared, 'item-3')!.item).not.toHaveProperty('owner');
    expect(itemOf(cleared, 'item-3')!.item).not.toHaveProperty('state');
    const figure = changeItem(doc(), 'item-1', { line: '', owner: 'HR', state: 'new' });
    expect(itemOf(figure, 'item-1')!.item).not.toHaveProperty('owner');
    expect(itemOf(figure, 'item-1')!.item).not.toHaveProperty('state');
    valid(cleared);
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
  test('points at what the offer is and takes the line its source declares, as the system design says', () => {
    expect(
      itemOfOffer(offer({ kind: 'figure', area: 'sickLeave', description: ' Senaste månaden. ' }), 'item-9'),
    ).toEqual({ kind: 'figure', key: 'item-9', connector: 'hr', area: 'sickLeave', line: 'Senaste månaden.' });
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
      itemOfOffer(offer({ kind: 'action', capability: 'it.order', description: 'x'.repeat(300) }), 'i').line,
    ).toHaveLength(200);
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
  test('are its name, its line and who may read it; an emptied line is not kept', () => {
    const changed = withDetails(doc(), {
      name: ' Chefer ',
      line: '',
      audience: { mode: 'selected', roles: ['manager'] },
    });
    expect(changed.name).toBe('Chefer');
    expect('line' in changed).toBe(false);
    expect(changed.audience).toEqual({ mode: 'selected', roles: ['manager'] });
    expect(changed.views).toEqual(doc().views);
    valid(changed);
  });
  test('an address outside Clew is http or https with no space', () => {
    expect(isAddress('https://a.se')).toBe(true);
    expect(isAddress(' http://a.se/b?c=d ')).toBe(true);
    for (const bad of ['', 'a.se', 'ftp://a.se', 'https://a .se', 'javascript:alert(1)'])
      expect(isAddress(bad)).toBe(false);
  });
});

describe('the addresses of Ingångar', () => {
  test('are English, and a dialog over a page is a part of its query', () => {
    expect(entrancesHref()).toBe(ENTRANCES_PATH);
    expect(entrancesHref(true)).toBe('/admin/entrances?entrance=new');
    expect(entranceHref('managers')).toBe('/admin/entrances/managers');
    expect(entranceHref('managers', { view: 'view-a', item: 'item-1' })).toBe(
      '/admin/entrances/managers?view=view-a&item=item-1',
    );
    expect(entranceHref('managers', { view: 'view-a', place: 'section-b' })).toBe(
      '/admin/entrances/managers?view=view-a&place=section-b',
    );
    expect(settingsHref('managers', { view: 'new' })).toBe('/admin/entrances/managers/settings?view=new');
    expect(settingsHref('managers', { editors: true })).toBe('/admin/entrances/managers/settings?editors=change');
    expect(offersHref('managers', { view: 'view-a', section: 'section-b', kind: 'figure' })).toBe(
      '/admin/entrances/managers/add?view=view-a&section=section-b&kind=figure',
    );
    expect(readerHref('managers')).toBe('/entrances/managers');
  });
});

describe('the draft drawn', () => {
  const answer = (revision: number, name = 'Chefer') => ({ revision, draft: { ...doc(), name } }) as never;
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
