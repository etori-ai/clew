import { describe, expect, test } from 'bun:test';
import {
  OPEN_THING_INPUT_MAX,
  isAnswerCard,
  rowMark,
  type AuthenticatedContext,
  type Chip,
  type ConversationInput,
  type Thread,
  type TurnEvent,
  type View,
} from '../../packages/contracts/src/index';
import {
  READING_CHARS,
  READING_ROWS,
  Registry,
  SEARCH_CONNECTOR,
  actorOf,
  dateWords,
  modelReading,
  openGovernance,
  type Connector,
} from '../../packages/connectors/src/index';
import { memoryProvisionStore } from '../../apps/server/src/modules/people/adapters/memory';
import { nameManagers } from '../named-managers';
import { staffUsecases } from '../../apps/server/src/modules/people/usecases';
import { memoryPersonKeys } from '../person-keys';
import { relationUsecases } from '../../apps/server/src/modules/entities/relations';
import { assistantUnits, personKey, reportsByUnit } from '../../apps/server/src/modules/entities/domain';
import { memoryCompetenceStore } from '../../apps/server/src/modules/competence/adapters/memory';
import {
  attentionView,
  competenceConnector,
  holdingsView,
} from '../../apps/server/src/modules/competence/capabilities';
import { competenceUsecases } from '../../apps/server/src/modules/competence/usecases';
import { calendarConnector } from '../../apps/server/src/modules/calendar/connector';
import { workCapabilities } from '../../apps/server/src/modules/work/capabilities';
import { aboutSomeone, workRow } from '../../apps/server/src/modules/work/domain';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { ownConnector } from '../../apps/server/src/threads/own-connector';
import { aboutOf, assistantUsecases, type AssistantDeps, type TurnObserver } from '../../apps/server/src/assistant';
import { threadAccess, withholding } from '../../apps/server/src/threads/access';
import { TOOL_REFUSED, type ModelGenerate } from '../../apps/server/src/assistant/model';
import { assistantFunctions } from '../../apps/server/src/assistant/functions';
import { CARD_MARKS_MAX, cardRows, namedItems } from '../../apps/server/src/assistant/card';
import { fixtureConnectors } from '../fixture-connectors';
import { hold } from '../held-units';

/**
 * The assistant reads Clew's own domains as the person who asks, never more (D122). Competence and the calendar are
 * offered to the model; every call the model makes goes through the registry as the asking person (D117), marked as the
 * assistant's (`caller`), and is never the person's own direct read, so the relation `registrar` (D121) is never
 * resolved for it. A manager's read of one report's holdings is logged with the fact that the assistant made it, and the
 * turn's audit row names each read and its count, never a row. On the memory adapters, with the directory of
 * `asked-about.test.ts` cut to what these questions need and a model the test plays: what is asserted is which calls
 * were offered, allowed and refused, and what was recorded; never the prose.
 */
const T = '2026-11-12T08:00:00.000Z';
const ORG = 'poc';
type Placement = { unitId: string; role: 'manager' | 'employee' };

/**
 * Bergsåkers skola is led by Hillevi and by Cohead, and neither's employment names the other, so neither reports to the
 * other. On the school: Anna, Erik (`Erik.S`) and Maria, whose employments name both. Olle leads Fritids and reports to
 * both as well; Sven, on Fritids, reports to Olle. Karin works in Ekonomi, and Regina there holds Kompetenssökning by
 * grant and manages nobody. Who reports to whom is written on the employments (D147) by `nameManagers`.
 */
function directory() {
  const store = memoryProvisionStore(),
    s = store.state;
  const unit = (id: string, label: string, parent: string | null) => {
    s.units.set(id, { organisationId: ORG, label });
    s.groups.set('g-' + id, {
      unitIdentifiers: [],
      id: 'g-' + id,
      organisationId: ORG,
      externalId: 'unit:' + id,
      label,
      parentUnitId: parent,
      createdAt: T,
      updatedAt: T,
    });
  };
  const person = (id: string, userName: string, name: string, placements: Placement[], relations?: string[]) => {
    s.users.set(id, {
      id,
      organisationId: ORG,
      externalId: 'dev:' + id,
      userName,
      name,
      email: null,
      photos: [],
      phoneNumbers: [],
      employments: [],
      title: null,
      enabled: true,
      createdAt: T,
      updatedAt: T,
    });
    hold(s, id, placements);
    s.grants.set(id, {
      unitId: placements[0]!.unitId,
      unitLabel: s.units.get(placements[0]!.unitId)!.label,
      role: placements[0]!.role,
      capabilities: [],
      ...(relations ? { relations } : {}),
    });
  };
  const m = (unitId: string): Placement => ({ unitId, role: 'manager' });
  const e = (unitId: string): Placement => ({ unitId, role: 'employee' });
  unit('unit-skola', 'Bergsåkers skola', null);
  unit('unit-fritids', 'Fritids', 'unit-skola');
  unit('unit-ekonomi', 'Ekonomi', null);
  person('hillevi', 'hillevi', 'Hillevi Berg', [m('unit-skola')]);
  person('cohead', 'cohead', 'Cecilia Holm', [m('unit-skola')]);
  person('anna', 'anna', 'Anna Lindqvist', [e('unit-skola')]);
  person('erik', 'Erik.S', 'Erik Sandström', [e('unit-skola')]);
  person('maria', 'maria', 'Maria Källström', [e('unit-skola')]);
  person('olle', 'olle', 'Olle Ek', [m('unit-fritids')]);
  person('sven', 'sven', 'Sven Berg', [e('unit-fritids')]);
  person('karin', 'karin', 'Karin Lund', [e('unit-ekonomi')]);
  person('regina', 'regina', 'Regina Ström', [e('unit-ekonomi')], ['registrar']);
  const persona = (id: string): AuthenticatedContext => {
    const user = s.users.get(id)!,
      grant = s.grants.get(id)!;
    return {
      id,
      name: user.name,
      unitId: grant.unitId,
      unitLabel: grant.unitLabel,
      role: grant.role,
      userName: user.userName!,
      organisationId: ORG,
      principal: { id: 'person:' + id, kind: 'person' },
      capabilities: [],
      ...(grant.relations?.length ? { relationGrants: grant.relations as Array<'registrar'> } : {}),
      authorizationVersion: 'v1',
      sessionBinding: 'test',
      expiresAt: '2099-01-01T00:00:00.000Z',
      authorize: async () => ({ version: 'v1' }),
    };
  };
  const staff = staffUsecases({ store });
  const relations = relationUsecases({
    directory: staff,
    reader: async actor => persona(actor.id),
    holders: memoryPersonKeys(s).holders,
  });
  // D147: who reports to whom is said on the employments, as a directory says it.
  nameManagers(store.state);
  return { persona, staff, relations, state: s };
}

type Callable = { execute: (input: unknown, options: unknown) => Promise<unknown>; description?: string };
type Script = Array<[tool: string, input: Record<string, unknown>]>;
/**
 * A tool-using model the test plays: each turn it calls the tools named in `turn.script` in order and answers
 * `turn.text`, and it keeps what it is offered, told (the system prompt and the messages) and handed.
 */
function scripted(script: Script) {
  const turn = { script, text: 'Svar.' };
  const offered: string[][] = [];
  const handed: unknown[] = [];
  const systems: string[] = [];
  const told: Array<Parameters<ModelGenerate>[0]['messages']> = [];
  const described: Record<string, string> = {};
  const generate: ModelGenerate = async ({ system, messages, tools }) => {
    systems.push(system);
    told.push(messages);
    offered.push(Object.keys(tools));
    for (const [name, tool] of Object.entries(tools)) described[name] = (tool as Callable).description ?? '';
    const toolCalls = [];
    for (const [name, input] of turn.script) {
      const tool = tools[name] as Callable | undefined;
      // The model is offered only what it may call; a tool it is not offered it cannot call at all.
      const output = tool ? await tool.execute(input, {}) : { notOffered: name };
      handed.push(output);
      toolCalls.push({ capability: name.replace('__', '.'), input, output });
    }
    return { text: turn.text, toolCalls };
  };
  return { generate, offered, handed, systems, told, described, turn };
}

const never = () => Promise.reject(new Error('not called'));
/** Two free half hours next Monday, as the calendar's use case answers them: instants in UTC. */
const FREE = [
  { start: '2026-11-16T08:00:00.000Z', end: '2026-11-16T08:30:00.000Z' },
  { start: '2026-11-17T12:30:00.000Z', end: '2026-11-17T13:00:00.000Z' },
];

/**
 * The directory, competence and the calendar of Clew's own, and two fixture connectors of other kinds over the
 * protocol (`tests/fixture-connectors.ts`): the HR system and the economy system, as a remote connector reaches Clew.
 * With `brandskydd`, Anna's Brandskydd has run out too, Erik's is valid and Maria's runs out in January, so what needs
 * doing has four rows, Anna twice and Maria last.
 */
