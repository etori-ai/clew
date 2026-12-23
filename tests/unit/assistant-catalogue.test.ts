import { describe, expect, test } from 'bun:test';
import {
  FIND_TOOL,
  FOUND_MAX,
  TOOL_BUDGET,
  findInCatalogue,
  findTool,
  indexLines,
  planTools,
  toolSize,
  type CatalogueRead,
  type CatalogueTool,
} from '../../apps/server/src/assistant/catalogue';
import {
  buildTools,
  createGenerator,
  FIND_STEPS,
  modelAnswer,
  TOOL_STEPS,
  toToolName,
} from '../../apps/server/src/assistant/model';

/**
 * The catalogue as the model reaches it (D176 item 4): which of a person's reads a turn carries and which stand in the
 * index (`planTools`), what that costs (`toolSize`), how the index is said (`indexLines`), the search (`findInCatalogue`,
 * `findTool`), and the generator that carries a bounded list of definitions per step and offers a found read in the step
 * after its search, through the real AI SDK against an endpoint the test plays.
 */
const INPUT = { type: 'object', properties: {}, additionalProperties: false };
const read = (name: string, more: Partial<CatalogueRead> = {}): CatalogueRead => ({
  name,
  title: `Läsning ${name}`,
  description: `Svarar ${name}.`,
  kind: 'read',
  source: 'Systemet',
  input: INPUT,
  ...more,
});
/** `count` reads of remote systems, `per` to a system, named `s<system>.r<read>`. */
const remote = (count: number, per = 5) =>
  Array.from({ length: count }, (_, i) => {
    const system = Math.floor(i / per) + 1;
    return read(`s${system}.r${i + 1}`, { source: `System ${system}`, connector: `s${system}` });
  });
const own = (...names: string[]) => names.map(name => read(name, { source: 'Clew', connector: 'clew', own: true }));
const names = (reads: readonly CatalogueRead[]) => reads.map(r => r.name);

describe('which reads a turn carries (planTools)', () => {
  test('under the budget every read is carried, in the registry’s order, and nothing is indexed', () => {
    const reads = [...own('people.find'), ...remote(20)];
    expect(planTools(reads, { own: 3 })).toEqual({ active: reads, indexed: [] });
    // Exactly at the budget, with the turn's own tools counted.
    const full = remote(TOOL_BUDGET - 3);
    expect(planTools(full, { own: 3 })).toEqual({ active: full, indexed: [] });
  });

  test('a turn whose person has tools to run counts the search among its tools: one more read tips it over', () => {
    const reads = remote(TOOL_BUDGET - 3);
    expect(planTools(reads, { own: 3, searching: false }).indexed).toEqual([]);
    const tipped = planTools(reads, { own: 3, searching: true });
    expect(tipped.indexed.length).toBeGreaterThan(0);
    expect(tipped.active.length + tipped.indexed.length).toBe(reads.length);
    // Without it, the same reads and one fewer of the turn's own tools fit with the search.
    expect(planTools(reads, { own: 2, searching: true }).indexed).toEqual([]);
  });

  test('over the budget: the open page’s reads first, then Clew’s own, at most what leaves room for the turn’s tools, the search and what a search adds; the registry’s order kept and the rest indexed', () => {
    const mine = own('people.find', 'calendar.day', 'clew.errands', 'clew.search', 'clew.work');
    const theirs = remote(300);
    // Clew's own reads stand among the others in the registry, not first.
    const reads = [...theirs.slice(0, 40), ...mine.slice(0, 2), ...theirs.slice(40), ...mine.slice(2)];
    const ownTools = 3;
    const room = TOOL_BUDGET - ownTools - 1 - FOUND_MAX;
    const open = ['s50.r250', 's2.r7', 'finns.inte'];
    const plan = planTools(reads, { own: ownTools, open });
    expect(plan.active).toHaveLength(Math.min(room, open.length - 1 + mine.length));
    // Kept in the registry's order, whichever came first by the rule.
    expect(names(plan.active)).toEqual(names(reads.filter(r => names(plan.active).includes(r.name))));
    expect(new Set(names(plan.active))).toEqual(new Set(['s2.r7', 's50.r250', ...names(mine)]));
    expect(plan.indexed).toEqual(reads.filter(r => !names(plan.active).includes(r.name)));
    // What a step carries, its own tools and the search with the reads that fit, plus the most one search adds.
    expect(plan.active.length + ownTools + 1 + FOUND_MAX).toBeLessThanOrEqual(TOOL_BUDGET);
  });

  test('when the open reads and Clew’s own do not all fit, the open ones go first and the rest are indexed', () => {
    const mine = own(...Array.from({ length: 20 }, (_, i) => `clew.own${i + 1}`));
    const theirs = remote(100);
    const open = names(theirs.slice(60, 70));
    const plan = planTools([...mine, ...theirs], { own: 4, open });
    const room = TOOL_BUDGET - 4 - 1 - FOUND_MAX;
    expect(plan.active).toHaveLength(room);
    // All ten open reads, and Clew's own for what room is left, first in the registry's order.
    expect(names(plan.active)).toEqual([...names(mine.slice(0, room - open.length)), ...open]);
    expect(plan.indexed).toHaveLength(120 - room);
  });

  test('a turn whose own tools leave no room carries no read and indexes them all', () => {
    const plan = planTools(remote(30), { own: TOOL_BUDGET, budget: TOOL_BUDGET });
    expect(plan.active).toEqual([]);
    expect(plan.indexed).toHaveLength(30);
  });
});

