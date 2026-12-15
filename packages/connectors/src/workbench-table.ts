/** A separate media type keeps an old connector from interpreting the signed schema row as data. */
export const TYPED_TABLE_MEDIA = 'application/vnd.clew.typed-table.v1+ndjson';
export type WorkbenchColumn =
  { name: string; type: 'identifier' | 'text' | 'date' } | { name: string; type: 'decimal'; scale: number };

/**
 * Opt-in material for a connector supporting typed tables. Pass source strings (including decimal amounts),
 * never amounts already rounded to a JS number. The connector validates every row before sending it to the reader.
 * Use as `{ space, name, ...typedWorkbenchTable(columns, rows) }` in Registry.putMaterial.
 */
export function typedWorkbenchTable(
  columns: readonly WorkbenchColumn[],
  rows: readonly (readonly (string | null)[])[],
) {
  const lines = [JSON.stringify({ columns })];
  for (const row of rows) {
    // Serialization otherwise silently replaces missing array elements and undefined with null.
    if (row.length !== columns.length || Array.from(row).some(value => value !== null && typeof value !== 'string'))
      throw new TypeError('Expected a string or explicit null for each typed column.');
    lines.push(JSON.stringify(row));
  }
  return {
    kind: 'table' as const,
    mediaType: TYPED_TABLE_MEDIA,
    bytes: new TextEncoder().encode(lines.join('\n') + '\n'),
  };
}
