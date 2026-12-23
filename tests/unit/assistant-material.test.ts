import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, Thread, TurnEvent } from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  CapabilityError,
  openGovernance,
  type Capability,
  type Connector,
} from '../../packages/connectors/src/index';
import {
  WORKBENCH_FILE_ENDINGS,
  WORKBENCH_BYTES_MAX,
  type WorkbenchInspection,
} from '../../packages/contracts/src/workbench';
import { InputError } from '../../apps/server/src/context';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { threadAccess } from '../../apps/server/src/threads/access';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { TOOL_BUDGET } from '../../apps/server/src/assistant/catalogue';
import { TOOL_STEPS, type ModelGenerate, type ToolCallRecord } from '../../apps/server/src/assistant/model';
import {
  handleOf,
  INSPECTION_CHARS_TOLD,
  inspectionTold,
  keptName,
  MATERIAL_STEPS,
  MATERIAL_TURN_MS,
  QUERY_CHARS_TOLD,
  QUERY_ROWS_TOLD,
  resultTold,
} from '../../apps/server/src/assistant/material';
import { NO_WORKBENCH, workingSet } from '../../apps/server/src/assistant/workingset';
import { Registry } from '../registry';
import { workbenchDouble } from '../workbench-double';

/**
 * The working material of a conversation (D176 item 5) end to end in the process: a file handed in, a turn that brings
 * it, a read too long for the model kept as a table, the model's three tools over both, a chart drawn under the answer
 * and read again, and what is kept and recorded of each. The workbench is a double behind the real transport and
 * registry; the model is one the test plays, calling the tools as the SDK would. What is asserted besides the behaviour
 * is what is never kept: no audit row, log line or stored field outside the conversation's material holds a file's
 * name, a query, or a value of a table.
 */
const T0 = '2026-12-12T08:00:00.000Z';
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id === 'hillevi' ? 'Hillevi Berg' : 'Hassan Ali',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
  organisationId: 'sundsvall',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  async authorize() {
    return { version: 'v1' };
  },
});
const hillevi = persona('hillevi');
const hassan = persona('hassan');
const CSV = new TextEncoder().encode('namn,antal\nA,1\nB,2\nC,3\n');
const FILE = 'Budget 2026.csv';
const SQL = 'SELECT sum(antal) AS summa FROM t';
const INPUT = { type: 'object', properties: {}, additionalProperties: false } as never;
/** Ids as Clew's own are: UUIDs, as a space must be. */
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

/** The invoices of a finance system: `rows` of them, each with a property no view draws. */
const finance = (rows: () => number, extra: Capability[] = []): Connector => ({
  id: 'ekonomi',
  kind: 'passthrough',
  source: 'Ekonomisystemet',
  areas: [],
  protocol: 1,
  capabilities: [
    {
      name: 'ekonomi.fakturor',
      kind: 'read',
      title: 'Fakturor',
      description: 'Fakturor som väntar på attest.',
      input: INPUT,
      output: { type: 'object' } as never,
      model: true,
      scope: {},
      view: {
        kind: 'table',
        title: 'leverantor',
        fields: [
          { key: 'leverantor', label: 'Leverantör' },
          { key: 'belopp', label: 'Belopp', format: 'number' },
          { key: 'status', label: 'Status', format: 'status' },
        ],
      },
      run: async () => ({
        rows: Array.from({ length: rows() }, (_, i) => ({
          leverantor: `Leverantör ${i + 1}`,
          belopp: 1000 + i,
          status: 'closed',
          intern: 'Hemlig anteckning',
        })),
      }),
    },
    ...extra,
  ],
});

type Tool = { execute: (input: unknown, options: unknown) => Promise<any> };
/** The options the SDK hands a tool's execute in a step: that step's messages, by their count. */
const inStep = (n: number) => ({ messages: Array.from({ length: n }, () => ({})) });
type Request = Parameters<ModelGenerate>[0];
interface Seen {
  system?: string;
  tools?: string[];
  request?: Request;
  outputs: Array<{ name: string; output: any }>;
  /** What the turn carried before each call: the tools of the step and how many steps may call tools. */
  before: Array<{ name: string; step: string[]; steps: number }>;
}
const seen = (): Seen => ({ outputs: [], before: [] });
/** A model that makes the calls the test scripts, in order, one step each, and answers `text`. */
const model =
  (calls: Array<[string, unknown]>, text: string, s: Seen): ModelGenerate =>
  async request => {
    s.system = request.system;
    s.tools = Object.keys(request.tools);
    s.request = request;
    const records: ToolCallRecord[] = [];
    let step = 1;
    for (const [name, input] of calls) {
      s.before.push({
        name,
        step: request.stepTools ? request.stepTools(step - 1) : Object.keys(request.tools),
        steps: request.toolSteps ? request.toolSteps() : TOOL_STEPS,
      });
      const output = await (request.tools[name] as Tool).execute(input, inStep(step));
      s.outputs.push({ name, output });
      records.push({ capability: name.replace('__', '.'), input: input as Record<string, unknown>, output });
      step += 2;
    }
    request.onText?.(text);
    return { text, toolCalls: records };
  };

function world(
  options: {
    generate?: ModelGenerate;
    /** Whether the administrator lets the invoices be computed on. */
    compute?: boolean;
    rows?: number;
    /** The person has no workbench: none is registered. */
    noWorkbench?: boolean;
    queryRows?: number;
    extra?: Connector[];
    materialReadMs?: number;
  } = {},
) {
  const registry = new Registry();
  const wb = workbenchDouble(options.queryRows !== undefined ? { queryRows: options.queryRows } : {});
  if (!options.noWorkbench) registry.register(wb.connector());
  const counts = { rows: options.rows ?? 150 };
  registry.register(finance(() => counts.rows));
  for (const c of options.extra ?? []) registry.register(c);
  if (options.compute !== false)
    registry.govern('ekonomi', { ...openGovernance(), capabilities: { 'ekonomi.fakturor': { compute: true } } });
  const store = memoryThreadStore();
  const logs: unknown[][] = [];
  let n = 0;
  const deps = {
    store,
    registry,
    ...assistantFunctions({ registry }),
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () =>
        options.generate
          ? { id: 'open-model', title: 'Öppen modell', providerId: 'llm', tools: true, generate: options.generate }
          : undefined,
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(T0),
    ids: () => uuid(++n),
    log: (...args: unknown[]) => void logs.push(args),
    materialReadMs: options.materialReadMs ?? 500,
  } satisfies AssistantDeps;
  return {
    registry,
    wb,
    store,
    logs,
    counts,
    assistant: assistantUsecases(deps),
    material: workingSet(deps),
  };
}
type World = ReturnType<typeof world>;
const handIn = (w: World, name = FILE, space?: string, as = hillevi) =>
  w.material.handIn(as, { ...(space ? { space } : {}), name, mediaType: 'text/csv', bytes: CSV });