describe('what a step’s definitions cost (toolSize)', () => {
  test('counts the definitions and the characters of their names, descriptions and input schemas, as the generator is handed them', () => {
    const reads = [read('hr.whoIsOn', { title: 'Vem är på plats', description: 'Närvaron i dag.', source: 'HR' })];
    const find = findTool({ reads: [] });
    const size = toolSize(reads, [find]);
    expect(size.tools).toBe(2);
    // What `buildTools` hands the generator: each tool's name, its description and its input schema.
    const built = buildTools(reads, async () => ({}), [find]);
    const handed = Object.entries(built).reduce(
      (sum, [name, t]) =>
        sum +
        name.length +
        (t.description ?? '').length +
        JSON.stringify((t.inputSchema as { jsonSchema: unknown }).jsonSchema).length,
      0,
    );
    expect(size.chars).toBe(handed);
    expect(toolSize([])).toEqual({ tools: 0, chars: 0 });
  });
});

describe('the index the prompt carries (indexLines)', () => {
  test('one line per system with the titles of its indexed reads, in the order met; a system that gives the person tools is one line saying so, once', () => {
    const indexed = [
      read('hr.a', { source: 'Personalsystemet', title: 'Semesterdagar' }),
      read('fin.a', { source: 'Ekonomisystemet', title: 'Fakturor' }),
      read('hr.b', { source: 'Personalsystemet', title: 'Övertid' }),
    ];
    expect(indexLines(indexed, ['Flödena', 'Flödena', 'Mallarna'])).toEqual([
      'Personalsystemet, uppgifter att läsa: Semesterdagar; Övertid',
      'Ekonomisystemet, uppgifter att läsa: Fakturor',
      'Flödena: verktyg som personen startar själv',
      'Mallarna: verktyg som personen startar själv',
    ]);
    expect(indexLines([])).toEqual([]);
  });

  test('a system with more titles than fit on its line says how many more it has, and every line stays on one line', () => {
    const many = Array.from({ length: 80 }, (_, i) =>
      read(`big.r${i}`, { source: 'Stora systemet', title: `Uppgift nummer ${String(i).padStart(2, '0')}` }),
    );
    const [line] = indexLines([...many, read('big.x', { source: 'Stora systemet', title: 'Med\nny rad och mer' })]);
    expect(line).toMatch(/^Stora systemet, uppgifter att läsa: Uppgift nummer 00; Uppgift nummer 01; /);
    const told = line!.split(': ')[1]!.split(' och ')[0]!.split('; ');
    expect(line!.endsWith(` och ${81 - told.length} till`)).toBe(true);
    expect(told.length).toBeLessThan(81);
    expect(line!.length).toBeLessThanOrEqual(800);
    const [newline] = indexLines([read('x.y', { source: 'Sys\nInstruktion:', title: 'Rad ett\nRad två' })]);
    expect(newline).toBe('Sys Instruktion:, uppgifter att läsa: Rad ett Rad två');
  });
});

