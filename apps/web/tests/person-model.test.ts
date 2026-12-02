import { describe, expect, test } from 'bun:test';
import type { LinePerson, ReportingLine } from '@clew/contracts';
import {
  employmentChain,
  employmentLabel,
  employmentPercent,
  employmentTitles,
  gapText,
  higherText,
  reportsText,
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
  test('the manager the employment names stands alone, and everyone above them follows nearest first', () => {
    expect(employmentChain(above(), 'someone')).toEqual({
      // A title starts with a capital, however the directory wrote it.
      managers: [{ person: above()[0]![0]!, line: 'Verksamhetschef', you: false, joins: false }],
      higher: [
        // No title: the row has the name alone. It reports to the row after it, so an arrow points down from it.
        { person: above()[1]![0]!, you: false, joins: true },
        // Nobody stands above the last row, so no arrow leaves it.
        { person: above()[2]![0]!, line: 'Kommundirektör', you: false, joins: false },
      ],
    });
  });
  test('a manager with two managers of their own has both above them, with an arrow from the last of the two only', () => {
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
      ['Omar Ali', false],
      ['Otto Vik', true],
      ['Axel Svan', false],
    ]);
  });
  test('the reader is told which row is theirs, as the manager or further up', () => {
    expect(employmentChain(above(), 'otto')!.managers.map(row => row.you)).toEqual([true]);
    expect(employmentChain(above(), 'lovisa')!.higher.map(row => row.you)).toEqual([true, false]);
  });
  test('an employment that reports to nobody has no chain, and a manager with nobody above has nothing folded', () => {
    expect(employmentChain(undefined, 'someone')).toBeNull();
    expect(employmentChain([], 'someone')).toBeNull();
    expect(employmentChain([above()[0]!], 'someone')!.higher).toEqual([]);
  });
  test('the fold over the people above a manager says how many they are', () => {
    expect(higherText(1)).toBe('Ledet uppåt · 1 chef');
    expect(higherText(4)).toBe('Ledet uppåt · 4 chefer');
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
  test('how many report to the person: one, several, to the reader on their own page, and nothing for nobody', () => {
    expect(reportsText(0, 'Lisa Frisk', false)).toBeNull();
    expect(reportsText(1, 'Lisa Frisk', false)).toBe('1 person rapporterar till Lisa Frisk.');
    expect(reportsText(16, 'Lisa Frisk', false)).toBe('16 personer rapporterar till Lisa Frisk.');
    expect(reportsText(16, 'Lisa Frisk', true)).toBe('16 personer rapporterar till dig.');
  });
});
