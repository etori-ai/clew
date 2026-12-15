import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import type { AssistantOwn, AuthenticatedContext } from '../../packages/contracts/src/index';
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
import { STANDING_LINE, type ModelGenerate, type ToolCallRecord } from '../../apps/server/src/assistant/model';
import type { OwnPort } from '../../apps/server/src/assistant/ports';
import { fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * A standing task's own turn (D176 item 9): the server asks Clew's assistant for the person, with the task's text as
 * the question (`converse`'s fourth argument, never read from what a browser sends), as a system context for a person
 * who is present but not watching the turn. It reads and may prepare: it is offered none of the assistant's tools that
 * write in the person's own data, nothing is carried out under an administrator's rule even where the rule holds, its
 * prompt says whose instruction the question is and who reads the answer, and its audit row names the task by its id
 * and holds no text. The deviation system of the development stack runs in process over the protocol, with its "Rapportera
 * avvikelse", which declares its undo, as the action the rule may let the assistant carry out.
 */
const T0 = '2026-12-12T08:00:00.000Z';
const TASK = 'uppdrag-7';
const ORDER = 'Rapportera avvikelsen med den trasiga stolen i sal 3';
/**
 * The person as `systemContext` makes them for work without a session behind it: the same principal and authority as
 * a signed-in session's, a binding that says which path made it, a short expiry and no `delegate`, so no token is
 * exchanged for a source on their behalf.
 */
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
  groups: [],
  authorizationVersion: 'v1',
  sessionBinding: 'system:assistant-task',
  expiresAt: '2026-12-12T08:01:00.000Z',
  authorize: async () => ({ version: 'v1' }),
};
const ID = 'action:incidents.report';
const said = { title: 'Trasig stol', text: 'Stolen i sal 3 gick sönder när jag satte mig.' };
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const OWN_TOOLS = ['clew__remind', 'clew__task', 'clew__note', 'clew__cancel'];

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

/** What the person has kept with the assistant: a reminder, a standing task and a note. */
const kept: AssistantOwn = {
  reminders: [
    {
      id: 'task-a',
      kind: 'reminder',
      text: 'Ring Anna om schemat',
      dueAt: '2026-12-14T07:30:00.000Z',
      state: 'active',
      createdAt: T0,
    },
  ],
  tasks: [
    {
      id: TASK,
      kind: 'task',
      text: ORDER,
      dueAt: '2026-12-12T07:00:00.000Z',
      state: 'active',
      pendingSince: T0,
      createdAt: T0,
    },
  ],
  notes: [{ id: 'note-a', text: 'Jag föredrar möten efter lunch', createdAt: T0 }],
  memory: { on: true },
};
/** The person's own data, read as it is kept; a write is recorded, and must never come from a standing turn. */
function ownDouble() {
  const writes: string[] = [];
  const wrote = (kind: string) => async () => {
    writes.push(kind);
    throw new Error('a standing task’s turn wrote in the person’s own data');
  };
  const port: OwnPort = {
    list: async () => structuredClone(kept),
    remind: wrote('remind'),
    task: wrote('task'),
    note: wrote('note'),
    removeReminder: wrote('removeReminder'),
    removeTask: wrote('removeTask'),
    removeNote: wrote('removeNote'),
    systems: async () => [{ connector: 'incidents', system: 'Avvikelsesystemet' }],
  };
  return { port, writes };
}

function world(options: { generate?: ModelGenerate; rule?: boolean; withoutOwn?: boolean } = {}) {
  let n = 0;
  const clock = () => new Date(T0);
  const ids = () => `id-${++n}`;
  const fixtures = fixtureConnectors({ only: ['incidents'], clock });
  const registry = new Registry();
  registry.register(fixtures.connectors[0]!);
  registry.govern('incidents', {
    ...openGovernance(),
    ...(options.rule === false ? {} : { capabilities: { 'incidents.report': { alone: true as const } } }),
  });
  const threads = memoryThreadStore();
  let ledger: ReturnType<typeof memoryExecutionStore>;
  const projection = memoryProjection(threads, { execution: id => ledger.read(id) });
  ledger = memoryExecutionStore({ projection });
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
  const entity = entityActionUsecases({
    open: async () => undefined,
    standalone: async p => registry.standaloneActions(audiencedActorOf(p)),
    start: started.startCard,
    decide: (p, threadId, answers) => decisions.act(p, threadId, STARTED_ACTION, undefined, undefined, answers),
    effect: decisions.effectFor,
    clock,
  });
  const progress = async () => {
    for (const { thread } of threads.dump()) {
      const e = thread.execution;
      if (e && ['pending', 'running'].includes(e.state)) await executions.progress(e.id);
    }
  };
  const own = ownDouble();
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
    log: () => undefined,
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
      pause: progress,
    }),
    ...(options.withoutOwn ? {} : { own: own.port }),
  } satisfies AssistantDeps);
  const reports = () => fixtures.states.incidents!.get('reports', []) as Array<{ ref: string; title: string }>;
  const items = () => threads.dump().filter(x => x.thread.kind === 'pushed');
  const approvals = () => ledger.audit().filter(a => a.action === 'execution.approved');
  return { assistant, threads, own, reports, items, approvals };
}
const find: [string, unknown] = ['clew__find', { query: 'rapportera avvikelse' }];
const prepare: [string, unknown] = ['clew__prepare', { tool: ID, values: said }];
const standing = { standing: { task: TASK } };

