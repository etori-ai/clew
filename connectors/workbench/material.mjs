// What the workbench makes of the bytes it is handed, before the engine sees them: the engine reads UTF-8 text, CSV,
// TSV and workbooks only. A file is read by its name's ending; a CSV or TSV that is not UTF-8 is taken to be
// Windows-1252, as a spreadsheet's Swedish export often is, and stored as UTF-8. A table Clew puts is JSON Lines, which
// the pinned engine does not read, so it is stored as CSV. Pure functions over bytes: nothing here touches a disk.
import { createHash } from 'node:crypto';
import { COLUMNS_MAX, FILE_ENDINGS, TABLE_ROWS_MAX } from './manifest.mjs';

/** A refusal with the protocol's error code, its HTTP status and a Swedish message for the person. */
export class Refusal extends Error {
  constructor(code, status, message) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
    this.status = status;
  }
}
export const invalid = message => new Refusal('invalid', 400, message);

export const sha256 = bytes => createHash('sha256').update(bytes).digest('hex');

/** The ending a file is read by (`.csv`, `.tsv` or `.xlsx`), or undefined for a name that is none of them. */
export function fileEnding(name) {
  const lower = name.toLowerCase();
  return FILE_ENDINGS.find(ending => lower.endsWith(ending) && lower.length > ending.length);
}

/** How the engine reads what is stored, by the stored file's ending: its name for the engine and its media type. */
export const STORED = {
  csv: { filename: 'material.csv', mediaType: 'text/csv' },
  tsv: { filename: 'material.tsv', mediaType: 'text/tab-separated-values' },
  xlsx: {
    filename: 'material.xlsx',
    mediaType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  },
};

/**
 * The text of a CSV or TSV as UTF-8: the bytes as they are when they are UTF-8, otherwise read as Windows-1252, the
 * encoding a spreadsheet's export in Swedish most often has, and written as UTF-8. Every byte means something in
 * Windows-1252, so this never fails; a file that was neither comes out as text the engine reads as a table or refuses.
 */
export function asUtf8(bytes) {
  try {
    new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    return { bytes, transcoded: false };
  } catch {
    const text = new TextDecoder('windows-1252').decode(bytes);
    return { bytes: new TextEncoder().encode(text), transcoded: true };
  }
}

/** One cell of a row as CSV text: a nested value as JSON text, nothing for null. */
const text = value => {
  if (value === null || value === undefined) return '';
  if (typeof value === 'string') return value;
  if (typeof value === 'number') return Number.isFinite(value) ? String(value) : '';
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return JSON.stringify(value);
};
/** A field quoted when it must be (RFC 4180), and every header so that a name is never read as a value. */
const field = (value, always = false) =>
  always || /[",\r\n]/.test(value) || value !== value.trim() ? '"' + value.replaceAll('"', '""') + '"' : value;
/** A row's keys and values with nested objects as dotted names, as the engine reads JSON Lines itself. */
function flatten(row, prefix = '', into = new Map()) {
  for (const [key, value] of Object.entries(row)) {
    const name = prefix + key;
    if (value && typeof value === 'object' && !Array.isArray(value)) flatten(value, name + '.', into);
    else into.set(name, value);
  }
  return into;
}

/**
 * A table Clew put, JSON Lines in UTF-8 with one object per line, as CSV in UTF-8: one column per key in the order
 * they first appear, nested objects as dotted names, arrays as JSON text. A table that is not that, is empty or is
 * larger than the profile allows is refused, with Swedish words for the person.
 */
export function tableAsCsv(bytes) {
  let source;
  try {
    source = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw invalid('Tabellen går inte att läsa.');
  }
  const columns = new Map();
  const rows = [];
  for (const line of source.split('\n')) {
    if (!line.trim()) continue;
    let row;
    try {
      row = JSON.parse(line, (_, value) => {
        // An unquoted JSON integer can already be rounded by the time it reaches the CSV writer.
        if (typeof value === 'number' && (!Number.isFinite(value) || Math.abs(value) > Number.MAX_SAFE_INTEGER))
          throw invalid('Tabellen innehåller för stora tal. Ange långa identifierare som text med ett bokstavsprefix.');
        return value;
      });
    } catch (error) {
      if (error instanceof Refusal) throw error;
      throw invalid('Tabellen går inte att läsa.');
    }
    if (!row || typeof row !== 'object' || Array.isArray(row)) throw invalid('Tabellen går inte att läsa.');
    const flat = flatten(row);
    for (const name of flat.keys()) if (!columns.has(name)) columns.set(name, columns.size);
    if (columns.size > COLUMNS_MAX) throw invalid(`Tabellen har fler än ${COLUMNS_MAX} kolumner.`);
    rows.push(flat);
    if (rows.length > TABLE_ROWS_MAX) throw invalid('Tabellen har fler än 50 000 rader.');
  }
  if (!rows.length || !columns.size) throw invalid('Tabellen är tom.');
  const names = [...columns.keys()];
  const out = [names.map(name => field(name, true)).join(',')];
  for (const row of rows) out.push(names.map(name => field(text(row.get(name)))).join(','));
  return { bytes: new TextEncoder().encode(out.join('\r\n') + '\r\n'), rows: rows.length, columns: names.length };
}