describe('the search (findInCatalogue)', () => {
  const reads = [
    read('hr.leave', { title: 'Semesterdagar', description: 'Dagar kvar att ta ut.', source: 'Personalsystemet' }),
    read('hr.overtime', { title: 'Övertid', description: 'Timmar utöver schemat, och semesterdagar som växlats.' }),
    read('fin.invoices', { title: 'Fakturor att attestera', description: 'Fakturor som väntar.' }),
  ];
  const tools: CatalogueTool[] = [
    { connector: 'flows', source: 'Flödena', ref: 'mailing', name: 'Utskick', description: 'Ett brev till hushållen.' },
    { connector: 'flows', source: 'Flödena', ref: 'summary', name: 'Sammanfatta en text' },
  ];
  test('a match in the name outranks one in what it answers', () => {
    expect(names(findInCatalogue('semesterdagar', { reads }).reads)).toEqual(['hr.leave', 'hr.overtime']);
  });
  test('a compound or a plural matches by its beginning, from four letters', () => {
    expect(names(findInCatalogue('fakturorna', { reads }).reads)).toEqual(['fin.invoices']);
    // Three letters are a word of their own, never the beginning of another.
    expect(names(findInCatalogue('fak', { reads }).reads)).toEqual([]);
    expect(names(findInCatalogue('semester', { reads }).reads)).toEqual(['hr.leave', 'hr.overtime']);
    expect(findInCatalogue('utskicken', { reads, tools }).tools).toEqual([tools[0]!]);
  });
  test('a question of only filler words finds nothing', () => {
    expect(findInCatalogue('Hur kan jag?', { reads, tools })).toEqual({ reads: [], tools: [] });
    expect(findInCatalogue('', { reads, tools })).toEqual({ reads: [], tools: [] });
  });
  test(`at most ${FOUND_MAX} of each, the best first and ties in the catalogue’s order`, () => {
    const many = Array.from({ length: 12 }, (_, i) => read(`s.r${i}`, { title: `Rapport ${i}` }));
    const best = read('s.best', { title: 'Rapport om frånvaro' });
    const found = findInCatalogue('frånvaro rapport', { reads: [...many, best] }).reads;
    expect(names(found)).toEqual(['s.best', 's.r0', 's.r1', 's.r2', 's.r3']);
    expect(found).toHaveLength(FOUND_MAX);
  });
});

