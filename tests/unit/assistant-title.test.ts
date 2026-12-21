import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext, ModelCall } from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases, TurnStopped, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import type { ModelGenerate, ToolCallRecord } from '../../apps/server/src/assistant/model';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import {
  cleanTitle,
  clippedTitle,
  MODEL_TITLE_MAX,
  TITLE_INPUT_MAX,
  TITLE_MAX,
  TITLE_MS,
  TITLE_PROMPT,
} from '../../apps/server/src/assistant/title';
import { Registry } from '../registry';

/**
 * A conversation's title (product owner, 2026-12-13): Clew's model writes a few words for a conversation a person's
 * question starts, in a call of its own from the question alone, beside the turn's call; the question, clipped at a word,
 * stands where that call fails, is stopped or answers nothing usable, and for every conversation no such call is made
 * for. What the call cost is kept beside `modelCall`, never its text. A standing task's conversation says so in its
 * trigger (`standing`), and asks for no title. The model here is one the test plays: it tells the title request by its
 * system prompt.
 */
const T0 = '2026-12-12T08:00:00.000Z';
const hillevi: AuthenticatedContext = {
  id: 'hillevi',
  name: 'Hillevi Berg',
  unitId: 'unit-skola',
  unitLabel: 'Skönsmons skola',
  role: 'manager',
  organisationId: 'sundsvall',
  principal: { id: 'person:hillevi', kind: 'person' },
  capabilities: [],
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  async authorize() {
    return { version: 'v1' };
  },
};
/** A question longer than a title, so the clipped question and the model's title are told apart. */
const QUESTION =
  'Kan du sammanfatta vilka fakturor som väntar på min attest den här veckan och vilka som förfaller först?';
const TITLE = 'Fakturor att attestera';
const ANSWER = 'Tre fakturor väntar på din attest.';

type Tool = { execute: (input: unknown, options: unknown) => Promise<any> };
interface Asked {
  /** Every title request, as the model was given it. */
  titles: Array<Parameters<ModelGenerate>[0]>;
  /** How many of the turn's own calls were made. */
  turns: number;
}
const asked = (): Asked => ({ titles: [], turns: 0 });
const USAGE = { inputTokens: 64, outputTokens: 7, finishReason: 'stop', steps: 1 };
/**
 * A model that answers a title request with `title` (or throws it), and the turn's own call with `answer`, after the
 * calls the test scripts, one step each; `then` runs before the turn's answer (the person pressing Stoppa).
 */
const model =
  (
    a: Asked,
    options: { title?: string | Error; answer?: string; calls?: Array<[string, unknown]>; then?: () => void } = {},
  ): ModelGenerate =>
  async request => {
    if (request.system === TITLE_PROMPT) {
      a.titles.push(request);
      if (options.title instanceof Error) throw options.title;
      return { text: options.title ?? TITLE, toolCalls: [], usage: USAGE };
    }
    a.turns++;
    const records: ToolCallRecord[] = [];
    let step = 1;
    for (const [name, input] of options.calls ?? []) {
      const output = await (request.tools[name] as Tool).execute(input, {
        messages: Array.from({ length: step }, () => ({})),
      });
      records.push({ capability: name.replace('__', '.'), input: input as Record<string, unknown>, output });
      step += 2;
    }
    options.then?.();
    if (request.signal?.aborted) throw new Error('aborted');
    const text = options.answer ?? ANSWER;
    request.onText?.(text);
    return { text, toolCalls: records };
  };

function world(options: { generate?: ModelGenerate; titles?: boolean; own?: boolean; available?: boolean } = {}) {
  const registry = new Registry();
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
      health: { available: () => options.available ?? true, mark: () => undefined },
    },
    clock: () => new Date(T0),
    ids: () => `id-${++n}`,
    log: (...args: unknown[]) => void logs.push(args),
    ...(options.titles === false ? {} : { titles: true as const }),
    ...(options.own ? { own: ownUsecases({ store, clock: () => new Date(T0), ids: () => `task-${++n}` }) } : {}),
  } satisfies AssistantDeps;
  return { store, logs, assistant: assistantUsecases(deps) };
}
const rowsOf = (w: ReturnType<typeof world>, action: string) => w.store.audit.filter(a => a.action === action);
/** Nothing of the question or the title in a record: neither whole nor a word of either. */
const holdsNoText = (record: unknown) => {
  const json = JSON.stringify(record);
  for (const word of ['Fakturor', 'fakturor', 'attestera', 'attest', 'sammanfatta', 'förfaller'])
    expect(json).not.toContain(word);
};

