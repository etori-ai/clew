import { Registry } from '../registry';
import { describe, expect, test } from 'bun:test';
import type {
  AssistantAsk,
  AssistantAskEvent,
  AuthenticatedContext,
  ConsultedAnswer,
  TurnEvent,
} from '../../packages/contracts/src/index';
import { askRefusal, CapabilityError, openGovernance, type Connector } from '../../packages/connectors/src/index';
import { parseManifest, remoteConnector, type FetchLike } from '../../packages/connectors/src/remote';
import { createConnector, manifest as helloManifest } from '../../connectors/hello/connector.mjs';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases, HandoverOffered, heardBody, TurnStopped } from '../../apps/server/src/assistant';
import { CONSULT_MATERIAL_MAX, modelTime } from '../../apps/server/src/assistant/consult';
import type { AssistantDeps, ManagedPerson } from '../../apps/server/src/assistant/ports';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import type { ModelGenerate } from '../../apps/server/src/assistant/model';
import { assertionFor, testJwks } from '../connector-authority';

/**
 * Clew's own assistant consults another system's assistant in the middle of its turn (D177 item 9, D176 item 3): over
 * the hello connector's example assistant behind the real transport and registry, a scripted source of two more, the
 * memory store and a model the test plays. The person's words go out as written and alone, the answer is kept and drawn
 * as that assistant's own, the model gets it as material, and every consult has its audit row in the turn's transaction.
 */
