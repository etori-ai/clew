import { describe, expect, test } from 'bun:test';
import { checkContract } from '../../packages/contracts/src/index';
import {
  SourceToolsOutputSchema,
  TOOL_FIELDS_MAX,
  TOOL_FILE_BYTES_MAX,
  TOOL_LIST_ENTRIES_MAX,
  TOOL_LONG_TEXT_MAX,
  TOOL_OPTIONS_MAX,
  TOOL_SLOTS_MAX,
  TOOL_TEXT_MAX,
  TOOLS_LISTED_MAX,
  TOOL_REFUSAL_FIELDS_MAX,
  TOOL_VALUE_ROWS_MAX,
  TOOL_VALUE_TEXT_MAX,
  ToolFileAnswerSchema,
  ToolFileClaimSchema,
  ToolRefusalSchema,
  ToolResultSchema,
  ToolRunAnswerSchema,
  ToolRunStartSchema,
  ToolRunStateSchema,
  isToolDate,
  toolDeclarationProblems,
  toolFileFitProblem,
  toolFilesProblems,
  toolResultProblem,
  toolSizeWords,
  TOOL_PROGRESS_LABEL_MAX,
  TOOL_PROGRESS_STEPS_MAX,
  ToolProgressSchema,
  toolProgressProblem,
  toolRunAnswerProblem,
  toolValueProblem,
  toolValueProblems,
  toolValueShape,
  type ToolDeclaration,
  type ToolField,
} from '../../packages/contracts/src/tools';

/**
 * The tools profile's contract (D166 items 2 to 5, 7 and 8): the shapes both sides read and the checks the server and
 * the browser run alike, the person's answers against the form and a declaration against the profile's bounds.
 */
const options = [
  { value: 'a', label: 'Alternativ A' },
  { value: 'b', label: 'Alternativ B' },
];
const fields: ToolField[] = [
  { kind: 'text', name: 'rubrik', label: 'Rubrik', required: true },
  { kind: 'long-text', name: 'text', label: 'Text', help: 'Skriv brödtexten.', required: false },
  { kind: 'date', name: 'datum', label: 'Datum', required: false },
  { kind: 'number', name: 'antal', label: 'Antal', required: false, minimum: 1, maximum: 10, integer: true },
  { kind: 'choice', name: 'mall', label: 'Mall', required: true, options },
  { kind: 'choices', name: 'kanaler', label: 'Kanaler', required: false, options },
  { kind: 'list', name: 'mottagare', label: 'Mottagare', required: false },
];
const declaration: ToolDeclaration = {
  ref: 'mailing',
  version: '3',
  name: 'Utskick',
  description: 'Gör ett utskick från en mall.',
  model: false,
  kept: false,
  fields,
  files: [
    {
      name: 'bilaga',
      label: 'Bilaga',
      required: false,
      maxFiles: 2,
      maxBytes: 1024 * 1024,
      mediaTypes: ['application/pdf'],
    },
  ],
  answer: { kind: 'document', mediaTypes: ['application/pdf'] },
};
const valueDeclaration = (view: 'detail' | 'table', schema: Record<string, unknown>): ToolDeclaration => ({
  ...declaration,
  answer: { kind: 'value', view, schema },
});
const finding = { type: 'object', properties: { rubrik: { type: 'string' }, poäng: { type: 'number' } } };
const findingAscii = {
  type: 'object',
  properties: { rubrik: { type: 'string' }, score: { type: 'number' } },
};