describe('the question as a title, clipped', () => {
  test('a short question stands as it is, its whitespace collapsed', () => {
    expect(clippedTitle('Vem är på plats i dag?')).toBe('Vem är på plats i dag?');
    expect(clippedTitle('  Vem   är\npå plats\ti dag? ')).toBe('Vem är på plats i dag?');
    const eighty = 'a'.repeat(TITLE_MAX - 5) + ' bcde';
    expect(eighty).toHaveLength(TITLE_MAX);
    expect(clippedTitle(eighty)).toBe(eighty);
  });

  test('a long one is cut at the last word that leaves room for "…", never inside a word', () => {
    const title = clippedTitle(QUESTION);
    expect(title.length).toBeLessThanOrEqual(TITLE_MAX);
    expect(title.endsWith('…')).toBe(true);
    const kept = title.slice(0, -1);
    expect(QUESTION.startsWith(kept)).toBe(true);
    expect(QUESTION[kept.length]).toBe(' ');
    expect(title).toBe('Kan du sammanfatta vilka fakturor som väntar på min attest den här veckan och…');
    // A word that ends exactly where the room for "…" ends is kept whole; one a character longer is not.
    expect(clippedTitle('ord '.repeat(19) + 'sis och mer')).toBe('ord '.repeat(19) + 'sis…');
    expect(clippedTitle('ord '.repeat(19) + 'sist och mer')).toBe('ord '.repeat(18) + 'ord…');
    // A comma before the cut is not left hanging before "…".
    expect(clippedTitle('a'.repeat(70) + ', ' + 'b'.repeat(20))).toBe('a'.repeat(70) + '…');
  });

  test('a question with no space to cut at is cut where the room ends', () => {
    expect(clippedTitle('x'.repeat(120))).toBe('x'.repeat(TITLE_MAX - 1) + '…');
  });
});

describe('what the model answered, as a title', () => {
  test('its first line, without marks, quotation marks, a lead-in or a full stop', () => {
    expect(cleanTitle(TITLE)).toBe(TITLE);
    expect(cleanTitle('"Lediga tider nästa vecka."')).toBe('Lediga tider nästa vecka');
    expect(cleanTitle('«Semester i juli»')).toBe('Semester i juli');
    expect(cleanTitle('“Sjukfrånvaro på enheten”')).toBe('Sjukfrånvaro på enheten');
    expect(cleanTitle('## **Fakturor att attestera**\n\nHär är en rubrik för frågan.')).toBe(TITLE);
    expect(cleanTitle('\n\n  `Möte   med Johan`  \n')).toBe('Möte med Johan');
    expect(cleanTitle('Rubrik: Sjukfrånvaro på enheten')).toBe('Sjukfrånvaro på enheten');
    expect(cleanTitle('**\nSjukfrånvaro')).toBe('Sjukfrånvaro');
    // An ellipsis is not a full stop.
    expect(cleanTitle('Och sedan...')).toBe('Och sedan...');
  });

  test('nothing usable is no title: empty, a mark alone, one character, or longer than a title may be', () => {
    expect(cleanTitle('')).toBeUndefined();
    expect(cleanTitle('  \n \n')).toBeUndefined();
    expect(cleanTitle('**')).toBeUndefined();
    expect(cleanTitle('"."')).toBeUndefined();
    expect(cleanTitle('A')).toBeUndefined();
    expect(cleanTitle('x'.repeat(MODEL_TITLE_MAX))).toBe('x'.repeat(MODEL_TITLE_MAX));
    expect(cleanTitle('x'.repeat(MODEL_TITLE_MAX + 1))).toBeUndefined();
  });
});

