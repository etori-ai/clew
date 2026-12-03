import { describe, expect, test } from 'bun:test';
import { toolValueProblems, type ToolDeclaration } from '@clew/contracts/tools';
import {
  answerWords,
  emptyDrafts,
  failureWords,
  fieldLine,
  firstProblem,
  keptDrafts,
  markdownHeadingStart,
  savedLine,
  toolPagePath,
  toolValues,
  valueOutput,
  valueView,
} from '../src/tool-run';

/**
 * What a tool's page reads and sends (D166): its address, the values a press sends from what the form holds, the form
 * kept across a changed tool, and the words it says about bounds, failures, the answer and what is saved.
 */
const declaration: ToolDeclaration = {
  ref: 'mailing',
  version: 'v1',
  name: 'Informationsutskick',
  model: false,
  kept: false,
  fields: [
    { kind: 'text', name: 'name', label: 'Namn', required: true },
    { kind: 'long-text', name: 'lead', label: 'Ingress', required: false, help: 'Två till tre meningar.' },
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
    { kind: 'list', name: 'streets', label: 'Gator', required: false },
  ],
  files: [],
  answer: { kind: 'document', mediaTypes: ['application/pdf'] },
};

describe("a tool's address", () => {
  test('is the connector and the tool under /tools, each encoded, never one segment as a view is', () => {
    expect(toolPagePath('eneo', 'mailing')).toBe('/tools/eneo/mailing');
    expect(toolPagePath('eneo', 'flow:42.v')).toBe('/tools/eneo/flow%3A42.v');
  });
});

describe('the values a press sends', () => {
  test('leave out every empty field, and a list its empty entries', () => {
    const drafts = { ...emptyDrafts(declaration), name: 'Musikfest', streets: ['Storgatan', ' ', ''], tone: 'warm' };
    expect(toolValues(declaration, drafts)).toEqual({ name: 'Musikfest', tone: 'warm', streets: ['Storgatan'] });
  });
  test('send a number as committed, the options chosen and a date as written', () => {
    const drafts = { ...emptyDrafts(declaration), copies: 3, to: ['business'], date: '2026-09-01', lead: '  ' };
    expect(toolValues(declaration, drafts)).toEqual({ copies: 3, to: ['business'], date: '2026-09-01' });
  });
  test("are what the contract's own check reads: an empty form misses its required fields, in the form's order", () => {
    const problems = toolValueProblems(declaration, toolValues(declaration, emptyDrafts(declaration)));
    expect(problems.map(p => p.name)).toEqual(['name', 'tone']);
    expect(firstProblem(declaration, new Map(problems.map(p => [p.name, p.message])))).toBe('name');
    expect(
      firstProblem(
        declaration,
        new Map([
          ['streets', 'x'],
          ['tone', 'y'],
        ]),
      ),
    ).toBe('tone');
  });
  test('start empty, a list with one entry to type in', () => {
    expect(emptyDrafts(declaration)).toEqual({
      name: '',
      lead: '',
      date: '',
      copies: null,
      tone: '',
      to: [],
      streets: [''],
    });
  });
});

describe('a form drawn anew from a changed tool', () => {
  test('keeps a field of the same name and kind, less the options it no longer has, and empties the rest', () => {
    const next: ToolDeclaration = {
      ...declaration,
      version: 'v2',
      fields: [
        { kind: 'text', name: 'name', label: 'Namn', required: true },
        { kind: 'long-text', name: 'date', label: 'Datum i ord', required: false },
        {
          kind: 'choice',
          name: 'tone',
          label: 'Ton',
          required: true,
          options: [
            { value: 'plain', label: 'Saklig' },
            { value: 'formal', label: 'Formell' },
          ],
        },
        {
          kind: 'choices',
          name: 'to',
          label: 'Till',
          required: false,
          options: [
            { value: 'residents', label: 'Boende' },
            { value: 'press', label: 'Press' },
          ],
        },
        { kind: 'list', name: 'streets', label: 'Gator', required: false },
        { kind: 'number', name: 'pages', label: 'Sidor', required: false },
      ],
    };
    const drafts = {
      name: 'Musikfest',
      date: '2026-09-01',
      tone: 'warm',
      to: ['residents', 'business'],
      streets: ['Storgatan'],
      copies: 2,
    };
    expect(keptDrafts(next, declaration, drafts)).toEqual({
      name: 'Musikfest',
      date: '',
      tone: '',
      to: ['residents'],
      streets: ['Storgatan'],
      pages: null,
    });
  });
});

