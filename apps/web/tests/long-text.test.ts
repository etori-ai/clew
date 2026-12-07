import { describe, expect, test } from 'bun:test';
import { entriesOf } from '../src/components/views/long-text';

describe('a free text’s entries (D164)', () => {
  test('a line of only --- ends an entry; a text without one is one entry', () => {
    expect(entriesOf('Skärmen är svart.\n\nLaddaren lyser.')).toEqual(['Skärmen är svart.\n\nLaddaren lyser.']);
    expect(entriesOf('Skärmen är svart.\n\n---\n\n2026-12-04 09:10 Handläggare\nVi byter skärmen.')).toEqual([
      'Skärmen är svart.',
      '2026-12-04 09:10 Handläggare\nVi byter skärmen.',
    ]);
  });
  test('a dash inside a line, or a longer rule, is text; an empty entry is left out', () => {
    expect(entriesOf('Kabel --- saknas\n----\nslut')).toEqual(['Kabel --- saknas\n----\nslut']);
    expect(entriesOf('---\nFörsta\n  ---  \n\n---\nAndra\n---')).toEqual(['Första', 'Andra']);
  });
});
