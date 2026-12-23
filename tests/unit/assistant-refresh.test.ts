import { describe, expect, test } from 'bun:test';
import {
  refreshRefusal,
  type AuthenticatedContext,
  type ConversationEvent,
  type MessageMeta,
  type StandaloneAction,
  type Thread,
  type TurnEvent,
} from '../../packages/contracts/src/index';
import { CapabilityError, type Connector } from '../../packages/connectors/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { threadAccess } from '../../apps/server/src/threads/access';
import { assistantUsecases, TurnStopped, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { itemDrafts } from '../../apps/server/src/assistant/item-drafts';
import { turnRunner } from '../../apps/server/src/assistant/turn';
import { REFRESH_LINE, type ModelGenerate, type ToolCallRecord } from '../../apps/server/src/assistant/model';
import {
  beforeQuestion,
  REFRESH_FAILED,
  REFRESH_REFUSED,
  REFRESH_UNREAD,
} from '../../apps/server/src/assistant/refresh';
import type { OwnPort } from '../../apps/server/src/assistant/ports';
import { conversationRefreshRoutes } from '../../apps/server/src/routes/conversation-refresh';
import type { Env } from '../../apps/server/src/context';
import { Registry } from '../registry';

/**
 * "Uppdatera svaret" (D181): a fresh answer to an earlier one, in the same conversation, by a turn that only reads.
 * One made-up staffing system with a read, a propose, an execute and an assistant of its own; the memory store; and a
 * model the test plays, which on a refresh asks for everything it should not have.
 */
const T0 = '2026-12-22T08:42:00.000Z';
const Q = 'Hur många är frånvarande i dag?';
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const hillevi = persona('hillevi');
type Tool = { execute: (input: unknown, options: unknown) => Promise<unknown> };
const inStep = (n: number) => ({ messages: Array.from({ length: n }, () => ({})) });
const FORBIDDEN: Array<[string, unknown]> = [
  ['shifts__report', { note: 'Vikarie saknas' }],
  ['clew__prepare', { tool: 'action:shifts.send', values: {} }],
  ['clew__consult', { assistant: 'shifts:guide' }],
  ['clew__remind', { text: 'Ring vikarien', at: '2026-12-23T09:00' }],
  ['clew__task', { text: 'Kolla igen', at: '2026-12-23T09:00' }],
  ['clew__note', { text: 'Vikarie saknas' }],
  ['clew__cancel', { ref: 'p1' }],
];
const standalone = {
  capability: 'shifts.send',
  connector: 'shifts',
  kind: 'execute',
  title: 'Skicka brist',
  source: 'Bemanningen',
  description: 'Rapporterar en brist.',
  asks: [],
} as unknown as StandaloneAction;

function world(options: { model?: boolean } = {}) {
  const state = {
    absent: 3,
    down: false,
    /** What the test's model does: read and answer, ask for everything, answer without reading, or fail. */
    act: 'read' as 'read' | 'greedy' | 'idle' | 'fail',
    gate: undefined as Promise<void> | undefined,
  };
  const calls: Array<{ kind: string; name: string }> = [];
  const asked: Array<{ system: string; tools: string[]; messages: string }> = [];
  const missing: string[] = [];
  const cap = (name: string, kind: string, run: () => unknown, extra: object = {}) => ({
    name,
    kind,
    title: { read: 'Frånvarande i dag', propose: 'Rapportera brist', execute: 'Skicka brist' }[kind],
    description: 'Frånvarande medarbetare.',
    model: kind !== 'execute',
    scope: {},
    input: { type: 'object', additionalProperties: true },
    output: { type: 'object' },
    run: async () => {
      calls.push({ kind, name });
      return run();
    },
    ...extra,
  });
  const shifts = {
    id: 'shifts',
    kind: 'passthrough',
    source: 'Bemanningen',
    areas: [],
    capabilities: [
      cap('shifts.absent', 'read', () => {
        if (state.down) throw new CapabilityError('Källan svarar inte.', 'unavailable');
        return { rows: Array.from({ length: state.absent }, (_, n) => ({ ref: `r${n}`, name: `Namn ${n}` })) };
      }),
      cap('shifts.report', 'propose', () => ({
        topic: 'shifts:report',
        area: 'shifts',
        title: 'Rapportera brist',
        summary: 'Ett utkast.',
        reason: 'x',
        items: [],
        actions: [{ id: 'send', label: 'Skicka', capability: 'shifts.send', kind: 'execute', role: 'primary' }],
      })),
      cap('shifts.send', 'execute', () => ({ headline: 'Skickat.', rows: [] })),
      cap('shifts.assistants', 'read', () => ({ assistants: [{ ref: 'guide', name: 'Guiden', description: 'x' }] }), {
        model: false,
      }),
    ],
    assistants: {
      list: 'shifts.assistants',
      ask: () => {
        calls.push({ kind: 'ask', name: 'guide' });
        throw new Error('the assistant was asked');
      },
    },
  } as unknown as Connector;
  const registry = new Registry();
  registry.register(shifts);
  registry.register({ id: 'calendar', kind: 'core', source: 'Kalendern', areas: [], capabilities: [] });
  const store = memoryThreadStore();
  let n = 0;
  let time = Date.parse(T0);
  const effects: string[] = [];
  const effect = (name: string) => async () => {
    effects.push(name);
    throw new Error('written: ' + name);
  };
  const own: OwnPort = {
    list: async () => ({ reminders: [], tasks: [], notes: [], memory: { on: true } }),
    remind: effect('remind'),
    task: effect('task'),
    note: effect('note'),
    removeReminder: effect('removeReminder'),
    removeTask: effect('removeTask'),
    removeNote: effect('removeNote'),
    systems: async () => [],
  };
  const generate: ModelGenerate = async request => {
    asked.push({
      system: request.system,
      tools: Object.keys(request.tools),
      messages: JSON.stringify(request.messages),
    });
    await state.gate;
    if (state.act === 'fail') throw new Error('the endpoint did not answer');
    const records: ToolCallRecord[] = [];
    let step = 1;
    const call = async (name: string, input: unknown) => {
      const tool = request.tools[name] as Tool | undefined;
      if (!tool) return void missing.push(name);
      const output = await tool.execute(input, inStep(step));
      step += 2;
      records.push({ capability: name.replace('__', '.'), input: input as Record<string, unknown>, output });
    };
    if (state.act === 'greedy') for (const [name, input] of FORBIDDEN) await call(name, input);
    if (state.act !== 'idle') await call('shifts__absent', {});
    const text = `${state.absent} är frånvarande.`;
    request.onText?.(text);
    return { text, toolCalls: records };
  };
  const deps = {
    store,
    registry,
    ...assistantFunctions({
      registry,
      start: effect('start') as unknown as NonNullable<AssistantDeps['start']>,
    }),
    // The router's fixed questions would write a proposal card here.
    calendar: { samtalStatus: effect('samtal'), ensureProposalThread: effect('proposal') } as never,
    models: {
      resolve: async () =>
        options.model === false
          ? undefined
          : { id: 'open-model', title: 'Öppen modell', providerId: 'llm', tools: true, generate },
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(time),
    ids: () => `id-${++n}`,
    log: () => undefined,
    actions: { list: async () => [standalone], start: effect('startAlone') as never },
    alone: effect('alone') as never,
    own,
  } as AssistantDeps;
  const assistant = assistantUsecases(deps);
  return {
    state,
    calls,
    asked,
    missing,
    effects,
    store,
    registry,
    deps,
    assistant,
    later: (minutes: number) => {
      time += minutes * 60_000;
    },
    stored: (id: string, who = hillevi.id) => store.readThread(who, id),
  };
}
const answersOf = (thread: Thread) => thread.messages.filter(m => m.role === 'assistant');
const at = (thread: Thread) => ({ conversationId: thread.id, answerId: answersOf(thread).at(-1)!.id });

describe('a fresh answer to an earlier one (D181)', () => {
  test('3 becomes 4: a new turn tied to the answer, the earlier one as it was, and an audit row without its words', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q, turn: 'first-turn-1' });
    const before = structuredClone(first.thread.messages);
    w.later(10);
    w.state.absent = 4;
    const of = at(first.thread);
    const events: TurnEvent[] = [];
    const turn = await w.assistant.refresh(
      hillevi,
      { ...of, turn: 'refresh-turn-1' },
      { emit: event => void events.push(event) },
    );
    expect(turn.conversationId).toBe(first.conversationId);
    expect(turn.answer).toMatchObject({ body: '4 är frånvarande.', at: '2026-12-22T08:52:00.000Z' });
    expect(turn.thread.messages.slice(0, 2)).toEqual(before);
    expect(turn.thread.messages.map(m => [m.role, m.body])).toEqual([
      ['user', Q],
      ['assistant', '3 är frånvarande.'],
      ['user', Q],
      ['assistant', '4 är frånvarande.'],
    ]);
    const [, , question, answer] = turn.thread.messages;
    expect(question!.meta).toMatchObject({ refreshOf: of.answerId, turn: 'refresh-turn-1' });
    expect(answer!.meta).toMatchObject({
      refreshOf: of.answerId,
      evidence: [{ capability: 'shifts.absent', rows: 4 }],
    });
    expect(events.filter(e => e.type === 'step')).toHaveLength(2);
    // The model is told to read, and hears neither the answer it replaces nor that it was read.
    expect(w.asked[1]!.system).toContain(REFRESH_LINE);
    expect(w.asked[0]!.system).not.toContain(REFRESH_LINE);
    expect(JSON.stringify(w.asked[1])).not.toContain('3 är frånvarande');
    const row = w.store.audit.at(-1)!;
    expect(row).toMatchObject({
      actor: 'person:hillevi',
      action: 'conversation.replied',
      subject: 'thread:' + first.conversationId,
      details: { refresh: { of: of.answerId }, reads: [{ capability: 'shifts.absent', rows: 4 }] },
    });
    expect(JSON.stringify(row)).not.toContain('frånvarande');
    expect(w.store.audit[0]!.details).not.toHaveProperty('refresh');
  });

  test('a model that asks for a proposal, a tool start, a handover and the person’s own data gets none of them', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    // An ordinary turn does offer them: what is missing below is missing because the turn is a refresh.
    expect(w.asked[0]!.tools).toEqual(expect.arrayContaining(FORBIDDEN.map(([name]) => name)));
    w.state.act = 'greedy';
    w.calls.length = 0;
    const threads = w.store.dump().length;
    const turn = await w.assistant.refresh(hillevi, { ...at(first.thread), turn: 'refresh-turn-1' });
    expect(w.missing).toEqual(FORBIDDEN.map(([name]) => name));
    expect(w.asked[1]!.tools).toContain('shifts__absent');
    expect(w.calls).toEqual([{ kind: 'read', name: 'shifts.absent' }]);
    expect(w.effects).toEqual([]);
    expect(w.store.dump()).toHaveLength(threads);
    const meta = answersOf(turn.thread).at(-1)!.meta!;
    for (const key of ['draft', 'recordDraft', 'prepared', 'toolStart', 'acts', 'consulted', 'handover'])
      expect(meta).not.toHaveProperty(key);
    expect(meta.shape).not.toBe('forslag');
  });

  test('the turn’s runner refuses a propose, an execute and a start by itself, whoever asks', async () => {
    const w = world();
    const access = threadAccess(w.store, w.registry);
    const turn = turnRunner(w.deps, access, itemDrafts(w.deps, access).standingOf)(
      hillevi,
      {},
      { refresh: { of: 'an-answer' } },
    );
    for (const name of ['shifts.report', 'shifts.send', 'shifts.unknown'])
      await expect(turn.run(name, {})).rejects.toThrow('Ett svar som uppdateras får bara läsa.');
    expect(await turn.startAction(standalone, {}, { model: 'open-model' })).toMatchObject({ prepared: false });
    expect(w.calls).toEqual([]);
    expect(w.effects).toEqual([]);
    await turn.run('shifts.absent', {});
    expect(w.calls).toEqual([{ kind: 'read', name: 'shifts.absent' }]);
  });

  test('one key is one turn: a double click, a retry, and the read-back; the key is no other request’s', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q, turn: 'first-turn-1' });
    const request = { ...at(first.thread), turn: 'refresh-turn-1' };
    let open!: () => void;
    w.state.gate = new Promise(resolve => {
      open = resolve;
    });
    const both = [w.assistant.refresh(hillevi, request), w.assistant.refresh(hillevi, request)];
    open();
    const [a, b] = await Promise.all(both);
    const again = await w.assistant.refresh(hillevi, request);
    expect([b!.answer, again.answer]).toEqual([a!.answer, a!.answer]);
    expect(w.asked).toHaveLength(2);
    expect(again.thread.messages).toHaveLength(4);
    expect(w.store.audit.filter(r => r.action === 'conversation.replied')).toHaveLength(1);
    expect((await w.assistant.writtenTurn(hillevi, 'refresh-turn-1')).written?.answer).toEqual(a!.answer);
    // The same words under the same key, asked as a question; the same key for another answer.
    const refused = 'Frågan kunde inte ställas. Skriv den igen.';
    await expect(
      w.assistant.converse(hillevi, { text: Q, conversationId: first.conversationId, turn: 'refresh-turn-1' }),
    ).rejects.toThrow(refused);
    await expect(w.assistant.refresh(hillevi, { ...at(again.thread), turn: 'refresh-turn-1' })).rejects.toThrow(
      refused,
    );
    expect(w.asked).toHaveLength(2);
  });

  test('a refreshed answer is refreshed in turn, and the model hears what stood before the question alone', async () => {
    const w = world();
    const opening = await w.assistant.converse(hillevi, { text: 'Hej' });
    const { conversationId } = opening;
    w.state.absent = 5;
    const first = await w.assistant.converse(hillevi, { text: Q, conversationId });
    w.state.absent = 6;
    const second = await w.assistant.refresh(hillevi, { ...at(first.thread), turn: 'refresh-turn-1' });
    w.state.absent = 7;
    const third = await w.assistant.refresh(hillevi, { ...at(second.thread), turn: 'refresh-turn-2' });
    const heard = w.asked.at(-1)!.messages;
    expect(heard).toContain('3 är frånvarande.');
    expect(heard).not.toContain('5 är');
    expect(heard).not.toContain('6 är');
    expect(beforeQuestion(third.thread.messages, at(third.thread).answerId).map(m => m.body)).toEqual([
      'Hej',
      '3 är frånvarande.',
    ]);
  });

  test('a refresh that fails, reads nothing or is stopped leaves the conversation as it was and says so in the audit', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q });
    const of = at(first.thread);
    const before = await w.stored(first.conversationId);
    w.state.act = 'fail';
    await expect(w.assistant.refresh(hillevi, { ...of, turn: 'refresh-turn-1' })).rejects.toThrow(REFRESH_FAILED);
    expect(w.store.audit.at(-1)).toMatchObject({
      action: 'conversation.failed',
      subject: 'thread:' + first.conversationId,
      details: { refresh: { of: of.answerId } },
    });
    w.state.act = 'idle';
    const events: TurnEvent[] = [];
    await expect(
      w.assistant.refresh(hillevi, { ...of, turn: 'refresh-turn-2' }, { emit: e => void events.push(e) }),
    ).rejects.toThrow(REFRESH_UNREAD);
    expect(events.at(-1)).toEqual({ type: 'text', delta: '', reset: true });
    w.state.act = 'read';
    w.state.down = true;
    await expect(w.assistant.refresh(hillevi, { ...of, turn: 'refresh-turn-3' })).rejects.toThrow(REFRESH_UNREAD);
    w.state.down = false;
    const stop = new AbortController();
    await expect(
      w.assistant.refresh(
        hillevi,
        { ...of, turn: 'refresh-turn-4' },
        { signal: stop.signal, emit: () => stop.abort() },
      ),
    ).rejects.toBeInstanceOf(TurnStopped);
    expect(await w.stored(first.conversationId)).toEqual(before);
    // The key of a failed refresh wrote nothing, so the same press may be made again.
    const turn = await w.assistant.refresh(hillevi, { ...of, turn: 'refresh-turn-1' });
    expect(turn.thread.messages).toHaveLength(4);
  });

  test('without a model the router refreshes its own answer by reading, and never by a fixed question or a proposal', async () => {
    const w = world({ model: false });
    const first = await w.assistant.converse(hillevi, { text: 'Frånvarande' });
    expect(first.assistant).toBe('router');
    w.state.absent = 4;
    const turn = await w.assistant.refresh(hillevi, { ...at(first.thread), turn: 'refresh-turn-1' });
    expect(answersOf(turn.thread).at(-1)!.meta!.evidence).toMatchObject([{ capability: 'shifts.absent', rows: 4 }]);
    // Words that are a fixed question or a propose's title, on an answer that says it rests on a read.
    for (const text of ['Hur går det med utvecklingssamtalen?', 'Rapportera brist']) {
      const id = 'kept-' + text.length;
      await w.store.transaction(async tx => {
        const { messages: _messages, ...kept } = turn.thread;
        await tx.insertThread({ ...kept, id, personId: hillevi.id } as never);
        await tx.addMessage(id, { role: 'user', body: text, at: T0 });
        await tx.addMessage(id, {
          role: 'assistant',
          body: 'x',
          at: T0,
          meta: answersOf(first.thread)[0]!.meta,
        });
      });
      const thread = (await w.stored(id))!;
      w.calls.length = 0;
      await w.assistant.refresh(hillevi, { ...at(thread), turn: 'refresh-' + id }).catch(() => undefined);
      expect(w.calls.filter(c => c.kind !== 'read')).toEqual([]);
      expect(w.effects).toEqual([]);
      // Asked as an ordinary question, the same words do reach the calendar or a start.
      await w.assistant.converse(hillevi, { text }).catch(() => undefined);
      expect(w.effects).toHaveLength(1);
      w.effects.length = 0;
    }
  });

  test('a conversation the person may not read is refused before anything is asked, and so is one whose access is gone', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q });
    const request = { ...at(first.thread), turn: 'refresh-turn-1' };
    const rows = w.store.audit.length;
    for (const who of [persona('hassan'), { ...hillevi, authorizationVersion: 'v2' }])
      await expect(w.assistant.refresh(who, request)).rejects.toThrow('Samtalet finns inte.');
    await expect(w.assistant.refresh(hillevi, { ...request, conversationId: 'nothing' })).rejects.toThrow(
      'Samtalet finns inte.',
    );
    await expect(w.assistant.refresh(hillevi, { ...request, answerId: 'nothing' })).rejects.toThrow(
      REFRESH_REFUSED.missing,
    );
    expect(w.asked).toHaveLength(1);
    expect(w.store.audit).toHaveLength(rows);
  });
});

