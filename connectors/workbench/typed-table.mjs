// The pinned engine infers types even inside quoted CSV cells. Supply only tagged text, then decode in a
// projection over the materialized table. Data never becomes SQL and the caller sees the declared names.
import { invalid } from './material.mjs';
import { COLUMNS_MAX, TABLE_ROWS_MAX } from './manifest.mjs';

export const TYPED_TABLE_MEDIA = 'application/vnd.clew.typed-table.v1+ndjson';
const refused = () => invalid('Tabellen stämmer inte med de angivna kolumnerna och datatyperna.');
const missing = 'clewNULL';
const quote = name => '"' + name.replaceAll('"', '""') + '"';

function descriptor(column) {
  const { name, type, scale } = column ?? {};
  if (typeof name !== 'string' || name.length < 1 || name.length > 200 || !name.trim() || /[\u0000-\u001f]/.test(name))
    throw refused();
  if (type === 'decimal' && Number.isInteger(scale) && scale >= 0 && scale <= 18)
    return { name, type, scale, sql: 'DECIMAL(38,' + scale + ')' };
  if (['identifier', 'text', 'date'].includes(type) && scale === undefined)
    return { name, type, sql: type === 'date' ? 'DATE' : 'VARCHAR' };
  throw refused();
}

function encode(value, column) {
  if (value === null) return missing;
  if (typeof value !== 'string' || value.length > 4000 || value.includes('\0') || !value.isWellFormed())
    throw refused();
  if (column.type === 'identifier' && !value.length) throw refused();
  if (column.type === 'date') {
    if (
      !/^\d{4}-\d{2}-\d{2}$/.test(value) ||
      value.startsWith('0000') ||
      !Number.isFinite(Date.parse(value)) ||
      new Date(value).toISOString().slice(0, 10) !== value
    )
      throw refused();
  }
  if (column.type === 'decimal') {
    const parts = /^-?(0|[1-9]\d*)(?:\.(\d+))?$/.exec(value);
    if (!parts || parts[1].length > 38 - column.scale || (parts[2]?.length ?? 0) !== column.scale) throw refused();
  }
  return 'v:' + Buffer.from(value, 'utf8').toString('base64');
}

export function typedCsv(bytes) {
  let records;
  try {
    records = new TextDecoder('utf-8', { fatal: true }).decode(bytes).trimEnd().split('\n');
    if (records.length < 2 || records.length > TABLE_ROWS_MAX + 1) throw refused();
    records = records.map(line => JSON.parse(line));
  } catch {
    throw refused();
  }
  const header = records.shift()?.columns;
  if (!Array.isArray(header) || header.length < 1 || header.length > COLUMNS_MAX) throw refused();
  const columns = header.map(descriptor);
  if (new Set(columns.map(c => c.name.toLowerCase())).size !== columns.length) throw refused();
  const lines = [columns.map((_, i) => 'c' + i).join(',')];
  for (const row of records) {
    if (!Array.isArray(row) || row.length !== columns.length) throw refused();
    lines.push(row.map((v, i) => encode(v, columns[i])).join(','));
  }
  return { bytes: new TextEncoder().encode(lines.join('\n') + '\n'), typed: { columns, rows: records.length } };
}

export function checkTyped(typed, sheet) {
  if (
    sheet.parsed_rows !== typed.rows ||
    sheet.rejected_rows !== 0 ||
    sheet.columns.length !== typed.columns.length ||
    sheet.columns.some((column, i) => column.name !== 'c' + i || column.type !== 'VARCHAR')
  )
    throw refused();
}

export function typedInspection(typed, sheet) {
  checkTyped(typed, sheet);
  return {
    ...sheet,
    columns: typed.columns.map(c => ({ name: c.name, type: c.sql })),
    sample_rows: (sheet.sample_rows ?? []).map(row =>
      Object.fromEntries(
        typed.columns.map(({ name }, i) => {
          const value = row['c' + i];
          if (value === missing) return [name, null];
          if (typeof value !== 'string' || !value.startsWith('v:')) throw refused();
          return [name, Buffer.from(value.slice(2), 'base64').toString('utf8')];
        }),
      ),
    ),
  };
}

export function typedQuery(main, joined, sql) {
  const tables = [{ item: main, alias: 't' }, ...joined].filter(({ item }) => item.typed);
  if (!tables.length) return sql;
  const projections = tables.map(({ item, alias }) => {
    const columns = item.typed.columns.map((column, i) => {
      const decoded = 'decode(from_base64(substr(nullif(c' + i + ",'" + missing + "'),3)))";
      return 'CAST(' + decoded + ' AS ' + column.sql + ') AS ' + quote(column.name);
    });
    return quote(alias) + ' AS (SELECT ' + columns.join(',') + ' FROM ' + quote(alias) + ')';
  });
  return (
    'WITH ' + projections.join(',') + ' SELECT * FROM (\n' + sql.trimEnd().replace(/;$/, '') + '\n) AS clew_result'
  );
}