describe('the words of the page', () => {
  test("a field's line is its help, then a number's bounds or a list's length", () => {
    const [, lead, , copies, , , streets] = declaration.fields;
    expect(fieldLine(lead!)).toBe('Två till tre meningar.');
    expect(fieldLine(copies!)).toBe('Ett heltal från 1 till 10.');
    expect(fieldLine(streets!)).toBe('Högst 50 rader.');
    expect(fieldLine(declaration.fields[0]!)).toBeUndefined();
    expect(fieldLine({ kind: 'number', name: 'n', label: 'N', required: false, minimum: 0.5 })).toBe('Minst 0,5.');
    expect(fieldLine({ kind: 'number', name: 'n', label: 'N', required: false, maximum: 9, integer: true })).toBe(
      'Ett heltal, högst 9.',
    );
  });
  test('what is saved: nothing after the answer, a document erased when the page is left, a kept run in its source', () => {
    expect(savedLine(declaration, 'Eneo')).toBe(
      'Det du fyller i och dokumentet sparas inte efter att svaret har getts. Dokumentet raderas när du lämnar sidan, senast efter 15 minuter.',
    );
    expect(savedLine({ kept: false, answer: { kind: 'text' } }, 'Eneo')).toBe(
      'Det du fyller i och resultatet sparas inte efter att svaret har getts.',
    );
    expect(savedLine({ kept: true, answer: { kind: 'text' } }, 'Eneo')).toBe(
      'Det du fyller i och resultatet sparas i Eneo.',
    );
  });
  test('what the tool answers, and why a run failed by its code', () => {
    expect(answerWords({ kind: 'text' })).toBe('En text');
    expect(answerWords(declaration.answer)).toBe('Ett dokument, PDF');
    expect(
      answerWords({
        kind: 'document',
        mediaTypes: ['application/pdf', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
      }),
    ).toBe('Ett dokument, PDF eller Word');
    expect(answerWords({ kind: 'value', view: 'table', schema: {} })).toBe('En tabell');
    expect(failureWords('unavailable', 'Eneo')).toBe('Eneo svarar inte just nu. Försök igen om en stund.');
    expect(failureWords('denied', 'Eneo')).toBe('Eneo låter dig inte köra verktyget.');
  });
});

describe('a value answer', () => {
  const tool = { connector: 'eneo', ref: 'review', source: 'Eneo' };
  test('as a table: its rows under `rows`, named by the first property, labelled by their titles', () => {
    const answer = {
      kind: 'value' as const,
      view: 'table' as const,
      schema: {
        type: 'array',
        items: {
          type: 'object',
          properties: {
            point: { type: 'string', title: 'Punkt' },
            pages: { type: 'integer', title: 'Sidor' },
            ok: { type: 'boolean' },
            due: { type: 'string', format: 'date' },
          },
        },
      },
    };
    const view = valueView(answer, tool);
    expect(view.kind).toBe('table');
    expect(view).toMatchObject({ title: 'point', source: 'Eneo', external: true, chip: false });
    expect(view.kind === 'table' && view.fields).toEqual([
      { key: 'point', label: 'Punkt', format: 'text' },
      { key: 'pages', label: 'Sidor', format: 'number' },
      { key: 'ok', label: 'ok', format: 'text' },
      { key: 'due', label: 'due', format: 'date' },
    ]);
    expect(valueOutput([{ point: '§ 4', pages: 2, ok: true, due: null }])).toEqual({
      rows: [{ point: '§ 4', pages: 2, ok: 'Ja', due: null }],
    });
  });
  test('as a detail: its facts, with no heading of its own', () => {
    const view = valueView(
      { kind: 'value', view: 'detail', schema: { type: 'object', properties: { sum: { type: 'number' } } } },
      tool,
    );
    expect(view).toMatchObject({ kind: 'detail', title: '', fields: [{ key: 'sum', label: 'sum', format: 'number' }] });
    expect(valueOutput({ sum: 3, done: false })).toEqual({ sum: 3, done: 'Nej' });
  });
});

describe("a text answer's headings", () => {
  test("start right under the result's heading, whatever level the source began at", () => {
    expect(markdownHeadingStart('# Sammanfattning\n\n## Del')).toBe(3);
    expect(markdownHeadingStart('## Sammanfattning\n\n### Del')).toBe(2);
    // As far as `#` can be moved: to the first level.
    expect(markdownHeadingStart('Text\n\n#### Djupt')).toBe(1);
    expect(markdownHeadingStart('Bara text, inga rubriker.')).toBe(3);
    // A setext heading counts; a line in fenced code that looks like a heading does not.
    expect(markdownHeadingStart('Rubrik\n------\n\nText')).toBe(2);
    expect(markdownHeadingStart('```\n# inte en rubrik\n```\n\n### Rubrik')).toBe(1);
  });
});
