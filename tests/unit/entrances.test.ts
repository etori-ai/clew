import { describe, expect, test } from 'bun:test';
import type { AreaFigure, AuthenticatedContext, UserAssignment } from '@clew/contracts';
import {
  EntranceAdminListSchema,
  EntranceAdminViewSchema,
  EntranceAssistantsSchema,
  EntranceFigureValueSchema,
  EntranceListingSchema,
  EntranceOffersSchema,
  EntranceReadingSchema,
  ENTRANCE_OWNER_MAX,
  entranceItemRef,
  type EntranceDocument,
  type EntranceItem,
  type EntranceSection,
} from '@clew/contracts/entrances';
import { checkContract } from '@clew/contracts';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { ForbiddenError, InputError } from '../../apps/server/src/context';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import type {
  CatalogueAction,
  CatalogueAssistant,
  CatalogueFigure,
  CatalogueView,
  EntranceCatalogue,
} from '../../apps/server/src/modules/entrances/ports';
import {
  ASSISTANTS_KEPT_MS,
  EntranceConflictError,
  NOT_OFFERED,
  PUBLISH_KEPT,
  UnknownEntranceError,
  entranceUsecases,
} from '../../apps/server/src/modules/entrances/usecases';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import { registryItemNames } from '../../apps/server/src/connectors/entrance-names';
import { fixtureConnectors } from '../fixture-connectors';
import { Registry } from '../registry';

/**
 * Audience entrances (D165) on the memory store and a catalogue of the test's own: who may make, keep, publish and read
 * an entrance, what a reader is answered, and the audit row each change writes in its transaction, which names the
 * entrance, the revision and the kinds and references touched, never a text. Audiences are tested by the real rule
 * (`inAudience`, D160), so a second assignment counts as it does everywhere else.
 */
const T = '2026-12-02T08:00:00.000Z';
type Who = 'all' | readonly string[];
const views: Array<CatalogueView & { who: Who }> = [
  {
    capability: 'phonebook.search',
    name: 'Telefonbok',
    description: 'Söker i kommunens telefonbok.',
    connector: 'phonebook',
    source: 'Telefonboken',
    who: 'all',
  },
  {
    capability: 'qlik.sickleaveByUnit',
    name: 'Sjukfrånvaro per enhet',
    description: 'Månad för månad.',
    connector: 'qlik',
    source: 'Beslutsstödet',
    who: ['hillevi', 'mikael'],
  },
  { capability: 'clew.errands', name: 'Ärenden', connector: 'clew', source: 'Clew', page: '/errands', who: 'all' },
];
const figures: Array<CatalogueFigure & { who: Who }> = [
  { connector: 'qlik', area: 'sickleave', name: 'Sjukfrånvaro', source: 'Beslutsstödet', who: ['hillevi', 'mikael'] },
  { connector: 'incidents', area: 'open', name: 'Öppna tillbud', source: 'Avvikelsesystemet', who: 'all' },
];
const actions: Array<CatalogueAction & { who: Who }> = [
  {
    capability: 'incidents.report',
    name: 'Rapportera tillbud',
    description: 'Anmäl en händelse eller en risk.',
    connector: 'incidents',
    source: 'Avvikelsesystemet',
    who: 'all',
  },
];
const assistants: Array<CatalogueAssistant & { who: Who }> = [
  {
    id: 'eneo:hr',
    name: 'HR-assistenten',
    description: 'Svarar på frågor om avtal.',
    connector: 'eneo',
    source: 'Eneo',
    who: ['hillevi', 'mikael'],
  },
  { id: 'eneo:plain', name: 'Klarspråksassistenten', connector: 'eneo', source: 'Eneo', who: 'all' },
];
const values: Record<string, AreaFigure | null> = {
  'qlik/sickleave': {
    label: 'Sjukfrånvaro',
    value: '6,2 %',
    tone: 'warn',
    opens: { capability: 'qlik.sickleaveByUnit', title: 'Sjukfrånvaro per enhet' },
  },
  'incidents/open': { label: 'Avvikelsesystemet svarar inte.', tone: 'warn', unavailable: true },
};
const forWho = <T extends { who: Who }>(things: T[], persona: AuthenticatedContext) =>
  things
    .filter(t => t.who === 'all' || t.who.includes(persona.id))
    .map(({ who: _who, ...thing }) => thing as Omit<T, 'who'>);

