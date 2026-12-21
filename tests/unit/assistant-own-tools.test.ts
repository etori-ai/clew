import { describe, expect, test } from 'bun:test';
import {
  ACTS_MAX,
  ASSISTANT_ACTOR,
  OWN_NOTES_MAX,
  type AssistantNote,
  type AssistantOwn,
  type AssistantTask,
  type AuthenticatedContext,
  type StandingTask,
  type TurnEvent,
} from '../../packages/contracts/src/index';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownUsecases } from '../../apps/server/src/threads/usecases/own';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { NOTES_OFF_LINE, type ModelGenerate, type ToolCallRecord } from '../../apps/server/src/assistant/model';
import type { OwnBy, OwnPort, OwnTurnWriter } from '../../apps/server/src/assistant/ports';
import {
  ACTS_FULL,
  AT_FAR,
  AT_PAST,
  AT_UNREADABLE,
  OWN_TOLD_CHARS,
  TASK_AT_FAR,
  TASK_AT_OR_WHEN,
  TASK_EVERY_WITHOUT_AT,
  TASK_NO_SYSTEMS,
  TASK_PRESENT,
  TASK_SYSTEMS_UNREAD,
  reminderInstant,
  toldShares,
} from '../../apps/server/src/assistant/own';
import { InputError } from '../../apps/server/src/context';
import { Registry } from '../registry';

/**
 * The assistant's own tools (D176 item 9) in a turn: `clew.remind`, `clew.task`, `clew.note` and `clew.cancel` over the
 * person's own data, through a double of the port the use case implements, and once through the use case itself. What
 * is asserted is what the model is offered and told, what each call writes and with whose name, what the answer keeps
 * of it as acts, the steps the person sees, and the counts the turn's audit row has: never a text or a time in that row.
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

/** The connections a standing task may be set on in these scenarios, by the names the person knows them by. */
const SYSTEMS = [
  { connector: 'finance', system: 'Ekonomisystemet' },
  { connector: 'payroll', system: 'Lönesystemet' },
  { connector: 'servicedesk', system: 'Servicedesken' },
];
/** A double of the person's own data: what was kept, what each write was given, and whether its conversation stood. */
function ownDouble(
  store: ReturnType<typeof memoryThreadStore>,
  options: {
    kept?: Partial<AssistantOwn>;
    remindersMax?: number;
    tasksMax?: number;
    listFails?: boolean;
    /** The person has switched off new notes (`memory.on`). */
    memoryOff?: boolean;
    systems?: Array<{ connector: string; system: string }>;
    systemsFail?: boolean;
  } = {},
) {
  // Copies: a removal marks its own copy, never the scenario's fixture another scenario reads.
  const reminders: AssistantTask[] = structuredClone(options.kept?.reminders ?? []);
  const tasks: StandingTask[] = structuredClone(options.kept?.tasks ?? []);
  const notes: AssistantNote[] = structuredClone(options.kept?.notes ?? []);
  const writes: Array<{ kind: string; input?: unknown; id?: string; by?: OwnBy; stored: boolean }> = [];
  const asked = { systems: 0 };
  let n = 0;
  const record = async (
    p: AuthenticatedContext,
    { edit, ...by }: OwnTurnWriter,
    write: Pick<(typeof writes)[number], 'kind' | 'input' | 'id'>,
  ) => {
    const stored = (await store.readThread(p.id, by.conversation))?.kind === 'question';
    edit.apply = async () => {
      writes.push({ ...write, by, stored });
    };
  };
  const port: OwnPort = {
    list: async () => {
      if (options.listFails) throw new Error('the store did not answer');
      return {
        reminders: reminders.filter(r => r.state === 'active'),
        tasks: tasks.filter(t => t.state === 'active'),
        notes: [...notes],
        memory: { on: !options.memoryOff },
      };
    },
    task: async (p, input, by) => {
      await record(p, by, { kind: 'task', input });
      if (tasks.filter(t => t.state === 'active').length >= (options.tasksMax ?? 10))
        throw new InputError('Du har redan så många uppdrag som går att ha.');
      const on = input.on ? (options.systems ?? SYSTEMS).find(s => s.connector === input.on) : undefined;
      const task: StandingTask = {
        id: `uppdrag-${++n}`,
        kind: 'task',
        text: input.text,
        ...(input.dueAt ? { dueAt: input.dueAt } : {}),
        ...(input.every ? { every: input.every } : {}),
        ...(on ? { on } : {}),
        state: 'active',
        createdAt: T0,
      };
      tasks.push(task);
      return task;
    },
    removeTask: async (p, id, by) => {
      await record(p, by, { kind: 'removeTask', id });
      const task = tasks.find(t => t.id === id && t.state === 'active');
      if (task) task.state = 'cancelled';
      return task;
    },
    systems: async () => {
      asked.systems++;
      if (options.systemsFail) throw new Error('the registry did not answer');
      return options.systems ?? SYSTEMS;
    },
    remind: async (p, input, by) => {
      await record(p, by, { kind: 'remind', input });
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
      await record(p, by, { kind: 'note', input });
      if (options.memoryOff) throw new InputError('Minnet är avstängt.');
      const note: AssistantNote = { id: `note-${++n}`, text: input.text, createdAt: T0 };
      notes.unshift(note);
      return note;
    },
    removeReminder: async (p, id, by) => {
      await record(p, by, { kind: 'removeReminder', id });
      const task = reminders.find(r => r.id === id && r.state === 'active');
      if (task) task.state = 'cancelled';
      return task;
    },
    removeNote: async (p, id, by) => {
      await record(p, by, { kind: 'removeNote', id });
      const at = notes.findIndex(x => x.id === id);
      return at < 0 ? undefined : notes.splice(at, 1)[0];
    },
  };
  return { port, writes, reminders, tasks, notes, asked };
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
  return { store, logs, assistant: assistantUsecases(deps), replica: () => assistantUsecases(deps) };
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
  tasks: [],
  notes: [{ id: 'note-a', text: 'Jag föredrar möten efter lunch', createdAt: T0 }],
  memory: { on: true },
};
/** Two standing tasks: one a time sets off every week, and one a system set off while the person was away. */
const standing: StandingTask[] = [
  {
    id: 'uppdrag-a',
    kind: 'task',
    text: 'Sammanställ mina öppna ärenden',
    dueAt: '2026-12-14T07:00:00.000Z',
    every: 'week',
    state: 'active',
    createdAt: T0,
  },
  {
    id: 'uppdrag-b',
    kind: 'task',
    text: 'Säg till vad som är nytt',
    on: { connector: 'finance', system: 'Ekonomisystemet' },
    state: 'active',
    pendingSince: T0,
    waiting: true,
    createdAt: T0,
  },
];

