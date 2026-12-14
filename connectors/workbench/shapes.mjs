// The engine's answers in the profile's shapes (`packages/contracts/src/workbench.ts`, mirrored here): an inspection,
// a query's result, and a result drawn as Clew's `series`. Pure functions; every bound of the profile is kept here, so
// an answer the engine makes larger than the profile allows is cut, never passed on.
import { CATEGORIES_MAX, COLUMNS_MAX, PROBLEM_MAX, ROWS_MAX, SERIES_MAX } from './manifest.mjs';

/** At most `max` UTF-16 units, cut at a whole character. */
export function clip(text, max) {
  if (text.length <= max) return text;
  let out = '';
  for (const char of text) {
    if (out.length + char.length > max) break;
    out += char;
  }
  return out;
}

/** One value as a cell of the profile: a string of at most 4000 characters, a finite number, a boolean or null. */
export function cell(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return String(value);
  return clip(typeof value === 'string' ? value : JSON.stringify(value), 4000);
}

/** A column's name as the profile takes it: one to 200 characters. */
const columnName = (name, index) => clip(String(name ?? ''), 200) || `column${index + 1}`;
const labels = (values, max) =>
  Array.isArray(values) ? values.slice(0, max).map(v => clip(String(v ?? ''), 200)) : undefined;

/** The engine's message for whoever wrote the query: at most 600 characters, never empty. */
export const problem = message => ({
  // The engine's messages name its own tools, which the reader of a problem does not have: the profile's words instead.
  problem: clip(
    String(message ?? '')
      .replace(/\binspect_table\b/g, 'an inspection of the table')
      .replace(/\bquery_table\b/g, 'a query')
      .trim() || 'The query could not be run.',
    PROBLEM_MAX,
  ),
});

// The pinned reader infers types even for quoted CSV cells. An identifier inferred as floating point
// above the consecutive-integer range cannot be recovered by casting back to text in a later query.
const floatLimit = type => (type === 'DOUBLE' ? 2 ** 53 : type === 'FLOAT' ? 2 ** 24 : undefined);
export function unsafeIntegers(sheets) {
  return sheets.some(sheet =>
    (sheet.columns ?? []).some(({ type, name, profile = {} }) => {
      const limit = floatLimit(type);
      if (!limit) return false;
      const values = [profile.min, profile.max, ...(profile.values ?? []), ...(profile.examples ?? [])];
      return (
        values.some(value => Math.abs(Number(value)) >= limit) ||
        (sheet.sample_rows ?? []).some(row => Math.abs(Number(row[name])) >= limit)
      );
    }),
  );
}

/**
 * One sheet of the engine's inspection as the profile's inspection of an item named `name`: its columns with their
 * types and profiles (every distinct value only when there are at most 20 of them), and its first rows aligned with the
 * columns. `sheet` is the sheet's name, given for a workbook only.
 */
export function inspection(name, found, sheet) {
  const columns = (found.columns ?? []).slice(0, COLUMNS_MAX).map((c, i) => {
    const profile = c.profile ?? {};
    const values = labels(profile.values, 21);
    const examples = labels(profile.examples, 3);
    const hint =
      typeof profile.hint === 'string' && profile.hint
        ? profile.hint
        : floatLimit(c.type)
          ? 'For money, cast each value to DECIMAL at the source scale before summing, e.g. SUM(CAST(amount AS DECIMAL(18,2))) for two decimal places. Floating-point sums can be approximate.'
          : undefined;
    return {
      name: columnName(c.name, i),
      type: clip(String(c.type || 'VARCHAR'), 40),
      ...(Number.isInteger(profile.distinctCount) && profile.distinctCount >= 0
        ? { distinct: profile.distinctCount }
        : {}),
      ...(values?.length && values.length <= 20 ? { values } : {}),
      ...(profile.min !== undefined ? { min: cell(profile.min) } : {}),
      ...(profile.max !== undefined ? { max: cell(profile.max) } : {}),
      // Every value the engine listed would be more than the profile names: a few of them show the column's form.
      ...(examples?.length ? { examples } : values && values.length > 20 ? { examples: values.slice(0, 3) } : {}),
      ...(hint ? { hint: clip(hint, 300) } : {}),
    };
  });
  const keys = (found.columns ?? []).slice(0, COLUMNS_MAX).map(c => c.name);
  const sample = (Array.isArray(found.sample_rows) ? found.sample_rows : [])
    .slice(0, 5)
    .map(row => keys.map(key => cell(row?.[key])));
  const rejected = Number(found.rejected_rows);
  return {
    name,
    ...(sheet ? { sheet } : {}),
    rows: Math.max(0, Math.trunc(Number(found.parsed_rows) || 0)),
    ...(Number.isInteger(rejected) && rejected >= 1 ? { rejected } : {}),
    columns,
    sample,
  };
}