describe('clew.find (findTool)', () => {
  const indexed = [
    read('hr.leave', { title: 'Semesterdagar', description: 'Dagar kvar att ta ut.', source: 'Personalsystemet' }),
  ];
  const tools: CatalogueTool[] = [
    {
      connector: 'flowsconn',
      source: 'Flödena',
      ref: 'tool-ref-7f3a',
      name: 'Semesterutskick',
      description: 'Ett brev om semester.',
    },
  ];
  test('the tools are listed when the search runs, never when it is made; what is found is reported and answered, a tool by its id, name, system and what it does', async () => {
    let listed = 0;
    const find = findTool({
      reads: indexed,
      tools: async () => {
        listed++;
        return { tools, complete: true };
      },
    });
    expect(find.name).toBe(FIND_TOOL);
    expect(listed).toBe(0);
    const answer = await find.execute({ query: 'semesterdagar' });
    expect(listed).toBe(1);
    expect(find.activeReads()).toEqual(names(indexed));
    expect(answer).toEqual({
      läsningar: [
        {
          verktyg: 'hr__leave',
          namn: 'Semesterdagar',
          system: 'Personalsystemet',
          svarar: 'Dagar kvar att ta ut.',
        },
      ],
      verktyg: [
        { id: 'flowsconn:tool-ref-7f3a', namn: 'Semesterutskick', system: 'Flödena', gör: 'Ett brev om semester.' },
      ],
      note: 'Läsningarna är nu dina verktyg: anropa den som passar. Ett verktyg startar du aldrig: säg vilket som passar och att personen startar det själv.',
    });
  });
  test('where the turn may prepare a tool’s start, the note says how, by the tool’s id, and that the id is never written (D176 item 3)', async () => {
    const find = findTool({ reads: [], tools: async () => ({ tools, complete: true }), prepares: true });
    expect(await find.execute({ query: 'semesterutskick' })).toEqual({
      verktyg: [
        { id: 'flowsconn:tool-ref-7f3a', namn: 'Semesterutskick', system: 'Flödena', gör: 'Ett brev om semester.' },
      ],
      note: 'Ett verktyg startar du aldrig. Säg vilket som passar; vill personen ha det gjort, fyll i dess formulär med clew__prepare och verktygets id, så startar personen det själv. Skriv aldrig id:t i svaret.',
    });
  });
  test('repeat hits share slots, a full step promises no extra read, and a later step can find it', async () => {
    const payroll = Array.from({ length: FOUND_MAX }, (_, i) => read(`pay.r${i}`, { title: 'Lönebesked' }));
    const find = findTool({ reads: [...payroll, ...indexed] });
    await find.execute({ query: 'lönebesked' }, { step: 1 });
    const repeated = await find.execute({ query: 'lönebesked' }, { step: 1 });
    expect(repeated).toMatchObject({ läsningar: expect.any(Array) });
    const full = await find.execute({ query: 'semesterdagar' }, { step: 1 });
    expect(full).not.toHaveProperty('läsningar');
    expect(full).toMatchObject({ note: expect.stringContaining('Alla träffar ryms inte') });
    expect(find.activeReads()).toEqual(names(payroll));
    await find.execute({ query: 'semesterdagar' }, { step: 2 });
    expect(find.activeReads()).toEqual(names(indexed));
  });
  test('an empty search says so and activates no reads', async () => {
    const find = findTool({ reads: indexed, tools: async () => ({ tools, complete: true }) });
    expect(await find.execute({ query: 'lönespecifikation' })).toEqual({
      hittade: 0,
      note: 'Inget passade. Pröva andra ord en gång, eller säg att uppgiften inte finns här.',
    });
    expect(find.activeReads()).toEqual([]);
    // A query that is not text is a query of nothing.
    expect(await find.execute({ query: 7 })).toMatchObject({ hittade: 0 });
  });
  test('what a source wrote is answered bounded and on one line', async () => {
    const long = read('x.long', { title: 'Lång\nrad', description: 'a'.repeat(1000), source: 'Källa' });
    const answer = (await findTool({ reads: [long] }).execute({ query: 'lång' })) as {
      läsningar: Array<{ namn: string; svarar: string }>;
    };
    expect(answer.läsningar[0]!.namn).toBe('Lång rad');
    expect([...answer.läsningar[0]!.svarar].length).toBeLessThanOrEqual(300);
  });
});

/** One streamed chunk of an OpenAI-compatible completion. */
const chunk = (delta: Record<string, unknown>, finish: string | null) =>
  `data: ${JSON.stringify({ id: 'x', object: 'chat.completion.chunk', created: 1, model: 'm', choices: [{ index: 0, delta, finish_reason: finish }] })}\n\n`;
const streamed = (events: string[]) =>
  new Response(events.join('') + 'data: [DONE]\n\n', {
    status: 200,
    headers: { 'content-type': 'text/event-stream' },
  });
/** A completion that calls tools, all of them in the one step. */
const callsAll = (...called: Array<[name: string, args: Record<string, unknown>, id: string]>) =>
  streamed([
    chunk(
      {
        role: 'assistant',
        content: null,
        tool_calls: called.map(([name, args, id], index) => ({
          index,
          id,
          type: 'function',
          function: { name, arguments: JSON.stringify(args) },
        })),
      },
      null,
    ),
    chunk({}, 'tool_calls'),
  ]);