describe('the answers against the form (toolValueProblems)', () => {
  test('answers that fit give no problem, and an optional field may be left out', () => {
    expect(toolValueProblems(declaration, { rubrik: 'Hej', mall: 'a' })).toEqual([]);
    expect(
      toolValueProblems(declaration, {
        rubrik: 'Hej',
        text: 'x'.repeat(TOOL_LONG_TEXT_MAX),
        datum: '2028-02-29',
        antal: 10,
        mall: 'b',
        kanaler: ['a', 'b'],
        mottagare: ['anna', 'erik'],
      }),
    ).toEqual([]);
  });
  test('a required field left out or blank, in the form’s order, then a name the form does not have', () => {
    expect(toolValueProblems(declaration, { rubrik: '   ', okänt: 'x' })).toEqual([
      { name: 'rubrik', message: 'Fyll i fältet.' },
      { name: 'mall', message: 'Välj ett av alternativen.' },
      { name: 'okänt', message: 'Fältet finns inte i formuläret.' },
    ]);
    // Names the form does not have are one problem, at the first of them, however many there are.
    expect(toolValueProblems(declaration, { rubrik: 'Hej', mall: 'a', x: 1, y: 2, z: 3 })).toEqual([
      { name: 'x', message: 'Formuläret har inte alla fält som svaret anger.' },
    ]);
    // Anything but an object counts as no answers.
    expect(toolValueProblems(declaration, null).map(p => p.name)).toEqual(['rubrik', 'mall']);
    expect(toolValueProblems(declaration, ['x']).map(p => p.name)).toEqual(['rubrik', 'mall']);
  });
  test('each kind is held to its own form and bounds, in Swedish', () => {
    const base = { rubrik: 'Hej', mall: 'a' };
    const one = (values: Record<string, unknown>) => toolValueProblems(declaration, { ...base, ...values });
    expect(one({ rubrik: 'x'.repeat(TOOL_TEXT_MAX + 1) })).toEqual([{ name: 'rubrik', message: 'Högst 4000 tecken.' }]);
    expect(one({ rubrik: 7 })).toEqual([{ name: 'rubrik', message: 'Svaret har fel form.' }]);
    expect(one({ text: 'x'.repeat(TOOL_LONG_TEXT_MAX + 1) })[0]!.message).toBe('Högst 20000 tecken.');
    expect(one({ datum: '2027-02-29' })).toEqual([{ name: 'datum', message: 'Ange ett datum som ÅÅÅÅ-MM-DD.' }]);
    expect(one({ datum: '2027-2-1' })[0]!.name).toBe('datum');
    expect(one({ antal: '3' })).toEqual([{ name: 'antal', message: 'Ange ett tal.' }]);
    expect(one({ antal: 2.5 })).toEqual([{ name: 'antal', message: 'Ange ett heltal.' }]);
    expect(one({ antal: 0 })).toEqual([{ name: 'antal', message: 'Minst 1.' }]);
    expect(one({ antal: 11 })).toEqual([{ name: 'antal', message: 'Högst 10.' }]);
    expect(one({ antal: Number.NaN })[0]!.message).toBe('Ange ett tal.');
    expect(one({ mall: 'c' })).toEqual([{ name: 'mall', message: 'Välj ett av alternativen.' }]);
    expect(one({ kanaler: ['a', 'c'] })).toEqual([{ name: 'kanaler', message: 'Välj bland alternativen.' }]);
    expect(one({ kanaler: ['a', 'a'] })).toEqual([
      { name: 'kanaler', message: 'Samma alternativ är valt två gånger.' },
    ]);
    expect(one({ kanaler: 'a' })[0]!.message).toBe('Svaret har fel form.');
    expect(one({ mottagare: Array(TOOL_LIST_ENTRIES_MAX + 1).fill('x') })[0]!.message).toBe('Högst 50 rader.');
    expect(one({ mottagare: ['x'.repeat(401)] })[0]!.message).toBe('En rad får ha högst 400 tecken.');
  });
  test('a required list or set of choices needs one entry that says something', () => {
    const required = {
      fields: [
        { kind: 'list', name: 'rader', label: 'Rader', required: true },
        { kind: 'choices', name: 'val', label: 'Val', required: true, options },
      ] as ToolField[],
    };
    expect(toolValueProblems(required, { rader: [' '], val: [] })).toEqual([
      { name: 'rader', message: 'Fyll i minst en rad.' },
      { name: 'val', message: 'Välj minst ett alternativ.' },
    ]);
  });
  test('a date is one of the calendar', () => {
    expect(['2028-02-29', '2000-02-29', '2026-12-31'].map(isToolDate)).toEqual([true, true, true]);
    expect(['1900-02-29', '2026-13-01', '2026-04-31', '2026-00-10', '26-01-01'].map(isToolDate)).toEqual([
      false,
      false,
      false,
      false,
      false,
    ]);
  });
});

