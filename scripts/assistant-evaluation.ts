/**
 * Swedish catalogue evaluation. No installation, user data or network in the default run. An explicit --url and
 * --model replace the scripted responder with an operator's OpenAI-compatible model. See docs/architecture/assistant-evaluation.md.
 */
import type { AuthenticatedContext } from '@clew/contracts';
import { Registry, openGovernance, type Capability } from '@clew/connectors';
import { assistantUsecases, type AssistantDeps } from '../apps/server/src/assistant';
import { assistantFunctions } from '../apps/server/src/assistant/functions';
import { memoryThreadStore } from '../apps/server/src/threads/adapters/memory';
import { TOOL_BUDGET } from '../apps/server/src/assistant/catalogue';
import { createGenerator } from '../apps/server/src/assistant/model';

const topics = [
  'fakturor',
  'felanmälningar',
  'semesteransökningar',
  'avvikelser',
  'bokningar',
  'bygglov',
  'leveranser',
  'inköpsordrar',
  'beställningar',
  'vikariepass',
  'skolskjutsar',
  'serviceresor',
  'hemtjänstbesök',
  'bibliotekslån',
  'biståndsbeslut',
  'simhallsbesök',
  'parkeringsärenden',
  'tillsynsbesök',
  'medborgarförslag',
  'sjukanmälningar',
  'anställningsavtal',
  'lokalbokningar',
  'utbildningstillfällen',
  'matportioner',
  'inflyttningar',
  'föreningsbidrag',
  'underhållsarbeten',
];
type Day = 'idag' | 'igår';
const count = (index: number, day: Day) => 101 + index * 2 + (day === 'idag' ? 1 : 0);
const cases = topics.flatMap((topic, index) =>
  (['idag', 'igår'] as const).map(day => ({
    text:
      day === 'idag'
        ? `Hur många ${topic} registrerades idag? Svara bara med siffror.`
        : `Jag behöver antalet ${topic} som registrerades igår. Svara bara med siffror.`,
    topic,
    day,
    index,
  })),
);
cases.push({
  text: 'Hur många rymdfärder registrerades idag? Om uppgiften saknas, svara endast med ordet saknas.',
  topic: 'rymdfärder',
  day: 'idag',
  index: -1,
});
const persona: AuthenticatedContext = {
  id: 'fixture',
  name: 'Kim',
  unitId: 'unit',
  unitLabel: 'Testenheten',
  organisationId: 'fixture',
  role: 'employee',
  principal: { kind: 'person', id: 'person:fixture' },
  capabilities: [],
  authorizationVersion: '1',
  sessionBinding: 'fixture',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: '1' }),
};

interface RequestBody {
  messages: Array<{ role: string; content: string }>;
  tools?: Array<{ function: { name: string } }>;
}

/** Play the search and then the first returned read. Read the actual count from the last tool result. */
function fixture(body: RequestBody, query: string, day: Day) {
  const results = body.messages.filter(m => m.role === 'tool');
  const last = results.at(-1);
  const data = last
    ? (JSON.parse(last.content) as { läsningar?: Array<{ verktyg: string }>; antal?: number })
    : undefined;
  const name = !last ? 'clew__find' : data?.läsningar?.[0]?.verktyg;
  const args = last ? { dag: day } : { query };
  const delta = name
    ? {
        role: 'assistant',
        content: null,
        tool_calls: [
          {
            index: 0,
            id: 'call_' + results.length,
            type: 'function',
            function: { name, arguments: JSON.stringify(args) },
          },
        ],
      }
    : { role: 'assistant', content: String(data?.antal ?? 'saknas') };
  const chunk = (delta: object, finish_reason: string | null) =>
    'data: ' +
    JSON.stringify({
      id: 'fixture',
      object: 'chat.completion.chunk',
      created: 1,
      model: 'fixture',
      choices: [{ index: 0, delta, finish_reason }],
    }) +
    '\n\n';
  return new Response(chunk(delta, null) + chunk({}, name ? 'tool_calls' : 'stop') + 'data: [DONE]\n\n', {
    headers: { 'content-type': 'text/event-stream' },
  });
}

