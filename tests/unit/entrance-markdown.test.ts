import { describe, expect, test } from 'bun:test';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import type { EntranceDocument, EntrancePageEntry } from '@clew/contracts/entrances';
import {
  allowedAddress,
  documentProblem,
  markdownProblem,
  treeProblem,
} from '../../apps/server/src/modules/entrances/domain';
import { everyBlockPage } from '../entrance-page-fixture';

/**
 * The Markdown rule of a guidance page's text (D165 item 3; `ENTRANCE_MARKDOWN_RULE`), as the server holds a draft to
 * it: the text parsed as CommonMark with GitHub's extensions by the module's text adapter, and the tree judged, however
 * a thing was written. Every spelling the review of 2026-12-02 found to slip past the earlier check by spelling is a
 * case here by name, beside what the rule keeps. The parser's fast path, which leaves a text unparsed when its
 * characters cannot make a refused thing, is held to the tree on a corpus and on many generated texts.
 */
const { parse } = compiledChecks();
const problem = (markdown: string) => markdownProblem(markdown, parse);
const HTML = 'En text får inte innehålla HTML.';
const PICTURE = 'En text får inte innehålla bilder.';
const LINK =
  'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
const HEADING = 'Rubriker på första och andra nivån görs med en ny del på sidan, inte i en text.';
const TASK = 'En lista med rutor att kryssa i görs med en checklista, inte i en text.';
const DEPTH = 'En text får inte vara nästlad i fler än 32 nivåer, med citat, listor eller betoningar i varandra.';
const BRACKETS = 'En text får ha högst 200 länkar, och högst 200 av vart och ett av tecknen [ och ].';
const EMPHASES = 'En text får ha högst 400 betoningar och genomstrykningar, räknat som följder av tecknen *, _ och ~.';
const UNDERLINES = 'En text får ha högst 20 rader med bara likhetstecken eller bara bindestreck.';
const PARSED =
  'Texter med länkar, rubriker, betoningar eller annan formatering får i en ingång ha högst 150\u00a0000 tecken och 5\u00a0000 rader tillsammans, där varje | i en tabell räknas som en rad till. Korta dem, eller dela upp innehållet på fler ingångar.';

