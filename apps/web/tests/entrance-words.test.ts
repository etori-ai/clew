import { describe, expect, test } from 'bun:test';
import type { EntranceItem } from '@clew/contracts/entrances';
import {
  audienceParts,
  audienceWords,
  countsWords,
  editorsWords,
  entrancesMeta,
  hostOf,
  itemKindLine,
  itemName,
  offeredWords,
  opensFirstWords,
  stateOf,
  viewHoldsWords,
  withoutPart,
} from '../src/pages/admin/entrance-words';

/**
 * What Administration › Ingångar says (D165): how much an entrance holds, whom an audience names, how many of its
 * readers a thing is offered to (item 7: a sum that names nobody, or the source's own word), and its state.
 */
const names = { units: { 'u-it': 'IT och digitalisering' }, groups: { rektorer: 'Rektorer' } };

describe('what an entrance holds', () => {
  test("is said kind by kind as the reader's page says them, a view and an action both a tool", () => {
    expect(countsWords({ view: 2, figure: 1, assistant: 0, action: 0, link: 3, page: 0, tool: 0 })).toBe(
      '2 verktyg, 1 siffra, 3 länkar',
    );
    expect(countsWords({ view: 1, figure: 0, assistant: 2, action: 1, link: 0, page: 0, tool: 0 })).toBe(
      '2 verktyg, 2 assistenter',
    );
    expect(countsWords({ view: 0, figure: 0, assistant: 0, action: 1, link: 1, page: 0, tool: 0 })).toBe(
      '1 verktyg, 1 länk',
    );
    expect(countsWords({ view: 0, figure: 0, assistant: 0, action: 0, link: 0, page: 0, tool: 0 })).toBe('Inget ännu');
    // Board 14: the pages first, "24 sidor, 4 verktyg".
    expect(countsWords({ view: 3, figure: 0, assistant: 0, action: 1, link: 0, page: 24, tool: 0 })).toBe(
      '24 sidor, 4 verktyg',
    );
    expect(countsWords({ view: 0, figure: 0, assistant: 0, action: 0, link: 0, page: 1, tool: 0 })).toBe('1 sida');
    // A tool of a connected system (D166) is a tool on the reader's page too.
    expect(countsWords({ view: 1, figure: 0, assistant: 0, action: 0, link: 0, page: 0, tool: 2 })).toBe('3 verktyg');
  });
  test('a view says its sections and its cards, as board 16 does', () => {
    const view = {
      key: 'v',
      name: 'Chef',
      opensFirstFor: { mode: 'all' as const },
      sections: [
        { key: 's', heading: 'A', items: [{ kind: 'link' as const, key: 'i', name: 'L', address: 'https://a.se' }] },
        { key: 't', heading: 'B', items: [] },
      ],
    };
    expect(viewHoldsWords(view)).toBe('2 avsnitt, 1 kort');
  });
  test("the list's facts line counts the entrances and those published", () => {
    expect(entrancesMeta([{ published: true }, { published: false }, { published: true }])).toBe(
      '3 ingångar, 2 publicerade',
    );
    expect(entrancesMeta([{ published: true }])).toBe('1 ingång, 1 publicerad');
  });
});