async function world(script: Script = [], options: { brandskydd?: boolean; work?: Thread[] } = {}) {
  const d = directory();
  const registry = new Registry({ relations: d.relations.relate, stands: d.relations.stands });
  const store = memoryCompetenceStore({
    persons: [...d.state.users.values()].map(u => ({
      id: u.id,
      organisationId: u.organisationId,
      name: u.name,
      userName: u.userName,
    })),
  });
  let n = 0;
  const competence = competenceUsecases({
    store,
    staff: async persona => ({ units: reportsByUnit(await d.staff.reach(persona)) }),
    clock: () => new Date(T),
    ids: () => 'r-' + ++n,
  });
  const hlr = await competence.seedType('operator:test', ORG, { name: 'HLR', area: 'Akut', kind: 'course' });
  const held = (personId: string, issuedOn: string, expiresOn: string) =>
    competence.seedHolding('operator:test', ORG, personId, { typeId: hlr, issuedOn, expiresOn });
  await held('anna', '2024-01-10', '2026-01-10'); // run out
  await held('erik', '2025-12-01', '2026-12-20'); // runs out within 90 days
  await held('maria', '2026-01-10', '2028-01-10'); // valid
  for (const other of ['cohead', 'sven', 'karin']) await held(other, '2024-01-10', '2026-01-10');
  // What needs doing is a requirement not met (the product owner, 2026-11-13): HLR is required of Hillevi's reports.
  const required = async (typeId: string) => {
    for (const personId of ['anna', 'erik', 'maria'])
      await competence.seedRequirement('operator:test', ORG, { typeId, personId });
  };
  await required(hlr);
  if (options.brandskydd) {
    const fire = await competence.seedType('operator:test', ORG, {
      name: 'Brandskydd',
      area: 'Säkerhet',
      kind: 'course',
    });
    await required(fire);
    await competence.seedHolding('operator:test', ORG, 'anna', {
      typeId: fire,
      issuedOn: '2023-05-02',
      expiresOn: '2025-05-02',
    });
    await competence.seedHolding('operator:test', ORG, 'erik', {
      typeId: fire,
      issuedOn: '2026-02-01',
      expiresOn: '2029-02-01',
    });
    await competence.seedHolding('operator:test', ORG, 'maria', {
      typeId: fire,
      issuedOn: '2024-01-20',
      expiresOn: '2027-01-20',
    });
  }
  const freeAsked: unknown[] = [];
  const connectors: Connector[] = [
    competenceConnector(competence, async a => d.persona(a.id)),
    calendarConnector(
      { readToday: never, weekView: never },
      {
        dayView: never,
        listRooms: never,
        freeTimes: async (_persona, input) => {
          freeAsked.push(input);
          return { slots: FREE };
        },
      },
      async id => d.persona(id),
    ),
  ];
  // The fixtures' records are seeded from the sources' clock: the invoices fall due from 13 November.
  const fixtures = fixtureConnectors({ only: ['hr', 'finance'], clock: () => new Date(T) }).connectors;
  // Att göra as a read (`clew.work`), where a scenario gives the person work items: its rows are work items by their ref.
  const work: Connector[] = options.work
    ? [
        {
          id: SEARCH_CONNECTOR,
          kind: 'core',
          source: 'Clew',
          areas: [],
          // As composition binds it: the systems the model may have, asked of the registry on every call.
          ...workCapabilities({
            list: async () => options.work!,
            clock: () => new Date(T),
            forModel: connectorId => registry.forModel(connectorId),
          }),
        } as Connector,
      ]
    : [];
  for (const c of [...connectors, ...fixtures, ...work])
    registry.register({ ...c, uses: [] }).govern(c.id, openGovernance());
  const model = scripted(script);
  const threads = memoryThreadStore();
  let ids = 0;
  const logged: unknown[][] = [];
  const deps: AssistantDeps = {
    store: threads,
    registry,
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () => ({
        id: 'open-model',
        title: 'Öppen modell',
        providerId: 'llm',
        tools: true,
        generate: model.generate,
      }),
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(T),
    ids: () => 'c-' + ++ids,
    log: (...args) => {
      logged.push(args);
    },
    // `run`, `handover` and `people` as composition binds them (AM-13): the registry as the person, with what the
    // assistant says about the call, and the people Personal lists for the asker, who are their reports (D147), by
    // Clew's key and the user name a read takes (D115).
    units: async persona => assistantUnits(await d.staff.reach(persona)),
    ...assistantFunctions({ registry, people: { reach: d.staff.reach, userNameOf: personKey } }),
  };
  const assistant = assistantUsecases(deps);
  /**
   * One question as this person, in a conversation of its own or one going on, with what stands open on the page
   * (`more`); the turn, its audit row and its message.
   */
  const ask = async (
    who: string,
    text: string,
    conversationId?: string,
    chips?: Chip[],
    more: Pick<ConversationInput, 'thing' | 'page' | 'beside'> = {},
    observer?: TurnObserver,
  ) => {
    const turn = await assistant.converse(
      d.persona(who),
      {
        text,
        ...(conversationId ? { conversationId } : {}),
        ...(chips ? { chips } : {}),
        ...more,
      },
      observer,
    );
    return {
      turn,
      audit: threads.audit.at(-1)!,
      offered: model.offered.at(-1)!,
      handed: model.handed,
      meta: turn.thread.messages.at(-1)!.meta!,
      body: turn.thread.messages.at(-1)!.body,
    };
  };
  return { d, deps, registry, competence, store, threads, ask, model, logged, freeAsked };
}

const competenceTools = (offered: string[]) => offered.filter(t => t.startsWith('competence__')).sort();
/** What the model is told of a read the registry refused: Clew's words, never the refusal's (`toolFailure`). */
const UNKNOWN = { error: TOOL_REFUSED };

describe('which of Clew’s own reads the model is offered (D122 item 3)', () => {
  test('a manager is offered their own and their reports’ holdings, what needs doing and a unit’s coverage, and free times', async () => {
    const w = await world();
    const { offered } = await w.ask('hillevi', 'Hur ser det ut?');
    expect(competenceTools(offered)).toEqual(['competence__attention', 'competence__coverage', 'competence__holdings']);
    expect(offered).toContain('calendar__freeTimes');
  });
  test('an employee is offered their own holdings and free times, nothing of a manager’s', async () => {
    const w = await world();
    const { offered } = await w.ask('anna', 'Hur ser det ut?');
    expect(competenceTools(offered)).toEqual(['competence__holdings']);
    expect(offered).toContain('calendar__freeTimes');
  });
  test('the reads about an entity and the read behind an approval stay closed, and no search across the organisation is a capability at all', async () => {
    const w = await world();
    const all = w.registry.connector('competence')!.capabilities;
    expect(all.filter(c => c.model).map(c => c.name)).toEqual([
      'competence.attention',
      'competence.holdings',
      'competence.coverage',
    ]);
    // Kompetenssökning is a page and its routes (D121), never a capability: nothing named so can be a tool for anybody,
    // and a registrar is offered what any employee is.
    expect(all.some(c => /search/i.test(c.name))).toBe(false);
    const { offered } = await w.ask('regina', 'Vem har HLR?');
    expect(competenceTools(offered)).toEqual(['competence__holdings']);
    expect(offered.some(t => /search/i.test(t))).toBe(false);
  });
  test('an administrator can keep one of Clew’s own reads from the model, as a connector’s (D122 item 4)', async () => {
    const w = await world();
    w.registry.govern('competence', {
      ...openGovernance(),
      capabilities: { 'competence.holdings': { model: false } },
    });
    w.registry.govern('calendar', { ...openGovernance(), toolsEnabled: false });
    const { offered } = await w.ask('hillevi', 'Hur ser det ut?');
    expect(competenceTools(offered)).toEqual(['competence__attention', 'competence__coverage']);
    expect(offered.some(t => t.startsWith('calendar__'))).toBe(false);
    // The read still answers the person's own pages: the switch is the model's alone.
    expect(
      await w.registry.run(actorOf(w.d.persona('hillevi')), 'competence.holdings', { person: 'anna' }),
    ).toMatchObject({ rows: [{ competence: 'HLR', status: 'expired' }] });
  });
});

describe('what needs doing is what is required (the product owner, 2026-11-13)', () => {
  test('an expired certificate nothing requires is not in what needs doing; the read tells the model to read the holdings for it', async () => {
    const w = await world([
      ['competence__attention', {}],
      ['competence__holdings', { person: 'Erik.S' }],
    ]);
    const truck = await w.competence.seedType('operator:test', ORG, {
      name: 'Truckkort',
      area: 'Fordon',
      kind: 'course',
    });
    await w.competence.seedHolding('operator:test', ORG, 'erik', {
      typeId: truck,
      issuedOn: '2020-03-01',
      expiresOn: '2025-03-01',
    });
    const { handed } = await w.ask('hillevi', 'Vems truckkort har gått ut?');
    const said = JSON.stringify(handed[0]);
    expect(said).not.toContain('Truckkort');
    expect((handed[0] as { antal: number }).antal).toBe(2);
    // The report's own holdings say it, as their page does.
    expect(JSON.stringify(handed[1])).toContain('Truckkort');
    expect(w.model.described['competence__attention']).toContain(
      'Ett intyg som inte krävs av medarbetaren finns inte här, även om det har gått ut',
    );
  });
});

describe('the assistant reads as the person who asks, never more (D122 item 5)', () => {
  test('a manager: which reports lack HLR is answered from what needs doing, then one report’s holdings, as words without ids', async () => {
    const w = await world([
      ['competence__attention', {}],
      ['competence__holdings', { person: 'anna' }],
    ]);
    const { handed, audit, turn } = await w.ask('hillevi', 'Vilka av mina medarbetare saknar giltig HLR?');
    // Her reports only (D147): not Sven (Olle's), Karin (another unit) or the co-head; each row as the view draws it,
    // in words, with the key holdings takes (the row's `subject`) and no ref (`modelReading`).
    expect(handed[0]).toEqual({
      antal: 2,
      rader: [
        {
          Namn: 'Anna Lindqvist',
          Kompetens: 'HLR',
          Status: 'utgånget',
          'Giltigt till': '10 januari 2026',
          Användarnamn: 'anna',
        },
        {
          Namn: 'Erik Sandström',
          Kompetens: 'HLR',
          Status: 'går ut snart',
          'Giltigt till': '20 december 2026',
          Användarnamn: 'Erik.S',
        },
      ],
    });
    expect(handed[1]).toEqual({
      antal: 1,
      rader: [
        {
          Kompetens: 'HLR',
          Status: 'utgånget',
          'Giltigt till': '10 januari 2026',
          Utfärdat: '10 januari 2024',
          Område: 'Akut',
        },
      ],
    });
    expect(JSON.stringify(handed)).not.toContain('holding:');
    // The turn's audit row names each read and how many rows it answered; never a row, a name or a key (D122 item 8).
    expect(audit).toMatchObject({
      action: 'conversation.asked',
      details: {
        assistant: 'model',
        tools: ['competence.attention', 'competence.holdings'],
        reads: [
          { capability: 'competence.attention', rows: 2 },
          { capability: 'competence.holdings', rows: 1 },
        ],
      },
    });
    for (const content of ['Anna', 'anna', 'Erik', 'HLR', 'Utgånget', '2026-01-10'])
      expect(JSON.stringify(audit)).not.toContain(content);
    // The read of one report's holdings is logged as a person's would be, with the fact that the assistant made it
    // (D122 item 6); what needs doing is not logged, as it is not when she opens it herself (D121, as built).
    expect(w.store.readLog().map(r => [r.readerId, r.relation, r.caller, r.kind, r.personId, r.rows])).toEqual([
      ['hillevi', 'managed', 'assistant', 'person', 'anna', 1],
    ]);
    expect(turn.assistant).toBe('model');
  });
  test('a report whose user name is not their id: the prompt and the lookup give the user name, and a read with it answers', async () => {
    const w = await world([
      ['clew__findPerson', { name: 'Erik' }],
      ['competence__holdings', { person: 'Erik.S' }],
    ]);
    // The people port is bound as the server binds it: Clew's key is Erik's id, the user name is what a read takes.
    expect((await w.deps.people!(w.d.persona('hillevi'))).find(p => p.name === 'Erik Sandström')).toEqual({
      key: 'erik',
      userName: 'Erik.S',
      name: 'Erik Sandström',
      unit: 'Bergsåkers skola',
    });
    const { handed, audit } = await w.ask('hillevi', 'Vilken kompetens har Erik?');
    expect(w.model.systems.at(-1)).toContain('"Erik" är Erik Sandström på Bergsåkers skola, användarnamn Erik.S.');
    expect(w.model.systems.at(-1)).not.toContain('användarnamn erik');
    expect(handed[0]).toMatchObject({ found: 'one', name: 'Erik Sandström', userName: 'Erik.S' });
    expect(handed[1]).toMatchObject({ antal: 1, rader: [{ Kompetens: 'HLR', Status: 'går ut snart' }] });
    expect((audit.details as { reads: unknown[] }).reads).toEqual([{ capability: 'competence.holdings', rows: 1 }]);
    expect(w.store.readLog().map(r => [r.caller, r.personId])).toEqual([['assistant', 'erik']]);
  });
  test('the person themself: their own holdings, unlogged whoever reads them; a colleague’s is refused and reaches nobody', async () => {
    const w = await world([
      ['competence__attention', {}],
      ['competence__holdings', { person: 'erik.s' }],
      ['competence__holdings', {}],
      ['competence__holdings', { person: 'ANNA' }],
    ]);
    const { handed, audit } = await w.ask('anna', 'Vilka av mina medarbetare saknar HLR?');
    expect(handed[0]).toEqual({ notOffered: 'competence__attention' });
    expect(handed[1]).toEqual(UNKNOWN);
    expect(handed[2]).toMatchObject({ antal: 1, rader: [{ Kompetens: 'HLR', Status: 'utgånget' }] });
    expect(handed[3]).toMatchObject({ antal: 1, rader: [{ Kompetens: 'HLR' }] });
    expect(audit.details).toMatchObject({
      reads: [
        { capability: 'competence.holdings', failed: true },
        { capability: 'competence.holdings', rows: 1 },
        { capability: 'competence.holdings', rows: 1 },
      ],
    });
    expect(w.store.readLog()).toEqual([]);
  });
  test('a manager is refused a co-manager, a report of one of her reports and someone on another unit', async () => {
    const w = await world([
      ['competence__holdings', { person: 'cohead' }],
      ['competence__holdings', { person: 'sven' }],
      ['competence__holdings', { person: 'karin' }],
      ['competence__holdings', { person: 'olle' }],
    ]);
    const { handed, audit } = await w.ask('hillevi', 'Vad har Cecilia, Sven, Karin och Olle för kompetenser?');
    // The prompt gives the user name of the one she manages (D115) and of nobody else, on the unit of the employment
    // that names her (D147): Fritids, not the school she leads. A key the model has from elsewhere, or guesses, is
    // resolved by the registry all the same (D117).
    expect(w.model.systems.at(-1)).toContain('"Olle" är Olle Ek på Fritids, användarnamn olle.');
    for (const other of ['cohead', 'sven', 'karin'])
      expect(w.model.systems.at(-1)).not.toContain('användarnamn ' + other);
    expect(handed.slice(0, 3)).toEqual([UNKNOWN, UNKNOWN, UNKNOWN]);
    // Olle leads Fritids and his employment names her as manager (D147): his holdings, which are none.
    expect(handed[3]).toEqual({ antal: 0, rader: [] });
    expect((audit.details as { reads: unknown[] }).reads).toEqual([
      { capability: 'competence.holdings', failed: true },
      { capability: 'competence.holdings', failed: true },
      { capability: 'competence.holdings', failed: true },
      { capability: 'competence.holdings', rows: 0 },
    ]);
    expect(w.store.readLog().map(r => [r.caller, r.personId])).toEqual([['assistant', 'olle']]);
  });
  test('a registrar asking through the assistant reads nobody but herself: the relation is resolved for her own direct read alone', async () => {
    const w = await world([
      ['competence__holdings', { person: 'anna' }],
      ['competence__holdings', { person: 'karin' }],
      ['competence__holdings', {}],
    ]);
    const { handed } = await w.ask('regina', 'Vilken kompetens har Anna och Karin?');
    expect(handed.slice(0, 2)).toEqual([UNKNOWN, UNKNOWN]);
    expect(handed[2]).toEqual({ antal: 0, rader: [] });
    expect(w.store.readLog()).toEqual([]);
    // Her own session's direct read on the search's page is a registrar's (D121), and logged as hers.
    const regina = actorOf(w.d.persona('regina'));
    expect(await w.registry.run(regina, 'competence.holdings', { person: 'anna' }, { direct: true })).toMatchObject({
      rows: [{ competence: 'HLR' }],
    });
    expect(w.store.readLog().map(r => [r.relation, r.caller])).toEqual([['registrar', 'person']]);
    // A call that says it is the assistant's is never direct, whatever else its context says.
    await expect(
      w.registry.run(regina, 'competence.holdings', { person: 'anna' }, { direct: true, caller: 'assistant' }),
    ).rejects.toThrow('Okänd förmåga.');
    expect(w.store.readLog()).toHaveLength(1);
  });
  test('the caller is carried into a read that another of Clew’s reads makes for the same turn', async () => {
    const w = await world();
    const seen: Array<string | undefined> = [];
    w.registry
      .register({
        id: 'peek',
        kind: 'core',
        source: 'Clew',
        areas: [],
        uses: ['competence.holdings'],
        capabilities: [
          {
            name: 'peek.holdings',
            kind: 'read',
            title: 'Titta',
            description: 'x',
            model: false,
            scope: {},
            input: { type: 'object', properties: { who: { type: 'string' } }, required: ['who'] } as never,
            output: { type: 'object' } as never,
            run: (_actor, input, clew) => {
              seen.push(clew.caller);
              return clew.call('competence.holdings', { person: (input as { who: string }).who });
            },
          },
        ],
      })
      .govern('peek', openGovernance());
    const hillevi = actorOf(w.d.persona('hillevi'));
    await w.registry.run(hillevi, 'peek.holdings', { who: 'anna' }, { caller: 'assistant' });
    await w.registry.run(hillevi, 'peek.holdings', { who: 'anna' });
    expect(seen).toEqual(['assistant', undefined]);
    expect(w.store.readLog().map(r => r.caller)).toEqual(['assistant', 'person']);
  });
});