function stack() {
  const store = memoryEntranceStore();
  let now = new Date(T);
  let n = 0;
  const calls = { assistants: 0, figure: 0 };
  const logs: unknown[][] = [];
  const catalogue: EntranceCatalogue = {
    views: async p => forWho(views, p),
    figures: async p => forWho(figures, p),
    figure: async (p, connector, area) => {
      calls.figure++;
      const offered = forWho(figures, p).some(f => f.connector === connector && f.area === area);
      return offered ? (values[`${connector}/${area}`] ?? null) : undefined;
    },
    actions: async p => forWho(actions, p),
    assistants: async p => {
      calls.assistants++;
      return { assistants: forWho(assistants, p), complete: true };
    },
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    names: {
      names: async ids => ({
        units: Object.fromEntries(ids.units.map(u => [u, `Enheten ${u}`])),
        groups: Object.fromEntries(ids.groups.map(g => [g, `Gruppen ${g}`])),
      }),
    },
    clock: () => now,
    ids: () => `e${++n}`,
    log: (...line) => logs.push(line),
  });
  let stepUps = 0;
  const persona = (
    id: string,
    name: string,
    unitId: string,
    role: 'manager' | 'employee',
    more: { capabilities?: string[]; groups?: string[]; assignments?: UserAssignment[] } = {},
  ): AuthenticatedContext => ({
    id,
    name,
    unitId,
    unitLabel: unitId,
    role,
    organisationId: 'org',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities: more.capabilities ?? [],
    ...(more.groups ? { groups: more.groups } : {}),
    ...(more.assignments ? { assignments: more.assignments } : {}),
    authorizationVersion: 'v1',
    sessionBinding: 'test',
    expiresAt: '2099-01-01T00:00:00.000Z',
    authorize: async () => {
      stepUps++;
      return { version: 'v1' };
    },
  });
  const people = {
    /** Holds `admin.entrances`. */
    mikael: persona('mikael', 'Mikael Lund', 'unit-it', 'employee', { capabilities: ['admin.entrances'] }),
    /** On the communication unit, which keeps the entrance once the editors are set. */
    karin: persona('karin', 'Karin Ek', 'unit-kommunikation', 'employee'),
    /** A manager on a school: a reader. */
    hillevi: persona('hillevi', 'Hillevi Berg', 'unit-skola', 'manager'),
    /** An employee in care: a reader with less to reach. */
    hassan: persona('hassan', 'Hassan Ali', 'unit-omsorg', 'employee'),
    /** In the communicators' group. */
    otto: persona('otto', 'Otto Ström', 'unit-omsorg', 'employee', { groups: ['ad:kommunikatorer'] }),
  };
  return {
    store,
    usecases,
    calls,
    logs,
    people,
    persona,
    stepUps: () => stepUps,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
type Stack = ReturnType<typeof stack>;

const section = (key: string, heading: string, items: EntranceItem[], line?: string): EntranceSection => ({
  key,
  heading,
  ...(line ? { line } : {}),
  items,
});
const phonebook: EntranceItem = {
  kind: 'view',
  key: 'telefonbok',
  capability: 'phonebook.search',
  line: 'Hitta en kollega.',
};
const errands: EntranceItem = { kind: 'view', key: 'arenden', capability: 'clew.errands' };
const sickView: EntranceItem = { kind: 'view', key: 'sjuk-vy', capability: 'qlik.sickleaveByUnit' };
const sickFigure: EntranceItem = { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sickleave' };
const openFigure: EntranceItem = { kind: 'figure', key: 'tillbud-siffra', connector: 'incidents', area: 'open' };
const report: EntranceItem = { kind: 'action', key: 'tillbud', capability: 'incidents.report', line: 'Anmäl en risk.' };
const hr: EntranceItem = { kind: 'assistant', key: 'hr', id: 'eneo:hr', line: 'Frågor om ledighet.' };
const plain: EntranceItem = { kind: 'assistant', key: 'klarsprak', id: 'eneo:plain' };
const media: EntranceItem = {
  kind: 'link',
  key: 'media',
  address: 'https://kompetens.example.se/kurs/media?vem=alla',
  name: 'När media hör av sig',
  line: 'En kort utbildning.',
};
const document = (overrides: Partial<EntranceDocument> = {}): EntranceDocument => ({
  name: 'Kommunikation',
  line: 'Verktyg och vägledning när du ska kommunicera.',
  audience: { mode: 'all' },
  views: [
    {
      key: 'medarbetare',
      name: 'Medarbetare',
      opensFirstFor: { mode: 'all' },
      sections: [section('planera', 'Planera', [phonebook, media], 'Förstå behovet.')],
    },
  ],
  ...overrides,
});
/** An entrance made by the administrator and kept by the communication unit. */
async function made(s: Stack, slug = 'kommunikation') {
  await s.usecases.create(s.people.mikael, { slug, name: 'Kommunikation' });
  return s.usecases.setEditors(s.people.mikael, slug, {
    editors: { mode: 'selected', units: ['unit-kommunikation'] },
    publishKept: false,
  });
}
/** Made, changed to `doc` by the administrator, who may place everything here, and published. */
async function published(s: Stack, doc: EntranceDocument, slug = 'kommunikation') {
  const view = await made(s, slug);
  const changed = await s.usecases.change(s.people.mikael, slug, { revision: view.revision, document: doc });
  return s.usecases.publish(s.people.mikael, slug, { revision: changed.revision });
}
const texts = [
  'Kommunikation',
  'Verktyg och vägledning',
  'Planera',
  'Förstå behovet',
  'Hitta en kollega',
  'När media',
  'kurs/media',
  'vem=alla',
];
const withoutText = (details: unknown) => {
  const json = JSON.stringify(details);
  for (const text of texts) expect(json).not.toContain(text);
};

describe('entrance.create', () => {
  test('admin.entrances makes an entrance with no view, kept by nobody else yet, after the step-up, with one audit row', async () => {
    const s = stack();
    const view = await s.usecases.create(s.people.mikael, { slug: 'kommunikation', name: '  Kommunikation ' });
    expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
    expect(view).toEqual({
      id: 'e1',
      slug: 'kommunikation',
      editors: { mode: 'selected' },
      publishKept: false,
      published: false,
      changed: true,
      updatedAt: T,
      publishedAt: null,
      draft: { name: 'Kommunikation', audience: { mode: 'all' }, views: [] },
      revision: 1,
      publishedRevision: null,
      mayPublish: true,
      mayManage: true,
      items: {},
      names: { units: {}, groups: {} },
    });
    expect(s.stepUps()).toBe(1);
    expect(s.store.audit).toEqual([
      {
        actor: 'person:mikael',
        action: 'entrance.create',
        subject: 'entrance:e1',
        details: { slug: 'kommunikation', revision: 1 },
      },
    ]);
    withoutText(s.store.audit);
  });
  test('without the capability it is refused before anything is asked or written', async () => {
    const s = stack();
    await expect(s.usecases.create(s.people.karin, { slug: 'kommunikation', name: 'Kommunikation' })).rejects.toThrow(
      ForbiddenError,
    );
    expect(s.stepUps()).toBe(0);
    expect(await s.store.list()).toEqual([]);
    expect(s.store.audit).toEqual([]);
  });
  test('an address name is taken once, and one with other characters or no name is refused, in Swedish', async () => {
    const s = stack();
    await s.usecases.create(s.people.mikael, { slug: 'kommunikation', name: 'Kommunikation' });
    await expect(s.usecases.create(s.people.mikael, { slug: 'kommunikation', name: 'Annan' })).rejects.toThrow(
      'Adressen används redan av en annan ingång.',
    );
    await expect(s.usecases.create(s.people.mikael, { slug: 'Kommunikation', name: 'Annan' })).rejects.toThrow(
      InputError,
    );
    await expect(s.usecases.create(s.people.mikael, { slug: 'chef', name: '   ' })).rejects.toThrow(
      'Ge ingången ett namn.',
    );
    expect((await s.store.list()).map(r => r.slug)).toEqual(['kommunikation']);
    expect(s.store.audit).toHaveLength(1);
  });
});

describe('entrance.change', () => {
  test('an editor replaces the draft against its revision; the audit row names kinds and references, never a text', async () => {
    const s = stack();
    const before = await made(s);
    const view = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    expect(view.revision).toBe(2);
    expect(view.draft).toEqual(document());
    expect(view.changed).toBe(true);
    expect(view.mayPublish).toBe(true);
    expect(view.mayManage).toBe(false);
    expect(view.items).toEqual({
      telefonbok: { resolves: true, name: 'Telefonbok', source: 'Telefonboken' },
      media: { resolves: true, name: 'När media hör av sig' },
    });
    const row = s.store.audit.at(-1)!;
    expect(row).toEqual({
      actor: 'person:karin',
      action: 'entrance.change',
      subject: 'entrance:e1',
      details: {
        revision: 2,
        kinds: ['link', 'view'],
        added: ['link:https://kompetens.example.se', 'view:phonebook.search'],
        removed: [],
        changed: [],
        parts: ['line', 'views', 'sections'],
        // A new view's audience is named, so what an editor's counts were taken over can be read back.
        opensFirstFor: { medarbetare: { mode: 'all' } },
      },
    });
    withoutText(row);
  });
  test('texts are kept trimmed and an empty line is not kept', async () => {
    const s = stack();
    const before = await made(s);
    const doc = document({ name: ' Kommunikation ', line: '   ' });
    doc.views[0]!.sections[0]!.items = [
      { ...phonebook, line: '  ' },
      { ...media, name: ' När media hör av sig ' },
    ];
    const view = await s.usecases.change(s.people.karin, 'kommunikation', { revision: before.revision, document: doc });
    const { line: _line, ...unlined } = phonebook;
    expect(view.draft.name).toBe('Kommunikation');
    expect(view.draft.line).toBeUndefined();
    expect(view.draft.views[0]!.sections[0]!.items).toEqual([unlined, media]);
  });
  test('a change made against a revision saved since is refused, and nothing is written', async () => {
    const s = stack();
    const before = await made(s);
    await s.usecases.change(s.people.karin, 'kommunikation', { revision: before.revision, document: document() });
    const audited = s.store.audit.length;
    await expect(
      s.usecases.change(s.people.mikael, 'kommunikation', {
        revision: before.revision,
        document: document({ name: 'Något annat' }),
      }),
    ).rejects.toThrow(EntranceConflictError);
    expect((await s.store.read('kommunikation'))!.draft.name).toBe('Kommunikation');
    expect((await s.store.read('kommunikation'))!.draftRevision).toBe(2);
    expect(s.store.audit).toHaveLength(audited);
  });
  test('a change that changes nothing writes nothing', async () => {
    const s = stack();
    const before = await made(s);
    const first = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    const audited = s.store.audit.length;
    const again = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: first.revision,
      document: document(),
    });
    expect(again.revision).toBe(first.revision);
    expect(s.store.audit).toHaveLength(audited);
  });
  test('a move, another line and a removal are said as references changed and removed', async () => {
    const s = stack();
    const before = await made(s);
    const first = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    const doc = document();
    doc.views[0]!.sections[0]!.items = [{ ...media, line: 'En annan rad.' }];
    await s.usecases.change(s.people.karin, 'kommunikation', { revision: first.revision, document: doc });
    expect(s.store.audit.at(-1)!.details).toEqual({
      revision: 3,
      kinds: ['link', 'view'],
      added: [],
      removed: ['view:phonebook.search'],
      changed: ['link:https://kompetens.example.se'],
      parts: [],
    });
  });
  test('someone who does not keep the entrance is answered exactly as for one nobody made', async () => {
    const s = stack();
    await made(s);
    for (const slug of ['kommunikation', 'ingen']) {
      const refusal = await s.usecases
        .change(s.people.hassan, slug, { revision: 1, document: document() })
        .catch((e: Error) => e);
      expect(refusal).toBeInstanceOf(UnknownEntranceError);
      expect((refusal as Error).message).toBe('Okänd adress.');
      expect(await s.usecases.draft(s.people.hassan, slug).catch((e: Error) => e.constructor)).toBe(
        UnknownEntranceError,
      );
      expect(await s.usecases.offers(s.people.hassan, slug).catch((e: Error) => e.constructor)).toBe(
        UnknownEntranceError,
      );
      expect(await s.usecases.publish(s.people.hassan, slug, { revision: 1 }).catch((e: Error) => e.constructor)).toBe(
        UnknownEntranceError,
      );
    }
    expect((await s.store.read('kommunikation'))!.draftRevision).toBe(1);
  });
  test('an editor may add only what they may use themselves, and keeps what someone else placed', async () => {
    const s = stack();
    const before = await made(s);
    // The administrator may use the sick-leave view and places it.
    const withSick = document();
    withSick.views[0]!.sections.push(section('lage', 'Läget', [sickView]));
    const placed = await s.usecases.change(s.people.mikael, 'kommunikation', {
      revision: before.revision,
      document: withSick,
    });
    // Karin may not use it: she is told it does not resolve for her, and may still change the rest around it.
    const draft = await s.usecases.draft(s.people.karin, 'kommunikation');
    expect(draft.items['sjuk-vy']).toEqual({ resolves: false });
    const kept = structuredClone(withSick);
    kept.views[0]!.sections[0]!.items.push(report);
    const changed = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: placed.revision,
      document: kept,
    });
    expect(changed.revision).toBe(placed.revision + 1);
    // What she may not use she may not add: the figure, the assistant the source lists for others.
    const audited = s.store.audit.length;
    for (const item of [sickFigure, hr]) {
      const more = structuredClone(kept);
      more.views[0]!.sections[0]!.items.push(item);
      await expect(
        s.usecases.change(s.people.karin, 'kommunikation', { revision: changed.revision, document: more }),
      ).rejects.toThrow(NOT_OFFERED);
    }
    expect(s.store.audit).toHaveLength(audited);
    expect((await s.store.read('kommunikation'))!.draftRevision).toBe(changed.revision);
  });
  test('a document the contract cannot say is wrong is refused in Swedish', async () => {
    const s = stack();
    const before = await made(s);
    const refused = async (doc: EntranceDocument, message: string) =>
      expect(
        s.usecases.change(s.people.mikael, 'kommunikation', { revision: before.revision, document: doc }),
      ).rejects.toThrow(message);
    await refused(document({ name: '  ' }), 'Ge ingången ett namn.');
    const fiveFigures = document();
    fiveFigures.views[0]!.sections = [
      section('a', 'A', [sickFigure, openFigure, { ...sickFigure, key: 'c' }]),
      section('b', 'B', [
        { ...openFigure, key: 'd' },
        { ...sickFigure, key: 'e' },
      ]),
    ];
    await refused(fiveFigures, 'En vy kan visa högst 4 siffror.');
    const twice = document();
    twice.views[0]!.sections[0]!.items.push({ ...report, key: 'telefonbok' });
    await refused(twice, 'Två delar av ingången har samma nyckel.');
    const unnamed = document();
    unnamed.views[0]!.sections[0]!.items = [{ ...media, name: ' ' }];
    await refused(unnamed, 'Ge varje länk ett namn.');
    expect(s.store.audit.map(a => a.action)).toEqual(['entrance.create', 'entrance.editors']);
  });
});

