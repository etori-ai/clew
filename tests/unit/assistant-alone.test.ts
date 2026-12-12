import { describe, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import {
  ASSISTANT_ACTOR,
  type AuthenticatedContext,
  type Thread,
  type TurnEvent,
} from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  openGovernance,
  type Capability,
  type Connector,
  type ExecuteResult,
} from '../../packages/connectors/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { memoryProjection } from '../../apps/server/src/threads/adapters/projection-memory';
import { cardDecisions } from '../../apps/server/src/threads/usecases/decisions';
import { startedCards } from '../../apps/server/src/threads/usecases/started';
import { aloneUsecase } from '../../apps/server/src/threads/usecases/alone';
import { executionUsecases } from '../../apps/server/src/modules/executions/usecases';
import { memoryExecutionStore } from '../../apps/server/src/modules/executions/adapters/memory';
import { ExecutionError, type ExecutionSource } from '../../apps/server/src/modules/executions/model';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import type { ModelGenerate } from '../../apps/server/src/assistant/model';
import { InputError } from '../../apps/server/src/context';
import { Registry } from '../registry';

/**
 * An action Clew's assistant carries out alone for the person under an administrator's rule (D176 item 8): a work
 * item a propose became, decided by the server as the person through the human decision path and the execution ledger
 * (`threads/usecases/alone.ts`), never by the model. The registry, the ledger and its projection onto the item are the
 * real ones on their memory adapters; the source is an in-process connector whose execute declares its undo. What is
 * asserted: each reason nothing is decided, the decision's audit row (the assistant, the rule, the conversation), what
 * the turn tells the model and keeps, that no execute is ever a model tool, and that the person undoes it as any other.
 */
const T0 = '2026-12-12T08:00:00.000Z';
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: id === 'hassan' ? 'Hassan Ali' : 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'employee',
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
const hassan = persona('hassan');
const hillevi = persona('hillevi');
const said = { problem: 'Skärmen är svart sedan i morse.', place: 'Sal 12' };
const BY = { conversation: 'conversation-1', model: 'open-model' };
const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 32);
const text = { type: 'string', minLength: 1, maxLength: 4000 };

/**
 * A service desk: a propose the model may call, and the execute behind the item's one button, which declares that an
 * execute of its own takes it back within thirty minutes (`undo`). `undo: false` leaves the declaration out; `two`
 * gives the item a second execute.
 */
function desk(sent: unknown[], options: { undo?: boolean; two?: boolean } = {}): Connector {
  const execute = (name: string, title: string, run: Capability['run'], extra: Partial<Capability> = {}) =>
    ({
      name,
      kind: 'execute',
      title,
      description: title + '.',
      model: false,
      scope: {},
      output: { type: 'object' },
      run,
      ...extra,
    }) as unknown as Capability;
  return {
    id: 'desk',
    kind: 'passthrough',
    source: 'Servicedesken',
    areas: [],
    capabilities: [
      {
        name: 'desk.reportFault',
        kind: 'propose',
        title: 'Felanmäl dator',
        description: 'Förbereder en felanmälan som ett utkast åt personen.',
        model: true,
        scope: {},
        input: { type: 'object', properties: { problem: text, place: text }, additionalProperties: false },
        output: { type: 'object' },
        run: async () => ({
          topic: 'desk:fault',
          area: 'desk',
          title: 'Felanmäl dator',
          summary: 'Ett utkast till en felanmälan.',
          reason: 'Källans egen anledning',
          items: [],
          actions: [
            { id: 'send', label: 'Skicka felanmälan', capability: 'desk.createCase', kind: 'execute', role: 'primary' },
            ...(options.two
              ? [
                  {
                    id: 'other',
                    label: 'Skicka till chefen',
                    capability: 'desk.escalate',
                    kind: 'execute',
                    role: 'secondary',
                  },
                ]
              : []),
          ],
        }),
      } as unknown as Capability,
      execute(
        'desk.createCase',
        'Skicka felanmälan',
        async (_actor: unknown, input: unknown) => {
          sent.push(input);
          return {
            headline: 'Felanmälan är skickad som ärende C-1.',
            rows: [{ ref: 'C-1', label: 'Ärende C-1', outcome: 'done', detail: 'Skickat' }],
            undoCapability: 'desk.withdrawCase',
            undoMinutes: 30,
            undoInput: { case: 'C-1' },
          } satisfies ExecuteResult;
        },
        {
          input: {
            type: 'object',
            properties: { problem: text, place: text },
            required: ['problem', 'place'],
            additionalProperties: false,
          } as never,
          asks: [
            { kind: 'long-text', property: 'problem', label: 'Vad är fel?', required: true },
            { kind: 'text', property: 'place', label: 'Var finns datorn?', required: true },
          ],
          ...(options.undo === false ? {} : { undo: { capability: 'desk.withdrawCase', minutes: 30 } }),
        },
      ),
      execute(
        'desk.withdrawCase',
        'Ta tillbaka felanmälan',
        async (_actor: unknown, input: unknown) => {
          sent.push({ withdrawn: input });
          return {
            headline: 'Felanmälan är tagen tillbaka.',
            rows: [{ ref: 'C-1', label: 'Ärende C-1', outcome: 'done', detail: 'Taget tillbaka' }],
          } satisfies ExecuteResult;
        },
        {
          input: {
            type: 'object',
            properties: { case: text },
            required: ['case'],
            additionalProperties: false,
          } as never,
        },
      ),
      ...(options.two
        ? [
            execute(
              'desk.escalate',
              'Skicka till chefen',
              async () => ({
                headline: 'Skickad.',
                rows: [{ ref: 'x', label: 'Ärende x', outcome: 'done', detail: 'Skickat' }],
              }),
              {
                input: { type: 'object', properties: {}, additionalProperties: false } as never,
              },
            ),
          ]
        : []),
    ],
  } as unknown as Connector;
}

