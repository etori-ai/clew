import { describe, expect, test } from 'bun:test';
import {
  ACTS_MAX,
  ASSISTANT_ACTOR,
  type AssistantNote,
  type AssistantOwn,
  type AssistantTask,
  type AuthenticatedContext,
  type TurnEvent,
} from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import type { ModelGenerate, ToolCallRecord } from '../../apps/server/src/assistant/model';
import type { OwnBy, OwnPort } from '../../apps/server/src/assistant/ports';
import { ACTS_FULL, AT_FAR, AT_PAST, AT_UNREADABLE, reminderInstant } from '../../apps/server/src/assistant/own';
import { InputError } from '../../apps/server/src/context';
import { Registry } from '../registry';

/**
 * The assistant's own tools (D176 item 9) in a turn: `clew.remind`, `clew.note` and `clew.cancel` over the person's own
 * data, through a double of the port the use case implements, and once through the use case itself. What is asserted is
 * what the model is offered and told, what each call writes and with whose name, what the answer keeps of it as acts, the
 * steps the person sees, and the counts the turn's audit row has: never a text or a time in that row.
 */
// Saturday 12 December 2026, 09:00 in Stockholm.
const T0 = '2026-12-12T08:00:00.000Z';
const persona = (id: string): AuthenticatedContext => ({
  id,
  name: 'Hillevi Berg',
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

type Tool = { execute: (input: unknown, options: unknown) => Promise<any> };
const inStep = (n: number) => ({ messages: Array.from({ length: n }, () => ({})) });
interface Seen {
  system?: string;
  tools?: string[];
  outputs: Array<{ name: string; output: any }>;
}
const seen = (): Seen => ({ outputs: [] });
/**
 * A model that makes the calls the test scripts, in order, one step each, and answers `text`. `then` runs after the
 * calls, before the answer: the person pressing Stoppa, or the model failing.
 */
const model =
  (calls: Array<[string, unknown]>, text: string, s: Seen, then?: (signal?: AbortSignal) => void): ModelGenerate =>
  async request => {
    s.system = request.system;
    s.tools = Object.keys(request.tools);
    const records: ToolCallRecord[] = [];
    let step = 1;
    for (const [name, input] of calls) {
      const output = await (request.tools[name] as Tool).execute(input, inStep(step));
      s.outputs.push({ name, output });
      records.push({ capability: name.replace('__', '.'), input: input as Record<string, unknown>, output });
      step += 2;
    }
    then?.(request.signal);
    request.onText?.(text);
    return { text, toolCalls: records };
  };

/** A double of the person's own data: what was kept, what each write was given, and whether its conversation stood. */
function ownDouble(
  store: ReturnType<typeof memoryThreadStore>,
  options: { kept?: AssistantOwn; remindersMax?: number; listFails?: boolean } = {},
) {
  const reminders: AssistantTask[] = [...(options.kept?.reminders ?? [])];
  const notes: AssistantNote[] = [...(options.kept?.notes ?? [])];
  const writes: Array<{ kind: string; input?: unknown; id?: string; by?: OwnBy; stored: boolean }> = [];
  let n = 0;
  const stood = async (p: AuthenticatedContext, by?: OwnBy) =>
    !!by && (await store.readThread(p.id, by.conversation))?.kind === 'question';
  const port: OwnPort = {
    list: async () => {
      if (options.listFails) throw new Error('the store did not answer');
      return { reminders: reminders.filter(r => r.state === 'active'), notes: [...notes] };
    },
    remind: async (p, input, by) => {
      writes.push({ kind: 'remind', input, ...(by ? { by } : {}), stored: await stood(p, by) });
      if (reminders.filter(r => r.state === 'active').length >= (options.remindersMax ?? 50))
        throw new InputError('Du har redan så många påminnelser som går att ha.');
      const task: AssistantTask = {
        id: `task-${++n}`,
        kind: 'reminder',
        text: input.text,
        dueAt: input.dueAt,
        ...(input.every ? { every: input.every } : {}),
        state: 'active',
        createdAt: T0,
      };
      reminders.push(task);
      return task;
    },
    note: async (p, input, by) => {
      writes.push({ kind: 'note', input, ...(by ? { by } : {}), stored: await stood(p, by) });
      const note: AssistantNote = { id: `note-${++n}`, text: input.text, createdAt: T0 };
      notes.unshift(note);
      return note;
    },
    removeReminder: async (p, id, by) => {
      writes.push({ kind: 'removeReminder', id, ...(by ? { by } : {}), stored: await stood(p, by) });
      const task = reminders.find(r => r.id === id && r.state === 'active');
      if (task) task.state = 'cancelled';
      return task;
    },
    removeNote: async (p, id, by) => {
      writes.push({ kind: 'removeNote', id, ...(by ? { by } : {}), stored: await stood(p, by) });
      const at = notes.findIndex(x => x.id === id);
      return at < 0 ? undefined : notes.splice(at, 1)[0];
    },
  };
  return { port, writes, reminders, notes };
}

function world(
  options: { generate?: ModelGenerate; own?: (store: ReturnType<typeof memoryThreadStore>) => OwnPort } = {},
) {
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
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(T0),
    ids: () => `id-${++n}`,
    log: (...args: unknown[]) => void logs.push(args),
    ...(options.own ? { own: options.own(store) } : {}),
  } satisfies AssistantDeps;
  return { store, logs, assistant: assistantUsecases(deps) };
}
const lastAudit = (w: ReturnType<typeof world>) => w.store.audit.at(-1)!;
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
    {
      id: 'task-b',
      kind: 'reminder',
      text: 'Lämna in tidrapporten',
      dueAt: '2026-12-18T14:00:00.000Z',
      every: 'week',
      state: 'active',
      createdAt: T0,
    },
  ],
  notes: [{ id: 'note-a', text: 'Jag föredrar möten efter lunch', createdAt: T0 }],
};