describe('entrance.publish', () => {
  test('an editor publishes the draft; a reader reads only what is published, never the draft', async () => {
    const s = stack();
    const before = await made(s);
    const changed = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    expect(await s.usecases.read(s.people.hillevi, 'kommunikation')).toBeUndefined();
    expect((await s.usecases.entrances(s.people.hillevi)).entrances).toEqual([]);
    const view = await s.usecases.publish(s.people.karin, 'kommunikation', { revision: changed.revision });
    expect(view).toMatchObject({ published: true, changed: false, publishedRevision: 2, revision: 2, publishedAt: T });
    const row = s.store.audit.at(-1)!;
    expect(row).toEqual({
      actor: 'person:karin',
      action: 'entrance.publish',
      subject: 'entrance:e1',
      details: {
        revision: 2,
        from: null,
        kinds: ['link', 'view'],
        added: ['link:https://kompetens.example.se', 'view:phonebook.search'],
        removed: [],
        changed: [],
        parts: ['name', 'line', 'audience', 'views', 'sections'],
        audience: { mode: 'all' },
        opensFirstFor: { medarbetare: { mode: 'all' } },
      },
    });
    withoutText(row);
    expect((await s.usecases.read(s.people.hillevi, 'kommunikation'))?.views[0]!.name).toBe('Medarbetare');
    // A change of the draft after it is not read by a reader until it is published.
    const renamed = document();
    renamed.views[0]!.name = 'Alla';
    const next = await s.usecases.change(s.people.karin, 'kommunikation', { revision: 2, document: renamed });
    expect(next).toMatchObject({ changed: true, revision: 3, publishedRevision: 2 });
    expect((await s.usecases.read(s.people.hillevi, 'kommunikation'))?.views[0]!.name).toBe('Medarbetare');
  });
  test('publishing kept to admin.entrances: an editor is refused and told why, an administrator publishes', async () => {
    const s = stack();
    const before = await made(s);
    await s.usecases.setEditors(s.people.mikael, 'kommunikation', {
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
      publishKept: true,
    });
    const changed = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    expect(changed.mayPublish).toBe(false);
    await expect(s.usecases.publish(s.people.karin, 'kommunikation', { revision: changed.revision })).rejects.toThrow(
      PUBLISH_KEPT,
    );
    expect((await s.store.read('kommunikation'))!.published).toBeNull();
    const view = await s.usecases.publish(s.people.mikael, 'kommunikation', { revision: changed.revision });
    expect(view.published).toBe(true);
    expect(s.store.audit.at(-1)!.actor).toBe('person:mikael');
  });
  test('a draft with no view, or a revision saved since, is not published; what is published already writes nothing', async () => {
    const s = stack();
    const before = await made(s);
    await expect(s.usecases.publish(s.people.karin, 'kommunikation', { revision: before.revision })).rejects.toThrow(
      'Ingången behöver minst en vy för att kunna publiceras.',
    );
    const changed = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: before.revision,
      document: document(),
    });
    await expect(s.usecases.publish(s.people.karin, 'kommunikation', { revision: before.revision })).rejects.toThrow(
      EntranceConflictError,
    );
    await s.usecases.publish(s.people.karin, 'kommunikation', { revision: changed.revision });
    const audited = s.store.audit.length;
    const again = await s.usecases.publish(s.people.karin, 'kommunikation', { revision: changed.revision });
    expect(again.publishedRevision).toBe(changed.revision);
    expect(s.store.audit).toHaveLength(audited);
  });
});