describe('planning from the calendar (D122 item 3)', () => {
  test('the person’s own free times, in Swedish time and in words, never an instant in UTC; nothing booked', async () => {
    const w = await world([['calendar__freeTimes', { durationMinutes: 30, before: '2026-11-20' }]]);
    const { handed, audit } = await w.ask('hillevi', 'När kan jag ha ett möte på en halvtimme med Anna nästa vecka?');
    expect(w.freeAsked).toEqual([{ durationMinutes: 30, before: '2026-11-20' }]);
    // A read without a view keeps its own keys; its moments are written out in Swedish time (`modelReading`).
    expect(handed[0]).toEqual({
      gaps: [
        { start: 'måndag 16 november 2026 kl. 09:00', end: 'måndag 16 november 2026 kl. 09:30' },
        { start: 'tisdag 17 november 2026 kl. 13:30', end: 'tisdag 17 november 2026 kl. 14:00' },
      ],
    });
    expect(audit.details).toMatchObject({
      tools: ['calendar.freeTimes'],
      reads: [{ capability: 'calendar.freeTimes' }],
    });
  });
});

describe('what a turn leaves behind (D91, D122 item 8)', () => {
  test('a turn that reads holdings logs nothing, and its message and audit row hold no row of what was read', async () => {
    const w = await world([['competence__holdings', { person: 'anna' }]]);
    const { turn, audit } = await w.ask('hillevi', 'Vad har Anna för kompetenser?');
    expect(w.logged).toEqual([]);
    // The answer's message keeps which read and with what input (so the view can be read again as the person); the
    // rows themselves are in neither the message's meta nor the audit row.
    const meta = turn.thread.messages.at(-1)!.meta!;
    expect(meta.toolCalls).toEqual([{ capability: 'competence.holdings', input: { person: 'anna' } }]);
    for (const content of ['HLR', 'Utgånget', '2026-01-10', 'Akut']) {
      expect(JSON.stringify(meta)).not.toContain(content);
      expect(JSON.stringify(audit)).not.toContain(content);
    }
  });
  test('more rows than the model takes are cut at the bound and counted', () => {
    const rows = Array.from({ length: READING_ROWS + 7 }, () => ({
      ref: 'holding:competence:x',
      userName: 'anna',
      name: 'Anna Lindqvist',
      competence: 'HLR',
      status: 'valid',
    }));
    const read = modelReading(holdingsView, 'Mina kompetenser', { rows }) as { rader: unknown[]; utelämnade?: number };
    expect(read.rader).toHaveLength(READING_ROWS);
    expect(read.utelämnade).toBe(7);
  });
});

/** The read as the person makes it, outside the turn: what the card reads again, and the marks of the rows wanted. */
async function readAs(w: Awaited<ReturnType<typeof world>>, who: string, name: string, input: unknown = {}) {
  const output = (await w.registry.run(actorOf(w.d.persona(who)), name, input)) as { rows: Record<string, unknown>[] };
  const view = w.registry.find(name)!.capability.view as View;
  const marks = (pick: (row: Record<string, unknown>) => boolean) =>
    output.rows.filter(pick).map(r => rowMark(view, r));
  return { rows: output.rows, marks };
}

/**
 * The card under an answer is the read the answer rests on, with the input the model gave it, and of its rows those the
 * answer is about (`cardRows`): the same rule for Clew's own reads and a fixture connector's over the protocol.
 */