const refused: Array<[name: string, markdown: string, message: string]> = [
  // Raw HTML behind a backtick that CommonMark does not take for code.
  ['html after an autolink with a backtick', '<https://a/`><img src=x onerror=alert(1)>`', HTML],
  ['html after a link destination with a backtick', '[a](/`)<img src=x onerror=alert(1)>`', HTML],
  ['html after a link title with a backtick', '[a](/x "`")<img src=x onerror=alert(1)>`', HTML],
  [
    'html under a fence with a backtick in its info string, which opens no fence',
    '```a`b\n<img src=x onerror=alert(1)>',
    HTML,
  ],
  ['html after a fence opened inside a list item', '- a\n  ```\n<img src=x onerror=alert(1)>\n```', HTML],
  // Raw HTML shaped like an e-mail autolink.
  ['an html comment with an at sign', 'x <!--@x--> y', HTML],
  ['a declaration with an at sign', '<!DOCTYPE@x>', HTML],
  ['a CDATA section with an at sign', '<![CDATA[@]]>', HTML],
  ['a processing instruction with an at sign', '<?php@x?>', HTML],
  ['plain html', '<b>x</b>', HTML],
  ['a script', 'Hej <script>alert(1)</script>', HTML],
  // Pictures however written.
  ['a picture by shortcut reference', '![logo]\n\n[logo]: https://evil.example/p.png', PICTURE],
  ['a picture by collapsed reference', '![logo][]\n\n[logo]: https://evil.example/p.png', PICTURE],
  ['a picture by full reference', '![bild][logo]\n\n[logo]: https://evil.example/p.png', PICTURE],
  ['a definition before a shortcut picture', '[logo]: https://evil.example/p.png\n\n![logo]', PICTURE],
  ['a shortcut picture, text, then its definition', '![logo] och text\n\n[logo]: https://evil.example/p.png', PICTURE],
  ['a picture with nested brackets', '![a [b] c](https://evil.example/p.png)', PICTURE],
  ['a picture with an escaped bracket', '![a\\]b](https://evil.example/p.png)', PICTURE],
  ['a picture inline', '![a](https://evil.example/p.png)', PICTURE],
  // Addresses.
  ['javascript inline', '[a](javascript:alert(1))', LINK],
  ['JaVaScRiPt in brackets', '[a](<JaVaScRiPt:alert(1)>)', LINK],
  ['javascript after spaces', '[a](   javascript:alert(1))', LINK],
  ['data', '[a](data:text/html,x)', LINK],
  ['tel', '[a](tel:+4660191000)', LINK],
  ['protocol relative', '[a](//evil.example)', LINK],
  ['a backslash after the slash', '[a](/\\evil.example)', LINK],
  ['an escaped backslash after the slash', '[a](/\\\\evil.example)', LINK],
  ['a slash as a character reference, which makes //', '[a](/&#x2F;evil.example)', LINK],
  ['a backslash as a character reference', '[a](/&#92;evil.example)', LINK],
  ['a tab as a character reference, then a slash', '[a](/&#9;/evil.example)', LINK],
  ['a definition of javascript inside a quotation', '> [x]: javascript:alert(1)\n\n[click][x]', LINK],
  ['a definition of javascript inside a list item', '- [x]: javascript:alert(1)\n\n[click][x]', LINK],
  [
    'a definition of javascript with an escaped bracket in its label',
    '[a\\]b]: javascript:alert(1)\n\n[click][a\\]b]',
    LINK,
  ],
  ['a definition used by nothing', '[x]: javascript:alert(1)', LINK],
  ['an autolink of javascript', '<javascript:alert(1)>', LINK],
  ['an autolink of VBSCRIPT', '<VBSCRIPT:x>', LINK],
  ['a link hidden behind an autolink with a backtick', '<https://x/`>[a](javascript:alert(1))`', LINK],
  ['an http address with no host', '[a](https:///evil.example)', LINK],
  ['an autolink of xmpp', 'Chatta på <xmpp:hjalp@example.se>.', LINK],
  ['a path under /api', '[rådata](/api/entrances)', LINK],
  ['the path /api itself', '[a](/api)', LINK],
  ['a path under /API', '[a](/API/entrances)', LINK],
  ['a path under /api, percent-encoded', '[a](/%61pi/entrances)', LINK],
  ['a link with no address', '[a]()', LINK],
  // Headings of the first two levels.
  ['an ATX heading of the first level', '# Rubrik', HEADING],
  ['an ATX heading of the second level', '## Rubrik', HEADING],
  ['an ATX heading in a quotation', '> # Rubrik', HEADING],
  ['an ATX heading in a list item', '- ## Rubrik', HEADING],
  ['a setext heading', 'Rubrik\n====', HEADING],
  ['a setext heading of the second level', 'Rubrik\n---', HEADING],
  ['a setext heading under an emphasised line', '*Viktigt* att veta\n---', HEADING],
  ['a setext heading under -word', '-foo\n===', HEADING],
  ['a setext heading under +1', '+1 för det\n---', HEADING],
  ['a setext heading under #tag', '#tagg\n===', HEADING],
  ['a setext heading under a pipe', '| a |\n---', HEADING],
  ['a setext heading under 1.5', '1.5 miljoner\n===', HEADING],
  ['a setext heading under a line of code', '`kod`\n===', HEADING],
  ['a setext heading in a quotation', '> Rubrik\n> =====', HEADING],
  ['a setext heading in a list item', '- Rubrik\n  ===', HEADING],
  // Task lists, which look like a checklist nobody can tick.
  ['a task list', '- [ ] Boka lokal\n- [x] Skicka inbjudan', TASK],
  ['a ticked task with a capital X', '* [X] Klart', TASK],
  ['a task in an ordered list', '1. [ ] Första steget', TASK],
  // GitHub's footnotes are not parsed, as the page draws none: what looks like one is judged as what the page draws.
  ['a definition shaped like a footnote, of javascript', 'Se[^1].\n\n[^1]: javascript:alert(1)', LINK],
  // A tree deeper than the rule allows, however it nests.
  ['quotations nested deeper than a tree may be', '> '.repeat(33) + 'a', DEPTH],
  ['lists nested deeper, with no other mark', '- '.repeat(16) + 'a', DEPTH],
  ['emphasis nested deeper', '*a '.repeat(33) + 'x' + ' a*'.repeat(33), DEPTH],
  ['strikethrough nested deeper', '~~a '.repeat(33) + 'x' + ' a~~'.repeat(33), DEPTH],
  // What a text costs to parse, bounded before it is parsed.
  ['more than 200 links', '[a](https://a.se) '.repeat(201), BRACKETS],
  ['more than 200 opening brackets', 'Se ['.repeat(201), BRACKETS],
  ['more than 200 closing brackets before parentheses', ']('.repeat(201), BRACKETS],
  ['more than 400 runs of emphasis', '*a* '.repeat(200) + '*b*', EMPHASES],
  ['more than 400 runs of strikethrough', '~a'.repeat(401), EMPHASES],
  ['more than 20 underlined headings', 'x\n=\n'.repeat(21), UNDERLINES],
  ['more than 20 rules', 'Före.\n\n---\n\n'.repeat(21), UNDERLINES],
  ['a line of 12 000 quotation marks', '>'.repeat(12_000), DEPTH],
  ['ordered lists nested 4 000 deep', '1. '.repeat(4000), DEPTH],
];
const kept: Array<[name: string, markdown: string]> = [
  ['plain text', 'Ett evenemang berör fler än dem som kommer.'],
  [
    'a third-level heading, a quotation, a list and a rule',
    '### Mellanrubrik\n\n> Ur lagen.\n\n- en\n- lista\n\n---\n\nEfter.',
  ],
  ['a table', '| Kanal | När |\n|---|---|\n| Brev | Två veckor före |'],
  ['strikethrough', 'Inte ~~i morgon~~ utan i dag.'],
  ['a footnote, which the page draws as its text', 'Enligt lagen[^1].\n\n[^1]: Språklagen 11 §.'],
  ['an https link', '[kommunens webb](https://www.example.se/evenemang)'],
  ['an http link', '[gamla webben](http://example.se)'],
  ['a mailto link', '[skriv till oss](mailto:info@example.se)'],
  ['a path inside Clew', '[Personal](/people?unit=skola)'],
  ['a part of the page', 'Läs [tidplanen](#tidplan).'],
  ['a link by reference', '[webben][w]\n\n[w]: https://www.example.se'],
  ['an autolink', 'Se <https://www.example.se/sida>.'],
  ['a mailto autolink', 'Skriv till <mailto:info@example.se>.'],
  ['an e-mail autolink', 'Skriv till <info@example.se>.'],
  ['a bare address, which GitHub makes a link', 'Se https://www.example.se/sida och www.example.se.'],
  ['a bare e-mail address, which GitHub makes a link', 'Skriv till info@example.se.'],
  ['a path that only begins like api', '[a](/apis-och-tjanster)'],
  ['html as code', 'Koden `<div>` och\n\n```\n<script>visas som kod</script>\n```\n\när text.'],
  ['comparisons in prose', 'x < y och 3 > 2.'],
  ['a dash line after a blank line, a thematic break', 'Före.\n\n---\n\nEfter.'],
  ['a list item that is not a task', '- [länk](https://example.se) först i punkten'],
  ['brackets in prose', 'Ta med [om du vill] en matsäck.'],
  // Text as the parser is installed: a bare xmpp: address is not made a link. Were it made one, the rule would refuse it,
  // and the fast path sends it to the parser in case.
  ['a bare xmpp address, which stays text', 'Chatta på xmpp:hjalp@example.se'],
  // At the bounds, and what the bounds do not count.
  ['quotations nested as deep as a tree may be', '> '.repeat(30) + 'a'],
  ['lists nested fourteen deep, with no other mark', '- '.repeat(14) + 'a'],
  ['200 links', '[a](https://a.se) '.repeat(200)],
  ['400 runs of emphasis', '*a* '.repeat(200)],
  ['20 rules', 'Före.\n\n---\n\n'.repeat(20)],
  ['a list of 500 items marked with *, whose markers are not emphasis', '* punkt\n'.repeat(500)],
  ['a rule of stars and a rule of underscores', 'Före.\n\n* * *\n\n___\n\nEfter.'],
];

