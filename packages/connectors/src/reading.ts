import { rowsKey, statusLabel, stockholmClock, valueWord, viewRows, type View, type ViewField } from '@clew/contracts';
import { WORKBENCH_BYTES_MAX, WORKBENCH_COLUMNS_MAX, WORKBENCH_TABLE_ROWS_MAX } from '@clew/contracts/workbench';
import { readsSummary, viewSummary } from './views';

/**
 * What the model reads of a read (D122): one projection for every read, Clew's own and a remote connector's alike,
 * derived from what the read declares and nothing else. A manifest carries no code, so nothing a capability could run
 * decides it, and a connector author gets it by declaring a view.
 *
 * - A view that says `modelReads: 'summary'` gives the model the count and that the result is shown (D38).
 * - A table or a list gives each row as the view draws it: its fields' Swedish labels as keys, a status as the word the
 *   page shows, a number with its unit, a date written out in Swedish with its year ("27 november 2027") and a moment
 *   with its weekday and time in Swedish time ("måndag 16 november 2026 kl. 09:00"). The row's ref, every property the
 *   view does not draw and links are left out; the key of the person or unit the row names (`subject`) is kept, as the
 *   key another read takes. The scalar facts the output gives about the list as a whole come with it.
 * - A detail or a record gives its labelled facts the same way, a record its item rows and its sections.
 * - Without a view the output keeps its own keys, without the handles code uses (refs, ids, links), with dates and
 *   codes in words.
 *
 * Bounded: at most `READING_ROWS` rows and about `READING_CHARS` characters, with the count of what was left out. The
 * server keeps the output as it is for the card under the answer (which rows the answer names); the model never gets
 * the handles that would let it write an id in its answer.
 */
export const READING_ROWS = 100;
export const READING_CHARS = 12_000;
/** The longest value the model reads in one place. */
const VALUE_MAX = 2_000;
/** Keys that are handles for code, never words for a person: a ref, an id, a link, a row's own view. */
const HANDLES = new Set([
  'ref',
  'id',
  'revision',
  'eventRef',
  'threadId',
  'url',
  'link',
  'connector',
  'score',
  'kinds',
  'view',
  'recovery',
  'canCancel',
  'undoCapability',
  'undoMinutes',
  'undoInput',
  'mediaType',
  'data',
  'operation',
  'payload',
]);
const ZONE = 'Europe/Stockholm';
const DAY = /^\d{4}-\d{2}-\d{2}$/;
const INSTANT = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/;
/** A day sent as the midnight of UTC (a review date, a publication date): read as the day it names, not a time. */
const UTC_MIDNIGHT = /T00:00(:00(\.0+)?)?Z$/;
const dayWords = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'long', year: 'numeric', timeZone: 'UTC' });
const momentDay = new Intl.DateTimeFormat('sv-SE', {
  weekday: 'long',
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: ZONE,
});
type Row = Record<string, unknown>;
const isRecord = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const empty = (v: unknown) => v === undefined || v === null || v === '' || (Array.isArray(v) && v.length === 0);
const clip = (text: string, max = VALUE_MAX) =>
  [...text].length > max ? [...text].slice(0, max - 1).join('') + '…' : text;

/**
 * A day or a moment in Swedish words, never ambiguous: a calendar day with its year ("27 november 2027"), a moment with
 * its weekday, year and time in Swedish time ("måndag 16 november 2026 kl. 09:00"). Undefined for anything else.
 */
export function dateWords(value: string): string | undefined {
  if (DAY.test(value)) {
    const at = Date.parse(value + 'T12:00:00Z');
    return Number.isNaN(at) ? undefined : dayWords.format(at);
  }
  if (!INSTANT.test(value)) return undefined;
  const at = Date.parse(value);
  if (Number.isNaN(at)) return undefined;
  // Locale data differs on the join between a date and a time. Keep the Swedish wording stable on every host.
  return UTC_MIDNIGHT.test(value) ? dayWords.format(at) : `${momentDay.format(at)} kl. ${stockholmClock(value)}`;
}
/** A string as a person reads it: a date or a moment in words, a code as its word, anything else as given. */
const textWords = (value: string) => clip(dateWords(value) ?? valueWord(value));
const numberWords = (n: number) => n.toLocaleString('sv-SE');
const lower = (label: string) => label.charAt(0).toLocaleLowerCase('sv') + label.slice(1);

