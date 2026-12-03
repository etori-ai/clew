// A small PDF 1.4 written by hand, with no library, so the fixture still depends on nothing: A4 pages of text in two of
// PDF's standard fonts, Helvetica and Helvetica-Bold, with WinAnsiEncoding, so Swedish letters need no embedded font.
// Every byte outside printable ASCII is written as an octal escape and every parenthesis and backslash is escaped, so
// the file's text parts are ASCII and each stream's length is its character count. Lines are wrapped by the fonts'
// widths; a text longer than a page goes on to the next one.

const PAGE = { width: 595, height: 842, margin: 56 };

// Helvetica's advance widths in thousandths of the font size, for the printable ASCII characters 32 to 126, from the
// standard font metrics (WinAnsiEncoding: 39 is the straight quote, 96 the grave accent).
// prettier-ignore
const HELVETICA = [
  278, 278, 355, 556, 556, 889, 667, 191, 333, 333, 389, 584, 278, 333, 278, 278,
  556, 556, 556, 556, 556, 556, 556, 556, 556, 556,
  278, 278, 584, 584, 584, 556, 1015,
  667, 667, 722, 722, 667, 611, 778, 722, 278, 500, 667, 556, 833, 722, 778, 667, 778, 722, 667, 611, 722, 667, 944,
  667, 667, 611,
  278, 278, 278, 469, 556, 333,
  556, 556, 500, 556, 556, 278, 556, 556, 222, 222, 500, 222, 833, 556, 556, 556, 556, 333, 500, 278, 556, 500, 722,
  500, 500, 500,
  334, 260, 334, 584,
];

// The characters of Windows-1252 between 0x80 and 0x9F a text may hold, with their widths; 0xA0 to 0xFF are Latin-1's
// own and take the width of their base letter (å as a, Ö as O). Anything else is written as a question mark.
// prettier-ignore
const WIN_ANSI = {
  '€': [0x80, 556], '‚': [0x82, 222], 'ƒ': [0x83, 556], '„': [0x84, 333], '…': [0x85, 1000], '†': [0x86, 556],
  '‡': [0x87, 556], 'ˆ': [0x88, 333], '‰': [0x89, 1000], 'Š': [0x8a, 667], '‹': [0x8b, 333], 'Œ': [0x8c, 1000],
  'Ž': [0x8e, 611], '‘': [0x91, 222], '’': [0x92, 222], '“': [0x93, 333], '”': [0x94, 333], '•': [0x95, 350],
  '–': [0x96, 556], '—': [0x97, 1000], '˜': [0x98, 333], '™': [0x99, 1000], 'š': [0x9a, 500], '›': [0x9b, 333],
  'œ': [0x9c, 944], 'ž': [0x9e, 500], 'Ÿ': [0x9f, 667],
};
const BYTE = new Map(Object.entries(WIN_ANSI).map(([char, [byte]]) => [char, byte]));
const WIDTH = Array.from({ length: 256 }, (_, byte) => {
  if (byte >= 0x20 && byte <= 0x7e) return HELVETICA[byte - 0x20];
  const extra = Object.values(WIN_ANSI).find(([b]) => b === byte);
  if (extra) return extra[1];
  if (byte === 0xa0 || byte === 0xb7) return 278;
  const base = String.fromCharCode(byte).normalize('NFD').charCodeAt(0);
  return base >= 0x20 && base <= 0x7e ? HELVETICA[base - 0x20] : 556;
});

/** A text as WinAnsiEncoding bytes: composed first (a and a ring become å), control characters as spaces. */
export function winAnsi(text) {
  return [
    ...String(text)
      .normalize('NFC')
      .replace(/[\u0000-\u001f\u007f]/g, ' '),
  ].map(char => {
    const code = char.codePointAt(0);
    if ((code >= 0x20 && code <= 0x7e) || (code >= 0xa0 && code <= 0xff)) return code;
    return BYTE.get(char) ?? 0x3f;
  });
}

