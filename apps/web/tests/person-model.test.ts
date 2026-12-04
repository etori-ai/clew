import { describe, expect, test } from 'bun:test';
import type { LinePerson, ReportingLine } from '@clew/contracts';
import {
  employmentChain,
  employmentLabel,
  employmentPercent,
  employmentTitles,
  gapText,
  higherText,
  initialsOf,
  leadsText,
  reportsFigure,
} from '../src/pages/person-model';

/** The words of a person's profile (D114): the percentage of full time and what an employment is called. */
const plain = (text: string) => text.replace(/\s/g, ' ');

describe('a profile', () => {
  test('a percentage reads as meant, with at most two decimals, whatever binary floating point made of it (G1)', () => {
    // A provisioner that multiplies a 0–1 fraction by 100: eight whole percentages come out a hair off.
    for (const whole of [7, 14, 28, 29, 55, 56, 57, 58]) {
      const sent = (whole / 100) * 100;
      expect(sent).not.toBe(whole);
      expect(plain(employmentPercent(sent))).toBe(`${whole} %`);
    }
    expect(plain(employmentPercent(0.575 * 100))).toBe('57,5 %');
    expect(plain(employmentPercent(100 / 3))).toBe('33,33 %');
    expect(plain(employmentPercent(12.5))).toBe('12,5 %');
    expect(plain(employmentPercent(100))).toBe('100 %');
    expect(plain(employmentPercent(0))).toBe('0 %');
  });
  test('an employment is called by its title, else its unit, else, its unit removed, by the word alone', () => {
    expect(employmentLabel({ unitId: 'skola', unitLabel: 'Skolan', title: 'Rektor' })).toBe('Rektor');
    expect(employmentLabel({ unitId: 'skola', unitLabel: 'Skolan' })).toBe('Skolan');
    expect(employmentLabel({ unitId: 'borta', employmentType: 'Tillsvidare' })).toBe('Anställning');
  });
  test('the line under the name is the titles of the employments, each once and in the order sent; none when no employment has one (D124 item 6)', () => {
    expect(
      employmentTitles([
        { unitId: 'skola', unitLabel: 'Skolan', title: 'Lärare' },
        { unitId: 'skola', unitLabel: 'Skolan', title: 'Förstelärare' },
        { unitId: 'fritids', unitLabel: 'Fritids', title: 'Lärare' },
        { unitId: 'borta' },
      ]),
    ).toBe('Lärare, Förstelärare');
    expect(employmentTitles([{ unitId: 'skola', unitLabel: 'Skolan' }])).toBeNull();
    expect(employmentTitles([])).toBeNull();
  });
});