function world(
  options: {
    /** The administrator's switch "Får utföras av assistenten" on the desk's execute. */
    alone?: boolean;
    generate?: ModelGenerate;
    desk?: Parameters<typeof desk>[1];
    /** The source does not answer while the turn waits: the ledger is not moved. */
    silent?: boolean;
  } = {},
) {
  const sent: unknown[] = [];
  const registry = new Registry();
  registry.register(desk(sent, options.desk));
  registry.govern('desk', {
    ...openGovernance(),
    capabilities: options.alone === false ? {} : { 'desk.createCase': { alone: true } },
  });
  const threads = memoryThreadStore();
  let now = Date.parse(T0),
    n = 0;
  const clock = () => new Date(now);
  const ids = () => `id-${++n}`;
  let ledger: ReturnType<typeof memoryExecutionStore>;
  const projection = memoryProjection(threads, { execution: id => ledger.read(id) });
  ledger = memoryExecutionStore({ projection });
  const source: ExecutionSource = {
    async authorize(p, operation, input) {
      const found = await registry.validate(audiencedActorOf(p), operation, input);
      return { connector: found.connector.id, safety: { strategy: 'manual' }, needsSession: false };
    },
    current: async id => persona(id),
    execute: (p, e) => registry.run<ExecuteResult>(audiencedActorOf(p), e.operation, e.payload, { operationId: e.id }),
    lookup: async () => {
      throw new Error('No safe lookup');
    },
  };
  const executions = executionUsecases({ store: ledger, source, clock, ids: () => `exec-${++n}`, digest: sha });
  const read = (p: AuthenticatedContext, id: string) => threads.readThread(p.id, id);
  const run = (p: AuthenticatedContext, name: string, input: unknown) => registry.run(audiencedActorOf(p), name, input);
  const decisions = cardDecisions({
    read,
    registry,
    run,
    approve: executions.approve,
    clock,
    done: executions.doneOn,
  });
  const started = startedCards({ store: threads, registry, run, digest: sha, clock, ids });
  /** The durable workflow of every decision on its way, as the engine would run it. */
  const progress = async () => {
    for (const { thread } of threads.dump()) {
      const e = thread.execution;
      if (e && ['pending', 'running'].includes(e.state)) await executions.progress(e.id);
    }
  };
  const alone = aloneUsecase({
    read,
    registry,
    rule: (connector, capability) => registry.aloneRule(connector, capability),
    act: decisions.act,
    clock,
    // The turn waits between two reads of the item; meanwhile the engine runs the decision's workflow.
    pause: async () => {
      if (!options.silent) await progress();
    },
  });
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
    alone,
  } satisfies AssistantDeps);
  /** The item a propose became, started as the assistant starts it. */
  const item = async (p = hassan) => {
    const { threadId } = await started.startCard(p, 'desk.reportFault', said, {
      reason: 'Du bad assistenten förbereda det',
      same: 'topic',
      by: { assistant: true, model: 'open-model' },
    });
    return (await read(p, threadId))!;
  };
  return {
    registry,
    threads,
    ledger,
    executions,
    decisions,
    alone,
    assistant,
    item,
    sent,
    logs,
    progress,
    read,
    /** The ledger's own rows (its decisions), which the ledger writes in its transactions. */
    audit: (action: string) => ledger.audit().filter(a => a.action === action),
    advance: (ms: number) => {
      now += ms;
    },
  };
}