describe('entrance.editors', () => {
  test('admin.entrances sets who keeps the entrance, with the audit row of what it was and is', async () => {
    const s = stack();
    await s.usecases.create(s.people.mikael, { slug: 'kommunikation', name: 'Kommunikation' });
    expect((await s.usecases.list(s.people.karin)).entrances).toEqual([]);
    const view = await s.usecases.setEditors(s.people.mikael, 'kommunikation', {
      editors: { mode: 'selected', units: ['unit-kommunikation'], groups: ['ad:webbredaktionen'] },
      publishKept: true,
    });
    expect(view).toMatchObject({
      editors: { mode: 'selected', units: ['unit-kommunikation'], groups: ['ad:webbredaktionen'] },
      publishKept: true,
      names: {
        units: { 'unit-kommunikation': 'Enheten unit-kommunikation' },
        groups: { 'ad:webbredaktionen': 'Gruppen ad:webbredaktionen' },
      },
    });
    expect(s.store.audit.at(-1)).toEqual({
      actor: 'person:mikael',
      action: 'entrance.editors',
      subject: 'entrance:e1',
      details: {
        revision: 1,
        from: { editors: { mode: 'selected' }, publishKept: false },
        to: {
          editors: { mode: 'selected', units: ['unit-kommunikation'], groups: ['ad:webbredaktionen'] },
          publishKept: true,
        },
      },
    });
    expect((await s.usecases.list(s.people.karin)).entrances.map(e => e.slug)).toEqual(['kommunikation']);
  });
  test('an editor may not set the editors, and anyone else is answered as for an entrance nobody made', async () => {
    const s = stack();
    await made(s);
    const input = { editors: { mode: 'all' as const }, publishKept: false };
    await expect(s.usecases.setEditors(s.people.karin, 'kommunikation', input)).rejects.toThrow(ForbiddenError);
    await expect(s.usecases.setEditors(s.people.hassan, 'kommunikation', input)).rejects.toThrow(UnknownEntranceError);
    expect(s.store.audit.map(a => a.action)).toEqual(['entrance.create', 'entrance.editors']);
    // The same editors again change nothing and write nothing.
    await s.usecases.setEditors(s.people.mikael, 'kommunikation', {
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
      publishKept: false,
    });
    expect(s.store.audit).toHaveLength(2);
  });
});

describe('entrance.remove', () => {
  test('admin.entrances removes an entrance, draft and published, with its audit row; its address is unknown after', async () => {
    const s = stack();
    await published(s, document());
    await expect(s.usecases.remove(s.people.karin, 'kommunikation')).rejects.toThrow(ForbiddenError);
    await s.usecases.remove(s.people.mikael, 'kommunikation');
    expect(s.store.audit.at(-1)).toEqual({
      actor: 'person:mikael',
      action: 'entrance.remove',
      subject: 'entrance:e1',
      details: { slug: 'kommunikation', revision: 2, publishedRevision: 2, kinds: ['link', 'view'] },
    });
    expect(await s.usecases.read(s.people.hillevi, 'kommunikation')).toBeUndefined();
    expect((await s.usecases.list(s.people.mikael)).entrances).toEqual([]);
    await expect(s.usecases.remove(s.people.mikael, 'kommunikation')).rejects.toThrow(UnknownEntranceError);
  });
});