const secret = 'test-secret-test-secret';
const persona = (id: string, role: 'manager' | 'employee' = 'manager'): AuthenticatedContext => ({
  id,
  name: id === 'hillevi' ? 'Hillevi Berg' : 'Hassan Ali',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role,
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
const T0 = '2026-12-11T07:00:00.000Z';
const GUIDE = 'hello:guide';
const HR = 'kunskap:hr';
const IT = 'kunskap:it';
const Q = 'Vad gäller för föräldraledighet enligt avtalet?';
const helloSaid = (question: string, n = 1) =>
  `Hej Hillevi Berg! Du frågade: ”${question}”. Det är fråga ${n} i det här samtalet.`;

type Tool = { execute: (input: unknown, options: unknown) => Promise<any> };
/** The options the model's SDK hands a tool's execute in a step: the messages of that step, by their count. */
const inStep = (n: number) => ({ messages: Array.from({ length: n }, () => ({})) });

/** A source with two assistants whose answers the test scripts, each question to it recorded. */
const kunskap = (
  answers: Partial<Record<'hr' | 'it', () => AsyncIterable<AssistantAskEvent>>>,
  asked: AssistantAsk[] = [],
  onListing?: () => void,
): Connector => ({
  id: 'kunskap',
  kind: 'passthrough',
  source: 'Kunskapsbanken',
  areas: [],
  capabilities: [
    {
      name: 'kunskap.assistants',
      kind: 'read',
      title: 'Assistenter',
      description: 'x',
      input: { type: 'object', properties: {}, additionalProperties: false } as never,
      output: { type: 'object' } as never,
      model: false,
      scope: {},
      run: async () => {
        onListing?.();
        return {
          assistants: [
            { ref: 'hr', name: 'HR-assistenten', description: 'Anställning och ledighet.' },
            { ref: 'it', name: 'IT-assistenten', description: 'Datorer och behörigheter.' },
          ],
        };
      },
    },
  ],
  assistants: {
    list: 'kunskap.assistants',
    ask: (_actor, ask) => {
      asked.push(ask);
      return answers[ask.assistant as 'hr' | 'it']!();
    },
  },
});
/** An assistant that answers `text`, in pieces no longer than the protocol lets one event be. */
const answering = (text: string) =>
  async function* (): AsyncIterable<AssistantAskEvent> {
    for (let i = 0; i < text.length; i += 1000) yield { type: 'text', delta: text.slice(i, i + 1000) };
    yield { type: 'done', session: 'k-1' };
  };

function world(
  options: {
    generate?: ModelGenerate;
    extra?: Connector[];
    /** The people the asker manages. */
    people?: ManagedPerson[];
    /** Whether the connections' assistants are consulted without asking: yes unless the test says no. */
    unasked?: boolean;
    consultMs?: number;
    /** The store the turn writes to, when the test stands in front of the memory store. */
    store?: (store: ReturnType<typeof memoryThreadStore>) => ReturnType<typeof memoryThreadStore>;
  } = {},
) {
  const registry = new Registry();
  const hello = createConnector({ jwks: testJwks, secret, clewUrl: 'http://clew' });
  const sent: Array<{ path: string; body: any }> = [];
  const connectorFetch: FetchLike = (input, init) => {
    sent.push({ path: new URL(String(input)).pathname, body: JSON.parse(String(init?.body ?? 'null')) });
    return hello.handle(new Request(input, init));
  };
  registry.register(
    remoteConnector(parseManifest(helloManifest, 'hello'), {
      url: 'http://hello',
      key: secret,
      assert: assertionFor('hello', secret),
      fetch: connectorFetch,
    }),
  );
  for (const c of options.extra ?? []) registry.register(c);
  const unasked = (id: string, list: string) =>
    registry.govern(id, { ...openGovernance(), capabilities: { [list]: { consult: true } } });
  if (options.unasked !== false) {
    unasked('hello', 'hello.assistants');
    if (options.extra?.some(c => c.id === 'kunskap')) unasked('kunskap', 'kunskap.assistants');
  }
  const store = memoryThreadStore();
  let n = 0;
  const deps = {
    store: options.store ? options.store(store) : store,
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
    ids: () => `id-${++n}`,
    log: () => undefined,
    ...(options.consultMs ? { consultMs: options.consultMs } : {}),
    ...(options.people
      ? { people: async (p: AuthenticatedContext) => (p.role === 'manager' ? options.people! : []) }
      : {}),
  } satisfies AssistantDeps;
  return { registry, store, sent, assistant: assistantUsecases(deps) };
}
/** What the hello service was asked, as it was sent. */
const asks = (w: ReturnType<typeof world>) => w.sent.filter(s => s.path === '/clew/ask').map(s => s.body.ask);
/** A model that consults the assistants the test names, one per step, then answers `text`; what it heard is kept. */
const consulting =
  (
    assistants: string[],
    text: string,
    seen: { system?: string; tools?: string[]; outputs: any[]; messages?: unknown[] } = { outputs: [] },
  ): ModelGenerate =>
  async ({ system, tools, onText, messages }) => {
    seen.system = system;
    seen.tools = Object.keys(tools);
    seen.messages = messages;
    let step = 1;
    for (const assistant of assistants) {
      seen.outputs.push(await (tools['clew__consult'] as Tool).execute({ assistant }, inStep(step)));
      step += 2;
    }
    if (text) onText?.(text);
    return {
      text,
      toolCalls: assistants.map((assistant, i) => ({
        capability: 'clew.consult',
        input: { assistant },
        output: seen.outputs[i],
      })),
    };
  };
const consultedRows = (w: ReturnType<typeof world>) => w.store.audit.filter(a => a.action === 'conversation.consulted');

describe('an assistant consulted without asking first (D177 item 9)', () => {
  test('is asked once with the person’s words; its answer is drawn and kept as its own, the model adds to it, and the turn has one audit row per consult beside its own', async () => {
    const seen = { outputs: [] as any[] } as { system?: string; tools?: string[]; outputs: any[] };
    const w = world({ generate: consulting([GUIDE], 'Själv ser jag inget i din kalender om det.', seen) });
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(hillevi, { text: Q }, { emit: e => events.push(e), offers: true });
    // The question went as written and alone: no session, nothing attached.
    expect(asks(w)).toEqual([{ question: Q, assistant: 'guide' }]);
    expect(seen.tools).toContain('clew__consult');
    expect(seen.system).toContain('Assistenter du kan rådfråga direkt:');
    expect(seen.system).toContain('- hello:guide: Hello-guiden i Hello. Exempelassistenten i hello-anslutningen.');
    expect(seen.system).not.toContain('Assistenter du kan lämna frågan till:');
    // The model is handed the answer as material, with what it may do with it.
    expect(seen.outputs[0]).toEqual({
      consulted: true,
      assistent: 'Hello-guiden',
      system: 'Hello',
      svar: helloSaid(Q),
      källor: 1,
      note: expect.stringContaining('Upprepa det aldrig och skriv det aldrig som ditt eget.'),
    });
    // Heard in order: the assistant's surface, its step, its words, the step done, the answer as kept, then Clew's own.
    const who = { id: GUIDE, name: 'Hello-guiden', source: 'Hello' };
    const answer: ConsultedAnswer = {
      assistant: GUIDE,
      name: 'Hello-guiden',
      source: 'Hello',
      body: helloSaid(Q),
      cites: [{ label: 'Hello-anslutningens exempel' }],
    };
    const step = { id: 'steg-1', capability: 'clew.handover', title: 'Frågar Hello-guiden', source: 'Hello' };
    const heard = events.filter(e => ['consult', 'consulted', 'step', 'text'].includes(e.type));
    expect(heard[0]).toEqual({ type: 'consult', assistant: who, delta: '' });
    expect(heard[1]).toEqual({ type: 'step', step: { ...step, status: 'running' } });
    const words = heard.slice(2).filter(e => e.type === 'consult');
    expect(words.map(e => (e as { delta: string }).delta).join('')).toBe(helloSaid(Q));
    expect(heard.slice(2 + words.length)).toEqual([
      { type: 'step', step: { ...step, status: 'complete', ms: 0 } },
      { type: 'consulted', answer },
      { type: 'text', delta: 'Själv ser jag inget i din kalender om det.' },
    ]);
    // Kept as the assistant's own, unchanged, with Clew's own addition as the answer's body.
    expect(turn.assistant).toBe('model');
    expect(turn.answer.body).toBe('Själv ser jag inget i din kalender om det.');
    const meta = turn.thread.messages[1]!.meta!;
    expect(meta.consulted).toEqual([answer]);
    // The consult is not a read of the turn's.
    expect(meta.toolCalls).toBeUndefined();
    expect(meta.basis).toMatchObject({ connectors: ['hello'], capabilities: ['hello.assistants'] });
    expect(meta.access!.connectors).toContain('hello');
    expect(meta.access!.capabilities).toContain('hello.assistants');
    // The conversation remembers the exchange, so the next question continues it.
    expect(turn.thread.handover).toMatchObject({ assistant: GUIDE, name: 'Hello-guiden', session: 'hello-1' });
    // One row per consult and the turn's own, in the turn's transaction, never a word of the question or the answers.
    const subject = 'thread:' + turn.conversationId;
    expect(w.store.audit.map(a => a.action)).toEqual(['conversation.consulted', 'conversation.asked']);
    expect(w.store.audit[0]).toEqual({
      actor: 'person:hillevi',
      action: 'conversation.consulted',
      subject,
      at: T0,
      details: { assistant: GUIDE, connector: 'hello', session: 'new', direct: true, cites: 1, ms: 0 },
    });
    expect(w.store.audit[1]).toMatchObject({ action: 'conversation.asked', subject, at: T0 });
    const audit = JSON.stringify(w.store.audit);
    for (const word of ['föräldraledighet', 'Hej Hillevi', 'kalender']) expect(audit).not.toContain(word);
  });
  test('its audit row is written with the turn: a turn that cannot be written leaves none, and its failure says what was consulted', async () => {
    const w = world({
      generate: consulting([GUIDE], 'Inget mer.'),
      store: store =>
        new Proxy(store, {
          get: (target, key) =>
            key === 'transaction'
              ? (work: (tx: any) => Promise<unknown>) =>
                  target.transaction(tx =>
                    work(
                      new Proxy(tx, {
                        get: (t, k) =>
                          k === 'addMessage'
                            ? async (id: string, m: { role: string }) => {
                                if (m.role === 'assistant') throw new Error('disk full');
                                return (t as any).addMessage(id, m);
                              }
                            : Reflect.get(t, k),
                      }),
                    ),
                  )
              : Reflect.get(target, key),
        }),
    });
    await expect(w.assistant.converse(hillevi, { text: Q }, { offers: true })).rejects.toThrow('disk full');
    expect(asks(w)).toHaveLength(1);
    expect(consultedRows(w)).toEqual([]);
    expect(w.store.audit.map(a => a.action)).toEqual(['conversation.failed']);
    expect(w.store.audit[0]!.details).toMatchObject({
      consulted: [{ assistant: GUIDE, connector: 'hello', session: 'new', direct: true, cites: 1, ms: 0 }],
    });
  });
  test('the model may add nothing: an empty answer of its own stands under the consulted one, and offers nothing', async () => {
    const w = world({ generate: consulting([GUIDE], '') });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(turn.assistant).toBe('model');
    expect(turn.answer.body).toBe('');
    expect(turn.followUps).toEqual([]);
    expect(turn.thread.messages[1]!.meta!.consulted).toHaveLength(1);
    // The conversation is summed up by the answer it has.
    expect(turn.thread.summary).toBe(helloSaid(Q));
    expect(w.store.audit.map(a => a.action)).toEqual(['conversation.consulted', 'conversation.asked']);
  });
  test('a model that fails after the consult leaves the answer standing alone, and the router does not guess beside it', async () => {
    const failing: ModelGenerate = async ({ tools }) => {
      await (tools['clew__consult'] as Tool).execute({ assistant: GUIDE }, inStep(1));
      throw new Error('model down');
    };
    const w = world({ generate: failing });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(turn.answer.body).toBe('');
    expect(turn.thread.messages[1]!.meta!.consulted).toEqual([expect.objectContaining({ body: helloSaid(Q) })]);
    expect(w.store.audit.map(a => a.action)).toEqual(['conversation.consulted', 'conversation.asked']);
  });
  test('the model is handed at most the material limit of a long answer, and the answer is kept whole', async () => {
    const long = 'Rutinen säger så här. '.repeat(400);
    const seen = { outputs: [] as any[] };
    const w = world({
      generate: consulting([HR], 'Kort tillägg.', seen),
      extra: [kunskap({ hr: answering(long) })],
    });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    const material = seen.outputs[0];
    expect(long.length).toBeGreaterThan(CONSULT_MATERIAL_MAX);
    expect([...material.svar].length).toBe(CONSULT_MATERIAL_MAX);
    expect(material.svar.endsWith('(förkortat)')).toBe(true);
    expect(material.förkortat).toBe(true);
    expect(turn.thread.messages[1]!.meta!.consulted![0]!.body).toBe(long);
    expect(turn.thread.messages[1]!.meta!.consulted![0]!.cut).toBeUndefined();
  });
});

describe('what is not consulted (D177 item 9, D125 items 11 and 13)', () => {
  const managed = [{ key: 'anna', userName: 'anna', name: 'Anna Lindqvist', unit: 'Skönsmons skola' }];
  test('revoking automatic consultation after listing prevents the send, but a person can still hand over', async () => {
    const seen = { outputs: [] as unknown[] };
    const w = world({
      generate: req => {
        w.registry.govern('hello', openGovernance());
        return consulting([GUIDE], 'Klart.', seen)(req);
      },
    });
    await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(seen.outputs).toMatchObject([{ consulted: false }]);
    expect(asks(w)).toEqual([]);
    const handed = await w.assistant.converse(hillevi, { text: Q, assistant: GUIDE });
    expect(handed.assistant).toBe('handover');
    expect(asks(w)).toEqual([{ assistant: 'guide', question: Q }]);
  });
  test('a revocation during the final listing prevents the question from leaving', async () => {
    let listings = 0;
    const asked: AssistantAsk[] = [];
    const w = world({
      generate: consulting([HR], 'Jag svarar själv.'),
      extra: [
        kunskap({ hr: answering('Svar') }, asked, () => {
          // The model saw the first listing. The source lists again just before the question is sent.
          if (++listings === 2) w.registry.govern('kunskap', openGovernance());
        }),
      ],
    });
    await w.assistant.converse(hillevi, { text: Q });
    expect(listings).toBe(2);
    expect(asked).toEqual([]);
  });
  test('a model denied access while the source answers gets neither its text nor its session', async () => {
    const seen = { outputs: [] as unknown[] };
    const asked: AssistantAsk[] = [];
    const w = world({
      generate: consulting([HR], 'Jag svarar själv.', seen),
      extra: [
        kunskap(
          {
            hr: async function* () {
              yield { type: 'text', delta: 'Privat svar' };
              w.registry.govern('kunskap', {
                ...openGovernance(),
                capabilities: { 'kunskap.assistants': { consult: true, model: false } },
              });
              yield { type: 'done', session: 'privat-session' };
            },
          },
          asked,
        ),
      ],
    });
    const turn = await w.assistant.converse(hillevi, { text: Q });
    expect(asked).toEqual([{ assistant: 'hr', question: Q }]);
    expect(seen.outputs).toMatchObject([{ consulted: false }]);
    expect(turn.thread.messages.at(-1)?.meta?.consulted).toMatchObject([{ assistant: HR, failed: true }]);
    expect(JSON.stringify([seen.outputs, turn.thread])).not.toMatch(/Privat svar|privat-session/);
  });
  test('standing instructions and questions with working material never list or consult another assistant', async () => {
    const prompts: Array<{ system: string; tools: string[] }> = [];
    const w = world({
      generate: async request => {
        prompts.push({ system: request.system, tools: Object.keys(request.tools) });
        if (request.tools['clew__consult']) return consulting([GUIDE], 'Klart.')(request);
        return { text: 'Klart.', toolCalls: [] };
      },
    });
    await w.assistant.converse(hillevi, { text: Q, turn: 'task-run-1' }, {}, { standing: { task: 'task-1' } });
    await w.assistant.converse(
      hillevi,
      { text: Q, material: 'bbc54586-ea31-4116-a217-57df57265a70' },
      { offers: true },
    );
    expect(prompts).toHaveLength(2);
    for (const prompt of prompts) {
      expect(prompt.tools).not.toContain('clew__consult');
      expect(prompt.system).not.toContain('Hello-guiden');
    }
    expect(w.sent).toEqual([]);
    expect(consultedRows(w)).toEqual([]);
    await w.assistant.converse(hillevi, { text: Q });
    expect(asks(w)).toEqual([{ assistant: 'guide', question: Q }]);
  });
  test('with the switch off the choice ends in the offer to the person, and nothing is sent', async () => {
    const seen = { outputs: [] as any[] } as { system?: string; outputs: any[] };
    const w = world({ generate: consulting([GUIDE], 'Skrivet ändå.', seen), unasked: false });
    const offered = await w.assistant.converse(hillevi, { text: Q }, { offers: true }).catch(e => e);
    expect(offered).toBeInstanceOf(HandoverOffered);
    expect(seen.outputs[0]).toMatchObject({ handed: true });
    expect(seen.system).toContain('Assistenter du kan lämna frågan till:');
    expect(seen.system).not.toContain('Assistenter du kan rådfråga direkt');
    expect(asks(w)).toEqual([]);
    expect(consultedRows(w)).toEqual([]);
  });
  test('where the person cannot be asked, an assistant consulted without asking still is, and one that asks first is not listed or asked for', async () => {
    // Hem's line, the pane beside a page and a person who said no to an offer ask with `own`; a caller that cannot
    // carry an offer passes no `offers`. The administrator's switch is what lets the consult happen there.
    const seen = { outputs: [] as any[] } as { system?: string; tools?: string[]; outputs: any[] };
    const on = world({ generate: consulting([GUIDE], '', seen) });
    const turn = await on.assistant.converse(hillevi, { text: Q, own: true }, { offers: true });
    expect(asks(on)).toEqual([{ question: Q, assistant: 'guide' }]);
    expect(turn.thread.messages[1]!.meta!.consulted).toHaveLength(1);
    expect(seen.system).toContain('Assistenter du kan rådfråga direkt:');
    expect(consultedRows(on)).toHaveLength(1);
    const quiet = world({ generate: consulting([GUIDE], '') });
    await quiet.assistant.converse(hillevi, { text: Q });
    expect(asks(quiet)).toEqual([{ question: Q, assistant: 'guide' }]);
    // With the switch off there is nobody to consult and nobody to offer: no tool, and no source is asked for its list.
    const heard = { outputs: [] as any[] } as { system?: string; tools?: string[]; outputs: any[] };
    const off = world({
      generate: async ({ system, tools }) => {
        heard.system = system;
        heard.tools = Object.keys(tools);
        return { text: 'Själv.', toolCalls: [] };
      },
      unasked: false,
    });
    await off.assistant.converse(hillevi, { text: Q, own: true }, { offers: true });
    expect(heard.tools).not.toContain('clew__consult');
    expect(heard.system).not.toContain('Assistenter du kan');
    expect(off.sent).toEqual([]);
    expect(consultedRows(off)).toEqual([]);
  });
  test('a question that names someone the person manages is held: nothing is sent or offered, the model answers itself, and the turn’s row says so without the name', async () => {
    for (const unasked of [true, false]) {
      const seen = { outputs: [] as any[] };
      const w = world({ generate: consulting([GUIDE], 'Det svarar jag på själv.', seen), people: managed, unasked });
      const turn = await w.assistant.converse(
        hillevi,
        { text: 'Hur länge får Anna Lindqvist vara föräldraledig?' },
        { offers: true },
      );
      expect(seen.outputs[0]).toEqual({ handed: false, note: expect.stringContaining('Inget har lämnat Clew') });
      expect(asks(w)).toEqual([]);
      expect(turn.assistant).toBe('model');
      expect(turn.thread.messages[1]!.meta!.consulted).toBeUndefined();
      expect(consultedRows(w)).toEqual([]);
      expect(w.store.audit.at(-1)).toMatchObject({
        action: 'conversation.asked',
        details: { assistantHeld: 'person' },
      });
      expect(JSON.stringify(w.store.audit)).not.toContain('Anna');
    }
  });
  test('a question that names one of the person’s open cards is held the same way, and its row names no card', async () => {
    const seen = { outputs: [] as any[] };
    const w = world({ generate: consulting([GUIDE], 'Jag svarar själv.', seen) });
    await w.store.transaction(tx =>
      tx.insertThread({
        id: 'kort-1',
        personId: 'hillevi',
        kind: 'pushed',
        topic: 'hello',
        title: 'Föräldraledighet avtalet',
        state: 'open',
        week: null,
        connector: 'hello',
        area: 'hello',
        summary: 'x',
        items: [],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'x', source: 'Hello', at: T0 },
        createdAt: T0,
        updatedAt: T0,
        sourceAuthorization: 'v1',
      }),
    );
    await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(seen.outputs[0]).toEqual({ handed: false, note: expect.stringContaining('Inget har lämnat Clew') });
    expect(asks(w)).toEqual([]);
    const row = w.store.audit.at(-1)!;
    expect(row).toMatchObject({ action: 'conversation.asked', details: { assistantHeld: 'card' } });
    // What was held is said by kind: the card the turn named is in the row as any named card is, never as held.
    expect(row.details!.assistantHeld).toBe('card');
  });
  test('an assistant that does not answer is kept as failed in Clew’s words, and the model is told so and answers itself', async () => {
    const seen = { outputs: [] as any[] };
    const asked: AssistantAsk[] = [];
    const w = world({
      generate: consulting([HR], 'Då svarar jag själv: se avtalet.', seen),
      extra: [
        kunskap(
          {
            hr: async function* () {
              throw new CapabilityError('the source said something of its own', 'unavailable');
            },
          },
          asked,
        ),
      ],
    });
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(hillevi, { text: Q }, { emit: e => events.push(e), offers: true });
    expect(asked).toEqual([{ assistant: 'hr', question: Q }]);
    expect(seen.outputs[0]).toEqual({ consulted: false, note: expect.stringContaining('HR-assistenten svarade inte') });
    const failed: ConsultedAnswer = {
      assistant: HR,
      name: 'HR-assistenten',
      source: 'Kunskapsbanken',
      body: askRefusal('unavailable', 'Kunskapsbanken'),
      failed: true,
    };
    expect(turn.thread.messages[1]!.meta!.consulted).toEqual([failed]);
    expect(turn.answer.body).toBe('Då svarar jag själv: se avtalet.');
    expect(events).toContainEqual({ type: 'consulted', answer: failed });
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'step', step: expect.objectContaining({ status: 'error' }) }),
    );
    expect(consultedRows(w)[0]!.details).toEqual({
      assistant: HR,
      connector: 'kunskap',
      session: 'new',
      direct: true,
      cites: 0,
      ms: 0,
      failed: 'unavailable',
    });
    expect(JSON.stringify(w.store.audit)).not.toContain('the source said');
  });
  test('an assistant that takes longer than its own limit has not answered, and the turn goes on', async () => {
    const seen = { outputs: [] as any[] };
    const w = world({
      generate: consulting([HR], 'Jag svarar själv.', seen),
      consultMs: 30,
      extra: [
        kunskap({
          hr: async function* () {
            yield { type: 'text', delta: 'Jag börjar' };
            await new Promise(() => undefined);
          },
        }),
      ],
    });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(seen.outputs[0]).toMatchObject({ consulted: false });
    expect(turn.thread.messages[1]!.meta!.consulted).toEqual([
      expect.objectContaining({ body: askRefusal('unavailable', 'Kunskapsbanken'), failed: true }),
    ]);
    expect(consultedRows(w)[0]!.details).toMatchObject({ failed: 'unavailable' });
  });
});