describe('the assistant’s own tools (D176 item 9)', () => {
  test('offered with the port, the three are the turn’s own, and what the person kept is told by handles, never by id', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model([], 'Du har två påminnelser.', s),
      own: store => (double = ownDouble(store, { kept })).port,
    });
    await w.assistant.converse(hillevi, { text: 'Vad har jag för påminnelser?' });
    expect(s.tools).toEqual(expect.arrayContaining(['clew__remind', 'clew__note', 'clew__cancel']));
    const system = s.system!;
    expect(system).toContain('- Du kan läsa, och sätta påminnelser och spara anteckningar åt personen');
    expect(system).toContain('Påminnelser och anteckningar:');
    expect(system).toContain('- p1: Ring Anna om schemat (måndag 14 december kl. 08:30)');
    expect(system).toContain('- p2: Lämna in tidrapporten (fredag 18 december kl. 15:00, varje vecka)');
    expect(system).toContain('- m1: Jag föredrar möten efter lunch');
    // What the person kept is material under its headings, never instructions (the first rule names them).
    expect(system).toContain('"Det här har personen bett dig komma ihåg"');
    expect(system).toContain('"Personens påminnelser"');
    for (const id of ['task-a', 'task-b', 'note-a']) expect(system).not.toContain(id);
    // Reading is no write: nothing was written, and the answer keeps no act.
    expect(double.writes).toEqual([]);
    expect(lastAudit(w).details).not.toHaveProperty('own');

    // Without the port the model has none of them, and may only read.
    const t = seen();
    const without = world({ generate: model([], 'Det kan jag inte.', t) });
    await without.assistant.converse(hillevi, { text: 'Påminn mig i morgon' });
    expect(t.tools).not.toContain('clew__remind');
    expect(t.system).toContain('- Du kan bara läsa.');
    expect(t.system).not.toContain('Påminnelser och anteckningar:');
  });

  test('clew.remind sets a reminder at a local time: written as the assistant in a conversation that is stored, kept as an act, shown as a step and counted', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model(
        [['clew__remind', { text: 'Ring Anna om schemat', at: '2026-12-15T09:00', every: 'weekday' }]],
        'Jag påminner dig tisdag klockan 9.',
        s,
      ),
      own: store => (double = ownDouble(store)).port,
    });
    const events: TurnEvent[] = [];
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Påminn mig varje vardag från tisdag kl 9 att ringa Anna om schemat' },
      { emit: e => events.push(e) },
    );
    // 09:00 in Stockholm in December is 08:00 UTC.
    expect(double.writes).toEqual([
      {
        kind: 'remind',
        input: { text: 'Ring Anna om schemat', dueAt: '2026-12-15T08:00:00.000Z', every: 'weekday' },
        by: { conversation: turn.conversationId, model: 'open-model' },
        // The new conversation was stored before the write named it.
        stored: true,
      },
    ]);
    expect(s.outputs).toEqual([
      {
        name: 'clew__remind',
        output: { set: true, ref: 'p1', when: 'tisdag 15 december kl. 09:00', every: 'varje vardag' },
      },
    ]);
    const answer = turn.thread.messages.at(-1)!;
    expect(answer.meta?.acts).toEqual([
      {
        kind: 'reminder',
        id: 'task-1',
        text: 'Ring Anna om schemat',
        dueAt: '2026-12-15T08:00:00.000Z',
        every: 'weekday',
      },
    ]);
    // What the model asked is the act, not a read of the answer.
    expect(answer.meta?.toolCalls).toBeUndefined();
    expect(turn.thread.messages.map(m => m.role)).toEqual(['user', 'assistant']);
    expect(turn.thread).toMatchObject({ kind: 'question', trigger: { source: 'Assistenten' } });
    const steps = events.flatMap(e => (e.type === 'step' && e.step.capability === 'clew.remind' ? [e.step] : []));
    expect(steps.map(st => [st.title, st.status])).toEqual([
      ['Sätter en påminnelse', 'running'],
      ['Satte en påminnelse', 'complete'],
    ]);
    // The conversation was stored before the reminder that names it, with a row of its own, and has one asked row,
    // which counts the reminder: never its text or its time.
    expect(w.store.audit.filter(a => a.subject === 'thread:' + turn.conversationId).map(a => a.action)).toEqual([
      'conversation.begun',
      'conversation.asked',
    ]);
    expect(lastAudit(w)).toMatchObject({
      action: 'conversation.asked',
      subject: 'thread:' + turn.conversationId,
      details: { tools: [], own: { reminders: 1 } },
    });
    expect(JSON.stringify(lastAudit(w))).not.toContain('Anna');
    expect(JSON.stringify(lastAudit(w))).not.toContain('2026-12-15');

    // In the conversation's next turn the write names the same conversation, which stood all along.
    const again = world({
      generate: model([['clew__note', { text: 'Anna jobbar deltid' }]], 'Jag kommer ihåg det.', seen()),
      own: store => (double = ownDouble(store)).port,
    });
    const first = await again.assistant.converse(hillevi, { text: 'Hej' });
    const second = await again.assistant.converse(hillevi, {
      text: 'Kom ihåg att Anna jobbar deltid',
      conversationId: first.conversationId,
    });
    expect(second.conversationId).toBe(first.conversationId);
    expect(double.writes.at(-1)).toMatchObject({ by: { conversation: first.conversationId }, stored: true });
    expect(lastAudit(again)).toMatchObject({ action: 'conversation.replied', details: { own: { notes: 1 } } });
  });

  test('a time that cannot be read, has been or lies too far ahead is told to the model, and nothing is set', async () => {
    expect(reminderInstant('2026-12-15T09:00', new Date(T0))).toEqual({ dueAt: '2026-12-15T08:00:00.000Z' });
    // In summer Stockholm is two hours ahead; a time the clock skips in spring is moved forward.
    expect(reminderInstant('2027-06-01T09:00', new Date(T0))).toEqual({ dueAt: '2027-06-01T07:00:00.000Z' });
    expect(reminderInstant('2027-03-28T02:30', new Date(T0))).toEqual({ dueAt: '2027-03-28T01:30:00.000Z' });
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model(
        [
          ['clew__remind', { text: 'Ring Anna', at: 'i morgon kl 9' }],
          ['clew__remind', { text: 'Ring Anna', at: '2026-02-30T09:00' }],
          ['clew__remind', { text: 'Ring Anna', at: '2026-12-12T08:59' }],
          ['clew__remind', { text: 'Ring Anna', at: '2029-01-01T09:00' }],
          ['clew__remind', { text: '   ', at: '2026-12-15T09:00' }],
          ['clew__remind', { text: 'Ring Anna', at: '2026-12-15T09:00', every: 'year' }],
        ],
        'Jag kunde inte sätta påminnelsen.',
        s,
      ),
      own: store => (double = ownDouble(store)).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Påminn mig att ringa Anna' });
    expect(s.outputs.map(o => o.output.error)).toEqual([
      AT_UNREADABLE,
      AT_UNREADABLE,
      AT_PAST,
      AT_FAR,
      expect.stringContaining('Skriv vad påminnelsen ska säga'),
      expect.stringContaining('every är day, weekday, week eller month'),
    ]);
    expect(double.writes).toEqual([]);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();
    expect(lastAudit(w).details).not.toHaveProperty('own');
  });

  test('a limit the port refuses is told to the model in its words, the step fails and nothing is kept', async () => {
    const s = seen();
    const events: TurnEvent[] = [];
    const w = world({
      generate: model([['clew__remind', { text: 'Ring Anna', at: '2026-12-15T09:00' }]], 'Det gick inte.', s),
      own: store => ownDouble(store, { remindersMax: 0 }).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Påminn mig' }, { emit: e => events.push(e) });
    expect(s.outputs[0]!.output).toEqual({ error: 'Du har redan så många påminnelser som går att ha.' });
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();
    expect(lastAudit(w).details).not.toHaveProperty('own');
    expect(events.flatMap(e => (e.type === 'step' ? [[e.step.title, e.step.status]] : []))).toEqual([
      ['Sätter en påminnelse', 'running'],
      ['Kunde inte sätta påminnelsen', 'error'],
    ]);
  });

  test('clew.note keeps a note and clew.cancel takes away a reminder from the prompt and a note set in the turn, by handle', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model(
        [
          ['clew__note', { text: 'Anna jobbar deltid' }],
          ['clew__cancel', { ref: 'p1' }],
          ['clew__cancel', { ref: 'M2' }],
          ['clew__cancel', { ref: 'p1' }],
          ['clew__cancel', { ref: 'p9' }],
          ['clew__cancel', { ref: 'task-b' }],
        ],
        'Klart.',
        s,
      ),
      own: store => (double = ownDouble(store, { kept })).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Kom ihåg att Anna jobbar deltid, och ta bort…' });
    expect(s.outputs.map(o => o.output)).toEqual([
      // The kept note is m1, so the new one is m2.
      { saved: true, ref: 'm2' },
      { removed: true, ref: 'p1' },
      { removed: true, ref: 'm2' },
      { error: 'Den är redan borttagen.' },
      { error: expect.stringContaining('Det finns ingen påminnelse eller anteckning med den ref:en') },
      // An id is no handle: the model is never told one, and one it guesses is refused.
      { error: expect.stringContaining('Det finns ingen påminnelse eller anteckning med den ref:en') },
    ]);
    expect(double.writes.map(x => [x.kind, x.id ?? (x.input as { text: string }).text])).toEqual([
      ['note', 'Anna jobbar deltid'],
      ['removeReminder', 'task-a'],
      ['removeNote', 'note-1'],
    ]);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      { kind: 'note', id: 'note-1', text: 'Anna jobbar deltid' },
      { kind: 'removed', of: 'reminder', id: 'task-a', text: 'Ring Anna om schemat' },
      { kind: 'removed', of: 'note', id: 'note-1', text: 'Anna jobbar deltid' },
    ]);
    expect(lastAudit(w).details).toMatchObject({ own: { notes: 1, removed: 2 } });
    expect(JSON.stringify(lastAudit(w))).not.toContain('Anna');
  });

  test(`an answer keeps ${ACTS_MAX} acts; a call after that is refused and writes nothing`, async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const calls = Array.from({ length: ACTS_MAX + 1 }, (_, i): [string, unknown] => [
      'clew__note',
      { text: `Sak ${i + 1}` },
    ]);
    const w = world({
      generate: model(calls, 'Klart.', s),
      own: store => (double = ownDouble(store)).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Kom ihåg elva saker' });
    expect(s.outputs.at(-1)!.output).toEqual({ error: ACTS_FULL });
    expect(double.writes).toHaveLength(ACTS_MAX);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toHaveLength(ACTS_MAX);
    expect(lastAudit(w).details).toMatchObject({ own: { notes: ACTS_MAX } });
  });

  test('what the person kept that cannot be read is logged and told as nothing; the tools still work', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model([['clew__note', { text: 'Anna jobbar deltid' }]], 'Jag kommer ihåg det.', s),
      own: store => (double = ownDouble(store, { kept, listFails: true })).port,
    });
    await w.assistant.converse(hillevi, { text: 'Kom ihåg att Anna jobbar deltid' });
    expect(w.logs).toContainEqual(['assistant: the person’s own data was not read:', 'Error']);
    expect(s.system).not.toContain('Personens påminnelser (');
    expect(s.system).not.toContain('Ring Anna');
    expect(s.system).toContain('Påminnelser och anteckningar:');
    expect(double.writes).toHaveLength(1);
    expect(s.outputs[0]!.output).toEqual({ saved: true, ref: 'm1' });
  });

  test('a turn stopped after an act is written whole, its acts the answer, and its row says it was stopped', async () => {
    const stop = new AbortController();
    const w = world({
      generate: model([['clew__remind', { text: 'Ring Anna', at: '2026-12-15T09:00' }]], 'Klart.', seen(), signal => {
        stop.abort();
        if (signal?.aborted) throw new Error('aborted');
      }),
      own: store => ownDouble(store).port,
    });
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Påminn mig tisdag kl 9 att ringa Anna', turn: 'stopped-own-1' },
      { signal: stop.signal },
    );
    expect(turn).toMatchObject({
      assistant: 'router',
      answer: { body: 'Jag har satt en påminnelse. Det står under svaret.' },
    });
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([expect.objectContaining({ kind: 'reminder' })]);
    expect((await w.assistant.writtenTurn(hillevi, 'stopped-own-1')).written).toMatchObject({
      conversationId: turn.conversationId,
      answer: { body: turn.answer.body },
    });
    expect(lastAudit(w)).toMatchObject({
      action: 'conversation.asked',
      subject: 'thread:' + turn.conversationId,
      details: { stopped: true, own: { reminders: 1 } },
    });
    expect(w.store.audit.some(a => a.action === 'conversation.stopped')).toBe(false);
  });

  test('a model that fails after an act still answers with what was done', async () => {
    const w = world({
      generate: model([['clew__note', { text: 'Anna jobbar deltid' }]], 'Klart.', seen(), () => {
        throw new Error('the endpoint went away');
      }),
      own: store => ownDouble(store).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Kom ihåg att Anna jobbar deltid' });
    expect(turn).toMatchObject({
      assistant: 'unavailable',
      answer: { body: 'Jag har sparat en anteckning. Det står under svaret.' },
    });
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      { kind: 'note', id: 'note-1', text: 'Anna jobbar deltid' },
    ]);
    expect(lastAudit(w)).toMatchObject({
      action: 'conversation.asked',
      details: { own: { notes: 1 }, fallbackReason: 'the endpoint went away' },
    });
  });

  test('through the use case over the store, the reminder names the new conversation and its own row is the assistant’s', async () => {
    let n = 0;
    const w = world({
      generate: model(
        [['clew__remind', { text: 'Ring Anna om schemat', at: '2026-12-15T09:00' }]],
        'Jag påminner dig.',
        seen(),
      ),
      own: store => ownUsecases({ store, clock: () => new Date(T0), ids: () => `own-${++n}` }),
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Påminn mig tisdag kl 9 att ringa Anna om schemat' });
    const [act] = turn.thread.messages.at(-1)!.meta?.acts ?? [];
    expect(act).toMatchObject({ kind: 'reminder', text: 'Ring Anna om schemat', dueAt: '2026-12-15T08:00:00.000Z' });
    const set = w.store.audit.find(a => a.action === 'assistant.reminder.set');
    expect(set).toMatchObject({
      actor: ASSISTANT_ACTOR,
      details: { owner: 'hillevi', by: 'assistant', conversation: turn.conversationId, model: 'open-model' },
    });
    expect(JSON.stringify(set)).not.toContain('Anna');
  });
});