/** One field's value as the model reads it, by the field's format; undefined when there is nothing to read. */
export function fieldWords(field: ViewField, value: unknown): string | undefined {
  if (empty(value) || field.format === 'link') return undefined;
  if (Array.isArray(value))
    return clip(
      value
        .map(v => fieldWords(field, v))
        .filter((v): v is string => !!v)
        .join(', '),
    );
  if (typeof value === 'boolean')
    return field.format === 'status' ? (value ? field.label : `Inte ${lower(field.label)}`) : value ? 'Ja' : 'Nej';
  if (typeof value === 'number')
    return field.unit ? `${numberWords(value)} ${value === 1 ? field.unit.one : field.unit.other}` : numberWords(value);
  if (typeof value !== 'string') return clip(JSON.stringify(generic(value, 5, 0)));
  switch (field.format) {
    case 'phone':
    case 'email':
      return clip(value);
    case 'number':
      return clip(field.unit ? `${value} ${field.unit.other}` : value);
    default:
      return textWords(value);
  }
}
/** The word the key of a person or unit a row names is read under: the key another read takes as `person` or `unit`. */
const subjectLabel = (entity: string) => (entity === 'person' ? 'Användarnamn' : 'Enhetens id');
/** One record as the view draws it: its title first, then each field under its label, then the entity it names. */
function recordWords(
  fields: readonly ViewField[],
  title: string | undefined,
  record: Row,
  subject?: { entity: string; key: string },
): Record<string, string> {
  const out: Record<string, string> = {};
  const put = (label: string, words: string | undefined) => {
    if (words === undefined || words === '') return;
    let key = label;
    for (let n = 2; key in out; n++) key = `${label} (${n})`;
    out[key] = words;
  };
  const titled = title ? fields.find(f => f.key === title) : undefined;
  if (title && !titled) put('Namn', fieldWords({ key: title, label: 'Namn' }, record[title]));
  for (const f of titled ? [titled, ...fields.filter(f => f !== titled)] : fields)
    put(f.label, fieldWords(f, record[f.key]));
  const key = subject ? record[subject.key] : undefined;
  if (subject && typeof key === 'string' && key && !fields.some(f => f.key === subject.key))
    put(subjectLabel(subject.entity), clip(key, 256));
  return out;
}
/** A value without a view: its own keys less the handles, strings in words, at most `items` of each list. */
function generic(value: unknown, items: number, depth: number): unknown {
  if (typeof value === 'string') return textWords(value);
  if (typeof value === 'number') return value;
  if (typeof value === 'boolean') return value ? 'Ja' : 'Nej';
  if (value === null || value === undefined) return undefined;
  if (depth > 6) return '…';
  if (Array.isArray(value)) {
    const kept = value
      .slice(0, items)
      .map(v => generic(v, items, depth + 1))
      .filter(v => v !== undefined);
    return value.length > items ? [...kept, `… och ${value.length - items} till, som inte lämnas till dig`] : kept;
  }
  if (!isRecord(value)) return undefined;
  const out: Row = {};
  for (const [key, v] of Object.entries(value)) {
    if (HANDLES.has(key)) continue;
    const read = generic(v, items, depth + 1);
    if (read !== undefined) out[key] = read;
  }
  return out;
}
const fits = (value: unknown) => JSON.stringify(value).length <= READING_CHARS;
/** The most of a value that fits: lists cut shorter until it does, and as a last resort the text cut. */
function fitted(value: unknown): unknown {
  for (const items of [READING_ROWS, 50, 20, 10, 5, 2, 1]) {
    const read = generic(value, items, 0);
    if (fits(read)) return read;
  }
  return { utdrag: clip(JSON.stringify(generic(value, 1, 0)), READING_CHARS - 100), avkortat: true };
}
/** The scalar facts an output gives beside its rows (a routine's owner, when a list was updated), read as any value. */
function facts(output: Row, skip: ReadonlySet<string>): Row {
  const out: Row = {};
  for (const [key, v] of Object.entries(output))
    if (
      !skip.has(key) &&
      !HANDLES.has(key) &&
      (typeof v === 'string' || typeof v === 'number' || typeof v === 'boolean')
    )
      out[key] = generic(v, 1, 0);
  return out;
}
/**
 * Rows read as the view draws them, as many as fit: `antal` how many the read answered, `rader` those given, and when
 * some are left out how many and that they are.
 */
function rowsReading(rows: Row[], read: (row: Row) => Record<string, string>, around: Row = {}): Row {
  const total = rows.length;
  const make = (n: number): Row => ({
    ...around,
    antal: total,
    rader: rows.slice(0, n).map(read),
    ...(n < total
      ? {
          utelämnade: total - n,
          notering: `Bara de ${n} första raderna lämnas till dig. Säg det om svaret gäller alla ${total}.`,
        }
      : {}),
  });
  let lo = 0,
    hi = Math.min(total, READING_ROWS);
  if (fits(make(hi))) return make(hi);
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (fits(make(mid))) lo = mid;
    else hi = mid - 1;
  }
  return make(lo);
}