describe('how many, and how often (D177 item 9)', () => {
  test('one assistant at a time: a second in the same step is refused and nothing is sent to it; in a later step it is asked', async () => {
    const asked: AssistantAsk[] = [];
    const outputs: any[] = [];
    const parallel: ModelGenerate = async ({ tools }) => {
      const consult = tools['clew__consult'] as Tool;
      outputs.push(
        ...(await Promise.all([
          consult.execute({ assistant: GUIDE }, inStep(1)),
          consult.execute({ assistant: HR }, inStep(1)),
        ])),
      );
      // The same step, after the first has answered: still that step.
      outputs.push(await consult.execute({ assistant: HR }, inStep(1)));
      outputs.push(await consult.execute({ assistant: HR }, inStep(3)));
      return { text: 'Klart.', toolCalls: [] };
    };
    const w = world({ generate: parallel, extra: [kunskap({ hr: answering('Ledighet enligt avtalet.') }, asked)] });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(outputs[0]).toMatchObject({ consulted: true });
    expect(outputs[1]).toEqual({ consulted: false, note: expect.stringContaining('En assistent i taget') });
    expect(outputs[2]).toEqual({ consulted: false, note: expect.stringContaining('En assistent i taget') });
    expect(outputs[3]).toMatchObject({ consulted: true, assistent: 'HR-assistenten' });
    expect(asks(w)).toHaveLength(1);
    expect(asked).toHaveLength(1);
    expect(turn.thread.messages[1]!.meta!.consulted!.map(c => c.assistant)).toEqual([GUIDE, HR]);
  });
  test('two in a turn at most, in the order asked, each once; a third is refused and sent nothing', async () => {
    const seen = { outputs: [] as any[] };
    const asked: AssistantAsk[] = [];
    const w = world({
      generate: consulting([GUIDE, GUIDE, HR, IT], 'Klart.', seen),
      extra: [kunskap({ hr: answering('Ledighet.'), it: answering('Datorer.') }, asked)],
    });
    const turn = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    expect(seen.outputs[0]).toMatchObject({ consulted: true });
    expect(seen.outputs[1]).toEqual({ consulted: false, note: expect.stringContaining('har redan fått frågan') });
    expect(seen.outputs[2]).toMatchObject({ consulted: true });
    expect(seen.outputs[3]).toEqual({ consulted: false, note: expect.stringContaining('Högst 2') });
    expect(asks(w)).toHaveLength(1);
    expect(asked.map(a => a.assistant)).toEqual(['hr']);
    expect(turn.thread.messages[1]!.meta!.consulted!.map(c => c.assistant)).toEqual([GUIDE, HR]);
    expect(consultedRows(w).map(r => r.details!.assistant)).toEqual([GUIDE, HR]);
    expect(turn.thread.messages[1]!.meta!.basis!.connectors).toEqual(['hello', 'kunskap']);
  });
  test('a follow-up continues the assistant’s conversation, and its row says so', async () => {
    const w = world({ generate: consulting([GUIDE], 'Inget mer.') });
    const first = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    const next = await w.assistant.converse(
      hillevi,
      { text: 'Och för tillfällig föräldrapenning?', conversationId: first.conversationId },
      { offers: true },
    );
    expect(asks(w)[1]).toEqual({
      question: 'Och för tillfällig föräldrapenning?',
      assistant: 'guide',
      session: 'hello-1',
    });
    expect(next.thread.messages[3]!.meta!.consulted![0]!.body).toBe(
      helloSaid('Och för tillfällig föräldrapenning?', 2),
    );
    expect(consultedRows(w).map(r => r.details!.session)).toEqual(['new', 'continued']);
  });
  test('a question sent again under its key never reaches the assistant twice, though the first send was stopped', async () => {
    const KEY = 'c0ffee00-1234-4abc-9def-0123456789ab';
    const stop = new AbortController();
    const outputs: any[] = [];
    // The first send is stopped as the assistant has answered; the second asks for the same assistant again.
    const model: ModelGenerate = async ({ tools }) => {
      outputs.push(await (tools['clew__consult'] as Tool).execute({ assistant: GUIDE }, inStep(1)));
      if (outputs.length === 1) stop.abort();
      return { text: 'Jag svarar själv.', toolCalls: [] };
    };
    const w = world({ generate: model });
    const stopped = await w.assistant
      .converse(hillevi, { text: Q, turn: KEY }, { offers: true, signal: stop.signal })
      .catch(e => e);
    expect(stopped).toBeInstanceOf(TurnStopped);
    expect(asks(w)).toHaveLength(1);
    // Nothing of the turn is written, and its row says the question left Clew.
    expect(w.store.audit.map(a => a.action)).toEqual(['conversation.stopped']);
    expect(w.store.audit[0]!.details!.consulted).toEqual([
      { assistant: GUIDE, connector: 'hello', session: 'new', direct: true, cites: 1, ms: 0 },
    ]);
    const turn = await w.assistant.converse(hillevi, { text: Q, turn: KEY }, { offers: true });
    expect(outputs[1]).toEqual({ consulted: false, note: expect.stringContaining('redan skickats') });
    expect(asks(w)).toHaveLength(1);
    expect(turn.answer.body).toBe('Jag svarar själv.');
    expect(turn.thread.messages[1]!.meta!.consulted).toBeUndefined();
    expect(consultedRows(w)).toEqual([]);
  });
});