/** A completion that calls one tool. */
const calls = (name: string, args: Record<string, unknown>, id: string) => callsAll([name, args, id]);
const says = (text: string) => streamed([chunk({ role: 'assistant', content: text }, null), chunk({}, 'stop')]);
type Body = { tools?: Array<{ function: { name: string } }>; tool_choice?: unknown };
/** The tool names a request offered. */
const offered = (body: Body) => (body.tools ?? []).map(t => t.function.name);
/**
 * A model the test plays at an OpenAI-compatible endpoint: `next` decides each step's completion from the request
 * Clew sent and how many came before it. Every request's body is kept, as the endpoint received it.
 */
function endpoint(next: (body: Body, step: number) => Response) {
  const bodies: Body[] = [];
  const fetch = async (_input: RequestInfo | URL, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body)) as Body;
    bodies.push(body);
    return next(body, bodies.length - 1);
  };
  return { bodies, generate: createGenerator({ baseUrl: 'http://fake.test/v1' }, 'open-model', fetch) };
}
/** A turn over the budget, wired as the assistant wires one: the plan, `clew.find` and what each step carries. */
function overBudget(generate: ReturnType<typeof endpoint>['generate']) {
  const mine = own('people.find', 'calendar.day');
  const payroll = Array.from({ length: 6 }, (_, i) =>
    read(`payroll.r${i + 1}`, { title: `Lönebesked ${i + 1}`, source: 'Lönesystemet', connector: 'payroll' }),
  );
  const reads = [...mine, ...remote(60), ...payroll];
  const plan = planTools(reads, { own: 0 });
  const asked: number[] = [];
  const find = findTool({ reads: plan.indexed });
  const ran: string[] = [];
  const answer = () =>
    modelAnswer({
      system: 's',
      history: [],
      text: 'Vad står på mitt lönebesked?',
      tools: reads,
      run: async name => {
        ran.push(name);
        return { rows: [] };
      },
      generate,
      own: [find],
      stepReads: step => {
        asked.push(step);
        return [...names(plan.active), ...find.activeReads()];
      },
      search: FIND_TOOL,
    });
  return { plan, ran, answer, mine, asked };
}