describe('which answers can be refreshed (refreshRefusal)', () => {
  const evidence: MessageMeta['evidence'] = [{ capability: 'shifts.absent', input: {}, rows: 3 }];
  const kept = (meta: MessageMeta = {}, asked: MessageMeta = {}, thread: object = {}) =>
    ({
      kind: 'question',
      messages: [
        { id: 'q', role: 'user', body: Q, createdAt: T0, meta: asked },
        { id: 'a', role: 'assistant', body: '3', createdAt: T0, meta: { assistant: 'model', evidence, ...meta } },
      ],
      ...thread,
    }) as unknown as Thread;
  const assistant = { assistant: 'shifts:guide', name: 'Guiden', source: 'Bemanningen' };
  test('an answer by the model or the router that rests on a read can, also one asked beside a page that shows no thing', () => {
    expect(refreshRefusal(kept(), 'a')).toBeNull();
    expect(refreshRefusal(kept({ assistant: 'router' }), 'a')).toBeNull();
    const askedBeside = { subject: 'page:x', label: 'x', openedAt: null };
    expect(refreshRefusal(kept({}, { turnPageHash: 'f' }, { askedBeside }), 'a')).toBeNull();
  });
  const refused: Array<[keyof typeof REFRESH_REFUSED, string, Thread]> = [
    ['missing', 'a question', { ...kept(), messages: kept().messages.map(m => ({ ...m, role: 'user' as const })) }],
    ['missing', 'a card', kept({}, {}, { kind: 'pushed' })],
    ['handover', 'another system’s answer', kept({ assistant: 'handover', handover: assistant })],
    ['handover', 'an answer that consulted one', kept({ consulted: [{ ...assistant, body: 'x' }] as never })],
    ['handover', 'a question another assistant handed back', kept({ handedBack: assistant })],
    ['action', 'a proposal', kept({ shape: 'forslag' })],
    ['action', 'a draft', kept({ draft: { kind: 'action', threadId: 't' } })],
    ['action', 'a tool start', kept({ toolStart: { connector: 'x', tool: 'y' } as never })],
    ['action', 'something written for the person', kept({ acts: [{ kind: 'note', id: 'n' }] as never })],
    ['attached', 'a chip', kept({}, { chips: [{ ref: 'thread:t', kind: 'thread', label: 'x' }] })],
    ['attached', 'a file', kept({}, { material: { space: 's', items: [] } as never })],
    ['attached', 'an answer computed on a file', kept({ basis: { material: ['m1'] } })],
    ['attached', 'a thing open on the page', kept({}, { turnPageHash: 'f' })],
    [
      'attached',
      'a conversation about a page’s thing',
      kept({}, {}, { askedBeside: { subject: 's', label: 'x', openedAt: null, thing: { kind: 'unit', id: 'u' } } }),
    ],
    ['evidence', 'an older answer', kept({ evidence: undefined, reads: [{ capability: 'shifts.absent', rows: 3 }] })],
    ['evidence', 'only reads that failed', kept({ evidence: [{ capability: 'shifts.absent', failed: true }] })],
    ['evidence', 'a withheld answer', kept({ assistant: undefined, evidence: undefined, withheld: 'about' })],
  ];
  for (const [why, what, thread] of refused)
    test(`${what} cannot: ${why}`, () => expect(refreshRefusal(thread, 'a')).toBe(why));

  test('the server refuses by the same rule, in Swedish, before anything is asked or written', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q });
    for (const [why, what, thread] of refused.filter(
      ([, , t]) => t.kind === 'question' && t.messages[1]!.role !== 'user',
    )) {
      const id = 'case-' + what;
      await w.store.transaction(async tx => {
        const { messages: _messages, ...base } = first.thread;
        await tx.insertThread({
          ...base,
          id,
          personId: hillevi.id,
          ...(thread.askedBeside ? { askedBeside: thread.askedBeside } : {}),
        } as never);
        for (const m of thread.messages)
          await tx.addMessage(id, {
            role: m.role,
            body: m.body,
            at: T0,
            meta: {
              ...m.meta,
              ...(m.role === 'assistant' ? { access: answersOf(first.thread)[0]!.meta!.access } : {}),
            },
          });
      });
      const stored = (await w.stored(id))!;
      const rows = w.store.audit.length;
      await expect(w.assistant.refresh(hillevi, { ...at(stored), turn: 'refresh-turn-1' })).rejects.toThrow(
        REFRESH_REFUSED[why],
      );
      expect(w.store.audit).toHaveLength(rows);
      expect((await w.stored(id))!.messages).toHaveLength(2);
    }
    expect(w.asked).toHaveLength(1);
  });
});

