import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { checkContract, DocumentBundleSchema, type DocumentBundle } from '../../packages/contracts/src/index';
import {
  SourceToolsOutputSchema,
  ToolRefusalSchema,
  ToolRunAnswerSchema,
  ToolRunStateSchema,
  toolDeclarationProblems,
  toolResultProblem,
  toolRunAnswerProblem,
  toolValueProblems,
  type ToolDeclaration,
  type ToolResult,
} from '../../packages/contracts/src/tools';
import { type Actor } from '../../packages/connectors/src/index';
import { manifestProblems } from '../../packages/connectors/src/remote';
import { schemaCompiler } from '../../packages/connectors/src/validation';
import { createConnector, manifest as communicationManifest } from '../../connectors/communication/connector.mjs';
import { memoryState } from '../../connectors/communication/state.mjs';
import { signedRequest, testAuthority, testJwks } from '../connector-authority';

/**
 * The communication fixture's tools (D166), over its HTTP handler as Clew calls it: the listing and the two
 * declarations, a start that answers at once with a document and one that runs on, the values checked at their fields,
 * a stale form, a repeated start, runs that are one person's, released and erased.
 */
const secret = 'test-secret-test-secret';
const hassan: Actor = {
  id: 'hassan',
  name: 'Hassan Ali',
  unitId: 'unit-omsorg',
  unitLabel: 'Hemtjänst Centrum',
  role: 'employee',
};
const hillevi: Actor = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
};

type Manifest = {
  capabilities: Array<{ name: string; kind: string; model: boolean; input: object; output: object }>;
  documents?: boolean;
  tools?: { list: string; describe: string; result: string };
};
const manifest = communicationManifest as Manifest;
type Field = {
  kind: string;
  name: string;
  label: string;
  help?: string;
  required: boolean;
  options?: Array<{ value: string; label: string }>;
  minimum?: number;
  maximum?: number;
  integer?: boolean;
};
type Declaration = {
  ref: string;
  version: string;
  name: string;
  description?: string;
  model: boolean;
  kept: boolean;
  fields: Field[];
  files: unknown[];
  answer: { kind: string; mediaTypes?: string[] };
};
type Started = { run: string; state: string; result?: unknown };

function service(options: Parameters<typeof createConnector>[0] = {}) {
  let at = Date.parse('2026-12-03T09:00:00Z');
  const connector = createConnector({
    jwks: testJwks,
    secret,
    state: memoryState(),
    toolClock: () => at,
    summaryMs: 150,
    ...options,
  });
  const post = async (path: string, actor: Actor, body: unknown, headers: Record<string, string> = {}) =>
    connector.handle(
      await signedRequest('http://communication' + path, { id: 'communication', actor, body, key: secret, headers }),
    );
  const read = async (actor: Actor, name: string, input: unknown = {}) =>
    post('/clew/capabilities/' + name, actor, { actor, input });
  const start = (actor: Actor, run: unknown, operationId: string, bodyActor: Actor = actor) =>
    post('/clew/tools/run', actor, { actor: bodyActor, run }, { 'x-clew-operation-id': operationId });
  return {
    connector,
    post,
    read,
    start,
    state: (actor: Actor, run: string) => post('/clew/tools/run/state', actor, { actor, run }),
    release: (actor: Actor, run: string) => post('/clew/tools/run/release', actor, { actor, run }),
    document: (actor: Actor, bundle: DocumentBundle) =>
      post('/clew/documents', actor, {
        actor,
        request: {
          capability: 'communication.toolResult',
          input: { run: bundle.ref },
          ref: bundle.ref,
          revision: bundle.revision,
          document: bundle.documents[0]!.id,
          documentRevision: bundle.documents[0]!.revision,
        },
      }),
    advance: (ms: number) => {
      at += ms;
    },
  };
}

