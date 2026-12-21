import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, ConversationInput } from '../../packages/contracts/src/index';
import {
  audiencedActorOf,
  CapabilityError,
  openGovernance,
  type Capability,
  type Clew,
  type Connector,
} from '../../packages/connectors/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { FIND_TOOL, FOUND_MAX, TOOL_BUDGET, findTool } from '../../apps/server/src/assistant/catalogue';
import { createGenerator, TOOL_STEPS } from '../../apps/server/src/assistant/model';
import { MODEL_OUTPUT_BYTES, MODEL_REQUEST_BYTES, contextBudget } from '../../apps/server/src/assistant/model-context';
import type { PageThings } from '../../apps/server/src/assistant/context';
import { Registry } from '../registry';

/**
 * The tool budget in a turn (D176 items 3 and 4): a person who may read from some forty systems is handed a bounded
 * list of tool definitions in every step, Clew's own reads and what stands open first, the rest named in the prompt's
 * index and found with `clew.find`, which offers what it found in the step after; the read then runs through the
 * registry as the person, and the turn's record says what the first step carried. A system that gives the person tools
 * to run is named in the index and its tools are listed by a search, by name and description, and never one the
 * administrator has closed to the assistant. The generator is the real one, over the AI SDK, at an endpoint the test
 * plays; the registry is real, with synthetic remote connectors and tools sources in the process.
 */
const T = '2026-12-11T08:00:00.000Z';
const hillevi: AuthenticatedContext = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
  organisationId: 'org',
  principal: { id: 'person:hillevi', kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
};
const INPUT = { type: 'object', properties: {}, additionalProperties: false } as never;
/** Every read a source answered, with whom for and whether the assistant made it for a model (D122 items 4 and 6). */
type Ran = { name: string; actor: string; caller?: string; forModel?: boolean };
function reader(ran: Ran[], name: string, title: string, description = 'Rader ur registret.'): Capability {
  return {
    name,
    kind: 'read',
    title,
    description,
    input: INPUT,
    output: { type: 'object' } as never,
    model: true,
    scope: {},
    run: async (actor, _input, clew: Clew) => {
      ran.push({
        name,
        actor: actor.id,
        ...(clew.caller ? { caller: clew.caller } : {}),
        ...(clew.forModel ? { forModel: clew.forModel } : {}),
      });
      return { rows: [] };
    },
  };
}
/** A remote connector in the process: `protocol` set, as a manifest's is, so none of its reads is one of Clew's own. */
const remote = (id: string, source: string, capabilities: Capability[]): Connector => ({
  id,
  kind: 'passthrough',
  source,
  areas: [],
  capabilities,
  protocol: 1,
});
/**
 * A source of the tools profile (D179) in the process: its three reads and a run's routes, which are never reached
 * here. What its listing read is asked is kept, with whether the assistant asked it for a model.
 */
function toolsSource(id: string, source: string, tool: { ref: string; name: string; description: string }) {
  const listed: Ran[] = [];
  const described: string[] = [];
  const never = async (): Promise<never> => {
    throw new Error('a run is never started in these scenarios');
  };
  const profileRead = (name: string, input: object, run: Capability['run']): Capability => ({
    name,
    kind: 'read',
    title: 'Verktyg',
    description: 'Verktygen.',
    input: { type: 'object', properties: input, required: Object.keys(input), additionalProperties: false } as never,
    output: { type: 'object' } as never,
    model: false,
    scope: {},
    run,
  });
  let onList: () => void = () => undefined;
  const connector: Connector = {
    ...remote(id, source, [
      profileRead(`${id}.tools`, {}, async (actor, _input, clew: Clew) => {
        listed.push({
          name: `${id}.tools`,
          actor: actor.id,
          ...(clew.caller ? { caller: clew.caller } : {}),
          ...(clew.forModel ? { forModel: clew.forModel } : {}),
        });
        onList();
        return { tools: [{ ...tool, personal: false, model: false, kept: false }] };
      }),
      profileRead(`${id}.tool`, { tool: { type: 'string' } }, async (_actor, input) => {
        described.push((input as { tool: string }).tool);
        throw new CapabilityError('Verktyget finns inte.', 'not-found');
      }),
      profileRead(`${id}.toolResult`, { run: { type: 'string' } }, never),
    ]),
    tools: {
      list: `${id}.tools`,
      describe: `${id}.tool`,
      result: `${id}.toolResult`,
      start: never,
      state: never,
      release: never,
      file: never,
    },
  };
  return {
    connector,
    listed,
    described,
    /** What happens while the source answers its listing, as an administrator who switches it off then. */
    whileListing: (fn: () => void) => {
      onList = fn;
    },
  };
}
/** The tool an open system lists, and those two closed ones list: none of the closed ones' may reach a model. */
const MAILING = { ref: 'mailing-ref-9', name: 'Utskick', description: 'Ett brev till hushållen.' };
const SECRET = { ref: 'secret-ref-1', name: 'Hemligt verktyg', description: 'Det stängda systemets verktyg.' };
const HIDDEN = { ref: 'hidden-ref-2', name: 'Dolt verktyg', description: 'Listan är stängd.' };
/**
 * Three systems that give the person tools: `flowsys` open to the assistant, `closedsys` closed by its assistant switch
 * and `listclosed` by its listing read's own switch (D122 item 4).
 */
