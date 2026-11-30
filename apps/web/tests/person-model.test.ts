import { describe, expect, test } from 'bun:test';
import type { ReportingLine } from '@clew/contracts';
import {
  chainRows,
  employmentLabel,
  employmentPercent,
  employmentTitles,
  gapText,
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

/** The reporting chain of a person's page (D155): the rows it draws and the words it says. */
describe('a reporting chain', () => {
  const lisa = { key: 'lisa', name: 'Lisa Frisk', title: 'Enhetschef' };
  const line = (values: Partial<ReportingLine> = {}): ReportingLine => ({
    above: [
      [{ key: 'otto', name: 'Otto Vik', title: 'Verksamhetschef', opens: true }],
      [{ key: 'lovisa', name: 'Lovisa Udd', opens: true }],
      [{ key: 'axel', name: 'Axel Svan', title: 'Kommundirektör' }],
    ],
    leads: [],
    reports: 0,
    ...values,
  });
  test('the rows run from the top of the organisation down to the person, who is last and the current one', () => {
    expect(chainRows(line(), lisa, 'someone')).toEqual([
      { person: line().above[2]![0]!, line: 'Kommundirektör', you: false, current: false, joins: true },
      // No title: the row has the name alone.
      { person: line().above[1]![0]!, you: false, current: false, joins: true },
      {
        person: line().above[0]![0]!,
        line: 'Verksamhetschef · närmaste chef',
        you: false,
        current: false,
        joins: true,
      },
      // Nothing reports to the last row, so no arrow leads up to it.
      { person: lisa, line: 'Enhetschef', you: false, current: true, joins: false },
    ]);
  });
  test('two nearest managers are two rows in the order given, each said to be the nearest; one without a title says only that', () => {
    const two = line({
      above: [
        [
          { key: 'hillevi', name: 'Hillevi Berg', title: 'Rektor' },
          { key: 'omar', name: 'Omar Ali' },
        ],
        [{ key: 'axel', name: 'Axel Svan' }],
      ],
    });
    const rows = chainRows(two, lisa, 'someone');
    expect(rows.map(row => [row.person.name, row.line])).toEqual([
      ['Axel Svan', undefined],
      ['Hillevi Berg', 'Rektor · närmaste chef'],
      ['Omar Ali', 'Närmaste chef'],
      ['Lisa Frisk', 'Enhetschef'],
    ]);
    // An arrow leads up to a step from the one below: none between the two who stand on the same step.
    expect(rows.map(row => row.joins)).toEqual([true, false, true, false]);
  });
  test('the reader is told which row is theirs, wherever on the chain; never on their own page, where they are the last row', () => {
    expect(chainRows(line(), lisa, 'lovisa').map(row => row.you)).toEqual([false, true, false, false]);
    expect(chainRows(line(), lisa, 'lisa').map(row => row.you)).toEqual([false, false, false, false]);
  });
  test('someone who reports to nobody has no rows and the reason in words, as Administration › Organisation says it', () => {
    expect(chainRows(line({ above: [], gap: 'none' }), lisa, 'someone')).toEqual([]);
    expect(gapText(line())).toBeNull();
    expect(gapText(line({ above: [], gap: 'none' }))).toBe('Ingen chef angiven.');
    expect(gapText(line({ above: [], gap: 'inactive' }))).toBe('Chefen är avstängd.');
    expect(
      gapText(
        line({
          above: [],
          gap: 'round',
          circle: [
            { key: 'otto', name: 'Otto Vik' },
            { key: 'axel', name: 'Axel Svan' },
          ],
        }),
      ),
    ).toBe('Rapporterar i cirkel med Otto Vik och Axel Svan.');
    // A line with nobody above and no reason given still says something true.
    expect(gapText(line({ above: [] }))).toBe('Ingen chef angiven.');
  });
  test('how many report to the person: one, several, to the reader on their own page, and nothing for nobody', () => {
    expect(reportsText(0, 'Lisa Frisk', false)).toBeNull();
    expect(reportsText(1, 'Lisa Frisk', false)).toBe('1 person rapporterar till Lisa Frisk.');
    expect(reportsText(16, 'Lisa Frisk', false)).toBe('16 personer rapporterar till Lisa Frisk.');
    expect(reportsText(16, 'Lisa Frisk', true)).toBe('16 personer rapporterar till dig.');
  });
});