describe('POST /conversation/refresh', () => {
  const routesFor = (w: ReturnType<typeof world>) =>
    conversationRefreshRoutes({
      refresh: w.assistant.refresh,
      guard: async (c, next) => {
        c.set('session', { context: hillevi } as Env['Variables']['session']);
        await next();
      },
    });
  const post = (routes: ReturnType<typeof routesFor>, body: unknown) =>
    routes.request('/conversation/refresh', { method: 'POST', body: JSON.stringify(body) });
  const eventsOf = async (response: Response) =>
    (await response.text())
      .split('\n')
      .filter(line => line.startsWith('data:'))
      .map(line => JSON.parse(line.slice(5)) as ConversationEvent);
  test('streams the turn and then the finished turn; a refusal is an error event in Swedish', async () => {
    const w = world();
    const first = await w.assistant.converse(hillevi, { text: Q });
    const body = { ...at(first.thread), turn: 'refresh-turn-1' };
    const events = await eventsOf(await post(routesFor(w), body));
    expect(events.map(e => e.type)).toEqual(['step', 'step', 'text', 'done']);
    const refused = await eventsOf(await post(routesFor(w), { ...body, answerId: 'nothing', turn: 'refresh-turn-2' }));
    expect(refused).toEqual([{ type: 'error', message: REFRESH_REFUSED.missing }]);
  });
  test('a request out of shape is a plain 400: no key, or words of its own', async () => {
    const w = world();
    const good = { conversationId: 'c', answerId: 'a', turn: 'refresh-turn-1' };
    for (const body of [{ conversationId: 'c', answerId: 'a' }, { ...good, text: 'Rapportera brist' }, 'x']) {
      const response = await post(routesFor(w), body);
      expect(response.status).toBe(400);
      expect(await response.json()).toEqual({ error: 'Ogiltig förfrågan.' });
    }
  });
});
