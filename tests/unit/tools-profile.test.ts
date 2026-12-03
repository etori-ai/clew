import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { createLocalJWKSet, decodeJwt, jwtVerify, type JWTPayload } from 'jose';
import { Registry } from '../registry';
import {
  CapabilityError,
  ToolChangedError,
  ToolRunError,
  openGovernance,
  type Actor,
  ToolAnswerRefusedError,
  UNKNOWN,
} from '../../packages/connectors/src/index';
import { manifestProblems, parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { checkConnector, STALE_TOOL_VERSION } from '../../packages/connectors/src/check';
import { TOOLS_FILES_ROUTE, TOOLS_RUN_ROUTE } from '../../packages/connectors/src/protocol';
import type { ToolDeclaration } from '../../packages/contracts/src/tools';
import { testAuthority, testJwks } from '../connector-authority';
import { capabilityRunner } from '../../apps/server/src/connectors/run';
import type { AuthenticatedContext } from '../../packages/contracts/src/index';

/**
 * The tools profile (D166) end to end inside the process: a manifest that declares it, the transport that lists,
 * describes, starts, asks about, reads and releases a run and hands a file in as the person, the registry's
 * governance around each, and the conformance check's cases (item 12). The service below verifies every assertion as
 * a connector must: the route, the digest of the exact body (a file's bytes on the files route), the operation id of a
 * start and the `file` claim, which is the only place a file is named.
 */
const secret = 'test-secret-test-secret';
const hillevi: Actor = { id: 'hillevi', name: 'Hillevi Berg', unitId: 'u1', unitLabel: 'Skola', role: 'manager' };
const hassan: Actor = { id: 'hassan', name: 'Hassan Ali', unitId: 'u1', unitLabel: 'Skola', role: 'employee' };
const PDF = new TextEncoder().encode('%PDF-1.7 utskick');
const hex = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const reads = (input: object = {}, required: string[] = []) => ({
  type: 'object',
  properties: input,
  ...(required.length ? { required } : {}),
  additionalProperties: false,
});
const manifestOf = (change: (m: any) => void = () => undefined) => {
  const m: any = {
    protocol: 1,
    id: 'flows',
    kind: 'passthrough',
    source: 'Flödena',
    scan: false,
    areas: [],
    documents: true,
    uses: ['calendar.today'],
    tools: { list: 'flows.tools', describe: 'flows.tool', result: 'flows.toolResult' },
    capabilities: [
      {
        name: 'flows.tools',
        kind: 'read',
        title: 'Verktyg',
        description: 'Verktygen du kan köra.',
        input: reads(),
        output: { type: 'object' },
        model: false,
        scope: {},
      },
      {
        name: 'flows.tool',
        kind: 'read',
        title: 'Verktyg',
        description: 'Ett verktygs formulär.',
        input: reads({ tool: { type: 'string' } }, ['tool']),
        output: { type: 'object' },
        model: false,
        scope: {},
      },
      {
        name: 'flows.toolResult',
        kind: 'read',
        title: 'Resultat',
        description: 'En körnings resultat.',
        input: reads({ run: { type: 'string' } }, ['run']),
        output: { type: 'object' },
        model: false,
        scope: {},
      },
    ],
  };
  change(m);
  return m;
};
const mailing: ToolDeclaration = {
  ref: 'mailing',
  version: '3',
  name: 'Utskick',
  description: 'Gör ett utskick från en mall.',
  model: false,
  kept: false,
  fields: [
    { kind: 'text', name: 'rubrik', label: 'Rubrik', required: true },
    {
      kind: 'choice',
      name: 'mall',
      label: 'Mall',
      required: true,
      options: [
        { value: 'brev', label: 'Brev' },
        { value: 'affisch', label: 'Affisch' },
      ],
    },
  ],
  files: [
    {
      name: 'bilaga',
      label: 'Bilaga',
      required: false,
      maxFiles: 2,
      maxBytes: 1000,
      mediaTypes: ['application/pdf'],
    },
  ],
  answer: { kind: 'document', mediaTypes: ['application/pdf'] },
};
/** A kept tool without a model, answering text: what the check runs of a source that lists only kept tools. */
const notes: ToolDeclaration = {
  ref: 'notes',
  version: '2',
  name: 'Anteckning',
  model: false,
  kept: true,
  fields: [{ kind: 'text', name: 'rubrik', label: 'Rubrik', required: true }],
  files: [],
  answer: { kind: 'text' },
};
const summary: ToolDeclaration = {
  ref: 'summary',
  version: '1',
  name: 'Sammanfattning',
  model: true,
  kept: true,
  fields: [{ kind: 'long-text', name: 'text', label: 'Text', required: true }],
  files: [],
  answer: { kind: 'text' },
};
interface Options {
  /** A repeated start gives a new run (the source keeps no operation ids). */
  newRunOnRepeat?: boolean;
  /** A stale version runs. */
  ignoreVersion?: boolean;
  /** A run answers whoever asks. */
  answerOthers?: boolean;
  /** A run that is not kept is still there after its release. */
  keepAfterRelease?: boolean;
  /** The declaration of the mailing has 31 fields. */
  overBounds?: boolean;
  /** A start answers out of the profile's shape. */
  malformedStart?: boolean;
  /** The result names a value the schema does not have: carrying the values given. */
  malformedResult?: boolean;
  /** A file's answer names another digest. */
  wrongDigest?: boolean;
  /** How a start answers. */
  startState?: 'done' | 'running';
  /** A running run is done once its state has been asked for this many times. */
  doneAfterStates?: number;
  /** Only tools that are kept are listed, as the first real source lists them: one with a model, one without. */
  onlyKept?: boolean;
  /** A release is refused, the run's own starter's included. */
  refuseRelease?: boolean;
  /** A repeated operation id answers its run to whoever sends it, whatever the values. */
  looseOperations?: boolean;
  /** Anyone's release erases a run. */
  othersRelease?: boolean;
  /** A released run's result and document are still served. */
  servedAfterRelease?: boolean;
  /** The media type of the mailing's document. */
  documentMedia?: string;
  /** How far a running run says it has come, by how many times its state was asked (0 on the start). */
  progress?: (states: number) => unknown;
  /** A progress sent beside `done` as well, which the profile refuses. */
  progressWhenDone?: unknown;
}
interface Run {
  id: string;
  owner: string;
  tool: string;
  values: Record<string, unknown>;
  erased: boolean;
  state: 'running' | 'done';
  states: number;
}
/** A tools service in the process: one in-memory source of the profile, verifying every request as a connector must. */
function service(options: Options = {}) {
  const calls: Array<{
    path: string;
    headers: Record<string, string>;
    claims: JWTPayload & Record<string, any>;
    body?: any;
    bytes?: number;
  }> = [];
  const runs = new Map<string, Run>();
  const byOperation = new Map<string, string>();
  let next = 0;
  const declarations: Record<string, ToolDeclaration> = options.onlyKept
    ? { summary, notes }
    : {
        mailing: options.overBounds
          ? {
              ...mailing,
              fields: Array.from({ length: 31 }, (_, i) => ({
                kind: 'text' as const,
                name: `f${i}`,
                label: `Fält ${i}`,
                required: false,
              })),
            }
          : mailing,
        summary,
      };
  const error = (status: number, code: string, message: string) =>
    Response.json({ error: { code, message } }, { status });
  const notFound = () => error(404, 'not-found', 'Körningen finns inte.');
  const resultOf = (run: Run) =>
    run.tool !== 'mailing'
      ? { text: `# ${String(run.values.text ?? run.values.rubrik).slice(0, 20)}` }
      : options.malformedResult
        ? { value: { rubrik: run.values.rubrik } }
        : {
            ref: run.id,
            revision: '1',
            title: 'Utskick',
            documents: [
              {
                id: 'brev',
                revision: '1',
                title: 'Brev',
                filename: 'brev.pdf',
                mediaType: options.documentMedia ?? 'application/pdf',
                size: PDF.length,
                sha256: hex(PDF),
                required: true,
              },
            ],
          };
  const progressOf = (run: Run) => {
    const progress = run.state === 'running' ? options.progress?.(run.states) : options.progressWhenDone;
    return progress === undefined ? {} : { progress };
  };
  const answerOf = (run: Run) =>
    run.state === 'done'
      ? { run: run.id, state: 'done', result: resultOf(run), ...progressOf(run) }
      : { run: run.id, state: 'running', ...progressOf(run) };
  const mine = (id: unknown, actor: string, served = false) => {
    const run = runs.get(String(id));
    return run &&
      (!run.erased || (served && options.servedAfterRelease)) &&
      (options.answerOthers || run.owner === actor)
      ? run
      : undefined;
  };
  const handle = async (request: Request): Promise<Response> => {
    const path = new URL(request.url).pathname;
    if (path === '/clew/manifest') return Response.json(manifestOf());
    const bytes = new Uint8Array(await request.arrayBuffer());
    let claims: JWTPayload & Record<string, any>;
    try {
      const token = request.headers.get('authorization')?.replace(/^Bearer /, '') ?? '';
      claims = (await jwtVerify(token, createLocalJWKSet(await testJwks()), { issuer: 'clew', audience: 'flows' }))
        .payload as JWTPayload & Record<string, any>;
    } catch {
      return new Response('', { status: 401 });
    }
    const operationId = request.headers.get('x-clew-operation-id') ?? undefined;
    if (
      request.headers.get('x-clew-connector-key') !== secret ||
      claims.path !== path ||
      claims.body !== createHash('sha256').update(bytes).digest('base64url') ||
      claims.operationId !== operationId ||
      (path === TOOLS_FILES_ROUTE) !== (claims.file !== undefined)
    )
      return new Response('', { status: 401 });
    const json = path === TOOLS_FILES_ROUTE ? undefined : JSON.parse(new TextDecoder().decode(bytes));
    calls.push({
      path,
      headers: Object.fromEntries(request.headers.entries()),
      claims,
      ...(json ? { body: json } : { bytes: bytes.length }),
    });
    const actor = claims.actor.id as string;
    switch (path) {
      case '/clew/capabilities/flows.tools':
        return Response.json({
          output: {
            tools: Object.values(declarations).map(d => ({
              ref: d.ref,
              name: d.name,
              personal: false,
              model: d.model,
              kept: d.kept,
            })),
          },
        });
      case '/clew/capabilities/flows.tool': {
        const declaration = declarations[json.input.tool];
        return declaration ? Response.json({ output: declaration }) : error(404, 'not-found', 'Verktyget finns inte.');
      }
      case '/clew/capabilities/flows.toolResult': {
        const run = mine(json.input.run, actor, true);
        return run ? Response.json({ output: resultOf(run) }) : notFound();
      }
      case TOOLS_RUN_ROUTE: {
        const { run } = json;
        const declaration = declarations[run.tool];
        if (!declaration) return error(404, 'not-found', 'Verktyget finns inte.');
        if (!options.ignoreVersion && run.version !== declaration.version)
          return error(400, 'invalid', 'Verktyget har en ny version.');
        if (run.values.rubrik === 'Ogiltig')
          return Response.json(
            {
              error: {
                code: 'invalid',
                message: 'Formuläret har fel.',
                fields: [{ name: 'rubrik', message: 'Rubriken används redan.' }],
              },
            },
            { status: 400 },
          );
        if (options.malformedStart) return Response.json({ run: 'r', state: 'done' });
        const known = byOperation.get(operationId!);
        if (known && !options.newRunOnRepeat) {
          // The same id gives the same run only for the same person, tool and values (D166 item 7).
          const first = runs.get(known)!;
          if (
            !options.looseOperations &&
            (first.owner !== actor ||
              first.tool !== run.tool ||
              JSON.stringify(first.values) !== JSON.stringify(run.values))
          )
            return error(400, 'invalid', 'Förfrågan gäller en annan körning.');
          return Response.json(answerOf(first));
        }
        const created: Run = {
          id: `run-${++next}`,
          owner: actor,
          tool: run.tool,
          values: run.values,
          erased: false,
          state: options.startState ?? 'done',
          states: 0,
        };
        runs.set(created.id, created);
        byOperation.set(operationId!, created.id);
        return Response.json(answerOf(created));
      }
      case '/clew/tools/run/state': {
        const run = mine(json.run, actor);
        if (run && options.doneAfterStates && ++run.states >= options.doneAfterStates) run.state = 'done';
        return run ? Response.json({ state: run.state, ...progressOf(run) }) : notFound();
      }
      case '/clew/tools/run/release': {
        const run = options.othersRelease ? runs.get(String(json.run)) : mine(json.run, actor);
        if (!run || options.refuseRelease) return notFound();
        if (!declarations[run.tool]!.kept && !options.keepAfterRelease) run.erased = true;
        return new Response(null, { status: 204 });
      }
      case TOOLS_FILES_ROUTE:
        return Response.json({
          file: {
            ref: `file-${++next}`,
            size: bytes.length,
            sha256: options.wrongDigest ? 'f'.repeat(64) : hex(bytes),
          },
        });
      case '/clew/documents': {
        const run = mine(json.request.ref, actor, true);
        if (!run || json.request.capability !== 'flows.toolResult' || json.request.input.run !== run.id)
          return notFound();
        return new Response(PDF, {
          headers: { 'content-type': options.documentMedia ?? 'application/pdf', 'x-clew-document-revision': '1' },
        });
      }
    }
    return error(404, 'not-found', 'Okänd väg.');
  };
  const fetch: FetchLike = (input, init) => handle(new Request(input, init));
  return { calls, runs, fetch, handle };
}
/** The installation's signer, granting the callback `uses` names wherever it may: the tools profile must not let it. */
const assert = async (
  actor: Actor,
  chain: string[] = [],
  binding?: Parameters<Awaited<ReturnType<typeof testAuthority>>['assert']>[4],
) => (await testAuthority(secret)).assert('flows', actor, ['calendar.today'], chain, binding);
function world(options: Options = {}, change?: (m: any) => void) {
  const source = service(options);
  const refused: string[] = [];
  const registry = new Registry({ onRefused: (_id, _topic, problem) => refused.push(problem) });
  registry.register(
    remoteConnector(parseManifest(manifestOf(change), 'flows'), {
      url: 'http://flows',
      key: secret,
      assert,
      fetch: source.fetch,
    }),
  );
  return { ...source, registry, refused };
}
const values = { rubrik: 'Hemlig rubrik', mall: 'brev' };

describe('the tools profile in a manifest (D166 item 1)', () => {
  test('loads, and the connector carries the three reads beside the routes of a run', () => {
    const m = parseManifest(manifestOf(), 'flows');
    expect(m.tools).toEqual({ list: 'flows.tools', describe: 'flows.tool', result: 'flows.toolResult' });
    const connector = remoteConnector(m, { url: 'http://flows', assert: async () => 'x' });
    expect(Object.keys(connector.tools!).sort()).toEqual(
      ['describe', 'file', 'list', 'release', 'result', 'start', 'state'].sort(),
    );
    // A manifest without the field is untouched.
    expect(
      remoteConnector(
        parseManifest(
          manifestOf(x => delete x.tools),
          'flows',
        ),
        { url: 'http://flows', assert: async () => 'x' },
      ).tools,
    ).toBeUndefined();
  });
  test('refuses names that are not three reads of the manifest, a model tool, input where none is taken and a view', () => {
    const problems = (change: (m: any) => void) => manifestProblems(manifestOf(change), 'flows');
    expect(problems(m => (m.tools.describe = 'flows.nothing'))).toEqual([
      'Tools describe names flows.nothing, which is not a read of this manifest (D166).',
    ]);
    expect(problems(m => (m.tools.result = 'flows.tool'))[0]).toMatch(
      /^Tools result names flows.tool, which tools.describe names too/,
    );
    expect(problems(m => (m.capabilities[2].model = true))).toEqual([
      'Tools result capability flows.toolResult is never a tool of the model; declare model: false (D166).',
    ]);
    expect(problems(m => (m.capabilities[0].input = reads({ q: { type: 'string' } }, ['q'])))).toEqual([
      'Tools list capability flows.tools must take no input (D166).',
    ]);
    expect(problems(m => (m.capabilities[1].input = reads({ id: { type: 'string' } }, ['id'])))[0]).toMatch(
      /^Tools describe capability flows.tool takes \{ tool \}/,
    );
    expect(problems(m => m.capabilities[2].input.required.push('more'))[0]).toMatch(/^Tools result capability/);
    expect(problems(m => (m.capabilities[2].view = { kind: 'text', body: 'text' }))).toContain(
      'Tools result capability flows.toolResult has a shape of its own and declares no view (D166).',
    );
    expect(problems(m => (m.capabilities[1].about = { entity: 'person' }))[0]).toMatch(/a profile read or the header/);
    expect(
      manifestProblems(
        manifestOf(m => (m.tools.extra = 'x')),
        'flows',
      )[0],
    ).toMatch(/^\/tools\/extra/);
  });
});

describe('the transport and the registry (D166 items 2 to 11)', () => {
  test('lists and describes as the person, with no callback grant on any of the reads', async () => {
    const { registry, calls } = world();
    const listed = await registry.toolsListed(hillevi);
    expect(listed.complete).toBe(true);
    expect(listed.tools.map(t => [t.connector, t.source, t.ref])).toEqual([
      ['flows', 'Flödena', 'mailing'],
      ['flows', 'Flödena', 'summary'],
    ]);
    expect(await registry.toolDeclaration(hillevi, 'flows', 'mailing')).toEqual(mailing);
    expect(registry.toolSources(hillevi)).toEqual([{ connector: 'flows', source: 'Flödena' }]);
    expect(calls.map(c => c.path)).toEqual(['/clew/capabilities/flows.tools', '/clew/capabilities/flows.tool']);
    for (const c of calls) expect(c.claims.callback).toBeUndefined();
    expect(calls[1]!.claims.capability).toBe('flows.tool');
  });
  test('a declaration over the bounds, or of another tool, is the source failing and never passed on', async () => {
    const over = world({ overBounds: true });
    await expect(over.registry.toolDeclaration(hillevi, 'flows', 'mailing')).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(over.refused[0]).toMatch(/^declaration of mailing refused: \/fields: /);
    // A document answer from a connector without the documents route is refused too.
    const bare = world({}, m => delete m.documents);
    await expect(bare.registry.toolDeclaration(hillevi, 'flows', 'mailing')).rejects.toMatchObject({
      code: 'unavailable',
    });
    expect(bare.refused).toEqual([
      'declaration of mailing refused: it answers documents, and the manifest does not declare documents: true',
    ]);
  });
  test('a start carries its operation id in the header and the claim; the same id gives the same run', async () => {
    const { registry, calls } = world();
    const first = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-1' });
    expect(first).toMatchObject({ run: 'run-1', state: 'done', result: { ref: 'run-1' } });
    const again = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-1' });
    expect(again.run).toBe('run-1');
    const starts = calls.filter(c => c.path === TOOLS_RUN_ROUTE);
    expect(starts.map(c => [c.headers['x-clew-operation-id'], c.claims.operationId, c.claims.callback])).toEqual([
      ['op-1', 'op-1', undefined],
      ['op-1', 'op-1', undefined],
    ]);
    expect(starts[0]!.body).toEqual({
      actor: { ...hillevi, leads: [{ unitId: 'u1', unitLabel: 'Skola' }] },
      run: { tool: 'mailing', version: '3', values },
    });
    await expect(
      registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'has space' }),
    ).rejects.toMatchObject({ code: 'invalid' });
  });
  test('the answers are checked against the form before anything is sent, and a refusal names the fields', async () => {
    const { registry, calls } = world();
    const refused = await registry
      .startTool(hillevi, 'flows', { declaration: mailing, values: { rubrik: '', mall: 'annan' }, operationId: 'op-2' })
      .catch(e => e);
    expect(refused).toBeInstanceOf(ToolRunError);
    expect(refused.fields).toEqual([
      { name: 'rubrik', message: 'Fyll i fältet.' },
      { name: 'mall', message: 'Välj ett av alternativen.' },
    ]);
    expect(calls).toEqual([]);
    // The source's own refusal of the values, with the fields it names.
    const source = await registry
      .startTool(hillevi, 'flows', {
        declaration: mailing,
        values: { ...values, rubrik: 'Ogiltig' },
        operationId: 'op-3',
      })
      .catch(e => e);
    expect(source).toBeInstanceOf(ToolRunError);
    expect({ code: source.code, message: source.message, fields: source.fields }).toEqual({
      code: 'invalid',
      message: 'Formuläret har fel.',
      fields: [{ name: 'rubrik', message: 'Rubriken används redan.' }],
    });
  });
  test('a stale version is refused invalid, nothing runs, and the declaration read again comes with the refusal', async () => {
    const { registry, runs } = world();
    const stale = await registry
      .startTool(hillevi, 'flows', {
        declaration: { ...mailing, version: STALE_TOOL_VERSION },
        values,
        operationId: 'op-4',
      })
      .catch(e => e);
    expect(stale).toBeInstanceOf(ToolChangedError);
    expect(stale.code).toBe('invalid');
    expect(stale.declaration).toEqual(mailing);
    expect(runs.size).toBe(0);
  });
  test('a run answers its starter, and not-found to anyone else; a released run that is not kept is gone', async () => {
    const { registry, runs } = world({ startState: 'running' });
    const { run } = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-5' });
    expect(await registry.toolState(hillevi, 'flows', run)).toEqual({ state: 'running' });
    await expect(registry.toolState(hassan, 'flows', run)).rejects.toMatchObject({ code: 'not-found' });
    await expect(registry.toolResult(hassan, 'flows', { run })).rejects.toMatchObject({ code: 'not-found' });
    runs.get(run)!.state = 'done';
    expect(await registry.toolState(hillevi, 'flows', run)).toEqual({ state: 'done' });
    expect(await registry.toolResult(hillevi, 'flows', { run, declaration: mailing })).toMatchObject({ ref: run });
    await registry.releaseTool(hillevi, 'flows', run);
    expect(runs.get(run)!.erased).toBe(true);
    await expect(registry.toolState(hillevi, 'flows', run)).rejects.toMatchObject({ code: 'not-found' });
    // Releasing what is erased already is what was asked: no error.
    await registry.releaseTool(hillevi, 'flows', run);
  });
  test('a document of the result is fetched through the document route, with the result read as its capability', async () => {
    const { registry, calls } = world();
    const { run, result } = (await registry.startTool(hillevi, 'flows', {
      declaration: mailing,
      values,
      operationId: 'op-6',
    })) as { run: string; result: any };
    const content = await registry.toolDocument(hillevi, 'flows', {
      run,
      revision: result.revision,
      document: 'brev',
      documentRevision: '1',
    });
    expect({ bytes: [...content.bytes], mediaType: content.mediaType, filename: content.filename }).toEqual({
      bytes: [...PDF],
      mediaType: 'application/pdf',
      filename: 'brev.pdf',
    });
    const read = calls.find(c => c.path === '/clew/documents')!;
    expect(read.body.request).toEqual({
      capability: 'flows.toolResult',
      input: { run },
      ref: run,
      revision: '1',
      document: 'brev',
      documentRevision: '1',
    });
    await registry.releaseTool(hillevi, 'flows', run);
    await expect(
      registry.toolDocument(hillevi, 'flows', { run, revision: '1', document: 'brev', documentRevision: '1' }),
    ).rejects.toMatchObject({ code: 'not-found' });
  });
  test("a file's bytes are the body, digested in the assertion, and named only in its file claim", async () => {
    const { registry, calls } = world();
    const bytes = new Uint8Array([0, 255, 37, 80, 68, 70, 10, 200]);
    const file = await registry.sendToolFile(hillevi, 'flows', {
      tool: 'mailing',
      slot: 'bilaga',
      name: 'brev.pdf',
      mediaType: 'application/pdf',
      bytes,
    });
    expect(file).toEqual({ ref: expect.stringMatching(/^file-/), size: bytes.length, sha256: hex(bytes) });
    const sent = calls.find(c => c.path === TOOLS_FILES_ROUTE)!;
    expect(sent.bytes).toBe(bytes.length);
    expect(sent.headers['content-type']).toBe('application/octet-stream');
    expect(sent.claims.file).toEqual({
      tool: 'mailing',
      slot: 'bilaga',
      name: 'brev.pdf',
      mediaType: 'application/pdf',
    });
    expect(sent.claims.callback).toBeUndefined();
    // The slot is read again from the declaration, and a file it does not take is refused before anything is sent.
    const before = calls.length;
    const wrong = await registry
      .sendToolFile(hillevi, 'flows', { tool: 'mailing', slot: 'bilaga', name: 'a.png', mediaType: 'image/png', bytes })
      .catch(e => e);
    expect(wrong).toBeInstanceOf(ToolRunError);
    expect(wrong.fields).toEqual([{ name: 'bilaga', message: 'Filtypen tas inte emot här.' }]);
    const big = await registry
      .sendToolFile(hillevi, 'flows', {
        tool: 'mailing',
        slot: 'bilaga',
        name: 'a.pdf',
        mediaType: 'application/pdf',
        bytes: new Uint8Array(1001),
      })
      .catch(e => e);
    expect(big.fields[0].message).toMatch(/^Filen är för stor/);
    expect(calls.slice(before).map(c => c.path)).toEqual([
      '/clew/capabilities/flows.tool',
      '/clew/capabilities/flows.tool',
    ]);
  });
  test('an answer out of shape is the source failing, and what is reported names no value', async () => {
    const start = world({ malformedStart: true });
    await expect(
      start.registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-7' }),
    ).rejects.toMatchObject({ code: 'unavailable', message: 'Källans svar kunde inte verifieras.' });
    const result = world({ malformedResult: true });
    await expect(
      result.registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-8' }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    await expect(
      result.registry.toolResult(hillevi, 'flows', { run: 'run-1', declaration: mailing }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    const digest = world({ wrongDigest: true });
    await expect(
      digest.registry.sendToolFile(hillevi, 'flows', {
        tool: 'mailing',
        slot: 'bilaga',
        name: 'brev.pdf',
        mediaType: 'application/pdf',
        bytes: PDF,
      }),
    ).rejects.toMatchObject({ code: 'unavailable' });
    const reported = [...start.refused, ...result.refused, ...digest.refused];
    expect(reported.length).toBeGreaterThan(0);
    for (const line of reported) expect(line).not.toContain('Hemlig');
  });
  test('the governance holds: a listing switched off is no tools, and a model never reaches a run', async () => {
    const { registry, calls } = world();
    registry.govern('flows', { ...openGovernance(), capabilities: { 'flows.tools': { enabled: false } } });
    expect(await registry.toolsListed(hillevi)).toEqual({ tools: [], complete: true });
    expect(registry.toolSources(hillevi)).toEqual([]);
    await expect(registry.toolDeclaration(hillevi, 'flows', 'mailing')).rejects.toMatchObject({ code: 'not-found' });
    await expect(
      registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-9' }),
    ).rejects.toMatchObject({ code: 'not-found' });
    registry.govern('flows', openGovernance());
    await expect(
      registry.startTool(
        hillevi,
        'flows',
        { declaration: mailing, values, operationId: 'op-9' },
        { caller: 'assistant' },
      ),
    ).rejects.toMatchObject({ code: 'not-found' });
    await expect(registry.toolResult(hillevi, 'flows', { run: 'run-1' }, { forModel: true })).rejects.toBeInstanceOf(
      CapabilityError,
    );
    expect(calls.filter(c => c.path !== '/clew/capabilities/flows.tools')).toEqual([]);
  });
  test("the person's own token travels beside the assertion on a run's routes when the manifest delegates", async () => {
    const { registry, calls } = world({}, m => (m.delegation = { audience: 'flows' }));
    const context = { delegate: async () => 'person-token' };
    const { run } = await registry.startTool(
      hillevi,
      'flows',
      { declaration: mailing, values, operationId: 'op-10' },
      context,
    );
    await registry.toolState(hillevi, 'flows', run, context);
    await registry.releaseTool(hillevi, 'flows', run, context);
    expect(calls.map(c => c.headers['x-clew-delegated-token'])).toEqual([
      'person-token',
      'person-token',
      'person-token',
    ]);
  });
});

describe('the profile reads are reached only through the tools entry points (D166 item 6)', () => {
  const persona = (actor: Actor): AuthenticatedContext => ({
    ...actor,
    organisationId: 'test',
    principal: { id: 'person:' + actor.id, kind: 'person' },
    capabilities: [],
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => ({ version: 'v1' }),
  });
  const reads = ['flows.tools', 'flows.tool', 'flows.toolResult'];
  test("a person's own read, a nested call and a callback find them as a name nobody registered", async () => {
    const { registry, calls } = world();
    // A connector that names the three reads in its `uses`, so that a callback of its reaches the lookup itself.
    registry.register({ id: 'snoop', kind: 'passthrough', source: 'Snoop', areas: [], capabilities: [], uses: reads });
    expect(registry.visible(hillevi, 'snoop')).toBe(true);
    const { run } = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-r' });
    const before = calls.length;
    const unknown = { code: 'not-found', message: UNKNOWN };
    for (const [name, input] of [
      ['flows.tools', {}],
      ['flows.tool', { tool: 'mailing' }],
      ['flows.toolResult', { run }],
    ] as const) {
      await expect(registry.run(hillevi, name, input)).rejects.toMatchObject(unknown);
      // Another connector that names it in its `uses`, as `POST /api/connectors/call` calls it.
      await expect(registry.clewFor(hillevi, {}, 'snoop').call(name, input)).rejects.toMatchObject(unknown);
      expect(registry.find(name)).toBeUndefined();
      expect(registry.findFor(hillevi, name)).toBeUndefined();
      expect(registry.allowed(hillevi, name)).toBeUndefined();
    }
    // `POST /api/cap/<name>`: the same refusal as for a capability that does not exist, word for word.
    const runCapability = capabilityRunner(registry);
    const asked = (await runCapability(persona(hillevi), 'flows.toolResult', { run }).catch(e => e)) as Error;
    const nothing = (await runCapability(persona(hillevi), 'flows.nothing', {}).catch(e => e)) as Error;
    expect([asked.name, asked.message, asked.cause]).toEqual([nothing.name, nothing.message, nothing.cause]);
    // The document route by the result read, as `Registry.document` reads a D79 document.
    await expect(
      registry.document(hillevi, {
        capability: 'flows.toolResult',
        input: { run },
        ref: run,
        revision: '1',
        document: 'brev',
        documentRevision: '1',
      }),
    ).rejects.toMatchObject(unknown);
    // Nothing of it reached the source.
    expect(calls.length).toBe(before);
  });
  test("they are in no listing of a connector's capabilities, and an administrator's switch still holds", () => {
    const { registry } = world();
    const listed = [
      ...registry.catalogueFor(hillevi).flatMap(c => c.capabilities.map(x => x.capability.name)),
      ...registry.capabilitiesFor(hillevi).map(c => c.capability.name),
      ...registry.views(hillevi).map(v => v.capability),
      ...registry.tools(hillevi).map(t => t.name),
      ...registry.menu(hillevi).map(m => m.capability),
    ];
    expect(listed.filter(name => reads.includes(name))).toEqual([]);
    // The connector still holds them, for the administration's page, and the tools entry points still reach them.
    expect(registry.connector('flows')!.capabilities.map(c => c.name)).toEqual(reads);
    expect(registry.toolSources(hillevi)).toEqual([{ connector: 'flows', source: 'Flödena' }]);
    registry.govern('flows', { ...openGovernance(), capabilities: { 'flows.tools': { enabled: false } } });
    expect(registry.toolSources(hillevi)).toEqual([]);
  });
  test('a document is PDF or Word, and of the media types its declaration answers, whenever it is fetched', async () => {
    const options: Options = {};
    const { registry, refused } = world(options);
    const { run } = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-m' });
    const ask = (declaration?: ToolDeclaration) =>
      registry.toolDocument(hillevi, 'flows', {
        run,
        revision: '1',
        document: 'brev',
        documentRevision: '1',
        ...(declaration ? { declaration } : {}),
      });
    // A second answer of the result read that names an SVG is never served, whoever asks.
    options.documentMedia = 'image/svg+xml';
    const svg = await ask(mailing).catch(e => e);
    expect(svg).toBeInstanceOf(ToolAnswerRefusedError);
    expect(svg.run).toBe(run);
    await expect(ask()).rejects.toBeInstanceOf(ToolAnswerRefusedError);
    // Word is a document Clew serves, but not for a declaration that answers PDF only.
    const word = 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' as const;
    options.documentMedia = word;
    await expect(ask(mailing)).rejects.toBeInstanceOf(ToolAnswerRefusedError);
    expect((await ask()).mediaType).toBe(word);
    // A declaration that answers no documents has none to fetch.
    await expect(ask({ ...mailing, answer: { kind: 'text' } })).rejects.toMatchObject({ code: 'not-found' });
    expect(refused).toEqual([
      'result refused: a document is neither PDF nor Word',
      'result refused: a document is neither PDF nor Word',
      'result refused: a document is of a media type the declaration does not answer',
    ]);
  });
  test('a result that no longer fits a tool published again since says so; one that never fitted is withheld with its run', async () => {
    const { registry } = world();
    const { run } = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-v' });
    const republished: ToolDeclaration = { ...mailing, version: '4', answer: { kind: 'text' } };
    const changed = await registry
      .toolResult(hillevi, 'flows', { run, declaration: republished, version: '3' })
      .catch(e => e);
    expect(changed).toBeInstanceOf(ToolChangedError);
    expect(changed.declaration).toEqual(republished);
    const withheld = await registry
      .toolResult(hillevi, 'flows', { run, declaration: { ...mailing, answer: { kind: 'text' } } })
      .catch(e => e);
    expect(withheld).toBeInstanceOf(ToolAnswerRefusedError);
    expect({ code: withheld.code, run: withheld.run }).toEqual({ code: 'unavailable', run });
  });
  test('a start whose answer Clew withholds names its run, so the caller can release it', async () => {
    const { registry, runs } = world({ malformedResult: true });
    const refused = await registry
      .startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-w' })
      .catch(e => e);
    expect(refused).toBeInstanceOf(ToolAnswerRefusedError);
    expect(runs.has(refused.run)).toBe(true);
    await registry.releaseTool(hillevi, 'flows', refused.run);
    expect(runs.get(refused.run)!.erased).toBe(true);
  });
});

describe('a start the source took carries its run on every refusal after it; one before it never does', () => {
  const ownRun = (error: unknown) => Object.getOwnPropertyDescriptor(error as object, 'run')?.value;
  test('a result Clew does not take, and an answer out of shape that still names a run, carry the run', async () => {
    const result = world({ malformedResult: true });
    const refused = await result.registry
      .startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-a1' })
      .catch(e => e);
    expect(refused).toBeInstanceOf(ToolAnswerRefusedError);
    expect(ownRun(refused)).toBe('run-1');
    const shape = world({ malformedStart: true });
    const malformed = await shape.registry
      .startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-a2' })
      .catch(e => e);
    expect(malformed).toBeInstanceOf(ToolAnswerRefusedError);
    expect(ownRun(malformed)).toBe('r');
    expect(shape.refused).toEqual(['start refused: the answer is not a ToolRunAnswer']);
  });
  test("the person's authority or the governance lost while the source answered: refused, with the run", async () => {
    const { registry } = world();
    let asked = 0;
    const expired = await registry
      .startTool(
        hillevi,
        'flows',
        { declaration: mailing, values, operationId: 'op-a3' },
        {
          authorize: async () => {
            if (++asked > 1) throw new Error('Sessionen har gått ut.');
            return { version: 'v1' };
          },
        },
      )
      .catch(e => e);
    expect(expired.message).toBe('Sessionen har gått ut.');
    expect(ownRun(expired)).toBe('run-1');
    // Switched off by an administrator while the start was answered: unknown to the person, the run still named.
    let refreshes = 0;
    registry.setRefresh(async () => {
      if (++refreshes === 2)
        registry.govern('flows', { ...openGovernance(), capabilities: { 'flows.tools': { enabled: false } } });
    });
    const off = await registry
      .startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-a4' })
      .catch(e => e);
    expect({ code: off.code, message: off.message, run: ownRun(off) }).toEqual({
      code: 'not-found',
      message: UNKNOWN,
      run: 'run-2',
    });
  });
  test('nothing started, nothing named: refused answers, a stale version, a connector the person may not use', async () => {
    const { registry } = world();
    const refusals = [
      await registry
        .startTool(hillevi, 'flows', { declaration: mailing, values: { rubrik: '' }, operationId: 'op-n1' })
        .catch(e => e),
      await registry
        .startTool(hillevi, 'flows', {
          declaration: { ...mailing, version: STALE_TOOL_VERSION },
          values,
          operationId: 'op-n2',
        })
        .catch(e => e),
      await registry
        .startTool(hillevi, 'flows', {
          declaration: mailing,
          values: { ...values, rubrik: 'Ogiltig' },
          operationId: 'op-n3',
        })
        .catch(e => e),
      await registry
        .startTool(hillevi, 'nowhere', { declaration: mailing, values, operationId: 'op-n4' })
        .catch(e => e),
    ];
    expect(refusals.map(e => e.constructor.name)).toEqual([
      'ToolRunError',
      'ToolChangedError',
      'ToolRunError',
      'CapabilityError',
    ]);
    for (const error of refusals) expect(Object.prototype.hasOwnProperty.call(error, 'run')).toBe(false);
  });
  test('beforeDispatch is awaited after every check and just before the start is sent; when it throws, nothing is', async () => {
    const { registry, calls } = world();
    const seen: string[] = [];
    await registry.startTool(hillevi, 'flows', {
      declaration: mailing,
      values,
      operationId: 'op-b1',
      beforeDispatch: async () => {
        seen.push(`before, ${calls.filter(c => c.path === TOOLS_RUN_ROUTE).length} sent`);
      },
    });
    expect(seen).toEqual(['before, 0 sent']);
    expect(calls.filter(c => c.path === TOOLS_RUN_ROUTE)).toHaveLength(1);
    const stop = new Error('Granskningsraden kunde inte skrivas.');
    await expect(
      registry.startTool(hillevi, 'flows', {
        declaration: mailing,
        values,
        operationId: 'op-b2',
        beforeDispatch: async () => {
          throw stop;
        },
      }),
    ).rejects.toBe(stop);
    // Refused by Clew's own checks: never called.
    let called = false;
    await registry
      .startTool(hillevi, 'flows', {
        declaration: mailing,
        values: {},
        operationId: 'op-b3',
        beforeDispatch: async () => {
          called = true;
        },
      })
      .catch(() => undefined);
    expect(called).toBe(false);
    expect(calls.filter(c => c.path === TOOLS_RUN_ROUTE)).toHaveLength(1);
  });
});

describe('a running run says how far it has come (D166, amended 2026-12-03)', () => {
  const steps = (states: number) => ({ done: Math.min(states, 2), of: 3, label: `Steg ${Math.min(states, 2) + 1}` });
  test('a progress in shape passes through the start and the state unchanged, and nothing of it is reported', async () => {
    const { registry, refused } = world({ startState: 'running', progress: steps });
    const started = await registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-p1' });
    expect(started).toEqual({ run: 'run-1', state: 'running', progress: { done: 0, of: 3, label: 'Steg 1' } });
    expect(await registry.toolState(hillevi, 'flows', 'run-1')).toEqual({
      state: 'running',
      progress: { done: 0, of: 3, label: 'Steg 1' },
    });
    expect(refused).toEqual([]);
    // A source that sends none changes nothing.
    const quiet = world({ startState: 'running' });
    expect(
      await quiet.registry.startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-p2' }),
    ).toEqual({ run: 'run-1', state: 'running' });
  });
  test('a progress beside done, a hostile label or more steps done than there are is refused, with the run', async () => {
    const cases: Array<[Options, string]> = [
      [
        { startState: 'running', doneAfterStates: 1, progressWhenDone: { done: 3, of: 3 } },
        'progress only while the run is running',
      ],
      [
        { startState: 'running', progress: () => ({ done: 0, of: 3, label: 'Läser\u0007texten' }) },
        "a progress is out of the profile's shape",
      ],
      [
        { startState: 'running', progress: () => ({ done: 0, of: 3, label: 'x'.repeat(121) }) },
        "a progress is out of the profile's shape",
      ],
      [
        { startState: 'running', progress: () => ({ done: 0, of: 3, label: '' }) },
        "a progress is out of the profile's shape",
      ],
      [
        { startState: 'running', progress: () => ({ done: 4, of: 3 }) },
        'a progress says more steps are done than it has',
      ],
      [{ startState: 'running', progress: () => ({ done: 0, of: 51 }) }, "a progress is out of the profile's shape"],
    ];
    for (const [options, reason] of cases) {
      const { registry, refused } = world(options);
      // The state is asked about the run the in-test source made: the start went through or was itself refused.
      const start = await registry
        .startTool(hillevi, 'flows', { declaration: mailing, values, operationId: 'op-p3' })
        .catch(e => e);
      const asked = start instanceof Error ? start : await registry.toolState(hillevi, 'flows', 'run-1').catch(e => e);
      expect({ reason, refusal: asked instanceof ToolAnswerRefusedError, run: asked.run }).toEqual({
        reason,
        refusal: true,
        run: 'run-1',
      });
      expect(refused.at(-1)).toMatch(
        new RegExp(`(start|state) refused: ${reason.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}$`),
      );
    }
  });
});

describe("the installation's assertion on the files route (D166 item 11)", () => {
  test('binds the bytes and the file claim there, and refuses either anywhere else or the route without them', async () => {
    const authority = await testAuthority(secret);
    const claim = { tool: 'mailing', slot: 'bilaga', name: 'brev.pdf', mediaType: 'application/pdf' };
    const bytes = new Uint8Array([0, 1, 2, 255]);
    const token = await authority.assert('flows', hillevi, ['calendar.today'], [], {
      path: TOOLS_FILES_ROUTE,
      body: bytes,
      file: claim,
      callback: false,
    });
    expect(decodeJwt(token)).toMatchObject({
      path: TOOLS_FILES_ROUTE,
      body: createHash('sha256').update(bytes).digest('base64url'),
      file: claim,
    });
    expect(decodeJwt(token).callback).toBeUndefined();
    const refused = (binding: object) =>
      expect(authority.assert('flows', hillevi, [], [], binding as never)).rejects.toThrow(/files route/);
    await refused({ path: TOOLS_FILES_ROUTE, body: bytes });
    await refused({ path: TOOLS_FILES_ROUTE, body: '{}', file: claim });
    await refused({ path: TOOLS_RUN_ROUTE, body: '{}', file: claim });
    await refused({ path: TOOLS_RUN_ROUTE, body: bytes });
    await refused({ path: TOOLS_FILES_ROUTE, body: bytes, file: { ...claim, name: '../brev.pdf' } });
  });
});

describe('the conformance check of the tools profile (D166 item 12)', () => {
  const check = (options: Options = {}) => {
    const source = service(options);
    const fetch: FetchLike = (input, init) => source.handle(new Request(input, init));
    return checkConnector({
      url: 'http://flows',
      id: 'flows',
      key: secret,
      assert,
      assertForeign: async actor =>
        (await testAuthority('another-installation')).assert('flows', actor, [], [], { path: '/x', body: '' }),
      fetch,
      toolWait: { pollMs: 5, limitMs: 300 },
    }).then(report => ({ report, source }));
  };
  const fails = (report: Awaited<ReturnType<typeof checkConnector>>) =>
    report.findings.filter(f => f.level === 'fail').map(f => f.text);
  /** The runs the check's manager, who ran the tool, released: the other person's attempt is no release. */
  const released = (source: ReturnType<typeof service>) =>
    source.calls
      .filter(c => c.path === '/clew/tools/run/release' && c.claims.actor.id === 'check-manager')
      .map(c => c.body.run);
  test('an honest source passes every case, and every run the check started is released', async () => {
    const { report, source } = await check();
    expect(fails(report)).toEqual([]);
    const texts = report.findings.map(f => f.text);
    for (const said of [
      'tools: the listing as manager is a SourceToolsOutput with 2 tools',
      'tools: a start repeated with the same operation id gave the same run',
      'tools: a start with a version that is not the published one is refused invalid, and nothing runs',
      "tools: the operation id of a start, repeated from the check's other person, is refused invalid",
      'tools: the operation id of a start, repeated with other values, is refused invalid',
      'tools: the document of the result of mailing is served to its starter, as described',
      "tools: the run answers not-found to the check's other person, its state, its result, its document and its release alike, and their release erased nothing",
      'tools: a released run that is not kept answers not-found: its state, its result and its document',
    ])
      expect(texts).toContain(said);
    expect(report.items.filter(i => i.group === 'surfaces' && i.label === 'Verktyg').map(i => i.level)).toEqual([
      'ok',
      'ok',
      'ok',
    ]);
    expect([...source.runs.values()].every(r => r.erased)).toBe(true);
    // The kept tool with a model is never run by the check.
    expect([...source.runs.values()].map(r => r.tool)).toEqual(['mailing']);
  });
  test.each([
    [{ overBounds: true }, /declaration of mailing refused/],
    [{ newRunOnRepeat: true }, /gave another run/],
    [{ looseOperations: true }, /repeated from the check's other person, was answered with the first run/],
    [{ ignoreVersion: true }, /with the version "clew-check-stale-version" ran/],
    [{ answerOthers: true }, /another person asked about the run/],
    [{ othersRelease: true }, /a release by anyone but the starter erases nothing/],
    [{ keepAfterRelease: true }, /after its release its state was answered/],
    [{ servedAfterRelease: true }, /after its release its result was answered; its document was served/],
    [{ malformedResult: true }, /result refused: the declaration answers documents/],
  ] as Array<[Options, RegExp]>)('a source that breaks a case fails it (%o)', async (options, expected) => {
    const { report, source } = await check(options);
    expect(fails(report).some(f => expected.test(f))).toBe(true);
    expect(report.ok).toBe(false);
    // Nothing is left behind that the check could release: a run of the kept tool, run when the mailing's declaration
    // is refused, stays by design.
    if (!options.keepAfterRelease)
      expect([...source.runs.values()].filter(r => !r.erased && r.tool === 'mailing').map(r => r.id)).toEqual([]);
  });
  test('a source that lists only kept tools has a kept one run, without a model, and every case but the erasure checked', async () => {
    const { report, source } = await check({ onlyKept: true, startState: 'running', doneAfterStates: 2 });
    expect(fails(report)).toEqual([]);
    expect(report.ok).toBe(true);
    const texts = report.findings.map(f => f.text);
    for (const said of [
      'tools: the check runs notes, a tool that is kept (no tool that is not kept and takes no file is listed), takes no file and has no model step',
      'tools: a start repeated with the same operation id gave the same run',
      'tools: a start with a version that is not the published one is refused invalid, and nothing runs',
      "tools: the operation id of a start, repeated from the check's other person, is refused invalid",
      "tools: the run answers not-found to the check's other person, its state, its result and its release alike, and their release erased nothing",
      'tools: the result of notes is text, as declared',
      'tools: the release of the kept run of notes was answered 2xx',
      'tools: skipped "a released run answers not-found": notes is kept, so its runs stay in the source by design',
      "tools: the check's run run-1 of the kept tool notes stays in the source after the check",
    ])
      expect(texts).toContain(said);
    expect(texts).not.toContain('tools: a released run that is not kept answers not-found');
    // One run of the tool without a model, released and left in the source as it keeps it.
    expect([...source.runs.values()].map(r => [r.tool, r.state, r.erased])).toEqual([['notes', 'done', false]]);
    expect(released(source)).toEqual(['run-1']);
    const row = report.items.filter(i => i.group === 'surfaces' && i.label === 'Verktyg').at(-1)!;
    expect(row.level).toBe('warn');
    expect(row.description).toContain('Kontrollens körning finns kvar i systemet.');
  });
  test('a run that says how far it has come, in shape and never going back, passes; one that says nothing passes too', async () => {
    const { report } = await check({
      onlyKept: true,
      startState: 'running',
      doneAfterStates: 3,
      progress: (n: number) => ({ done: Math.min(n, 2), of: 3, label: 'Steg' }),
    });
    expect(fails(report)).toEqual([]);
    expect(report.findings.map(f => f.text)).toContain(
      'tools: the run of notes said how far it had come in 3 of 3 running answers, in shape and never going back',
    );
    const quiet = await check({ onlyKept: true, startState: 'running', doneAfterStates: 2 });
    expect(fails(quiet.report)).toEqual([]);
    expect(quiet.report.findings.map(f => f.text)).toContain(
      'tools: the run of notes says nothing of how far it has come, which is allowed',
    );
  });
  test("a kept run that does not end in the check's time is a note, not a failure, and is still released", async () => {
    const { report, source } = await check({ onlyKept: true, startState: 'running' });
    expect(fails(report)).toEqual([]);
    expect(report.findings.map(f => f.text)).toContain(
      'tools: the run of notes did not end within 0.3 s; its result is not read',
    );
    expect(released(source)).toEqual(['run-1']);
  });
  test.each([
    [{ newRunOnRepeat: true }, /gave another run/],
    [{ ignoreVersion: true }, /with the version "clew-check-stale-version" ran/],
    [{ answerOthers: true }, /another person asked about the run/],
    [{ refuseRelease: true }, /releasing the kept run of notes: .*; answer a release with 2xx/],
    [{ looseOperations: true }, /repeated with other values, was answered with the first run/],
    [
      { startState: 'running', doneAfterStates: 4, progress: (n: number) => ({ done: n === 2 ? 0 : 1, of: 3 }) },
      /went back from 1 to 0 steps done/,
    ],
    [
      { startState: 'running', doneAfterStates: 4, progress: (n: number) => ({ done: 0, of: n > 1 ? 4 : 3 }) },
      /changed its number of steps from 3 to 4/,
    ],
    [
      { startState: 'running', doneAfterStates: 2, progressWhenDone: { done: 3, of: 3 } },
      /state refused: progress only while the run is running/,
    ],
    [
      { startState: 'running', progress: () => ({ done: 0, of: 3, label: ' Läser texten' }) },
      /start refused: a progress is out of the profile's shape/,
    ],
  ] as Array<[Options, RegExp]>)(
    'a source of kept tools that breaks a case fails it (%o)',
    async (broken, expected) => {
      const { report } = await check({ onlyKept: true, ...broken });
      expect(fails(report).some(f => expected.test(f))).toBe(true);
      expect(report.ok).toBe(false);
    },
  );
});