describe('what Clew’s model hears of a consulted answer later (D122 item 4)', () => {
  test('the next turn hears it as the assistant’s, not Clew’s, while its connection is open to the model, and not once it is closed', async () => {
    const heard: string[] = [];
    let n = 0;
    const model: ModelGenerate = async ({ tools, messages }) => {
      heard.push(JSON.stringify(messages));
      if (++n === 1) await (tools['clew__consult'] as Tool).execute({ assistant: GUIDE }, inStep(1));
      return { text: n === 1 ? 'Själv har jag inget att lägga till.' : 'Ja.', toolCalls: [] };
    };
    const w = world({ generate: model });
    const first = await w.assistant.converse(hillevi, { text: Q }, { offers: true });
    await w.assistant.converse(
      hillevi,
      { text: 'Gäller det även mig?', conversationId: first.conversationId },
      { offers: true },
    );
    // Clew's own words, then the assistant's answer marked as its own.
    expect(heard[1]).toContain(
      'Själv har jag inget att lägga till.\\n\\n(Det här svarade Hello-guiden i Hello när du frågade, inte du. Det är inget du själv har läst.) Hej Hillevi Berg! Du frågade:',
    );
    // The listing closed to the model: the answer written from it is withheld, the consulted one with it.
    w.registry.govern('hello', {
      ...openGovernance(),
      capabilities: { 'hello.assistants': { model: false, consult: true } },
    });
    await w.assistant.converse(hillevi, { text: 'Och nu då?', conversationId: first.conversationId }, { offers: true });
    expect(heard[2]).not.toContain('Du frågade:');
    expect(heard[2]).not.toContain('Själv har jag inget att lägga till.');
  });
  test('heardBody puts Clew’s own words first and each consulted answer after, as that assistant’s, and leaves out a closed one', () => {
    const consulted: ConsultedAnswer[] = [
      { assistant: GUIDE, name: 'Hello-guiden', source: 'Hello', body: 'Så här.' },
      { assistant: HR, name: 'HR-assistenten', source: 'Kunskapsbanken', body: 'Nej.', failed: true },
    ];
    const m = { role: 'assistant' as const, body: 'Mitt tillägg.', meta: { shape: 'svar' as const, consulted } };
    expect(heardBody(m)).toBe(
      'Mitt tillägg.\n\n' +
        '(Det här svarade Hello-guiden i Hello när du frågade, inte du. Det är inget du själv har läst.) Så här.\n\n' +
        '(HR-assistenten i Kunskapsbanken tillfrågades och svarade inte.)',
    );
    expect(heardBody({ ...m, body: '' }, c => c !== 'kunskap')).toBe(
      '(Det här svarade Hello-guiden i Hello när du frågade, inte du. Det är inget du själv har läst.) Så här.',
    );
    expect(heardBody(m, () => false)).toBe('Mitt tillägg.');
  });
});

describe("the model's own time stands still while an assistant answers (D177 item 9)", () => {
  test('a paused stretch is not counted, and the time left runs out after it', async () => {
    const wait = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));
    const time = modelTime(120, () => Date.now());
    await time.paused(() => wait(200));
    expect(time.signal.aborted).toBe(false);
    await wait(200);
    expect(time.signal.aborted).toBe(true);
    const ended = modelTime(50, () => Date.now());
    ended.end();
    await wait(100);
    expect(ended.signal.aborted).toBe(false);
  });
});