describe('the Markdown rule refuses, by the tree its text parses to', () => {
  for (const [name, markdown, message] of refused)
    test(name, () => {
      expect(problem(markdown)).toBe(message);
    });
});
describe('the Markdown rule keeps', () => {
  for (const [name, markdown] of kept)
    test(name, () => {
      expect(problem(markdown)).toBeUndefined();
    });
  test("the texts of the fixture's page", () => {
    for (const entry of everyBlockPage().blocks) if (entry.kind === 'text') expect(problem(entry.text)).toBeUndefined();
  });
});

describe('what a text costs to parse', () => {
  const counted = () => {
    let calls = 0;
    return { parse: (markdown: string) => (calls++, parse(markdown)), calls: () => calls };
  };
  test('a text over a bound is refused without being parsed', () => {
    for (const markdown of [
      '>'.repeat(12_000),
      '1. '.repeat(4000),
      ']('.repeat(6000),
      '[\n'.repeat(6000),
      '~a'.repeat(6000),
      '*_'.repeat(3000) + 'a' + '_*'.repeat(3000),
      'x\n=\n'.repeat(3000),
      '!['.repeat(2000) + 'a' + '](x)'.repeat(2000),
    ]) {
      const parser = counted();
      expect(markdownProblem(markdown, parser.parse)).toBeDefined();
      expect([markdown.slice(0, 12), parser.calls()]).toEqual([markdown.slice(0, 12), 0]);
    }
  });
  test('a parser that runs out of stack refuses the text as nested too deep, and any other failure is thrown', () => {
    const overflow = () => {
      throw new RangeError('Maximum call stack size exceeded');
    };
    expect(markdownProblem('[a](https://a.se)', overflow)).toBe(DEPTH);
    const broken = () => {
      throw new TypeError('broken');
    };
    expect(() => markdownProblem('[a](https://a.se)', broken)).toThrow('broken');
  });
  test('emphasis nested a hundred deep around a bare address is refused as too deep', () => {
    // GitHub's change that makes links of the bare addresses its syntax leaves recurses; the adapter runs it only on a
    // tree within the rule's depth, and the rule refuses a deeper one whatever it holds.
    const nested = (levels: number) => '*a '.repeat(levels) + 'www.example.se' + ' a*'.repeat(levels);
    expect(problem(nested(100))).toBe(DEPTH);
    // Within the depth, the bare address is a link as GitHub makes it, and judged as one.
    expect(problem(nested(5))).toBeUndefined();
    expect(JSON.stringify(parse(nested(5)))).toContain('"url":"http://www.example.se"');
  });
});