describe('the card under an answer is the read it rests on, and the rows it is about', () => {
  test('competence: an answer about one report and one competence draws that row, not the other rows of what needs doing', async () => {
    const w = await world([['competence__attention', {}]], { brandskydd: true });
    w.model.turn.text = 'Anna Lindqvist saknar giltigt brandskydd: det gick ut 2 maj 2025.';
    const { meta } = await w.ask('hillevi', 'Vilka av mina medarbetare saknar brandskydd?');
    const read = await readAs(w, 'hillevi', 'competence.attention');
    expect(read.rows.map(r => [r.name, r.competence])).toEqual([
      ['Anna Lindqvist', 'Brandskydd'],
      ['Anna Lindqvist', 'HLR'],
      ['Erik Sandström', 'HLR'],
      ['Maria Källström', 'Brandskydd'],
    ]);
    // The card is the read the model made, with the input it made it with.
    expect(meta.view).toMatchObject({ capability: 'competence.attention', input: {}, declared: true });
    expect(meta.viewRows).toEqual({
      count: 4,
      show: 'named',
      marks: read.marks(r => r.name === 'Anna Lindqvist' && r.competence === 'Brandskydd'),
    });
  });
  test('competence: a card never shows an excerpt that leaves out whom the sentence names', async () => {
    const w = await world([['competence__attention', {}]], { brandskydd: true });
    const read = await readAs(w, 'hillevi', 'competence.attention');
    // Maria is the fourth row: the first three, the excerpt a whole read is drawn with, would leave her out.
    w.model.turn.text = 'Maria Källströms brandskydd går ut 20 januari 2027.';
    expect((await w.ask('hillevi', 'Vems brandskydd går ut snart?')).meta.viewRows).toEqual({
      count: 4,
      show: 'named',
      marks: read.marks(r => r.name === 'Maria Källström'),
    });
    // Two people named for the same competence are both there, and nothing else of theirs.
    w.model.turn.text = 'Anna Lindqvist och Erik Sandström saknar giltig HLR.';
    expect((await w.ask('hillevi', 'Vem saknar HLR?')).meta.viewRows).toEqual({
      count: 4,
      show: 'named',
      marks: read.marks(r => r.competence === 'HLR'),
    });
    // An answer that names more rows than a card keeps is its button alone, never a cut list of them.
    const many = Array.from({ length: CARD_MARKS_MAX + 1 }, (_, i) => ({ name: `Person ${i}`, competence: 'HLR' }));
    expect(cardRows(attentionView, {}, { rows: many }, 'Alla saknar HLR.')).toEqual({
      count: CARD_MARKS_MAX + 1,
      show: 'none',
    });
  });
  test('an answer that says how many rows the read answered is about the whole read, though it names one of them', () => {
    const rows = Array.from({ length: 9 }, (_, i) => ({
      name: `Person ${i}`,
      competence: i === 0 ? 'Heta arbeten' : 'HLR',
    }));
    // The count in words or digits: the names it also mentions are examples, and the card draws the read's first few.
    expect(cardRows(attentionView, {}, { rows }, 'Nio saknar något, bland annat Heta arbeten.')).toEqual({
      count: 9,
      show: 'all',
    });
    // Without the count, the row it names is the card.
    expect(cardRows(attentionView, {}, { rows }, 'En saknar Heta arbeten.')).toMatchObject({ count: 9, show: 'named' });
  });
  test('competence: an answer that names none of the rows of a read it did not narrow draws no rows, only the way to the whole read', async () => {
    const w = await world([['competence__attention', {}]], { brandskydd: true });
    w.model.turn.text = 'Ingen av dina medarbetare saknar truckkort.';
    const { meta } = await w.ask('hillevi', 'Vem saknar truckkort?');
    expect(meta.view).toMatchObject({ capability: 'competence.attention', input: {} });
    expect(meta.viewRows).toEqual({ count: 4, show: 'none' });
    // A later turn that points at the view, as a model told a read is shown says, carries the whole read as its card.
    w.model.turn.text = 'Uppgifterna finns i vyn.';
    expect((await w.ask('hillevi', 'Och vad behöver göras?')).meta.viewRows).toEqual({ count: 4, show: 'all' });
  });
  test('a read the person pointed at with a chip is the card with its first rows, whatever the answer names, and is read for the card when the model read nothing', async () => {
    const chip = { ref: 'capability:competence.attention', kind: 'capability' as const, label: 'Att bevaka' };
    // The answer names none of the rows: asked without the chip the card draws none (the case above).
    const w = await world([['competence__attention', {}]], { brandskydd: true });
    w.model.turn.text = 'Ingen av dina medarbetare saknar truckkort.';
    const read = await w.ask('hillevi', 'Vem saknar truckkort?', undefined, [chip]);
    expect(read.meta.view).toMatchObject({ capability: 'competence.attention', input: {} });
    expect(read.meta.viewRows).toEqual({ count: 4, show: 'all' });
    // The model answers from what was said before and reads nothing: the pointed read is made for the card.
    const quiet = await world([], { brandskydd: true });
    quiet.model.turn.text = 'Som jag sa: ingen saknar truckkort.';
    const unread = await quiet.ask('hillevi', 'Och truckkort?', undefined, [chip]);
    expect(unread.meta.view).toMatchObject({ capability: 'competence.attention', input: {}, declared: true });
    expect(unread.meta.viewRows).toEqual({ count: 4, show: 'all' });
    expect(unread.audit.details).toMatchObject({ view: 'competence.attention' });
    // An answer that names some of the rows keeps the card on those rows, chip or not.
    const some = await world([['competence__attention', {}]], { brandskydd: true });
    some.model.turn.text = 'Maria Källströms brandskydd går ut 20 januari 2027.';
    expect((await some.ask('hillevi', 'Vad går ut?', undefined, [chip])).meta.viewRows).toMatchObject({
      show: 'named',
    });
    // Without the chip, an answer that reads nothing has no card.
    const plain = await world([], { brandskydd: true });
    plain.model.turn.text = 'Som jag sa: ingen saknar truckkort.';
    expect((await plain.ask('hillevi', 'Och truckkort?')).meta.view).toBeUndefined();
  });
  test('two rows named by title are both drawn, whatever space the source wrote an amount with and whatever else the answer repeats of one', () => {
    const view = {
      kind: 'list' as const,
      title: 'label',
      fields: [
        { key: 'label', label: 'Ärende' },
        { key: 'fact', label: 'Uppgift' },
      ],
    };
    const rows = [
      { ref: 'a', label: 'Delegering läkemedel gick ut 8 oktober', fact: 'Intyget gäller inte längre.' },
      { ref: 'b', label: 'Attestera 3 fakturor, 37\u00a0050 kr', fact: '2 matchar en beställning.' },
      { ref: 'c', label: 'Boka ett omtankesamtal', fact: '' },
      { ref: 'd', label: 'Uppföljningssamtal efter tre månader', fact: '' },
      { ref: 'e', label: 'Sjukanmälan att registrera', fact: '' },
    ];
    const answer =
      'Två är försenade:\n- **Delegering läkemedel gick ut 8 oktober**: intyget gäller inte längre.\n- **Attestera 3 fakturor, 37 050 kr**';
    const drawn = cardRows(view as never, {}, { rows }, answer);
    expect(drawn).toMatchObject({ count: 5, show: 'named' });
    expect((drawn as { marks: string[] }).marks).toHaveLength(2);
  });
  test('the work items among the rows an answer names are kept by their ids, whatever the card draws of the read', () => {
    const view = {
      kind: 'list' as const,
      title: 'label',
      ref: 'ref',
      fields: [
        { key: 'label', label: 'Ärende' },
        { key: 'fact', label: 'Uppgift' },
      ],
    };
    const rows = [
      {
        ref: 'thread:t-delegering',
        label: 'Delegering läkemedel gick ut 8 oktober',
        fact: 'Intyget gäller inte längre.',
      },
      { ref: 'thread:t-fakturor', label: 'Attestera 3 fakturor, 37\u00a0050 kr', fact: '2 matchar en beställning.' },
      { ref: 'thread:t-omtanke', label: 'Boka ett omtankesamtal', fact: '' },
      // A row that is not a work item: its ref is the source's own, and no id is kept of it.
      { ref: 'inv-7', label: 'Faktura från Energibolaget', fact: '' },
    ];
    const late =
      'Det finns 2 försenade ärenden:\n- **Delegering läkemedel gick ut 8 oktober**\n- **Attestera 3 fakturor, 37 050 kr**';
    expect(namedItems(view as never, { rows }, late)).toEqual(['t-delegering', 't-fakturor']);
    // An answer that says how many rows the read answered draws the read as a whole; the items it names are still kept.
    const whole = 'Du har 4 ärenden. Störst är **Attestera 3 fakturor, 37 050 kr** och **Faktura från Energibolaget**.';
    expect(cardRows(view as never, {}, { rows }, whole)).toEqual({ count: 4, show: 'all' });
    expect(namedItems(view as never, { rows }, whole)).toEqual(['t-fakturor']);
    // None named, a view without a ref, and a read that is not rows: nothing kept.
    expect(namedItems(view as never, { rows }, 'Inget är försenat.')).toEqual([]);
    expect(namedItems({ ...view, ref: undefined } as never, { rows }, late)).toEqual([]);
    expect(namedItems({ kind: 'detail', fields: [] } as never, { rows }, late)).toEqual([]);
    // More than a menu holds: the first of them, in the read's order.
    const many = Array.from({ length: 12 }, (_, i) => ({
      ref: `thread:t${i}`,
      label: `Ärende nummer ${i + 100}`,
      fact: '',
    }));
    const all = many.map(r => r.label).join(', ');
    expect(namedItems(view as never, { rows: many }, all)).toEqual(many.slice(0, 8).map(r => r.ref.slice(7)));
  });
  test('competence: a read the model narrowed with its input is the card, with that input', async () => {
    const w = await world([['competence__holdings', { person: 'anna' }]], { brandskydd: true });
    w.model.turn.text = 'Två av hennes kompetenser har gått ut.';
    const { meta } = await w.ask('hillevi', 'Hur ser Annas kompetenser ut?');
    expect(meta.view).toMatchObject({ capability: 'competence.holdings', input: { person: 'anna' }, declared: true });
    expect(meta.viewRows).toEqual({ count: 2, show: 'all' });
  });
  test('the economy system: an answer about one invoice draws that invoice, by the ref the view declares', async () => {
    const w = await world([['finance__invoices', {}]]);
    w.model.turn.text = 'Fakturan från Energibolaget på 18 650 kr har ingen beställning.';
    const { meta } = await w.ask('hillevi', 'Vilken faktura saknar beställning?');
    const read = await readAs(w, 'hillevi', 'finance.invoices');
    const marks = read.marks(r => r.supplier === 'Energibolaget');
    expect(marks).toHaveLength(1);
    expect(meta.view).toMatchObject({ capability: 'finance.invoices', input: {}, source: 'Ekonomisystemet' });
    expect(meta.viewRows).toEqual({ count: 3, show: 'named', marks });
    // Two invoices of one supplier are both named by it.
    w.model.turn.text = 'Skolgrossisten har två fakturor som förfaller i morgon.';
    const again = await w.ask('hillevi', 'Vilka förfaller i morgon?');
    expect(again.meta.viewRows).toMatchObject({
      show: 'named',
      marks: read.marks(r => r.supplier === 'Skolgrossisten'),
    });
    // A count of the whole read names no row but speaks of all of them: the card is the read.
    w.model.turn.text = 'Tre fakturor väntar på din attest.';
    expect((await w.ask('hillevi', 'Hur många fakturor?')).meta.viewRows).toEqual({ count: 3, show: 'all' });
    // A sentence about none of them and not about the whole read: no rows, only the way to the read.
    w.model.turn.text = 'Ingen faktura är från Städbolaget.';
    expect((await w.ask('hillevi', 'Har Städbolaget skickat något?')).meta.viewRows).toEqual({
      count: 3,
      show: 'none',
    });
  });
  test('the HR system: an answer about one step of the routine draws that step; a view the model reads only a summary of is the card as it is', async () => {
    const w = await world([['hr__rehabRoutine', {}]]);
    w.model.turn.text = 'Efter den tredje korta sjukfrånvaron: Boka ett omtankesamtal inom två veckor.';
    const { meta } = await w.ask('hillevi', 'Vad gör jag vid upprepad korttidsfrånvaro?');
    const read = await readAs(w, 'hillevi', 'hr.rehabRoutine');
    expect(meta.view).toMatchObject({ capability: 'hr.rehabRoutine', source: 'Personalsystemet' });
    expect(meta.viewRows).toEqual({
      count: read.rows.length,
      show: 'named',
      marks: read.marks(r => r.title === 'Boka ett omtankesamtal'),
    });
    // Absence per person is read as a summary (D38): the model names nobody, and the card is the whole view.
    w.model.turn.script = [['hr__absenceOverview', {}]];
    w.model.turn.text = 'Uppgifterna finns i vyn.';
    const summary = await w.ask('hillevi', 'Hur ser frånvaron ut per person?');
    expect(summary.meta.view).toMatchObject({ capability: 'hr.absenceOverview' });
    expect(summary.meta.viewRows).toMatchObject({ show: 'all' });
  });
});

/**
 * Where an answer comes from and when are facts the server knows: the turn's reads, by the registry's names for their
 * systems, and the message's time. The model is not asked to write them, and what it writes of them anyway is cut.
 */