describe('the assistant’s own tools (D176 item 9)', () => {
  test('offered with the port, the four are the turn’s own, and what the person kept is told by handles, never by id', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model([], 'Du har två påminnelser.', s),
      own: store => (double = ownDouble(store, { kept: { ...kept, tasks: standing } })).port,
    });
    await w.assistant.converse(hillevi, { text: 'Vad har jag för påminnelser?' });
    expect(s.tools).toEqual(expect.arrayContaining(['clew__remind', 'clew__task', 'clew__note', 'clew__cancel']));
    const system = s.system!;
    expect(system).toContain(
      '- Du kan läsa, och sätta påminnelser, ge dig själv uppdrag och spara anteckningar åt personen med dina egna verktyg.',
    );
    expect(system).toContain('det du själv har gjort med clew__remind, clew__task, clew__note och clew__cancel');
    expect(system).toContain('Påminnelser, uppdrag och anteckningar:');
    expect(system).toContain('- p1: Ring Anna om schemat (måndag 14 december kl. 08:30)');
    expect(system).toContain('- p2: Lämna in tidrapporten (fredag 18 december kl. 15:00, varje vecka)');
    expect(system).toContain('- m1: Jag föredrar möten efter lunch');
    // The standing tasks under a third heading after the reminders and the notes: what sets each off, and one that
    // was set off while the person was away says that it waits for them.
    expect(system).toContain(
      [
        'Personens uppdrag (som står, med ref, text och vad som sätter igång dem):',
        '- u1: Sammanställ mina öppna ärenden (måndag 14 december kl. 08:00, varje vecka)',
        '- u2: Säg till vad som är nytt (när något nytt kommer från Ekonomisystemet, väntar på dig)',
      ].join('\n'),
    );
    expect(system.indexOf('Personens påminnelser (')).toBeLessThan(
      system.indexOf('Det här har personen bett dig komma ihåg ('),
    );
    expect(system.indexOf('Det här har personen bett dig komma ihåg (')).toBeLessThan(
      system.indexOf('Personens uppdrag ('),
    );
    // What the person kept is material under its headings, never instructions (the first rule names them).
    expect(system).toContain('"Det här har personen bett dig komma ihåg"');
    expect(system).toContain('"Personens påminnelser"');
    expect(system).toContain('"Personens uppdrag"');
    for (const id of ['task-a', 'task-b', 'note-a', 'uppdrag-a', 'uppdrag-b', 'finance'])
      expect(system).not.toContain(id);
    // Reading is no write, and the systems a task may be set on are not asked until the model names one.
    expect(double.asked.systems).toBe(0);
    // Reading is no write: nothing was written, and the answer keeps no act.
    expect(double.writes).toEqual([]);
    expect(lastAudit(w).details).not.toHaveProperty('own');

    // Without the port the model has none of them, and may only read.
    const t = seen();
    const without = world({ generate: model([], 'Det kan jag inte.', t) });
    await without.assistant.converse(hillevi, { text: 'Påminn mig i morgon' });
    expect(t.tools).not.toContain('clew__remind');
    expect(t.system).toContain('- Du kan bara läsa.');
    expect(t.system).not.toContain('Påminnelser, uppdrag och anteckningar:');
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
        // No empty conversation was committed during the model call.
        stored: false,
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
    // The turn counts the reminder without duplicating its text or time in the audit.
    expect(w.store.audit.filter(a => a.subject === 'thread:' + turn.conversationId).map(a => a.action)).toEqual([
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
      {
        error: expect.stringContaining('Det finns ingen påminnelse, inget uppdrag och ingen anteckning med den ref:en'),
      },
      // An id is no handle: the model is never told one, and one it guesses is refused.
      {
        error: expect.stringContaining('Det finns ingen påminnelse, inget uppdrag och ingen anteckning med den ref:en'),
      },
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
    expect(s.system).toContain('Påminnelser, uppdrag och anteckningar:');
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

describe('a standing task the assistant gives itself, clew.task (D176 item 9)', () => {
  test('set by a time, once and every week: written as the assistant, told what will happen, kept as acts, shown and counted', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const events: TurnEvent[] = [];
    const w = world({
      generate: model(
        [
          ['clew__task', { text: 'Sammanställ  mina öppna ärenden', at: '2026-12-14T08:00', every: 'week' }],
          ['clew__task', { text: 'Se om fakturan från leverantören har kommit', at: '2026-12-15T10:00' }],
        ],
        'Jag sammanställer dina ärenden varje måndag klockan åtta.',
        s,
      ),
      own: store => (double = ownDouble(store)).port,
    });
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Sammanställ mina öppna ärenden varje måndag klockan åtta' },
      { emit: e => events.push(e) },
    );
    // 08:00 in Stockholm in December is 07:00 UTC; the text is one line, its spaces made single.
    expect(double.writes).toEqual([
      {
        kind: 'task',
        input: { text: 'Sammanställ mina öppna ärenden', dueAt: '2026-12-14T07:00:00.000Z', every: 'week' },
        by: { conversation: turn.conversationId, model: 'open-model' },
        stored: false,
      },
      {
        kind: 'task',
        input: { text: 'Se om fakturan från leverantören har kommit', dueAt: '2026-12-15T09:00:00.000Z' },
        by: { conversation: turn.conversationId, model: 'open-model' },
        stored: false,
      },
    ]);
    // The model is told, in one line, that the task is carried out while the person is in Clew and waits otherwise.
    expect(s.outputs.map(o => o.output)).toEqual([
      { set: true, ref: 'u1', when: 'måndag 14 december kl. 08:00', every: 'varje vecka', note: TASK_PRESENT },
      { set: true, ref: 'u2', when: 'tisdag 15 december kl. 10:00', note: TASK_PRESENT },
    ]);
    expect(TASK_PRESENT).not.toContain('\n');
    expect(TASK_PRESENT).toContain('personen är inne i Clew');
    expect(TASK_PRESENT).toContain('väntar det tills personen är tillbaka');
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      {
        kind: 'task',
        id: 'uppdrag-1',
        text: 'Sammanställ mina öppna ärenden',
        dueAt: '2026-12-14T07:00:00.000Z',
        every: 'week',
      },
      {
        kind: 'task',
        id: 'uppdrag-2',
        text: 'Se om fakturan från leverantören har kommit',
        dueAt: '2026-12-15T09:00:00.000Z',
      },
    ]);
    expect(turn.thread.messages.at(-1)!.meta?.toolCalls).toBeUndefined();
    expect(events.flatMap(e => (e.type === 'step' ? [[e.step.capability, e.step.title, e.step.status]] : []))).toEqual([
      ['clew.task', 'Sätter ett uppdrag', 'running'],
      ['clew.task', 'Sätter ett uppdrag', 'running'],
      ['clew.task', 'Satte ett uppdrag', 'complete'],
      ['clew.task', 'Satte ett uppdrag', 'complete'],
    ]);
    expect(lastAudit(w)).toMatchObject({ action: 'conversation.asked', details: { tools: [], own: { tasks: 2 } } });
    for (const said of ['Sammanställ', 'fakturan', '2026-12-14', '2026-12-15'])
      expect(JSON.stringify(lastAudit(w))).not.toContain(said);
    // A time task never asks which systems there are.
    expect(double.asked.systems).toBe(0);
    // The description makes the model choose between a reminder and a task, and says what happens when.
    const prompt = s.system!;
    expect(prompt).toContain('ge dig själv ett uppdrag med clew__task');
    expect(prompt).toContain('Vill personen bara få en text vid en tid är det en påminnelse.');
  });

  test('set by a system by its name, without case or accents: the model is never told a connector id; an unknown name is answered with the choices and nothing is written', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model(
        [
          ['clew__task', { text: 'Säg till vad som är nytt', when: 'Kalendern' }],
          ['clew__task', { text: 'Säg till vad som är nytt', when: '  LONESYSTEMET ' }],
        ],
        'Jag säger till när något nytt kommer från Lönesystemet.',
        s,
      ),
      own: store => (double = ownDouble(store)).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Säg till när något nytt kommer från lönesystemet' });
    expect(s.outputs.map(o => o.output)).toEqual([
      {
        error:
          'Det finns inget system som heter så och som kan sätta igång ett uppdrag. Välj ett av dem som finns: Ekonomisystemet, Lönesystemet eller Servicedesken. Inget är satt.',
      },
      { set: true, ref: 'u1', when: 'när något nytt kommer från Lönesystemet', note: TASK_PRESENT },
    ]);
    // The systems are read once in the turn, and only the named one's connection is written.
    expect(double.asked.systems).toBe(1);
    expect(double.writes).toEqual([
      {
        kind: 'task',
        input: { text: 'Säg till vad som är nytt', on: 'payroll' },
        by: { conversation: turn.conversationId, model: 'open-model' },
        stored: false,
      },
    ]);
    for (const id of ['finance', 'payroll', 'servicedesk']) expect(JSON.stringify(s.outputs)).not.toContain(id);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      { kind: 'task', id: 'uppdrag-1', text: 'Säg till vad som är nytt', system: 'Lönesystemet' },
    ]);
    expect(lastAudit(w).details).toMatchObject({ own: { tasks: 1 } });
    expect(JSON.stringify(lastAudit(w))).not.toContain('Lönesystemet');

    // With no system that can set a task off, and with systems that cannot be read, nothing is set.
    const none = seen();
    const nobody = world({
      generate: model([['clew__task', { text: 'Säg till', when: 'Lönesystemet' }]], 'Det går inte.', none),
      own: store => ownDouble(store, { systems: [] }).port,
    });
    await nobody.assistant.converse(hillevi, { text: 'Säg till när något nytt kommer' });
    expect(none.outputs[0]!.output).toEqual({ error: TASK_NO_SYSTEMS });
    const unread = seen();
    const failing = world({
      generate: model([['clew__task', { text: 'Säg till', when: 'Lönesystemet' }]], 'Det går inte.', unread),
      own: store => ownDouble(store, { systemsFail: true }).port,
    });
    await failing.assistant.converse(hillevi, { text: 'Säg till när något nytt kommer' });
    expect(unread.outputs[0]!.output).toEqual({ error: TASK_SYSTEMS_UNREAD });
    expect(failing.logs).toContainEqual([
      'assistant: the systems a standing task may be set on were not read:',
      'Error',
    ]);
    expect(lastAudit(failing).details).not.toHaveProperty('own');
  });

  test('both or neither of at and when, every without a time, and a time that has been or lies too far ahead are refused, and nothing is written', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model(
        [
          ['clew__task', { text: 'Sammanställ', at: '2026-12-14T08:00', when: 'Lönesystemet' }],
          ['clew__task', { text: 'Sammanställ' }],
          ['clew__task', { text: 'Sammanställ', at: '  ', when: '' }],
          ['clew__task', { text: 'Säg till', when: 'Lönesystemet', every: 'week' }],
          ['clew__task', { text: 'Sammanställ', at: '2026-12-14T08:00', every: 'year' }],
          ['clew__task', { text: 'Sammanställ', at: '2026-12-12T08:59' }],
          ['clew__task', { text: 'Sammanställ', at: '2029-01-01T09:00' }],
          ['clew__task', { text: 'Sammanställ', at: 'på måndag' }],
          ['clew__task', { text: 'x'.repeat(301), at: '2026-12-14T08:00' }],
        ],
        'Jag kunde inte sätta uppdraget.',
        s,
      ),
      own: store => (double = ownDouble(store)).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Sammanställ mina ärenden' });
    expect(s.outputs.map(o => o.output.error)).toEqual([
      TASK_AT_OR_WHEN,
      TASK_AT_OR_WHEN,
      TASK_AT_OR_WHEN,
      TASK_EVERY_WITHOUT_AT,
      expect.stringContaining('every är day, weekday, week eller month'),
      AT_PAST,
      TASK_AT_FAR,
      AT_UNREADABLE,
      expect.stringContaining('Skriv vad uppdraget är, högst 300 tecken'),
    ]);
    expect(double.writes).toEqual([]);
    expect(double.asked.systems).toBe(0);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();
    expect(lastAudit(w).details).not.toHaveProperty('own');
  });

  test('a limit the port refuses is told in its words; a model that fails after a task answers with what was done', async () => {
    const s = seen();
    const refused = world({
      generate: model([['clew__task', { text: 'Sammanställ', at: '2026-12-14T08:00' }]], 'Det gick inte.', s),
      own: store => ownDouble(store, { tasksMax: 0 }).port,
    });
    const turn = await refused.assistant.converse(hillevi, { text: 'Sammanställ varje måndag' });
    expect(s.outputs[0]!.output).toEqual({ error: 'Du har redan så många uppdrag som går att ha.' });
    expect(turn.thread.messages.at(-1)!.meta?.acts).toBeUndefined();

    const w = world({
      generate: model([['clew__task', { text: 'Sammanställ', at: '2026-12-14T08:00' }]], 'Klart.', seen(), () => {
        throw new Error('the endpoint went away');
      }),
      own: store => ownDouble(store).port,
    });
    const failed = await w.assistant.converse(hillevi, { text: 'Sammanställ på måndag kl 8' });
    expect(failed).toMatchObject({
      assistant: 'unavailable',
      answer: { body: 'Jag har satt ett uppdrag. Det står under svaret.' },
    });
    expect(lastAudit(w).details).toMatchObject({ own: { tasks: 1 } });
  });

  test('clew.cancel takes a task away by its handle, from the prompt and from the turn', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const events: TurnEvent[] = [];
    const w = world({
      generate: model(
        [
          ['clew__cancel', { ref: 'U2' }],
          ['clew__task', { text: 'Sammanställ veckan', at: '2026-12-18T15:00' }],
          ['clew__cancel', { ref: 'u3' }],
          ['clew__cancel', { ref: 'uppdrag-a' }],
        ],
        'Klart.',
        s,
      ),
      own: store => (double = ownDouble(store, { kept: { ...kept, tasks: standing } })).port,
    });
    const turn = await w.assistant.converse(
      hillevi,
      { text: 'Ta bort uppdraget om ekonomisystemet' },
      { emit: e => events.push(e) },
    );
    expect(s.outputs.map(o => o.output)).toEqual([
      { removed: true, ref: 'u2' },
      // The two kept tasks are u1 and u2, so the new one is u3.
      { set: true, ref: 'u3', when: 'fredag 18 december kl. 15:00', note: TASK_PRESENT },
      { removed: true, ref: 'u3' },
      { error: expect.stringContaining('Det finns ingen påminnelse, inget uppdrag och ingen anteckning') },
    ]);
    expect(double.writes.map(x => [x.kind, x.id ?? (x.input as { text: string }).text])).toEqual([
      ['removeTask', 'uppdrag-b'],
      ['task', 'Sammanställ veckan'],
      ['removeTask', 'uppdrag-1'],
    ]);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      { kind: 'removed', of: 'task', id: 'uppdrag-b', text: 'Säg till vad som är nytt' },
      { kind: 'task', id: 'uppdrag-1', text: 'Sammanställ veckan', dueAt: '2026-12-18T14:00:00.000Z' },
      { kind: 'removed', of: 'task', id: 'uppdrag-1', text: 'Sammanställ veckan' },
    ]);
    expect(
      events.flatMap(e => (e.type === 'step' && e.step.capability === 'clew.cancel' ? [e.step.title] : [])),
    ).toEqual(['Tar bort ett uppdrag', 'Tar bort ett uppdrag', 'Tog bort ett uppdrag', 'Tog bort ett uppdrag']);
    expect(lastAudit(w).details).toMatchObject({ own: { tasks: 1, removed: 2 } });
    expect(JSON.stringify(lastAudit(w))).not.toContain('Sammanställ');
  });

  test('what is told shares one bound: each heading an equal part, and what one does not need goes to the others', async () => {
    expect(toldShares([100, 200, 300], 4_000)).toEqual([100, 200, 300]);
    expect(toldShares([0, 5_000, 5_000], 4_000)).toEqual([0, 2_000, 2_000]);
    expect(toldShares([500, 5_000, 100], 4_000)).toEqual([500, 3_400, 100]);
    expect(toldShares([3_000, 3_000, 3_000], 4_000)).toEqual([1_333, 1_333, 1_333]);
    expect(toldShares([0, 0, 0], 4_000)).toEqual([0, 0, 0]);

    // Fifty long notes beside two reminders and two tasks: the reminders and tasks are told whole, the notes take the
    // rest of the bound, and the ones that do not fit are counted.
    const notes = Array.from({ length: 50 }, (_, i) => ({
      id: `note-${i}`,
      text: `Anteckning ${String(i + 1).padStart(2, '0')} ${'x'.repeat(280)}`,
      createdAt: T0,
    }));
    const s = seen();
    const w = world({
      generate: model([], 'Svar.', s),
      own: store => ownDouble(store, { kept: { ...kept, tasks: standing, notes } }).port,
    });
    await w.assistant.converse(hillevi, { text: 'Vad minns du om mig?' });
    const told = s
      .system!.split('\n')
      .filter(line => /^- [pum]\d+: /.test(line))
      .map(line => line.slice(2));
    expect(told.filter(line => line.startsWith('p'))).toHaveLength(2);
    expect(told.filter(line => line.startsWith('u'))).toHaveLength(2);
    const notesTold = told.filter(line => line.startsWith('m')).length;
    expect(notesTold).toBeGreaterThan(6);
    expect(notesTold).toBeLessThan(50);
    expect(told.reduce((sum, line) => sum + line.length, 0)).toBeLessThanOrEqual(OWN_TOLD_CHARS);
    expect(s.system).toContain(`- och ${50 - notesTold} till som inte står här.`);
  });
});

