import { describe, expect, test } from 'bun:test';
import type { ThreadMessage, ToolStart } from '@clew/contracts';
import type { ToolDeclaration } from '@clew/contracts/tools';
import { emptyDrafts, toolDrafts, toolValues } from '../src/tool-run';
import {
  FILLED_SHOWN,
  HANDED_MAX,
  filledShown,
  handOver,
  handedState,
  handedToken,
  isFilledIn,
  letGoOf,
  peekHanded,
  preparedToolOf,
} from '../src/tool-prefill';

/**
 * A tool start the assistant prepared (D176 item 3, step 2): the form drawn from what it filled in, checked against the
 * declaration the page read; the values handed from the answer to the tool's page in memory only, under a token taken
 * once; the start as the answer keeps it; and how many of its fields the answer's card shows at once.
 */
const declaration: ToolDeclaration = {
  ref: 'mailing',
  version: 'v1',
  name: 'Informationsutskick',
  model: false,
  kept: false,
  fields: [
    { kind: 'text', name: 'name', label: 'Namn', required: true },
    { kind: 'long-text', name: 'lead', label: 'Ingress', required: false },
    { kind: 'date', name: 'date', label: 'Datum', required: false },
    { kind: 'number', name: 'copies', label: 'Antal', required: false, minimum: 1, maximum: 10, integer: true },
    {
      kind: 'choice',
      name: 'tone',
      label: 'Ton',
      required: true,
      options: [
        { value: 'plain', label: 'Saklig' },
        { value: 'warm', label: 'Varm' },
      ],
    },
    {
      kind: 'choices',
      name: 'to',
      label: 'Till',
      required: false,
      options: [
        { value: 'residents', label: 'Boende' },
        { value: 'business', label: 'Verksamheter' },
      ],
    },
    { kind: 'list', name: 'streets', label: 'Gator', required: true },
  ],
  files: [],
  answer: { kind: 'document', mediaTypes: ['application/pdf'] },
};

describe('the form from what the assistant filled in (the inverse of toolValues)', () => {
  test('every value that fits its field is its draft, and a press sends them back unchanged', () => {
    const values = {
      name: 'Musikfest',
      lead: 'Storgatan stängs.',
      date: '2026-09-01',
      copies: 3,
      tone: 'warm',
      to: ['business', 'residents'],
      streets: ['Storgatan', 'Köpmangatan'],
    };
    const drafts = toolDrafts(declaration, values);
    expect(drafts).toEqual(values);
    expect(toolValues(declaration, drafts)).toEqual(values);
  });

  test('a value that does not fit, and a name the form does not have, is dropped and its field starts empty', () => {
    const drafts = toolDrafts(declaration, {
      name: 42,
      date: '2026-02-30',
      copies: 11,
      tone: 'loud',
      to: ['residents', 'nobody'],
      streets: 'Storgatan',
      unknown: 'Hemligt',
    });
    expect(drafts).toEqual(emptyDrafts(declaration));
    expect(Object.keys(drafts)).not.toContain('unknown');
    // A number that is no whole number where one must be, and a text over its bound.
    expect(toolDrafts(declaration, { copies: 2.5, name: 'x'.repeat(4001) })).toEqual(emptyDrafts(declaration));
  });

  test('a required field left empty is no problem yet: it starts empty, as on a form the person fills in', () => {
    const drafts = toolDrafts(declaration, { tone: 'plain' });
    expect(drafts).toEqual({ ...emptyDrafts(declaration), tone: 'plain' });
    expect(toolDrafts(declaration, { name: '   ', streets: ['', ' '] })).toEqual(emptyDrafts(declaration));
  });

  test("a list keeps the entries that hold anything, and one empty entry to type in when none do; an optional one's empty answer is empty", () => {
    expect(toolDrafts(declaration, { streets: ['Storgatan', ' ', 'Haga'] }).streets).toEqual(['Storgatan', 'Haga']);
    expect(toolDrafts(declaration, { to: [] }).to).toEqual([]);
  });

  test('anything but an object is no answers', () => {
    for (const values of [null, undefined, 'name', ['name'], 3])
      expect(toolDrafts(declaration, values)).toEqual(emptyDrafts(declaration));
  });

  test('only the answers’ own names are read, never one from the prototype', () => {
    const inherited = Object.create({ name: 'Ärvd' }) as Record<string, unknown>;
    expect(toolDrafts(declaration, inherited).name).toBe('');
  });
});