describe('the work items an answer names among the rows it draws', () => {
  /** A work item with only what Att göra's read takes of it. */
  const workItem = (id: string, title: string): Thread =>
    ({
      id,
      kind: 'pushed',
      topic: id,
      title,
      state: 'open',
      connector: 'finance',
      area: 'ekonomi',
      summary: '',
      items: [],
      actions: [],
      waitingOn: null,
      deadline: null,
      snoozedUntil: null,
      trigger: { reason: 'Kom', source: 'Ekonomisystemet', at: T },
      messages: [],
      proposals: [],
      createdAt: T,
      updatedAt: T,
    }) as unknown as Thread;
  const items = [
    workItem('t-delegering', 'Delegering läkemedel gick ut 8 oktober'),
    workItem('t-fakturor', 'Attestera 3 fakturor, 37 050 kr'),
    workItem('t-omtanke', 'Boka ett omtankesamtal med en medarbetare'),
    workItem('t-sjuk', 'Sjukanmälan att registrera'),
  ];
  test('are kept with the answer by their ids, so the pane beside the conversation can lead to each; the audit row holds none', async () => {
    const w = await world([['clew__work', {}]], { work: items });
    w.model.turn.text =
      'Två ärenden är försenade:\n- **Delegering läkemedel gick ut 8 oktober**\n- **Attestera 3 fakturor, 37 050 kr**';
    const { meta, audit } = await w.ask('hillevi', 'Vilka är försenade?');
    expect(meta.view).toMatchObject({ capability: 'clew.work', declared: true });
    expect(meta.viewRows).toMatchObject({ count: 4, show: 'named' });
    expect(meta.viewItems).toEqual(['t-delegering', 't-fakturor']);
    // The transcript draws the list, not a card per item.
    expect(meta.cards).toBeUndefined();
    // What the turn leaves in the audit row is which read it made, never which rows or items (D91).
    expect(audit.details).toMatchObject({ view: 'clew.work' });
    expect(JSON.stringify(audit)).not.toContain('t-delegering');
  });
  test('the model sees the titles of copied answers in Att göra while the person can read their summaries', async () => {
    const work = [
      {
        ...workItem('manual', 'Följ upp bokningen'),
        connector: 'clew',
        topic: 'answer:m1',
        summary: 'Boka efter lunch.',
      },
      {
        ...workItem('task', 'Kontrollera planen'),
        connector: 'assistant',
        topic: 'assistant:task:1',
        summary: 'Mötet är inställt.',
      },
      { ...workItem('invoice', 'Attestera fakturor'), summary: 'Tre fakturor väntar.' },
    ];
    const w = await world([['clew__work', {}]], { work });
    const own = ownConnector();
    w.registry.register(own).govern(own.id, openGovernance());
    await w.ask('hillevi', 'Vad har jag att göra?');
    const shown = JSON.stringify(w.model.handed[0]);
    expect(shown).toContain('Följ upp bokningen');
    expect(shown).toContain('Kontrollera planen');
    expect(shown).toContain('Tre fakturor väntar.');
    expect(shown).not.toContain('Boka efter lunch.');
    expect(shown).not.toContain('Mötet är inställt.');
    const person = await w.registry.run(actorOf(w.d.persona('hillevi')), 'clew.work', {});
    expect(JSON.stringify(person)).toContain('Boka efter lunch.');
    expect(JSON.stringify(person)).toContain('Mötet är inställt.');
  });

  test('an answer written from the list is about whom the listed items name, since Clew holds each of them (D150)', async () => {
    // An item about Anna, as its source said it: the list hands the model its title, its state and its last day.
    const rehab = {
      ...workItem('t-rehab', 'Rehabplan att följa upp'),
      connector: 'hr',
      subjects: [{ entity: 'person', key: 'anna' }],
      trigger: { reason: 'Kom', source: 'Personalsystemet', at: T },
    } as Thread;
    const w = await world([['clew__work', {}]], { work: [...items, rehab] });
    // The store holds the item the list answers, as it does in the product.
    await w.threads.transaction(tx =>
      tx.insertThread({
        id: 't-rehab',
        personId: 'hillevi',
        sourceAuthorization: 'v1',
        kind: 'pushed',
        topic: 't-rehab',
        title: 'Rehabplan att följa upp',
        state: 'open',
        week: null,
        connector: 'hr',
        area: 'personal',
        summary: 'En plan ska följas upp.',
        items: [],
        subjects: [{ entity: 'person', key: 'anna' }],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Kom', source: 'Personalsystemet', at: T },
        createdAt: T,
        updatedAt: T,
      }),
    );
    w.model.turn.text = 'Du har fem ärenden, bland annat **Rehabplan att följa upp**.';
    const { meta, turn } = await w.ask('hillevi', 'Vad har jag att göra?');
    expect(JSON.stringify(w.model.handed)).toContain('Rehabplan att följa upp');
    expect(meta.access!.about).toEqual([{ entity: 'person', id: 'anna', admits: ['managed'] }]);
    w.d.state.users.set('anna', {
      ...w.d.state.users.get('anna')!,
      employments: [{ unitId: 'unit-skola', managerId: 'cohead' }],
    });
    const after = await threadAccess(w.threads, w.registry).read(w.d.persona('hillevi'), turn.thread.id);
    expect(after!.messages.at(-1)).toMatchObject({ body: '', meta: { withheld: 'about' } });
  });
  test('an answer that names none of them keeps none', async () => {
    const w = await world([['clew__work', {}]], { work: items });
    w.model.turn.text = 'Inget av dina ärenden är försenat.';
    expect((await w.ask('hillevi', 'Vilka är försenade?')).meta.viewItems).toBeUndefined();
  });
  test('the model is handed none of the items of a system closed to the assistant, only how many there are, and an answer from the list is withheld once its system is closed (D122 item 4)', async () => {
    const rehab = {
      ...workItem('t-rehab', 'Rehabplan för Anna Lindqvist'),
      connector: 'hr',
      trigger: { reason: 'Kom', source: 'Personalsystemet', at: T },
    } as Thread;
    const w = await world([['clew__work', {}]], { work: [...items, rehab] });
    w.registry.govern('hr', { ...openGovernance(), toolsEnabled: false });
    const first = await w.ask('hillevi', 'Vad har jag att göra?');
    expect(w.model.handed[0]).toMatchObject({ total: 4, withheld: 1 });
    expect(JSON.stringify(w.model.handed)).not.toContain('Rehabplan');
    expect(JSON.stringify(first.meta)).not.toContain('t-rehab');
    // The answer was written from the economy system's items.
    expect(first.meta.basis).toEqual({ connectors: ['finance'] });
    // The person's own read of Att göra lists all five.
    expect((await w.registry.run<{ total: number }>(actorOf(w.d.persona('hillevi')), 'clew.work', {})).total).toBe(5);
    w.registry.govern('finance', { ...openGovernance(), toolsEnabled: false });
    w.model.turn.script = [];
    await w.ask('hillevi', 'Och sedan?', first.turn.conversationId);
    const heard = JSON.stringify(w.model.told.at(-1));
    expect(heard).toContain('Ett tidigare svar som inte lämnas till dig');
    expect(heard).not.toContain('Svar.');
  });
});

describe('the source of an answer is the turn’s, never the model’s prose', () => {
  test('the prompt asks for no source or time, and each tool says its system by the registry’s name', async () => {
    const w = await world([['competence__attention', {}]]);
    await w.ask('hillevi', 'Vad behöver göras?');
    const system = w.model.systems.at(-1)!;
    expect(system).not.toContain('Nämn källan och tidpunkten');
    expect(system).not.toMatch(/Personalsystemet \d\d:\d\d/);
    expect(system).toContain('Skriv inte källan eller klockslaget i svaret');
    expect(w.model.described['competence__attention']).toEndWith('Källa: Kompetens.');
    expect(w.model.described['finance__invoices']).toEndWith('Källa: Ekonomisystemet.');
    expect(w.model.described['hr__rehabRoutine']).toEndWith('Källa: Personalsystemet.');
  });
  test('the turn names the systems it read and that answered, and a suffix the model wrote anyway is cut', async () => {
    const w = await world([
      ['competence__attention', {}],
      ['finance__invoices', {}],
    ]);
    w.model.turn.text = 'Anna Lindqvist saknar HLR och tre fakturor väntar. Personalsystemet 13:59.';
    const { meta, body, audit } = await w.ask('hillevi', 'Vad behöver jag göra i dag?');
    expect(body).toBe('Anna Lindqvist saknar HLR och tre fakturor väntar.');
    expect(meta.source).toBe('Kompetens, Ekonomisystemet');
    expect(meta.reads).toEqual([
      { capability: 'competence.attention', rows: 2 },
      { capability: 'finance.invoices', rows: 3 },
    ]);
    expect(audit.details).toMatchObject({ reads: meta.reads });
  });
  test('a turn that read nothing, or only what it was refused, names no system: the answer is the assistant’s', async () => {
    const w = await world([['competence__holdings', { person: 'erik.s' }]]);
    w.model.turn.text = 'Det kan jag inte se.';
    const refused = await w.ask('anna', 'Vad har Erik för kompetenser?');
    expect(refused.meta.source).toBe('Assistenten');
    expect(refused.meta.view).toBeUndefined();
    expect(refused.meta.reads).toEqual([{ capability: 'competence.holdings', failed: true }]);
    w.model.turn.script = [];
    w.model.turn.text = 'Hej! Vad kan jag hjälpa dig med?';
    const none = await w.ask('anna', 'Hej');
    expect(none.meta.source).toBe('Assistenten');
    expect(none.meta.reads).toBeUndefined();
  });
});

/**
 * Between turns the model keeps the conversation's text and which reads were made, never what they answered: a question
 * about facts reads again, and one that is not about facts is answered without a read.
 */
describe('what the model keeps between turns', () => {
  test('the next turn is told what was read and when, not what it held, and is asked to read again', async () => {
    const w = await world([['competence__holdings', {}]]);
    const first = await w.ask('anna', 'Hur ser mina kompetenser ut?');
    expect(w.model.handed[0]).toMatchObject({ rader: [{ Kompetens: 'HLR', 'Giltigt till': '10 januari 2026' }] });
    w.model.turn.script = [['competence__holdings', {}]];
    w.model.turn.text = 'Ditt HLR gick ut 10 januari 2026.';
    const second = await w.ask('anna', 'När gick det ut?', first.turn.conversationId);
    // The model is told the two questions and the first answer's text, nothing it read.
    const told = w.model.told.at(-1)!;
    expect(told).toEqual([
      { role: 'user', content: 'Hur ser mina kompetenser ut?' },
      { role: 'assistant', content: 'Svar.' },
      { role: 'user', content: 'När gick det ut?' },
    ]);
    // The prompt says what the earlier answer read and that a question about facts is read again.
    const system = w.model.systems.at(-1)!;
    expect(system).toContain('Lästes för tidigare svar i samtalet');
    expect(system).toContain('Svaret kl. 09:00: Mina kompetenser (1 rad).');
    expect(system).toContain('läser du med verktygen i den här frågan');
    for (const content of ['10 januari 2026', 'utgånget', 'Akut']) {
      expect(system).not.toContain(content);
      expect(JSON.stringify(told)).not.toContain(content);
    }
    // And this turn read again, so its card is today's read.
    expect(second.meta.reads).toEqual([{ capability: 'competence.holdings', rows: 1 }]);
    expect(second.meta.view).toMatchObject({ capability: 'competence.holdings' });
  });
  test('a follow-up that is not about facts is answered without a read', async () => {
    const w = await world([['competence__holdings', {}]]);
    const first = await w.ask('hillevi', 'Hur ser mina kompetenser ut?');
    w.model.turn.script = [];
    w.model.turn.text = 'Det betyder att ett av dina intyg snart behöver förnyas.';
    const second = await w.ask('hillevi', 'Förklara det enklare', first.turn.conversationId);
    expect(second.body).toBe('Det betyder att ett av dina intyg snart behöver förnyas.');
    expect(second.meta).toMatchObject({ assistant: 'model', source: 'Assistenten' });
    expect(second.meta.view).toBeUndefined();
    expect(second.meta.reads).toBeUndefined();
  });
});

/**
 * One projection for every read (`modelReading`), derived from its declaration: labels as keys, words for statuses,
 * dates written out, no refs, ids or links, bounded. A remote connector gets it by declaring a view.
 */