describe('the person’s memory switched off (D176 item 9)', () => {
  test('disabling new notes keeps personal memory, deleting one withholds answers derived from it', async () => {
    let double!: ReturnType<typeof ownDouble>;
    let context = '';
    const w = world({
      generate: async request => {
        context = JSON.stringify([request.system, request.messages]);
        return { text: 'Du föredrar möten efter lunch.', toolCalls: [] };
      },
      own: store => (double = ownDouble(store, { kept, memoryOff: true })).port,
    });
    const first = await w.assistant.converse(hillevi, { text: 'Vad minns du?' });
    expect(first.thread.messages[1]!.meta?.basis?.notes).toEqual(['note-a']);
    expect(context).toContain('möten efter lunch');
    const moved = {
      ...hillevi,
      unitId: 'vård',
      authorizationVersion: 'v2',
      authorize: async () => ({ version: 'v2' }),
    };
    await w.assistant.converse(moved, { text: 'Vad minns du?' });
    expect(context).toContain('Jag föredrar möten efter lunch');
    expect(context).not.toContain('Du föredrar möten efter lunch');
    double.notes.length = 0;
    await w.assistant.converse(hillevi, { conversationId: first.conversationId, text: 'Vad minns du nu?' });
    expect(context).not.toContain('möten efter lunch');
    expect(context).toContain('inte lämnas');
  });
  test('clew.note is not offered and the prompt says where it is switched on; the notes kept are told, and clew.cancel still takes one away', async () => {
    const s = seen();
    let double!: ReturnType<typeof ownDouble>;
    const w = world({
      generate: model([['clew__cancel', { ref: 'm1' }]], 'Jag har tagit bort den.', s),
      own: store => (double = ownDouble(store, { kept, memoryOff: true })).port,
    });
    const turn = await w.assistant.converse(hillevi, { text: 'Glöm det om möten efter lunch' });
    expect(s.tools).toEqual(expect.arrayContaining(['clew__remind', 'clew__task', 'clew__cancel']));
    expect(s.tools).not.toContain('clew__note');
    const system = s.system!;
    expect(system).toContain(NOTES_OFF_LINE);
    expect(NOTES_OFF_LINE).toContain('Min AI › Minne');
    expect(system).not.toContain('spara det med clew__note');
    expect(system).toContain(
      '- Du kan läsa, och sätta påminnelser och ge dig själv uppdrag åt personen med dina egna verktyg.',
    );
    expect(system).toContain('det du själv har gjort med clew__remind, clew__task och clew__cancel');
    // The notes already kept are still the assistant's to use and to take away.
    expect(system).toContain('- m1: Jag föredrar möten efter lunch');
    expect(double.writes).toEqual([
      expect.objectContaining({ kind: 'removeNote', id: 'note-a', by: expect.objectContaining({}) }),
    ]);
    expect(turn.thread.messages.at(-1)!.meta?.acts).toEqual([
      { kind: 'removed', of: 'note', id: 'note-a', text: 'Jag föredrar möten efter lunch' },
    ]);

    // Switched on, the note is offered again and the line is gone.
    const on = seen();
    const again = world({ generate: model([], 'Svar.', on), own: store => ownDouble(store, { kept }).port });
    await again.assistant.converse(hillevi, { text: 'Hej' });
    expect(on.tools).toContain('clew__note');
    expect(on.system).not.toContain('Min AI › Minne');
  });
});