const auditOf = (w: World, action: string) => w.store.audit.filter(a => a.action === action);
/** Everything kept of a conversation besides its material and its text: what must never name a file, a query or a cell. */
const keptBesides = (thread: Thread) =>
  JSON.stringify(
    thread.messages.map(m => {
      const { material: _material, view: _view, ...meta } = m.meta ?? {};
      return meta;
    }),
  );
const failsWith = async (promise: Promise<unknown>, code: string, message?: string) => {
  const error = await promise.then(
    () => undefined,
    e => e,
  );
  expect(error).toBeInstanceOf(CapabilityError);
  expect((error as CapabilityError).code).toBe(code as never);
  if (message) expect((error as Error).message).toBe(message);
};

describe('a file handed to the assistant (D176 item 5)', () => {
  test('is offered, put in a new space as the person, answered without its checksum, and its audit row names its size and checksum, never its name or space', async () => {
    const w = world();
    expect(w.material.offer(hillevi)).toEqual({ endings: [...WORKBENCH_FILE_ENDINGS], maxBytes: WORKBENCH_BYTES_MAX });
    const { space, item } = await handIn(w);
    expect(space).toMatch(/^[0-9a-f-]{36}$/);
    expect(item).toEqual({
      ref: 'item-1',
      kind: 'file',
      name: FILE,
      size: CSV.byteLength,
      rows: 3,
      columns: 2,
      expires: '2026-12-12T10:00:00.000Z',
    });
    expect('sha256' in item).toBe(false);
    expect(w.wb.puts[0]).toMatchObject({ actor: 'hillevi', claim: { space, kind: 'file', name: FILE } });
    const [row] = auditOf(w, 'conversation.material.added');
    expect(row).toMatchObject({ actor: 'person:hillevi', subject: 'person:hillevi', at: T0 });
    expect(row!.details).toEqual({
      connector: 'wb',
      kind: 'file',
      size: CSV.byteLength,
      sha256: expect.stringMatching(/^[0-9a-f]{64}$/),
      rows: 3,
      columns: 2,
    });
    expect(JSON.stringify(row)).not.toContain('Budget');
    expect(JSON.stringify(row)).not.toContain(space);
    // A second file goes to the space named, and the space holds both.
    await handIn(w, 'Utfall.csv', space);
    expect((await w.material.held(hillevi, space)).items.map(i => i.name)).toEqual([FILE, 'Utfall.csv']);
    // Another person's space holds nothing for them, as one that does not exist.
    expect((await w.material.held(hassan, space)).items).toEqual([]);
  });
  test('a file the workbench cannot read, or of another kind, is refused in Swedish and recorded nowhere', async () => {
    const w = world();
    await failsWith(
      w.material.handIn(hillevi, {
        name: 'rapport.csv',
        mediaType: 'text/csv',
        bytes: new TextEncoder().encode('%PDF-1.7'),
      }),
      'invalid',
      'Filen går inte att läsa som en tabell.',
    );
    await failsWith(handIn(w, 'rapport.pdf'), 'invalid', 'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).');
    expect(auditOf(w, 'conversation.material.added')).toEqual([]);
  });
  test('a person with no workbench is offered nothing, and a file is refused', async () => {
    const w = world({ noWorkbench: true });
    expect(w.material.offer(hillevi)).toBeUndefined();
    await failsWith(handIn(w), 'not-found', NO_WORKBENCH);
  });
  test('an item removed is released as the person, with an audit row that names its kind and never its name', async () => {
    const w = world();
    const { space, item } = await handIn(w);
    await w.material.remove(hillevi, { space, item: item.ref });
    expect((await w.material.held(hillevi, space)).items).toEqual([]);
    const [row] = auditOf(w, 'conversation.material.removed');
    expect(row!.details).toEqual({ connector: 'wb', kind: 'file' });
  });
  test('a workbench that does not answer is said so', async () => {
    const w = world();
    const { space } = await handIn(w);
    w.wb.state.down = true;
    await failsWith(w.material.held(hillevi, space), 'unavailable', 'Arbetsmaterialet går inte att nå just nu.');
    await failsWith(handIn(w), 'unavailable', 'Arbetsmaterialet går inte att nå just nu.');
  });
});