describe('an audience', () => {
  test('is named part by part, a unit or a group the directory no longer has said as such', () => {
    const audience = {
      mode: 'selected' as const,
      roles: ['manager' as const],
      units: ['u-it', 'u-gone'],
      groups: ['rektorer'],
    };
    expect(audienceParts(audience, names).map(p => p.name)).toEqual([
      'Chefer',
      'IT och digitalisering',
      'En enhet som inte finns längre',
      'Rektorer',
    ]);
    expect(audienceWords({ mode: 'all' }, names)).toBe('alla');
    expect(audienceWords({ mode: 'selected', units: ['u-it'], groups: ['rektorer'] }, names)).toBe(
      'IT och digitalisering och Rektorer',
    );
    expect(audienceWords({ mode: 'selected' }, names)).toBe('ingen');
    expect(opensFirstWords({ opensFirstFor: { mode: 'all' } }, names)).toBe('Visas först för alla.');
  });
  test('named by its id where the answer named nothing at all, as after a saved change whose names failed', () => {
    const none = { units: {}, groups: {} };
    expect(audienceWords({ mode: 'selected', units: ['u-it'], groups: ['rektorer'] }, none)).toBe(
      'Enhet u-it och Grupp rektorer',
    );
  });
  test('as editors, says when nobody but an administrator keeps the entrance', () => {
    expect(editorsWords({ mode: 'all' }, names)).toBe('Alla som är inloggade');
    expect(editorsWords({ mode: 'selected', roles: [], units: [], groups: [] }, names)).toBe('Bara administratörer');
    expect(editorsWords({ mode: 'selected', units: ['u-it'], groups: ['rektorer'] }, names)).toBe(
      'IT och digitalisering, Rektorer',
    );
  });
  test('loses one part and keeps the rest', () => {
    expect(
      withoutPart(
        { mode: 'selected', roles: ['manager'], units: ['u-it'], groups: ['rektorer'] },
        { kind: 'unit', id: 'u-it' },
      ),
    ).toEqual({
      mode: 'selected',
      roles: ['manager'],
      units: [],
      groups: ['rektorer'],
    });
  });
});

describe('how many readers a thing is offered to', () => {
  test('is a sum, all of them, the source to decide, or too few to count, never a blank', () => {
    expect(offeredWords({ count: 312, of: 340 }, 'Personalsystemet')).toBe('312 av 340');
    expect(offeredWords({ count: 1200, of: 1200 }, 'Personalsystemet')).toBe('Alla 1 200');
    expect(offeredWords({ count: 0, of: 0 }, 'Personalsystemet')).toBe('0 av 0');
    expect(offeredWords('source-decides', 'Eneo')).toBe('Avgörs i Eneo');
    expect(offeredWords(undefined, 'Personalsystemet')).toBe('För få läsare för att räknas');
  });
});

describe("an entrance's state", () => {
  test('is a draft until published, and says when the draft has changes not yet published', () => {
    expect(stateOf({ published: false, changed: true })).toEqual({ label: 'Utkast', tone: 'neutral' });
    expect(stateOf({ published: true, changed: true })).toEqual({
      label: 'Ändringar är inte publicerade',
      tone: 'warning',
    });
    expect(stateOf({ published: true, changed: false })).toEqual({ label: 'Publicerad', tone: 'success' });
  });
});

describe('an item', () => {
  const link: EntranceItem = { kind: 'link', key: 'l', name: 'Handboken', address: 'https://intranat.kommunen.se/a' };
  const view: EntranceItem = { kind: 'view', key: 'v', capability: 'hr.absence' };
  test('is named by its source, a link by its own name, and one its source does not name by what it points at', () => {
    expect(itemName(link, { resolves: true })).toBe('Handboken');
    expect(itemName(view, { resolves: true, name: 'Frånvaro', source: 'HR' })).toBe('Frånvaro');
    expect(itemName(view, { resolves: false })).toBe('hr.absence');
    // One that does not resolve for the editor is drawn by the name the server gives where they may know its system.
    expect(itemName(view, { resolves: false, name: 'Frånvaro', source: 'Personalsystemet' })).toBe('Frånvaro');
    expect(itemKindLine(view, { resolves: false, name: 'Frånvaro', source: 'Personalsystemet' })).toBe(
      'Verktyg · Personalsystemet',
    );
    expect(itemName({ kind: 'figure', key: 'f', connector: 'hr', area: 'sick' }, undefined)).toBe('hr/sick');
  });
  test('says its kind and where it is from over its name', () => {
    expect(itemKindLine(link, { resolves: true })).toBe('Länk · intranat.kommunen.se');
    expect(itemKindLine(view, { resolves: true, name: 'Frånvaro', source: 'Personalsystemet' })).toBe(
      'Verktyg · Personalsystemet',
    );
    expect(itemKindLine({ kind: 'action', key: 'a', capability: 'it.order' }, { resolves: true, source: 'IT' })).toBe(
      'Verktyg · IT',
    );
    expect(itemKindLine({ kind: 'figure', key: 'f', connector: 'hr', area: 'sick' }, undefined)).toBe('Siffra');
    expect(itemKindLine(view, { resolves: false })).toBe('Verktyg');
    expect(hostOf('not an address')).toBe('not an address');
  });
});