describe('a standing task’s own turn (D176 item 9)', () => {
  test('it is offered none of the four tools that write, its prompt says whose instruction it is, it is told the notes alone, and its row names the task', async () => {
    const s = seen();
    const w = world({ generate: model([], 'Du har inga öppna avvikelser.', s) });
    const turn = await w.assistant.converse(anna, { text: ORDER }, {}, standing);
    expect(turn.assistant).toBe('model');
    for (const name of OWN_TOOLS) expect(s.tools[0]).not.toContain(name);
    // It reads and may prepare: the search and the preparing of an action stand.
    expect(s.tools[0]).toEqual(expect.arrayContaining(['clew__find', 'clew__prepare']));
    const system = s.system!;
    expect(system).toContain(`vecka 50.\n${STANDING_LINE}\nRegler:`);
    expect(STANDING_LINE).toContain('svaret läses senare i Att göra');
    expect(STANDING_LINE).toContain('ställ inga frågor tillbaka');
    expect(system).toContain('- Du kan bara läsa.');
    expect(system).not.toContain('Påminnelser, uppdrag och anteckningar:');
    expect(system).not.toContain('clew__remind');
    // What the assistant remembers of the person is told, without handles; the reminders and tasks are not.
    expect(system).toContain(
      'Det här har personen bett dig komma ihåg (de senaste först; använd dem när de hjälper svaret):\n- Jag föredrar möten efter lunch',
    );
    expect(system).not.toContain('m1:');
    expect(system).not.toContain('Ring Anna om schemat');
    expect(system).not.toContain('Personens uppdrag (');
    // Nothing is carried out alone on this turn, so the prompt does not say that something may be.
    expect(system).not.toContain('Åtgärder som Clew genomför åt personen:');
    expect(w.own.writes).toEqual([]);
    // The question is the task's text, in a conversation of the person's; the row names the task by its id, and the
    // person, as whose instruction it ran, and holds no word of it.
    expect(turn.thread.messages.map(m => [m.role, m.body])).toEqual([
      ['user', ORDER],
      ['assistant', 'Du har inga öppna avvikelser.'],
    ]);
    // The conversation says why it is there: not a question the person asked now.
    expect(turn.thread.trigger.reason).toBe('Du bad Fråga AI göra det här');
    const row = w.threads.audit.at(-1)!;
    expect(row).toMatchObject({
      actor: 'person:anna',
      action: 'conversation.asked',
      subject: 'thread:' + turn.conversationId,
      details: { standing: { task: TASK } },
    });
    for (const word of ['avvikelsen', 'stolen', 'sal 3']) expect(JSON.stringify(row)).not.toContain(word);

    // The same question asked by the person: the four tools, and no word of a standing task.
    const t = seen();
    const asked = world({ generate: model([], 'Svar.', t) });
    const own = await asked.assistant.converse(anna, { text: ORDER });
    expect(own.thread.trigger.reason).toBe('Du ställde en fråga');
    expect(t.tools[0]).toEqual(expect.arrayContaining(OWN_TOOLS));
    expect(t.system).not.toContain(STANDING_LINE);
    expect(asked.threads.audit.at(-1)!.details).not.toHaveProperty('standing');
  });

  test('an action it prepares waits for the person even where the administrator’s rule holds: nothing is sent and no act is kept', async () => {
    const s = seen();
    const w = world({ withoutOwn: true, generate: model([prepare], 'Jag har förberett rapporten.', s) });
    const before = w.reports().length;
    const turn = await w.assistant.converse(anna, { text: ORDER }, {}, standing);
    const [item] = w.items();
    expect(item).toBeDefined();
    expect(s.outputs[0]!.output).toMatchObject({ started: true, note: expect.stringContaining('Inget är skickat') });
    expect(s.outputs[0]!.output).not.toHaveProperty('sentByClew');
    expect(w.reports()).toHaveLength(before);
    expect(w.approvals()).toEqual([]);
    expect(item!.thread).toMatchObject({ state: 'open' });
    expect(item!.thread.execution).toBeUndefined();
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.acts).toBeUndefined();
    expect(answer.meta?.draft).toMatchObject({ threadId: item!.thread.id, values: said });
    const row = w.threads.audit.at(-1)!;
    expect(row).toMatchObject({
      action: 'conversation.asked',
      details: { standing: { task: TASK }, started: { thread: item!.thread.id, capability: 'incidents.report' } },
    });
    expect(row.details).not.toHaveProperty('alone');

    // The rule does hold: asked by the person in a turn of their own, the same action is carried out for them.
    const t = seen();
    const asked = world({ withoutOwn: true, generate: model([prepare], 'Rapporten är skickad.', t) });
    await asked.assistant.converse(anna, { text: ORDER });
    expect(t.outputs[0]!.output).toMatchObject({ started: true, sentByClew: true, carriedOut: true });
    expect(asked.approvals()).toHaveLength(1);

    // In a person's own turn with memory and a catalogue result the same action requires a review too.
    const u = seen();
    const withContext = world({ generate: model([find, prepare], 'Granska utkastet.', u) });
    await withContext.assistant.converse(anna, { text: ORDER });
    expect(u.outputs[1]!.output).not.toHaveProperty('sentByClew');
    expect(withContext.approvals()).toHaveLength(0);
  });

  test('without a model the router answers it as any question, the row names the task, and it is never handed to another system’s assistant', async () => {
    const w = world();
    const turn = await w.assistant.converse(anna, { text: ORDER, assistant: 'flowsys:hr' }, {}, standing);
    expect(turn.assistant).toBe('router');
    expect(w.threads.audit.at(-1)).toMatchObject({
      action: 'conversation.asked',
      details: { assistant: 'router', standing: { task: TASK } },
    });
    // Asked by the person, the same input goes to that assistant, which is not there.
    await expect(w.assistant.converse(anna, { text: ORDER, assistant: 'flowsys:hr' })).rejects.toThrow(
      'Assistenten finns inte längre.',
    );
  });
});
