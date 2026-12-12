import { describe, expect, test } from 'bun:test';
import type { View } from '../../packages/contracts/src/index';
import { WORKBENCH_TABLE_ROWS_MAX } from '../../packages/contracts/src/workbench';
import { tableLines, tableOf } from '../../packages/connectors/src/index';

/**
 * A read's answer as a table for the workbench (D176 item 5): the rows a `table` or `list` view draws, under the view's
 * Swedish labels, each value typed, and never a property the view does not draw; and those rows as JSON Lines, bounded.
 */
const view: View = {
  kind: 'table',
  title: 'leverantor',
  fields: [
    { key: 'belopp', label: 'Belopp', format: 'number' },
    { key: 'leverantor', label: 'Leverantör' },
    { key: 'forfaller', label: 'Förfaller', format: 'date' },
    { key: 'betald', label: 'Betald', format: 'instant' },
    { key: 'status', label: 'Status', format: 'status' },
    { key: 'attesterad', label: 'Attesterad' },
    { key: 'handlaggare', label: 'Handläggare' },
    { key: 'lank', label: 'Länk', format: 'link' },
    { key: 'annat', label: 'Belopp' },
  ],
  subject: { entity: 'person', key: 'anvandare' },
};
const row = {
  leverantor: 'Ramirent',
  belopp: '1250,50',
  forfaller: '2026-12-20',
  betald: '2026-12-01T09:30:00Z',
  status: 'closed',
  attesterad: true,
  handlaggare: { id: 'p1', name: 'Hillevi Berg' },
  lank: 'https://example.org/faktura/1',
  annat: 7,
  anvandare: 'hillevi',
  hemligt: 'aldrig i tabellen',
};

describe('a read as a table for the workbench (D176 item 5)', () => {
  test('rows under the view’s labels, the naming field first, made unique, values typed, and nothing the view does not draw', () => {
    const table = tableOf(view, { rows: [row, { leverantor: 'Tomt' }] })!;
    expect(table.columns).toEqual([
      'Leverantör',
      'Belopp',
      'Förfaller',
      'Betald',
      'Status',
      'Attesterad',
      'Handläggare',
      'Belopp (2)',
      'Användarnamn',
    ]);
    expect(table.rows[0]).toEqual({
      Leverantör: 'Ramirent',
      Belopp: 1250.5,
      Förfaller: '2026-12-20',
      Betald: '2026-12-01T09:30:00Z',
      Status: 'Stängd',
      Attesterad: true,
      Handläggare: 'Hillevi Berg',
      'Belopp (2)': 7,
      Användarnamn: 'hillevi',
    });
    // Every row has every column, a value it lacks as null.
    expect(table.rows[1]).toEqual({
      Leverantör: 'Tomt',
      Belopp: null,
      Förfaller: null,
      Betald: null,
      Status: null,
      Attesterad: null,
      Handläggare: null,
      'Belopp (2)': null,
      Användarnamn: null,
    });
    expect(JSON.stringify(table)).not.toContain('aldrig i tabellen');
    expect(JSON.stringify(table)).not.toContain('example.org');
    expect(table.total).toBe(2);
    expect(table.cut).toBeUndefined();
  });
  test('a list is a table too; any other view, or an answer without rows, is none', () => {
    expect(tableOf({ ...view, kind: 'list' } as View, { rows: [row] })?.rows).toHaveLength(1);
    expect(tableOf({ kind: 'detail', title: 'a', fields: [{ key: 'a', label: 'A' }] } as View, row)).toBeUndefined();
    expect(tableOf(undefined, { rows: [row] })).toBeUndefined();
    expect(tableOf(view, { other: [] })).toBeUndefined();
  });
  test('a view whose naming field it does not draw names it "Namn"', () => {
    const named = tableOf(
      { kind: 'table', title: 'id', fields: [{ key: 'antal', label: 'Antal', format: 'number' }] } as View,
      { rows: [{ id: 'A-1', antal: 3 }] },
    )!;
    expect(named.columns).toEqual(['Namn', 'Antal']);
    expect(named.rows).toEqual([{ Namn: 'A-1', Antal: 3 }]);
  });
  test('at most the bound of rows, and said so', () => {
    const many = Array.from({ length: WORKBENCH_TABLE_ROWS_MAX + 3 }, (_, i) => ({ leverantor: `L${i}`, belopp: i }));
    const table = tableOf(view, { rows: many })!;
    expect(table.rows).toHaveLength(WORKBENCH_TABLE_ROWS_MAX);
    expect(table.total).toBe(WORKBENCH_TABLE_ROWS_MAX + 3);
    expect(table.cut).toBe(true);
  });
  test('JSON Lines of the rows, whole rows only within the bound, and said so when cut', () => {
    const rows = [
      { A: 1, B: 'å' },
      { A: 2, B: null },
      { A: 3, B: 'x' },
    ];
    const all = tableLines(rows);
    expect(new TextDecoder().decode(all.bytes)).toBe('{"A":1,"B":"å"}\n{"A":2,"B":null}\n{"A":3,"B":"x"}\n');
    expect(all.rows).toBe(3);
    expect(all.cut).toBeUndefined();
    const first = new TextEncoder().encode('{"A":1,"B":"å"}\n').byteLength;
    const cut = tableLines(rows, first + 5);
    expect(new TextDecoder().decode(cut.bytes)).toBe('{"A":1,"B":"å"}\n');
    expect(cut.rows).toBe(1);
    expect(cut.cut).toBe(true);
  });
  test('a column keeps one kind of value: grouped and comma numbers are numbers, other text in a number field is nothing, a date field holds days and an instant field moments', () => {
    const table = tableOf(view, {
      rows: [
        { leverantor: 'A', belopp: '1 234,50', forfaller: '2026-05-01T08:30:00Z', betald: '2026-05-01' },
        {
          leverantor: 'B',
          belopp: '12\u00a0000',
          forfaller: '2026-12-31T23:30:00Z',
          betald: '2026-05-01T08:30:00+02:00',
        },
        { leverantor: 'C', belopp: 'saknas', forfaller: '2026-05-02', betald: null },
        { leverantor: 'D', belopp: '\u2212300.25' },
      ],
    })!;
    expect(table.rows.map(r => r.Belopp)).toEqual([1234.5, 12000, null, -300.25]);
    expect(table.rows.map(r => r.Förfaller)).toEqual(['2026-05-01', '2027-01-01', '2026-05-02', null]);
    expect(table.rows.map(r => r.Betald)).toEqual(['2026-05-01T00:00:00Z', '2026-05-01T08:30:00+02:00', null, null]);
  });
});