describe('a reader', () => {
  const managers = (): EntranceDocument => ({
    name: 'Chef',
    line: 'Läget på din enhet.',
    audience: { mode: 'selected', units: ['unit-skola', 'unit-omsorg'] },
    views: [
      {
        key: 'medarbetare',
        name: 'Medarbetare',
        opensFirstFor: { mode: 'all' },
        sections: [
          section('lage', 'Läget', [sickFigure, openFigure]),
          section('verktyg', 'Verktyg', [phonebook, sickView, errands, report, media], 'Det du gör.'),
          section('bara-sjuk', 'Bara sjukfrånvaro', [{ ...sickView, key: 'sjuk-vy-2' }]),
          section('assistenter', 'Fråga', [hr]),
        ],
      },
      {
        key: 'kommunikator',
        name: 'Kommunikatör',
        opensFirstFor: { mode: 'selected', groups: ['ad:kommunikatorer'] },
        sections: [section('kom', 'Kommunikatör', [plain, { ...phonebook, key: 'telefonbok-2' }])],
      },
    ],
  });
  test('outside the audience is answered exactly as for a name nobody made, on every read', async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    const asked = { ...s.calls };
    const outside = s.persona('ulla', 'Ulla Ny', 'unit-ekonomi', 'employee');
    for (const slug of ['chef', 'ingen', 'Not A Slug']) {
      expect(await s.usecases.read(outside, slug)).toBeUndefined();
      expect(await s.usecases.figure(outside, slug, 'sjuk')).toBeUndefined();
      expect(await s.usecases.assistants(outside, slug)).toBeUndefined();
    }
    expect((await s.usecases.entrances(outside)).entrances).toEqual([]);
    // Nothing was asked of a connected system for her.
    expect(s.calls).toEqual(asked);
  });
  test('the audience is the one rule: a unit reaches who belongs to it by a second assignment too (D160)', async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    const twoUnits = s.persona('sara', 'Sara Två', 'unit-ekonomi', 'employee', {
      assignments: [
        { unitId: 'unit-ekonomi', unitLabel: 'Ekonomi', role: 'employee' },
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'employee' },
      ],
    });
    expect((await s.usecases.read(twoUnits, 'chef'))?.name).toBe('Chef');
    expect((await s.usecases.entrances(twoUnits)).entrances).toEqual([
      { slug: 'chef', name: 'Chef', line: 'Läget på din enhet.' },
    ]);
  });
  test("each item is resolved for the reader with the source's name, the editor's line and where it opens; what resolves to nothing is not drawn", async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    const hillevi = await s.usecases.read(s.people.hillevi, 'chef');
    expect(checkContract(EntranceReadingSchema, hillevi)).toBe(true);
    expect(hillevi).toEqual({
      slug: 'chef',
      name: 'Chef',
      line: 'Läget på din enhet.',
      opensFirst: 'medarbetare',
      views: [
        {
          key: 'medarbetare',
          name: 'Medarbetare',
          sections: [
            {
              key: 'lage',
              heading: 'Läget',
              items: [
                {
                  kind: 'figure',
                  key: 'sjuk',
                  order: 0,
                  connector: 'qlik',
                  area: 'sickleave',
                  name: 'Sjukfrånvaro',
                  source: 'Beslutsstödet',
                },
                {
                  kind: 'figure',
                  key: 'tillbud-siffra',
                  order: 1,
                  connector: 'incidents',
                  area: 'open',
                  name: 'Öppna tillbud',
                  source: 'Avvikelsesystemet',
                },
              ],
            },
            {
              key: 'verktyg',
              heading: 'Verktyg',
              line: 'Det du gör.',
              items: [
                {
                  kind: 'view',
                  key: 'telefonbok',
                  order: 0,
                  capability: 'phonebook.search',
                  name: 'Telefonbok',
                  connector: 'phonebook',
                  source: 'Telefonboken',
                  line: 'Hitta en kollega.',
                  path: '/tools/phonebook.search',
                },
                {
                  kind: 'view',
                  key: 'sjuk-vy',
                  order: 1,
                  capability: 'qlik.sickleaveByUnit',
                  name: 'Sjukfrånvaro per enhet',
                  connector: 'qlik',
                  source: 'Beslutsstödet',
                  path: '/tools/qlik.sickleaveByUnit',
                },
                {
                  kind: 'view',
                  key: 'arenden',
                  order: 2,
                  capability: 'clew.errands',
                  name: 'Ärenden',
                  connector: 'clew',
                  source: 'Clew',
                  path: '/errands',
                },
                {
                  kind: 'action',
                  key: 'tillbud',
                  order: 3,
                  capability: 'incidents.report',
                  name: 'Rapportera tillbud',
                  connector: 'incidents',
                  source: 'Avvikelsesystemet',
                  line: 'Anmäl en risk.',
                },
                {
                  kind: 'link',
                  key: 'media',
                  order: 4,
                  address: 'https://kompetens.example.se/kurs/media?vem=alla',
                  name: 'När media hör av sig',
                  line: 'En kort utbildning.',
                },
              ],
            },
            {
              key: 'bara-sjuk',
              heading: 'Bara sjukfrånvaro',
              items: [
                {
                  kind: 'view',
                  key: 'sjuk-vy-2',
                  order: 0,
                  capability: 'qlik.sickleaveByUnit',
                  name: 'Sjukfrånvaro per enhet',
                  connector: 'qlik',
                  source: 'Beslutsstödet',
                  path: '/tools/qlik.sickleaveByUnit',
                },
              ],
            },
            // An assistant is read after the first answer: its section is here, waiting for it.
            { key: 'assistenter', heading: 'Fråga', items: [] },
          ],
        },
        {
          key: 'kommunikator',
          name: 'Kommunikatör',
          sections: [
            {
              key: 'kom',
              heading: 'Kommunikatör',
              items: [
                {
                  kind: 'view',
                  key: 'telefonbok-2',
                  order: 1,
                  capability: 'phonebook.search',
                  name: 'Telefonbok',
                  connector: 'phonebook',
                  source: 'Telefonboken',
                  line: 'Hitta en kollega.',
                  path: '/tools/phonebook.search',
                },
              ],
            },
          ],
        },
      ],
    });
    // Placing gives no access: Hassan is in the audience and is not offered the sick-leave view or figure, so he does
    // not get them, and the section that held only the view is not drawn for him.
    const hassan = (await s.usecases.read(s.people.hassan, 'chef'))!;
    const first = hassan.views[0]!;
    expect(first.sections.map(x => x.key)).toEqual(['lage', 'verktyg', 'assistenter']);
    expect(first.sections[0]!.items.map(i => i.key)).toEqual(['tillbud-siffra']);
    expect(first.sections[1]!.items.map(i => i.key)).toEqual(['telefonbok', 'arenden', 'tillbud', 'media']);
  });
  test("the view that opens first follows the reader's groups, a view for a group before the view for everyone", async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    expect((await s.usecases.read(s.people.otto, 'chef'))?.opensFirst).toBe('kommunikator');
    expect((await s.usecases.read(s.people.hassan, 'chef'))?.opensFirst).toBe('medarbetare');
    // With no view for everyone, the first view opens for whoever no view names.
    const s2 = stack();
    const doc = managers();
    doc.views[0]!.opensFirstFor = { mode: 'selected', roles: ['manager'] };
    await published(s2, doc, 'chef');
    expect((await s2.usecases.read(s2.people.hillevi, 'chef'))?.opensFirst).toBe('medarbetare');
    expect((await s2.usecases.read(s2.people.otto, 'chef'))?.opensFirst).toBe('kommunikator');
    expect((await s2.usecases.read(s2.people.hassan, 'chef'))?.opensFirst).toBe('medarbetare');
  });
  test('a reader with several assignments is told, for each of the session’s own, the view that opens first as that assignment alone (D167 item 6)', async () => {
    const s = stack();
    const doc = managers();
    // A view for managers, one for the care unit by unit, one for a group, one for everyone; every key the document's own.
    const own = (key: string) => [section(`${key}-s`, key, [{ ...media, key: `${key}-media` }])];
    doc.views = [
      {
        key: 'skolchef',
        name: 'Skolchef',
        opensFirstFor: { mode: 'selected', roles: ['manager'] },
        sections: own('a'),
      },
      {
        key: 'omsorg',
        name: 'Omsorg',
        opensFirstFor: { mode: 'selected', units: ['unit-omsorg'] },
        sections: own('b'),
      },
      doc.views[1]!,
      doc.views[0]!,
    ];
    await published(s, doc, 'chef');
    // A manager of the school who is also employed in care: as a whole the first view that names her opens; as each
    // assignment, the one for its role and its unit alone.
    const both = s.persona('vera', 'Vera Ek', 'unit-skola', 'manager', {
      assignments: [
        { unitId: 'unit-omsorg', unitLabel: 'Omsorgen', role: 'employee' },
        { unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' },
      ],
    });
    const reading = (await s.usecases.read(both, 'chef'))!;
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    expect(reading.opensFirst).toBe('skolchef');
    expect(reading.opensFirstAs).toEqual([
      { unitId: 'unit-omsorg', view: 'omsorg' },
      { unitId: 'unit-skola', view: 'skolchef' },
    ]);
    // A group is the person's whatever assignment she is taken as: a view for it stands before the others' for both.
    const inGroup = { ...both, groups: ['ad:kommunikatorer'] };
    doc.views = [doc.views[2]!, doc.views[0]!, doc.views[1]!, doc.views[3]!];
    const s2 = stack();
    await published(s2, doc, 'chef');
    expect((await s2.usecases.read(inGroup, 'chef'))!.opensFirstAs).toEqual([
      { unitId: 'unit-omsorg', view: 'kommunikator' },
      { unitId: 'unit-skola', view: 'kommunikator' },
    ]);
    // What she is offered is her whole authority, the same in every view: the narrowing decides only what opens first.
    const views = (r: typeof reading) => r.views.map(v => v.sections.flatMap(x => x.items.map(i => i.key)));
    expect(views(reading)).toEqual(views((await s.usecases.read({ ...both, assignments: undefined }, 'chef'))!));
    // One assignment, or none beyond the unit and the role: nothing to choose between, and no `opensFirstAs`.
    expect(await s.usecases.read(s.people.hillevi, 'chef')).not.toHaveProperty('opensFirstAs');
    expect(
      await s.usecases.read(
        { ...both, assignments: [{ unitId: 'unit-skola', unitLabel: 'Skolan', role: 'manager' }] },
        'chef',
      ),
    ).not.toHaveProperty('opensFirstAs');
    // Reading writes nothing: the choice is the browser's, and no row is audited for it.
    const audited = s.store.audit.length;
    await s.usecases.read(both, 'chef');
    expect(s.store.audit.length).toBe(audited);
  });
  test("one placed figure's value is read by itself, with the time Clew read it; any other key is unknown", async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    const value = await s.usecases.figure(s.people.hillevi, 'chef', 'sjuk');
    expect(checkContract(EntranceFigureValueSchema, value)).toBe(true);
    expect(value).toEqual({ figure: { ...values['qlik/sickleave']!, observedAt: T } });
    // A system that did not answer is the one warning figure, without a time it was read.
    expect(await s.usecases.figure(s.people.hillevi, 'chef', 'tillbud-siffra')).toEqual({
      figure: values['incidents/open']!,
    });
    // A figure the reader may not be shown, a key that is no figure, and a key nobody placed: all unknown.
    expect(await s.usecases.figure(s.people.hassan, 'chef', 'sjuk')).toBeUndefined();
    expect(await s.usecases.figure(s.people.hillevi, 'chef', 'telefonbok')).toBeUndefined();
    expect(await s.usecases.figure(s.people.hillevi, 'chef', 'ingen')).toBeUndefined();
  });
  test('the assistants the reader may ask, each where it is drawn, asked once and kept for a short time', async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    const before = s.calls.assistants;
    const answer = await s.usecases.assistants(s.people.hillevi, 'chef');
    expect(checkContract(EntranceAssistantsSchema, answer)).toBe(true);
    expect(answer).toEqual({
      assistants: [
        {
          kind: 'assistant',
          key: 'hr',
          view: 'medarbetare',
          section: 'assistenter',
          order: 0,
          id: 'eneo:hr',
          name: 'HR-assistenten',
          connector: 'eneo',
          source: 'Eneo',
          line: 'Frågor om ledighet.',
        },
        {
          kind: 'assistant',
          key: 'klarsprak',
          view: 'kommunikator',
          section: 'kom',
          order: 0,
          id: 'eneo:plain',
          name: 'Klarspråksassistenten',
          connector: 'eneo',
          source: 'Eneo',
        },
      ],
    });
    await s.usecases.assistants(s.people.hillevi, 'chef');
    expect(s.calls.assistants).toBe(before + 1);
    s.advance(ASSISTANTS_KEPT_MS + 1);
    await s.usecases.assistants(s.people.hillevi, 'chef');
    expect(s.calls.assistants).toBe(before + 2);
    // Hassan is listed the plain-language assistant alone.
    expect((await s.usecases.assistants(s.people.hassan, 'chef'))?.assistants.map(a => a.id)).toEqual(['eneo:plain']);
    // An entrance without an assistant asks nobody.
    const s2 = stack();
    await published(s2, document());
    expect(await s2.usecases.assistants(s2.people.hillevi, 'kommunikation')).toEqual({ assistants: [] });
    expect(s2.calls.assistants).toBe(0);
  });
  test('the entrances a reader may read, by name, published only', async () => {
    const s = stack();
    await published(s, managers(), 'chef');
    await published(s, document(), 'kommunikation');
    await made(s, 'utveckling');
    const listing = await s.usecases.entrances(s.people.hillevi);
    expect(checkContract(EntranceListingSchema, listing)).toBe(true);
    expect(listing.entrances).toEqual([
      { slug: 'chef', name: 'Chef', line: 'Läget på din enhet.' },
      { slug: 'kommunikation', name: 'Kommunikation', line: 'Verktyg och vägledning när du ska kommunicera.' },
    ]);
  });
});