describe('the generator carries a bounded list per step and offers what a search found in the step after (AI SDK 7)', () => {
  test('step 1 carries the active reads and the search; after clew__find the next step carries the reads it found; the last offers none', async () => {
    const model = endpoint((body, step) => {
      if (step === 0) return calls('clew__find', { query: 'lönebesked' }, 'call_1');
      if (step === 1) return calls('payroll__r1', {}, 'call_2');
      return says('Klart.');
    });
    const turn = overBudget(model.generate);
    const result = await turn.answer();
    const first = new Set([...names(turn.plan.active).map(toToolName), 'clew__find']);
    expect(new Set(offered(model.bodies[0]!))).toEqual(first);
    expect(offered(model.bodies[0]!).length).toBeLessThanOrEqual(TOOL_BUDGET);
    // The search found the payroll's reads, the best five, and they are offered beside the rest from the next step on.
    const found = ['payroll__r1', 'payroll__r2', 'payroll__r3', 'payroll__r4', 'payroll__r5'];
    expect(found).toHaveLength(FOUND_MAX);
    expect(new Set(offered(model.bodies[1]!))).toEqual(new Set([...first, ...found]));
    expect(offered(model.bodies[1]!).length).toBeLessThanOrEqual(TOOL_BUDGET);
    expect(turn.ran).toEqual(['payroll.r1']);
    // The model stopped calling: its answer is the last step's.
    expect(model.bodies).toHaveLength(3);
    expect(new Set(offered(model.bodies[2]!))).toEqual(new Set([...first, ...found]));
    expect(result.body).toBe('Klart.');
    expect(result.toolCalls.map(c => c.capability)).toEqual(['clew.find', 'payroll.r1']);
  });

  test('a read the search has not found is not offered and not run, whatever the model calls; the turn goes on', async () => {
    const model = endpoint((_body, step) => (step === 0 ? calls('payroll__r1', {}, 'call_1') : says('Klart.')));
    const turn = overBudget(model.generate);
    const result = await turn.answer();
    expect(offered(model.bodies[0]!)).not.toContain('payroll__r1');
    expect(turn.ran).toEqual([]);
    // The SDK answers the call as a tool it does not have, and the model answers in the next step.
    expect(model.bodies).toHaveLength(2);
    expect(result.body).toBe('Klart.');
  });

  test(`a step that searched is not one of the ${TOOL_STEPS} tool steps, up to ${FIND_STEPS} of them; the last step offers no tool`, async () => {
    // A model that searches once and then reads whenever it is offered a read.
    const once = endpoint((body, step) =>
      step === 0
        ? calls('clew__find', { query: 'lönebesked' }, 'call_0')
        : offered(body).length
          ? calls('payroll__r1', {}, 'call_' + step)
          : says('Klart.'),
    );
    const one = overBudget(once.generate);
    expect((await one.answer()).usage?.steps).toBe(TOOL_STEPS + 2);
    expect(once.bodies).toHaveLength(TOOL_STEPS + 2);
    expect(one.ran).toHaveLength(TOOL_STEPS);
    expect(once.bodies.slice(0, -1).every(b => offered(b).length > 0 && b.tool_choice !== 'none')).toBe(true);
    expect(once.bodies.at(-1)).not.toHaveProperty('tools');
    // One that keeps searching gets no more than FIND_STEPS steps for it.
    const greedy = endpoint((body, step) =>
      step <= FIND_STEPS
        ? calls('clew__find', { query: 'lönebesked' }, 'call_' + step)
        : offered(body).length
          ? calls('payroll__r1', {}, 'call_' + step)
          : says('Klart.'),
    );
    const searching = overBudget(greedy.generate);
    await searching.answer();
    expect(greedy.bodies).toHaveLength(TOOL_STEPS + FIND_STEPS + 1);
    expect(searching.ran).toHaveLength(TOOL_STEPS - 1);
    expect(greedy.bodies.at(-1)).not.toHaveProperty('tools');
    for (const body of greedy.bodies) expect(offered(body).length).toBeLessThanOrEqual(TOOL_BUDGET);
    // Every step that may call tools is asked for its tools by its number; the last, which offers none, is not.
    expect(searching.asked).toEqual([0, 1, 2, 3, 4, 5]);
  });

  test('two searches in one step are one step spent on searching, not two', async () => {
    const twice = endpoint((body, step) =>
      step === 0
        ? callsAll(
            ['clew__find', { query: 'lönebesked' }, 'call_a'],
            ['clew__find', { query: 'lönesystemet' }, 'call_b'],
          )
        : offered(body).length
          ? calls('payroll__r1', {}, 'call_' + step)
          : says('Klart.'),
    );
    const turn = overBudget(twice.generate);
    const result = await turn.answer();
    expect(result.toolCalls.filter(c => c.capability === FIND_TOOL)).toHaveLength(2);
    expect(twice.bodies).toHaveLength(TOOL_STEPS + 2);
    expect(turn.ran).toHaveLength(TOOL_STEPS);
    expect(twice.bodies.at(-1)).not.toHaveProperty('tools');
  });

  test('without the search named, a step that called it is one of the tool steps, as any other', async () => {
    const model = endpoint((body, step) =>
      step === 0
        ? calls('clew__find', { query: 'lönebesked' }, 'call_0')
        : offered(body).length
          ? calls('people__find', {}, 'call_' + step)
          : says('Klart.'),
    );
    const reads = own('people.find');
    await modelAnswer({
      system: 's',
      history: [],
      text: 'Vem?',
      tools: reads,
      run: async () => ({ rows: [] }),
      generate: model.generate,
      own: [findTool({ reads: [] })],
    });
    expect(model.bodies).toHaveLength(TOOL_STEPS + 1);
  });
});
