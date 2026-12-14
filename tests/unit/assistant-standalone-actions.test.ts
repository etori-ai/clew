import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { ASSISTANT_ACTOR, type AuthenticatedContext, type TurnEvent } from '../../packages/contracts/src/index';
import { audiencedActorOf, openGovernance, type ExecuteResult } from '../../packages/connectors/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { memoryProjection } from '../../apps/server/src/threads/adapters/projection-memory';
import { cardDecisions } from '../../apps/server/src/threads/usecases/decisions';
import { startedCards } from '../../apps/server/src/threads/usecases/started';
import { aloneUsecase } from '../../apps/server/src/threads/usecases/alone';
import { STARTED_ACTION } from '../../apps/server/src/threads/domain';
import { entityActionUsecases } from '../../apps/server/src/modules/entities/actions';
import { executionUsecases } from '../../apps/server/src/modules/executions/usecases';
import { memoryExecutionStore } from '../../apps/server/src/modules/executions/adapters/memory';
import type { ExecutionSource } from '../../apps/server/src/modules/executions/model';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import type { ModelGenerate, ToolCallRecord } from '../../apps/server/src/assistant/model';
import { fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * An action that stands by itself (D176 item 3, the `action` row) as Clew's assistant reaches it: found as data with
 * `clew.find` by its title and what it does, never a model tool; prepared with `clew.prepare` by its id and the values
 * the person gave, which starts its work item through the person's own start (`EntityActions.startAlone`) with nothing
 * sent and the values in the item's draft; and, under an administrator's rule (D176 item 8), decided by the server as
 * the person through the ledger. The development stack's deviation system runs in process over the protocol
 * (`tests/fixture-connectors.ts`): its "Rapportera avvikelse" declares that "Ta tillbaka" undoes it for ten minutes.
 */
const T0 = '2026-12-12T08:00:00.000Z';
const anna: AuthenticatedContext = {
  id: 'anna',
  name: 'Anna Lindqvist',
  unitId: 'unit-skola',
  unitLabel: 'Bergsåkers skola',
  role: 'employee',
  userName: 'anna',
  organisationId: 'poc',
  principal: { id: 'person:anna', kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
};
const ID = 'action:incidents.report';
const said = { title: 'Trasig stol', text: 'Stolen i sal 3 gick sönder när jag satte mig.' };
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);

type Tool = { execute: (input: unknown, options: unknown) => Promise<any> };
const inStep = (n: number) => ({ messages: Array.from({ length: n }, () => ({})) });
interface Seen {
  system?: string;
  tools: string[][];
  outputs: Array<{ name: string; output: any }>;
}
const seen = (): Seen => ({ tools: [], outputs: [] });
/** A model that makes the calls the test scripts, in order, one step each, and answers `text`. */
const model =
  (calls: Array<[string, unknown]>, text: string, s: Seen): ModelGenerate =>
  async request => {
    s.system = request.system;
    s.tools.push(Object.keys(request.tools));
    const records: ToolCallRecord[] = [];
    let step = 1;
    for (const [name, input] of calls) {
      const tool = request.tools[name] as Tool | undefined;
      if (!tool) throw new Error(`The model was not given ${name}`);
      const output = await tool.execute(input, inStep(step));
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
    governance?: Partial<ReturnType<typeof openGovernance>>;
    pages?: AssistantDeps['pages'];
  } = {},
) {
  let now = Date.parse(T0),
    n = 0;
  const clock = () => new Date(now);
  const ids = () => `id-${++n}`;
  const fixtures = fixtureConnectors({ only: ['incidents'], clock });
  const registry = new Registry();
  registry.register(fixtures.connectors[0]!);
  registry.govern('incidents', { ...openGovernance(), ...options.governance });
  const threads = memoryThreadStore();
  let ledger: ReturnType<typeof memoryExecutionStore>;
  const projection = memoryProjection(threads, { execution: id => ledger.read(id) });
  ledger = memoryExecutionStore({ projection });
  // As `composition/executions.ts`: the registry validates, and executes with the operation id.
  const source: ExecutionSource = {
    async authorize(p, operation, input) {
      const found = await registry.validate(audiencedActorOf(p), operation, input);
      return {
        connector: found.connector.id,
        safety: found.capability.execution ?? { strategy: 'manual' },
        needsSession: false,
      };
    },
    current: async () => anna,
    execute: (p, e) => registry.run<ExecuteResult>(audiencedActorOf(p), e.operation, e.payload, { operationId: e.id }),
    lookup: async () => {
      throw new Error('No lookup in this scenario');
    },
  };
  const executions = executionUsecases({
    assistantMandate: async () => true,
    store: ledger,
    source,
    clock,
    ids: () => `exec-${++n}`,
    digest: sha,
  });
  const read = (p: AuthenticatedContext, id: string) => threads.readThread(p.id, id);
  const run = (p: AuthenticatedContext, name: string, input: unknown) => registry.run(audiencedActorOf(p), name, input);
  const decisions = cardDecisions({ read, registry, run, approve: executions.approve, clock, done: executions.doneOn });
  const started = startedCards({ store: threads, registry, run, digest: sha, clock, ids });
  // As `composition/index.ts` binds the assistant's port: the actions dialog's own use case, about nobody.
  const entity = entityActionUsecases({
    open: async () => undefined,
    standalone: async p => registry.standaloneActions(audiencedActorOf(p)),
    start: started.startCard,
    decide: (p, threadId, answers) => decisions.act(p, threadId, STARTED_ACTION, undefined, undefined, answers),
    effect: decisions.effectFor,
    clock,
  });
  /** The durable workflow of every decision on its way, as the engine would run it. */
  const progress = async () => {
    for (const { thread } of threads.dump()) {
      const e = thread.execution;
      if (e && ['pending', 'running'].includes(e.state)) await executions.progress(e.id);
    }
  };
  const logs: unknown[][] = [];
  const assistant = assistantUsecases({
    store: threads,
    registry,
    ...assistantFunctions({ registry, start: started.startCard }),
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () =>
        options.generate
          ? { id: 'open-model', title: 'Öppen modell', providerId: 'llm', tools: true, generate: options.generate }
          : undefined,
      health: { available: () => true, mark: () => undefined },
    },
    clock,
    ids,
    log: (...args: unknown[]) => void logs.push(args),
    ...(options.pages ? { pages: options.pages } : {}),
    actions: {
      list: async p => (await entity.standalone(p)).actions,
      start: (p, capability, values, by) => entity.startAlone(p, capability, values, { by }),
    },
    alone: aloneUsecase({
      read,
      registry,
      rule: (connector, capability) => registry.aloneRule(connector, capability),
      act: decisions.act,
      clock,
      // The turn waits between two reads of the item; meanwhile the engine runs the decision's workflow.
      pause: progress,
    }),
  } satisfies AssistantDeps);
  const reports = () => fixtures.states.incidents!.get('reports', []) as Array<{ ref: string; title: string }>;
  const items = () => threads.dump().filter(x => x.thread.kind === 'pushed');
  return {
    registry,
    threads,
    ledger,
    decisions,
    assistant,
    reports,
    items,
    logs,
    progress,
    read,
    advance: (ms: number) => {
      now += ms;
    },
  };
}
const prepare = (values?: Record<string, unknown>): [string, unknown] => [
  'clew__prepare',
  { tool: ID, ...(values ? { values } : {}) },
];
const find: [string, unknown] = ['clew__find', { query: 'rapportera avvikelse' }];