describe('what the model reads of a read, for every connector', () => {
  test('a fixture’s table: the labels, the amounts with their unit, the dates in words, no ref', async () => {
    const w = await world([['finance__invoices', {}]]);
    await w.ask('hillevi', 'Vilka fakturor väntar?');
    expect(w.model.handed[0]).toEqual({
      antal: 3,
      rader: [
        {
          Leverantör: 'Skolgrossisten',
          Belopp: '11\u00a0200 kr',
          Förfaller: '13 november 2026',
          Beställning: '2026-0412',
          Konto: 'Läromedel',
        },
        {
          Leverantör: 'Skolgrossisten',
          Belopp: '7\u00a0200 kr',
          Förfaller: '13 november 2026',
          Beställning: '2026-0412',
          Konto: 'Läromedel',
        },
        { Leverantör: 'Energibolaget', Belopp: '18\u00a0650 kr', Förfaller: '20 november 2026', Konto: 'Lokaler' },
      ],
    });
    expect(JSON.stringify(w.model.handed)).not.toContain('finance:inv');
  });
  test('a fixture’s list with facts about the list, and a detail: labels and words, and the list’s own facts', async () => {
    const w = await world([
      ['hr__rehabRoutine', {}],
      ['finance__budget', {}],
    ]);
    await w.ask('hillevi', 'Vad säger rehabrutinen, och hur går budgeten?');
    const [routine, budget] = w.model.handed as [Record<string, unknown>, Record<string, unknown>];
    expect(routine).toMatchObject({
      name: 'Rehabiliteringsrutinen',
      owner: 'HR-avdelningen',
      reviewedAt: '2 mars 2026',
      antal: 7,
    });
    expect((routine.rader as Record<string, string>[])[0]).toEqual({
      Steg: 'Kontakta medarbetaren',
      När: 'Dag 1',
      Del: 'Kort sjukfrånvaro',
      'Vad du gör': expect.stringContaining('Fråga aldrig om diagnos.'),
    });
    expect(JSON.stringify(routine)).not.toContain('hr:rehab-step');
    expect(Object.keys(budget)).toEqual(['Namn', 'Avvikelse i procent', 'Prognos', 'Budget', 'Orsak']);
  });
  test('dates are never ambiguous: a day with its year, a moment with its weekday and time in Swedish time', () => {
    expect(dateWords('2027-11-27')).toBe('27 november 2027');
    expect(dateWords('2026-11-16T08:00:00.000Z')).toBe('måndag 16 november 2026 kl. 09:00');
    expect(dateWords('2026-07-01T08:00:00+02:00')).toBe('onsdag 1 juli 2026 kl. 08:00');
    // The local date and clock cross midnight together.
    expect(dateWords('2026-03-28T23:30:00Z')).toBe('söndag 29 mars 2026 kl. 00:30');
    // A day sent as the midnight of UTC is the day.
    expect(dateWords('2026-03-12T00:00:00Z')).toBe('12 mars 2026');
    expect(dateWords('27 november')).toBeUndefined();
  });
  test('a holding that decides is told from one that does not by its status word, as the page shows it', () => {
    const read = modelReading(holdingsView, 'Mina kompetenser', {
      rows: [
        {
          ref: 'holding:competence:a',
          userName: 'hillevi',
          name: 'Hillevi Berg',
          competence: 'HLR',
          status: 'valid',
          issuedOn: '2025-11-27',
          expiresOn: '2027-11-27',
        },
        {
          ref: 'holding:competence:b',
          userName: 'hillevi',
          name: 'Hillevi Berg',
          competence: 'HLR',
          status: 'awaiting-approval',
          issuedOn: '2026-11-01',
          expiresOn: '2028-11-01',
        },
      ],
    }) as { rader: Record<string, string>[] };
    expect(read.rader.map(r => [r.Kompetens, r.Status, r['Giltigt till']])).toEqual([
      ['HLR', 'giltigt', '27 november 2027'],
      ['HLR', 'väntar på godkännande', '1 november 2028'],
    ]);
  });
  test('the reading is bounded in characters too, and says how many rows were left out', () => {
    const rows = Array.from({ length: 80 }, (_, i) => ({
      name: 'Anna Lindqvist',
      userName: 'anna',
      competence: `Kompetens ${i} ` + 'x'.repeat(300),
      status: 'expired',
    }));
    const read = modelReading(attentionView, 'Kompetenser att åtgärda', { rows }) as {
      antal: number;
      rader: unknown[];
      utelämnade: number;
    };
    expect(JSON.stringify(read).length).toBeLessThanOrEqual(READING_CHARS);
    expect(read.antal).toBe(80);
    expect(read.rader.length + read.utelämnade).toBe(80);
    expect(read.utelämnade).toBeGreaterThan(0);
  });
});

/**
 * What stands open on a unit's page or a record's (D136 items 5 and 6), resolved on the server as the asker on every
 * turn: a unit they manage or follow up by its name and id, any other unit as nothing; a record read for the model as
 * the assistant's read for the asker, handed as the model would have been handed it had it called the read; a read it
 * may not make, or one that is refused, told as one it cannot read. Never the input the page drew a record with.
 */
describe('what stands open on a unit’s or a record’s page (D136)', () => {
  const OPEN = 'Öppet bredvid samtalet just nu';
  const unit = (id: string) => ({ thing: { kind: 'unit' as const, id } });
  const record = (capability: string, input: Record<string, unknown>) => ({
    thing: { kind: 'record' as const, capability, input },
  });
  const named = (w: Awaited<ReturnType<typeof world>>, capability: string) => {
    const found = w.registry.find(capability)!;
    return { title: found.capability.title, source: found.connector.source };
  };
  const ANNAS_HLR = {
    antal: 1,
    rader: [
      {
        Kompetens: 'HLR',
        Status: 'utgånget',
        'Giltigt till': '10 januari 2026',
        Utfärdat: '10 januari 2024',
        Område: 'Akut',
      },
    ],
  };

  test('a unit the asker manages or follows up below is told by its name and id; any other unit is told as nothing', async () => {
    const w = await world();
    const { audit } = await w.ask('hillevi', 'Hur ser täckningen ut?', undefined, undefined, unit('unit-skola'));
    expect(w.model.systems.at(-1)).toContain(
      `${OPEN} (skriver personen "sidan", "personen", "medarbetaren", "enheten"`,
    );
    expect(w.model.systems.at(-1)).toContain(
      '\n- Sidan om enheten Bergsåkers skola, enhetens id unit-skola, som personen är chef för eller följer upp. Ett verktyg som tar en enhet läser den med id:t unit-skola.',
    );
    expect(audit.details).toMatchObject({ thing: 'unit' });
    expect(JSON.stringify(audit)).not.toContain('unit-skola');
    await w.ask('hillevi', 'Hur ser täckningen ut?', undefined, undefined, unit('unit-fritids'));
    expect(w.model.systems.at(-1)).toContain('\n- Sidan om enheten Fritids, enhetens id unit-fritids, som personen');
    // A unit elsewhere, an id of nothing, and the unit an employee is only on.
    for (const [who, id] of [
      ['hillevi', 'unit-ekonomi'],
      ['hillevi', 'nothing'],
      ['anna', 'unit-skola'],
    ] as const) {
      await w.ask(who, 'Hur ser det ut?', undefined, undefined, unit(id));
      expect(w.model.systems.at(-1)).not.toContain(OPEN);
      expect(w.model.systems.at(-1)).not.toContain(id);
    }
  });

  test('a record whose read the assistant may make is read as the asker, for the assistant, and handed as a tool call would have been, on every turn', async () => {
    const w = await world();
    const { title, source } = named(w, 'competence.holdings');
    const chip = { ref: 'capability:competence.holdings', kind: 'capability' as const, label: title };
    const events: TurnEvent[] = [];
    const page = { subject: 'tool:competence.holdings?person=anna', label: 'Annas kompetenser' };
    const { turn, audit, meta } = await w.ask(
      'hillevi',
      'Vad behöver förnyas?',
      undefined,
      [chip],
      { ...record('competence.holdings', { person: 'anna' }), beside: chip.ref, page },
      { emit: e => void events.push(e) },
    );
    const system = w.model.systems.at(-1)!;
    expect(system).toContain(
      `\n- Den öppna posten "${title}" (${source}), läst nu med verktyget competence.holdings så som sidan visar den. Gäller frågan den öppna posten, svara utifrån detta: ${JSON.stringify(ANNAS_HLR)}`,
    );
    // The chip that names the same read is not told as well, as a read the model should make itself; the input the
    // page drew the record with is never told.
    expect(system).not.toContain('Förmågan "');
    expect(system).not.toContain('"person"');
    // The assistant's read for her (D122 items 5 and 6): logged as a person's read is, with the fact that the
    // assistant made it, shown as a step and counted among the turn's reads, never with a row in the audit.
    expect(w.store.readLog().map(r => [r.readerId, r.relation, r.caller, r.kind, r.personId, r.rows])).toEqual([
      ['hillevi', 'managed', 'assistant', 'person', 'anna', 1],
    ]);
    expect(events.flatMap(e => (e.type === 'step' ? [[e.step.capability, e.step.status, e.step.title]] : []))).toEqual([
      ['competence.holdings', 'running', title],
      ['competence.holdings', 'complete', title],
    ]);
    expect(audit.details).toMatchObject({
      thing: 'record',
      tools: [],
      reads: [{ capability: 'competence.holdings', rows: 1 }],
    });
    for (const content of ['HLR', 'Akut', 'anna']) expect(JSON.stringify(audit)).not.toContain(content);
    expect(meta.reads).toEqual([{ capability: 'competence.holdings', rows: 1 }]);
    expect(turn.answer.source).toBe(source);
    // The card under the answer is that read with the page's input, not a second read without it.
    expect(turn.view).toMatchObject({ capability: 'competence.holdings', input: { person: 'anna' } });
    // Kept with the conversation, which thing only, and read again on the next turn wherever it is continued.
    expect(turn.thread.askedBeside).toEqual({
      ...page,
      openedAt: null,
      ...record('competence.holdings', { person: 'anna' }),
    });
    await w.ask('hillevi', 'Och sedan?', turn.conversationId);
    expect(w.model.systems.at(-1)).toContain(JSON.stringify(ANNAS_HLR));
    expect(w.store.readLog()).toHaveLength(2);
  });

  test('a read refused for whom it names is told as one the model cannot read, and the turn goes on', async () => {
    const w = await world();
    const { title, source } = named(w, 'competence.holdings');
    const { turn, audit } = await w.ask(
      'hillevi',
      'Vad har hon för kompetenser?',
      undefined,
      undefined,
      record('competence.holdings', { person: 'karin' }),
    );
    expect(turn.assistant).toBe('model');
    expect(w.model.systems.at(-1)).toContain(
      `\n- Den öppna posten "${title}" (${source}) kan du inte läsa. Gäller frågan den, säg att du inte kan läsa den.`,
    );
    expect(audit.details).toMatchObject({ reads: [{ capability: 'competence.holdings', failed: true }] });
    expect(w.store.readLog()).toEqual([]);
  });

  test('a read the assistant may not make is not made: named when the person may make it, said as nothing otherwise', async () => {
    const w = await world();
    w.registry.govern('competence', { ...openGovernance(), capabilities: { 'competence.holdings': { model: false } } });
    const holdings = named(w, 'competence.holdings');
    const { audit } = await w.ask(
      'hillevi',
      'Vad har hon för kompetenser?',
      undefined,
      undefined,
      record('competence.holdings', { person: 'anna' }),
    );
    expect(w.model.systems.at(-1)).toContain(
      `\n- Den öppna posten "${holdings.title}" (${holdings.source}) kan du inte läsa. Gäller frågan den, säg att du inte kan läsa den.`,
    );
    expect(audit.details).not.toHaveProperty('reads');
    // A read about an entity is never the assistant's (D97 item 7), on its page as anywhere.
    const about = named(w, 'competence.person');
    await w.ask('hillevi', 'Vad står det?', undefined, undefined, record('competence.person', { keys: ['anna'] }));
    expect(w.model.systems.at(-1)).toContain(
      `\n- Den öppna posten "${about.title}" (${about.source}) kan du inte läsa.`,
    );
    // A read nobody has is not said to exist.
    await w.ask('hillevi', 'Vad står det?', undefined, undefined, record('nothing.here', {}));
    expect(w.model.systems.at(-1)).toContain(
      '\n- Det som står öppet på sidan kan du inte läsa. Gäller frågan det, säg att du inte kan läsa det som visas.',
    );
    expect(w.model.systems.at(-1)).not.toContain('nothing.here');
    expect(w.store.readLog()).toEqual([]);
  });

  test('a record whose input is longer than a page may send is refused before anything is read or kept', async () => {
    const w = await world();
    const before = w.threads.audit.length;
    const long = record('competence.holdings', { person: 'anna', note: 'x'.repeat(OPEN_THING_INPUT_MAX) });
    await expect(
      w.ask('hillevi', 'Vad står det?', undefined, undefined, { ...long, page: { subject: 'x', label: 'x' } }),
    ).rejects.toThrow('Det som står öppet på sidan är för stort för att skickas med frågan.');
    expect(w.threads.audit).toHaveLength(before);
    expect(w.threads.dump()).toEqual([]);
    expect(w.model.systems).toEqual([]);
    expect(w.store.readLog()).toEqual([]);
  });
});