describe('a turn with the files a question brings (D176 item 5)', () => {
  test('the question keeps its files, the prompt names each by a handle, the model looks and counts by the handle, and only counts are recorded', async () => {
    const s = seen();
    const w = world({
      compute: false,
      generate: model(
        [
          ['clew__inspect', { table: 'budget_2026' }],
          ['clew__query', { table: 'budget_2026', sql: SQL }],
        ],
        'Summan är 6.',
        s,
      ),
    });
    const { space, item } = await handIn(w);
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Vad blir summan?', material: space },
      { emit: e => events.push(e) },
    );
    // The question carries its file, by its ref and name.
    expect(turn.thread.messages[0]!.meta?.material).toEqual({
      space,
      items: [{ ref: item.ref, kind: 'file', name: FILE, rows: 3 }],
    });
    // The prompt names the table by its handle, as material, with the rules for it; never its ref or its space.
    expect(s.system).toContain('Arbetsmaterial i samtalet (tabellernas namn och vad de är):');
    expect(s.system).toContain('- budget_2026: filen "Budget 2026.csv" som personen lämnade, 3 rader, 2 kolumner');
    expect(s.system).toContain('- Titta på en tabell med clew__inspect innan du ställer den första frågan till den.');
    expect(s.system).toContain('- Behöver frågan uppgifter ur flera system eller flera läsningar');
    expect(s.system).not.toContain(space);
    expect(s.system).not.toContain(item.ref);
    // The three tools are carried from the first step, with the material's bound of steps.
    expect(s.before[0]!.step).toEqual(expect.arrayContaining(['clew__inspect', 'clew__query', 'clew__chart']));
    expect(s.before[0]!.steps).toBe(MATERIAL_STEPS);
    // The handle is resolved on the server: the workbench is asked the ref in the space.
    const asked = w.wb.calls.filter(c => /inspect|query/.test(c.path)).map(c => c.body.input);
    expect(asked).toEqual([
      { space, item: item.ref },
      { space, item: item.ref, sql: SQL },
    ]);
    expect(s.outputs[0]!.output).toMatchObject({
      tabell: 'budget_2026',
      rader: 3,
      kolumner: [{ name: 'namn' }, { name: 'antal' }],
    });
    expect(s.outputs[1]!.output).toEqual({ kolumner: ['n'], rader: [[3]], antal: 1 });
    // The steps the person saw, in full words.
    const steps = events.flatMap(e => (e.type === 'step' ? [`${e.step.status}: ${e.step.title}`] : []));
    expect(steps).toEqual([
      'running: Tittar på Budget 2026.csv',
      'complete: Tittade på Budget 2026.csv',
      'running: Räknar på Budget 2026.csv',
      'complete: Räknade på Budget 2026.csv',
    ]);
    // The answer keeps what was done, by kind and ref; no tool call, no query.
    const answer = turn.thread.messages[1]!.meta!;
    expect(answer.materialSteps).toEqual([
      { kind: 'inspect', items: [item.ref] },
      { kind: 'query', items: [item.ref] },
    ]);
    expect(answer.toolCalls).toBeUndefined();
    expect(answer.material).toBeUndefined();
    expect(answer.modelCall).toMatchObject({ toolSteps: MATERIAL_STEPS, turnMs: MATERIAL_TURN_MS });
    expect(answer.basis?.connectors).toContain('wb');
    // The turn's audit row counts, and names nothing.
    const [row] = auditOf(w, 'conversation.asked');
    expect(row!.details!.material).toEqual({ files: 1, inspected: 1, queries: 1 });
    expect(row!.details!.tools).toEqual([]);
    const recorded = JSON.stringify(w.store.audit) + JSON.stringify(w.logs) + keptBesides(turn.thread);
    for (const never of ['SELECT', 'Budget', 'summa', space, 'budget_2026']) expect(recorded).not.toContain(never);
  });
  test('a query’s answer reaches the model bounded, and a problem of the engine reaches the model alone', async () => {
    const s = seen();
    const w = world({
      compute: false,
      queryRows: 400,
      generate: model(
        [
          ['clew__query', { table: 'budget_2026', sql: 'SELECT * FROM t' }],
          ['clew__query', { table: 'budget_2026', sql: 'SELECT hemlig FROM t' }],
        ],
        'Klart.',
        s,
      ),
    });
    const { space } = await handIn(w);
    const turn = await w.assistant.converse(hillevi, { text: 'Visa raderna', material: space });
    const told = s.outputs[0]!.output;
    expect(told.rader).toHaveLength(QUERY_ROWS_TOLD);
    expect(told.antal).toBe(400);
    expect(told.notering).toContain(`Bara de ${QUERY_ROWS_TOLD} första av 400 raderna lämnas till dig.`);
    expect(s.outputs[1]!.output).toEqual({
      problem: 'Kolumnen "hemlig" finns inte i tabellen t.',
      notering: 'Rätta frågan och försök igen.',
    });
    expect(turn.thread.messages[1]!.meta!.materialSteps).toEqual([
      { kind: 'query', items: ['item-1'] },
      { kind: 'query', items: ['item-1'], failed: true },
    ]);
    expect(auditOf(w, 'conversation.asked')[0]!.details!.material).toEqual({ files: 1, queries: 1 });
    expect(JSON.stringify(w.store.audit) + JSON.stringify(w.logs)).not.toContain('hemlig');
  });
  test('a question mended and asked again is one step, in the place of the attempt that failed', async () => {
    const s = seen();
    const w = world({
      compute: false,
      generate: model(
        [
          ['clew__query', { table: 'budget_2026', sql: 'SELECT hemlig FROM t' }],
          ['clew__query', { table: 'budget_2026', sql: 'SELECT sum(belopp) FROM t' }],
        ],
        'Klart.',
        s,
      ),
    });
    const { space } = await handIn(w);
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Summera', material: space },
      { emit: e => events.push(e) },
    );
    expect(s.outputs[0]!.output.problem).toBe('Kolumnen "hemlig" finns inte i tabellen t.');
    // The person saw one step: it failed, ran again under the same id and ended well.
    const shown = events.flatMap(e => (e.type === 'step' && e.step.capability === 'clew.query' ? [e.step] : []));
    expect(new Set(shown.map(step => step.id)).size).toBe(1);
    expect(shown.map(step => `${step.status}: ${step.title}`)).toEqual([
      'running: Räknar på Budget 2026.csv',
      'error: Kunde inte räkna på Budget 2026.csv',
      'running: Räknar på Budget 2026.csv',
      'complete: Räknade på Budget 2026.csv',
    ]);
    // The answer read again says the step once, as it ended; the audit row counts the question that was answered.
    expect(turn.thread.messages[1]!.meta!.materialSteps).toEqual([{ kind: 'query', items: ['item-1'] }]);
    expect(auditOf(w, 'conversation.asked')[0]!.details!.material).toEqual({ files: 1, queries: 1 });
  });
  test('a name the material does not hold is answered with the names it does, and nothing is asked', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([['clew__inspect', { table: 'okand' }]], 'Ingen sådan.', s) });
    const { space } = await handIn(w);
    await w.assistant.converse(hillevi, { text: 'Titta', material: space });
    expect(s.outputs[0]!.output).toEqual({
      problem: 'Det finns ingen tabell som heter "okand". Tabellerna i arbetsmaterialet heter: budget_2026.',
    });
    expect(w.wb.calls.filter(c => /inspect/.test(c.path))).toEqual([]);
  });
  test('a later turn finds the conversation’s material by its first message, without the question naming it; an item gone is left out and said gone', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([], 'Här.', s) });
    const { space, item } = await handIn(w);
    const first = await w.assistant.converse(hillevi, { text: 'Här är filen', material: space });
    // A second file, handed in to the conversation's space before the next question.
    const second = await handIn(w, 'Utfall 2025.csv', space);
    await w.assistant.converse(hillevi, { text: 'Och den här', conversationId: first.conversationId });
    expect(s.system).toContain('- budget_2026: filen "Budget 2026.csv"');
    expect(s.system).toContain('- utfall_2025: filen "Utfall 2025.csv"');
    const thread = (await threadAccess(w.store, w.registry).read(hillevi, first.conversationId))!;
    expect(thread.messages[2]!.meta?.material).toEqual({
      space,
      items: [{ ref: second.item.ref, kind: 'file', name: 'Utfall 2025.csv', rows: 3 }],
    });
    // The first file expires: the conversation says it is gone, and the next turn does not offer it.
    w.wb.expire('hillevi', space, item.ref);
    expect(await w.material.ofConversation(hillevi, first.conversationId)).toEqual({
      space,
      items: [expect.objectContaining({ ref: second.item.ref })],
      gone: [{ ref: item.ref, kind: 'file', name: FILE, rows: 3 }],
    });
    await w.assistant.converse(hillevi, { text: 'Och nu?', conversationId: first.conversationId });
    expect(s.system).not.toContain('budget_2026');
    expect(s.system).toContain('- utfall_2025:');
  });
  test('deleting a file withholds the answer and its paraphrase from model history, but leaves the transcript', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([], 'Budgeten är 498 kronor.', s) });
    const { space, item } = await handIn(w);
    const { conversationId } = await w.assistant.converse(hillevi, { text: 'Här är filen', material: space });
    const next = await w.assistant.converse(hillevi, { text: 'Upprepa', conversationId });
    expect(JSON.stringify(s.request!.messages)).toContain('498');
    expect(next.thread.messages[3]!.meta?.basis?.material).toEqual([item.ref]);
    await w.material.remove(hillevi, { space, item: item.ref });
    const after = await w.assistant.converse(hillevi, { text: 'Igen?', conversationId });
    expect(JSON.stringify(s.request!.messages)).not.toContain('498');
    expect(
      s.request!.messages.filter(m => m.role === 'assistant' && String(m.content).includes('inte lämnas')),
    ).toHaveLength(2);
    expect(s.system).not.toContain(FILE);
    expect(after.thread.messages[1]!.body).toContain('498');
  });
  test('moving to a new unit with a new authorization version closes the conversation and its material', async () => {
    const w = world({ generate: model([], 'Budgeten är 498 kronor.', seen()) });
    const { space } = await handIn(w);
    const { conversationId } = await w.assistant.converse(hillevi, { text: 'Här', material: space });
    const moved = {
      ...hillevi,
      unitId: 'vård',
      authorizationVersion: 'v2',
      authorize: async () => ({ version: 'v2' }),
    };
    expect(await threadAccess(w.store, w.registry).read(moved, conversationId)).toBeUndefined();
    await failsWith(w.material.ofConversation(moved, conversationId), 'not-found');
    expect(await w.material.ofConversation(hillevi, conversationId)).toBeDefined();
  });
  test('another person can neither read a conversation’s material nor bring its space to a question of their own', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([], 'Inget.', s) });
    const { space } = await handIn(w);
    const mine = await w.assistant.converse(hillevi, { text: 'Här', material: space });
    await failsWith(w.material.ofConversation(hassan, mine.conversationId), 'not-found', 'Samtalet finns inte.');
    const theirs = await w.assistant.converse(hassan, { text: 'Och jag?', material: space });
    expect(theirs.thread.messages[0]!.meta?.material).toBeUndefined();
    expect(s.system).not.toContain('Arbetsmaterial i samtalet');
    // A conversation without material has none.
    expect(await w.material.ofConversation(hassan, theirs.conversationId)).toBeUndefined();
  });
  test('a workbench that does not answer at the turn’s start leaves the turn to answer, and the model is told in one line', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([], 'Det går inte just nu.', s) });
    const { space } = await handIn(w);
    w.wb.state.down = true;
    const turn = await w.assistant.converse(hillevi, { text: 'Summan?', material: space });
    expect(turn.answer.body).toBe('Det går inte just nu.');
    expect(s.system).toContain(
      '- Arbetsmaterialet i samtalet går inte att nå just nu. Gäller frågan det: säg att det inte går att räkna på det just nu, och gissa aldrig.',
    );
    expect(s.tools).not.toContain('clew__inspect');
  });
  test('a workbench that answers too slowly at the turn’s start is the same as one that does not answer', async () => {
    const s = seen();
    const w = world({ compute: false, materialReadMs: 30, generate: model([], 'Senare.', s) });
    const { space } = await handIn(w);
    w.wb.state.materialDelayMs = 300;
    await w.assistant.converse(hillevi, { text: 'Summan?', material: space });
    expect(s.system).toContain('- Arbetsmaterialet i samtalet går inte att nå just nu.');
  });
});