describe('the hand-over from the answer to the tool’s page, in memory only', () => {
  const values = { name: 'Musikfest', tone: 'warm' };

  test('the page reads the values under its token, for its own tool, as often as it draws, until they are taken', () => {
    const token = handOver({ connector: 'communication', tool: 'mailing', values });
    expect(peekHanded(token, 'communication', 'mailing')).toEqual(values);
    expect(peekHanded(token, 'communication', 'mailing')).toEqual(values);
    // Another tool's page finds nothing under it.
    expect(peekHanded(token, 'communication', 'summary')).toBeUndefined();
    expect(peekHanded(token, 'eneo', 'mailing')).toBeUndefined();
    letGoOf(token);
    expect(peekHanded(token, 'communication', 'mailing')).toBeUndefined();
    // Taken twice, as StrictMode runs an effect twice: nothing happens the second time.
    letGoOf(token);
    expect(peekHanded(null, 'communication', 'mailing')).toBeUndefined();
  });

  test('each press has a token of its own, and memory holds only the newest few', () => {
    const tokens = Array.from({ length: HANDED_MAX + 2 }, (_, i) =>
      handOver({ connector: 'communication', tool: 'mailing', values: { name: `n${i}` } }),
    );
    expect(new Set(tokens).size).toBe(tokens.length);
    expect(peekHanded(tokens[0]!, 'communication', 'mailing')).toBeUndefined();
    expect(peekHanded(tokens[1]!, 'communication', 'mailing')).toBeUndefined();
    expect(peekHanded(tokens.at(-1)!, 'communication', 'mailing')).toEqual({ name: `n${HANDED_MAX + 1}` });
    tokens.forEach(letGoOf);
  });

  test("the router's state carries the token and no value, and a state of another shape carries none", () => {
    const token = handOver({ connector: 'communication', tool: 'mailing', values });
    const state = handedState(token);
    expect(JSON.stringify(state)).not.toContain('Musikfest');
    expect(handedToken(state)).toBe(token);
    for (const other of [null, undefined, 'x', { prepared: {} }, { toolPrefill: 3 }, { toolPrefill: '' }])
      expect(handedToken(other)).toBeNull();
    letGoOf(token);
  });
});

describe('a prepared tool start as the answer keeps it', () => {
  const start: ToolStart = {
    connector: 'communication',
    tool: 'mailing',
    name: 'Utskick',
    source: 'Kommunikation',
    values: { title: 'Musikfest', template: 'information' },
    filled: [
      { key: 'title', label: 'Rubrik', value: 'Musikfest' },
      { key: 'template', label: 'Mall', value: 'Information' },
    ],
    remaining: ['Mottagarområden'],
  };
  const { values: _values, filled: _filled, remaining: _remaining, ...ref } = start;
  const said = (id: string, role: 'user' | 'assistant', meta?: ThreadMessage['meta']): ThreadMessage => ({
    id,
    role,
    body: 'Text.',
    createdAt: '2026-12-11T08:00:00.000Z',
    ...(meta ? { meta } : {}),
  });

  test('the answer’s message holds the whole start, the same in the turn’s own answer and read again', () => {
    const kept = preparedToolOf(said('a1', 'assistant', { toolStart: start }));
    expect(kept).toEqual(start);
    expect(isFilledIn(kept!)).toBe(true);
    // What a press hands over is what the message keeps: the tool's page finds it under the press's token.
    const token = handOver({ connector: start.connector, tool: start.tool, values: (kept as ToolStart).values });
    expect(peekHanded(token, 'communication', 'mailing')).toEqual(start.values);
    letGoOf(token);
  });

  test('a message written before the values were kept holds the tool alone, with nothing filled in', () => {
    const kept = preparedToolOf(said('a1', 'assistant', { toolStart: ref }));
    expect(kept).toEqual(ref);
    expect(isFilledIn(kept!)).toBe(false);
    // Values without the fields as the card words them are no start of the new shape either.
    expect(isFilledIn({ ...ref, values: { title: 'x' } } as unknown as ToolStart)).toBe(false);
  });

  test('an answer that prepared no tool start has none', () => {
    expect(preparedToolOf(said('a1', 'assistant'))).toBeNull();
    expect(preparedToolOf(said('q1', 'user'))).toBeNull();
  });

  test('the card shows the first fields, and the rest behind its disclosure only when that hides more than one', () => {
    const fields = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(filledShown([])).toEqual({ first: [], rest: [] });
    expect(filledShown(fields(FILLED_SHOWN))).toEqual({ first: fields(FILLED_SHOWN), rest: [] });
    // One field more than shown stands with the others: a disclosure for one row saves nothing.
    expect(filledShown(fields(FILLED_SHOWN + 1))).toEqual({ first: fields(FILLED_SHOWN + 1), rest: [] });
    const thirty = filledShown(fields(30));
    expect(thirty.first).toEqual(fields(FILLED_SHOWN));
    expect(thirty.rest).toEqual(fields(30).slice(FILLED_SHOWN));
  });
});
