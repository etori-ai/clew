import { describe, expect, test } from 'bun:test';
import { toolValueProblems, type ToolDeclaration } from '@clew/contracts/tools';
import {
  answerWords,
  emptyDrafts,
  failureWords,
  fieldLine,
  firstProblem,
  documentFileName,
  entryErrorWords,
  isNewStep,
  progressCount,
  progressLine,
  progressOf,
  progressSaid,
  saying,
  type Saying,
  filesLine,
  keptDrafts,
  markdownHeadingStart,
  needsFile,
  problemsWords,
  refusalPlaces,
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
            due: { type: 'string', title: 'Senast' },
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
      { key: 'due', label: 'Senast', format: 'text' },
    ]);
    // A property with nothing to say is left out of a row, or null where the schema does not require it: drawn alike.
    expect(valueOutput([{ point: '§ 4', pages: 2, ok: true }])).toEqual({
      rows: [{ point: '§ 4', pages: 2, ok: 'Ja' }],
    });
    expect(valueOutput([{ point: '§ 5', pages: null, ok: false, due: null }])).toEqual({
      rows: [{ point: '§ 5', ok: 'Nej' }],
    });
  });
  test('as a detail: its facts, with no heading of its own', () => {
    const view = valueView(
      { kind: 'value', view: 'detail', schema: { type: 'object', properties: { sum: { type: 'number' } } } },
      tool,
    );
    expect(view).toMatchObject({ kind: 'detail', title: '', fields: [{ key: 'sum', label: 'sum', format: 'number' }] });
    expect(valueOutput({ sum: 3, done: false })).toEqual({ sum: 3, done: 'Nej' });
    expect(valueOutput({ sum: null, done: true })).toEqual({ done: 'Ja' });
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

describe("a text answer's headings in a quote or a list", () => {
  test("count as the text's own, so a `#` there never lands above the result's heading", () => {
    expect(markdownHeadingStart('### Rubrik\n\n> # Citerad')).toBe(3);
    expect(markdownHeadingStart('### Rubrik\n\n- # I en lista')).toBe(3);
    expect(markdownHeadingStart('### Rubrik\n\n1. ## Numrerad')).toBe(2);
  });
});

describe('what a press with problems says, and a field holding text it did not take', () => {
  test('the count, every time', () => {
    expect(problemsWords(1)).toBe('En uppgift behöver rättas.');
    expect(problemsWords(4)).toBe('4 uppgifter behöver rättas.');
  });
  test("a number's and a date's typed text, in the page's words", () => {
    expect(entryErrorWords('number', { kind: 'unreadable' })).toBe('Ange ett tal.');
    expect(entryErrorWords('number', { kind: 'unreadable' }, { integer: true })).toBe('Ange ett heltal.');
    expect(entryErrorWords('number', { kind: 'fractional' })).toBe('Ange ett heltal.');
    expect(entryErrorWords('date', { kind: 'nonexistent' })).toBe('Skriv ett datum som finns.');
    expect(entryErrorWords('date', { kind: 'unreadable' })).toBe('Skriv ett helt datum, till exempel 2026-11-01.');
    expect(entryErrorWords('date', { kind: 'outOfRange' })).toBe('Datumet går inte att välja.');
  });
});

describe('file slots, which this page cannot take yet', () => {
  const slot = (required: boolean) => ({
    name: 'avtal',
    label: 'Avtal',
    required,
    maxFiles: 1,
    maxBytes: 1000,
    mediaTypes: ['application/pdf'],
  });
  test('a required slot keeps the tool from running here; an optional one is said in the facts', () => {
    expect(needsFile({ files: [slot(true)] })).toBe(true);
    expect(needsFile({ files: [slot(false)] })).toBe(false);
    expect(filesLine({ files: [] }, 'Eneo')).toBeUndefined();
    expect(filesLine({ files: [slot(false)] }, 'Eneo')).toBe('En fil kan lämnas i Eneo men inte här ännu.');
    expect(filesLine({ files: [slot(true)] }, 'Eneo')).toBe(
      'Verktyget behöver en fil, som kan lämnas i Eneo men inte här ännu.',
    );
  });
  test("a refusal's fields: those of the form at the field, a slot by its label and an unknown name by itself", () => {
    const places = refusalPlaces({ fields: declaration.fields, files: [slot(false)] }, [
      { name: 'copies', message: 'Högst 5000.' },
      { name: 'avtal', message: 'Filen är för stor.' },
      { name: 'okand', message: 'Fältet finns inte i formuläret.' },
    ]);
    expect([...places.atFields]).toEqual([['copies', 'Högst 5000.']]);
    expect(places.lines).toEqual(['Avtal: Filen är för stor.', 'okand: Fältet finns inte i formuläret.']);
  });
});

describe('the name a document is saved under', () => {
  const PDF = 'application/pdf';
  const WORD = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document';
  test('carries the extension of its declared type, whatever the source named it', () => {
    expect(documentFileName('Kallelse.pdf.exe', PDF)).toBe('Kallelse.pdf');
    expect(documentFileName('x.html', PDF)).toBe('x.pdf');
    expect(documentFileName('Rapport.PDF', PDF)).toBe('Rapport.pdf');
    expect(documentFileName('Protokoll', WORD)).toBe('Protokoll.docx');
    expect(documentFileName('Protokoll.pdf', WORD)).toBe('Protokoll.docx');
    expect(documentFileName('Rapport 2026.12', PDF)).toBe('Rapport 2026.12.pdf');
  });
  test('holds no character that turns the text around or is not seen, and no path', () => {
    expect(documentFileName('Kallelse\u202Efdp.exe', PDF)).toBe('Kallelsefdp.pdf');
    expect(documentFileName('a\u0000b\u200Bc\u2066d.pdf', PDF)).toBe('abcd.pdf');
    expect(documentFileName('../../etc/passwd', PDF)).toBe('-..-etc-passwd.pdf');
    expect(documentFileName('C:\\Temp\\brev.pdf', PDF)).toBe('C--Temp-brev.pdf');
    expect(documentFileName('.dold.pdf', PDF)).toBe('dold.pdf');
    expect(documentFileName('   ', PDF)).toBe('dokument.pdf');
    expect(documentFileName('\u202E', PDF)).toBe('dokument.pdf');
  });
  test('is bounded by code points, before its extension', () => {
    const long = '🙂'.repeat(300);
    const name = documentFileName(long, PDF);
    expect(Array.from(name.slice(0, -4))).toHaveLength(120);
    expect(name.endsWith('.pdf')).toBe(true);
  });
});

describe('how far a running run has come (D166, amended 2026-12-03)', () => {
  test('is read from an answer only within the profile’s bounds, its name as plain text held to 120 code points', () => {
    expect(progressOf({ state: 'running' })).toBeUndefined();
    expect(progressOf({ progress: { done: 1, of: 3, label: '  Läser texten ' } })).toEqual({
      done: 1,
      of: 3,
      label: 'Läser texten',
    });
    expect(progressOf({ progress: { done: 0, of: 3, label: '' } })).toEqual({ done: 0, of: 3 });
    for (const progress of [
      { done: 4, of: 3 },
      { done: -1, of: 3 },
      { done: 0, of: 0 },
      { done: 0, of: 51 },
      { done: 1.5, of: 3 },
      { done: '1', of: 3 },
    ])
      expect(progressOf({ progress })).toBeUndefined();
    expect(Array.from(progressOf({ progress: { done: 0, of: 1, label: '🙂'.repeat(200) } })!.label!)).toHaveLength(120);
  });
  test('is said in words a person reads, never as a percentage', () => {
    expect(progressCount({ done: 0, of: 3 })).toBe('Väntar på att starta');
    expect(progressCount({ done: 0, of: 3, label: 'Läser texten' })).toBe('Steg 1 av 3');
    expect(progressCount({ done: 1, of: 3 })).toBe('Steg 2 av 3');
    expect(progressCount({ done: 3, of: 3 })).toBe('3 av 3 steg klara');
    expect(progressLine({ done: 1, of: 3, label: 'Sammanfattar' })).toBe('Sammanfattar\u00a0· Steg 2 av 3');
    expect(progressLine({ done: 0, of: 3 })).toBe('Väntar på att starta');
    expect(progressSaid({ done: 1, of: 3, label: 'Sammanfattar' })).toBe('Steg 2 av 3: Sammanfattar.');
    expect(progressSaid({ done: 2, of: 3 })).toBe('Steg 3 av 3.');
  });
  test('a new step is more done, or a new name with as many done; never the first, a step back or a count alone', () => {
    const waiting = { done: 0, of: 3 };
    expect(isNewStep(null, waiting)).toBe(false);
    expect(isNewStep(waiting, waiting)).toBe(false);
    expect(isNewStep(waiting, { done: 0, of: 3, label: 'Läser' })).toBe(true);
    expect(isNewStep({ done: 0, of: 3, label: 'Läser' }, { done: 0, of: 3, label: 'Läser' })).toBe(false);
    expect(isNewStep({ done: 0, of: 3, label: 'Läser' }, { done: 1, of: 3, label: 'Läser' })).toBe(true);
    expect(isNewStep({ done: 2, of: 3, label: 'Skriver' }, { done: 1, of: 3, label: 'Sammanfattar' })).toBe(false);
    expect(isNewStep({ done: 1, of: 3 }, { done: 1, of: 4 })).toBe(false);
    expect(isNewStep({ done: 1, of: 3, label: 'A' }, { done: 1, of: 3 })).toBe(false);
  });
  test('a new step is said at once, then not again for a while: the latest change waits and wins', () => {
    let state: Saying = { quiet: false, waiting: null };
    const step = (event: Parameters<typeof saying>[1]) => {
      const next = saying(state, event);
      state = next.state;
      return next.say;
    };
    expect(step({ kind: 'change', text: 'Steg 1 av 3: A.' })).toBe('Steg 1 av 3: A.');
    expect(step({ kind: 'change', text: 'Steg 2 av 3: B.' })).toBeNull();
    expect(step({ kind: 'change', text: 'Steg 3 av 3: C.' })).toBeNull();
    // The quiet time is over: the latest is said, and the quiet time starts again.
    expect(step({ kind: 'quiet-over' })).toBe('Steg 3 av 3: C.');
    expect(state).toEqual({ quiet: true, waiting: null });
    // Over again with nothing waiting: the next change is said at once.
    expect(step({ kind: 'quiet-over' })).toBeNull();
    expect(state).toEqual({ quiet: false, waiting: null });
    expect(step({ kind: 'change', text: 'Steg 3 av 3.' })).toBe('Steg 3 av 3.');
  });
});