describe('a refusal stays within its bound (TOOL_REFUSAL_FIELDS_MAX)', () => {
  test('the largest form, every field missing and every name unknown, among values and files, gives no more', () => {
    const many: ToolDeclaration = {
      ...declaration,
      fields: Array.from({ length: TOOL_FIELDS_MAX }, (_, i) => ({
        kind: 'text' as const,
        name: `f${i}`,
        label: `Fält ${i}`,
        required: true,
      })),
      files: Array.from({ length: TOOL_SLOTS_MAX }, (_, i) => ({
        ...declaration.files[0]!,
        name: `s${i}`,
        required: true,
      })),
    };
    const strangers = (prefix: string) =>
      Object.fromEntries(Array.from({ length: 30 }, (_, i) => [`${prefix}${i}`, ['r']]));
    const problems = [...toolValueProblems(many, strangers('x')), ...toolFilesProblems(many, strangers('y'))];
    expect(problems.length).toBe(TOOL_FIELDS_MAX + 1 + TOOL_SLOTS_MAX + 1);
    expect(problems.length).toBeLessThanOrEqual(TOOL_REFUSAL_FIELDS_MAX);
    expect(checkContract(ToolRefusalSchema, { error: { code: 'invalid', message: 'Fel.', fields: problems } })).toBe(
      true,
    );
  });
});

describe('the files against the slots', () => {
  test('a required slot, too many files, the same file twice and a slot the form does not have', () => {
    const slots = {
      files: [
        { ...declaration.files[0]!, required: true },
        { ...declaration.files[0]!, name: 'extra', required: false, maxFiles: 1 },
      ],
    };
    expect(toolFilesProblems(slots, { bilaga: ['f1'] })).toEqual([]);
    expect(toolFilesProblems(slots, {})).toEqual([{ name: 'bilaga', message: 'Lägg till en fil.' }]);
    expect(toolFilesProblems(slots, { bilaga: [] })).toEqual([{ name: 'bilaga', message: 'Lägg till en fil.' }]);
    expect(toolFilesProblems(slots, { bilaga: ['f1', 'f1'], extra: ['f2', 'f3'], annat: ['f4'] })).toEqual([
      { name: 'bilaga', message: 'Samma fil är bifogad två gånger.' },
      { name: 'extra', message: 'Högst en fil.' },
      { name: 'annat', message: 'Fältet finns inte i formuläret.' },
    ]);
    expect(toolFilesProblems(slots, { bilaga: ['f1'], annat: ['f4'], mer: ['f5'] })).toEqual([
      { name: 'annat', message: 'Formuläret har inte alla fält som svaret anger.' },
    ]);
  });
  test('one file against its slot: empty, too large, of a type it does not take, or a name that cannot be sent', () => {
    const slot = declaration.files[0]!;
    const file = { name: 'brev.pdf', mediaType: 'application/pdf', size: 1000 };
    expect(toolFileFitProblem(slot, file)).toBeUndefined();
    expect(toolFileFitProblem(slot, { ...file, mediaType: 'Application/PDF' })).toBeUndefined();
    expect(toolFileFitProblem(slot, { ...file, size: 0 })).toBe('Filen är tom.');
    expect(toolFileFitProblem(slot, { ...file, size: 1024 * 1024 + 1 })).toBe(
      'Filen är för stor. Den får vara högst 1 MB.',
    );
    expect(
      toolFileFitProblem({ ...slot, maxBytes: TOOL_FILE_BYTES_MAX }, { ...file, size: TOOL_FILE_BYTES_MAX + 1 }),
    ).toBe('Filen är för stor. Den får vara högst 25 MB.');
    expect(toolFileFitProblem(slot, { ...file, mediaType: 'image/png' })).toBe('Filtypen tas inte emot här.');
    expect(toolFileFitProblem(slot, { ...file, name: '../brev.pdf' })).toBe('Filnamnet går inte att använda.');
    expect(toolFileFitProblem(slot, { ...file, name: 'brev\n.pdf' })).toBe('Filnamnet går inte att använda.');
    expect([toolSizeWords(1536), toolSizeWords(1024 * 1024 * 1.5), toolSizeWords(12)]).toEqual([
      '1,5 kB',
      '1,5 MB',
      '12 byte',
    ]);
  });
});