describe('an action that stands by itself, found and prepared by the assistant (D176 item 3)', () => {
  test('found as data with what it asks, never a tool; prepared, its item waits for the person with the draft', async () => {
    const s = seen();
    const w = world({
      generate: model(
        [
          find,
          prepare(),
          ['clew__prepare', { tool: 'action:incidents.withdraw', values: { refs: 'incidents:dev:2026-1200' } }],
          prepare({ ...said, place: 'Sal 3' }),
        ],
        'Jag har förberett rapporten.',
        s,
      ),
    });
    const before = w.reports().length;
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      anna,
      { text: 'Rapportera en avvikelse: stolen i sal 3 gick sönder' },
      { emit: e => events.push(e) },
    );
    // The search answers the action by its id, its name, its system and what it asks: data, never a tool.
    expect(s.outputs[0]!.output).toMatchObject({
      åtgärder: [
        {
          id: ID,
          namn: 'Rapportera avvikelse',
          system: 'Avvikelsesystemet',
          frågar: [
            { nyckel: 'title', fält: 'Rubrik', krävs: true },
            { nyckel: 'text', fält: 'Vad hände', krävs: true },
          ],
        },
      ],
      note: expect.stringContaining('förbered den med clew__prepare'),
    });
    // With its id alone, what it asks, and nothing is started.
    expect(s.outputs[1]!.output).toMatchObject({ åtgärd: 'Rapportera avvikelse', note: expect.any(String) });
    // An execute that does not stand by itself is no action the assistant may prepare, whatever id the model writes.
    expect(s.outputs[2]!.output).toEqual({ prepared: false, note: expect.stringContaining('finns inte för personen') });
    // With values: its work item, and a value for something it does not ask is refused to the model.
    expect(s.outputs[3]!.output).toEqual({
      started: true,
      note: expect.stringContaining('Inget är skickat'),
      utelämnat: [{ fält: 'place', varför: 'Åtgärden frågar inte efter det.' }],
    });
    const [item, ...more] = w.items();
    expect(more).toEqual([]);
    expect(item!.personId).toBe('anna');
    expect(item!.thread).toMatchObject({
      state: 'open',
      connector: 'incidents',
      title: 'Rapportera avvikelse',
      trigger: { reason: 'Du bad assistenten förbereda det', source: 'Avvikelsesystemet' },
      actions: [{ id: STARTED_ACTION, capability: 'incidents.report', kind: 'execute' }],
    });
    expect(item!.thread.execution).toBeUndefined();
    // Nothing was sent: the deviation system has no new report.
    expect(w.reports()).toHaveLength(before);
    // The values stand where a propose's do: the item's draft on the answer, which its dialog opens filled in.
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.draft).toMatchObject({
      kind: 'action',
      threadId: item!.thread.id,
      actionId: STARTED_ACTION,
      values: said,
    });
    expect(answer.meta?.acts).toBeUndefined();
    expect(turn.shape).toBe('forslag');
    // The item's own row says the assistant started it, as a propose's does; the turn's row names it and no value.
    expect(w.threads.audit.find(a => a.action === 'thread.started')).toMatchObject({
      actor: 'person:anna',
      subject: 'thread:' + item!.thread.id,
      details: { capability: 'incidents.report', kind: 'execute', by: 'assistant', model: 'open-model' },
    });
    const asked = w.threads.audit.at(-1)!;
    expect(asked).toMatchObject({
      action: 'conversation.asked',
      details: { started: { thread: item!.thread.id, capability: 'incidents.report' } },
    });
    expect(asked.details).not.toHaveProperty('alone');
    expect(JSON.stringify(w.threads.audit)).not.toContain('Trasig stol');
    expect(
      events.flatMap(e => (e.type === 'step' && e.step.capability === 'incidents.report' ? [e.step] : [])),
    ).toEqual([
      expect.objectContaining({ title: 'Förbereder Rapportera avvikelse', status: 'running' }),
      expect.objectContaining({ title: 'Förberedde Rapportera avvikelse', status: 'complete' }),
    ]);
    // No execute is ever among the model's tools: not the action's, not its undo's, not a decision; the prompt says
    // how an action is prepared.
    for (const names of s.tools) {
      expect(names).toEqual(expect.arrayContaining(['clew__find', 'clew__prepare']));
      for (const name of names) expect(name).not.toMatch(/incidents__(report|withdraw)|act|decide|execute|approve/i);
    }
    expect(s.system).toContain('åtgärder som du kan förbereda åt personen: Rapportera avvikelse');
    expect(s.system).toContain('förbered den med clew__prepare');
  });

  test('a value that does not fit its ask is told in Swedish and left for the person; the draft holds the rest', async () => {
    const s = seen();
    const w = world({ generate: model([prepare({ title: 'ab', text: said.text })], 'Vad ska rubriken vara?', s) });
    const turn = await w.assistant.converse(anna, { text: 'Rapportera att stolen gick sönder' });
    expect(s.outputs[0]!.output).toMatchObject({
      started: true,
      missing: [{ property: 'title', label: 'Rubrik' }],
      utelämnat: [{ fält: 'Rubrik', varför: expect.any(String) }],
    });
    expect(turn.thread.messages.at(-1)!.meta?.draft).toMatchObject({ values: { text: said.text } });
    expect(turn.thread.messages.at(-1)!.meta?.draft?.values).not.toHaveProperty('title');
  });

  test('closed to the assistant by the administrator, it cannot be found, prepared or started', async () => {
    for (const governance of [
      { capabilities: { 'incidents.report': { model: false } } },
      { toolsEnabled: false },
    ] as const) {
      const s = seen();
      const w = world({ governance, generate: model([], 'Det kan jag inte.', s) });
      await w.assistant.converse(anna, { text: 'Rapportera en avvikelse' });
      // With nothing to prepare and nothing to search, neither tool is offered and nothing is indexed: a model that
      // writes the id anyway has no tool to write it to.
      expect(s.tools[0]).toBeDefined();
      expect(s.tools[0]).not.toContain('clew__find');
      expect(s.tools[0]).not.toContain('clew__prepare');
      expect(s.system).not.toContain('Rapportera avvikelse');
      expect(w.items()).toEqual([]);
    }
  });
});