/** A query's result as the profile's: at most 200 columns and 500 rows, each row aligned with the columns. */
export function result(answer) {
  if (answer.columns.length > COLUMNS_MAX)
    return problem(`The result has ${answer.columns.length} columns; at most ${COLUMNS_MAX}. Select fewer columns.`);
  const width = answer.columns.length;
  const rows = answer.rows
    .slice(0, ROWS_MAX)
    .map(row => Array.from({ length: width }, (_, i) => cell(Array.isArray(row) ? row[i] : undefined)));
  return {
    columns: answer.columns.map(columnName),
    rows,
    ...(answer.truncated || answer.rows.length > ROWS_MAX ? { truncated: true } : {}),
  };
}

/** A number as the engine may give it: a number, or the text of one (a sum or a count of whole numbers is text). */
function numeric(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'number') return Number.isFinite(value) ? value : undefined;
  if (typeof value === 'string' && /^\s*-?(\d+\.?\d*|\.\d+)([eE][-+]?\d+)?\s*$/.test(value)) {
    const n = Number(value);
    return Number.isFinite(n) ? n : undefined;
  }
  return undefined;
}

/**
 * A query's result drawn as Clew's `series`: the first column names the categories, at most 100, and every other
 * column, at most six, is a series of numbers. `chart` is `bar` or `line`; a line's categories are points in time.
 * What cannot be drawn is a `problem` for whoever wrote the query, in the engine's language.
 */
export function series(answer, { title, unit, period, chart, now }) {
  const { columns, rows } = answer;
  if (columns.length < 2)
    return problem('A chart needs at least two columns: the categories first, then one to six columns of numbers.');
  if (columns.length - 1 > SERIES_MAX)
    return problem(
      `A chart has at most ${SERIES_MAX} series; the result has ${columns.length - 1}. Select fewer columns.`,
    );
  if (!rows.length) return problem('The query answered no rows; a chart needs at least one.');
  if (answer.truncated || rows.length > CATEGORIES_MAX)
    return problem(
      `A chart has at most ${CATEGORIES_MAX} categories; the query answered ${answer.truncated ? 'more than ' : ''}${rows.length}. Group or filter the rows.`,
    );
  const values = [];
  for (let c = 1; c < columns.length; c++) {
    const list = [];
    for (let r = 0; r < rows.length; r++) {
      const n = numeric(rows[r]?.[c]);
      if (n === undefined)
        return problem(
          `Column ${c + 1} (${clip(String(columns[c]), 80)}) is not a number in row ${r + 1}. Cast it in the query, or leave it out.`,
        );
      list.push(n);
    }
    values.push(list);
  }
  return {
    series: {
      title: clip(title, 200),
      unit: clip(unit ?? '', 24),
      period: clip(period, 200),
      dataAt: new Date(now).toISOString(),
      axis: chart === 'line' ? 'time' : 'category',
      categories: rows.map(row => clip(String(cell(row?.[0]) ?? ''), 200).trim() || '(saknas)'),
      series: values.map((list, i) => ({
        id: `s${i + 1}`,
        label: columnName(columns[i + 1], i + 1),
        role: 'actual',
        values: list,
      })),
    },
  };
}