describe('a saved answer is shown while the asker may still be asked about whom it is about (D150)', () => {
  /** The conversation as the asker reads it again: through the boundary every read of a thread goes through. */
  const reread = (w: Awaited<ReturnType<typeof world>>, who: string, id: string) =>
    threadAccess(w.threads, w.registry).read(w.d.persona(who), id);
  const WITHHELD = { body: '', meta: { withheld: 'about' as const } };
  test('an answer about a report is withheld when the report gets another manager, with the answers the model wrote after hearing it: the questions and what was answered before stand, a later turn’s model is handed neither, and they are shown again when she is the asker’s report again', async () => {
    const w = await world([['competence__holdings', { person: 'Erik.S' }]]);
    // Each answer says something of its own, so that what is sent and what a model is handed can be told apart.
    w.model.turn.text = 'Svaret om Erik.';
    const first = await w.ask('hillevi', 'Vad har Erik för kompetenser?');
    const id = first.turn.thread.id;
    // The answer keeps whom it is about: Erik, by Clew's own key, for the relations the read admitted and as one of
    // the asker's people the question named. Nothing of what the read answered is kept with it.
    expect(first.meta.access?.about).toContainEqual({ entity: 'person', id: 'erik', admits: ['managed'] });
    const about = (meta: typeof first.meta) => new Set(meta.access!.about!.map(s => s.entity + ':' + s.id));
    expect(about(first.meta)).toEqual(new Set(['person:erik']));
    // The model is handed the answer about Erik when it writes the one about Anna, so that one is about both.
    w.model.turn.script = [['competence__holdings', { person: 'anna' }]];
    w.model.turn.text = 'Svaret om Anna.';
    const second = await w.ask('hillevi', 'Och Anna?', id);
    expect(about(second.meta)).toEqual(new Set(['person:erik', 'person:anna']));
    // A follow-up that reads nothing and names nobody is written from the answers before it, and is about whom they
    // were about.
    w.model.turn.script = [];
    w.model.turn.text = 'Sammanfattningen av båda.';
    const third = await w.ask('hillevi', 'Sammanfatta det i en mening.', id);
    expect(third.meta.reads).toBeUndefined();
    expect(about(third.meta)).toEqual(new Set(['person:erik', 'person:anna']));
    const shown = (await reread(w, 'hillevi', id))!;
    expect(shown.messages.map(m => [m.role, m.body])).toEqual([
      ['user', 'Vad har Erik för kompetenser?'],
      ['assistant', 'Svaret om Erik.'],
      ['user', 'Och Anna?'],
      ['assistant', 'Svaret om Anna.'],
      ['user', 'Sammanfatta det i en mening.'],
      ['assistant', 'Sammanfattningen av båda.'],
    ]);
    expect(shown.summary).toBe('Sammanfattningen av båda.');

    // Anna's employment names another manager. Hillevi is a manager still, with the same unit, role and capabilities:
    // her authorization fingerprint has not moved, and Anna is no longer hers to be asked about.
    const anna = w.d.state.users.get('anna')!;
    w.d.state.users.set('anna', { ...anna, employments: [{ unitId: 'unit-skola', managerId: 'cohead' }] });
    const after = (await reread(w, 'hillevi', id))!;
    expect(after.messages.map(m => [m.role, m.body])).toEqual([
      ['user', 'Vad har Erik för kompetenser?'],
      ['assistant', 'Svaret om Erik.'],
      ['user', 'Och Anna?'],
      ['assistant', ''],
      ['user', 'Sammanfatta det i en mening.'],
      ['assistant', ''],
    ]);
    // The answer about Anna is sent as its place in the conversation and nothing else: no text, no record of the read,
    // no view to read again and no card. The one about Erik before it stands as it was saved.
    expect(after.messages[3]).toEqual({
      id: shown.messages[3]!.id,
      role: 'assistant',
      createdAt: shown.messages[3]!.createdAt,
      ...WITHHELD,
    });
    expect(after.messages[1]).toEqual(shown.messages[1]!);
    // The conversation's summary is its newest answer's text: withheld with it, in the one read and in the list.
    expect(after.summary).toBe('');
    const listed = (await threadAccess(w.threads, w.registry).conversations(w.d.persona('hillevi'), undefined, 10))
      .threads[0]!;
    expect(listed.messages[3]).toMatchObject(WITHHELD);
    expect(listed.messages[5]).toMatchObject(WITHHELD);
    expect(listed.summary).toBe('');

    // A later turn: the model is told that an answer stood there, never what it said, and hears the one about Erik.
    // What it writes is about Erik and nobody else, and is the conversation's summary from then on.
    w.model.turn.script = [['competence__holdings', { person: 'Erik.S' }]];
    w.model.turn.text = 'Erik en gång till.';
    const later = await w.ask('hillevi', 'Och Erik igen?', id);
    // Every message the model was sent, in order: the answer about Erik as it was written, and in the place of each of
    // the two others the same line, with nothing of what either said.
    const NOT_HANDED = '(Ett tidigare svar som inte lämnas till dig. Läs med verktygen det du behöver.)';
    expect(w.model.told.at(-1)!.map(m => [m.role, m.content])).toEqual([
      ['user', 'Vad har Erik för kompetenser?'],
      ['assistant', 'Svaret om Erik.'],
      ['user', 'Och Anna?'],
      ['assistant', NOT_HANDED],
      ['user', 'Sammanfatta det i en mening.'],
      ['assistant', NOT_HANDED],
      ['user', expect.stringContaining('Och Erik igen?')],
    ]);
    const told = JSON.stringify(w.model.told.at(-1));
    expect(told).toContain('Vad har Erik för kompetenser?');
    expect(told).not.toContain('Svaret om Anna.');
    expect(told).not.toContain('Sammanfattningen av båda.');
    expect(about(later.meta)).toEqual(new Set(['person:erik']));
    expect((await reread(w, 'hillevi', id))!.summary).toBe('Erik en gång till.');

    // Anna reports to Hillevi again: the answers are shown as they were saved.
    w.d.state.users.set('anna', anna);
    const back = (await reread(w, 'hillevi', id))!;
    expect(back.messages[3]).toEqual(shown.messages[3]!);
    expect(back.messages[5]).toEqual(shown.messages[5]!);
  });
  test('an answer written from a work item is about whom the item names, each under the relation the asker stands in to them then; one they stand in none to is not kept', async () => {
    const w = await world();
    const at = T;
    await w.threads.transaction(async tx => {
      await tx.insertThread({
        id: 't-plan',
        personId: 'hillevi',
        sourceAuthorization: 'v1',
        kind: 'pushed',
        topic: 'hr:plan:1',
        title: 'Planera introduktion',
        state: 'open',
        week: null,
        connector: 'hr',
        area: 'personal',
        summary: 'Tre personer berörs.',
        items: [
          // A report, a colleague in another unit, and a key nobody in the organisation holds.
          {
            ref: 'r1',
            label: 'En',
            detail: '',
            selectable: false,
            selected: false,
            subject: { entity: 'person', key: 'anna' },
          },
          {
            ref: 'r2',
            label: 'Två',
            detail: '',
            selectable: false,
            selected: false,
            subject: { entity: 'person', key: 'karin' },
          },
          {
            ref: 'r3',
            label: 'Tre',
            detail: '',
            selectable: false,
            selected: false,
            subject: { entity: 'person', key: 'nobody-here' },
          },
        ],
        // The unit she leads, and one she has nothing to do with.
        subjects: [
          { entity: 'unit', key: 'unit-skola' },
          { entity: 'unit', key: 'unit-ekonomi' },
        ],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Kom', source: 'Personalsystemet', at },
        createdAt: at,
        updatedAt: at,
      });
    });
    const chip: Chip = { ref: 'thread:t-plan', kind: 'thread', label: 'Planera introduktion' };
    const { meta, turn } = await w.ask('hillevi', 'Vad står det här?', undefined, [chip]);
    // No read of a source was made about anybody: the answer was written from the item's own text.
    expect(meta.reads).toBeUndefined();
    expect(meta.basis).toMatchObject({ items: ['t-plan'] });
    expect(meta.access!.about).toEqual([
      { entity: 'person', id: 'anna', admits: ['managed'] },
      { entity: 'person', id: 'karin', admits: ['colleague'] },
      { entity: 'unit', id: 'unit-skola', admits: ['manages'] },
    ]);
    // Anna gets another manager: the answer written from the item about her is withheld, as one read about her is.
    const anna = w.d.state.users.get('anna')!;
    w.d.state.users.set('anna', { ...anna, employments: [{ unitId: 'unit-skola', managerId: 'cohead' }] });
    expect((await reread(w, 'hillevi', turn.thread.id))!.messages.at(-1)).toMatchObject(WITHHELD);
  });
  test('a card made from an answer repeats the answer in its summary and cites its sources in its rows, all withheld with it, also under a later message; a work item a source pushed keeps its own', async () => {
    const w = await world();
    const anna = { entity: 'person' as const, id: 'anna', admits: ['managed' as const] };
    const kept = { access: { connectors: [], capabilities: [], authorizationVersion: 'v1', about: [anna] } };
    const said = (id: string, body: string, meta?: object) => ({
      id,
      role: 'assistant' as const,
      body,
      createdAt: T,
      ...(meta ? { meta } : {}),
    });
    // As `cardFromAnswer` makes one: the answer's sources as rows, the first of them as the button.
    const rows = [
      { ref: 'document:rehab-anna', label: '[1] Rehabplan · Anna', detail: 'HR', selectable: false, selected: false },
    ];
    const open = [{ id: 'open', label: 'Öppna källan', capability: 'clew.openSource', kind: 'read', role: 'primary' }];
    const thread = (over: object) =>
      ({
        id: 't',
        kind: 'pushed',
        topic: 'answer:m0',
        title: 'Följ upp',
        state: 'open',
        connector: 'clew',
        area: 'fragor',
        summary: 'Anna saknar HLR.',
        items: rows,
        actions: open,
        proposals: [],
        trigger: { reason: 'Du frågade', source: 'Kompetens', at: T },
        messages: [said('m1', 'Anna saknar HLR.', kept)],
        createdAt: T,
        updatedAt: T,
        ...over,
      }) as unknown as Thread;
    const hillevi = w.d.persona('hillevi');
    // While Anna is hers, everything is sent as it is.
    expect((await withholding(w.registry, hillevi, [thread({})]))[0]).toMatchObject({
      summary: 'Anna saknar HLR.',
      items: rows,
      actions: open,
    });
    const before = w.d.state.users.get('anna')!;
    w.d.state.users.set('anna', { ...before, employments: [{ unitId: 'unit-skola', managerId: 'cohead' }] });
    const [fromAnswer, reminded, pushed, aside, onward, sourceCard] = await withholding(w.registry, hillevi, [
      thread({}),
      // A reminder that fired on the card is its newest message, and says nothing of Anna.
      thread({ messages: [said('m1', 'Anna saknar HLR.', kept), said('m2', 'Du bad mig påminna dig.')] }),
      thread({ topic: 'hr:rehab:1' }),
      // A conversation whose newest message was said at the side: the summary is still the answer about Anna.
      thread({
        kind: 'question',
        topic: 'question',
        items: [],
        actions: [],
        messages: [said('m1', 'Anna saknar HLR.', kept), said('m2', 'Vid sidan av.')],
      }),
      // A conversation that has gone on: its summary is the newer answer, which is shown.
      thread({
        kind: 'question',
        topic: 'question',
        items: [],
        actions: [],
        summary: 'Något annat.',
        messages: [said('m1', 'Anna saknar HLR.', kept), said('m2', 'Något annat.')],
      }),
      // A source's own card whose topic happens to read like one: it is the source's, rows and button with it.
      thread({ connector: 'hr' }),
    ]);
    expect(fromAnswer).toMatchObject({ summary: '', items: [], actions: [], messages: [WITHHELD] });
    expect(reminded).toMatchObject({ summary: '', items: [], actions: [] });
    expect(reminded!.messages.map(m => m.body)).toEqual(['', 'Du bad mig påminna dig.']);
    // What a source pushed is the source's: its summary, its rows and its buttons stand.
    expect(pushed).toMatchObject({ summary: 'Anna saknar HLR.', items: rows, actions: open, messages: [WITHHELD] });
    expect(aside).toMatchObject({ summary: '' });
    expect(onward).toMatchObject({ summary: 'Något annat.' });
    // A conversation names the systems that answered its first question as its source: not without that answer.
    expect(aside!.trigger.source).toBe('Clew');
    expect(onward!.trigger.source).toBe('Clew');
    expect(fromAnswer!.trigger.source).toBe('Kompetens');
    expect(sourceCard).toMatchObject({ summary: 'Anna saknar HLR.', items: rows, actions: open });
    expect(isAnswerCard(thread({}))).toBe(true);
    expect(isAnswerCard(thread({ connector: 'hr' }))).toBe(false);
    // The list of work keeps a source's own summary, whatever was replied in the card.
    expect(aboutSomeone(thread({ connector: 'hr' }))).toBe(false);
    expect(aboutSomeone(thread({}))).toBe(true);
    for (const sent of [fromAnswer, reminded, aside, onward]) {
      expect(JSON.stringify(sent)).not.toContain('saknar HLR');
      expect(JSON.stringify(sent)).not.toContain('Rehabplan');
    }
  });
  test('an answer written with a card made from an answer in hand is about whom that answer was about, and the list of work hands no such text to a model', async () => {
    const w = await world();
    // Clew's own connector, which a card made from an answer belongs to.
    w.registry
      .register({
        id: SEARCH_CONNECTOR,
        kind: 'core',
        source: 'Clew',
        areas: [],
        capabilities: [],
        uses: [],
      } as Connector)
      .govern(SEARCH_CONNECTOR, openGovernance());
    const hillevi = w.d.persona('hillevi');
    const anna = { entity: 'person' as const, id: 'anna', admits: ['managed' as const] };
    await w.threads.transaction(async tx => {
      await tx.insertThread({
        id: 't-card',
        personId: 'hillevi',
        kind: 'pushed',
        topic: 'answer:m0',
        title: 'Följ upp: vad saknas?',
        state: 'open',
        week: null,
        // As `cardFromAnswer` makes one: Clew's own.
        connector: 'clew',
        area: 'fragor',
        summary: 'Anna saknar HLR.',
        items: [],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Du gjorde svaret till ett ärende', source: 'Clew', at: T },
        createdAt: T,
        updatedAt: T,
      });
      await tx.addMessage('t-card', {
        role: 'assistant',
        body: 'Anna saknar HLR.',
        at: T,
        meta: {
          access: {
            connectors: [],
            capabilities: [],
            authorizationVersion: hillevi.authorizationVersion,
            about: [anna],
          },
          // What the answer read, as `cardFromAnswer` copies it.
          basis: { capabilities: ['competence.holdings'] },
        },
      });
    });
    // The card names nobody in its rows: whom it is about is on the answer it holds.
    const card = (await reread(w, 'hillevi', 't-card'))!;
    expect(card.summary).toBe('Anna saknar HLR.');
    expect(aboutSomeone(card)).toBe(true);
    expect(workRow(card, 'needs-you', '2026-11-12')).not.toHaveProperty('fact');
    const chip: Chip = { ref: 'thread:t-card', kind: 'thread', label: card.title };
    const { meta, turn } = await w.ask('hillevi', 'Sammanfatta det här.', undefined, [chip]);
    expect(meta.reads).toBeUndefined();
    expect(meta.access!.about).toEqual([anna]);
    // What the person pointed at is told to the model in the turn's prompt.
    const handed = () => w.model.systems.at(-1)! + JSON.stringify(w.model.told.at(-1));
    expect(handed()).toContain('Anna saknar HLR.');
    // D122 item 4: once the read the answer made is closed to the assistant, the card that repeats it is too.
    w.registry.govern('competence', { ...openGovernance(), toolsEnabled: false });
    await w.ask('hillevi', 'Sammanfatta det igen.', undefined, [chip]);
    expect(handed()).not.toContain('Anna saknar HLR.');
    expect(handed()).toContain('som du inte får läsa');
    w.registry.govern('competence', openGovernance());
    w.d.state.users.set('anna', {
      ...w.d.state.users.get('anna')!,
      employments: [{ unitId: 'unit-skola', managerId: 'cohead' }],
    });
    expect((await reread(w, 'hillevi', turn.thread.id))!.messages.at(-1)).toMatchObject(WITHHELD);
  });
  test('where the registry cannot say how the asker stands to anybody, an answer written from an item about somebody is shown to nobody again', async () => {
    const w = await world();
    await w.threads.transaction(tx =>
      tx.insertThread({
        id: 't-one',
        personId: 'hillevi',
        sourceAuthorization: 'v1',
        kind: 'pushed',
        topic: 'hr:plan:2',
        title: 'Planera',
        state: 'open',
        week: null,
        connector: 'hr',
        area: 'personal',
        summary: 'En person berörs.',
        items: [],
        subjects: [{ entity: 'person', key: 'anna' }],
        actions: [],
        waitingOn: null,
        deadline: null,
        trigger: { reason: 'Kom', source: 'Personalsystemet', at: T },
        createdAt: T,
        updatedAt: T,
      }),
    );
    // A registry without the rule answers no to everything, the asker's standing to themselves included.
    w.registry.stands = async (_actor, subjects) => subjects.map(() => false);
    const chip: Chip = { ref: 'thread:t-one', kind: 'thread', label: 'Planera' };
    const { turn } = await w.ask('hillevi', 'Vad står det här?', undefined, [chip]);
    // As it is stored: about more than Clew can tell. As it is read, by anybody and from the first read on: withheld.
    const stored = (await w.threads.readThread('hillevi', turn.thread.id))!.messages.at(-1)!;
    expect(stored.meta?.access).toMatchObject({ aboutMore: true });
    expect(stored.meta?.access).not.toHaveProperty('about');
    expect(turn.thread.messages.at(-1)).toMatchObject(WITHHELD);
  });
  test('an answer about nobody is never asked about, one about more people than an answer holds is shown to nobody again, and a registry without the rule shows no answer about anybody', async () => {
    const w = await world();
    const { turn } = await w.ask('hillevi', 'Hur ser det ut?');
    expect(turn.thread.messages.at(-1)!.meta?.access).not.toHaveProperty('about');
    // No subject: the directory is not asked at all, so a registry without the rule shows the answer as it is.
    const bare = new Registry();
    expect((await withholding(bare, w.d.persona('hillevi'), [turn.thread]))[0]).toBe(turn.thread);
    const answer = turn.thread.messages.at(-1)!;
    const about = (extra: object) => ({
      ...turn.thread,
      messages: [
        ...turn.thread.messages.slice(0, -1),
        { ...answer, meta: { ...answer.meta, access: { ...answer.meta!.access!, ...extra } } },
      ],
    });
    const anna = { entity: 'person' as const, id: 'anna', admits: ['managed' as const] };
    // With the rule, Anna is Hillevi's report and the answer stands; without it nobody stands to anybody.
    expect(
      (await withholding(w.registry, w.d.persona('hillevi'), [about({ about: [anna] })]))[0]!.messages.at(-1),
    ).toEqual(about({ about: [anna] }).messages.at(-1)!);
    expect(
      (await withholding(bare, w.d.persona('hillevi'), [about({ about: [anna] })]))[0]!.messages.at(-1),
    ).toMatchObject(WITHHELD);
    // More people than an answer holds: Clew cannot say whom it would have to ask about.
    expect(
      (
        await withholding(w.registry, w.d.persona('hillevi'), [about({ about: [anna], aboutMore: true })])
      )[0]!.messages.at(-1),
    ).toMatchObject(WITHHELD);
    expect(aboutOf(Array.from({ length: 501 }, (_, n) => ({ ...anna, id: 'p' + n })))).toMatchObject({
      aboutMore: true,
    });
    expect(aboutOf([anna, { ...anna }, { ...anna, admits: ['managed', 'managed'] }])).toEqual({ about: [anna] });
    // Two reads of one person are one entry, under the relations both admitted: the asker has to stand to her in a
    // relation each of them was made under. Reads that share no relation stay apart, and can never both hold.
    expect(aboutOf([anna, { ...anna, admits: ['self', 'managed'] }])).toEqual({ about: [anna] });
    expect(aboutOf([{ ...anna, admits: ['self', 'managed'] }, anna])).toEqual({ about: [anna] });
    // Reads that share no relation leave none: the asker cannot stand to her in both, so the answer is never shown.
    expect(aboutOf([anna, { ...anna, admits: ['colleague'] }])).toEqual({ about: [{ ...anna, admits: [] }] });
    expect(
      (
        await withholding(w.registry, w.d.persona('hillevi'), [about({ about: [{ ...anna, admits: [] }] })])
      )[0]!.messages.at(-1),
    ).toMatchObject(WITHHELD);
    // The limit counts people and units, not reads: 251 people read twice are 251.
    const many = Array.from({ length: 251 }, (_, n) => ({ ...anna, id: 'p' + n }));
    const twice = aboutOf([...many, ...many.map(one => ({ ...one, admits: ['self' as const, 'managed' as const] }))]);
    expect(twice).not.toHaveProperty('aboutMore');
    expect(twice.about).toHaveLength(251);
    expect(aboutOf([])).toEqual({});
    // An answer written from one that was about more people than it held is about more than it holds too.
    expect(aboutOf([], true)).toEqual({ aboutMore: true });
    expect(aboutOf([anna], true)).toEqual({ about: [anna], aboutMore: true });
  });
});