describe("a card's owner and state (D167 item 7)", () => {
  const owned = (): EntranceDocument => ({
    name: 'Chef',
    audience: { mode: 'selected', units: ['unit-skola', 'unit-omsorg'] },
    views: [
      {
        key: 'medarbetare',
        name: 'Medarbetare',
        opensFirstFor: { mode: 'all' },
        sections: [
          section('verktyg', 'Verktyg', [
            { ...phonebook, owner: '  IT-avdelningen ', state: 'new' },
            { ...report, state: 'coming' },
            { ...media, owner: 'Kommunikation' },
            { ...sickView, owner: '   ' },
          ]),
          section('fraga', 'Fråga', [{ ...hr, owner: 'HR-avdelningen', state: 'coming' }]),
        ],
      },
    ],
  });
  test('kept trimmed, an empty owner not kept; the change’s audit row says both for each card whose fields changed', async () => {
    const s = stack();
    const before = await made(s);
    const view = await s.usecases.change(s.people.mikael, 'kommunikation', {
      revision: before.revision,
      document: owned(),
    });
    expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
    expect(view.draft.views[0]!.sections[0]!.items).toEqual([
      { ...phonebook, owner: 'IT-avdelningen', state: 'new' },
      { ...report, state: 'coming' },
      { ...media, owner: 'Kommunikation' },
      sickView,
    ]);
    expect(s.store.audit.at(-1)!.details).toMatchObject({
      revision: 2,
      presentation: [
        { ref: 'action:incidents.report', owner: null, state: 'coming' },
        { ref: 'assistant:eneo:hr', owner: 'HR-avdelningen', state: 'coming' },
        { ref: 'link:https://kompetens.example.se', owner: 'Kommunikation', state: null },
        { ref: 'view:phonebook.search', owner: 'IT-avdelningen', state: 'new' },
      ],
    });
    // Cleared and changed: the row says the two as they are now, for those cards alone; one that kept its two is not named.
    const next = owned();
    next.views[0]!.sections[0]!.items = [
      { ...phonebook, state: 'new' },
      { ...report, state: 'new' },
      { ...media, owner: 'Kommunikation' },
      sickView,
    ];
    await s.usecases.change(s.people.mikael, 'kommunikation', { revision: view.revision, document: next });
    const row = s.store.audit.at(-1)!;
    expect(row.action).toBe('entrance.change');
    expect(row.details).toMatchObject({
      revision: 3,
      changed: ['action:incidents.report', 'view:phonebook.search'],
      presentation: [
        { ref: 'action:incidents.report', owner: null, state: 'new' },
        { ref: 'view:phonebook.search', owner: null, state: 'new' },
      ],
    });
    // A change that leaves every owner and state as they were has no `presentation`.
    const renamed = { ...next, name: 'Chefer' };
    await s.usecases.change(s.people.mikael, 'kommunikation', { revision: 3, document: renamed });
    expect(s.store.audit.at(-1)!.details).not.toHaveProperty('presentation');
  });
  test('an owner of more than one line, and a state outside the closed list, are refused in Swedish', async () => {
    const s = stack();
    const before = await made(s);
    const broken = owned();
    broken.views[0]!.sections[0]!.items = [{ ...phonebook, owner: 'IT\navdelningen' }];
    await expect(
      s.usecases.change(s.people.mikael, 'kommunikation', { revision: before.revision, document: broken }),
    ).rejects.toThrow('Skriv ägaren på en rad, utan radbrytningar.');
    const unknown = owned();
    unknown.views[0]!.sections[0]!.items = [{ ...phonebook, state: 'old' } as unknown as EntranceItem];
    await expect(
      s.usecases.change(s.people.mikael, 'kommunikation', { revision: before.revision, document: unknown }),
    ).rejects.toThrow(InputError);
    const long = owned();
    long.views[0]!.sections[0]!.items = [{ ...phonebook, owner: 'x'.repeat(ENTRANCE_OWNER_MAX + 1) }];
    await expect(
      s.usecases.change(s.people.mikael, 'kommunikation', { revision: before.revision, document: long }),
    ).rejects.toThrow(InputError);
    expect(s.store.audit.filter(row => row.action === 'entrance.change')).toEqual([]);
  });
  test('the reader’s items carry both, a coming one too: the audience rule alone decides who sees a card', async () => {
    const s = stack();
    await published(s, owned(), 'chef');
    const reading = await s.usecases.read(s.people.hillevi, 'chef');
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    const items = reading!.views[0]!.sections[0]!.items;
    expect(items.map(i => [i.key, 'owner' in i ? i.owner : undefined, 'state' in i ? i.state : undefined])).toEqual([
      ['telefonbok', 'IT-avdelningen', 'new'],
      ['tillbud', undefined, 'coming'],
      ['media', 'Kommunikation', undefined],
      ['sjuk-vy', undefined, undefined],
    ]);
    const assistants = await s.usecases.assistants(s.people.hillevi, 'chef');
    expect(checkContract(EntranceAssistantsSchema, assistants)).toBe(true);
    expect(assistants!.assistants[0]).toMatchObject({ key: 'hr', owner: 'HR-avdelningen', state: 'coming' });
    // Someone outside the audience gets nothing, coming or not.
    const outside = s.persona('ulla', 'Ulla Ny', 'unit-ekonomi', 'employee');
    expect(await s.usecases.read(outside, 'chef')).toBeUndefined();
  });
});