describe('an action on the page that stands open beside the conversation', () => {
  test('is told by its id where the turn may prepare it, so "fyll i den där" needs no search', async () => {
    const s = seen();
    const w = world({
      generate: model([prepare(said)], 'Jag har fyllt i rapporten.', s),
      pages: {
        entrance: async () => ({
          name: 'Arbetsmiljö',
          things: [
            {
              kind: 'action',
              name: 'Rapportera avvikelse',
              source: 'Avvikelsesystemet',
              capability: 'incidents.report',
              connector: 'incidents',
            },
          ],
        }),
      },
    });
    await w.assistant.converse(anna, {
      text: 'Fyll i den där åt mig: stolen i sal 3 gick sönder',
      thing: { kind: 'page', page: 'entrance:arbetsmiljo' },
    });
    expect(s.system).toContain('- Åtgärd: "Rapportera avvikelse" (Avvikelsesystemet, id action:incidents.report).');
    expect(s.system).toContain('förbered den med clew__prepare och id:t som står vid den');
    expect(s.outputs[0]!.output).toMatchObject({ started: true });
    expect(w.items()).toHaveLength(1);

    // Closed to the assistant, the page names it by its capability, as before, and says nothing of preparing it.
    const t = seen();
    const closed = world({
      governance: { capabilities: { 'incidents.report': { model: false } } },
      generate: model([], 'Personen skickar den själv.', t),
      pages: {
        entrance: async () => ({
          name: 'Arbetsmiljö',
          things: [{ kind: 'action', name: 'Rapportera avvikelse', capability: 'incidents.report' }],
        }),
      },
    });
    await closed.assistant.converse(anna, {
      text: 'Fyll i den där',
      thing: { kind: 'page', page: 'entrance:arbetsmiljo' },
    });
    expect(t.system).not.toContain('action:incidents.report');
    expect(t.system).not.toContain('förbered den med clew__prepare');
  });
});