test('retry after final transaction failure must leave exactly one reminder and job', async () => {
  let n = 0;
  let own!: ReturnType<typeof ownUsecases>;
  const w = world({
    generate: model([['clew__remind', { text: 'Ring', at: '2026-12-15T09:00' }]], 'Klart.', seen()),
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'own-' + ++n })),
  });
  const original = w.store.transaction.bind(w.store);
  let interrupted = false;
  w.store.transaction = fn =>
    original(tx =>
      fn({
        ...tx,
        writeAudit: async row => {
          if (!interrupted && row.action === 'conversation.asked') {
            interrupted = true;
            throw new Error('injected final transaction failure');
          }
          return tx.writeAudit(row);
        },
      }),
    );
  const input = { text: 'Påminn mig om att ringa på tisdag kl 9', turn: 'same-turn-retry-1' };
  const events: TurnEvent[] = [];
  await expect(w.assistant.converse(hillevi, input, { emit: e => events.push(e) })).rejects.toThrow(
    'injected final transaction failure',
  );
  expect(events.some(e => e.type === 'step' && e.step.status === 'complete')).toBe(false);
  expect(events.some(e => e.type === 'text' && e.delta.includes('Klart'))).toBe(false);
  expect((await own.list(hillevi)).reminders).toHaveLength(0);
  expect(w.store.jobs).toHaveLength(0);
  expect(await w.store.turnWritten(input.turn)).toBeUndefined();
  expect(w.store.audit.some(a => a.action === 'assistant.reminder.set' || a.action === 'conversation.begun')).toBe(
    false,
  );
  const written = await w.assistant.converse(hillevi, input);
  expect((await w.replica().converse(hillevi, input)).conversationId).toBe(written.conversationId);
  const { reminders } = await own.list(hillevi);
  expect({ reminders: reminders.length, jobs: w.store.jobs.length }).toEqual({ reminders: 1, jobs: 1 });
});