describe('an editor', () => {
  test('is offered what they may use themselves, and an assistant is for its source to decide', async () => {
    const s = stack();
    await made(s);
    const karin = await s.usecases.offers(s.people.karin, 'kommunikation');
    expect(checkContract(EntranceOffersSchema, karin)).toBe(true);
    expect(karin.offers).toEqual([
      {
        kind: 'view',
        ref: 'view:phonebook.search',
        capability: 'phonebook.search',
        name: 'Telefonbok',
        description: 'Söker i kommunens telefonbok.',
        connector: 'phonebook',
        source: 'Telefonboken',
      },
      {
        kind: 'view',
        ref: 'view:clew.errands',
        capability: 'clew.errands',
        name: 'Ärenden',
        connector: 'clew',
        source: 'Clew',
      },
      {
        kind: 'figure',
        ref: 'figure:incidents/open',
        area: 'open',
        name: 'Öppna tillbud',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
      },
      {
        kind: 'action',
        ref: 'action:incidents.report',
        capability: 'incidents.report',
        name: 'Rapportera tillbud',
        description: 'Anmäl en händelse eller en risk.',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
      },
      {
        kind: 'assistant',
        ref: 'assistant:eneo:plain',
        id: 'eneo:plain',
        name: 'Klarspråksassistenten',
        connector: 'eneo',
        source: 'Eneo',
        offered: 'source-decides',
      },
    ]);
    // The reference an offer carries is the one an item placing it has.
    expect(karin.offers.map(o => o.ref)).toContain(entranceItemRef(phonebook));
    // The administrator is offered what they may use, which is more.
    const mikael = await s.usecases.offers(s.people.mikael, 'kommunikation');
    expect(mikael.offers.map(o => o.ref)).toEqual([
      'view:phonebook.search',
      'view:qlik.sickleaveByUnit',
      'view:clew.errands',
      'figure:qlik/sickleave',
      'figure:incidents/open',
      'action:incidents.report',
      'assistant:eneo:hr',
      'assistant:eneo:plain',
    ]);
  });
  test('the list holds the entrances the person keeps, every one for admin.entrances, with the names of their audiences', async () => {
    const s = stack();
    await published(s, document(), 'kommunikation');
    await s.usecases.create(s.people.mikael, { slug: 'chef', name: 'Chef' });
    const all = await s.usecases.list(s.people.mikael);
    expect(checkContract(EntranceAdminListSchema, all)).toBe(true);
    expect(all.mayCreate).toBe(true);
    expect(all.entrances).toEqual([
      {
        id: 'e2',
        slug: 'chef',
        editors: { mode: 'selected' },
        publishKept: false,
        published: false,
        changed: true,
        updatedAt: T,
        publishedAt: null,
        name: 'Chef',
        views: [],
        counts: { view: 0, figure: 0, assistant: 0, action: 0, link: 0, page: 0, tool: 0 },
      },
      {
        id: 'e1',
        slug: 'kommunikation',
        editors: { mode: 'selected', units: ['unit-kommunikation'] },
        publishKept: false,
        published: true,
        changed: false,
        updatedAt: T,
        publishedAt: T,
        name: 'Kommunikation',
        line: 'Verktyg och vägledning när du ska kommunicera.',
        views: ['Medarbetare'],
        counts: { view: 1, figure: 0, assistant: 0, action: 0, link: 1, page: 0, tool: 0 },
      },
    ]);
    expect(all.names).toEqual({ units: { 'unit-kommunikation': 'Enheten unit-kommunikation' }, groups: {} });
    const karin = await s.usecases.list(s.people.karin);
    expect(karin.mayCreate).toBe(false);
    expect(karin.entrances.map(e => e.slug)).toEqual(['kommunikation']);
    expect(await s.usecases.list(s.people.hassan)).toEqual({
      entrances: [],
      mayCreate: false,
      names: { units: {}, groups: {} },
    });
  });
  test('a published document that no longer fits the contract is not drawn, and the log says which entrance', async () => {
    const s = stack();
    await published(s, document());
    const stored = (await s.store.read('kommunikation'))!;
    await s.store.transaction(tx =>
      tx.write({ ...stored, published: { ...stored.published!, views: 'broken' as never } }),
    );
    expect(await s.usecases.read(s.people.hillevi, 'kommunikation')).toBeUndefined();
    expect(s.logs).toEqual([['a published entrance does not fit the contract and is not drawn', { entrance: 'e1' }]]);
  });
});