describe('a read too long for the model, kept as a table (D176 item 5)', () => {
  const read = (): [string, unknown] => ['ekonomi__fakturor', {}];
  test('is put whole under the view’s labels, the model is told its handle, the tools come in the next step, and the answer keeps the table', async () => {
    const s = seen();
    const w = world({
      generate: model([read(), read(), ['clew__query', { table: 'fakturor', sql: SQL }]], 'Summan är räknad.', s),
    });
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Hur mycket väntar på attest?' },
      { emit: e => events.push(e) },
    );
    // One put, of every row, as JSON Lines under the view's labels and nothing the view does not draw.
    expect(w.wb.puts).toHaveLength(1);
    const put = w.wb.puts[0]!;
    expect(put.claim).toMatchObject({
      kind: 'table',
      name: 'Fakturor · Ekonomisystemet',
      mediaType: 'application/x-ndjson',
    });
    const lines = new TextDecoder()
      .decode(put.bytes)
      .trim()
      .split('\n')
      .map(l => JSON.parse(l));
    expect(lines).toHaveLength(150);
    expect(lines[0]).toEqual({ Leverantör: 'Leverantör 1', Belopp: 1000, Status: 'Stängd' });
    expect(new TextDecoder().decode(put.bytes)).not.toContain('Hemlig anteckning');
    // The model is told the handle in place of the cut note; the same read again is kept once.
    const reading = s.outputs[0]!.output;
    expect(reading.antal).toBe(150);
    expect(reading.notering).toBe(
      'Svaret är för långt för dig. Alla 150 rader finns i arbetsmaterialet som tabellen fakturor. Räkna på dem med clew__inspect och clew__query, inte på raderna här.',
    );
    expect(s.outputs[1]!.output.notering).toBe(reading.notering);
    // Before the keep the material's tools are not carried and the bound is the ordinary one; after it, they are.
    expect(s.before[0]!.step).not.toContain('clew__query');
    expect(s.before[0]!.steps).toBe(TOOL_STEPS);
    expect(s.before[2]!.step).toEqual(expect.arrayContaining(['clew__inspect', 'clew__query', 'clew__chart']));
    expect(s.before[2]!.steps).toBe(MATERIAL_STEPS);
    expect(s.outputs[2]!.output).toEqual({ kolumner: ['n'], rader: [[150]], antal: 1 });
    // The answer keeps the table; the space is a new one, made by Clew.
    const answer = turn.thread.messages[1]!.meta!;
    expect(answer.material).toEqual({
      space: put.claim.space,
      items: [
        {
          ref: 'item-1',
          kind: 'table',
          name: 'Fakturor · Ekonomisystemet',
          rows: 150,
          origin: { connector: 'ekonomi', capability: 'ekonomi.fakturor' },
        },
      ],
    });
    expect(answer.materialSteps).toEqual([
      { kind: 'keep', items: ['item-1'] },
      { kind: 'query', items: ['item-1'] },
    ]);
    expect(turn.thread.messages[0]!.meta?.material).toBeUndefined();
    const kept = events.find(e => e.type === 'step' && e.step.capability === 'clew.keep');
    expect(kept).toMatchObject({
      step: { title: 'Sparade Fakturor från Ekonomisystemet som arbetsmaterial (150 rader)', status: 'complete' },
    });
    expect(auditOf(w, 'conversation.asked')[0]!.details!.material).toEqual({
      kept: [{ capability: 'ekonomi.fakturor', rows: 150 }],
      queries: 1,
    });
    expect(answer.modelCall).toMatchObject({ toolSteps: MATERIAL_STEPS, turnMs: MATERIAL_TURN_MS });
    const recorded = JSON.stringify(w.store.audit) + JSON.stringify(w.logs) + keptBesides(turn.thread);
    for (const never of ['Leverantör 1', 'SELECT', 'Hemlig']) expect(recorded).not.toContain(never);
    // The next turn offers the table by the same handle.
    await w.assistant.converse(hillevi, { text: 'Och per leverantör?', conversationId: turn.conversationId });
    expect(s.system).toContain(
      '- fakturor: tabell sparad från läsningen "Fakturor" i Ekonomisystemet, 150 rader, 3 kolumner',
    );
  });
  test('reads kept in the same step share one new space, and the same read twice is put once', async () => {
    const orders: Capability = {
      name: 'ekonomi.ordrar',
      kind: 'read',
      title: 'Ordrar',
      description: 'Ordrar.',
      input: INPUT,
      output: { type: 'object' } as never,
      model: true,
      scope: {},
      view: { kind: 'list', title: 'nr', fields: [{ key: 'nr', label: 'Nummer' }] },
      run: async () => ({ rows: Array.from({ length: 120 }, (_, i) => ({ nr: `O-${i}` })) }),
    };
    const outputs: any[] = [];
    const generate: ModelGenerate = async request => {
      const call = (name: string) => (request.tools[name] as Tool).execute({}, inStep(1));
      outputs.push(
        ...(await Promise.all([call('ekonomi__fakturor'), call('ekonomi__fakturor'), call('ekonomi__ordrar')])),
      );
      request.onText?.('Båda.');
      return { text: 'Båda.', toolCalls: [] };
    };
    const registry = new Registry();
    const wb = workbenchDouble();
    registry.register(wb.connector());
    registry.register(finance(() => 150, [orders]));
    registry.govern('ekonomi', {
      ...openGovernance(),
      capabilities: { 'ekonomi.fakturor': { compute: true }, 'ekonomi.ordrar': { compute: true } },
    });
    let n = 0;
    const assistant = assistantUsecases({
      store: memoryThreadStore(),
      registry,
      ...assistantFunctions({ registry }),
      calendar: {} as AssistantDeps['calendar'],
      models: {
        resolve: async () => ({ id: 'm', title: 'M', providerId: 'llm', tools: true, generate }),
        health: { available: () => true, mark: () => undefined },
      },
      clock: () => new Date(T0),
      ids: () => uuid(++n),
      log: () => undefined,
    });
    const turn = await assistant.converse(hillevi, { text: 'Fakturor och ordrar?' });
    // Two reads in one step are kept in whichever order they answer.
    expect(wb.puts.map(p => p.claim.name).sort()).toEqual(['Fakturor · Ekonomisystemet', 'Ordrar · Ekonomisystemet']);
    expect(new Set(wb.puts.map(p => p.claim.space)).size).toBe(1);
    expect(outputs[0].notering).toContain('tabellen fakturor');
    expect(outputs[1].notering).toContain('tabellen fakturor');
    expect(outputs[2].notering).toContain('tabellen ordrar');
    expect(turn.thread.messages[1]!.meta!.material!.items.map(i => i.name).sort()).toEqual([
      'Fakturor · Ekonomisystemet',
      'Ordrar · Ekonomisystemet',
    ]);
  });
  test('a read the administrator has not let be computed on is cut as before, and nothing is put', async () => {
    const s = seen();
    const w = world({ compute: false, generate: model([read()], 'De första.', s) });
    const turn = await w.assistant.converse(hillevi, { text: 'Fakturorna?' });
    expect(w.wb.puts).toEqual([]);
    expect(s.outputs[0]!.output.notering).toBe(
      'Bara de 100 första raderna lämnas till dig. Säg det om svaret gäller alla 150.',
    );
    expect(s.tools).not.toContain('clew__query');
    expect(s.system).not.toContain('Arbetsmaterial');
    expect(turn.thread.messages[1]!.meta!.material).toBeUndefined();
    expect(turn.thread.messages[1]!.meta!.modelCall?.toolSteps).toBeUndefined();
  });
  test('a put that fails leaves the read as it was', async () => {
    const s = seen();
    const w = world({ generate: model([read()], 'De första.', s) });
    w.wb.state.putFails = true;
    const turn = await w.assistant.converse(hillevi, { text: 'Fakturorna?' });
    expect(s.outputs[0]!.output.notering).toBe(
      'Bara de 100 första raderna lämnas till dig. Säg det om svaret gäller alla 150.',
    );
    expect(turn.thread.messages[1]!.meta!.material).toBeUndefined();
    expect(turn.thread.messages[1]!.meta!.materialSteps).toBeUndefined();
    expect(auditOf(w, 'conversation.asked')[0]!.details!.material).toBeUndefined();
  });
  test('a read that fits the model is not kept', async () => {
    const s = seen();
    const w = world({ rows: 20, generate: model([read()], 'Tjugo.', s) });
    await w.assistant.converse(hillevi, { text: 'Fakturorna?' });
    expect(w.wb.puts).toEqual([]);
    expect(s.outputs[0]!.output.rader).toHaveLength(20);
  });
  test('a file and a kept table are counted on together, each by its own name', async () => {
    const s = seen();
    const w = world({
      generate: model(
        [
          read(),
          [
            'clew__query',
            { table: 'budget_2026', with: [{ table: 'fakturor' }], sql: 'SELECT count(*) FROM t, fakturor' },
          ],
        ],
        'Räknat.',
        s,
      ),
    });
    const { space, item } = await handIn(w);
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Jämför', material: space },
      { emit: e => events.push(e) },
    );
    // The kept table goes to the conversation's space, beside the file.
    expect(w.wb.puts[1]!.claim.space).toBe(space);
    const query = w.wb.calls.find(c => c.path.endsWith('.query'))!.body.input;
    expect(query).toEqual({
      space,
      item: item.ref,
      with: [{ item: 'item-2', as: 'fakturor' }],
      sql: 'SELECT count(*) FROM t, fakturor',
    });
    expect(
      events.some(
        e => e.type === 'step' && e.step.title === 'Räknade på Budget 2026.csv och Fakturor · Ekonomisystemet',
      ),
    ).toBe(true);
    expect(turn.thread.messages[0]!.meta!.material!.items.map(i => i.ref)).toEqual([item.ref]);
    expect(turn.thread.messages[1]!.meta!.material!.items.map(i => i.ref)).toEqual(['item-2']);
    expect(turn.thread.messages[1]!.meta!.materialSteps).toContainEqual({ kind: 'query', items: [item.ref, 'item-2'] });
  });
});

