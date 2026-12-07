import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EntrancePageReading } from '@clew/contracts/entrances';
import {
  NO_OUTCOME,
  copyRows,
  markdownAddress,
  markdownHeadingLevel,
  pageMarkdownRule,
  pageMenu,
  partAnchor,
  partsOf,
  questionsResult,
  readTicks,
  resultWords,
  ticksAfter,
  ticksKey,
  ticksStillOnPage,
  writeTicks,
  type BlockOf,
  type TickStorage,
} from '../src/entrance-page';
import { entrancePageOf, guidanceOrigin, guidanceWayBack } from '../src/entrance-address';
import { PageMarkdown, PageParts } from '../src/components/entrances/page-markdown';
import { PageMenu, PageMenuButton } from '../src/components/entrances/page-menu';

const entries: EntrancePageReading['blocks'] = [
  { kind: 'text', id: 'inledning', text: 'Först.' },
  { kind: 'part', id: 'sjuk', heading: 'Det här gäller under sjukperioden', short: 'Sjukperioden' },
  { kind: 'notice', id: 'n', tone: 'info', title: 'Viktigt' },
  { kind: 'part', id: 'tom', heading: 'En del utan kort namn', short: ' ' },
];

describe('a guidance page’s parts and its menu (boards 12 and 12b)', () => {
  test('what stands before the first part, then each part with the blocks after it', () => {
    const parts = partsOf(entries);
    expect(parts.map(p => [p.part?.id ?? null, p.blocks.map(b => b.id)])).toEqual([
      [null, ['inledning']],
      ['sjuk', ['n']],
      ['tom', []],
    ]);
  });

  test('the menu lists the parts by their short names, the heading where the short name is empty', () => {
    expect(pageMenu(entries)).toEqual([
      { id: 'part-sjuk', label: 'Sjukperioden', level: 2 },
      { id: 'part-tom', label: 'En del utan kort namn', level: 2 },
    ]);
    expect(partAnchor('sjuk')).toBe('part-sjuk');
  });

  test('the menu the page and the editor’s preview draw: the parts as links to their headings, nothing without parts', () => {
    const html = renderToStaticMarkup(<PageMenu entries={entries} />);
    expect(html).toContain('På den här sidan');
    expect(html).toMatch(/<a [^>]*href="#part-sjuk"[^>]*>[\s\S]*?Sjukperioden/);
    expect(html).toMatch(/<a [^>]*href="#part-tom"[^>]*>[\s\S]*?En del utan kort namn/);
    expect(html).not.toMatch(/href="(?!#part-)/);
    const none: EntrancePageReading['blocks'] = [{ kind: 'text', id: 't', text: 'Bara text.' }];
    expect(renderToStaticMarkup(<PageMenu entries={none} />)).toBe('');
    expect(renderToStaticMarkup(<PageMenuButton entries={none} />)).toBe('');
  });
});

describe('the Markdown rule as the page holds it', () => {
  test('a link leads to the web, an e-mail, a page inside Clew or a part of the page, and nowhere else', () => {
    expect(markdownAddress('https://www.sundsvall.se/a')).toEqual({ kind: 'out', href: 'https://www.sundsvall.se/a' });
    expect(markdownAddress('HTTP://example.se')).toEqual({ kind: 'out', href: 'HTTP://example.se' });
    expect(markdownAddress('mailto:hr@example.se')).toEqual({ kind: 'mail', href: 'mailto:hr@example.se' });
    expect(markdownAddress('/people/anna')).toEqual({ kind: 'inside', href: '/people/anna' });
    expect(markdownAddress('/')).toEqual({ kind: 'inside', href: '/' });
    expect(markdownAddress('#vad-du-gor')).toEqual({ kind: 'part', id: 'vad-du-gor' });
    for (const refused of [
      'javascript:alert(1)',
      'data:text/html,<b>x</b>',
      '//evil.example',
      '/\\evil.example',
      'https:///evil',
      'ftp://example.se',
      'tel:123',
      'foo/bar',
      '/api/people/anna/photo',
      '/api',
      '/API/entrances',
      '/people\\anna',
      'https://example.se/a\u0007b',
      '#',
      '#a b',
      '',
      null,
    ])
      expect(markdownAddress(refused)).toBeNull();
  });

  test('`###` is the block’s own level, the second before the first part and the third after one, never higher', () => {
    expect([1, 2, 3, 4, 6, 9].map(depth => markdownHeadingLevel(depth, 3))).toEqual([3, 3, 3, 4, 6, 6]);
    expect([1, 2, 3, 4, 6, 9].map(depth => markdownHeadingLevel(depth, 2))).toEqual([2, 2, 2, 3, 5, 6]);
    expect(markdownHeadingLevel(5, 2)).toBe(4);
  });

  test('the rule on the parsed text: no picture, no link left with no words, headings at the page’s level, no task boxes', () => {
    type Tree = {
      readonly type: string;
      readonly children?: readonly Tree[];
      readonly depth?: number;
      readonly checked?: boolean;
      readonly [key: string]: unknown;
    };
    const position = { start: { line: 1, column: 1, offset: 0 }, end: { line: 1, column: 9, offset: 8 } };
    const text = (value: string): Tree => ({ type: 'text', value });
    const heading: Tree = { type: 'heading', depth: 3, position, children: [text('Rubrik')] };
    const item: Tree = {
      type: 'listItem',
      checked: false,
      children: [{ type: 'paragraph', children: [text('uppgift')] }],
    };
    const root: Tree = {
      type: 'root',
      children: [
        heading,
        {
          type: 'paragraph',
          children: [
            text('Se '),
            { type: 'link', url: 'https://x.se', children: [{ type: 'image', url: 'https://x.se/a.png', alt: 'a' }] },
            { type: 'link', url: 'https://y.se', children: [text('y')] },
            { type: 'image', url: 'https://x.se/b.png', alt: 'b' },
          ],
        },
        { type: 'list', ordered: false, children: [item] },
      ],
    };
    const [ruledHeading, paragraph, list] = pageMarkdownRule(root, 2).children!;
    // The heading is built anew at the page's level, without the place in the source that held its written level.
    expect(ruledHeading).toEqual({ type: 'heading', depth: 2, children: [text('Rubrik')] });
    expect(paragraph!.children).toEqual([text('Se '), { type: 'link', url: 'https://y.se', children: [text('y')] }]);
    const ruledItem = list!.children![0]!;
    expect('checked' in ruledItem).toBe(false);
    expect(ruledItem.children).toBe(item.children);
    // After a part `###` is the third level already: the heading is kept as it was.
    expect(pageMarkdownRule(root, 3).children![0]).toBe(heading);
    // A text the rule changes nothing in is returned as it was.
    const plain: Tree = { type: 'root', children: [{ type: 'paragraph', children: [text('Bara text.')] }] };
    expect(pageMarkdownRule(plain, 3)).toBe(plain);
  });

  test('drawn by Astryx: headings keep Astryx’s own spacing at the page’s level; autolinks are links; a task list has no boxes', () => {
    const draw = (level: 2 | 3) =>
      renderToStaticMarkup(
        <PageMarkdown level={level}>
          {[
            '### Rubrik',
            '#### Underrubrik',
            'Se <https://auto.example.se>, <hr@example.se> och www.bare.example.se.',
            '- [ ] uppgift\n- [x] klar',
          ].join('\n\n')}
        </PageMarkdown>,
      );
    const after = draw(3);
    // Astryx's own Markdown heading (its block's `data-density`), not one drawn in its place.
    expect(after).toMatch(/<h3 [^>]*data-density="default"[^>]*>Rubrik<\/h3>/);
    expect(after).toMatch(/<h4 [^>]*>Underrubrik<\/h4>/);
    expect(draw(2)).toMatch(/<h2 [^>]*data-density="default"[^>]*>Rubrik<\/h2>/);
    expect(draw(2)).toMatch(/<h3 [^>]*>Underrubrik<\/h3>/);
    expect(after).toMatch(/<a [^>]*href="https:\/\/auto\.example\.se"/);
    expect(after).toMatch(/<a [^>]*href="mailto:hr@example\.se"/);
    expect(after).toMatch(/<a [^>]*href="http:\/\/www\.bare\.example\.se"/);
    expect(after).not.toContain('&lt;https://');
    expect(after).not.toMatch(/type="checkbox"/);
    expect(after).toContain('uppgift');
    expect(after).toContain('klar');
  });

  test('raw HTML is drawn as text, a picture is dropped, a link that is not allowed is its words', () => {
    const html = renderToStaticMarkup(
      <PageParts.Provider value={new Set(['stod'])}>
        <PageMarkdown level={3}>
          {[
            '# Rubrik',
            'Text med <b>fet</b> och <script>alert(1)</script>.',
            '<img src=x onerror=alert(1)>',
            '![Bild](https://example.se/bild.png)',
            '[ut](https://example.se) [post](mailto:hr@example.se) [inne](/people/anna) [del](#stod) [ftp](ftp://example.se) [två](//evil.example) [js](javascript:alert(1))',
            '[api](/api/people/anna/photo) [saknas](#finns-inte) [![bara bild](https://example.se/b.png)](https://example.se/bild)',
          ].join('\n\n')}
        </PageMarkdown>
      </PageParts.Provider>,
    );
    expect(html).toMatch(/<h3[^>]*>Rubrik<\/h3>/);
    expect(html).not.toMatch(/<h[12]\b/);
    expect(html).not.toMatch(/<(b|script|img)\b|as="image"|bild\.png/);
    expect(html).toContain('&lt;b&gt;fet&lt;/b&gt;');
    expect(html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(html).toMatch(/<a (?=[^>]*target="_blank")(?=[^>]*href="https:\/\/example\.se")[^>]*>/);
    expect(html).toContain('(öppnas i ny flik)');
    expect(html).toContain('href="mailto:hr@example.se"');
    expect(html).toContain('href="/people/anna"');
    expect(html).toContain('href="#part-stod"');
    expect(html).not.toMatch(/href="(ftp:|\/\/evil|javascript:|\/api\/|#part-finns-inte|https:\/\/example\.se\/bild)/);
    expect(html).toContain('api');
    expect(html).toContain('saknas');
    expect(html).not.toContain('bara bild');
    expect(html).toContain('ftp');
    expect(html).toContain('två');
  });
});

describe('a checklist’s ticks in the reader’s browser (D165 item 9)', () => {
  const memory = () => {
    const kept = new Map<string, string>();
    const storage: TickStorage = {
      getItem: k => kept.get(k) ?? null,
      setItem: (k, v) => void kept.set(k, v),
      removeItem: k => void kept.delete(k),
    };
    return { kept, storage };
  };

  test('kept by the entrance and the page’s key, one entry for the page', () => {
    expect(ticksKey('chef', 'rehab')).toBe('clew:entrance-ticks:chef:rehab');
  });

  test('written and read back; none left forgets the entry', () => {
    const { kept, storage } = memory();
    writeTicks(storage, 'k', ['b', 'a', 'a']);
    expect(kept.get('k')).toBe('["a","b"]');
    expect(readTicks(storage, 'k')).toEqual(['a', 'b']);
    writeTicks(storage, 'k', []);
    expect(kept.has('k')).toBe(false);
  });

  test('once the page is read, a tick of an item it no longer has is forgotten', () => {
    expect(ticksStillOnPage(['borta', 'p1', 'p2'], ['p1', 'p2', 'p3'])).toEqual(['p1', 'p2']);
    expect(ticksStillOnPage(['p1'], ['p1', 'p2'])).toBeNull();
    expect(ticksStillOnPage(['borta'], [])).toEqual([]);
  });

  test('one checklist’s change keeps the page’s other checklists’ ticks', () => {
    expect(ticksAfter(['a', 'x', 'y'], ['a', 'b'], ['b'])).toEqual(['b', 'x', 'y']);
  });

  test('a storage that throws, nothing kept and an entry that is no list read as nothing ticked', () => {
    const throwing: TickStorage = {
      getItem: () => {
        throw new Error('blocked');
      },
      setItem: () => {
        throw new Error('blocked');
      },
      removeItem: () => {
        throw new Error('blocked');
      },
    };
    expect(readTicks(throwing, 'k')).toEqual([]);
    expect(() => writeTicks(throwing, 'k', ['a'])).not.toThrow();
    expect(readTicks(null, 'k')).toEqual([]);
    const { storage } = memory();
    storage.setItem('k', '{"a":1}');
    expect(readTicks(storage, 'k')).toEqual([]);
    storage.setItem('k', 'not json');
    expect(readTicks(storage, 'k')).toEqual([]);
    storage.setItem('k', '["a",2,null]');
    expect(readTicks(storage, 'k')).toEqual(['a']);
  });
});

type Questions = BlockOf<'questions'>;
const test2: Questions = {
  kind: 'questions',
  id: 'test',
  scoring: 'correct',
  questions: [
    {
      id: 'q1',
      text: 'Ett?',
      answers: [
        { id: 'q1a', label: 'A', correct: true },
        { id: 'q1b', label: 'B' },
      ],
    },
    {
      id: 'q2',
      text: 'Två?',
      answers: [
        { id: 'q2a', label: 'A' },
        { id: 'q2b', label: 'B', correct: true },
      ],
    },
  ],
  outcomes: [
    { id: 'svag', title: 'Läs igen', min: 0, max: 1 },
    { id: 'bra', title: 'Bra', min: 2 },
  ],
};
const points: Questions = {
  kind: 'questions',
  id: 'rehab',
  scoring: 'points',
  questions: [
    {
      id: 'manga',
      text: 'Många gånger?',
      answers: [
        { id: 'manga-ja', label: 'Ja', points: 2 },
        { id: 'manga-nej', label: 'Nej', points: 0 },
      ],
    },
    {
      id: 'arbetet',
      text: 'Arbetet?',
      answers: [
        { id: 'arbetet-ja', label: 'Ja', points: 1 },
        { id: 'arbetet-nej', label: 'Nej' },
        { id: 'arbetet-vet-inte', label: 'Vet inte', outcome: 'fraga-hr' },
      ],
    },
  ],
  outcomes: [
    { id: 'folj-upp', title: 'Fortsätt följa upp', min: 0, max: 0 },
    { id: 'samtal', title: 'Boka ett samtal', min: 1, max: 1 },
    { id: 'utred', title: 'Utred', min: 2 },
    { id: 'fraga-hr', title: 'Fråga HR' },
  ],
};

describe('questions with an outcome, computed in the browser', () => {
  test('until every question has an answer the result is incomplete, with the ones that have none', () => {
    expect(questionsResult(test2, { q1: 'q1a' })).toEqual({ kind: 'incomplete', unanswered: ['q2'] });
    // An id that is not one of the question's answers is no answer.
    expect(questionsResult(test2, { q1: 'q1a', q2: 'q1a' })).toEqual({ kind: 'incomplete', unanswered: ['q2'] });
  });

  test('a test counts the right answers, and the outcome whose range holds the count', () => {
    const all = questionsResult(test2, { q1: 'q1a', q2: 'q2b' });
    expect(all).toEqual({ kind: 'correct', right: 2, of: 2, outcome: test2.outcomes[1]! });
    const one = questionsResult(test2, { q1: 'q1a', q2: 'q2a' });
    expect(one).toMatchObject({ kind: 'correct', right: 1, outcome: { id: 'svag' } });
    expect(resultWords(one as Exclude<typeof one, { kind: 'incomplete' }>)).toBe('Resultat: 1 av 2 rätt. Läs igen.');
    // Without outcomes, the count alone.
    const bare = questionsResult({ ...test2, outcomes: [] }, { q1: 'q1b', q2: 'q2a' });
    expect(bare).toEqual({ kind: 'correct', right: 0, of: 2, outcome: null });
    expect(resultWords(bare as Exclude<typeof bare, { kind: 'incomplete' }>)).toBe('Resultat: 0 av 2 rätt.');
  });

  test('points: the outcome whose range holds the sum; an answer without points gives 0', () => {
    expect(questionsResult(points, { manga: 'manga-nej', arbetet: 'arbetet-nej' })).toMatchObject({
      kind: 'points',
      sum: 0,
      outcome: { id: 'folj-upp' },
      decided: false,
    });
    expect(questionsResult(points, { manga: 'manga-nej', arbetet: 'arbetet-ja' })).toMatchObject({
      sum: 1,
      outcome: { id: 'samtal' },
    });
    expect(questionsResult(points, { manga: 'manga-ja', arbetet: 'arbetet-ja' })).toMatchObject({
      sum: 3,
      outcome: { id: 'utred' },
    });
  });

  test('points: an answer that leads to an outcome decides it, whatever the sum; one with no range is reached only so', () => {
    const decided = questionsResult(points, { manga: 'manga-ja', arbetet: 'arbetet-vet-inte' });
    expect(decided).toMatchObject({ kind: 'points', outcome: { id: 'fraga-hr' }, decided: true });
    expect(resultWords(decided as Exclude<typeof decided, { kind: 'incomplete' }>)).toBe('Resultat: Fråga HR.');
    const none = questionsResult(
      { ...points, outcomes: [{ id: 'fraga-hr', title: 'Fråga HR' }] },
      { manga: 'manga-ja', arbetet: 'arbetet-ja' },
    );
    expect(none).toMatchObject({ kind: 'points', sum: 3, outcome: null });
    // A page saved before the server refused such questions: the reader is told what to do next, in their own words.
    expect(resultWords(none as Exclude<typeof none, { kind: 'incomplete' }>)).toBe(NO_OUTCOME);
    expect(NO_OUTCOME).toBe('Sidan har inget besked för just de här svaren. Ändra ett svar eller börja om.');
    expect(NO_OUTCOME).not.toMatch(/utfall/i);
  });
});

describe('a guidance page’s address and its way back', () => {
  const reading = {
    entrance: { slug: 'chef', name: 'Chef', path: '/entrances/chef' },
    key: 'rehab',
    slug: 'rehabilitering',
    title: 'Rehabilitering steg för steg',
    pages: [
      { slug: 'rehabilitering', title: 'Rehabilitering steg för steg' },
      { slug: 'introduktion', title: 'Introduktion' },
    ],
  };

  test('the page an address is', () => {
    expect(entrancePageOf('/entrances/chef/rehabilitering')).toEqual({ entrance: 'chef', page: 'rehabilitering' });
    expect(entrancePageOf('/entrances/chef/rehabilitering?from=%2Fentrances%2Fchef#part-stod')).toEqual({
      entrance: 'chef',
      page: 'rehabilitering',
    });
    expect(entrancePageOf('/entrances/chef')).toBeNull();
    expect(entrancePageOf('/entrances/chef/a/b')).toBeNull();
    expect(entrancePageOf(null)).toBeNull();
  });

  test('back to the entrance at the view it was opened at, or to the page of it that opened it', () => {
    expect(guidanceWayBack('/entrances/chef?view=ny-som-chef', reading)).toEqual({
      label: 'Chef',
      href: '/entrances/chef?view=ny-som-chef',
    });
    expect(guidanceWayBack('/entrances/chef/introduktion', reading)).toEqual({
      label: 'Introduktion',
      href: '/entrances/chef/introduktion',
    });
    // From anywhere else, from itself, from another entrance or with no way back: the entrance as it opens.
    for (const from of [
      null,
      '/',
      '/staff',
      '//evil.example',
      '/entrances/annan',
      '/entrances/chef/rehabilitering',
      '/entrances/chef/okand',
    ])
      expect(guidanceWayBack(from, reading)).toEqual({ label: 'Chef', href: '/entrances/chef' });
  });

  test('a view’s page opened from a guidance page names it by its title', () => {
    expect(guidanceOrigin('/entrances/chef/rehabilitering', reading)).toEqual({
      label: 'Rehabilitering steg för steg',
      href: '/entrances/chef/rehabilitering',
    });
    expect(guidanceOrigin('/entrances/chef/introduktion', reading)).toBeNull();
    expect(guidanceOrigin('/entrances/chef/rehabilitering', undefined)).toBeNull();
    expect(guidanceOrigin('/staff', reading)).toBeNull();
  });
});

test('a text to copy is as tall as its text, from two lines to eight', () => {
  expect(copyRows('Kort.')).toBe(2);
  expect(copyRows('x'.repeat(200))).toBe(3);
  expect(copyRows('a\nb\nc\nd')).toBe(4);
  expect(copyRows('x\n'.repeat(40))).toBe(8);
});
