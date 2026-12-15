/** The fields of one CSV record and whether a quote went wrong in it. */
interface CsvRecord {
  row: number;
  fields: string[];
  malformed: boolean;
}
/** RFC 4180 records numbered by record, an empty line given none; stops past `max` rows and at a quote that never ends. */
export function readCsv(
  text: string,
  max: number,
): { records: CsvRecord[]; unterminated: number | null; tooMany: boolean } {
  // Skip the byte order mark before checking for blank lines, a quoted header or the delimiter.
  let start = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  while (text[start] === '\r' || text[start] === '\n') start++;
  const delimiter = delimiterOf(text, start);
  const records: CsvRecord[] = [];
  let fields: string[] = [],
    field = '',
    quoted = false,
    malformed = false,
    started = false,
    quotedAt = 0;
  const end = () => {
    fields.push(field);
    if (!(fields.length === 1 && fields[0] === '' && !started))
      records.push({ row: records.length + 1, fields, malformed });
    fields = [];
    field = '';
    malformed = false;
    started = false;
  };
  for (let i = start; i < text.length;) {
    if (records.length > max) return { records: [], unterminated: null, tooMany: true };
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i += 2;
      } else if (c === '"') {
        quoted = false;
        i++;
        const next = text[i];
        if (next !== undefined && next !== delimiter && next !== '\n' && next !== '\r') malformed = true;
      } else {
        field += c;
        i++;
      }
      continue;
    }
    if (c === '"' && field === '') {
      quoted = true;
      started = true;
      quotedAt = records.length + 1;
      i++;
    } else if (c === delimiter) {
      fields.push(field);
      field = '';
      started = true;
      i++;
    } else if (c === '\r' || c === '\n') {
      end();
      i += c === '\r' && text[i + 1] === '\n' ? 2 : 1;
    } else {
      field += c;
      started = true;
      i++;
    }
  }
  if (quoted) return { records, unterminated: quotedAt, tooMany: false };
  if (field !== '' || fields.length > 0 || started) end();
  if (records.length > max) return { records: [], unterminated: null, tooMany: true };
  return { records, unterminated: null, tooMany: false };
}
/** `;` when the first row has more of them than of `,`, outside quotes. */
function delimiterOf(text: string, start: number): string {
  let commas = 0,
    semicolons = 0,
    quoted = false;
  for (let i = start; i < text.length; i++) {
    const c = text[i];
    if (c === '"') quoted = !quoted;
    else if (!quoted && (c === '\n' || c === '\r')) break;
    else if (!quoted && c === ',') commas++;
    else if (!quoted && c === ';') semicolons++;
  }
  return semicolons > commas ? ';' : ',';
}