describe('a chart the model draws of the material (D176 item 5)', () => {
  const chart = (sql: string, title: string, kind = 'bars'): [string, unknown] => [
    'clew__chart',
    { table: 'budget_2026', sql, title, kind },
  ];
  test('stands under the answer as the read that draws it again, the last one drawn, and the person may read it again', async () => {
    const s = seen();
    const w = world({
      compute: false,
      generate: model(
        [chart('SELECT namn, antal FROM t', 'Första'), chart('SELECT namn, antal FROM t', 'Antal per namn', 'lines')],
        'Se diagrammet.',
        s,
      ),
    });
    const { space, item } = await handIn(w);
    const turn = await w.assistant.converse(hillevi, { text: 'Rita det', material: space });
    expect(s.outputs[1]!.output).toMatchObject({
      ritat: true,
      kategorier: ['A', 'B', 'C'],
      serier: [{ namn: 'Antal', värden: [1, 2, 3] }],
    });
    const meta = turn.thread.messages[1]!.meta!;
    expect(meta.view).toEqual({
      capability: 'wb.lines',
      input: { space, item: item.ref, sql: 'SELECT namn, antal FROM t', title: 'Antal per namn' },
      title: 'Antal per namn',
      source: 'Räknebordet',
      declared: true,
    });
    expect(meta.viewRows).toBeUndefined();
    expect(turn.view?.capability).toBe('wb.lines');
    expect(turn.shape).toBe('vy');
    // The answer stays the person's to read: its access names the chart's read, which they may run again.
    expect(meta.access!.capabilities).toContain('wb.lines');
    expect(await threadAccess(w.store, w.registry).read(hillevi, turn.conversationId)).toBeDefined();
    const again = await w.registry.run<{ series: unknown }>(audiencedActorOf(hillevi), 'wb.lines', meta.view!.input);
    expect(again.series).toMatchObject({ categories: ['A', 'B', 'C'] });
    // A chart's table that has expired is not drawn again: the read is refused as not found.
    w.wb.expire('hillevi', space, item.ref);
    await failsWith(w.registry.run(audiencedActorOf(hillevi), 'wb.lines', meta.view!.input), 'not-found');
    const [row] = auditOf(w, 'conversation.asked');
    expect(row!.details!.material).toEqual({ files: 1, charts: 2 });
    expect(row!.details!.view).toBe('wb.lines');
    expect(JSON.stringify(w.store.audit)).not.toContain('SELECT');
  });
  test('a chart the engine cannot draw reaches the model as its problem, and no view is kept', async () => {
    const s = seen();
    const w = world({
      compute: false,
      generate: model([chart('SELECT hemlig FROM t', 'Hemligt')], 'Det gick inte.', s),
    });
    const { space } = await handIn(w);
    const turn = await w.assistant.converse(hillevi, { text: 'Rita', material: space });
    expect(s.outputs[0]!.output).toEqual({
      problem: 'Kolumnen "hemlig" finns inte.',
      notering: 'Rätta frågan och försök igen.',
    });
    expect(turn.thread.messages[1]!.meta!.view).toBeUndefined();
    expect(turn.thread.messages[1]!.meta!.materialSteps).toEqual([{ kind: 'chart', items: ['item-1'], failed: true }]);
  });
  test('a chart whose query would not fit where it is drawn again is refused before it is drawn', async () => {
    const s = seen();
    const w = world({
      compute: false,
      generate: model([chart('SELECT ' + '"å",'.repeat(1300) + ' 1 FROM t', 'Långt')], 'Nej.', s),
    });
    const { space } = await handIn(w);
    await w.assistant.converse(hillevi, { text: 'Rita', material: space });
    expect(s.outputs[0]!.output.problem).toMatch(/för lång/);
    expect(w.wb.calls.filter(c => c.path.endsWith('.bars'))).toEqual([]);
  });
});