describe('what one document may parse', () => {
  // A document of text blocks, eighty a page.
  const documentOf = (texts: string[]): EntranceDocument => ({
    name: 'Kommunikation',
    audience: { mode: 'all' },
    views: [],
    pages: Array.from({ length: Math.ceil(texts.length / 80) }, (_, p) => ({
      key: `p${p}`,
      slug: `sida-${p}`,
      title: `Sida ${p}`,
      blocks: texts
        .slice(p * 80, p * 80 + 80)
        .map((text, i): EntrancePageEntry => ({ kind: 'text', id: `t${i}`, text })),
    })),
  });
  const counted = () => {
    const seen = { calls: 0, characters: 0 };
    return { parse: (markdown: string) => (seen.calls++, (seen.characters += markdown.length), parse(markdown)), seen };
  };
  const linked = (body: string, length: number) => ('[a](https://a.se)\n\n' + body.repeat(length)).slice(0, length);
  test('is at most 150 000 characters of the texts it must parse, and the check stops parsing there', () => {
    const parser = counted();
    expect(documentProblem(documentOf(Array.from({ length: 13 }, () => linked('`a` ', 12_000))), parser.parse)).toBe(
      PARSED,
    );
    expect(parser.seen).toEqual({ calls: 12, characters: 144_000 });
    // Twelve and a half is within it.
    const within = [...Array.from({ length: 12 }, () => linked('`a` ', 12_000)), linked('`a` ', 6000)];
    expect(documentProblem(documentOf(within), parse)).toBeUndefined();
  });
  test('is at most 5 000 lines, a pipe of a table counting as one', () => {
    expect(documentProblem(documentOf([linked('- a\n', 12_000), linked('- a\n', 12_000)]), parse)).toBe(PARSED);
    expect(documentProblem(documentOf([linked('- a\n', 12_000)]), parse)).toBeUndefined();
    const table = (rows: number) =>
      '[a](https://a.se)\n\n' + ['|a|b|', '|-|-|', ...Array(rows).fill('|a|b|')].join('\n');
    // Four a row, its line and its three pipes: 4 × (2 + rows) + 3 with the link's lines.
    expect(documentProblem(documentOf([table(1260)]), parse)).toBe(PARSED);
    expect(documentProblem(documentOf([table(1200)]), parse)).toBeUndefined();
  });
  test('does not count a text that is not parsed', () => {
    const parser = counted();
    const plain = 'Ett evenemang berör fler än dem som kommer. '.repeat(300).slice(0, 12_000);
    expect(documentProblem(documentOf(Array.from({ length: 160 }, () => plain)), parser.parse)).toBeUndefined();
    expect(parser.seen.calls).toBe(0);
  });
});

