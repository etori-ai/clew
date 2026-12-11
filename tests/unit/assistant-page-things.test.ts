import { describe, expect, test } from 'bun:test';
import type {
  AreaFigure,
  AuthenticatedContext,
  ConnectorAudience,
  ConversationInput,
} from '../../packages/contracts/src/index';
import type { EntranceDocument, EntranceItem } from '../../packages/contracts/src/entrances';
import { Registry, audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import type {
  CatalogueAction,
  CatalogueFigure,
  CatalogueView,
  EntranceCatalogue,
} from '../../apps/server/src/modules/entrances/ports';
import { entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { memoryThreadStore } from '../../apps/server/src/threads/adapters/memory';
import { assistantUsecases, type AssistantDeps } from '../../apps/server/src/assistant';
import { PAGE_THINGS_MAX } from '../../apps/server/src/assistant/context';
import type { ModelGenerate } from '../../apps/server/src/assistant/model';
import { usablePage } from '../entrance-page-fixture';

/**
 * A page that holds several things stands open beside the question (D136 item 1 as extended to pages; the system design
 * for entrances, section 8): the browser names the page by its subject's key and the part of it shown, and the server
 * tells the model what is on it, read for the asker by the page's own module on every turn. Here an audience entrance
 * (D165) at its view and one of its guidance pages, on the memory adapters, with the entrances' use cases bound as
 * composition binds them and a model the test plays, which keeps everything it is handed. What is asserted is what the
 * model receives, the turn's audit row and the log; never the prose of an answer.
 */
const T = '2026-12-03T08:00:00.000Z';
type Who = 'all' | readonly string[];
const views: Array<CatalogueView & { who: Who }> = [
  { capability: 'phonebook.search', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken', who: 'all' },
  {
    capability: 'qlik.sickleaveByUnit',
    name: 'Sjukfrånvaro per enhet',
    connector: 'qlik',
    source: 'Beslutsstödet',
    who: ['hillevi', 'mikael'],
  },
];
const figures: Array<CatalogueFigure & { who: Who }> = [
  { connector: 'qlik', area: 'sickleave', name: 'Sjukfrånvaro', source: 'Beslutsstödet', who: 'all' },
];
const actions: Array<CatalogueAction & { who: Who }> = [
  {
    capability: 'incidents.report',
    name: 'Rapportera tillbud',
    connector: 'incidents',
    source: 'Avvikelsesystemet',
    who: 'all',
  },
];
const VALUE: AreaFigure = { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn' };
const forWho = <T extends { who: Who }>(things: T[], persona: AuthenticatedContext) =>
  things
    .filter(t => t.who === 'all' || t.who.includes(persona.id))
    .map(({ who: _who, ...thing }) => thing as Omit<T, 'who'>);

const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
const link = (n: number): EntranceItem => {
  const two = String(n).padStart(2, '0');
  return { kind: 'link', key: `l${two}`, address: `https://intranat.example.se/sida-${two}`, name: `Länk ${two}` };
};
/**
 * The managers' entrance: read by managers, "Chef" opening first for them with a figure and an action, "Ny som chef"
 * with two views (one only Hillevi may use), a link and a guidance page, and "Mycket" with 45 links in two sections.
 * Every line an editor wrote, every heading and the guidance page's text are in `WRITTEN`: none of it is told.
 */
function managersEntrance(): EntranceDocument {
  return {
    name: 'Chef',
    line: 'Läget på din enhet och vägledning i ditt uppdrag.',
    audience: managers,
    views: [
      {
        key: 'chef',
        name: 'Chef',
        opensFirstFor: managers,
        sections: [
          {
            key: 'din-enhet',
            heading: 'Din enhet',
            line: 'Nyckeltalen för det du leder.',
            items: [
              {
                kind: 'figure',
                key: 'sjukfranvaro',
                connector: 'qlik',
                area: 'sickleave',
                line: 'Sjukfrånvaron, månad för månad.',
              },
              {
                kind: 'action',
                key: 'rapportera',
                capability: 'incidents.report',
                line: 'Anmäl en händelse i arbetsmiljön.',
              },
            ],
          },
        ],
      },
      {
        key: 'ny-som-chef',
        name: 'Ny som chef',
        opensFirstFor: { mode: 'all' },
        sections: [
          {
            key: 'kom-igang',
            heading: 'Kom igång de första veckorna',
            items: [
              { kind: 'view', key: 'telefonbok', capability: 'phonebook.search', line: 'Hitta en kollega snabbt.' },
              {
                kind: 'view',
                key: 'sjuk-per-enhet',
                capability: 'qlik.sickleaveByUnit',
                line: 'Sjukfrånvaron på dina enheter.',
              },
              {
                kind: 'link',
                key: 'kompetens',
                address: 'https://intranat.example.se/kompetens',
                name: 'Kompetensförsörjning',
                line: 'Intranätets sidor om kompetens.',
              },
              { kind: 'page', key: 'evenemang-sidan', page: 'evenemang', line: 'Vem du når och när.' },
            ],
          },
        ],
      },
      {
        key: 'mycket',
        name: 'Mycket',
        opensFirstFor: { mode: 'all' },
        sections: [
          { key: 'forsta', heading: 'Första', items: Array.from({ length: 40 }, (_, i) => link(i + 1)) },
          { key: 'andra', heading: 'Andra', items: Array.from({ length: 5 }, (_, i) => link(i + 41)) },
        ],
      },
    ],
    pages: [usablePage()],
  };
}
/** What an editor wrote that is free text (D95 item 7), and the guidance page's own words: never told, logged or audited. */
const WRITTEN = [
  'Läget på din enhet och vägledning i ditt uppdrag.',
  'Nyckeltalen för det du leder.',
  'Sjukfrånvaron, månad för månad.',
  'Anmäl en händelse i arbetsmiljön.',
  'Kom igång de första veckorna',
  'Hitta en kollega snabbt.',
  'Sjukfrånvaron på dina enheter.',
  'Intranätets sidor om kompetens.',
  'Vem du når och när.',
  // The guidance page's line and its blocks (`usablePage`).
  'Vem du behöver nå, en tidplan och kanaler efter evenemangets storlek.',
  'Ett evenemang berör fler än dem som kommer',
  'Informera dem som påverkas, inte bara dem som ska komma',
  'Informationsutskick',
  'Besökarna',
];
/** The names an entrance tells the model, and its key: in no log line and no audit row. */
const NAMED = [
  'Chef',
  'Ny som chef',
  'Telefonbok',
  'Sjukfrånvaro',
  'Kompetensförsörjning',
  'intranat.example.se',
  'Kommunicera evenemang',
  'Rapportera tillbud',
  'chef',
];

const persona = (id: string, role: 'manager' | 'employee', capabilities: string[] = []): AuthenticatedContext => ({
  id,
  name: id,
  unitId: 'unit-' + id,
  unitLabel: 'Enheten ' + id,
  role,
  organisationId: 'org',
  principal: { id: 'person:' + id, kind: 'person' },
  capabilities,
  authorizationVersion: 'v1',
  sessionBinding: 'test',
  expiresAt: '2099-01-01T00:00:00.000Z',
  authorize: async () => ({ version: 'v1' }),
});
const people = {
  /** Holds `admin.entrances`: makes and publishes the entrance. */
  mikael: persona('mikael', 'employee', ['admin.entrances']),
  /** A manager who may use every item. */
  hillevi: persona('hillevi', 'manager'),
  /** A manager who may not use the sick leave per unit. */
  olle: persona('olle', 'manager'),
  /** An employee: outside the entrance's audience. */
  anna: persona('anna', 'employee'),
};

async function world(options: { model?: boolean; failing?: boolean } = {}) {
  const calls = { figure: 0, resolved: 0 };
  const entranceLog: unknown[][] = [];
  const catalogue: EntranceCatalogue = {
    views: async p => forWho(views, p),
    figures: async p => forWho(figures, p),
    figure: async () => {
      calls.figure++;
      return VALUE;
    },
    actions: async p => forWho(actions, p),
    assistants: async () => ({ assistants: [], complete: true }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  let n = 0;
  const entrances = entranceUsecases({
    checks: compiledChecks(),
    store: memoryEntranceStore(),
    catalogue,
    clock: () => new Date(T),
    ids: () => `e${++n}`,
    log: (...line) => entranceLog.push(line),
  });
  const created = await entrances.create(people.mikael, { slug: 'chef', name: 'Chef' });
  const drafted = await entrances.change(people.mikael, 'chef', {
    id: created.id,
    revision: 1,
    document: managersEntrance(),
  });
  await entrances.publish(people.mikael, 'chef', { id: drafted.id, revision: drafted.revision });

  const received: Array<{ system: string; messages: unknown; tools: string[] }> = [];
  const generate: ModelGenerate = async ({ system, messages, tools }) => {
    received.push({
      system,
      messages,
      tools: Object.entries(tools).map(([name, tool]) => `${name}: ${(tool as { description?: string }).description}`),
    });
    return { text: 'Svar.', toolCalls: [] };
  };
  const threads = memoryThreadStore();
  const logged: unknown[][] = [];
  let ids = 0;
  const deps: AssistantDeps = {
    store: threads,
    registry: new Registry(),
    run: async () => {
      throw new Error('no read is made in these scenarios');
    },
    calendar: {} as AssistantDeps['calendar'],
    models: {
      resolve: async () =>
        options.model === false
          ? undefined
          : { id: 'open-model', title: 'Öppen modell', providerId: 'llm', tools: true, generate },
      health: { available: () => true, mark: () => undefined },
    },
    clock: () => new Date(T),
    ids: () => 'c-' + ++ids,
    log: (...args) => {
      logged.push(args);
    },
    // As composition binds them (`composition/index.ts`): an entrance at its view and a guidance page, read by the
    // entrances module as the asker.
    pages: options.failing
      ? {
          entrance: async () => {
            calls.resolved++;
            throw new TypeError('the store for entrance chef did not answer');
          },
        }
      : {
          entrance: (p, key, part) => (calls.resolved++, entrances.shown(p, key, part)),
          'entrance-page': async (p, key) => {
            calls.resolved++;
            const [slug, page, ...rest] = key.split('/');
            return slug && page && !rest.length ? entrances.shownPage(p, slug, page) : undefined;
          },
        },
  };
  const assistant = assistantUsecases(deps);
  const ask = async (
    who: AuthenticatedContext,
    text: string,
    more: Pick<ConversationInput, 'thing' | 'page' | 'conversationId'> = {},
  ) => {
    const turn = await assistant.converse(who, { text, own: true, ...more });
    return { turn, audit: threads.audit.at(-1)! };
  };
  return {
    ask,
    calls,
    received,
    /** The system prompt of the last turn. */
    system: () => received.at(-1)!.system,
    /** Everything a model was handed, every turn: the prompts, the messages and the tools with their descriptions. */
    everything: () => JSON.stringify(received),
    logs: () => JSON.stringify([logged, entranceLog]),
    threads,
  };
}

const OPEN = 'Öppet bredvid samtalet just nu';
const entrance = (part?: string): Pick<ConversationInput, 'thing'> => ({
  thing: { kind: 'page', page: 'entrance:chef', ...(part ? { part } : {}) },
});
const guidance = (page = 'kommunicera-evenemang'): Pick<ConversationInput, 'thing'> => ({
  thing: { kind: 'page', page: `entrance-page:chef/${page}` },
});
const HEAD =
  'Det som står på sidan för personen följer här, i sidans ordning. En vy läser du med verktyget som står vid den, om det finns bland dina. En åtgärd startar personen själv med kortet på sidan, aldrig du. Ett nyckeltals värde och en vägledningssidas text får du inte här.';
const WITHHELD =
  'Sidans text lämnas inte till dig: gäller frågan det som står på sidan, säg att du inte kan läsa sidans text och hänvisa till sidan.';

describe('an entrance that stands open is told by what it shows the asker (D136 item 1, D165)', () => {
  test('a reader on an entrance gets the view’s items that resolve for them, by name, system and capability, in the page’s order; never a line an editor wrote, a heading or a figure’s value', async () => {
    const w = await world();
    const page = { subject: 'entrance:chef', label: 'Om Chef' };
    const { turn, audit } = await w.ask(people.hillevi, 'Vad kan jag göra här?', {
      ...entrance('ny-som-chef'),
      page,
    });
    expect(turn.assistant).toBe('model');
    // Under the heading of what stands open beside the conversation, which the prompt's first rule says is material.
    const system = w.system();
    expect(system).toContain(`\n${OPEN} (skriver personen "sidan"`);
    expect(system.slice(system.indexOf(OPEN))).toContain(
      [
        `\n- Ingången "Chef" med vyn "Ny som chef". ${HEAD}`,
        '- Vy: "Telefonbok" (Telefonboken, verktyget phonebook.search).',
        '- Vy: "Sjukfrånvaro per enhet" (Beslutsstödet, verktyget qlik.sickleaveByUnit).',
        '- Länk: "Kompetensförsörjning", https://intranat.example.se/kompetens.',
        '- Vägledningssida: "Kommunicera evenemang".',
      ].join('\n'),
    );
    for (const text of WRITTEN) expect(w.everything()).not.toContain(text);
    // The audit row says what kind of thing stood open, never which or what it holds (D91).
    expect(audit.details).toMatchObject({ thing: 'page', askedBeside: true });
    for (const text of [...NAMED, ...WRITTEN]) expect(JSON.stringify(audit)).not.toContain(text);
    expect(w.logs()).toBe('[[],[]]');
    // Kept with the conversation, which page and which part only, and read again on the next turn wherever it is
    // continued.
    expect(turn.thread.askedBeside).toEqual({ ...page, openedAt: null, ...entrance('ny-som-chef') });
    await w.ask(people.hillevi, 'Och sedan?', { conversationId: turn.conversationId });
    expect(w.system()).toContain('\n- Vy: "Sjukfrånvaro per enhet" (Beslutsstödet, verktyget qlik.sickleaveByUnit).');
    expect(w.calls.resolved).toBe(2);
  });

  test('the open view is the one the page names, a view that is gone gives way to the one that opens first, and a figure is told by its title with an action by its capability', async () => {
    const w = await world();
    await w.ask(people.hillevi, 'Hur ser det ut?', entrance('chef'));
    const chef = [
      `- Ingången "Chef" med vyn "Chef". ${HEAD}`,
      '- Nyckeltal: "Sjukfrånvaro" (Beslutsstödet).',
      '- Åtgärd: "Rapportera tillbud" (Avvikelsesystemet, incidents.report).',
    ].join('\n');
    expect(w.system()).toContain(chef);
    expect(w.system()).not.toContain('Telefonbok');
    // The figure's value is a read of its system: never made here, never told.
    expect(w.calls.figure).toBe(0);
    expect(w.everything()).not.toContain('6,2');
    // A view the address names that the entrance does not have, and none named: the one that opens first for her.
    for (const thing of [entrance('borttagen'), entrance()]) {
      await w.ask(people.hillevi, 'Hur ser det ut?', thing);
      expect(w.system()).toContain(chef);
    }
  });

  test('an item the asker may not use is not told, and nothing says it was left out', async () => {
    const w = await world();
    await w.ask(people.olle, 'Vad kan jag göra här?', entrance('ny-som-chef'));
    expect(w.system()).toContain(
      [
        `- Ingången "Chef" med vyn "Ny som chef". ${HEAD}`,
        '- Vy: "Telefonbok" (Telefonboken, verktyget phonebook.search).',
        '- Länk: "Kompetensförsörjning", https://intranat.example.se/kompetens.',
        '- Vägledningssida: "Kommunicera evenemang".',
      ].join('\n'),
    );
    expect(w.everything()).not.toContain('qlik.sickleaveByUnit');
    expect(w.everything()).not.toContain('Sjukfrånvaro per enhet');
    expect(w.everything()).not.toContain('Ytterligare');
  });

  test('a person outside the audience is told nothing, exactly as for an entrance nobody made, and the turn is answered', async () => {
    const w = await world();
    const outside = await w.ask(people.anna, 'Vad kan jag göra här?', entrance('ny-som-chef'));
    const told = w.system();
    const none = await w.ask(people.anna, 'Vad kan jag göra här?', {
      thing: { kind: 'page', page: 'entrance:finns-inte', part: 'ny-som-chef' },
    });
    expect(outside.turn.assistant).toBe('model');
    expect(none.turn.assistant).toBe('model');
    expect(told).not.toContain(OPEN);
    expect(told).toBe(w.system());
    expect(outside.audit.details).toEqual(none.audit.details);
    for (const text of [...NAMED.filter(n => n !== 'chef'), ...WRITTEN]) expect(w.everything()).not.toContain(text);
    // The guidance page of an entrance she may not read is nothing either.
    await w.ask(people.anna, 'Vad står här?', guidance());
    expect(w.system()).toBe(told);
  });

  test('a page of a kind Clew has no resolver for, or a key of an object’s own, is told as nothing', async () => {
    const w = await world();
    for (const page of [
      'view:phonebook.search',
      'constructor:chef',
      '__proto__:chef',
      'entrance-page:chef',
      // Without a colon, which the route's contract refuses: never read as a key of its own.
      'entrancex',
    ]) {
      const { turn } = await w.ask(people.hillevi, 'Vad står här?', { thing: { kind: 'page', page } });
      expect(turn.assistant).toBe('model');
      expect(w.system()).not.toContain(OPEN);
    }
  });

  test(`at most ${PAGE_THINGS_MAX} things are told, the first in the page’s order, and how many more there are`, async () => {
    const w = await world();
    await w.ask(people.hillevi, 'Vilka länkar finns?', entrance('mycket'));
    const system = w.system();
    const told = system.split('\n').filter(line => line.startsWith('- Länk: '));
    expect(told).toHaveLength(PAGE_THINGS_MAX);
    expect(told[0]).toBe('- Länk: "Länk 01", https://intranat.example.se/sida-01.');
    expect(told.at(-1)).toBe(`- Länk: "Länk ${PAGE_THINGS_MAX}", https://intranat.example.se/sida-${PAGE_THINGS_MAX}.`);
    expect(system).not.toContain(`Länk ${PAGE_THINGS_MAX + 1}`);
    expect(system).toContain(`\n- Ytterligare ${45 - PAGE_THINGS_MAX} saker står på sidan men räknas inte upp här.`);
  });
});

describe('a guidance page that stands open is told by its title alone (D136 item 1, D165)', () => {
  test('its title and its entrance’s name, and that its text is not given; nothing of its blocks reaches the model, the log or the audit row', async () => {
    const w = await world();
    const { turn, audit } = await w.ask(people.hillevi, 'Vad står det om tidplanen?', {
      ...guidance(),
      page: { subject: 'entrance-page:chef/kommunicera-evenemang', label: 'Om Kommunicera evenemang' },
    });
    expect(turn.assistant).toBe('model');
    // One line, and the last under the heading: nothing of the page follows it.
    expect(w.system().endsWith(`\n- Vägledningssidan "Kommunicera evenemang" i ingången "Chef". ${WITHHELD}`)).toBe(
      true,
    );
    expect(w.system()).not.toContain(HEAD);
    for (const text of WRITTEN) expect(w.everything()).not.toContain(text);
    expect(audit.details).toMatchObject({ thing: 'page' });
    for (const text of [...NAMED, ...WRITTEN]) expect(JSON.stringify(audit)).not.toContain(text);
    expect(w.logs()).toBe('[[],[]]');
    // A page the entrance does not have is nothing.
    await w.ask(people.hillevi, 'Vad står här?', guidance('finns-inte'));
    expect(w.system()).not.toContain(OPEN);
  });
});

describe('what stands open on a page changes nothing without a model, and a failure costs only what it would tell', () => {
  test('without a model the router answers and no page is read', async () => {
    const w = await world({ model: false });
    const { turn, audit } = await w.ask(people.hillevi, 'Vad kan jag göra här?', entrance('ny-som-chef'));
    expect(turn.assistant).not.toBe('model');
    expect(w.calls.resolved).toBe(0);
    expect(w.received).toEqual([]);
    expect(audit.details).toMatchObject({ thing: 'page' });
  });

  test('a resolver that fails is logged by the kind of page and its error’s name, and the turn goes on with nothing told', async () => {
    const w = await world({ failing: true });
    const { turn } = await w.ask(people.hillevi, 'Vad kan jag göra här?', entrance('ny-som-chef'));
    expect(turn.assistant).toBe('model');
    expect(w.system()).not.toContain(OPEN);
    expect(w.logs()).toContain('{"page":"entrance","error":"TypeError"}');
    expect(w.logs()).not.toContain('chef');
    expect(w.logs()).not.toContain('did not answer');
  });
});