describe('a person without a workbench (D176 item 5)', () => {
  test('has no tool of the material, no line of it in the prompt, and a long read cut as before', async () => {
    const s = seen();
    const w = world({ noWorkbench: true, generate: model([['ekonomi__fakturor', {}]], 'De första.', s) });
    const turn = await w.assistant.converse(hillevi, { text: 'Fakturorna?', material: uuid(99) });
    expect(s.tools!.filter(t => /inspect|query|chart/.test(t))).toEqual([]);
    expect(s.system).not.toContain('Arbetsmaterial');
    expect(s.outputs[0]!.output.notering).toBe(
      'Bara de 100 första raderna lämnas till dig. Säg det om svaret gäller alla 150.',
    );
    expect(turn.thread.messages[0]!.meta?.material).toBeUndefined();
    expect(turn.thread.messages[1]!.meta!.modelCall?.toolSteps).toBeUndefined();
  });
});

describe('the tool budget with the material’s tools (D176 items 4 and 5)', () => {
  test('a person with many reads is carried at most the budget, the material’s three tools counted among them', async () => {
    const many: Connector[] = Array.from({ length: 30 }, (_, i) => ({
      id: `sys${i}`,
      kind: 'passthrough',
      source: `System ${i}`,
      areas: [],
      protocol: 1,
      capabilities: [
        {
          name: `sys${i}.rader`,
          kind: 'read',
          title: `Rader ${i}`,
          description: 'Rader.',
          input: INPUT,
          output: { type: 'object' } as never,
          model: true,
          scope: {},
          run: async () => ({ rows: [] }),
        },
      ],
    }));
    const s = seen();
    const w = world({
      compute: false,
      extra: many,
      generate: model([['clew__inspect', { table: 'budget_2026' }]], 'Ja.', s),
    });
    const { space } = await handIn(w);
    const turn = await w.assistant.converse(hillevi, { text: 'Titta', material: space });
    const first = s.before[0]!.step;
    expect(first.length).toBeLessThanOrEqual(TOOL_BUDGET);
    expect(first).toEqual(expect.arrayContaining(['clew__inspect', 'clew__query', 'clew__chart', 'clew__find']));
    const call = turn.thread.messages[1]!.meta!.modelCall!;
    expect(call.tools).toBeLessThanOrEqual(TOOL_BUDGET);
    expect(call.indexed).toBeGreaterThan(0);
  });
});

