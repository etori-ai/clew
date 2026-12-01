import { describe, expect, test } from 'bun:test';
import { drawnAbove, leaderLevels, reportingGroups } from '../../apps/web/src/pages/admin/reporting-groups';

const person = (id: string, ...managers: string[]) => ({
  id,
  managers: managers.map(manager => ({ id: manager, name: manager[0]!.toUpperCase() + manager.slice(1) })),
});
const ids = (people: ReadonlyArray<{ id: string }>) => people.map(p => p.id);
const shape = (groups: ReadonlyArray<{ label: string; people: ReadonlyArray<{ id: string }> }>) =>
  groups.map(group => [group.label, ids(group.people)]);

describe('who reports to whom inside one unit (D147)', () => {
  const levels = (leaders: Parameters<typeof leaderLevels>[0]) => leaderLevels(leaders).map(ids);
  test('leaders who report to another leader of the unit are a level under the one who reports out of it', () => {
    // An environment office: the director reports to the municipal director, the two deputies to the director.
    expect(levels([person('ebba', 'malte'), person('malte', 'axel'), person('petra', 'malte')])).toEqual([
      ['malte'],
      ['ebba', 'petra'],
    ]);
  });
  test('leaders who report out of the unit, to nobody or carry no managers are one level, in the order they came', () => {
    const leaders = [person('hillevi', 'mattias'), person('karin', 'mattias'), person('nils'), { id: 'directory' }];
    expect(leaderLevels(leaders)).toEqual([leaders]);
    expect(leaderLevels([])).toEqual([]);
  });
  test('each level stands under the one it reports to, the nearest first, a level in the order given', () => {
    expect(
      levels([
        person('e', 'd'), // Two steps from the top.
        person('a'),
        person('f', 'a', 'b'),
        person('b'),
        person('c', 'b'),
        person('d', 'a'),
      ]),
    ).toEqual([['a', 'b'], ['f', 'c', 'd'], ['e']]);
  });
  test('leaders who report in a circle are each on one level, and one of them is first', () => {
    expect(levels([person('a', 'b'), person('b', 'c'), person('c', 'a')])).toEqual([['c'], ['b'], ['a']]);
  });

  test('the chart draws whom somebody reports to only when everybody they report to stands right above them, and nobody else', () => {
    const above = (...ids: string[]) => new Set(ids);
    expect(drawnAbove(person('ebba', 'malte'), above('malte'))).toBe(true);
    expect(drawnAbove(person('otto', 'ebba', 'petra'), above('petra', 'ebba'))).toBe(true);
    // Somebody above who is not their manager: the line would say that they report to both.
    expect(drawnAbove(person('ebba', 'malte'), above('malte', 'petra'))).toBe(false);
    // A manager who is not above: on another unit, or two levels up.
    expect(drawnAbove(person('otto', 'ebba', 'zara'), above('ebba'))).toBe(false);
    expect(drawnAbove(person('malte', 'axel'), above())).toBe(false);
    // Nobody to report to, and a person the directory's read gives no managers for: nothing is drawn of them.
    expect(drawnAbove(person('vd'), above())).toBe(false);
    expect(drawnAbove({ id: 'directory' }, above('malte'))).toBe(false);
  });

  test('employees are listed under whom they report to: the unit’s leaders in their order, others, the top of a line, then nobody', () => {
    const groups = reportingGroups(
      [
        person('agnes', 'petra'),
        person('albin', 'ebba'),
        person('axel', 'malte'),
        person('cecilia', 'ebba'),
        person('hugo'),
        { ...person('vd'), top: true as const }, // Others report to them, and their employments name nobody.
        person('ines', 'zara'), // A manager on another unit.
        person('jenny', 'bo'), // Another one, before Zara by name.
        person('otto', 'ebba', 'petra'),
      ],
      ['malte', 'ebba', 'petra'],
    );
    expect(shape(groups)).toEqual([
      ['Rapporterar till Malte', ['axel']],
      ['Rapporterar till Ebba', ['albin', 'cecilia']],
      ['Rapporterar till Ebba och Petra', ['otto']],
      ['Rapporterar till Petra', ['agnes']],
      ['Rapporterar till Bo', ['jenny']],
      ['Rapporterar till Zara', ['ines']],
      ['Överst i rapporteringen', ['vd']],
      ['Utan chef', ['hugo']],
    ]);
    expect(new Set(groups.map(group => group.key)).size).toBe(groups.length);
  });
  test('people who all report to the same, or carry no managers, are one group', () => {
    expect(shape(reportingGroups([person('a', 'erik'), person('b', 'erik')], ['erik']))).toEqual([
      ['Rapporterar till Erik', ['a', 'b']],
    ]);
    expect(shape(reportingGroups([{ id: 'a' }, { id: 'b' }]))).toEqual([['Utan chef', ['a', 'b']]]);
    expect(reportingGroups([])).toEqual([]);
  });
});