describe('a declaration against the profile (toolDeclarationProblems)', () => {
  test('one inside the bounds is taken, of every kind of field and answer', () => {
    expect(toolDeclarationProblems(declaration)).toEqual([]);
    expect(toolDeclarationProblems({ ...declaration, answer: { kind: 'text' } })).toEqual([]);
    expect(toolDeclarationProblems(valueDeclaration('detail', findingAscii))).toEqual([]);
    expect(toolDeclarationProblems(valueDeclaration('table', { type: 'array', items: findingAscii }))).toEqual([]);
  });
  test("a bound gone over is a problem of the profile's schema", () => {
    const text = fields[0]!;
    const over = (change: Partial<ToolDeclaration>) => toolDeclarationProblems({ ...declaration, ...change });
    expect(
      over({ fields: Array.from({ length: TOOL_FIELDS_MAX + 1 }, (_, i) => ({ ...text, name: `f${i}` })) }),
    ).not.toEqual([]);
    expect(
      over({
        files: Array.from({ length: TOOL_SLOTS_MAX + 1 }, (_, i) => ({ ...declaration.files[0]!, name: `s${i}` })),
      }),
    ).not.toEqual([]);
    expect(over({ files: [{ ...declaration.files[0]!, maxFiles: 11 }] })).not.toEqual([]);
    expect(over({ files: [{ ...declaration.files[0]!, maxBytes: TOOL_FILE_BYTES_MAX + 1 }] })).not.toEqual([]);
    const many = Array.from({ length: TOOL_OPTIONS_MAX + 1 }, (_, i) => ({ value: `v${i}`, label: `V ${i}` }));
    expect(over({ fields: [{ kind: 'choice', name: 'c', label: 'C', required: true, options: many }] })).not.toEqual(
      [],
    );
    expect(
      over({ fields: [{ kind: 'choice', name: 'c', label: 'C', required: true, options: [options[0]!] }] }),
    ).not.toEqual([]);
    expect(over({ fields: [{ ...text, kind: 'rich-text' } as unknown as ToolField] })).not.toEqual([]);
    expect(over({ answer: { kind: 'document', mediaTypes: ['image/png'] } as never })).not.toEqual([]);
    expect(over({ answer: { kind: 'value', view: 'list', schema: findingAscii } as never })).not.toEqual([]);
    expect(over({ name: 'x'.repeat(121) })).not.toEqual([]);
    expect(toolDeclarationProblems({ ...declaration, extra: true })).toEqual(['/extra: Unexpected property']);
  });
  test('it is consistent: names once, options once, bounds that admit a number, a value schema that fits its view', () => {
    const text = fields[0]!;
    const problems = (change: Partial<ToolDeclaration>) => toolDeclarationProblems({ ...declaration, ...change });
    expect(problems({ fields: [text, { ...text, kind: 'long-text' }] })).toEqual([
      '/fields/1/name: a name is declared twice among fields and slots',
    ]);
    expect(problems({ fields: [{ ...text, name: 'bilaga' }] })).toEqual([
      '/files/0/name: a name is declared twice among fields and slots',
    ]);
    expect(
      problems({
        fields: [{ kind: 'choices', name: 'c', label: 'C', required: true, options: [options[0]!, options[0]!] }],
      }),
    ).toEqual(['/fields/0/options: an option value is declared twice']);
    expect(
      problems({ fields: [{ kind: 'number', name: 'n', label: 'N', required: true, minimum: 5, maximum: 1 }] }),
    ).toEqual(['/fields/0: minimum is above maximum']);
    expect(
      problems({
        fields: [{ kind: 'number', name: 'n', label: 'N', required: true, minimum: 1.2, maximum: 1.8, integer: true }],
      }),
    ).toEqual(['/fields/0: no whole number lies between minimum and maximum']);
    expect(toolDeclarationProblems(valueDeclaration('detail', { type: 'array', items: findingAscii }))).toEqual([
      '/answer/schema: a value is an object; declare type "object"',
    ]);
    expect(toolDeclarationProblems(valueDeclaration('detail', { ...findingAscii, items: {} }))).toEqual([
      '/answer/schema: takes only the keywords type, properties, required, title, description',
    ]);
    expect(toolDeclarationProblems(valueDeclaration('table', findingAscii))).toEqual([
      '/answer/schema: a table is a list of objects; declare type "array"',
    ]);
    expect(
      toolDeclarationProblems(valueDeclaration('detail', { type: 'object', properties: { a: { type: 'object' } } }))[0],
    ).toMatch(/each property is a plain value/);
    // A property name is a key a row can carry: finding's "poäng" is not.
    expect(toolDeclarationProblems(valueDeclaration('detail', finding))[0]).toMatch(/a property name is/);
  });
});