/** What the model reads of one read's output, from the read's declared view (or its absence) and its title. */
export function modelReading(view: View | undefined, title: string, output: unknown): unknown {
  if (view && readsSummary(view)) return viewSummary(view, title, output);
  if (!view) return fitted(output);
  const record = isRecord(output) ? output : {};
  switch (view.kind) {
    case 'table':
    case 'list': {
      const rows = viewRows(view, output);
      if (!rows) return fitted(output);
      return rowsReading(
        rows,
        row => recordWords(view.fields, view.title, row, view.subject),
        facts(record, new Set([rowsKey(view)!])),
      );
    }
    case 'detail':
      return recordWords(view.fields, view.title, record, view.subject);
    case 'record': {
      const head = recordWords(view.fields, view.title, record);
      const items = view.items;
      const sections: Row = {};
      for (const [key, label] of [
        [view.document, 'dokument'],
        [view.metrics, 'mätvärden'],
        [view.series, 'serie'],
        [view.activity, 'händelser'],
      ] as const)
        if (key && record[key] !== undefined) sections[label] = generic(record[key], 20, 0);
      const itemRows =
        items && Array.isArray(record[items.rows]) ? (record[items.rows] as unknown[]).filter(isRecord) : [];
      const reading = items
        ? rowsReading(itemRows, row => recordWords(items.fields, items.title, row), { ...head, ...sections })
        : { ...head, ...sections };
      return fits(reading)
        ? reading
        : { ...head, ...(items ? rowsReading(itemRows, row => recordWords(items.fields, items.title, row)) : {}) };
    }
    case 'text': {
      const body = record[view.body];
      return { text: typeof body === 'string' ? clip(body, READING_CHARS - 200) : '' };
    }
    default:
      return fitted(output);
  }
}

/** One cell of a table Clew hands the workbench: a number, a word, a date as ISO, a yes or a no, or nothing. */
export type TableCell = string | number | boolean | null;
/** One row of such a table: the columns' names as its keys, every column present in every row. */
export type TableRow = Record<string, TableCell>;
/**
 * A read's answer as a table for the workbench (D176 item 5): the rows the read's `table` or `list` view draws, cut at
 * `WORKBENCH_TABLE_ROWS_MAX`. `total` is how many rows the read answered, and `cut` that only the first of them are here.
 */
export interface WorkbenchTable {
  /** The columns, in the order the model reads them: the view's field labels, made unique. */
  columns: string[];
  rows: TableRow[];
  total: number;
  cut?: true;
}
/** The longest text one cell holds: what the workbench answers of a cell at most. */
const CELL_MAX = 4_000;
/** The string properties a person or a reference is named by, when a value is a record of its own. */
const DISPLAY_KEYS = ['name', 'displayName', 'label', 'title', 'text', 'value'];
/** The calendar day of a moment in Swedish time, as `YYYY-MM-DD`. */
const swedishDay = new Intl.DateTimeFormat('sv-SE', {
  timeZone: 'Europe/Stockholm',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});
/**
 * A number written as text, as a number: digits grouped by spaces (an ordinary, a non-breaking or a narrow one), a
 * comma or a point before the decimals, a minus of either kind. Anything else is nothing, never text.
 */
function numberOf(text: string): number | null {
  const plain = text.replace(/[\s\u00a0\u202f]/g, '').replace('\u2212', '-');
  if (!/^-?\d+([.,]\d+)?$/.test(plain)) return null;
  const n = Number(plain.replace(',', '.'));
  return Number.isFinite(n) ? n : null;
}
/**
 * One value as a cell, by its field's format: a number as a number (in a `number` field a number written as text too,
 * and any other text as nothing), a day or a moment as the ISO string it was given in (in a `date` field a moment as
 * its day in Swedish time, in an `instant` field a day as its midnight), a status as the word the page shows (a yes or a no of a status
 * field too), any other yes or no as one, a person or a reference as the text it is named by, a list as its texts
 * joined, and nothing as null. Never more than `CELL_MAX` characters.
 */