describe('an address', () => {
  test('is allowed only as the rule says, as the parser decoded it', () => {
    for (const url of ['https://example.se', 'HTTP://example.se/a?b#c', 'mailto:a@b.se', '/people', '/', '#tidplan'])
      expect([url, allowedAddress(url)]).toEqual([url, true]);
    for (const url of [
      '',
      'https://',
      'https:///x',
      '//evil.example',
      '/\\evil.example',
      '/\t/evil.example',
      '/a b',
      '/a\u0000b',
      '/api',
      '/api/x',
      '/Api?x',
      '/%61pi/x',
      '/%2F/evil',
      '/%E0%A4%A',
      'javascript:alert(1)',
      'tel:123',
      'data:text/html,x',
      'xmpp:a@b.se',
      '#',
      '#a b',
      'ftp://example.se',
    ])
      expect([url, allowedAddress(url)]).toEqual([url, false]);
  });
});

describe('the fast path', () => {
  // A text left unparsed is one whose tree has no problem: what the rule answers is what the tree says.
  const agrees = (markdown: string) =>
    expect([markdown, problem(markdown)]).toEqual([markdown, treeProblem(parse(markdown))]);
  test('agrees with the tree on every case within the bounds', () => {
    // A text past a bound is refused before it is parsed, whatever its tree would say.
    const bounded = refused.filter(
      ([, markdown, message]) => ![BRACKETS, EMPHASES, UNDERLINES].includes(message) && markdown.length < 1000,
    );
    for (const [, markdown] of [...bounded, ...kept]) agrees(markdown);
  });
  test('agrees with the tree on generated texts of the characters that matter', () => {
    const pieces = [
      '<',
      '>',
      '[',
      ']',
      '(',
      ')',
      '!',
      '#',
      '=',
      '-',
      '*',
      '+',
      '`',
      '\\',
      ':',
      '/',
      'a',
      'b',
      ' ',
      '  ',
      '\n',
      '\n\n',
      '1.',
      '|',
      '&#x2F;',
      '&#92;',
      '&#9;',
      'www.',
      'https://',
      'xmpp:',
      'mailto:',
      '@',
      'x.se',
      'javascript:',
      '![',
      '](',
      '- [ ] ',
      '[x]: ',
      '~~~',
      '```',
      '>  ',
      '\t',
      '_',
      '~',
      '- ',
      '"',
      "'",
      'api',
    ];
    // A fixed generator, so a failure is the same every run.
    let seed = 2026_12_02;
    const random = () => {
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    for (let i = 0; i < 4000; i++) {
      const length = 1 + Math.floor(random() * 14);
      agrees(Array.from({ length }, () => pieces[Math.floor(random() * pieces.length)]!).join(''));
    }
  });
});