describe('the names the model asks the material by (D176 item 5)', () => {
  test('a file by its name without its ending, a table by its read’s title; letters without accents, unique, never t', () => {
    const taken = new Set<string>();
    const add = (name: string, kind: 'file' | 'table') => {
      const h = handleOf(name, kind, taken);
      taken.add(h);
      return h;
    };
    expect(add('Budget 2026.xlsx', 'file')).toBe('budget_2026');
    expect(add('Budget 2026.csv', 'file')).toBe('budget_2026_2');
    expect(add('Fakturor · Ekonomisystemet', 'table')).toBe('fakturor');
    expect(add('Årsöversikt för förvaltningen', 'table')).toBe('arsoversikt_for_forvaltninge');
    expect(add('2025.csv', 'file')).toBe('tabell_2025');
    expect(add('t.csv', 'file')).toBe('tabell_t');
    expect(add('§§.csv', 'file')).toBe('tabell');
    for (const h of taken) expect(h).toMatch(/^[a-z][a-z0-9_]{0,30}$/);
    expect(keptName('Fakturor/leverantörer', 'Ekonomi')).toBe('Fakturor-leverantörer · Ekonomi');
  });
});

describe('what the model is told of a query’s answer and of a table (D176 item 5)', () => {
  type Cell = string | number | boolean | null;
  /** What the model is handed is the answer as JSON: measured as that, never as text. */
  const size = (value: unknown) => JSON.stringify(value).length;
  const told = (columns: string[], rows: Cell[][], truncated = false) =>
    resultTold({ columns, rows, ...(truncated ? { truncated: true as const } : {}) });
  /** `n` different names of `length` characters each, filled out with `fill`. */
  const names = (n: number, length: number, fill = 'x') =>
    Array.from({ length: n }, (_, i) => `k${i}_`.padEnd(length, fill));
  const ones = (columns: string[]) => columns.map(() => 1);
  const tooWide = (columns: number, rows: string) =>
    `Svaret har för många eller för långa kolumnnamn för att lämnas till dig: ${columns} kolumner och ${rows}. Välj färre kolumner i frågan, eller ge dem kortare namn med as.`;

  test('a small answer comes back whole: every column, every row, and no note', () => {
    const rows: Cell[][] = [
      ['Skönsmons skola', 12.5],
      ['Hemtjänst Centrum', null],
    ];
    expect(told(['enhet', 'summa'], rows)).toEqual({ kolumner: ['enhet', 'summa'], rader: rows, antal: 2 });
  });

  test('names that do not fit even without a row give no name and no row: how many columns and rows, and to ask for fewer', () => {
    // The review's reproduction: 200 different names of 200 characters and one row of ones, 40 794 characters before.
    const columns = names(200, 200);
    const answer = told(columns, [ones(columns)]);
    expect(answer).toEqual({ antal: 1, notering: tooWide(200, '1 rad') });
    expect(size(answer)).toBeLessThanOrEqual(QUERY_CHARS_TOLD);
    // An empty answer, and one the engine cut, are told the same way.
    expect(told(columns, [])).toEqual({ antal: 0, notering: tooWide(200, '0 rader') });
    expect(
      told(
        columns,
        Array.from({ length: 500 }, () => ones(columns)),
        true,
      ),
    ).toEqual({ antal: 500, notering: tooWide(200, 'fler än 500 rader') });
  });

  test('a name is measured as JSON writes it: quotes, backslashes and control characters take more room than as text', () => {
    // 20 names of 200 characters are 4 000 characters as text, which would fit; written as JSON they are three times that.
    const columns = names(20, 200, '"\\\u0001\n');
    expect(columns.join('').length).toBeLessThan(QUERY_CHARS_TOLD);
    expect(told(columns, [])).toEqual({ antal: 0, notering: tooWide(20, '0 rader') });
    // Letters beyond ASCII are written as they are, and take no more room.
    const swedish = names(20, 200, 'åäö');
    expect(told(swedish, [ones(swedish)])).toEqual({ kolumner: swedish, rader: [ones(swedish)], antal: 1 });
  });

  test('names that just fit without a row are given, and one character more they are not', () => {
    /** `n` names of 200 characters and a last one as long as makes the answer without a row the limit exactly. */
    const fitted = (n: number, rows: Cell[][]) => {
      const first = names(n, 200);
      const last = 1 + QUERY_CHARS_TOLD - size(told([...first, 'y'], rows));
      expect(last).toBeGreaterThan(0);
      expect(last).toBeLessThanOrEqual(200);
      return [...first, 'y'.repeat(last)];
    };
    const longer = (columns: string[]) => [...columns.slice(0, -1), columns.at(-1)! + 'y'];
    // An empty answer.
    const empty = fitted(29, []);
    expect(size(told(empty, []))).toBe(QUERY_CHARS_TOLD);
    expect(told(empty, [])).toEqual({ kolumner: empty, rader: [], antal: 0 });
    expect(told(longer(empty), [])).toEqual({ antal: 0, notering: tooWide(30, '0 rader') });
    // A row that never fits: the names are given without it, and the note says so.
    const huge: Cell[][] = [Array.from({ length: 29 }, () => 'v'.repeat(500))];
    const named = fitted(28, huge);
    const answer = told(named, huge);
    expect(size(answer)).toBe(QUERY_CHARS_TOLD);
    expect(answer).toMatchObject({ kolumner: named, rader: [], antal: 1 });
    expect(answer.notering).toContain('Bara de 0 första av 1 raderna lämnas till dig.');
    expect(told(longer(named), huge)).toEqual({ antal: 1, notering: tooWide(29, '1 rad') });
  });

  test('rows shorter than the note a cut adds come back whole, though the answer without them would not fit', () => {
    const first = names(29, 200);
    const last = 1 + QUERY_CHARS_TOLD - size(told([...first, 'y'], [ones([...first, 'y'])]));
    const columns = [...first, 'y'.repeat(last)];
    const answer = told(columns, [ones(columns)]);
    expect(size(answer)).toBe(QUERY_CHARS_TOLD);
    expect(answer).toEqual({ kolumner: columns, rader: [ones(columns)], antal: 1 });
  });

  test('whatever the answer, what the model is told of it is never longer than the limit', () => {
    // A generator of the test's own, seeded, so that a failure is the same in every run.
    let state = 0x2545f491;
    const random = () => {
      state ^= state << 13;
      state ^= state >>> 17;
      state ^= state << 5;
      return (state >>> 0) / 2 ** 32;
    };
    const upTo = (n: number) => Math.floor(random() * (n + 1));
    const alphabet = ['a', 'Å', ' ', '.', '"', '\\', '\u0000', '\n', '\u001f', '😀'];
    const text = (length: number) => Array.from({ length }, () => alphabet[upTo(alphabet.length - 1)]).join('');
    const cell = (): Cell => {
      const kind = upTo(3);
      if (kind === 0) return null;
      if (kind === 1) return upTo(1_000_000) / 100;
      if (kind === 2) return random() < 0.5;
      return text(random() < 0.1 ? 600 : upTo(20));
    };
    const shapes = new Set<string>();
    for (let run = 0; run < 200; run++) {
      const columns = Array.from({ length: upTo(200) }, (_, i) => `${i}` + text(upTo(199)));
      const rows = Array.from({ length: upTo(60) }, () => columns.map(cell));
      const answer = told(columns, rows, random() < 0.2);
      expect(size(answer)).toBeLessThanOrEqual(QUERY_CHARS_TOLD);
      if ('kolumner' in answer) {
        expect(answer.kolumner).toEqual(columns);
        expect(answer.rader.length).toBeLessThanOrEqual(QUERY_ROWS_TOLD);
        shapes.add(answer.rader.length < rows.length ? 'cut' : 'whole');
      } else shapes.add('too wide');
    }
    expect([...shapes].sort()).toEqual(['cut', 'too wide', 'whole']);
  });

  test('a table whose names do not fit, with no row to leave out, is told the columns that fit and how many more, within its limit', () => {
    const inspection = (columns: WorkbenchInspection['columns']): WorkbenchInspection => ({
      name: 'Rader',
      rows: 3,
      columns,
      sample: [],
    });
    const columns = names(200, 200, '"\\\u0001\n').map(name => ({ name, type: 'VARCHAR' }));
    const answer = inspectionTold('rader', inspection(columns));
    expect(size(answer)).toBeLessThanOrEqual(INSPECTION_CHARS_TOLD);
    const shown = answer.kolumner.length;
    expect(shown).toBeGreaterThan(0);
    expect(answer.kolumner).toEqual(columns.slice(0, shown));
    expect(answer.notering).toBe(`Tabellen har ${200 - shown} kolumner till som inte får plats här.`);
    // A column whose profile alone is longer than the limit: none is shown, and the note counts it.
    const long = { name: 'kommentar', type: 'VARCHAR', min: '\u0000'.repeat(4000), max: '\u0001'.repeat(4000) };
    const lone = inspectionTold('rader', inspection([long]));
    expect(lone).toEqual({
      tabell: 'rader',
      rader: 3,
      kolumner: [],
      exempel: [],
      notering: 'Tabellen har 1 kolumn till som inte får plats här.',
    });
  });
});