describe('the model writes the title of a conversation a question starts', () => {
  test('from the question alone, beside the turn’s call; the cost is kept beside modelCall, never a word of either text', async () => {
    const a = asked();
    const w = world({ generate: model(a) });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(turn.assistant).toBe('model');
    expect(turn.answer.body).toBe(ANSWER);
    expect(turn.thread.title).toBe(TITLE);
    expect(a.turns).toBe(1);
    // The request: the title prompt, the question as the one message, no tools, its own time.
    expect(a.titles).toHaveLength(1);
    const request = a.titles[0]!;
    expect(request.messages).toEqual([{ role: 'user', content: QUESTION }]);
    expect(request.tools).toEqual({});
    expect(request.timeoutMs).toBe(TITLE_MS);
    expect(request.onText).toBeUndefined();
    const cost: ModelCall = {
      providerId: 'llm',
      durationMs: 0,
      inputTokens: 64,
      outputTokens: 7,
      finishReason: 'stop',
    };
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.titleCall).toEqual(cost);
    expect(answer.meta?.modelCall).toMatchObject({ providerId: 'llm' });
    const [row] = rowsOf(w, 'conversation.asked');
    expect(row).toMatchObject({ subject: 'thread:' + turn.conversationId, details: { titleCall: cost } });
    holdsNoText(row);
    expect(JSON.stringify(row)).not.toContain(TITLE);
    expect(w.logs).toEqual([]);
  });

  test('the model is given at most the first 2 000 characters of a long question', async () => {
    const a = asked();
    const w = world({ generate: model(a) });
    const long = 'Hur många '.repeat(300);
    const turn = await w.assistant.converse(hillevi, { text: long });
    expect(a.titles[0]!.messages).toEqual([{ role: 'user', content: long.slice(0, TITLE_INPUT_MAX) }]);
    expect(turn.thread.title).toBe(TITLE);
  });

  test('a call that fails leaves the question, clipped; the turn still answers, the cost is still kept and the failure is logged by its kind', async () => {
    const a = asked();
    const w = world({ generate: model(a, { title: new TypeError(`the model refused: ${QUESTION}`) }) });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(turn.assistant).toBe('model');
    expect(turn.answer.body).toBe(ANSWER);
    expect(turn.thread.title).toBe(clippedTitle(QUESTION));
    const call = { providerId: 'llm', durationMs: 0 };
    expect(turn.thread.messages.at(-1)!.meta?.titleCall).toEqual(call);
    const [row] = rowsOf(w, 'conversation.asked');
    expect(row!.details).toMatchObject({ titleCall: call });
    holdsNoText(row);
    // The kind of failure, never its words, which held the question.
    expect(w.logs).toEqual([['assistant: a conversation’s title was not written:', 'TypeError']]);
  });

  test('an answer that is no title leaves the question, clipped: an empty one, or one longer than a title', async () => {
    for (const junk of ['', '   ', 'Det här är en alldeles för lång rubrik som inte alls är kort som en ämnesrad']) {
      const a = asked();
      const w = world({ generate: model(a, { title: junk }) });
      const turn = await w.assistant.converse(hillevi, { text: QUESTION });
      expect(a.titles).toHaveLength(1);
      expect(turn.thread.title).toBe(clippedTitle(QUESTION));
      expect(turn.thread.messages.at(-1)!.meta?.titleCall).toMatchObject({ providerId: 'llm', outputTokens: 7 });
      expect(w.logs).toEqual([]);
    }
  });

  test('a second question in the conversation asks for no title and leaves it as it is', async () => {
    const a = asked();
    const w = world({ generate: model(a) });
    const first = await w.assistant.converse(hillevi, { text: QUESTION });
    const second = await w.assistant.converse(hillevi, {
      text: 'Och vilka förfaller i nästa vecka?',
      conversationId: first.conversationId,
    });
    expect(a.titles).toHaveLength(1);
    expect(a.turns).toBe(2);
    expect(second.thread.title).toBe(TITLE);
    expect(second.thread.messages.at(-1)!.meta).not.toHaveProperty('titleCall');
    expect(rowsOf(w, 'conversation.replied')[0]!.details).not.toHaveProperty('titleCall');
  });

  test('a standing task’s turn asks for no title, and its conversation says in its trigger that a task left it', async () => {
    const a = asked();
    const w = world({ generate: model(a) });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION }, {}, { standing: { task: 'uppdrag-1' } });
    expect(a.titles).toEqual([]);
    expect(a.turns).toBe(1);
    expect(turn.thread.title).toBe(clippedTitle(QUESTION));
    expect(turn.thread.trigger).toEqual({
      reason: 'Du bad Fråga AI göra det här',
      source: 'Assistenten',
      at: T0,
      standing: true,
    });
    expect(turn.thread.messages.at(-1)!.meta).not.toHaveProperty('titleCall');
    expect(rowsOf(w, 'conversation.asked')[0]!.details).not.toHaveProperty('titleCall');
    // The person's own question says nothing of a task.
    const own = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(own.thread.trigger).toEqual({ reason: 'Du ställde en fråga', source: 'Assistenten', at: T0 });
  });

  test('without the switch in deps no title is ever asked for, and the question, clipped, stands', async () => {
    const a = asked();
    const w = world({ generate: model(a), titles: false });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(a.titles).toEqual([]);
    expect(turn.thread.title).toBe(clippedTitle(QUESTION));
    expect(turn.thread.messages.at(-1)!.meta).not.toHaveProperty('titleCall');
  });

  test('a provider marked unavailable receives neither the question nor a request for its title', async () => {
    const a = asked();
    const w = world({ generate: model(a), available: false });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(a.turns).toBe(0);
    expect(a.titles).toEqual([]);
    expect(turn.assistant).toBe('unavailable');
    expect(turn.thread.title).toBe(clippedTitle(QUESTION));
    const row = rowsOf(w, 'conversation.asked')[0]!;
    expect(row.details).toMatchObject({ fallbackReason: 'provider marked down' });
    expect(row.details).not.toHaveProperty('titleCall');
  });

  test('without a model the router answers, no title is asked for, and the question, clipped, stands', async () => {
    const w = world();
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(turn.assistant).toBe('router');
    expect(turn.thread.title).toBe(clippedTitle(QUESTION));
    expect(rowsOf(w, 'conversation.asked')[0]!.details).not.toHaveProperty('titleCall');
  });

  test('a conversation and its first reminder are saved with the model’s title', async () => {
    const a = asked();
    const w = world({
      generate: model(a, {
        calls: [['clew__remind', { text: 'Attestera fakturorna', at: '2026-12-15T09:00' }]],
        answer: 'Jag påminner dig tisdag klockan 9.',
      }),
      own: true,
    });
    const turn = await w.assistant.converse(hillevi, { text: QUESTION });
    expect(turn.thread.messages.at(-1)!.meta?.acts).toHaveLength(1);
    const rows = w.store.audit.filter(r => r.subject === 'thread:' + turn.conversationId).map(r => r.action);
    expect(rows).not.toContain('conversation.begun');
    expect(rows.at(-1)).toBe('conversation.asked');
    expect(turn.thread.title).toBe(TITLE);
    expect(turn.thread.trigger).toEqual({ reason: 'Du ställde en fråga', source: 'Assistenten', at: T0 });
    expect(rowsOf(w, 'conversation.asked')[0]!.details).toMatchObject({ titleCall: { providerId: 'llm' } });
  });

  test('stopping after the answer while its title is pending saves no conversation', async () => {
    const stop = new AbortController();
    const a = asked();
    const answer = model(a, { then: () => setTimeout(() => stop.abort(), 0) });
    const w = world({
      generate: async request => {
        if (request.system !== TITLE_PROMPT) return answer(request);
        await new Promise<void>(resolve => request.signal!.addEventListener('abort', () => resolve(), { once: true }));
        throw new Error('aborted');
      },
    });
    await expect(w.assistant.converse(hillevi, { text: QUESTION }, { signal: stop.signal })).rejects.toBeInstanceOf(
      TurnStopped,
    );
    expect(a.turns).toBe(1);
    expect(w.store.dump().filter(t => t.thread.kind === 'question')).toEqual([]);
    expect(rowsOf(w, 'conversation.asked')).toEqual([]);
    expect(rowsOf(w, 'conversation.stopped')).toMatchObject([{ details: { titleCall: { providerId: 'llm' } } }]);
  });

  test('a turn stopped before it answered saves no conversation, and its row keeps what the title call cost', async () => {
    const a = asked();
    const stop = new AbortController();
    const w = world({ generate: model(a, { then: () => stop.abort() }) });
    await expect(w.assistant.converse(hillevi, { text: QUESTION }, { signal: stop.signal })).rejects.toBeInstanceOf(
      TurnStopped,
    );
    expect(a.titles).toHaveLength(1);
    expect(w.store.dump().filter(t => t.thread.kind === 'question')).toEqual([]);
    const [row] = rowsOf(w, 'conversation.stopped');
    expect(row).toMatchObject({ subject: 'person:hillevi', details: { titleCall: { providerId: 'llm' } } });
    holdsNoText(row);
  });
});