/** A PDF string literal: parentheses and the backslash escaped, every byte outside printable ASCII as three octal digits. */
export function literal(bytes) {
  let out = '(';
  for (const byte of bytes)
    if (byte === 0x28 || byte === 0x29 || byte === 0x5c) out += '\\' + String.fromCharCode(byte);
    else if (byte < 0x20 || byte > 0x7e) out += '\\' + byte.toString(8).padStart(3, '0');
    else out += String.fromCharCode(byte);
  return out + ')';
}

/** Lines of at most `width` points, broken between words, and inside a word only when the word is wider than a line. */
function wrap(bytes, size, width, factor) {
  const measure = run => (run.reduce((sum, byte) => sum + WIDTH[byte], 0) * size * factor) / 1000;
  const words = [];
  let word = [];
  for (const byte of bytes) {
    if (byte !== 0x20) {
      word.push(byte);
      continue;
    }
    if (word.length) words.push(word);
    word = [];
  }
  if (word.length) words.push(word);
  const lines = [];
  let line = [];
  for (let rest of words) {
    while (measure(rest) > width) {
      if (line.length) lines.push(line);
      line = [];
      let cut = Math.max(1, rest.length - 1);
      while (cut > 1 && measure(rest.slice(0, cut)) > width) cut--;
      lines.push(rest.slice(0, cut));
      rest = rest.slice(cut);
    }
    if (!rest.length) continue;
    const longer = line.length ? [...line, 0x20, ...rest] : rest;
    if (measure(longer) <= width) {
      line = longer;
      continue;
    }
    lines.push(line);
    line = rest;
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * A PDF of text blocks, top to bottom. A block is `{ text, size, bold?, gray?, before? }`, where `text` may hold
 * line breaks and a blank line is half a line's space, or `{ rule: true, before? }`, a thin line across the page.
 * `title` is the document's title in its information dictionary.
 */
export function pdf({ title, blocks }) {
  const { width, height, margin } = PAGE;
  const pages = [[]];
  let y = height - margin;
  const room = space => {
    if (y - space >= margin) return;
    pages.push([]);
    y = height - margin;
  };
  for (const block of blocks) {
    y -= block.before ?? 0;
    if (block.rule) {
      room(8);
      y -= 4;
      pages.at(-1).push(`0.6 G 0.5 w ${margin} ${y} m ${width - margin} ${y} l S`);
      y -= 4;
      continue;
    }
    const leading = Math.round(block.size * 1.35);
    const font = block.bold ? 'F2' : 'F1';
    for (const paragraph of String(block.text).split('\n')) {
      if (!paragraph.trim()) {
        y -= Math.round(leading / 2);
        continue;
      }
      // Helvetica-Bold is a little wider than Helvetica, whose widths are the only ones kept here.
      for (const line of wrap(winAnsi(paragraph.trim()), block.size, width - 2 * margin, block.bold ? 1.1 : 1)) {
        room(leading);
        y -= leading;
        pages
          .at(-1)
          .push(`BT /${font} ${block.size} Tf ${block.gray ? '0.35' : '0'} g ${margin} ${y} Td ${literal(line)} Tj ET`);
      }
    }
  }
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    `<< /Type /Pages /Kids [${pages.map((_, i) => `${6 + 2 * i} 0 R`).join(' ')}] /Count ${pages.length} >>`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>',
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>',
    // The information dictionary's strings are PDFDocEncoding, which is Latin-1 from 0xA1 up and differs below it.
    `<< /Title ${literal(winAnsi(title).map(byte => (byte >= 0x80 && byte <= 0xa0 ? 0x3f : byte)))} /Producer (Kommunikation) >>`,
    ...pages.flatMap((operations, i) => {
      const content = operations.join('\n');
      return [
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${width} ${height}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${7 + 2 * i} 0 R >>`,
        `<< /Length ${content.length} >>\nstream\n${content}\nendstream`,
      ];
    }),
  ];
  // One character per byte throughout (the binary comment's four are Latin-1), so a string offset is a byte offset.
  let out = '%PDF-1.4\n%âãÏÓ\n';
  const offsets = objects.map((body, i) => {
    const at = out.length;
    out += `${i + 1} 0 obj\n${body}\nendobj\n`;
    return at;
  });
  const xref = out.length;
  out +=
    `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n` +
    offsets.map(at => `${String(at).padStart(10, '0')} 00000 n \n`).join('') +
    `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}