const mailingValues = {
  title: 'Vattnet stängs av (åter) på Skönsmon',
  body: 'Hej!\n\nPå tisdag stänger vi av vattnet mellan klockan 9 och 15. Ställ fram vatten i förväg \\ tack.\n\nVA-avdelningen',
  replyBy: '2026-12-15',
  template: 'disruption',
  channels: ['letter', 'digital-mailbox'],
  copies: 1200,
  areas: ['Skönsmon', 'Haga'],
};
const mailing = (values: Record<string, unknown> = mailingValues, version = '1') => ({
  tool: 'mailing',
  version,
  values,
});
const summaryText =
  'Nämnden beslutade om en ny rutin. Den gäller från januari. Alla enheter ska följa den! Uppföljning sker i maj? ' +
  'Ansvarig är förvaltningen. Rutinen finns på intranätet. Frågor ställs till chefen. Mer information kommer.';
const summary = (length = 'short', files?: Record<string, string[]>) => ({
  tool: 'summary',
  version: '2',
  values: { text: summaryText, length },
  ...(files ? { files } : {}),
});

const json = async <T>(response: Response) => (await response.json()) as T;
const output = async <T>(response: Response) => (await json<{ output: T }>(response)).output;
const sha256 = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** The parts of a PDF a reader relies on: header, objects at the offsets the xref table gives, stream lengths, trailer. */
function pdfStructure(bytes: Uint8Array) {
  const text = Buffer.from(bytes).toString('latin1');
  expect(text.startsWith('%PDF-1.4\n')).toBe(true);
  expect(text.endsWith('%%EOF\n')).toBe(true);
  const startxref = Number(/startxref\n(\d+)\n%%EOF\n$/.exec(text)![1]);
  expect(text.slice(startxref, startxref + 5)).toBe('xref\n');
  const [, first, count] = /^xref\n(\d+) (\d+)\n/.exec(text.slice(startxref))!;
  expect(first).toBe('0');
  const entries = text
    .slice(startxref)
    .split('\n')
    .slice(2, 2 + Number(count));
  // Every entry is exactly 20 bytes with its end of line, and object n begins where entry n says.
  expect(entries[0]).toBe('0000000000 65535 f ');
  entries.slice(1).forEach((entry, i) => {
    expect(entry).toMatch(/^\d{10} 00000 n $/);
    const offset = Number(entry.slice(0, 10));
    expect(text.slice(offset, offset + `${i + 1} 0 obj\n`.length)).toBe(`${i + 1} 0 obj\n`);
  });
  expect(text).toContain(`trailer\n<< /Size ${count} /Root 1 0 R /Info 5 0 R >>`);
  // Each stream is as long as its dictionary says.
  for (const match of text.matchAll(/<< \/Length (\d+) >>\nstream\n/g)) {
    const from = match.index! + match[0].length;
    expect(text.slice(from + Number(match[1]), from + Number(match[1]) + '\nendstream'.length)).toBe('\nendstream');
  }
  return text;
}