describe('under the administrator’s rule the server carries it out (D176 item 8)', () => {
  const rule = { capabilities: { 'incidents.report': { alone: true as const } } };

  test('carried out as the person through the ledger: the rows name the assistant, the rule and the conversation, and the person undoes it', async () => {
    const s = seen();
    const w = world({ governance: rule, generate: model([prepare(said)], 'Rapporten är skickad.', s) });
    const before = w.reports().length;
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      anna,
      { text: 'Rapportera en avvikelse: stolen i sal 3 gick sönder' },
      { emit: e => events.push(e) },
    );
    const [item] = w.items();
    const id = item!.thread.id;
    expect(s.outputs[0]!.output).toEqual({
      started: true,
      sentByClew: true,
      carriedOut: true,
      note: expect.stringContaining('med personens mandat inom administratörens regler'),
      headline: 'Avvikelsen är skickad till avvikelsesystemet. Din chef får den i sitt flöde.',
      undoUntil: 'lördag 12 december kl. 09:10',
    });
    expect(w.reports()).toHaveLength(before + 1);
    expect(w.reports().at(-1)).toMatchObject({ title: said.title });
    // The approval is the assistant's, under the rule, in this conversation; the execution acts as the person.
    expect(w.ledger.audit().find(a => a.action === 'execution.approved')).toMatchObject({
      actor: ASSISTANT_ACTOR,
      details: {
        operation: 'incidents.report',
        by: {
          assistant: true,
          rule: 'incidents/incidents.report',
          conversation: turn.conversationId,
          model: 'open-model',
        },
        owner: 'anna',
      },
    });
    // The item's history says Clew decided it, never the person's own press.
    expect(w.threads.audit.find(a => a.action === 'thread.decision_approved')).toMatchObject({
      actor: ASSISTANT_ACTOR,
      subject: 'thread:' + id,
      details: { operation: 'incidents.report', by: 'assistant', owner: 'anna' },
    });
    expect(await w.read(anna, id)).toMatchObject({
      state: 'handled',
      receipt: { undoCapability: 'incidents.withdraw' },
    });
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.acts).toEqual([
      { kind: 'action', thread: id, capability: 'incidents.report', connector: 'incidents' },
    ]);
    expect(answer.meta?.draft).toBeUndefined();
    expect(answer.meta?.cards).toEqual([id]);
    expect(w.threads.audit.at(-1)).toMatchObject({
      action: 'conversation.asked',
      details: {
        started: { thread: id, capability: 'incidents.report' },
        alone: { thread: id, capability: 'incidents.report', state: 'succeeded' },
      },
    });
    expect(JSON.stringify(w.threads.audit.at(-1))).not.toContain('Trasig stol');
    expect(
      events.flatMap(e => (e.type === 'step' && e.step.capability === 'incidents.report' ? [e.step.title] : [])),
    ).toEqual([
      'Förbereder Rapportera avvikelse',
      'Förberedde Rapportera avvikelse',
      'Genomförde Rapportera avvikelse',
    ]);
    for (const names of s.tools) for (const name of names) expect(name).not.toMatch(/incidents__(report|withdraw)/);

    // The person takes it back from the item, as any decision of theirs, within the ten minutes the source gave.
    w.advance(5 * 60_000);
    await w.decisions.undoReceipt(anna, id);
    await w.progress();
    expect(w.reports()).toHaveLength(before);
    // Taken back, the item the ask made is finished: it does not come back as a draft to decide.
    expect(await w.read(anna, id)).toMatchObject({ state: 'handled', receipt: null });
    const undo = w.ledger
      .audit()
      .filter(a => a.action === 'execution.approved')
      .at(-1)!;
    expect(undo).toMatchObject({ actor: 'person:anna', details: { operation: 'incidents.withdraw' } });
    expect(undo.details).not.toHaveProperty('by');
  });

  test('a catalogue result before an action requires a human decision', async () => {
    const s = seen();
    const w = world({ governance: rule, generate: model([find, prepare(said)], 'Granska utkastet.', s) });
    await w.assistant.converse(anna, { text: 'Rapportera en avvikelse' });
    expect(s.outputs[1]!.output).toMatchObject({ started: true });
    expect(s.outputs[1]!.output).not.toHaveProperty('sentByClew');
    expect(w.ledger.audit()).toEqual([]);
    expect(w.items()[0]!.thread.state).toBe('open');
  });

  test('with a required answer missing it is not carried out: the item waits for the person with the draft', async () => {
    const s = seen();
    const w = world({ governance: rule, generate: model([prepare({ text: said.text })], 'Vad ska rubriken vara?', s) });
    const before = w.reports().length;
    const turn = await w.assistant.converse(anna, { text: 'Rapportera att stolen gick sönder' });
    expect(s.outputs[0]!.output).toMatchObject({ started: true, missing: [{ property: 'title' }] });
    expect(s.outputs[0]!.output).not.toHaveProperty('sentByClew');
    expect(w.reports()).toHaveLength(before);
    expect(w.ledger.audit()).toEqual([]);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();
  });
});