describe('the assistant carries out an action alone under an administrator’s rule (D176 item 8)', () => {
  test('decided as the person through the ledger: the approval’s row is the assistant’s and names the rule and the conversation', async () => {
    const w = world();
    const t = await w.item();
    const outcome = await w.alone(hassan, { threadId: t.id, values: said }, BY);
    expect(outcome).toEqual({
      acted: true,
      capability: 'desk.createCase',
      connector: 'desk',
      state: 'succeeded',
      headline: 'Felanmälan är skickad som ärende C-1.',
      undoUntil: '2026-12-12T08:30:00.000Z',
    });
    expect(w.sent).toEqual([said]);
    const [approved, ...more] = w.audit('execution.approved');
    expect(more).toEqual([]);
    expect(approved).toMatchObject({
      actor: ASSISTANT_ACTOR,
      details: {
        connector: 'desk',
        operation: 'desk.createCase',
        asked: said,
        by: { assistant: true, rule: 'desk/desk.createCase', conversation: 'conversation-1', model: 'open-model' },
        owner: 'hassan',
      },
    });
    // The item's history says Clew decided it under the rule, never the person's own press (`projection.ts`).
    expect(w.threads.audit.filter(a => a.action === 'thread.decision_approved')).toEqual([
      expect.objectContaining({
        actor: ASSISTANT_ACTOR,
        subject: 'thread:' + t.id,
        details: expect.objectContaining({ operation: 'desk.createCase', by: 'assistant', owner: 'hassan' }),
      }),
    ]);
    // The execution is the person's: it acts as them, and the item is theirs, handled, with the source's receipt.
    const execution = (await w.ledger.read((await w.read(hassan, t.id))!.execution!.id))!;
    expect(execution).toMatchObject({ personId: 'hassan', principal: 'person:hassan', state: 'succeeded' });
    expect(await w.read(hassan, t.id)).toMatchObject({
      state: 'handled',
      receipt: { headline: 'Felanmälan är skickad som ärende C-1.', undoCapability: 'desk.withdrawCase' },
    });

    // Asked again for the same item, it is handled: nothing is decided twice.
    expect(await w.alone(hassan, { threadId: t.id, values: said }, BY)).toEqual({
      acted: false,
      why: 'no-single-action',
    });
    expect(w.sent).toHaveLength(1);
  });

  test('the person undoes it as any decision of theirs, within the window the source gave', async () => {
    const w = world();
    const t = await w.item();
    await w.alone(hassan, { threadId: t.id, values: said }, BY);
    w.advance(10 * 60_000);
    const undone = await w.decisions.undoReceipt(hassan, t.id);
    await w.progress();
    expect(w.sent.at(-1)).toEqual({ withdrawn: { case: 'C-1' } });
    // The item was made by the ask and decided by the assistant: taken back it is finished, not theirs to decide again.
    const at = w.threads.audit.filter(a => a.action === 'thread.execution_succeeded').at(-1)!.at;
    expect(await w.read(hassan, undone.id)).toMatchObject({
      state: 'handled',
      handledAt: at,
      receipt: null,
      waitingOn: null,
      execution: { operation: 'desk.withdrawCase', state: 'succeeded' },
    });
    expect(w.threads.audit.filter(a => a.action === 'thread.execution_succeeded').at(-1)).toMatchObject({
      actor: 'system:execution',
      details: { operation: 'desk.withdrawCase' },
    });
    // The undo is the person's own decision: its row names them, and no rule.
    const undo = w.audit('execution.approved').at(-1)!;
    expect(undo.actor).toBe('person:hassan');
    expect(undo.details).not.toHaveProperty('by');
    // In the item's history the undo is the person's own decision.
    expect(w.threads.audit.filter(a => a.action === 'thread.decision_approved').at(-1)).toMatchObject({
      actor: 'person:hassan',
      details: { operation: 'desk.withdrawCase' },
    });
    expect(w.threads.audit.filter(a => a.action === 'thread.decision_approved').at(-1)!.details).not.toHaveProperty(
      'by',
    );
  });

  test('a source that has not answered while the turn waits is told as on its way', async () => {
    const w = world({ silent: true });
    const t = await w.item();
    expect(await w.alone(hassan, { threadId: t.id, values: said }, BY)).toEqual({
      acted: true,
      capability: 'desk.createCase',
      connector: 'desk',
      state: 'pending',
    });
    expect(w.audit('execution.approved')).toHaveLength(1);
  });

  test('nothing is decided without the rule, with an ask unanswered, for an item that is not one write or not the person’s', async () => {
    const off = world({ alone: false });
    expect(await off.alone(hassan, { threadId: (await off.item()).id, values: said }, BY)).toEqual({
      acted: false,
      why: 'no-rule',
    });
    // Switched on, an execute that does not declare its undo is under no rule.
    const undeclared = world({ desk: { undo: false } });
    expect(await undeclared.alone(hassan, { threadId: (await undeclared.item()).id, values: said }, BY)).toMatchObject({
      acted: false,
      why: 'no-rule',
    });

    const w = world();
    const t = await w.item();
    expect(await w.alone(hassan, { threadId: t.id, values: { problem: said.problem } }, BY)).toEqual({
      acted: false,
      why: 'asks',
    });
    expect(await w.alone(hassan, { threadId: t.id, values: { ...said, place: '  ' } }, BY)).toMatchObject({
      why: 'asks',
    });
    // Another person's item is no item of theirs.
    expect(await w.alone(hillevi, { threadId: t.id, values: said }, BY)).toMatchObject({ why: 'no-single-action' });
    expect(await w.alone(hassan, { threadId: 'no-such-item', values: said }, BY)).toMatchObject({
      why: 'no-single-action',
    });
    const two = world({ desk: { two: true } });
    expect(await two.alone(hassan, { threadId: (await two.item()).id, values: said }, BY)).toMatchObject({
      why: 'no-single-action',
    });
    for (const x of [off, undeclared, w, two]) {
      expect(x.sent).toEqual([]);
      expect(x.audit('execution.approved')).toEqual([]);
    }

    // A decision already on its way on the item is the person's: it is neither made again nor claimed.
    const busy = world({ silent: true });
    const b = await busy.item();
    await busy.decisions.act(hassan, b.id, 'send', undefined, undefined, said, undefined);
    expect(await busy.alone(hassan, { threadId: b.id, values: said }, BY)).toEqual({ acted: false, why: 'refused' });
    expect(busy.audit('execution.approved').map(a => a.actor)).toEqual(['person:hassan']);
  });

  test('an item that needs a review of documents, or a decision the path refuses, is not carried out', async () => {
    const thread = {
      id: 'item-1',
      kind: 'pushed',
      state: 'open',
      connector: 'desk',
      updatedAt: T0,
      actions: [{ id: 'send', label: 'Skicka', capability: 'desk.createCase', kind: 'execute' }],
      items: [],
    } as unknown as Thread;
    const found = (review?: string) =>
      ({
        connector: { id: 'desk' },
        capability: {
          kind: 'execute',
          input: { type: 'object', properties: {}, additionalProperties: false },
          ...(review ? { review } : {}),
        },
      }) as never;
    const base = {
      read: async () => thread,
      rule: () => ({ minutes: 30 }),
      clock: () => new Date(T0),
      pause: async () => undefined,
    };
    const acts: unknown[] = [];
    const reviewed = aloneUsecase({
      ...base,
      registry: { allowed: () => found('desk.document') },
      act: async (...args) => {
        acts.push(args);
        return { kind: 'execute', thread };
      },
    });
    expect(await reviewed(hassan, { threadId: 'item-1', values: {} }, BY)).toEqual({ acted: false, why: 'review' });
    expect(acts).toEqual([]);
    for (const refusal of [
      new InputError('Ärendet har ändrats sedan du öppnade det. Se över det och besluta igen.'),
      new ExecutionError('Ärendet har ändrats. Läs tillbaka det innan du bekräftar.'),
    ]) {
      const refused = aloneUsecase({
        ...base,
        registry: { allowed: () => found() },
        act: async () => {
          throw refusal;
        },
      });
      expect(await refused(hassan, { threadId: 'item-1', values: {} }, BY)).toEqual({ acted: false, why: 'refused' });
    }
  });
});