test('closing computation removes a saved table while uploaded files are still usable', async () => {
  const s = seen();
  let first = true;
  const w = world({
    generate: async req => {
      const f = first
        ? model([['ekonomi__fakturor', {}]], 'Första', s)
        : model(
            [
              ['clew__query', { table: 'fakturor', sql: SQL }],
              ['clew__query', { table: 'budget_2026', sql: SQL }],
            ],
            'Andra',
            s,
          );
      first = false;
      return f(req);
    },
  });
  const { space } = await handIn(w);
  const a = await w.assistant.converse(hillevi, { text: 'Fakturorna?', material: space });
  expect(w.wb.puts.filter(p => p.claim.kind === 'table')).toHaveLength(1);
  w.registry.govern('ekonomi', openGovernance());
  expect(w.registry.mayCompute('ekonomi', 'ekonomi.fakturor')).toBe(false);
  await w.assistant.converse(hillevi, { text: 'Hur många?', conversationId: a.conversationId });
  expect(s.outputs[1]?.output.problem).toContain('Det finns ingen tabell');
  expect(s.outputs[2]?.output.rader).toBeDefined();
  expect(w.wb.calls.filter(c => c.path.includes('query'))).toHaveLength(1);
});

test('retry identifies the space and files even after expiry, and excludes concurrent uploads', async () => {
  const s = seen();
  const w = world({ compute: false, generate: model([], 'Svar för A', s) });
  const a = await handIn(w, 'A.csv');
  const b = await handIn(w, 'B.csv', a.space);
  const c = await handIn(w, 'C.csv');
  const input = { text: 'Vad är totalen?', turn: 'material-identity', material: a.space, materialRefs: [a.item.ref] };
  const x = await w.assistant.converse(hillevi, input);
  expect(x.thread.messages[0]?.meta?.material?.items.map(i => i.name)).toEqual(['A.csv']);
  expect(s.system).not.toContain('B.csv');
  await expect(w.assistant.converse(hillevi, { ...input, material: c.space })).rejects.toBeInstanceOf(InputError);
  await expect(w.assistant.converse(hillevi, { ...input, materialRefs: [b.item.ref] })).rejects.toBeInstanceOf(
    InputError,
  );
  w.wb.expire('hillevi', a.space, a.item.ref);
  expect((await w.assistant.converse(hillevi, input)).conversationId).toBe(x.conversationId);
  const next = { text: 'Och den här?', conversationId: x.conversationId };
  await expect(
    w.assistant.converse(hillevi, { ...next, material: c.space, materialRefs: [c.item.ref] }),
  ).rejects.toBeInstanceOf(InputError);
  await expect(
    w.assistant.converse(hillevi, { ...next, material: a.space, materialRefs: [a.item.ref] }),
  ).rejects.toBeInstanceOf(InputError);
  await expect(w.assistant.converse(hillevi, { ...next, materialRefs: [b.item.ref] })).rejects.toBeInstanceOf(
    InputError,
  );
  const result = await w.assistant.converse(hillevi, { ...next, material: a.space, materialRefs: [b.item.ref] });
  expect(result.thread.messages[2]?.meta?.material?.items.map(i => i.name)).toEqual(['B.csv']);
});

test('a joined table loses computation access at dispatch, even if it was in the prompt', async () => {
  const s = seen();
  let first = true;
  const w = world({
    generate: async req => {
      if (first) {
        first = false;
        return model([['ekonomi__fakturor', {}]], 'Första', s)(req);
      }
      w.registry.setRefresh(async () => {
        w.registry.govern('ekonomi', openGovernance());
      });
      return model(
        [
          [
            'clew__query',
            { table: 'budget_2026', with: [{ table: 'fakturor' }], sql: 'SELECT count(*) FROM t, fakturor' },
          ],
        ],
        'Inget svar.',
        s,
      )(req);
    },
  });
  const { space } = await handIn(w);
  const a = await w.assistant.converse(hillevi, { text: 'Fakturorna?', material: space });
  await w.assistant.converse(hillevi, { text: 'Jämför', conversationId: a.conversationId });
  expect(s.system).toContain('- fakturor:');
  expect(s.outputs[1]?.output).toHaveProperty('error');
  expect(w.wb.calls.some(c => c.path.endsWith('.query'))).toBe(false);
});