function cellOf(field: ViewField, value: unknown): TableCell {
  if (empty(value)) return null;
  if (Array.isArray(value)) {
    const texts = value.map(v => cellOf(field, v)).filter((v): v is string | number | boolean => v !== null);
    return texts.length ? clip(texts.map(String).join(', '), CELL_MAX) : null;
  }
  if (typeof value === 'boolean')
    return field.format === 'status' ? (value ? field.label : `Inte ${lower(field.label)}`) : value;
  if (typeof value === 'number') return Number.isFinite(value) ? value : null;
  if (isRecord(value)) {
    const named = DISPLAY_KEYS.map(key => value[key]).find((v): v is string => typeof v === 'string' && v !== '');
    return clip(named ?? fieldWords(field, value) ?? '', CELL_MAX) || null;
  }
  if (typeof value !== 'string') return null;
  // A column is typed by the workbench from every value in it, so one value of another kind would make a column of
  // numbers or dates a column of text: a `number` field holds numbers or nothing, a `date` field days, an `instant`
  // field moments.
  if (field.format === 'number') return numberOf(value);
  if (DAY.test(value)) return field.format === 'instant' ? `${value}T00:00:00Z` : value;
  if (INSTANT.test(value) && !Number.isNaN(Date.parse(value)))
    return field.format === 'date' ? swedishDay.format(Date.parse(value)) : value;
  if (field.format === 'phone' || field.format === 'email') return clip(value, CELL_MAX);
  if (field.format === 'status') return clip(statusLabel(value), CELL_MAX);
  return clip(valueWord(value), CELL_MAX);
}
/**
 * A read's rows as a table for the workbench (D176 item 5), from a read whose view is a `table` or a `list`, and
 * nothing for any other: one flat row per record, its columns the fields the view draws under their Swedish labels,
 * made unique as the model reads them (`recordWords`): the field that names a row first, as "Namn" when the view
 * declares no field for it, and the key of the person or unit a row names, which another read takes. A link, a ref and
 * every property the view does not draw are never in it: a read's hidden properties stay hidden. Every row has every
 * column. At most `WORKBENCH_TABLE_ROWS_MAX` rows, and `cut` when the read answered more.
 */
export function tableOf(view: View | undefined, output: unknown): WorkbenchTable | undefined {
  if (!view || (view.kind !== 'table' && view.kind !== 'list')) return undefined;
  const records = viewRows(view, output);
  if (!records) return undefined;
  const titled = view.title ? view.fields.find(f => f.key === view.title) : undefined;
  const fields = (titled ? [titled, ...view.fields.filter(f => f !== titled)] : view.fields).filter(
    f => f.format !== 'link',
  );
  const columns: Array<{ name: string; cell: (record: Row) => TableCell }> = [];
  const add = (label: string, cell: (record: Row) => TableCell) => {
    let name = label;
    for (let n = 2; columns.some(c => c.name === name); n++) name = `${label} (${n})`;
    columns.push({ name, cell });
  };
  if (view.title && !titled) {
    const key = view.title;
    add('Namn', record => cellOf({ key, label: 'Namn' }, record[key]));
  }
  for (const field of fields) add(field.label, record => cellOf(field, record[field.key]));
  const subject = view.subject;
  if (subject && !view.fields.some(f => f.key === subject.key))
    add(subjectLabel(subject.entity), record => {
      const key = record[subject.key];
      return typeof key === 'string' && key ? clip(key, 256) : null;
    });
  const kept = columns.slice(0, WORKBENCH_COLUMNS_MAX);
  const rows = records
    .slice(0, WORKBENCH_TABLE_ROWS_MAX)
    .map(record => Object.fromEntries(kept.map(c => [c.name, c.cell(record)])) as TableRow);
  return {
    columns: kept.map(c => c.name),
    rows,
    total: records.length,
    ...(records.length > WORKBENCH_TABLE_ROWS_MAX ? { cut: true as const } : {}),
  };
}
/**
 * A table's rows as JSON Lines in UTF-8, one row an object on a line (`WORKBENCH_TABLE_MEDIA`): as many whole rows as fit
 * in `maxBytes` (`WORKBENCH_BYTES_MAX`), `rows` how many that is and `cut` that some were left out.
 */
export function tableLines(
  rows: readonly TableRow[],
  maxBytes: number = WORKBENCH_BYTES_MAX,
): { bytes: Uint8Array; rows: number; cut?: true } {
  const encoder = new TextEncoder();
  const lines: Uint8Array[] = [];
  let size = 0;
  for (const row of rows) {
    const line = encoder.encode(JSON.stringify(row) + '\n');
    if (size + line.byteLength > maxBytes) break;
    lines.push(line);
    size += line.byteLength;
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const line of lines) {
    bytes.set(line, at);
    at += line.byteLength;
  }
  return { bytes, rows: lines.length, ...(lines.length < rows.length ? { cut: true as const } : {}) };
}