describe('the communication fixture serves the tools profile (D166)', () => {
  test('the manifest names three of its own reads, none offered to the model, and the document route', () => {
    expect(manifest.tools).toEqual({
      list: 'communication.tools',
      describe: 'communication.tool',
      result: 'communication.toolResult',
    });
    expect(manifest.documents).toBe(true);
    for (const name of Object.values(manifest.tools!)) {
      const read = manifest.capabilities.find(c => c.name === name)!;
      expect(read.kind).toBe('read');
      expect(read.model).toBe(false);
    }
    const list = manifest.capabilities.find(c => c.name === 'communication.tools')!;
    expect((list.input as { required?: string[] }).required ?? []).toEqual([]);
  });

  test('Clew loads the manifest with its tools field', () => {
    // Needs the `tools` root field in the protocol's manifest schema (D166 item 1).
    expect(manifestProblems(communicationManifest, 'communication')).toEqual([]);
  });

  test('the listing has both tools, and each declaration stays inside the profile’s bounds', async () => {
    const s = service();
    const compile = schemaCompiler();
    const declared = (name: string) => manifest.capabilities.find(c => c.name === name)!.output;
    const listing = await output<{ tools: Array<Record<string, unknown>> }>(
      await s.read(hassan, 'communication.tools'),
    );
    expect(compile(declared('communication.tools'))(listing)).toBe(true);
    expect(checkContract(SourceToolsOutputSchema, listing)).toBe(true);
    expect(listing.tools).toEqual([
      {
        ref: 'mailing',
        name: 'Utskick',
        description: expect.any(String),
        personal: false,
        model: false,
        kept: false,
      },
      {
        ref: 'summary',
        name: 'Sammanfatta en text',
        description: expect.any(String),
        personal: true,
        model: true,
        kept: true,
      },
    ]);
    // A manager sees the same tools: the audience is the connector's, as for its other reads.
    expect(await output(await s.read(hillevi, 'communication.tools'))).toEqual(listing);

    const kinds = ['text', 'long-text', 'date', 'number', 'choice', 'choices', 'list'];
    for (const { ref, model, kept, name } of listing.tools as Array<Declaration>) {
      const declaration = await output<Declaration>(await s.read(hassan, 'communication.tool', { tool: ref }));
      expect(compile(declared('communication.tool'))(declaration)).toBe(true);
      // Clew's own check of a declaration (D166 items 3 to 5) finds nothing.
      expect(toolDeclarationProblems(declaration)).toEqual([]);
      expect(declaration).toMatchObject({ ref, version: ref === 'summary' ? '2' : '1', name, model, kept });
      expect(declaration.fields.length).toBeLessThanOrEqual(30);
      expect(new Set(declaration.fields.map(f => f.name)).size).toBe(declaration.fields.length);
      for (const field of declaration.fields) {
        expect(kinds).toContain(field.kind);
        expect(field.label.length).toBeGreaterThan(0);
        expect(typeof field.required).toBe('boolean');
        if (field.kind === 'choice' || field.kind === 'choices') {
          expect(field.options!.length).toBeGreaterThanOrEqual(2);
          expect(field.options!.length).toBeLessThanOrEqual(50);
          expect(new Set(field.options!.map(o => o.value)).size).toBe(field.options!.length);
        } else expect(field.options).toBeUndefined();
        if (field.kind !== 'number')
          for (const key of ['minimum', 'maximum', 'integer'] as const) expect(field[key]).toBeUndefined();
      }
      expect(declaration.files.length).toBeLessThanOrEqual(5);
      if (declaration.answer.kind === 'document')
        for (const type of declaration.answer.mediaTypes!)
          expect([
            'application/pdf',
            'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
          ]).toContain(type);
    }
    // The mailing's form uses every kind once and answers a PDF; the summary is a text and a choice of length.
    const utskick = await output<Declaration>(await s.read(hassan, 'communication.tool', { tool: 'mailing' }));
    expect(utskick.fields.map(f => f.kind).sort()).toEqual([...kinds].sort());
    expect(utskick.fields.find(f => f.kind === 'number')).toMatchObject({ integer: true, minimum: 1 });
    expect(utskick.answer).toEqual({ kind: 'document', mediaTypes: ['application/pdf'] });
    const sammanfatta = await output<Declaration>(await s.read(hassan, 'communication.tool', { tool: 'summary' }));
    expect(sammanfatta.fields.map(f => f.kind)).toEqual(['long-text', 'choice']);
    expect(sammanfatta.answer).toEqual({ kind: 'text' });
    // The summary takes one file besides its text (D166 item 4): a text file or a PDF of at most 5 MiB.
    expect(utskick.files).toEqual([]);
    expect(sammanfatta.files).toEqual([
      {
        name: 'source',
        label: 'Fil att sammanfatta',
        required: false,
        maxFiles: 1,
        maxBytes: 5 * 1024 * 1024,
        mediaTypes: ['text/plain', 'application/pdf'],
      },
    ]);

    const unknown = await s.read(hassan, 'communication.tool', { tool: 'nothing' });
    expect(unknown.status).toBe(404);
    expect((await json<{ error: { code: string } }>(unknown)).error.code).toBe('not-found');
  });

  test('a mailing is done in the start, its result a bundle whose PDF has the bytes, length and SHA-256 it declares', async () => {
    const s = service();
    const response = await s.start(hassan, mailing(), 'op-mailing');
    expect(response.status).toBe(200);
    const started = await json<Started>(response);
    expect(checkContract(ToolRunAnswerSchema, started)).toBe(true);
    expect(typeof started.run).toBe('string');
    expect(started.state).toBe('done');
    const bundle = started.result as DocumentBundle;
    const declaration = await output<ToolDeclaration>(await s.read(hassan, 'communication.tool', { tool: 'mailing' }));
    expect(toolResultProblem(declaration, bundle, started.run)).toBeUndefined();
    expect(checkContract(DocumentBundleSchema, bundle)).toBe(true);
    expect(bundle.ref).toBe(started.run);
    expect(bundle.title).toBe('Utskick: Vattnet stängs av (åter) på Skönsmon');
    expect(bundle.documents).toHaveLength(1);
    const [descriptor] = bundle.documents;
    expect(descriptor).toMatchObject({ mediaType: 'application/pdf', filename: 'Utskick.pdf', required: true });

    // The result read answers the same bundle, and the document route its bytes, at the revisions read.
    const read = await output<DocumentBundle>(await s.read(hassan, 'communication.toolResult', { run: started.run }));
    expect(read).toEqual(bundle);
    const document = await s.document(hassan, bundle);
    expect(document.status).toBe(200);
    expect(document.headers.get('content-type')).toBe('application/pdf');
    expect(document.headers.get('x-clew-document-revision')).toBe(descriptor!.revision);
    expect(document.headers.get('cache-control')).toBe('no-store');
    const bytes = new Uint8Array(await document.arrayBuffer());
    expect(bytes.length).toBe(descriptor!.size);
    expect(sha256(bytes)).toBe(descriptor!.sha256);

    // A valid PDF 1.4 in Helvetica with WinAnsiEncoding, the Swedish letters as octal escapes, parentheses and the
    // backslash escaped, and the values on the page.
    const text = pdfStructure(bytes);
    expect(text).toContain('/BaseFont /Helvetica /Encoding /WinAnsiEncoding');
    expect(text).toContain('/Count 1');
    expect(text).toContain('(St\\366rningsinformation) Tj');
    expect(text).toContain('(Vattnet st\\344ngs av \\(\\345ter\\) p\\345 Sk\\366nsmon) Tj');
    expect(text).toContain('f\\366rv\\344g \\\\ tack.');
    expect(text).toContain('(Svara senast 15 december 2026.) Tj');
    expect(text).toContain('(Antal exemplar: 1 200) Tj');
    expect(text).toContain('(Mottagaromr\\345den: Sk\\366nsmon, Haga) Tj');
    // Every text part is ASCII: no byte above 127 outside the binary comment on the second line.
    expect([...text.split('\n').slice(2).join('\n')].every(c => c.charCodeAt(0) < 128)).toBe(true);

    // A document revision that is not the run's is refused as changed.
    const stale = await s.document(hassan, { ...bundle, revision: 'another' });
    expect(stale.status).toBe(409);
  });

  test('upper-case Å Ä Ö, a long text broken into lines and pages, and every line inside the margins', async () => {
    const s = service();
    const body = ('ÅÄÖ åäö är bokstäver i ett långt stycke om vattnet i Skönsmon. '.repeat(30) + '\n\n').repeat(6);
    const started = await json<Started>(await s.start(hassan, mailing({ ...mailingValues, body }), 'op-long'));
    const bundle = started.result as DocumentBundle;
    const text = pdfStructure(new Uint8Array(await (await s.document(hassan, bundle)).arrayBuffer()));
    expect(text).toContain('(\\305\\304\\326 \\345\\344\\366 \\344r bokst\\344ver');
    const pages = Number(/\/Count (\d+)/.exec(text)![1]);
    expect(pages).toBeGreaterThan(1);
    expect(text.match(/\/Type \/Page /g)).toHaveLength(pages);
    for (const [, y] of text.matchAll(/ (\d+) Td /g)) {
      expect(Number(y)).toBeGreaterThanOrEqual(56);
      expect(Number(y)).toBeLessThanOrEqual(842 - 56);
    }
  });

  test('values the form does not take are refused at their fields, with a Swedish line each, and nothing runs', async () => {
    const s = service();
    const values = {
      title: '   ',
      body: 'Text.',
      replyBy: '2026-02-30',
      template: 'poster',
      channels: ['letter', 'letter'],
      copies: 1.5,
      areas: ['Skönsmon', 'x'.repeat(401)],
      colour: 'blå',
    };
    const response = await s.start(hassan, mailing(values), 'op-wrong');
    expect(response.status).toBe(400);
    const refusal = await json<{
      error: { code: string; message: string; fields: Array<{ name: string; message: string }> };
    }>(response);
    expect(checkContract(ToolRefusalSchema, refusal)).toBe(true);
    const { error } = refusal;
    expect(error.code).toBe('invalid');
    expect(error.message).toBe('Några fält behöver rättas.');
    expect(error.fields).toEqual([
      { name: 'title', message: 'Fyll i fältet.' },
      { name: 'replyBy', message: 'Ange ett datum som ÅÅÅÅ-MM-DD.' },
      { name: 'template', message: 'Välj ett av alternativen.' },
      { name: 'channels', message: 'Samma alternativ är valt två gånger.' },
      { name: 'copies', message: 'Ange ett heltal.' },
      { name: 'areas', message: 'En rad får ha högst 400 tecken.' },
      { name: 'colour', message: 'Fältet finns inte i formuläret.' },
    ]);
    // The same lines Clew draws when its own check finds the problems first.
    const declaration = await output<ToolDeclaration>(await s.read(hassan, 'communication.tool', { tool: 'mailing' }));
    expect(error.fields).toEqual(toolValueProblems(declaration, values));
    // Bounds of the profile itself: a number below its minimum, a text over 4000 characters, a list over 50 rows.
    const over = await json<{ error: { fields: Array<{ name: string; message: string }> } }>(
      await s.start(
        hassan,
        mailing({
          ...mailingValues,
          title: 'x'.repeat(4001),
          copies: 0,
          areas: Array.from({ length: 51 }, (_, i) => `Område ${i}`),
        }),
        'op-over',
      ),
    );
    expect(over.error.fields).toEqual([
      { name: 'title', message: 'Högst 4000 tecken.' },
      { name: 'copies', message: 'Minst 1.' },
      { name: 'areas', message: 'Högst 50 rader.' },
    ]);
    // An optional field left out is no problem, and a blank row among the areas is left off the letter.
    const { replyBy: _, ...withoutDay } = mailingValues;
    const lean = await json<Started>(
      await s.start(hassan, mailing({ ...withoutDay, areas: ['Haga', ' '] }), 'op-lean'),
    );
    expect(lean.state).toBe('done');
    // The refused operation id ran nothing and is free: the corrected form starts under it.
    expect((await json<Started>(await s.start(hassan, mailing(), 'op-wrong'))).state).toBe('done');
    // A file for a slot the tool does not have is refused at that name, and a start without an operation id is not taken.
    const files = await s.start(hassan, { ...mailing(), files: { attachment: ['file-1'] } }, 'op-files');
    expect(files.status).toBe(400);
    expect((await json<{ error: { fields: unknown } }>(files)).error.fields).toEqual([
      { name: 'attachment', message: 'Fältet finns inte i formuläret.' },
    ]);
    const anonymous = await s.post('/clew/tools/run', hassan, { actor: hassan, run: mailing() });
    expect(anonymous.status).toBe(400);
  });

  test('a form of another version is refused as invalid and runs nothing', async () => {
    const s = service();
    const response = await s.start(hassan, mailing(mailingValues, '0'), 'op-stale');
    expect(response.status).toBe(400);
    expect(await json(response)).toEqual({
      error: { code: 'invalid', message: 'Verktyget har ändrats sedan formuläret lästes in. Läs in det igen.' },
    });
    // Nothing ran under the id: the current version starts afresh under it.
    const fresh = await json<Started>(await s.start(hassan, mailing(), 'op-stale'));
    expect(fresh.state).toBe('done');
  });

  test('the same operation id gives the same run, and never another person’s or other values’', async () => {
    const s = service();
    const first = await json<Started>(await s.start(hassan, mailing(), 'op-again'));
    const again = await json<Started>(await s.start(hassan, mailing(), 'op-again'));
    expect(again).toEqual(first);
    const other = await json<Started>(await s.start(hassan, mailing(), 'op-other'));
    expect(other.run).not.toBe(first.run);
    const changed = await s.start(hassan, mailing({ ...mailingValues, copies: 3 }), 'op-again');
    expect(changed.status).toBe(400);
    const someoneElse = await s.start(hillevi, mailing(), 'op-again');
    expect(someoneElse.status).toBe(400);
    expect((await json<{ error: { code: string } }>(someoneElse)).error.code).toBe('invalid');
  });

  test('a run is its starter’s: anyone else is told it does not exist, and the body’s actor is never believed', async () => {
    const s = service();
    // The body names Hillevi; the assertion is Hassan's, and the run is his.
    const started = await json<Started>(await s.start(hassan, mailing(), 'op-mine', hillevi));
    const bundle = started.result as DocumentBundle;
    for (const response of [
      await s.state(hillevi, started.run),
      await s.read(hillevi, 'communication.toolResult', { run: started.run }),
      await s.document(hillevi, bundle),
      await s.release(hillevi, started.run),
    ]) {
      expect(response.status).toBe(404);
      expect((await json<{ error: { code: string } }>(response)).error.code).toBe('not-found');
    }
    // Hillevi's release erased nothing.
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    expect((await s.document(hassan, bundle)).status).toBe(200);
  });

  test('a run that is not kept is erased when released: state, result and document are then not found', async () => {
    const s = service();
    const started = await json<Started>(await s.start(hassan, mailing(), 'op-release'));
    const released = await s.release(hassan, started.run);
    expect(released.status).toBe(204);
    expect(await released.text()).toBe('');
    for (const response of [
      await s.state(hassan, started.run),
      await s.read(hassan, 'communication.toolResult', { run: started.run }),
      await s.document(hassan, started.result as DocumentBundle),
    ])
      expect(response.status).toBe(404);
    // The operation id leads to the same run, which no longer exists: it does not run again.
    expect((await s.start(hassan, mailing(), 'op-release')).status).toBe(404);
  });

  test('a run that is not kept and nobody released is erased 15 minutes after it ended', async () => {
    const s = service();
    const started = await json<Started>(await s.start(hassan, mailing(), 'op-later'));
    const bundle = started.result as DocumentBundle;
    s.advance(15 * 60 * 1000 - 1);
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    expect((await s.document(hassan, bundle)).status).toBe(200);
    s.advance(1);
    const document = await s.document(hassan, bundle);
    expect(document.status).toBe(404);
    expect((await json<{ error: { code: string } }>(document)).error.code).toBe('not-found');
    expect((await s.state(hassan, started.run)).status).toBe(404);
    // The sweep the service runs every minute erases it without anyone asking.
    const quiet = await json<Started>(await s.start(hassan, mailing(), 'op-quiet'));
    s.advance(15 * 60 * 1000);
    s.connector.sweep();
    expect((await s.read(hassan, 'communication.toolResult', { run: quiet.run })).status).toBe(404);
  });

  test('the summary is queued: the start answers running, the state runs to done, and the result is Markdown', async () => {
    const s = service();
    const response = await s.start(hassan, summary(), 'op-summary');
    expect(response.status).toBe(200);
    const started = await json<Started>(response);
    expect(checkContract(ToolRunAnswerSchema, started)).toBe(true);
    expect(started.state).toBe('running');
    // Waiting to start: how far it has come, and nothing of the text (D166, amended 2026-12-03).
    expect(started as unknown).toEqual({ run: expect.any(String), state: 'running', progress: { done: 0, of: 3 } });
    const state = await json(await s.state(hassan, started.run));
    expect(checkContract(ToolRunStateSchema, state)).toBe(true);
    expect(state).toEqual({ state: 'running', progress: { done: 0, of: 3 } });
    const early = await s.read(hassan, 'communication.toolResult', { run: started.run });
    expect(early.status).toBe(409);
    await wait(250);
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    const result = await output<ToolResult>(await s.read(hassan, 'communication.toolResult', { run: started.run }));
    expect(toolResultProblem({ answer: { kind: 'text' } }, result)).toBeUndefined();
    expect(result).toEqual({
      text: [
        '## Sammanfattning',
        '',
        '- Nämnden beslutade om en ny rutin.',
        '- Den gäller från januari.',
        '- Alla enheter ska följa den!',
      ].join('\n'),
    });
    // A repeated start of a run that is done answers with its result.
    expect(await json(await s.start(hassan, summary(), 'op-summary'))).toEqual({
      run: started.run,
      state: 'done',
      result: { text: expect.stringContaining('## Sammanfattning') },
    });
    // It is kept: a release changes nothing, and the 15 minutes do not erase it.
    expect((await s.release(hassan, started.run)).status).toBe(204);
    s.advance(60 * 60 * 1000);
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    const long = await json<Started>(await s.start(hassan, summary('long'), 'op-summary-long'));
    await wait(250);
    const { text } = await output<{ text: string }>(
      await s.read(hassan, 'communication.toolResult', { run: long.run }),
    );
    expect(text.split('\n').filter(line => line.startsWith('- '))).toHaveLength(8);
  });

  test('the summary says which of its three steps it is at, from the tool clock, and nothing once it is done', async () => {
    // A summary that would take ten minutes by the timer, so only the tool clock moves it.
    const s = service({ summaryMs: 600_000 });
    const started = await json<Started & { progress?: unknown }>(await s.start(hassan, summary(), 'op-steps'));
    expect(started.progress).toEqual({ done: 0, of: 3 });
    const seen: unknown[] = [];
    for (let i = 0; i < 4; i++) {
      const answer = await json<{ state: string; progress?: unknown }>(await s.state(hassan, started.run));
      expect(checkContract(ToolRunStateSchema, answer)).toBe(true);
      expect(toolRunAnswerProblem('state', answer)).toBeUndefined();
      seen.push(answer.progress);
      s.advance(150_000);
    }
    expect(seen).toEqual([
      { done: 0, of: 3 },
      { done: 0, of: 3, label: 'Läser texten' },
      { done: 1, of: 3, label: 'Väljer det viktigaste' },
      { done: 2, of: 3, label: 'Skriver sammanfattningen' },
    ]);
    // Its time is up by the clock: done, with no progress, and its result readable.
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    expect((await s.read(hassan, 'communication.toolResult', { run: started.run })).status).toBe(200);
    // The mailing, done within its start, says nothing of progress.
    const mailed = await json<Record<string, unknown>>(await s.start(hassan, mailing(), 'op-steps-mail'));
    expect(mailed.progress).toBeUndefined();
    s.connector.close();
  });

  test('by default the summary takes about eight seconds, so the start answers running at once', async () => {
    const s = service({ summaryMs: undefined });
    const before = Date.now();
    const started = await json<Started>(await s.start(hassan, summary(), 'op-default'));
    expect(started.state).toBe('running');
    expect(Date.now() - before).toBeLessThan(1000);
    s.connector.close();
  });

  test('the routes verify the assertion as every other route does', async () => {
    const s = service();
    const started = await json<Started>(await s.start(hassan, mailing(), 'op-verify'));
    // An assertion issued for the state route is refused on the release route.
    const signed = await signedRequest('http://communication/clew/tools/run/state', {
      id: 'communication',
      actor: hassan,
      body: { actor: hassan, run: started.run },
      key: secret,
    });
    const moved = new Request('http://communication/clew/tools/run/release', {
      method: 'POST',
      headers: signed.headers,
      body: await signed.text(),
    });
    expect((await s.connector.handle(moved)).status).toBe(401);
    expect(await json(await s.state(hassan, started.run))).toEqual({ state: 'done' });
    // A start whose operation id is not the one the assertion was issued with is refused.
    const signedStart = await signedRequest('http://communication/clew/tools/run', {
      id: 'communication',
      actor: hassan,
      body: { actor: hassan, run: mailing() },
      key: secret,
      headers: { 'x-clew-operation-id': 'op-a' },
    });
    const swapped = new Request(signedStart.url, {
      method: 'POST',
      headers: { ...Object.fromEntries(signedStart.headers), 'x-clew-operation-id': 'op-b' },
      body: await signedStart.text(),
    });
    expect((await s.connector.handle(swapped)).status).toBe(401);
  });

  /** A file handed in as Clew hands it in (D166 item 11): its bytes the body, and the `file` claim the only thing naming it. */
  const handIn = async (
    s: ReturnType<typeof service>,
    actor: Actor,
    bytes: Uint8Array,
    file: { tool: string; slot: string; name: string; mediaType: string },
  ) => {
    const token = await (
      await testAuthority()
    ).assert('communication', actor, [], [], { path: '/clew/tools/files', body: bytes, file });
    return s.connector.handle(
      new Request('http://communication/clew/tools/files', {
        method: 'POST',
        headers: {
          'content-type': 'application/octet-stream',
          authorization: 'Bearer ' + token,
          'x-clew-connector-key': secret,
        },
        body: new Uint8Array(bytes),
      }),
    );
  };
  const source = (name: string, mediaType: string) => ({ tool: 'summary', slot: 'source', name, mediaType });

  test('a file is handed in for the summary, named by its claim alone, and its start summarises it', async () => {
    const s = service();
    // Not UTF-8 throughout: the digest the assertion binds is of the bytes as they are.
    const text = new TextEncoder().encode('Första meningen i filen. Andra meningen! Tredje? Fjärde.');
    const bytes = new Uint8Array([...text, 0xff, 0xfe]);
    const answered = await handIn(s, hassan, bytes, source('Protokoll.txt', 'text/plain'));
    expect(answered.status).toBe(200);
    const { file } = await json<{ file: { ref: string; size: number; sha256: string } }>(answered);
    expect(file).toEqual({ ref: expect.any(String), size: bytes.length, sha256: sha256(bytes) });
    const started = await json<Started>(await s.start(hassan, summary('short', { source: [file.ref] }), 'op-file'));
    await wait(250);
    const { text: summarised } = await output<{ text: string }>(
      await s.read(hassan, 'communication.toolResult', { run: started.run }),
    );
    expect(summarised).toContain('## Filen Protokoll.txt');
    expect(summarised).toContain('- Första meningen i filen.');
    // The start took the file: it cannot be named again.
    const again = await s.start(hassan, summary('short', { source: [file.ref] }), 'op-file-again');
    expect(again.status).toBe(400);
    expect((await json<{ error: { fields: unknown } }>(again)).error.fields).toEqual([
      { name: 'source', message: 'Filen finns inte längre. Lägg till den igen.' },
    ]);
  });

  test('a PDF is acknowledged by name and size; a file is the person’s and the tool’s, and waits 15 minutes at most', async () => {
    const s = service();
    const pdf = new TextEncoder().encode('%PDF-1.4 en bilaga');
    const { file } = await json<{ file: { ref: string } }>(
      await handIn(s, hassan, pdf, source('Bilaga.pdf', 'application/pdf')),
    );
    // Another person cannot take it.
    const stolen = await s.start(hillevi, summary('short', { source: [file.ref] }), 'op-stolen');
    expect(stolen.status).toBe(400);
    const started = await json<Started>(await s.start(hassan, summary('short', { source: [file.ref] }), 'op-pdf'));
    await wait(250);
    const { text } = await output<{ text: string }>(
      await s.read(hassan, 'communication.toolResult', { run: started.run }),
    );
    expect(text).toContain(`Filen Bilaga.pdf (${pdf.length} byte) togs emot. En PDF sammanfattas inte här.`);
    // One no start took is erased 15 minutes after it was handed in.
    const late = await json<{ file: { ref: string } }>(
      await handIn(s, hassan, pdf, source('Sen.pdf', 'application/pdf')),
    );
    s.advance(15 * 60 * 1000);
    expect((await s.start(hassan, summary('short', { source: [late.file.ref] }), 'op-late')).status).toBe(400);
  });

  test('a file the slot does not take is refused at the slot, and a slot the tool does not have is not found', async () => {
    const s = service();
    const refused = await handIn(s, hassan, new Uint8Array([1, 2, 3]), source('Bild.png', 'image/png'));
    expect(refused.status).toBe(400);
    expect((await json<{ error: { fields: unknown } }>(refused)).error.fields).toEqual([
      { name: 'source', message: 'Filtypen tas inte emot här.' },
    ]);
    const empty = await handIn(s, hassan, new Uint8Array(), source('Tom.txt', 'text/plain'));
    expect(empty.status).toBe(400);
    const nowhere = await handIn(s, hassan, new Uint8Array([1]), {
      tool: 'mailing',
      slot: 'attachment',
      name: 'Bilaga.pdf',
      mediaType: 'application/pdf',
    });
    expect(nowhere.status).toBe(404);
    expect((await json<{ error: { code: string } }>(nowhere)).error.code).toBe('not-found');
  });
});