/** Whom an employment reports to on a person's page (D155): the rows it draws and the words it says. */
describe("an employment's reporting line", () => {
  const above = (): LinePerson[][] => [
    [{ key: 'otto', name: 'Otto Vik', title: 'verksamhetschef', opens: true }],
    [{ key: 'lovisa', name: 'Lovisa Udd', opens: true }],
    [{ key: 'axel', name: 'Axel Svan', title: 'Kommundirektör' }],
  ];
  const line = (values: Partial<ReportingLine> = {}): ReportingLine => ({ leads: [], reports: 0, ...values });
  test('everyone above the manager stands over them, the highest first, and the manager the employment names last', () => {
    expect(employmentChain(above(), 'someone')).toEqual({
      higher: [
        // The top of the line first. The row after it reports to it, so the line under it runs down to that row.
        { person: above()[2]![0]!, line: 'Kommundirektör', you: false, joins: true },
        // No title: the row has the name alone. The manager reports to it.
        { person: above()[1]![0]!, you: false, joins: true },
      ],
      // A title starts with a capital, however the directory wrote it. The person of the page reports to the manager.
      managers: [{ person: above()[0]![0]!, line: 'Verksamhetschef', you: false, joins: true }],
    });
  });
  test('a manager with two managers of their own has both above them, with the line under the last of the two only', () => {
    const chain = employmentChain(
      [
        [{ key: 'hillevi', name: 'Hillevi Berg', title: 'Rektor' }],
        [
          { key: 'omar', name: 'Omar Ali' },
          { key: 'otto', name: 'Otto Vik' },
        ],
        [{ key: 'axel', name: 'Axel Svan' }],
      ],
      'someone',
    )!;
    expect(chain.managers.map(row => row.person.name)).toEqual(['Hillevi Berg']);
    expect(chain.higher.map(row => [row.person.name, row.joins])).toEqual([
      ['Axel Svan', true],
      ['Omar Ali', false],
      ['Otto Vik', true],
    ]);
  });
  test('the reader is told which row is theirs, as the manager or further up', () => {
    expect(employmentChain(above(), 'otto')!.managers.map(row => row.you)).toEqual([true]);
    expect(employmentChain(above(), 'lovisa')!.higher.map(row => row.you)).toEqual([false, true]);
  });
  test('an employment that reports to nobody has no chain, and a manager with nobody above has nothing folded', () => {
    expect(employmentChain(undefined, 'someone')).toBeNull();
    expect(employmentChain([], 'someone')).toBeNull();
    expect(employmentChain([above()[0]!], 'someone')!.higher).toEqual([]);
  });
  test('the initials of the page’s own person, as an avatar writes them: the first and the last word', () => {
    expect(initialsOf('Saga Edberg')).toBe('SE');
    expect(initialsOf('Hillevi Wilhelmina Bergenstråhle-Lindqvist')).toBe('HB');
    expect(initialsOf('åsa  öhman')).toBe('ÅÖ');
    expect(initialsOf('Alice')).toBe('A');
    expect(initialsOf('Northwind Workbench (automation)')).toBe('NA');
    expect(initialsOf('')).toBe('');
  });
  test('the button over a manager says what a press does and how many stand above', () => {
    expect(higherText(1, false)).toBe('Visa 1 chef ovanför');
    expect(higherText(4, false)).toBe('Visa 4 chefer ovanför');
    expect(higherText(4, true)).toBe('Dölj 4 chefer ovanför');
  });
  test('someone who reports to nobody has the reason in words, as Administration › Organisation says it', () => {
    // Somebody an employment gives a manager has no reason to tell: the employment says to whom.
    expect(gapText(line())).toBeNull();
    expect(gapText(line({ gap: 'none' }))).toBe('Ingen chef angiven.');
    expect(gapText(line({ gap: 'inactive' }))).toBe('Chefen är avstängd.');
    expect(
      gapText(
        line({
          gap: 'round',
          circle: [
            { key: 'otto', name: 'Otto Vik' },
            { key: 'axel', name: 'Axel Svan' },
          ],
        }),
      ),
    ).toBe('Rapporterar i cirkel med Otto Vik och Axel Svan.');
    // A circle without anybody named in it still says something true.
    expect(gapText(line({ gap: 'round' }))).toBe('Ingen chef angiven.');
  });
  test('how many report to the person, in two parts: the number as the house writes one, and the rest of the sentence under it', () => {
    expect(reportsFigure(0, 'Lisa Frisk', false)).toBeNull();
    expect(reportsFigure(1, 'Lisa Frisk', false)).toEqual({ value: '1', line: 'person rapporterar till Lisa Frisk' });
    expect(reportsFigure(16, 'Lisa Frisk', true)).toEqual({ value: '16', line: 'personer rapporterar till dig' });
    expect(plain(reportsFigure(1912, 'Lisa Frisk', false)!.value)).toBe('1 912');
  });
  test('how many units a person leads, at the end of the heading: one, several, and nothing for none', () => {
    expect(leadsText(0)).toBeUndefined();
    expect(leadsText(1)).toBe('1 enhet');
    expect(leadsText(9)).toBe('9 enheter');
  });
});