function toolsRegistry(registry: Registry) {
  const open = toolsSource('flowsys', 'Flödena', MAILING);
  const switched = toolsSource('closedsys', 'Stängda flöden', SECRET);
  const listClosed = toolsSource('listclosed', 'Listan stängd', HIDDEN);
  for (const s of [open, switched, listClosed]) registry.register(s.connector);
  registry.govern('closedsys', { ...openGovernance(), toolsEnabled: false });
  registry.govern('listclosed', { ...openGovernance(), capabilities: { 'listclosed.tools': { model: false } } });
  return { open, switched, listClosed };
}

/** One streamed chunk of an OpenAI-compatible completion. */
const chunk = (delta: Record<string, unknown>, finish: string | null) =>
  `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const streamed = (events: string[]) =>
  new Response(events.join('') + 'data: [DONE]\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
/** A completion that calls tools, all of them in the one step. */
const calls = (...called: Array<[name: string, args: Record<string, unknown>]>) =>
  streamed([
    chunk(
      {
        role: 'assistant',
        content: null,
        tool_calls: called.map(([name, args], index) => ({
          index,
          id: `call_${name}_${index}_${Math.random().toString(36).slice(2, 8)}`,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        })),
      },
      null,
    ),
    chunk({}, 'tool_calls'),
  ]);
const says = (text: string) => streamed([chunk({ role: 'assistant', content: text }, null), chunk({}, 'stop')]);
type Body = {
  messages: Array<{ role: string; content: unknown }>;
  tools?: Array<{ function: { name: string; description?: string; parameters?: unknown } }>;
};
/** The tool names a request offered. */
const offered = (body: Body) => (body.tools ?? []).map(t => t.function.name);
/** What a request's tool definitions are, as `toolSize` counts them: each name, description and input schema. */
const sentChars = (body: Body) =>
  (body.tools ?? []).reduce(
    (sum, t) =>
      sum +
      t.function.name.length +
      (t.function.description ?? '').length +
      JSON.stringify(t.function.parameters).length,
    0,
  );
const systemOf = (body: Body) => String(body.messages.find(m => m.role === 'system')!.content);
/** The answer a tool gave, as the next request carries it back to the model. */
const toolAnswers = (body: Body) => body.messages.filter(m => m.role === 'tool').map(m => String(m.content));

/**
 * The world: Clew's own read (`notes.mine`), forty remote systems of seven reads each, and three systems whose reads a
 * question needs (payroll, leave and invoices); with `small`, five remote reads only. The tools sources of
 * `toolsRegistry` beside them, and a model the test plays at its endpoint.
 */
function world(options: {
  small?: boolean;
  requestByteLimit?: number;
  tools?: boolean;
  next: (body: Body, step: number) => Response;
  page?: PageThings;
}) {
  const ran: Ran[] = [];
  const registry = new Registry();
  registry.register({
    id: 'notes',
    kind: 'core',
    source: 'Anteckningar',
    areas: [],
    capabilities: [reader(ran, 'notes.mine', 'Mina anteckningar')],
  });
  if (options.small)
    registry.register(
      remote(
        's1',
        'Register 1',
        [1, 2, 3, 4, 5].map(j => reader(ran, `s1.r${j}`, `Uppgift ${j}`)),
      ),
    );
  else {
    for (let i = 1; i <= 40; i++)
      registry.register(
        remote(
          `s${i}`,
          `Register ${i}`,
          Array.from({ length: 7 }, (_, j) => reader(ran, `s${i}.r${j + 1}`, `Uppgift ${i} ${j + 1}`)),
        ),
      );
    registry.register(
      remote('payroll', 'Lönesystemet', [
        reader(ran, 'payroll.slips', 'Lönebesked', 'Månadens lön och avdrag.'),
        reader(ran, 'payroll.earlier', 'Lönebesked för tidigare år', 'Lönen år för år.'),
      ]),
    );
    registry.register(
      remote('hr', 'Personalsystemet', [
        reader(ran, 'hr.leave', 'Semesterdagar', 'Dagar kvar att ta ut.'),
        reader(ran, 'hr.leaveplan', 'Semesterdagar planerade', 'Planerad ledighet.'),
        reader(ran, 'hr.leavetaken', 'Semesterdagar tagna', 'Uttagen ledighet.'),
      ]),
    );
    registry.register(
      remote(
        'fin',
        'Ekonomisystemet',
        Array.from({ length: 5 }, (_, j) =>
          reader(ran, `fin.f${j + 1}`, `Fakturor ${j + 1}`, 'Fakturor att attestera.'),
        ),
      ),
    );
  }
  const sources = options.tools === false ? undefined : toolsRegistry(registry);
  const bodies: Body[] = [];
  const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    return options.next(body, bodies.length - 1);
  };
  const generate = createGenerator(
    { baseUrl: 'http://llm.test/v1', requestByteLimit: options.requestByteLimit },
    'open-model',
    fetch,
  );
  const store = memoryThreadStore();
  let ids = 0;
  const deps: AssistantDeps = {
    store,
    registry,
    // `run`, `handover` and `catalogue` as composition binds them.
    ...assistantFunctions({ registry }),
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () => ({ id: 'open-model', title: 'Öppen modell', providerId: 'llm', tools: true, generate }),
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(T),
    ids: () => 'c-' + ++ids,
    log: () => undefined,
    ...(options.page ? { pages: { entrance: async () => options.page } } : {}),
  };
  const assistant = assistantUsecases(deps);
  return {
    registry,
    ran,
    bodies,
    sources,
    store,
    ask: (text: string, more: Pick<ConversationInput, 'thing'> = {}) => assistant.converse(hillevi, { text, ...more }),
    reads: () => registry.tools(audiencedActorOf(hillevi)),
  };
}

describe('a person over the tool budget (D176 item 4)', () => {
  test('every step carries at most the budget; the index names the rest; a search finds a read, which runs as the person in the step after; the record says what the first step carried', async () => {
    const w = world({
      next: (body, step) =>
        step === 0
          ? calls(['clew__find', { query: 'lönebesked utskick' }])
          : offered(body).includes('payroll__slips') && step === 1
            ? calls(['payroll__slips', {}])
            : says('Ditt lönebesked finns i Lönesystemet.'),
    });
    expect(w.reads().length).toBeGreaterThan(280);
    const turn = await w.ask('Vad står på mitt lönebesked?');
    expect(turn.assistant).toBe('model');
    expect(w.bodies).toHaveLength(3);
    for (const body of w.bodies) expect(offered(body).length).toBeLessThanOrEqual(TOOL_BUDGET);
    // Step 1: Clew's own read, the search and the preparing of a tool's start, nothing of the forty systems.
    const first = offered(w.bodies[0]!);
    expect(first).toContain('notes__mine');
    expect(first).toContain('clew__find');
    expect(first).toContain('clew__prepare');
    expect(first).not.toContain('payroll__slips');
    expect(first.some(name => name.startsWith('s1__'))).toBe(false);
    // The prompt names what there is to search for, under its heading, which the first rule names as material.
    const system = systemOf(w.bodies[0]!);
    expect(system).toContain('"Mer som går att hämta"');
    expect(system).toContain('\nMer som går att hämta (sök med clew__find):\n');
    expect(system).toContain('\n- Lönesystemet, uppgifter att läsa: Lönebesked; Lönebesked för tidigare år\n');
    expect(system).toContain('\n- Flödena: verktyg som personen startar själv');
    expect(system).toContain('anropa clew__find med det du letar efter');
    // Step 2 carries what the search found; the search's answer names the open system's tool by its id, name and
    // description, and says it may be prepared by its id (D176 item 3).
    expect(offered(w.bodies[1]!)).toEqual(expect.arrayContaining(['payroll__slips', 'payroll__earlier']));
    const answered = toolAnswers(w.bodies[1]!).join('\n');
    expect(answered).toContain('Utskick');
    expect(answered).toContain('Ett brev till hushållen.');
    expect(answered).toContain('"id":"flowsys:mailing-ref-9"');
    expect(answered).toContain('clew__prepare');
    // The read ran through the registry as the person, said to be the assistant's for a model (D122 items 4 and 6).
    expect(w.ran).toEqual([{ name: 'payroll.slips', actor: 'hillevi', caller: 'assistant', forModel: true }]);
    // The record: what the first step carried and how many reads stood in the index (D176 item 4), on the message and
    // in the audit row; the turn's reads do not count the search.
    const call = {
      providerId: 'llm',
      durationMs: 0,
      steps: 3,
      finishReason: 'stop',
      tools: first.length,
      toolChars: sentChars(w.bodies[0]!),
      indexed: w.reads().length - 1,
      peakRequestBytes: Math.max(...w.bodies.map(body => new TextEncoder().encode(JSON.stringify(body)).length)),
      requestByteLimit: MODEL_REQUEST_BYTES,
    };
    const meta = turn.thread.messages.at(-1)!.meta!;
    expect(meta.modelCall).toEqual(call);
    expect(meta.reads?.map(r => r.capability)).toEqual(['payroll.slips']);
    expect(JSON.stringify(meta)).not.toContain(FIND_TOOL);
    const audit = w.store.audit.at(-1)!;
    expect(audit).toMatchObject({
      action: 'conversation.asked',
      details: { modelCall: call, tools: ['payroll.slips'] },
    });
    expect(JSON.stringify(audit)).not.toContain(FIND_TOOL);
  });

  test('searches in one step count as one step and their reads add up to at most five; a later step’s search replaces them, and one that finds nothing leaves them', async () => {
    const w = world({
      next: (_body, step) =>
        step === 0
          ? calls(['clew__find', { query: 'semesterdagar' }], ['clew__find', { query: 'lönebesked' }])
          : step === 1
            ? calls(['clew__find', { query: 'fakturor' }], ['clew__find', { query: 'semesterdagar' }])
            : step === 2
              ? calls(['clew__find', { query: 'lönebesked' }])
              : step === 3
                ? calls(['clew__find', { query: 'xyzzyq' }])
                : says('Klart.'),
    });
    await w.ask('Hur många semesterdagar har jag, och vad står på lönebeskedet?');
    const found = (body: Body) => offered(body).filter(name => /^(hr|payroll|fin)__/.test(name));
    // Three and two from one step's two searches: all five offered in the next step.
    expect(new Set(found(w.bodies[1]!))).toEqual(
      new Set(['hr__leave', 'hr__leaveplan', 'hr__leavetaken', 'payroll__slips', 'payroll__earlier']),
    );
    // Five and three: no more than five, from those two searches only.
    const capped = found(w.bodies[2]!);
    expect(capped).toHaveLength(FOUND_MAX);
    expect(capped.every(name => /^(hr|fin)__/.test(name))).toBe(true);
    const answers = toolAnswers(w.bodies[2]!).slice(-2);
    const promised = answers.flatMap(answer => {
      const result: { läsningar?: Array<{ verktyg: string }> } = JSON.parse(answer);
      return result.läsningar?.map(read => read.verktyg) ?? [];
    });
    expect(promised.sort()).toEqual([...capped].sort());
    expect(answers.join(' ')).toContain('Alla träffar ryms inte');
    // A later step's search replaces them; one that finds nothing leaves them.
    expect(found(w.bodies[3]!).sort()).toEqual(['payroll__earlier', 'payroll__slips']);
    expect(found(w.bodies[4]!).sort()).toEqual(['payroll__earlier', 'payroll__slips']);
    for (const body of w.bodies) expect(offered(body).length).toBeLessThanOrEqual(TOOL_BUDGET);
  });

  test('the reads of the entrance that stands open are carried from the first step; its tools are told as the person starts them, by the id their start is prepared by, and none of a system closed to the assistant', async () => {
    const page: PageThings = {
      name: 'Personal',
      part: 'Chef',
      things: [
        { kind: 'view', name: 'Semesterdagar', source: 'Personalsystemet', connector: 'hr', capability: 'hr.leave' },
        {
          kind: 'tool',
          name: MAILING.name,
          source: 'Flödena',
          connector: 'flowsys',
          ref: MAILING.ref,
          description: MAILING.description,
        },
        { kind: 'tool', name: SECRET.name, source: 'Stängda flöden', connector: 'closedsys', ref: SECRET.ref },
        { kind: 'tool', name: HIDDEN.name, source: 'Listan stängd', connector: 'listclosed', ref: HIDDEN.ref },
        { kind: 'assistant', name: 'Rådgivaren', source: 'Flödena', connector: 'flowsys' },
        { kind: 'assistant', name: 'Stängda rådgivaren', source: 'Stängda flöden', connector: 'closedsys' },
      ],
    };
    const w = world({ page, next: () => says('Svar.') });
    await w.ask('Vad kan jag göra här?', { thing: { kind: 'page', page: 'entrance:personal', part: 'chef' } });
    expect(offered(w.bodies[0]!)).toContain('hr__leave');
    expect(offered(w.bodies[0]!).length).toBeLessThanOrEqual(TOOL_BUDGET);
    const system = systemOf(w.bodies[0]!);
    expect(system).toContain(
      [
        '- Vy: "Semesterdagar" (Personalsystemet, verktyget hr.leave).',
        '- Verktyg: "Utskick" (Flödena, id flowsys:mailing-ref-9). Gör: Ett brev till hushållen.',
        '- Assistent: "Rådgivaren" (Flödena).',
      ].join('\n'),
    );
    expect(system).toContain(
      ' Ett verktyg startar personen själv från sitt kort på sidan, aldrig du. Säg vilket som passar frågan; vill personen ha det ifyllt, fyll i dess formulär med clew__prepare och id:t som står vid verktyget. En assistent i ett annat system frågar personen själv från dess kort på sidan.',
    );
    for (const closed of [
      'Hemligt verktyg',
      'Dolt verktyg',
      'Stängda rådgivaren',
      'Stängda flöden',
      'Listan stängd',
      SECRET.ref,
      HIDDEN.ref,
    ])
      expect(JSON.stringify(w.bodies)).not.toContain(closed);
  });
});

describe('a person under the tool budget (D176 item 4)', () => {
  test('with no system that gives tools: every read is carried, nothing is searched or indexed, as before', async () => {
    const w = world({ small: true, tools: false, next: () => says('Svar.') });
    const turn = await w.ask('Vad finns i registret?');
    const sent = offered(w.bodies[0]!);
    expect(new Set(sent)).toEqual(new Set(['notes__mine', 's1__r1', 's1__r2', 's1__r3', 's1__r4', 's1__r5']));
    expect(systemOf(w.bodies[0]!)).not.toContain('Mer som går att hämta');
    expect(systemOf(w.bodies[0]!)).not.toContain('clew__find');
    expect(turn.thread.messages.at(-1)!.meta!.modelCall).toMatchObject({
      tools: 6,
      toolChars: sentChars(w.bodies[0]!),
      indexed: 0,
    });
  });

  test('with a system that gives tools: every read is carried beside the search, and a step spent searching is not one of the tool steps', async () => {
    // A model that searches once and then reads whenever it is offered a read.
    const w = world({
      small: true,
      next: (body, step) =>
        step === 0
          ? calls(['clew__find', { query: 'utskick' }])
          : offered(body).length
            ? calls(['s1__r1', {}])
            : says('Klart.'),
    });
    const turn = await w.ask('Vilket verktyg gör ett utskick?');
    // The search and the preparing of a tool's start are among the tools the budget counts.
    expect(new Set(offered(w.bodies[0]!))).toEqual(
      new Set(['notes__mine', 's1__r1', 's1__r2', 's1__r3', 's1__r4', 's1__r5', 'clew__find', 'clew__prepare']),
    );
    // The index has the system's line and no reads.
    const system = systemOf(w.bodies[0]!);
    expect(system).toContain(
      '\nMer som går att hämta (sök med clew__find):\n- Flödena: verktyg som personen startar själv',
    );
    expect(system).not.toContain('uppgifter att läsa');
    expect(w.bodies).toHaveLength(TOOL_STEPS + 2);
    expect(w.ran.filter(r => r.name === 's1.r1')).toHaveLength(TOOL_STEPS);
    expect(w.bodies.at(-1)).not.toHaveProperty('tools');
    expect(turn.thread.messages.at(-1)!.meta!.modelCall).toMatchObject({ tools: 8, indexed: 0 });
    // The search listed the open system's tools once, as the person, for a model; the closed ones were never asked.
    expect(w.sources!.open.listed).toEqual([
      { name: 'flowsys.tools', actor: 'hillevi', caller: 'assistant', forModel: true },
    ]);
    expect(w.sources!.switched.listed).toEqual([]);
    expect(w.sources!.listClosed.listed).toEqual([]);
    expect(toolAnswers(w.bodies[1]!)[0]).toContain('Utskick');
  });
});

describe('tools the administrator has closed to the assistant (D122 item 4, D176 items 3 and 4)', () => {
  const actor = audiencedActorOf(hillevi);
  const setup = () => {
    const registry = new Registry();
    return { registry, ...toolsRegistry(registry) };
  };
  test('one rule: a system closed by its switch or by its listing read’s own is not named for a model, not asked, and its tools are never found', async () => {
    const { registry, open, switched, listClosed } = setup();
    // The person has tools from all three; a model may know of one.
    expect(registry.toolSources(actor).map(s => s.connector)).toEqual(['flowsys', 'closedsys', 'listclosed']);
    expect(registry.toolSources(actor, { forModel: true })).toEqual([{ connector: 'flowsys', source: 'Flödena' }]);
    expect(['flowsys', 'closedsys', 'listclosed', 'nobody'].map(id => registry.toolsOpenToModel(id))).toEqual([
      true,
      false,
      false,
      false,
    ]);
    // Listed for a model: the open one alone is asked, as the assistant for a model, and answers by name and
    // description, with where it is and its ref for Clew's own use, nothing else of its listing.
    expect(await registry.toolsForModel(actor, { authorize: hillevi.authorize })).toEqual({
      tools: [{ connector: 'flowsys', source: 'Flödena', ...MAILING }],
      complete: true,
    });
    expect(open.listed).toEqual([{ name: 'flowsys.tools', actor: 'hillevi', caller: 'assistant', forModel: true }]);
    expect(switched.listed).toEqual([]);
    expect(listClosed.listed).toEqual([]);
    // The person's own listing asks all three, as the person.
    expect((await registry.toolsListed(actor)).tools.map(t => t.connector)).toEqual([
      'flowsys',
      'closedsys',
      'listclosed',
    ]);
    // The assistant's port names only the open system, and its search finds nothing of the closed ones.
    const catalogue = assistantFunctions({ registry }).catalogue!;
    expect(catalogue.sources(hillevi)).toEqual(['Flödena']);
    const find = findTool({ reads: [], tools: () => catalogue.tools(hillevi) });
    for (const query of ['hemligt verktyg', 'dolt verktyg', 'stängda', 'listan'])
      expect(await find.execute({ query })).toMatchObject({ hittade: 0 });
    const answer = await find.execute({ query: 'utskick' });
    expect(answer).toEqual({
      verktyg: [{ id: 'flowsys:mailing-ref-9', namn: 'Utskick', system: 'Flödena', gör: 'Ett brev till hushållen.' }],
      note: 'Ett verktyg startar du aldrig: säg vilket som passar och att personen startar det själv.',
    });
  });

  test('a system closed while its source answers lists nothing for a model', async () => {
    const { registry, open } = setup();
    open.whileListing(() => registry.govern('flowsys', { ...openGovernance(), toolsEnabled: false }));
    expect(await registry.toolsForModel(actor)).toEqual({ tools: [], complete: false });
  });

  test('a model never reaches a declaration or a run, whoever asks for it (D179 item 6)', async () => {
    const { registry, open } = setup();
    for (const context of [{ caller: 'assistant' as const }, { forModel: true }])
      await expect(registry.toolDeclaration(actor, 'flowsys', MAILING.ref, context)).rejects.toMatchObject({
        code: 'not-found',
      });
    expect(open.described).toEqual([]);
    // The person's own read of it reaches the source.
    await expect(registry.toolDeclaration(actor, 'flowsys', MAILING.ref)).rejects.toBeInstanceOf(CapabilityError);
    expect(open.described).toEqual([MAILING.ref]);
  });
});

describe('the complete context on each call to the model', () => {
  test('the byte limit includes UTF-8 accents, allows equality and keeps no content', () => {
    const budget = contextBudget(4);
    expect(budget.accepts('åä')).toBe(true);
    expect(budget.accepts('åäö')).toBe(false);
    expect(budget.usage()).toEqual({ peakRequestBytes: 6, requestByteLimit: 4 });
    expect(() => contextBudget(NaN)).toThrow();
  });

  test('output has a separate UTF-8 reserve across steps and an oversized stream falls back', async () => {
    const budget = contextBudget();
    const full = 'å'.repeat(MODEL_OUTPUT_BYTES / 2);
    expect(budget.acceptsOutput(full)).toBe(true);
    expect(budget.accepts('next request')).toBe(true);
    expect(budget.acceptsOutput('a')).toBe(false);
    const w = world({
      small: true,
      next: () =>
        streamed([chunk({ role: 'assistant', content: full }, null), chunk({ content: 'a' }, null), chunk({}, 'stop')]),
    });
    const turn = await w.ask('Vad står på mitt lönebesked?');
    expect(w.bodies).toHaveLength(1);
    expect(turn.answer.body).not.toContain(full);
    expect(turn.thread.messages.at(-1)?.meta?.modelCall?.finishReason).toBe('output-limit');
    expect(w.store.audit.at(-1)?.details?.modelCall).toMatchObject({ finishReason: 'output-limit' });
  });

  test('the first oversized step stays local and has diagnostics on both the answer and audit row', async () => {
    const w = world({ requestByteLimit: 100, next: () => says('Fel') });
    const turn = await w.ask('Vad står på mitt lönebesked?');
    expect(w.bodies).toHaveLength(0);
    const call = turn.thread.messages.at(-1)?.meta?.modelCall;
    expect(call).toMatchObject({ finishReason: 'context-limit', requestByteLimit: 100 });
    expect(call?.peakRequestBytes).toBeGreaterThan(100);
    expect(w.store.audit.at(-1)?.details?.modelCall).toEqual(call);
    expect(JSON.stringify(call)).not.toContain('lönebesked');
  });

  test('the second step counts the search result and new definitions before sending', async () => {
    const first = world({ next: () => says('Hej!') });
    const text = 'Vad står på mitt lönebesked?';
    await first.ask(text);
    const limit = new TextEncoder().encode(JSON.stringify(first.bodies[0])).length;
    const w = world({ requestByteLimit: limit, next: () => calls(['clew__find', { query: 'lönebesked' }]) });
    const answer = await w.ask(text);
    expect(w.bodies).toHaveLength(1);
    // The local router may still answer through the person’s permitted reads.
    const call = answer.thread.messages.at(-1)?.meta?.modelCall;
    expect(call).toMatchObject({ finishReason: 'context-limit', requestByteLimit: limit });
    expect(call?.peakRequestBytes).toBeGreaterThan(limit);
  });
});