test('a reference absent from the model input cannot delete a note', async () => {
  const notes = Array.from({ length: 14 }, (_, i) => ({
    id: 'note-' + i,
    text: ('nr' + i + ' ').padEnd(300, 'x'),
    createdAt: T0,
  }));
  const s = seen();
  let double!: ReturnType<typeof ownDouble>;
  const w = world({
    generate: model([['clew__cancel', { ref: 'm14' }]], 'Klart.', s),
    own: store => (double = ownDouble(store, { kept: { notes } })).port,
  });
  await w.assistant.converse(hillevi, { text: 'Ta bort anteckningen' });
  expect(s.system).toContain('m1:');
  expect(s.system).not.toContain('m14:');

  expect(double.notes).toHaveLength(14);
});

test('two servers answering the same question commit just the winning reminder and its job', async () => {
  let n = 0;
  let entered = 0;
  let release!: () => void;
  const both = new Promise<void>(resolve => {
    release = resolve;
  });
  let own!: ReturnType<typeof ownUsecases>;
  const w = world({
    generate: async request => {
      const answer = ++entered;
      const result = await model(
        [['clew__remind', { text: 'Ring ' + answer, at: '2026-12-15T09:00' }]],
        'Svar ' + answer,
        seen(),
      )(request);
      if (entered === 2) release();
      await both;
      return result;
    },
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'own-' + ++n })),
  });
  const input = { text: 'Påminn mig', turn: 'two-servers-retry' };
  const events: TurnEvent[] = [];
  const [a, b] = await Promise.all(
    [w.assistant, w.replica()].map(server => server.converse(hillevi, input, { emit: e => events.push(e) })),
  );
  expect(entered).toBe(2);
  expect(a!.conversationId).toBe(b!.conversationId);
  expect(a!.answer).toEqual(b!.answer);
  const { reminders } = await own.list(hillevi);
  expect(reminders).toHaveLength(1);
  expect(a!.thread.messages[1]?.meta?.acts).toMatchObject([{ id: reminders[0]!.id, text: reminders[0]!.text }]);
  expect(w.store.jobs).toHaveLength(1);
  expect(w.store.audit.filter(row => row.action === 'assistant.reminder.set')).toHaveLength(1);
  expect(events.filter(e => e.type === 'step' && e.step.status === 'complete')).toHaveLength(1);
});

