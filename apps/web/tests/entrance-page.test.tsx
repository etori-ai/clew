import { describe, expect, test } from 'bun:test';
import { renderToStaticMarkup } from 'react-dom/server';
import type { EntrancePageReading } from '@clew/contracts/entrances';
import {
  copyRows,
  markdownAddress,
  markdownHeadingLevel,
  pageMenu,
  partAnchor,
  partsOf,
  questionsResult,
  readTicks,
  resultWords,
  ticksAfter,
  ticksKey,
  writeTicks,
  type BlockOf,
  type TickStorage,
} from '../src/entrance-page';
import { entrancePageOf, guidanceOrigin, guidanceWayBack } from '../src/entrance-address';
import { PageMarkdown } from '../src/components/entrances/page-markdown';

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
      '#',
      '#a b',
      '',
      null,
    ])
      expect(markdownAddress(refused)).toBeNull();
  });

  test('a heading is never of the first two levels', () => {
    expect([1, 2, 3, 4, 6, 9].map(markdownHeadingLevel)).toEqual([3, 3, 3, 4, 6, 6]);
  });

  test('raw HTML is drawn as text, a picture is dropped, a link that is not allowed is its words, a heading is level 3', () => {
    const html = renderToStaticMarkup(
      <PageMarkdown>
        {[
          '# Rubrik',
          'Text med <b>fet</b> och <script>alert(1)</script>.',
          '<img src=x onerror=alert(1)>',
          '![Bild](https://example.se/bild.png)',
          '[ut](https://example.se) [post](mailto:hr@example.se) [inne](/people/anna) [del](#stod) [ftp](ftp://example.se) [två](//evil.example) [js](javascript:alert(1))',
        ].join('\n\n')}
      </PageMarkdown>,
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
    expect(html).not.toMatch(/href="(ftp:|\/\/evil|javascript:)/);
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
    expect(resultWords(none as Exclude<typeof none, { kind: 'incomplete' }>)).toBe(
      'Inget av utfallen gäller för dina svar.',
    );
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