describe("an editor's check names what they may not use, where they may know of its connector (D23)", () => {
  /**
   * The HR and communication fixtures in a registry of the test's own, which names what an item points at
   * (`registryItemNames`); a catalogue that lets only the administrator use anything, so every item is placed by them
   * and none resolves for the editor reading the draft, an employee on the communication unit.
   */
  function named() {
    const registry = new Registry();
    for (const c of fixtureConnectors({ only: ['hr', 'communication'] }).connectors) registry.register(c);
    const forMikael =
      <T>(things: T[]) =>
      (p: AuthenticatedContext) =>
        p.id === 'mikael' ? things : [];
    const catalogue: EntranceCatalogue = {
      views: async p =>
        forMikael(
          ['hr.leaveRequests', 'hr.rehabRoutine', 'communication.notices', 'hr.gone'].map(capability => ({
            capability,
            name: capability,
            connector: capability.split('.')[0]!,
            source: 'Källan',
          })),
        )(p),
      figures: async p =>
        forMikael([
          { connector: 'hr', area: 'employees', name: 'Medarbetare', source: 'Personalsystemet' },
          { connector: 'hr', area: 'gone', name: 'Borta', source: 'Personalsystemet' },
        ])(p),
      figure: async () => null,
      actions: async p =>
        forMikael([{ capability: 'hr.bookTalk', name: 'Boka samtalet', connector: 'hr', source: 'Personalsystemet' }])(
          p,
        ),
      assistants: async p => ({
        assistants: forMikael([{ id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' }])(p),
        complete: true,
      }),
      placedTools: async (p, ids) => ({
        tools: forMikael([
          {
            id: 'communication:mailing',
            connector: 'communication',
            tool: 'mailing',
            name: 'Utskick',
            model: false,
            kept: false,
            source: 'Kommunikation',
          },
        ])(p).filter(t => ids.includes(t.id)),
        complete: true,
      }),
      named: registryItemNames(registry),
      inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
    };
    let n = 0;
    const s = stack();
    const usecases = entranceUsecases({
      checks: compiledChecks(),
      store: memoryEntranceStore(),
      catalogue,
      clock: () => new Date(T),
      ids: () => `e${++n}`,
    });
    const items: EntranceItem[] = [
      { kind: 'view', key: 'ledighet', capability: 'hr.leaveRequests' },
      { kind: 'view', key: 'rehab', capability: 'hr.rehabRoutine' },
      { kind: 'figure', key: 'medarbetare', connector: 'hr', area: 'employees' },
      { kind: 'action', key: 'samtal', capability: 'hr.bookTalk' },
      { kind: 'view', key: 'viktigt', capability: 'communication.notices' },
      { kind: 'view', key: 'borta', capability: 'hr.gone' },
      { kind: 'figure', key: 'borta-siffra', connector: 'hr', area: 'gone' },
      { kind: 'assistant', key: 'hr-assistent', id: 'eneo:hr' },
      { kind: 'tool', key: 'utskick', id: 'communication:mailing' },
    ];
    const checked = async () => {
      await usecases.create(s.people.mikael, { slug: 'chef', name: 'Chef' });
      const made = await usecases.setEditors(s.people.mikael, 'chef', {
        editors: { mode: 'selected', units: ['unit-kommunikation'] },
        publishKept: false,
      });
      const saved = await usecases.change(s.people.mikael, 'chef', {
        revision: made.revision,
        document: document({
          views: [
            {
              key: 'chef',
              name: 'Chef',
              opensFirstFor: { mode: 'all' },
              sections: [section('verktyg', 'Verktyg', items)],
            },
          ],
        }),
      });
      expect(saved.items.ledighet).toEqual({ resolves: true, name: 'hr.leaveRequests', source: 'Källan' });
      const view = await usecases.draft(s.people.karin, 'chef');
      expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
      return view.items;
    };
    return { registry, checked };
  }
  const nameless = { resolves: false };

  test("a view, a figure or an action out of the editor's scope is named by its title and system, and still does not resolve", async () => {
    const t = named();
    const checks = await t.checked();
    expect(checks.ledighet).toEqual({ resolves: false, name: 'Ledighetsansökningar', source: 'Personalsystemet' });
    // A view is named by its menu row where it has one, as it is where it resolves.
    expect(checks.rehab).toEqual({ resolves: false, name: 'Rehabrutinen', source: 'Personalsystemet' });
    expect(checks.medarbetare).toEqual({ resolves: false, name: 'Medarbetare', source: 'Personalsystemet' });
    expect(checks.samtal).toEqual({ resolves: false, name: 'Boka samtalet', source: 'Personalsystemet' });
    expect(checks.viktigt).toEqual({ resolves: false, name: 'Viktigt nu', source: 'Kommunikation' });
  });

  test('a connector the editor is outside the audience of names nothing beyond the id the document holds', async () => {
    const t = named();
    t.registry.govern('communication', {
      ...t.registry.governance('communication'),
      audience: { mode: 'selected', units: ['unit-skola'] },
    });
    const checks = await t.checked();
    expect(checks.viktigt).toEqual(nameless);
    expect(checks.ledighet).toMatchObject({ name: 'Ledighetsansökningar' });
  });

  test('a connector switched off or removed, and a capability or an area its manifest no longer has, name nothing', async () => {
    const t = named();
    t.registry.govern('hr', { ...t.registry.governance('hr'), state: 'disabled' });
    const checks = await t.checked();
    for (const key of ['ledighet', 'rehab', 'medarbetare', 'samtal', 'borta', 'borta-siffra'])
      expect(checks[key]).toEqual(nameless);
    const u = named();
    u.registry.unregister('communication');
    const after = await u.checked();
    expect(after.viktigt).toEqual(nameless);
    expect(after.borta).toEqual(nameless);
    expect(after['borta-siffra']).toEqual(nameless);
  });

  test('an assistant or a tool its source does not list for the editor names nothing', async () => {
    const t = named();
    const checks = await t.checked();
    expect(checks['hr-assistent']).toEqual(nameless);
    expect(checks.utskick).toEqual(nameless);
  });
});