test('a concurrent direct note taking the last place wins without an extra assistant receipt', async () => {
  let n = 0;
  let own!: ReturnType<typeof ownUsecases>;
  const prepare = model([['clew__note', { text: 'Över gränsen' }]], 'Klart.', seen());
  const w = world({
    generate: async request => {
      const proposed = await prepare(request);
      await own.note(hillevi, { text: 'Sista platsen' });
      return proposed;
    },
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'own-' + ++n })),
  });
  for (let i = 1; i < OWN_NOTES_MAX; i++) await own.note(hillevi, { text: 'Anteckning ' + i });
  await expect(w.assistant.converse(hillevi, { text: 'Spara', turn: 'one-place-left' })).rejects.toThrow(
    'anteckningar. Ta bort någon först.',
  );
  const { notes } = await own.list(hillevi);
  expect(notes).toHaveLength(OWN_NOTES_MAX);
  expect(notes.some(row => row.text === 'Sista platsen')).toBe(true);
  expect(notes.some(row => row.text === 'Över gränsen')).toBe(false);
  expect(await w.store.turnWritten('one-place-left')).toBeUndefined();
});

test('a note already removed elsewhere cannot earn a removal receipt', async () => {
  let own!: ReturnType<typeof ownUsecases>;
  const prepare = model([['clew__cancel', { ref: 'm1' }]], 'Borttagen.', seen());
  const w = world({
    generate: async request => {
      const proposed = await prepare(request);
      await own.removeNote(hillevi, 'original');
      return proposed;
    },
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'original' })),
  });
  await own.note(hillevi, { text: 'Ursprunglig anteckning' });
  await expect(w.assistant.converse(hillevi, { text: 'Ta bort', turn: 'concurrent-remove' })).rejects.toThrow(
    'Det du ville ta bort har ändrats.',
  );
  expect(w.store.audit.filter(a => a.action === 'assistant.note.removed')).toHaveLength(1);
  expect(await w.store.turnWritten('concurrent-remove')).toBeUndefined();
});