describe('the wire shapes', () => {
  test('a listing holds at most 100 tools, each saying whose it is, whether a model runs and whether it is kept', () => {
    const tool = { ref: 'mailing', name: 'Utskick', personal: false, model: false, kept: false };
    expect(checkContract(SourceToolsOutputSchema, { tools: [tool] })).toBe(true);
    expect(checkContract(SourceToolsOutputSchema, { tools: Array(TOOLS_LISTED_MAX + 1).fill(tool) })).toBe(false);
    expect(checkContract(SourceToolsOutputSchema, { tools: [{ ...tool, kept: undefined }] })).toBe(false);
  });
  test('a start sends typed values by field name, and files by slot', () => {
    const start = { tool: 'mailing', version: '3', values: { rubrik: 'Hej', antal: 3, kanaler: ['a'] } };
    expect(checkContract(ToolRunStartSchema, start)).toBe(true);
    expect(checkContract(ToolRunStartSchema, { ...start, files: { bilaga: ['f1'] } })).toBe(true);
    expect(checkContract(ToolRunStartSchema, { ...start, values: { rubrik: true } })).toBe(false);
    expect(checkContract(ToolRunStartSchema, { ...start, values: { _x: 'a' } })).toBe(false);
    expect(checkContract(ToolRunStartSchema, { ...start, values: JSON.parse('{"__proto__": "a"}') })).toBe(false);
    expect(checkContract(ToolRunStartSchema, { ...start, files: { bilaga: [] } })).toBe(false);
  });
  test('a run is running, done with its result, or failed with one of four codes; the state likewise', () => {
    expect(checkContract(ToolRunAnswerSchema, { run: 'r1', state: 'running' })).toBe(true);
    expect(checkContract(ToolRunAnswerSchema, { run: 'r1', state: 'done', result: { text: '# Klart' } })).toBe(true);
    expect(checkContract(ToolRunAnswerSchema, { run: 'r1', state: 'done' })).toBe(false);
    expect(checkContract(ToolRunAnswerSchema, { run: 'r1', state: 'failed', code: 'unavailable' })).toBe(true);
    expect(checkContract(ToolRunAnswerSchema, { run: 'r1', state: 'failed', code: 'not-found' })).toBe(false);
    expect(checkContract(ToolRunStateSchema, { state: 'done' })).toBe(true);
    expect(checkContract(ToolRunStateSchema, { state: 'failed' })).toBe(false);
    expect(checkContract(ToolRunStateSchema, { state: 'running', code: 'unknown' })).toBe(false);
  });
  test('a result is text, a plain value, or a document bundle; nothing nested in a value', () => {
    expect(checkContract(ToolResultSchema, { text: 'Klart' })).toBe(true);
    expect(checkContract(ToolResultSchema, { value: { rubrik: 'A', score: 3, ok: true, x: null } })).toBe(true);
    expect(checkContract(ToolResultSchema, { value: [{ rubrik: 'A' }, { rubrik: 'B' }] })).toBe(true);
    expect(checkContract(ToolResultSchema, { value: { rubrik: { nested: 1 } } })).toBe(false);
    expect(checkContract(ToolResultSchema, { text: 'a', value: {} })).toBe(false);
  });
  test('a file is named in the claim, answered with its size and digest, and a refusal may name fields', () => {
    expect(
      checkContract(ToolFileClaimSchema, {
        tool: 'mailing',
        slot: 'bilaga',
        name: 'brev.pdf',
        mediaType: 'application/pdf',
      }),
    ).toBe(true);
    expect(
      checkContract(ToolFileClaimSchema, {
        tool: 'mailing',
        slot: 'bilaga',
        name: 'a/b',
        mediaType: 'application/pdf',
      }),
    ).toBe(false);
    expect(checkContract(ToolFileAnswerSchema, { file: { ref: 'f1', size: 3, sha256: 'a'.repeat(64) } })).toBe(true);
    expect(checkContract(ToolFileAnswerSchema, { file: { ref: 'f1', size: 0, sha256: 'a'.repeat(64) } })).toBe(false);
    expect(
      checkContract(ToolRefusalSchema, {
        error: { code: 'invalid', message: 'Formuläret har fel.', fields: [{ name: 'rubrik', message: 'För lång.' }] },
      }),
    ).toBe(true);
    expect(checkContract(ToolRefusalSchema, { error: { code: 'invalid', message: 'Ny version.' } })).toBe(true);
  });
});

