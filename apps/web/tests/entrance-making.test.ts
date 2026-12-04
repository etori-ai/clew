import { describe, expect, test } from 'bun:test';
import {
  RESERVED,
  chosenEditors,
  editorsHref,
  holdsWords,
  refusalField,
  sameEditors,
  slugProblem,
} from '../src/pages/admin/entrance-making';
import { readersWords } from '../src/pages/admin/entrance-words';

const counts = { view: 0, figure: 0, assistant: 0, action: 0, link: 0, page: 0, tool: 0 };

describe('Administration › Ingångar (board 9)', () => {
  test('under an entrance’s name: its views, then what it holds kind by kind, or that it holds nothing yet', () => {
    expect(
      holdsWords({ views: ['Chef', 'Rektor'], counts: { ...counts, view: 1, action: 1, figure: 1, link: 1 } }),
    ).toBe('2 vyer, 2 verktyg, 1 siffra, 1 länk');
    expect(holdsWords({ views: ['Kommunikation'], counts })).toBe('1 vy');
    expect(holdsWords({ views: [], counts })).toBe('Inget ännu');
  });
  test('who reads an entrance: everyone in words, a choice by name, and a choice of nobody said so', () => {
    const names = { units: { 'unit-skola': 'Bergsåkers skola' }, groups: {} };
    expect(readersWords({ mode: 'all' }, names)).toBe('Alla som är inloggade');
    expect(readersWords({ mode: 'selected', roles: ['manager'], units: ['unit-skola'] }, names)).toBe(
      'Chefer, Bergsåkers skola',
    );
    expect(readersWords({ mode: 'selected', roles: [], units: [], groups: [] }, names)).toBe('Ingen är vald');
  });
  test('the editors’ dialog has the list’s address, by the entrance', () => {
    expect(editorsHref('vård')).toBe('/admin/entrances?editors=v%C3%A5rd');
  });
  test('editors are always chosen: everyone from before is nobody chosen, and the same people in another order are no change', () => {
    expect(chosenEditors({ mode: 'all' })).toEqual({ mode: 'selected', roles: [], units: [], groups: [] });
    expect(
      sameEditors({ mode: 'selected', units: ['a', 'b'] }, { mode: 'selected', roles: [], units: ['b', 'a'] }),
    ).toBe(true);
    expect(sameEditors({ mode: 'selected', units: ['a'] }, { mode: 'selected', groups: ['a'] })).toBe(false);
  });
});

describe('making an entrance (board 7)', () => {
  test('an address is said before it is sent: the pattern, and none of Clew’s own', () => {
    expect(slugProblem('vard-och-omsorg')).toBeNull();
    expect(slugProblem('new')).toBe(RESERVED);
    expect(slugProblem('Vård')).toMatch(/^Små bokstäver/);
    expect(slugProblem('-a')).toMatch(/^Små bokstäver/);
  });
  test('the server’s refusal stands at the field it concerns; a document’s own problem at the file', () => {
    expect(refusalField('Adressen används redan av en annan ingång.', false)).toBe('slug');
    expect(refusalField('Den adressen används av Clew. Välj en annan adress för ingången.', false)).toBe('slug');
    expect(refusalField('Ge ingången ett namn.', false)).toBe('name');
    expect(refusalField('Välj vilka som får ändra ingången bland roller, enheter och grupper.', false)).toBe('editors');
    // A link in the document taken in is no refusal of the entrance's address.
    expect(
      refusalField(
        'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:.',
        true,
      ),
    ).toBe('file');
    expect(refusalField('Något gick fel.', false)).toBeNull();
  });
});
