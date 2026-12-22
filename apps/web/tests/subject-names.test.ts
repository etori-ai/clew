import { describe, expect, test } from 'bun:test';
import { ENTITY_NAMES_MAX, type Subject } from '@clew/contracts';
import { SOMEONE, namesReads, personLabel } from '../src/subject-names';

const person = (key: string): Subject => ({ entity: 'person', key });

describe('the reads that name a list’s subjects', () => {
  test('each subject once, in one order whatever order the list draws them in', () => {
    const reads = namesReads([person('erik'), { entity: 'unit', key: 'unit-skola' }, person('anna'), person('erik')]);
    expect(reads).toEqual([[person('anna'), person('erik'), { entity: 'unit', key: 'unit-skola' }]]);
    expect(namesReads([person('anna'), { entity: 'unit', key: 'unit-skola' }, person('erik')])).toEqual(reads);
  });
  test('no read for a list about nobody, and at most 200 subjects to a read', () => {
    expect(namesReads([])).toEqual([]);
    const many = Array.from({ length: 450 }, (_, i) => person(`p${String(i).padStart(3, '0')}`));
    const reads = namesReads([...many, ...many]);
    expect(reads.map(r => r.length)).toEqual([ENTITY_NAMES_MAX, ENTITY_NAMES_MAX, 50]);
    expect(reads.flat()).toEqual(many);
  });
});

describe('what a row that names a person by key is called', () => {
  test('the name the reader may see, whatever the source calls the row', () => {
    expect(personLabel('hr:emp:1003', 'maria.k', 'Maria Källström')).toBe('Maria Källström');
    expect(personLabel('Medarbetare', 'maria.k', 'Maria Källström')).toBe('Maria Källström');
  });
  test('without a name the source’s own words stand, and a key is never shown', () => {
    expect(personLabel('En kollega', undefined, null)).toBe('En kollega');
    expect(personLabel('Omar Haddad', 'omar', null)).toBe('Omar Haddad');
    expect(personLabel('hr:emp:1003', 'maria.k', null)).toBe(SOMEONE);
    expect(personLabel('maria.k', 'maria.k', null)).toBe(SOMEONE);
  });
});