describe('a result against its declaration (toolResultProblem)', () => {
  const bundle = (ref: string, mediaType = 'application/pdf') => ({
    ref,
    revision: '1',
    title: 'Utskick',
    documents: [
      {
        id: 'd1',
        revision: '1',
        title: 'Brev',
        filename: 'brev.pdf',
        mediaType,
        size: 3,
        sha256: 'a'.repeat(64),
        required: true,
      },
    ],
  });
  test('what is declared is what is answered, and a document bundle names the run', () => {
    expect(toolResultProblem(declaration, bundle('r1') as never, 'r1')).toBeUndefined();
    expect(toolResultProblem(declaration, bundle('r2') as never, 'r1')).toBe(
      "a run's DocumentBundle has the run as its ref",
    );
    expect(
      toolResultProblem(
        declaration,
        bundle('r1', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') as never,
      ),
    ).toBe('a document is of a media type the declaration does not answer');
    expect(toolResultProblem(declaration, { text: 'x' })).toBe('the declaration answers documents, a DocumentBundle');
    expect(toolResultProblem({ answer: { kind: 'text' } }, { text: 'x' })).toBeUndefined();
    expect(toolResultProblem({ answer: { kind: 'text' } }, { value: {} })).toBe('the declaration answers text');
  });
  test('a value is one object for a detail, a list for a table, naming only declared properties', () => {
    const detail = valueDeclaration('detail', findingAscii);
    const table = valueDeclaration('table', { type: 'array', items: findingAscii });
    expect(toolResultProblem(detail, { value: { rubrik: 'A', score: 2 } })).toBeUndefined();
    expect(toolResultProblem(detail, { value: [{ rubrik: 'A' }] })).toBe('a detail answers one object');
    expect(toolResultProblem(table, { value: [{ rubrik: 'A' }, { score: null }] })).toBeUndefined();
    expect(toolResultProblem(table, { value: { rubrik: 'A' } })).toBe('a table answers a list of objects');
    expect(toolResultProblem(detail, { value: { annat: 'A' } })).toBe(
      'a value names a property its schema does not declare',
    );
    expect(toolResultProblem(detail, { text: 'A' })).toBe('the declaration answers a value');
  });
});

describe("a value answer's schema is a closed allowlist, and its value is walked, never compiled (D166 item 5)", () => {
  const detail = (property: Record<string, unknown>, extra: Record<string, unknown> = {}) =>
    toolDeclarationProblems(valueDeclaration('detail', { type: 'object', properties: { a: property }, ...extra }));
  test("the reviewer's expression is refused at the declaration, before any value is read", () => {
    expect(detail({ type: 'string', pattern: '^(a|a)*$' })).toEqual([
      '/answer/schema.properties.*: takes only the keywords type, title, description',
    ]);
  });
  test('every keyword outside the allowlist is refused, at every level', () => {
    for (const keyword of [{ format: 'date' }, { enum: ['x'] }, { $ref: '#/x' }, { minLength: 1 }, { const: 'x' }])
      expect(detail({ type: 'string', ...keyword })).not.toEqual([]);
    for (const keyword of [
      { patternProperties: { '^x': { type: 'string' } } },
      { propertyNames: { pattern: '^(a|a)*$' } },
      { allOf: [{ type: 'object' }] },
      { if: { type: 'object' }, then: {} },
      { additionalProperties: false },
      { $ref: '#' },
      { $defs: {} },
    ])
      expect(detail({ type: 'string' }, keyword)).not.toEqual([]);
    const table = (extra: Record<string, unknown>) =>
      toolDeclarationProblems(valueDeclaration('table', { type: 'array', items: findingAscii, ...extra }));
    expect(table({ maxItems: 20, title: 'Fynd', description: 'Vad granskningen fann.' })).toEqual([]);
    for (const keyword of [
      { uniqueItems: true },
      { minItems: 1 },
      { prefixItems: [] },
      { contains: {} },
      { maxItems: 501 },
    ])
      expect(table(keyword)).not.toEqual([]);
    // No nesting beyond the two views, no null as a type, one type per property.
    expect(detail({ type: 'object' })).not.toEqual([]);
    expect(detail({ type: 'array' })).not.toEqual([]);
    expect(detail({ type: 'null' })).not.toEqual([]);
    expect(detail({ type: ['string', 'null'] })).not.toEqual([]);
    expect(detail({ type: 'integer', title: 'Antal' }, { required: ['a'] })).toEqual([]);
    expect(detail({ type: 'string' }, { required: ['b'] })).toEqual([
      '/answer/schema.required: a list of declared properties, each once',
    ]);
  });
  test('a value follows its shape: each property declared, of its type, the required there, null only where it may be', () => {
    const shape = toolValueShape('table', {
      type: 'array',
      maxItems: 2,
      items: {
        type: 'object',
        properties: {
          name: { type: 'string' },
          count: { type: 'integer' },
          ok: { type: 'boolean' },
          share: { type: 'number' },
        },
        required: ['name'],
      },
    });
    if (typeof shape === 'string') throw new Error(shape);
    expect(
      toolValueProblem('table', shape, [
        { name: 'A', count: 2, ok: true, share: 0.5 },
        { name: 'B', count: null },
      ]),
    ).toBeUndefined();
    expect(toolValueProblem('table', shape, [{ name: 'A' }, { name: 'B' }, { name: 'C' }])).toBe(
      'a table answers more rows than its schema allows',
    );
    expect(toolValueProblem('table', shape, [{ count: 1 }])).toBe('a value lacks a property its schema requires');
    expect(toolValueProblem('table', shape, [{ name: null }])).toBe('a value is not of the type its schema declares');
    expect(toolValueProblem('table', shape, [{ name: 'A', count: 1.5 }])).toBe(
      'a value is not of the type its schema declares',
    );
    expect(toolValueProblem('table', shape, [{ name: 'A', ok: 'yes' }])).toBe(
      'a value is not of the type its schema declares',
    );
    expect(toolValueProblem('table', shape, [{ name: 'A', other: 1 }])).toBe(
      'a value names a property its schema does not declare',
    );
    expect(toolValueProblem('table', shape, { name: 'A' })).toBe('a table answers a list of objects');
  });
  test('a hostile value against a legal schema is checked in time linear in its size', () => {
    // The largest value the profile lets through: 500 rows of 50 properties, each a string at the bound.
    const properties = Object.fromEntries(Array.from({ length: 50 }, (_, i) => [`p${i}`, { type: 'string' }]));
    const shape = toolValueShape('table', { type: 'array', items: { type: 'object', properties } });
    if (typeof shape === 'string') throw new Error(shape);
    const cell = 'a'.repeat(TOOL_VALUE_TEXT_MAX - 1) + 'b';
    const row = Object.fromEntries(Object.keys(properties).map(k => [k, cell]));
    const value = Array.from({ length: TOOL_VALUE_ROWS_MAX }, () => row);
    const started = performance.now();
    expect(toolValueProblem('table', shape, value)).toBeUndefined();
    const whole = performance.now() - started;
    // The reviewer's 25 characters took 623 ms through a compiled pattern; here 500 MB of cells take a walk.
    expect(whole).toBeLessThan(500);
    const half = toolValueProblem('table', shape, value.slice(0, TOOL_VALUE_ROWS_MAX / 2));
    expect(half).toBeUndefined();
  });
});

describe('how far a running run has come (D166, amended 2026-12-03)', () => {
  const progress = (value: unknown) => checkContract(ToolProgressSchema, value);
  test("done of of steps, with an optional label of the step: the author's plain words, trimmed", () => {
    expect(progress({ done: 0, of: 3 })).toBe(true);
    expect(progress({ done: 2, of: 3, label: 'Skriver sammanfattningen' })).toBe(true);
    expect(progress({ done: 0, of: 1, label: 'x'.repeat(TOOL_PROGRESS_LABEL_MAX) })).toBe(true);
    expect(
      progress({ done: TOOL_PROGRESS_STEPS_MAX, of: TOOL_PROGRESS_STEPS_MAX, label: 'Väljer det viktigaste' }),
    ).toBe(true);
    for (const bad of [
      { done: 0, of: 0 },
      { done: 0, of: TOOL_PROGRESS_STEPS_MAX + 1 },
      { done: -1, of: 3 },
      { done: 1.5, of: 3 },
      { done: 0, of: 3, extra: true },
    ])
      expect(progress(bad)).toBe(false);
  });
  test('a hostile label is refused: control or invisible characters, a turned direction, too long, empty, untrimmed', () => {
    for (const label of [
      '',
      ' ',
      'x'.repeat(TOOL_PROGRESS_LABEL_MAX + 1),
      ' Läser texten',
      'Läser texten ',
      'Läser\ntexten',
      'Läser\u0007texten',
      'Läser\u0000',
      'Läser\u0085texten',
      'Läser\u200btexten',
      '\u202eLäser texten',
      'Läser\u2066texten',
      '\ufeffLäser',
    ])
      expect({ label, ok: progress({ done: 0, of: 3, label }) }).toEqual({ label, ok: false });
  });
  test('more steps done than there are is the one rule a schema cannot say', () => {
    expect(toolProgressProblem({ done: 3, of: 3 })).toBeUndefined();
    expect(toolProgressProblem({ done: 4, of: 3 })).toBe('a progress says more steps are done than it has');
  });
  test('a progress belongs beside running only, on a start and on a state alike; none at all changes nothing', () => {
    expect(toolRunAnswerProblem('state', { state: 'running' })).toBeUndefined();
    expect(
      toolRunAnswerProblem('state', { state: 'running', progress: { done: 1, of: 3, label: 'Steg 2' } }),
    ).toBeUndefined();
    expect(
      toolRunAnswerProblem('start', { run: 'r1', state: 'running', progress: { done: 0, of: 3 } }),
    ).toBeUndefined();
    expect(toolRunAnswerProblem('state', { state: 'done', progress: { done: 3, of: 3 } })).toBe(
      'progress only while the run is running',
    );
    expect(toolRunAnswerProblem('state', { state: 'failed', code: 'unknown', progress: { done: 1, of: 3 } })).toBe(
      'progress only while the run is running',
    );
    expect(
      toolRunAnswerProblem('start', { run: 'r1', state: 'done', result: { text: 'x' }, progress: { done: 3, of: 3 } }),
    ).toBe('progress only while the run is running');
    expect(toolRunAnswerProblem('state', { state: 'running', progress: { done: 0, of: 3, label: '' } })).toBe(
      "a progress is out of the profile's shape",
    );
    expect(toolRunAnswerProblem('state', { state: 'running', progress: { done: 5, of: 3 } })).toBe(
      'a progress says more steps are done than it has',
    );
    expect(toolRunAnswerProblem('start', { state: 'running' })).toBe('the answer is not a ToolRunAnswer');
    expect(toolRunAnswerProblem('state', { state: 'paused' })).toBe('the answer is not a ToolRunState');
  });
});