describe('in the turn: the propose the model calls is carried out when nothing it needs remains', () => {
  type Callable = { execute: (input: unknown, options: unknown) => Promise<unknown> };
  /** A model that calls the propose with what it was told and says what it heard; it records the tools it was handed. */
  const calling =
    (input: Record<string, unknown>, heard: unknown[], tools: string[][] = [], system: string[] = []): ModelGenerate =>
    async request => {
      tools.push(Object.keys(request.tools));
      system.push(request.system);
      const output = await (request.tools['desk__reportFault'] as Callable).execute(input, {});
      heard.push(output);
      return {
        text: 'Klart, felanmälan är skickad.',
        toolCalls: [{ capability: 'desk.reportFault', input, output }],
      };
    };

  test('carried out: the model is told what was done and until when it can be undone, and the answer keeps the act', async () => {
    const heard: unknown[] = [];
    const tools: string[][] = [];
    const system: string[] = [];
    const events: TurnEvent[] = [];
    const w = world({ generate: calling(said, heard, tools, system) });
    const turn = await w.assistant.converse(
      hassan,
      { text: 'Min skärm i sal 12 är svart, felanmäl den' },
      { emit: e => events.push(e) },
    );
    const [item] = w.threads.dump().filter(x => x.thread.connector === 'desk');
    const id = item!.thread.id;
    expect(heard).toEqual([
      {
        started: 'Ja',
        sentByClew: 'Ja',
        carriedOut: 'Ja',
        note: expect.stringContaining('under en regel som en administratör har satt'),
        headline: 'Felanmälan är skickad som ärende C-1.',
        undoUntil: 'lördag 12 december kl. 09:30',
      },
    ]);
    expect(w.sent).toEqual([said]);
    // The decision names this conversation and the model whose propose it was.
    expect(w.audit('execution.approved')[0]).toMatchObject({
      actor: ASSISTANT_ACTOR,
      details: { by: { rule: 'desk/desk.createCase', conversation: turn.conversationId, model: 'open-model' } },
    });
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.acts).toEqual([
      { kind: 'action', thread: id, capability: 'desk.createCase', connector: 'desk' },
    ]);
    // The item is drawn in the turn with its receipt; it is handled, so no draft of its action stands.
    expect(answer.meta?.cards).toEqual([id]);
    expect(answer.meta?.draft).toBeUndefined();
    expect(turn.shape).toBe('forslag');
    expect(events.flatMap(e => (e.type === 'step' && e.step.capability === 'desk.createCase' ? [e.step] : []))).toEqual(
      [expect.objectContaining({ title: 'Genomförde Skicka felanmälan', status: 'complete' })],
    );
    expect(w.threads.audit.at(-1)).toMatchObject({
      action: 'conversation.asked',
      details: {
        started: { thread: id, capability: 'desk.reportFault' },
        alone: { thread: id, capability: 'desk.createCase', state: 'succeeded' },
      },
    });
    expect(JSON.stringify(w.threads.audit.at(-1))).not.toContain('Sal 12');
    // The prompt says what the propose's answer means, and execute is never among the model's tools: not the item's,
    // not the undo's, not a decision.
    expect(system[0]).toContain('Åtgärder som Clew genomför åt personen:');
    expect(tools[0]).toContain('desk__reportFault');
    for (const name of tools[0]!) {
      expect(name).not.toContain('createCase');
      expect(name).not.toContain('withdrawCase');
      expect(name).not.toMatch(/act|decide|execute|approve/i);
    }

    // The person undoes it from the item as any decision of theirs.
    await w.decisions.undoReceipt(hassan, id);
    await w.progress();
    expect(await w.read(hassan, id)).toMatchObject({ state: 'handled', receipt: null });
  });

  test('without the rule the item stays a proposal the person sends, as before', async () => {
    const heard: unknown[] = [];
    const w = world({ alone: false, generate: calling(said, heard) });
    const turn = await w.assistant.converse(hassan, { text: 'Min skärm i sal 12 är svart, felanmäl den' });
    const [item] = w.threads.dump().filter(x => x.thread.connector === 'desk');
    expect(heard).toEqual([{ started: 'Ja', note: expect.stringContaining('Inget är skickat') }]);
    expect(w.sent).toEqual([]);
    expect(w.audit('execution.approved')).toEqual([]);
    expect(item!.thread.state).toBe('open');
    expect(item!.thread.execution).toBeUndefined();
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();
    expect(turn.thread.messages.at(-1)!.meta?.draft).toMatchObject({ threadId: item!.thread.id, values: said });
    expect(w.threads.audit.at(-1)!.details).not.toHaveProperty('alone');
  });

  test('with an ask left the server is not asked: the model asks the person', async () => {
    const heard: Array<Record<string, unknown>> = [];
    const w = world({ generate: calling({ problem: said.problem }, heard) });
    await w.assistant.converse(hassan, { text: 'Min skärm är svart, felanmäl den' });
    expect(heard[0]).toMatchObject({ started: 'Ja', missing: [{ property: 'place' }] });
    expect(heard[0]).not.toHaveProperty('sentByClew');
    expect(w.sent).toEqual([]);
    expect(w.audit('execution.approved')).toEqual([]);
  });
});