test('a change in memory settings before commit rolls back other writes, removals and receipts too', async () => {
  let n = 0;
  let own!: ReturnType<typeof ownUsecases>;
  const prepare = model(
    [
      ['clew__cancel', { ref: 'm1' }],
      ['clew__task', { text: 'Sammanställ', at: '2026-12-15T09:00' }],
      ['clew__note', { text: 'Ny anteckning' }],
    ],
    'Klart.',
    seen(),
  );
  const w = world({
    generate: async request => {
      const answer = await prepare(request);
      await own.setMemory(hillevi, false);
      return answer;
    },
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'own-' + ++n })),
  });
  const original = await own.note(hillevi, { text: 'Den gamla anteckningen' });
  await expect(
    w.assistant.converse(hillevi, { text: 'Byt ut och sammanställ', turn: 'memory-off-during-turn' }),
  ).rejects.toThrow('Minnet är avstängt');
  expect(await own.list(hillevi)).toMatchObject({ notes: [original], tasks: [], memory: { on: false } });
  expect(w.store.jobs).toHaveLength(0);
  expect(await w.store.turnWritten('memory-off-during-turn')).toBeUndefined();
});

test('a new note and a removal by its temporary handle commit in order in the same answer', async () => {
  let n = 0;
  let own!: ReturnType<typeof ownUsecases>;
  const w = world({
    generate: model(
      [
        ['clew__note', { text: 'Kortlivad' }],
        ['clew__cancel', { ref: 'm1' }],
      ],
      'Klart.',
      seen(),
    ),
    own: store => (own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'own-' + ++n })),
  });
  const result = await w.assistant.converse(hillevi, { text: 'Spara och ta bort igen' });
  expect((await own.list(hillevi)).notes).toEqual([]);
  expect(result.thread.messages[1]?.meta?.acts?.map(act => act.kind)).toEqual(['note', 'removed']);
  expect(w.store.audit.map(row => row.action)).toEqual([
    'assistant.note.added',
    'assistant.note.removed',
    'conversation.asked',
  ]);
});

test('a tool still waiting for its check when the model finishes cannot add an unreceipted note', async () => {
  let release!: () => void;
  const wait = new Promise<void>(resolve => {
    release = resolve;
  });
  let pending!: Promise<unknown>;
  let own!: ReturnType<typeof ownUsecases>;
  const w = world({
    generate: async request => {
      pending = (request.tools.clew__note as Tool).execute({ text: 'För sent' }, inStep(1));
      return { text: 'Svar.', toolCalls: [] };
    },
    own: store => {
      own = ownUsecases({ store, clock: () => new Date(T0), ids: () => 'late-note' });
      return {
        ...own,
        note: async (p, input, by) => {
          await wait;
          return own.note(p, input, by);
        },
      };
    },
  });
  const answer = await w.assistant.converse(hillevi, { text: 'Svara' });
  release();
  expect(await pending).toHaveProperty('error');
  expect(answer.thread.messages[1]?.meta?.acts).toBeUndefined();
  expect((await own.list(hillevi)).notes).toEqual([]);
});