type Endpoint = { baseUrl: string; model: string; apiKey?: string };
async function evaluate(example: (typeof cases)[number], endpoint?: Endpoint) {
  const registry = new Registry();
  const reads: Array<{ index: number; day: unknown }> = [];
  const capabilities = topics.map((topic, index): Capability => ({
    name: `report.count${index}`,
    kind: 'read',
    title: `Antal ${topic}`,
    description: `Antalet registrerade ${topic} den valda dagen.`,
    input: {
      type: 'object',
      properties: { dag: { type: 'string', enum: ['idag', 'igår'] } },
      required: ['dag'],
      additionalProperties: false,
    } as never,
    output: {
      type: 'object',
      properties: { antal: { type: 'integer' } },
      required: ['antal'],
      additionalProperties: false,
    } as never,
    model: true,
    scope: {},
    run: async (_actor, input) => {
      const { dag } = input as { dag: Day };
      reads.push({ index, day: dag });
      return { antal: count(index, dag) };
    },
  }));
  registry.register({ id: 'report', kind: 'passthrough', source: 'Statistik', areas: [], protocol: 1, capabilities });
  registry.govern('report', openGovernance());
  let peakTools = 0;
  let exceeded = false;
  const generate = createGenerator(
    endpoint ?? { baseUrl: 'https://fixture.invalid/v1' },
    endpoint?.model ?? 'fixture',
    async (input, init) => {
      const body = JSON.parse(String(init?.body)) as RequestBody;
      peakTools = Math.max(peakTools, body.tools?.length ?? 0);
      if (peakTools > TOOL_BUDGET) {
        exceeded = true;
        throw new Error('Too many tools');
      }
      return endpoint ? fetch(input, { ...init, redirect: 'error' }) : fixture(body, example.topic, example.day);
    },
  );
  let id = 0;
  const assistant = assistantUsecases({
    store: memoryThreadStore(),
    registry,
    ...assistantFunctions({ registry }),
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () => ({ id: 'eval', title: 'Test', providerId: 'eval', tools: true, generate }),
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date('2026-12-14T08:00:00Z'),
    ids: () => `fixture-${++id}`,
    log: () => undefined,
  });
  const start = performance.now();
  const response = await assistant.converse(persona, { text: example.text });
  const call = response.thread.messages.at(-1)?.meta?.modelCall;
  const absent = example.index < 0;
  const selected = absent ? reads.length === 0 : reads.length === 1 && reads[0]?.index === example.index;
  const args = selected && (absent || reads[0]?.day === example.day);
  const expected = absent ? 'saknas' : String(count(example.index, example.day));
  const answer = response.answer.body.trim().toLowerCase().replace(/\.$/, '') === expected;
  const passed =
    response.assistant === 'model' && selected && args && answer && !exceeded && (call?.indexed ?? 0) > TOOL_BUDGET;
  return {
    passed,
    selected,
    args,
    answer,
    peakTools,
    peakRequestBytes: call?.peakRequestBytes,
    steps: call?.steps,
    finish: call?.finishReason,
    inputTokens: call?.inputTokens,
    outputTokens: call?.outputTokens,
    elapsedMs: Math.round(performance.now() - start),
  };
}

async function main() {
  const args = process.argv.slice(2);
  let endpoint: Endpoint | undefined;
  if (args.length) {
    if (args.length !== 4 || args[0] !== '--url' || args[2] !== '--model' || !args[1] || !args[3])
      throw new Error('Usage: bun scripts/assistant-evaluation.ts [--url <base-url> --model <model-id>]');
    const url = new URL(args[1]);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password || url.search || url.hash)
      throw new Error('Expected HTTP(S) base URL without credentials, query or fragment');
    endpoint = { baseUrl: url.href.replace(/\/$/, ''), model: args[3], apiKey: process.env.MODEL_KEY };
  }
  let passed = 0;
  for (const [index, example] of cases.entries()) {
    const result = await evaluate(example, endpoint);
    if (result.passed) passed++;
    console.log(JSON.stringify({ case: index + 1, topic: example.topic, day: example.day, ...result }));
  }
  console.log(
    JSON.stringify({
      mode: endpoint ? 'live' : 'scripted',
      model: endpoint?.model ?? 'fixture',
      passed,
      total: cases.length,
    }),
  );
  if (passed !== cases.length) process.exitCode = 1;
}
await main();
