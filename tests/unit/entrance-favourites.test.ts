import { entranceEditorSettings } from '@clew/contracts/entrances';
import { describe, expect, test } from 'bun:test';
import type { AuthenticatedContext } from '@clew/contracts';
import { checkContract } from '@clew/contracts';
import {
  EntranceAdminViewSchema,
  EntranceOverviewSchema,
  EntranceReadingSchema,
  FAVOURITES_KEPT_MAX,
  FAVOURITES_MAX,
  FavouriteSourcesAnswerSchema,
  FavouriteStarredSchema,
  FavouritesAnswerSchema,
  type FavouriteCard,
  type EntranceDocument,
  type EntranceItem,
  type EntranceReadItem,
} from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { InputError } from '../../apps/server/src/context';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { compiledChecks } from '../../apps/server/src/modules/entrances/adapters/checks';
import type {
  CatalogueAssistant,
  CatalogueTool,
  CatalogueView,
  EntranceCatalogue,
  EntranceStore,
} from '../../apps/server/src/modules/entrances/ports';
import {
  ASSISTANTS_KEPT_MS,
  EDITORS_NAMED,
  FAVOURITES_FULL,
  FAVOURITE_NOT_PLACED,
  FAVOURITE_NOT_READABLE,
  RESERVED_ADDRESS,
  UnknownEntranceError,
  entranceUsecases,
} from '../../apps/server/src/modules/entrances/usecases';

/**
 * A person's stars on things of an entrance, "Mina verktyg" on their Start (2026-12-04), and an entrance made with its
 * readers, its editors and its first view, on the memory store and a catalogue of the test's own. A star is kept as the
 * entrance and the thing's reference and resolved for the person whenever it is read, by the checks the entrance's own
 * read makes, so starring gives no access; only what is placed in the published entrance's views and resolves for the
 * person may be starred, and anything else is answered as for an address nobody made. Every change writes its audit row
 * in its transaction, naming the entrance and the kind of the thing, never a text.
 */
const T = '2026-12-04T08:00:00.000Z';
const views: CatalogueView[] = [
  { capability: 'phonebook.search', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken' },
  { capability: 'qlik.sickleaveByUnit', name: 'Sjukfrånvaro per enhet', connector: 'qlik', source: 'Beslutsstödet' },
  { capability: 'clew.errands', name: 'Ärenden', connector: 'clew', source: 'Clew', page: '/errands' },
];
const assistant: CatalogueAssistant = { id: 'eneo:hr', name: 'HR-assistenten', connector: 'eneo', source: 'Eneo' };
const mailing: CatalogueTool = {
  id: 'communication:mailing',
  connector: 'communication',
  tool: 'mailing',
  name: 'Utskick',
  description: 'Ett brev till hushållen.',
  model: false,
  kept: false,
  source: 'Kommunikation',
};
/** Who may use what, by reference and person id; a thing named nowhere here is everyone's. */
const initialAccess = (): Record<string, string[]> => ({
  'view:qlik.sickleaveByUnit': ['hillevi', 'mikael'],
  'figure:qlik/sickleave': ['hillevi', 'mikael'],
  'assistant:eneo:hr': ['hillevi', 'mikael'],
  'tool:communication:mailing': ['hillevi', 'mikael', 'karin'],
});

function stack() {
  const memory = memoryEntranceStore();
  const reads = { published: 0, outlines: 0 };
  /**
   * What the test makes happen around a transaction: a write of its own committed just before the next one begins (a
   * race), and an audit row of an action after which the transaction throws (a failure after the row).
   */
  const hooks: { before?: () => Promise<unknown>; failAfter?: string } = {};
  // The store as the use cases see it, counting each whole published document and each outline read.
  const store: EntranceStore = {
    ...memory,
    published: async slug => {
      reads.published++;
      return memory.published(slug);
    },
    outlines: async ids => {
      reads.outlines++;
      return memory.outlines(ids);
    },
    transaction: async fn => {
      const before = hooks.before;
      delete hooks.before;
      await before?.();
      return memory.transaction(tx =>
        fn({
          ...tx,
          audit: async entry => {
            await tx.audit(entry);
            if (entry.action === hooks.failAfter) throw new Error('A write after the audit row failed.');
          },
        }),
      );
    },
  };
  /**
   * How the sources answer: a gate they wait for before answering (a slow source; never opened, one that does not
   * answer), and whether every source answered.
   */
  const sources: { gate?: Promise<void>; complete: boolean } = { complete: true };
  const access = initialAccess();
  const may = (ref: string, p: AuthenticatedContext) => !access[ref] || access[ref]!.includes(p.id);
  const calls = { views: 0, assistants: 0, placedTools: 0 };
  const catalogue: EntranceCatalogue = {
    views: async p => {
      calls.views++;
      return views.filter(v => may('view:' + v.capability, p));
    },
    figures: async p =>
      may('figure:qlik/sickleave', p)
        ? [{ connector: 'qlik', area: 'sickleave', name: 'Sjukfrånvaro', source: 'Beslutsstödet' }]
        : [],
    figure: async (p, connector, area) =>
      connector === 'qlik' && area === 'sickleave' && may('figure:qlik/sickleave', p)
        ? { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn' }
        : undefined,
    actions: async () => [
      {
        capability: 'incidents.report',
        name: 'Rapportera tillbud',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
      },
    ],
    assistants: async p => {
      calls.assistants++;
      await sources.gate;
      return sources.complete
        ? { assistants: may('assistant:eneo:hr', p) ? [assistant] : [], complete: true }
        : { assistants: [], complete: false };
    },
    placedTools: async (p, ids) => {
      calls.placedTools++;
      await sources.gate;
      return sources.complete
        ? { tools: ids.includes(mailing.id) && may('tool:' + mailing.id, p) ? [mailing] : [], complete: true }
        : { tools: [], complete: false };
    },
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  let n = 0;
  let stepUps = 0;
  let now = new Date(T);
  const usecases = entranceUsecases({
    checks: compiledChecks(),
    store,
    catalogue,
    clock: () => now,
    ids: () => `e${++n}`,
  });
  const persona = (id: string, unitId: string, capabilities: string[] = []): AuthenticatedContext => ({
    id,
    name: id,
    unitId,
    unitLabel: unitId,
    role: 'employee',
    organisationId: 'org',
    principal: { id: 'person:' + id, kind: 'person' },
    capabilities,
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
    mikael: persona('mikael', 'unit-it', ['admin.entrances']),
    /** On the communication unit, which keeps the entrance. */
    karin: persona('karin', 'unit-kommunikation'),
    /** A reader on a school. */
    hillevi: persona('hillevi', 'unit-skola'),
    /** A reader in care, with less to reach. */
    hassan: persona('hassan', 'unit-omsorg'),
    /** Outside the entrance's audience. */
    ulla: persona('ulla', 'unit-ekonomi'),
  };
  return {
    memory,
    usecases,
    people,
    persona,
    access,
    calls,
    reads,
    hooks,
    sources,
    stepUps: () => stepUps,
    advance: (ms: number) => {
      now = new Date(now.getTime() + ms);
    },
  };
}
type Stack = ReturnType<typeof stack>;

const phonebook: EntranceItem = {
  kind: 'view',
  key: 'telefonbok',
  capability: 'phonebook.search',
  line: 'Hitta en kollega.',
};
const sickView: EntranceItem = { kind: 'view', key: 'sjuk-vy', capability: 'qlik.sickleaveByUnit' };
const sickFigure: EntranceItem = { kind: 'figure', key: 'sjuk', connector: 'qlik', area: 'sickleave' };
const report: EntranceItem = { kind: 'action', key: 'tillbud', capability: 'incidents.report' };
const media: EntranceItem = {
  kind: 'link',
  key: 'media',
  address: 'https://kompetens.example.se/kurs/media?vem=alla',
  name: 'När media hör av sig',
};
const guide: EntranceItem = { kind: 'page', key: 'till-sidan', page: 'sidan', line: 'Så gör du.' };
const hr: EntranceItem = { kind: 'assistant', key: 'hr', id: 'eneo:hr', line: 'Frågor om ledighet.' };
const utskick: EntranceItem = { kind: 'tool', key: 'utskick', id: 'communication:mailing', line: 'Gör ett brev.' };
const REF = {
  phonebook: 'view:phonebook.search',
  sickView: 'view:qlik.sickleaveByUnit',
  sickFigure: 'figure:qlik/sickleave',
  report: 'action:incidents.report',
  media: 'link:https://kompetens.example.se/kurs/media?vem=alla',
  guide: 'page:sidan',
  hr: 'assistant:eneo:hr',
  utskick: 'tool:communication:mailing',
  errands: 'view:clew.errands',
};
/** The managers' entrance: every kind of thing, a second placement of the phone book, and errands on a page alone. */
const chef = (overrides: Partial<EntranceDocument> = {}): EntranceDocument => ({
  name: 'Chef',
  line: 'Läget på din enhet.',
  audience: { mode: 'selected', units: ['unit-skola', 'unit-omsorg', 'unit-kommunikation'] },
  views: [
    {
      key: 'medarbetare',
      name: 'Medarbetare',
      opensFirstFor: { mode: 'all' },
      sections: [
        { key: 'lage', heading: 'Läget', items: [sickFigure] },
        { key: 'verktyg', heading: 'Verktyg', items: [phonebook, sickView, report, media, guide] },
        { key: 'fraga', heading: 'Fråga', items: [hr, utskick] },
      ],
    },
    {
      key: 'kommunikator',
      name: 'Kommunikatör',
      opensFirstFor: { mode: 'selected', groups: ['ad:kommunikatorer'] },
      sections: [
        { key: 'kom', heading: 'Kommunikatör', items: [{ ...phonebook, key: 'telefonbok-2', line: 'En annan rad.' }] },
      ],
    },
  ],
  pages: [
    {
      key: 'sidan',
      slug: 'sa-gor-du',
      title: 'Så gör du',
      blocks: [
        { kind: 'text', id: 'inledning', text: 'Hej.' },
        {
          kind: 'cards',
          id: 'vidare',
          cards: [{ id: 'till-arenden', item: { kind: 'view', key: 'kort-arenden', capability: 'clew.errands' } }],
        },
      ],
    },
  ],
  ...overrides,
});
/** Made by the administrator, kept by the communication unit, changed to `doc` and published. */
async function published(s: Stack, doc: EntranceDocument = chef(), slug = 'chef') {
  const made = await s.usecases.create(s.people.mikael, {
    slug,
    name: doc.name,
    editors: { mode: 'selected', units: ['unit-kommunikation'] },
  });
  const changed = await s.usecases.change(s.people.mikael, slug, {
    id: made.id,
    revision: made.revision,
    document: doc,
  });
  return s.usecases.publish(s.people.mikael, slug, { id: changed.id, revision: changed.revision });
}
/** The administrator's change of the published entrance: changed to `doc` and published again. */
async function republish(s: Stack, doc: EntranceDocument, slug = 'chef') {
  const draft = await s.usecases.draft(s.people.mikael, slug);
  const changed = await s.usecases.change(s.people.mikael, slug, {
    id: draft.id,
    revision: draft.revision,
    document: doc,
  });
  return s.usecases.publish(s.people.mikael, slug, { id: changed.id, revision: changed.revision });
}
const star = (s: Stack, who: AuthenticatedContext, ref: string, entrance = 'chef') =>
  s.usecases.setFavourite(who, { entrance, ref, starred: true });
const unstar = (s: Stack, who: AuthenticatedContext, ref: string, entrance = 'chef') =>
  s.usecases.setFavourite(who, { entrance, ref, starred: false });
const texts = ['Chef', 'Läget', 'Telefonbok', 'Hitta en kollega', 'När media', 'kurs/media', 'vem=alla', 'Så gör du'];
const withoutText = (details: unknown) => {
  const json = JSON.stringify(details);
  for (const text of texts) expect(json).not.toContain(text);
};
const since = (s: Stack, from: number) => s.memory.audit.slice(from);

describe('favourite.add', () => {
  test('a reader stars a thing of the entrance after the step-up; the row names the entrance and its kind, never a text', async () => {
    const s = stack();
    await published(s);
    const audited = s.memory.audit.length;
    const stepUps = s.stepUps();
    const answer = await star(s, s.people.hillevi, REF.phonebook);
    expect(checkContract(FavouriteStarredSchema, answer)).toBe(true);
    expect(answer).toEqual({ starred: [REF.phonebook] });
    expect(s.stepUps()).toBe(stepUps + 1);
    expect(await star(s, s.people.hillevi, REF.media)).toEqual({ starred: [REF.phonebook, REF.media] });
    expect(since(s, audited)).toEqual([
      { actor: 'person:hillevi', action: 'favourite.add', subject: 'entrance:e1', details: { kind: 'view' } },
      { actor: 'person:hillevi', action: 'favourite.add', subject: 'entrance:e1', details: { kind: 'link' } },
    ]);
    withoutText(since(s, audited));
    // A star there already writes nothing and answers the same.
    expect(await star(s, s.people.hillevi, REF.phonebook)).toEqual({ starred: [REF.phonebook, REF.media] });
    expect(since(s, audited)).toHaveLength(2);
    // The entrance's read says what she has starred, and nothing of it to anyone else.
    const reading = await s.usecases.read(s.people.hillevi, 'chef');
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    expect(reading!.starred).toEqual([REF.phonebook, REF.media]);
    expect((await s.usecases.read(s.people.hassan, 'chef'))!.starred).toEqual([]);
  });

  test("what is not placed in the views, not the reader's to use, or in an entrance they may not read, is an unknown address, and nothing is written", async () => {
    const s = stack();
    await published(s);
    // A draft that nobody has published.
    await s.usecases.create(s.people.mikael, { slug: 'utkast', name: 'Utkast' });
    const audited = s.memory.audit.length;
    const stepUps = s.stepUps();
    for (const [who, ref, entrance] of [
      // Placed, and not his to use: the source does not offer it to him.
      [s.people.hassan, REF.sickView, 'chef'],
      [s.people.hassan, REF.sickFigure, 'chef'],
      [s.people.hassan, REF.hr, 'chef'],
      [s.people.hassan, REF.utskick, 'chef'],
      // Not placed at all, and placed only on a guidance page's card.
      [s.people.hillevi, 'view:nothing.placed', 'chef'],
      [s.people.hillevi, REF.errands, 'chef'],
      // Outside the audience, not published, and an address nobody made.
      [s.people.ulla, REF.phonebook, 'chef'],
      [s.people.hillevi, REF.phonebook, 'utkast'],
      [s.people.hillevi, REF.phonebook, 'ingen'],
      [s.people.hillevi, REF.phonebook, 'Not A Slug'],
    ] as const)
      await expect(star(s, who, ref, entrance)).rejects.toThrow(UnknownEntranceError);
    expect(s.stepUps()).toBe(stepUps);
    expect(since(s, audited)).toEqual([]);
    for (const who of Object.values(s.people)) expect(await s.memory.stars(who.id, FAVOURITES_MAX)).toEqual([]);
  });

  test(`a person keeps at most ${FAVOURITES_MAX} stars: one more is refused in Swedish and nothing is written`, async () => {
    const s = stack();
    const links: EntranceItem[] = Array.from({ length: FAVOURITES_MAX + 1 }, (_, i) => ({
      kind: 'link',
      key: `lank-${i}`,
      address: `https://intranat.example.se/sida/${i}`,
      name: `Sida ${i}`,
    }));
    const doc = chef();
    doc.views[0]!.sections.push({ key: 'lankar', heading: 'Länkar', items: links });
    await published(s, doc);
    const refs = links.map(link => `link:${(link as { address: string }).address}`);
    for (const ref of refs.slice(0, FAVOURITES_MAX)) await star(s, s.people.hillevi, ref);
    const audited = s.memory.audit.length;
    await expect(star(s, s.people.hillevi, refs.at(-1)!)).rejects.toThrow(FAVOURITES_FULL);
    await expect(star(s, s.people.hillevi, refs.at(-1)!)).rejects.toThrow(InputError);
    expect(since(s, audited)).toEqual([]);
    expect(await s.memory.stars('hillevi', FAVOURITES_MAX + 1)).toHaveLength(FAVOURITES_MAX);
    // A star there already is no new one, and one taken away makes room.
    expect((await star(s, s.people.hillevi, refs[0]!)).starred).toHaveLength(FAVOURITES_MAX);
    await unstar(s, s.people.hillevi, refs[0]!);
    expect((await star(s, s.people.hillevi, refs.at(-1)!)).starred.at(-1)).toBe(refs.at(-1));
  });

  test("an assistant and a tool are starred from what the module keeps of the reader's, asking no source again", async () => {
    const s = stack();
    await published(s);
    await s.usecases.assistants(s.people.hillevi, 'chef');
    await s.usecases.tools(s.people.hillevi, 'chef');
    const asked = { ...s.calls };
    expect(await star(s, s.people.hillevi, REF.hr)).toEqual({ starred: [REF.hr] });
    expect(await star(s, s.people.hillevi, REF.utskick)).toEqual({ starred: [REF.hr, REF.utskick] });
    expect(s.calls.assistants).toBe(asked.assistants);
    expect(s.calls.placedTools).toBe(asked.placedTools);
    expect(s.memory.audit.slice(-2).map(a => a.details)).toEqual([{ kind: 'assistant' }, { kind: 'tool' }]);
  });
});

describe('a star whose thing is no longer placed', () => {
  /** The managers' entrance with a section of `count` links, and their references in order. */
  const withLinks = (count: number) => {
    const links: EntranceItem[] = Array.from({ length: count }, (_, i) => ({
      kind: 'link',
      key: `lank-${i}`,
      address: `https://intranat.example.se/sida/${i}`,
      name: `Sida ${i}`,
    }));
    const doc = chef();
    doc.views[0]!.sections.push({ key: 'lankar', heading: 'Länkar', items: links });
    return { doc, links, refs: links.map(link => `link:${(link as { address: string }).address}`) };
  };

  test(`is taken away when another is added, each with its row, so the ${FAVOURITES_MAX + 1}th star succeeds`, async () => {
    const s = stack();
    const { doc, links, refs } = withLinks(FAVOURITES_MAX + 2);
    await published(s, doc);
    for (const ref of refs.slice(0, FAVOURITES_MAX)) await star(s, s.people.hillevi, ref);
    // Two of the starred links leave the entrance.
    const fewer = chef();
    fewer.views[0]!.sections.push({ key: 'lankar', heading: 'Länkar', items: links.slice(2) });
    await republish(s, fewer);
    const audited = s.memory.audit.length;
    // Starring what is starred already adds nothing and takes nothing away.
    expect((await star(s, s.people.hillevi, refs[2]!)).starred).toHaveLength(FAVOURITES_MAX);
    expect(since(s, audited)).toEqual([]);
    const answer = await star(s, s.people.hillevi, refs[FAVOURITES_MAX]!);
    expect(answer.starred).toEqual(refs.slice(2, FAVOURITES_MAX + 1));
    const removed = { actor: 'person:hillevi', action: 'favourite.remove', subject: 'entrance:e1' };
    expect(since(s, audited)).toEqual([
      { ...removed, details: { kind: 'link', reason: FAVOURITE_NOT_PLACED } },
      { ...removed, details: { kind: 'link', reason: FAVOURITE_NOT_PLACED } },
      { actor: 'person:hillevi', action: 'favourite.add', subject: 'entrance:e1', details: { kind: 'link' } },
    ]);
    withoutText(since(s, audited));
    expect(FAVOURITE_NOT_PLACED).toBe('not-placed');
    // The room the two made holds one more.
    expect((await star(s, s.people.hillevi, refs[FAVOURITES_MAX + 1]!)).starred).toHaveLength(FAVOURITES_MAX);
    expect((await s.memory.stars('hillevi', FAVOURITES_MAX + 1)).map(x => x.ref)).toEqual(refs.slice(2));
  });

  test('in an entrance no longer published is taken away with its row when a star is added in another', async () => {
    const s = stack();
    await published(s);
    await published(s, chef({ name: 'Kommunikation' }), 'kommunikation');
    await star(s, s.people.hillevi, REF.phonebook);
    await star(s, s.people.hillevi, REF.phonebook, 'kommunikation');
    const chefs = (await s.memory.read('chef'))!;
    await s.memory.transaction(tx =>
      tx.write({ ...chefs, published: null, publishedRevision: null, publishedAt: null }),
    );
    const audited = s.memory.audit.length;
    expect(await star(s, s.people.hillevi, REF.report, 'kommunikation')).toEqual({
      starred: [REF.phonebook, REF.report],
    });
    expect(since(s, audited).map(a => [a.action, a.subject, a.details])).toEqual([
      ['favourite.remove', 'entrance:' + chefs.id, { kind: 'view', reason: FAVOURITE_NOT_PLACED }],
      ['favourite.add', 'entrance:e2', { kind: 'action' }],
    ]);
    expect((await s.memory.stars('hillevi', FAVOURITES_MAX)).map(x => [x.slug, x.ref])).toEqual([
      ['kommunikation', REF.phonebook],
      ['kommunikation', REF.report],
    ]);
  });
});

describe(`what counts towards the ${FAVOURITES_MAX}`, () => {
  /** An entrance of `count` links, read by the units given, and the links' references in order. */
  const links = (name: string, count: number, units: string[]) => {
    const items: EntranceItem[] = Array.from({ length: count }, (_, i) => ({
      kind: 'link',
      key: `lank-${i}`,
      address: `https://${name.toLowerCase()}.example.se/sida/${i}`,
      name: `Sida ${i}`,
    }));
    const sections = Array.from({ length: Math.ceil(count / 40) }, (_, i) => ({
      key: `lankar-${i}`,
      heading: 'Länkar',
      items: items.slice(i * 40, i * 40 + 40),
    }));
    const doc: EntranceDocument = {
      name,
      audience: { mode: 'selected', units },
      views: [{ key: 'sidor', name, opensFirstFor: { mode: 'all' }, sections }],
    };
    return { doc, refs: items.map(item => `link:${(item as { address: string }).address}`) };
  };

  test('a person moved out of an entrance with 20 stars there stars 24 elsewhere, and has the 20 back when moved in again', async () => {
    const s = stack();
    const skolan = links('Skolan', 20, ['unit-skola']);
    const alla = links('Alla', FAVOURITES_MAX + 1, ['unit-skola', 'unit-ekonomi']);
    await published(s, skolan.doc, 'skolan');
    await published(s, alla.doc, 'alla');
    for (const ref of skolan.refs) await star(s, s.people.hillevi, ref, 'skolan');
    // Hillevi moves to finance: the school's entrance is no longer hers to read, and its twenty stars do not count.
    const moved = s.persona('hillevi', 'unit-ekonomi');
    const audited = s.memory.audit.length;
    for (const ref of alla.refs.slice(0, FAVOURITES_MAX)) await star(s, moved, ref, 'alla');
    expect(since(s, audited).map(a => a.action)).toEqual(Array(FAVOURITES_MAX).fill('favourite.add'));
    await expect(star(s, moved, alla.refs.at(-1)!, 'alla')).rejects.toThrow(FAVOURITES_FULL);
    // The twenty are kept, not drawn while she is away.
    expect(await s.memory.stars('hillevi', 100)).toHaveLength(20 + FAVOURITES_MAX);
    expect((await s.usecases.favourites(moved)).items.map(item => item.entrance)).toEqual(
      Array(FAVOURITES_MAX).fill('alla'),
    );
    // Back on the school, she has them all again, in the order starred.
    const back = s.persona('hillevi', 'unit-skola');
    const mine = (await s.usecases.favourites(back)).items;
    expect(mine.map(item => item.ref)).toEqual([...skolan.refs, ...alla.refs.slice(0, FAVOURITES_MAX)]);
    expect(mine.map(item => item.position)).toEqual(Array.from({ length: 20 + FAVOURITES_MAX }, (_, i) => i));
    // And while 44 count, she stars nothing more.
    await expect(star(s, back, alla.refs.at(-1)!, 'alla')).rejects.toThrow(FAVOURITES_FULL);
  });

  test('a star in a published document that no longer fits the contract does not count, and is kept', async () => {
    const s = stack();
    const brutet = links('Brutet', 10, ['unit-skola']);
    const alla = links('Alla', FAVOURITES_MAX, ['unit-skola']);
    await published(s, brutet.doc, 'brutet');
    await published(s, alla.doc, 'alla');
    for (const ref of brutet.refs) await star(s, s.people.hillevi, ref, 'brutet');
    // The published document is changed under the contract: it places nothing for anyone from then on.
    const stored = (await s.memory.read('brutet'))!;
    await s.memory.transaction(tx =>
      tx.write({
        ...stored,
        published: { ...stored.published!, bad: true } as never,
        draftRevision: stored.draftRevision + 1,
        publishedRevision: stored.draftRevision + 1,
      }),
    );
    for (const ref of alla.refs) await star(s, s.people.hillevi, ref, 'alla');
    expect(await s.memory.stars('hillevi', 100)).toHaveLength(10 + FAVOURITES_MAX);
  });

  test('a placed thing the person may not use now still counts while its entrance is theirs to read: it asks no source', async () => {
    const s = stack();
    const alla = links('Alla', FAVOURITES_MAX, ['unit-skola']);
    await published(s, chef({ views: [...chef().views, ...alla.doc.views] }));
    await star(s, s.people.hillevi, REF.sickView);
    for (const ref of alla.refs.slice(0, FAVOURITES_MAX - 1)) await star(s, s.people.hillevi, ref);
    // The source no longer offers her the sick-leave view: its card is not drawn, and its star stays and counts.
    s.access['view:qlik.sickleaveByUnit'] = ['mikael'];
    const audited = s.memory.audit.length;
    await expect(star(s, s.people.hillevi, alla.refs.at(-1)!)).rejects.toThrow(FAVOURITES_FULL);
    expect(since(s, audited)).toEqual([]);
    expect((await s.usecases.favourites(s.people.hillevi)).items.map(card => card.ref)).not.toContain(REF.sickView);
    s.access['view:qlik.sickleaveByUnit'] = ['hillevi', 'mikael'];
    expect((await s.usecases.favourites(s.people.hillevi)).items[0]!.ref).toBe(REF.sickView);
  });

  test(`at ${FAVOURITES_KEPT_MAX} stars held, one more takes away the oldest that do not count, each with its row`, async () => {
    const s = stack();
    const skolan = links('Skolan', FAVOURITES_KEPT_MAX - 1, ['unit-skola']);
    const alla = links('Alla', 2, ['unit-skola', 'unit-ekonomi']);
    await published(s, skolan.doc, 'skolan');
    await published(s, alla.doc, 'alla');
    const school = (await s.memory.read('skolan'))!.id;
    // Ninety-nine stars kept from her time on the school, written as the store keeps them.
    await s.memory.transaction(async tx => {
      for (const ref of skolan.refs) await tx.star({ person: 'hillevi', entrance: school, ref, starredAt: T });
    });
    const moved = s.persona('hillevi', 'unit-ekonomi');
    const audited = s.memory.audit.length;
    // The hundredth fits.
    await star(s, moved, alla.refs[0]!, 'alla');
    expect(since(s, audited).map(a => a.action)).toEqual(['favourite.add']);
    // The hundred and first takes the oldest of those that do not count away.
    await star(s, moved, alla.refs[1]!, 'alla');
    expect(since(s, audited + 1)).toEqual([
      {
        actor: 'person:hillevi',
        action: 'favourite.remove',
        subject: 'entrance:' + school,
        details: { kind: 'link', reason: FAVOURITE_NOT_READABLE },
      },
      { actor: 'person:hillevi', action: 'favourite.add', subject: 'entrance:e2', details: { kind: 'link' } },
    ]);
    withoutText(since(s, audited));
    const held = await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX + 1);
    expect(held).toHaveLength(FAVOURITES_KEPT_MAX);
    expect(held[0]!.ref).toBe(skolan.refs[1]!);
    expect(FAVOURITE_NOT_READABLE).toBe('not-readable');
  });
});

describe('favourite.remove', () => {
  test('a star taken away writes its row and answers what is left; one not there writes nothing and answers the same', async () => {
    const s = stack();
    await published(s);
    await star(s, s.people.hillevi, REF.phonebook);
    await star(s, s.people.hillevi, REF.report);
    const audited = s.memory.audit.length;
    expect(await unstar(s, s.people.hillevi, REF.phonebook)).toEqual({ starred: [REF.report] });
    expect(since(s, audited)).toEqual([
      { actor: 'person:hillevi', action: 'favourite.remove', subject: 'entrance:e1', details: { kind: 'view' } },
    ]);
    expect(await unstar(s, s.people.hillevi, REF.phonebook)).toEqual({ starred: [REF.report] });
    // An address nobody made, or one she may not read, answers only her own stars there: none.
    expect(await unstar(s, s.people.hillevi, REF.phonebook, 'ingen')).toEqual({ starred: [] });
    expect(await unstar(s, s.people.ulla, REF.phonebook)).toEqual({ starred: [] });
    expect(since(s, audited)).toHaveLength(1);
  });

  test('a star in an entrance the person no longer reads may still be taken away, with its row', async () => {
    const s = stack();
    await published(s);
    await star(s, s.people.hillevi, REF.report);
    await republish(s, chef({ audience: { mode: 'selected', units: ['unit-omsorg'] } }));
    expect(await s.usecases.read(s.people.hillevi, 'chef')).toBeUndefined();
    const audited = s.memory.audit.length;
    expect(await unstar(s, s.people.hillevi, REF.report)).toEqual({ starred: [] });
    expect(since(s, audited).map(a => [a.action, a.details])).toEqual([['favourite.remove', { kind: 'action' }]]);
  });
});

describe('Mina verktyg', () => {
  test('the starred things in the order starred, each the card the entrance draws, with the entrance it was starred in', async () => {
    const s = stack();
    await published(s);
    for (const ref of [
      REF.utskick,
      REF.sickFigure,
      REF.phonebook,
      REF.media,
      REF.guide,
      REF.hr,
      REF.report,
      REF.sickView,
    ])
      await star(s, s.people.hillevi, ref);
    const answer = await s.usecases.favourites(s.people.hillevi);
    expect(checkContract(FavouritesAnswerSchema, answer)).toBe(true);
    const reading = (await s.usecases.read(s.people.hillevi, 'chef'))!;
    const item = (key: string) =>
      reading.views.flatMap(v => v.sections.flatMap(x => x.items)).find(i => i.key === key) as EntranceReadItem;
    const [assistants, tools] = [
      (await s.usecases.assistants(s.people.hillevi, 'chef'))!.assistants,
      (await s.usecases.tools(s.people.hillevi, 'chef'))!.tools,
    ];
    // Each is the card the entrance's own read gives it, where it is first placed: the phone book of the first view.
    const at = { entrance: 'chef', entranceName: 'Chef' };
    expect(answer.items).toEqual([
      { ...tools[0]!, ...at, position: 0 },
      { ...item('sjuk'), ...at, position: 1 },
      { ...item('telefonbok'), ...at, position: 2 },
      { ...item('media'), ...at, position: 3 },
      { ...item('till-sidan'), ...at, position: 4 },
      { ...assistants[0]!, ...at, position: 5 },
      { ...item('tillbud'), ...at, position: 6 },
      { ...item('sjuk-vy'), ...at, position: 7 },
    ]);
    expect(answer.items.map(card => card.ref)).toEqual([
      REF.utskick,
      REF.sickFigure,
      REF.phonebook,
      REF.media,
      REF.guide,
      REF.hr,
      REF.report,
      REF.sickView,
    ]);
    expect(answer.items[2]).toMatchObject({ kind: 'view', key: 'telefonbok', line: 'Hitta en kollega.' });
    expect(answer.items[4]).toMatchObject({ kind: 'page', path: '/entrances/chef/sa-gor-du' });
    // A figure's value is read by the entrance and the key its card carries.
    const figure = answer.items[1] as FavouriteCard;
    expect(await s.usecases.figure(s.people.hillevi, figure.entrance, figure.key)).toEqual({
      figure: { label: 'Sjukfrånvaro', value: '6,2 %', tone: 'warn', observedAt: T },
    });
  });

  test('a star that no longer resolves is left out and kept: the thing not usable, not placed, or the entrance not readable', async () => {
    const s = stack();
    const entrance = await published(s);
    for (const ref of [REF.phonebook, REF.sickView, REF.report]) await star(s, s.people.hillevi, ref);
    const refs = async () => (await s.usecases.favourites(s.people.hillevi)).items.map(card => card.ref);
    expect(await refs()).toEqual([REF.phonebook, REF.sickView, REF.report]);
    // The source no longer offers her the sick-leave view.
    s.access['view:qlik.sickleaveByUnit'] = ['mikael'];
    expect(await refs()).toEqual([REF.phonebook, REF.report]);
    s.access['view:qlik.sickleaveByUnit'] = ['hillevi', 'mikael'];
    expect(await refs()).toEqual([REF.phonebook, REF.sickView, REF.report]);
    // The action is taken out of the entrance, and put back.
    const without = chef();
    without.views[0]!.sections[1]!.items = [phonebook, sickView, media, guide];
    await republish(s, without);
    expect(await refs()).toEqual([REF.phonebook, REF.sickView]);
    await republish(s, chef());
    expect(await refs()).toEqual([REF.phonebook, REF.sickView, REF.report]);
    // The entrance is no longer hers to read.
    await republish(s, chef({ audience: { mode: 'selected', units: ['unit-omsorg'] } }));
    expect(await refs()).toEqual([]);
    expect(await s.memory.stars('hillevi', FAVOURITES_MAX)).toHaveLength(3);
    // The entrance is removed: its stars go with it.
    await s.usecases.remove(s.people.mikael, 'chef', entrance.id);
    expect(await s.memory.stars('hillevi', FAVOURITES_MAX)).toEqual([]);
  });

  test("bounded: nothing starred reads nothing; each entrance's document is read once and the sources from what is kept", async () => {
    const s = stack();
    await published(s);
    await published(s, chef({ name: 'Kommunikation' }), 'kommunikation');
    const asked = { ...s.calls };
    const read = { ...s.reads };
    expect(await s.usecases.favourites(s.people.hassan)).toEqual({ items: [] });
    expect(s.calls).toEqual(asked);
    expect(s.reads).toEqual(read);
    for (const ref of [REF.phonebook, REF.sickView, REF.report, REF.hr, REF.utskick])
      await star(s, s.people.hillevi, ref);
    await star(s, s.people.hillevi, REF.phonebook, 'kommunikation');
    const before = { ...s.calls, ...s.reads };
    const answer = await s.usecases.favourites(s.people.hillevi);
    expect(answer.items.map(card => [card.entrance, card.ref])).toEqual([
      ['chef', REF.phonebook],
      ['chef', REF.sickView],
      ['chef', REF.report],
      ['chef', REF.hr],
      ['chef', REF.utskick],
      ['kommunikation', REF.phonebook],
    ]);
    // Two entrances, one read of their outlines and none of a whole document, whose fit was learnt when the first star
    // was added; the catalogue's views once for all of them; the assistant and the tool from what was kept when they
    // were starred.
    expect(s.reads.outlines - before.outlines).toBe(1);
    expect(s.reads.published - before.published).toBe(0);
    expect(s.calls.views - before.views).toBe(1);
    expect(s.calls.assistants).toBe(before.assistants);
    expect(s.calls.placedTools).toBe(before.placedTools);
  });

  test('the read says whether the reader keeps the entrance: its editors and admin.entrances do, a reader does not', async () => {
    const s = stack();
    // Read by everyone, so the administrator reads it too.
    await published(s, chef({ audience: { mode: 'all' } }));
    expect((await s.usecases.read(s.people.karin, 'chef'))!.keeps).toBe(true);
    expect((await s.usecases.read(s.people.mikael, 'chef'))!.keeps).toBe(true);
    expect((await s.usecases.read(s.people.hillevi, 'chef'))!.keeps).toBe(false);
  });
});

describe('entrance.create with readers, editors and its first view', () => {
  test('one transaction makes it with the readers and editors chosen and one view, with the rows of a create and a change of editors', async () => {
    const s = stack();
    const view = await s.usecases.create(s.people.mikael, {
      slug: 'skolchef',
      name: 'Chef för skolor',
      audience: { mode: 'selected', units: ['unit-skola'] },
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
    });
    expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
    expect(view).toMatchObject({
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
      publishKept: false,
      revision: 1,
      draft: {
        name: 'Chef för skolor',
        audience: { mode: 'selected', units: ['unit-skola'] },
        views: [{ key: 'view-1', name: 'Chef för skolor', opensFirstFor: { mode: 'all' }, sections: [] }],
      },
    });
    expect(s.memory.audit).toEqual([
      {
        actor: 'person:mikael',
        action: 'entrance.create',
        subject: 'entrance:e1',
        details: {
          slug: 'skolchef',
          revision: 1,
          kinds: [],
          added: [],
          removed: [],
          changed: [],
          parts: ['name', 'audience', 'views'],
          audience: { mode: 'selected', units: ['unit-skola'] },
          opensFirstFor: { 'view-1': { mode: 'all' } },
        },
      },
      {
        actor: 'person:mikael',
        action: 'entrance.editors',
        subject: 'entrance:e1',
        details: {
          revision: 1,
          from: { editors: { mode: 'selected' }, publishKept: false },
          to: { editors: { mode: 'selected', units: ['unit-kommunikation'] }, publishKept: false },
        },
      },
    ]);
    expect(JSON.stringify(s.memory.audit)).not.toContain('Chef för skolor');
    // Its editors keep it at once, and it may be published as it is made: a reader in its audience has a page.
    expect((await s.usecases.list(s.people.karin)).entrances.map(e => e.slug)).toEqual(['skolchef']);
    await s.usecases.publish(s.people.karin, 'skolchef', { id: view.id, revision: 1 });
    expect(await s.usecases.read(s.people.hillevi, 'skolchef')).toMatchObject({
      name: 'Chef för skolor',
      opensFirst: 'view-1',
      views: [{ key: 'view-1', name: 'Chef för skolor', sections: [] }],
      keeps: false,
      starred: [],
    });
    expect(await s.usecases.read(s.people.hassan, 'skolchef')).toBeUndefined();
  });

  test("without readers or editors chosen it is everyone's to read and nobody else's to keep, with the one row of a create", async () => {
    const s = stack();
    const name = 'Ett mycket långt namn på en ingång som inte ryms i en vy';
    const view = await s.usecases.create(s.people.mikael, { slug: 'lang', name });
    expect(view.editors).toEqual({ mode: 'selected' });
    expect(view.draft.audience).toEqual({ mode: 'all' });
    // A view's name holds as much of the entrance's as fits.
    expect(view.draft.views.map(v => v.name)).toEqual([name.slice(0, 40).trim()]);
    expect(s.memory.audit.map(a => a.action)).toEqual(['entrance.create']);
  });

  test('an empty selection of editors is nobody chosen: no row of a change of editors', async () => {
    const s = stack();
    const view = await s.usecases.create(s.people.mikael, {
      slug: 'chef',
      name: 'Chef',
      editors: { mode: 'selected', roles: [], units: [], groups: [] },
    });
    expect(view.editors).toEqual({ mode: 'selected' });
    expect(s.memory.audit.map(a => a.action)).toEqual(['entrance.create']);
  });

  test('a document taken in keeps its views and takes the readers chosen', async () => {
    const s = stack();
    const view = await s.usecases.create(s.people.mikael, {
      slug: 'chef',
      name: 'Chef',
      document: chef({ audience: { mode: 'all' } }),
      audience: { mode: 'selected', units: ['unit-skola'] },
    });
    expect(view.draft.audience).toEqual({ mode: 'selected', units: ['unit-skola'] });
    expect(view.draft.views.map(v => v.key)).toEqual(['medarbetare', 'kommunikator']);
    expect(s.memory.audit.map(a => [a.action, (a.details as { imported?: boolean }).imported])).toEqual([
      ['entrance.create', true],
    ]);
  });

  test('editors for everyone, and the address new, are refused in Swedish before anything is asked or written', async () => {
    const s = stack();
    await expect(
      s.usecases.create(s.people.mikael, { slug: 'chef', name: 'Chef', editors: { mode: 'all' } }),
    ).rejects.toThrow(EDITORS_NAMED);
    await expect(s.usecases.create(s.people.mikael, { slug: 'new', name: 'Ny' })).rejects.toThrow(RESERVED_ADDRESS);
    expect(s.stepUps()).toBe(0);
    expect(await s.memory.list()).toEqual([]);
    expect(s.memory.audit).toEqual([]);
  });
});

describe('Start without waiting on a source', () => {
  /** Hillevi's stars on the tool, a view and the assistant, and the sources' last answer for her let go of. */
  async function starredAndForgotten(s: Stack) {
    await published(s);
    for (const ref of [REF.utskick, REF.phonebook, REF.hr]) await star(s, s.people.hillevi, ref);
    s.advance(ASSISTANTS_KEPT_MS + 1);
  }

  test('the first answer asks no source: a starred assistant or tool with nothing kept is pending at its place', async () => {
    const s = stack();
    await starredAndForgotten(s);
    // A source that never answers.
    s.sources.gate = new Promise(() => undefined);
    const asked = { ...s.calls };
    const answer = await s.usecases.favourites(s.people.hillevi);
    expect(checkContract(FavouritesAnswerSchema, answer)).toBe(true);
    expect(s.calls.assistants).toBe(asked.assistants);
    expect(s.calls.placedTools).toBe(asked.placedTools);
    const at = { entrance: 'chef', entranceName: 'Chef' };
    expect(answer.items).toEqual([
      { pending: true, ...at, position: 0, ref: REF.utskick, kind: 'tool' },
      expect.objectContaining({ kind: 'view', ref: REF.phonebook, ...at, position: 1 }),
      { pending: true, ...at, position: 2, ref: REF.hr, kind: 'assistant' },
    ]);
  });

  test('the second read waits on a slow source, answers the pending at their places and keeps them for the next first answer', async () => {
    const s = stack();
    await starredAndForgotten(s);
    let open!: () => void;
    s.sources.gate = new Promise(resolve => (open = resolve));
    const asking = s.usecases.favouriteSources(s.people.hillevi);
    // While the source is slow, Start's first answer is not held up.
    expect((await s.usecases.favourites(s.people.hillevi)).items.filter(item => 'pending' in item)).toHaveLength(2);
    open();
    const answer = await asking;
    expect(checkContract(FavouriteSourcesAnswerSchema, answer)).toBe(true);
    const at = { entrance: 'chef', entranceName: 'Chef' };
    expect(answer.items).toEqual([
      expect.objectContaining({ kind: 'tool', ref: REF.utskick, ...at, position: 0 }),
      expect.objectContaining({ kind: 'assistant', ref: REF.hr, ...at, position: 2 }),
    ]);
    // Kept: the next first answer has them, and asks no source.
    const asked = { ...s.calls };
    const next = await s.usecases.favourites(s.people.hillevi);
    expect(next.items.some(item => 'pending' in item)).toBe(false);
    expect(next.items.map(item => item.position)).toEqual([0, 1, 2]);
    expect([s.calls.assistants, s.calls.placedTools]).toEqual([asked.assistants, asked.placedTools]);
    // Nothing of the kind starred asks nobody.
    expect(await s.usecases.favouriteSources(s.people.hassan)).toEqual({ items: [] });
  });

  test('an answer in which a source failed leaves out what it did not answer, and is not kept', async () => {
    const s = stack();
    await starredAndForgotten(s);
    s.sources.complete = false;
    expect(await s.usecases.favouriteSources(s.people.hillevi)).toEqual({ items: [] });
    expect((await s.usecases.favourites(s.people.hillevi)).items.filter(item => 'pending' in item)).toHaveLength(2);
    // The source answers again.
    s.sources.complete = true;
    expect((await s.usecases.favouriteSources(s.people.hillevi)).items.map(item => item.position)).toEqual([0, 2]);
  });

  test('one thing starred in two entrances stands twice, each with the name of its entrance', async () => {
    const s = stack();
    await published(s);
    await published(s, chef({ name: 'Kommunikation' }), 'kommunikation');
    await star(s, s.people.hillevi, REF.phonebook);
    await star(s, s.people.hillevi, REF.phonebook, 'kommunikation');
    const items = (await s.usecases.favourites(s.people.hillevi)).items;
    expect(items.map(item => [item.ref, item.entrance, item.entranceName, item.position])).toEqual([
      [REF.phonebook, 'chef', 'Chef', 0],
      [REF.phonebook, 'kommunikation', 'Kommunikation', 1],
    ]);
  });
});

describe('a change of a star that fails, or loses its entrance', () => {
  test('a failure after the favourite.add row leaves neither the star nor the row', async () => {
    const s = stack();
    await published(s);
    const audited = s.memory.audit.length;
    s.hooks.failAfter = 'favourite.add';
    await expect(star(s, s.people.hillevi, REF.phonebook)).rejects.toThrow('A write after the audit row failed.');
    expect(await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX)).toEqual([]);
    expect(since(s, audited)).toEqual([]);
  });

  test('a failure after a favourite.remove row leaves the star and writes no row, taken away or cleared away', async () => {
    const s = stack();
    await published(s);
    await star(s, s.people.hillevi, REF.phonebook);
    await star(s, s.people.hillevi, REF.report);
    const audited = s.memory.audit.length;
    s.hooks.failAfter = 'favourite.remove';
    await expect(unstar(s, s.people.hillevi, REF.phonebook)).rejects.toThrow('A write after the audit row failed.');
    // The action leaves the entrance: the next star would clear its star away first, and fails after that row.
    const without = chef();
    without.views[0]!.sections[1]!.items = [phonebook, sickView, media, guide];
    await republish(s, without);
    const republished = s.memory.audit.length;
    await expect(star(s, s.people.hillevi, REF.media)).rejects.toThrow('A write after the audit row failed.');
    expect((await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX)).map(x => x.ref)).toEqual([REF.phonebook, REF.report]);
    expect(since(s, audited).filter(a => a.action.startsWith('favourite.'))).toEqual([]);
    expect(since(s, republished)).toEqual([]);
  });

  test('an entrance removed between the check and the star answers as an address nobody made, writing nothing', async () => {
    const s = stack();
    await published(s);
    const audited = s.memory.audit.length;
    s.hooks.before = () => s.memory.transaction(async tx => tx.remove((await tx.read('chef'))!.id));
    await expect(star(s, s.people.hillevi, REF.phonebook)).rejects.toThrow(UnknownEntranceError);
    expect(await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX)).toEqual([]);
    expect(since(s, audited)).toEqual([]);
  });
});

describe('entrances.person_erased', () => {
  test("an operator erases a deactivated person's stars in one transaction, with one row that holds the count alone", async () => {
    const s = stack();
    await published(s);
    await published(s, chef({ name: 'Kommunikation' }), 'kommunikation');
    for (const ref of [REF.phonebook, REF.media]) await star(s, s.people.hillevi, ref);
    await star(s, s.people.hillevi, REF.media, 'kommunikation');
    await star(s, s.people.hassan, REF.phonebook);
    s.memory.person('hillevi', true);
    s.memory.person('hassan', true);
    const audited = s.memory.audit.length;
    // Unknown, and still active: refused, nothing written and no row.
    expect(await s.usecases.erasePerson('operator:cli', 'ingen')).toEqual({ refused: 'unknown' });
    expect(await s.usecases.erasePerson('operator:cli', 'hillevi')).toEqual({ refused: 'active' });
    expect(since(s, audited)).toEqual([]);
    s.memory.person('hillevi', false);
    expect(await s.usecases.erasePerson('operator:cli', 'hillevi')).toEqual({ stars: 3 });
    expect(since(s, audited)).toEqual([
      { actor: 'operator:cli', action: 'entrances.person_erased', subject: 'person:hillevi', details: { stars: 3 } },
    ]);
    expect(await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX)).toEqual([]);
    expect(await s.memory.stars('hassan', FAVOURITES_KEPT_MAX)).toHaveLength(1);
    expect(await s.usecases.favourites(s.people.hillevi)).toEqual({ items: [] });
    // Run again, it finds nothing and still writes its row.
    expect(await s.usecases.erasePerson('operator:cli', 'hillevi')).toEqual({ stars: 0 });
    expect(since(s, audited).map(a => a.details)).toEqual([{ stars: 3 }, { stars: 0 }]);
  });

  test('a failure after its row leaves every star', async () => {
    const s = stack();
    await published(s);
    await star(s, s.people.hillevi, REF.phonebook);
    s.memory.person('hillevi', false);
    const audited = s.memory.audit.length;
    s.hooks.failAfter = 'entrances.person_erased';
    await expect(s.usecases.erasePerson('operator:cli', 'hillevi')).rejects.toThrow(
      'A write after the audit row failed.',
    );
    expect(await s.memory.stars('hillevi', FAVOURITES_KEPT_MAX)).toHaveLength(1);
    expect(since(s, audited)).toEqual([]);
  });
});

describe('whoever keeps an entrance reads its published page, whatever its audience (2026-12-04)', () => {
  /** The managers' entrance read by the school alone: Karin keeps it from communications, Mikael administers it. */
  const schoolOnly = () => chef({ audience: { mode: 'selected', units: ['unit-skola'] } });
  const keys = (reading: { views: Array<{ sections: Array<{ key: string; items: Array<{ key: string }> }> }> }) =>
    reading.views[0]!.sections.map(section => [section.key, section.items.map(item => item.key)]);

  test('an administrator outside the audience reads it, every reader route, and gets only what resolves for him', async () => {
    const s = stack();
    await published(s, schoolOnly());
    const mikael = s.people.mikael;
    const reading = (await s.usecases.read(mikael, 'chef'))!;
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    expect(reading.keeps).toBe(true);
    // He may use the sick-leave view, figure and assistant and the tool, as the catalogue answers for him.
    expect(keys(reading)).toEqual([
      ['lage', ['sjuk']],
      ['verktyg', ['telefonbok', 'sjuk-vy', 'tillbud', 'media', 'till-sidan']],
      ['fraga', []],
    ]);
    expect(await s.usecases.figure(mikael, 'chef', 'sjuk')).toMatchObject({ figure: { value: '6,2 %' } });
    expect((await s.usecases.assistants(mikael, 'chef'))!.assistants.map(a => a.key)).toEqual(['hr']);
    expect((await s.usecases.tools(mikael, 'chef'))!.tools.map(t => t.key)).toEqual(['utskick']);
    expect((await s.usecases.page(mikael, 'chef', 'sa-gor-du'))?.title).toBe('Så gör du');
    expect(await s.usecases.shown(mikael, 'chef', undefined)).toMatchObject({ name: 'Chef', part: 'Medarbetare' });
    // The list entrances are reached from is the audience's alone (the product owner, 2026-12-04): not his.
    expect((await s.usecases.entrances(mikael)).entrances).toEqual([]);
    // Hillevi, in the audience, has it listed.
    expect((await s.usecases.entrances(s.people.hillevi)).entrances.map(e => e.slug)).toEqual(['chef']);
  });

  test('an editor outside the audience reads it too, publishing kept or not, and only what she may use is drawn', async () => {
    const s = stack();
    await published(s, schoolOnly());
    await s.usecases.setEditors(s.people.mikael, 'chef', {
      expected: entranceEditorSettings(await s.usecases.draft(s.people.mikael, 'chef')),
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
      publishKept: true,
    });
    const karin = s.people.karin;
    const reading = (await s.usecases.read(karin, 'chef'))!;
    expect(reading.keeps).toBe(true);
    // The sick-leave figure is not hers, so its section, where nothing resolves, is left out; the view too.
    expect(keys(reading)).toEqual([
      ['verktyg', ['telefonbok', 'tillbud', 'media', 'till-sidan']],
      ['fraga', []],
    ]);
    expect(await s.usecases.figure(karin, 'chef', 'sjuk')).toBeUndefined();
    expect((await s.usecases.assistants(karin, 'chef'))!.assistants).toEqual([]);
    expect((await s.usecases.tools(karin, 'chef'))!.tools.map(t => t.key)).toEqual(['utskick']);
    expect((await s.usecases.entrances(karin)).entrances).toEqual([]);
  });

  test('a draft is still unknown to its keepers on every reader route, and whoever neither keeps nor reads is answered as for a name nobody made', async () => {
    const s = stack();
    await published(s, schoolOnly());
    await s.usecases.create(s.people.mikael, {
      slug: 'utkast',
      name: 'Utkast',
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
    });
    for (const who of [s.people.mikael, s.people.karin]) {
      expect(await s.usecases.read(who, 'utkast')).toBeUndefined();
      expect(await s.usecases.figure(who, 'utkast', 'sjuk')).toBeUndefined();
      expect(await s.usecases.assistants(who, 'utkast')).toBeUndefined();
      expect(await s.usecases.tools(who, 'utkast')).toBeUndefined();
      expect(await s.usecases.page(who, 'utkast', 'sa-gor-du')).toBeUndefined();
      expect((await s.usecases.entrances(who)).entrances).toEqual([]);
    }
    // Hassan neither keeps the managers' entrance nor is in its audience now.
    const hassan = s.people.hassan;
    expect(await s.usecases.read(hassan, 'chef')).toBeUndefined();
    expect(await s.usecases.figure(hassan, 'chef', 'tillbud')).toBeUndefined();
    expect(await s.usecases.assistants(hassan, 'chef')).toBeUndefined();
    expect(await s.usecases.tools(hassan, 'chef')).toBeUndefined();
    expect(await s.usecases.page(hassan, 'chef', 'sa-gor-du')).toBeUndefined();
    expect((await s.usecases.entrances(hassan)).entrances).toEqual([]);
    await expect(star(s, hassan, REF.phonebook)).rejects.toThrow(UnknownEntranceError);
  });

  test('a keeper stars what resolves for them there, the stars count, and they stand on Start while the entrance is kept, listed or not', async () => {
    const s = stack();
    const doc = schoolOnly();
    const links: EntranceItem[] = Array.from({ length: FAVOURITES_MAX }, (_, i) => ({
      kind: 'link',
      key: `lank-${i}`,
      address: `https://intranat.example.se/sida/${i}`,
      name: `Sida ${i}`,
    }));
    doc.views[0]!.sections.push({ key: 'lankar', heading: 'Länkar', items: links });
    await published(s, doc);
    const karin = s.people.karin;
    // What does not resolve for her is not hers to star, keeper or not.
    await expect(star(s, karin, REF.sickView)).rejects.toThrow(UnknownEntranceError);
    expect(await star(s, karin, REF.phonebook)).toEqual({ starred: [REF.phonebook] });
    const refs = links.map(link => `link:${(link as { address: string }).address}`);
    for (const ref of refs.slice(0, FAVOURITES_MAX - 1)) await star(s, karin, ref);
    // Her stars in the entrance she keeps count as an audience member's do.
    await expect(star(s, karin, refs.at(-1)!)).rejects.toThrow(FAVOURITES_FULL);
    // Start draws them, though the entrance is not listed for her: it is hers to read.
    expect((await s.usecases.entrances(karin)).entrances).toEqual([]);
    const mine = (await s.usecases.favourites(karin)).items;
    expect(mine).toHaveLength(FAVOURITES_MAX);
    expect(mine.every(item => item.entrance === 'chef' && !('pending' in item))).toBe(true);
    // No longer kept by communications: not hers to read, not drawn, and kept.
    await s.usecases.setEditors(s.people.mikael, 'chef', {
      expected: entranceEditorSettings(await s.usecases.draft(s.people.mikael, 'chef')),
      editors: { mode: 'selected', units: ['unit-hr'] },
      publishKept: false,
    });
    expect(await s.usecases.read(karin, 'chef')).toBeUndefined();
    expect(await s.usecases.favourites(karin)).toEqual({ items: [] });
    expect(await s.memory.stars('karin', FAVOURITES_KEPT_MAX)).toHaveLength(FAVOURITES_MAX);
  });
});

describe('the overview of every published entrance (2026-12-05)', () => {
  /**
   * The managers' entrance read by the school and kept by communications, one read by everyone without a line, and a
   * draft that nothing is published of.
   */
  async function three(s: Stack) {
    await published(s, chef({ audience: { mode: 'selected', units: ['unit-skola'] } }));
    const { line: _line, ...everyone } = chef({ name: 'Alla', audience: { mode: 'all' } });
    await published(s, everyone, 'alla');
    await s.usecases.create(s.people.mikael, {
      slug: 'utkast',
      name: 'Utkast',
      editors: { mode: 'selected', units: ['unit-kommunikation'] },
    });
  }
  const alla = { name: 'Alla', access: 'reads' as const, slug: 'alla' };

  test('a reader reads what they are in the audience of, in the order of their list, and may make nothing', async () => {
    const s = stack();
    await three(s);
    const audited = s.memory.audit.length;
    const overview = await s.usecases.overview(s.people.hillevi);
    expect(checkContract(EntranceOverviewSchema, overview)).toBe(true);
    expect(overview).toEqual({
      entrances: [alla, { name: 'Chef', line: 'Läget på din enhet.', access: 'reads', slug: 'chef' }],
      makes: false,
    });
    // The same order as the list the menu draws.
    expect((await s.usecases.entrances(s.people.hillevi)).entrances.map(e => e.slug)).toEqual(['alla', 'chef']);
    // A read: no audit row.
    expect(since(s, audited)).toEqual([]);
  });

  test("a keeper outside the audience has it as kept, with its address; a draft is in nobody's overview", async () => {
    const s = stack();
    await three(s);
    expect(await s.usecases.overview(s.people.karin)).toEqual({
      entrances: [alla, { name: 'Chef', line: 'Läget på din enhet.', access: 'keeps', slug: 'chef' }],
      makes: false,
    });
    // Not listed in her menu, all the same.
    expect((await s.usecases.entrances(s.people.karin)).entrances.map(e => e.slug)).toEqual(['alla']);
  });

  test('a person outside everything sees the name and the line of what they may not open, and nothing else of it', async () => {
    const s = stack();
    await three(s);
    const overview = await s.usecases.overview(s.people.hassan);
    expect(overview).toEqual({
      entrances: [alla, { name: 'Chef', line: 'Läget på din enhet.', access: 'none' }],
      makes: false,
    });
    expect(Object.keys(overview.entrances[1]!).sort()).toEqual(['access', 'line', 'name']);
    // Its address still answers as one nobody made.
    expect(await s.usecases.read(s.people.hassan, 'chef')).toBeUndefined();
  });

  test('an administrator keeps every entrance and may make one; what he is in the audience of he reads', async () => {
    const s = stack();
    await three(s);
    expect(await s.usecases.overview(s.people.mikael)).toEqual({
      entrances: [alla, { name: 'Chef', line: 'Läget på din enhet.', access: 'keeps', slug: 'chef' }],
      makes: true,
    });
  });

  test('a published document that no longer fits the contract is in no overview; with nothing published, the list is empty', async () => {
    const s = stack();
    expect(await s.usecases.overview(s.people.hillevi)).toEqual({ entrances: [], makes: false });
    await three(s);
    const stored = (await s.memory.read('chef'))!;
    await s.memory.transaction(tx =>
      tx.write({
        ...stored,
        published: { ...stored.published!, bad: true } as never,
        draftRevision: stored.draftRevision + 1,
        publishedRevision: stored.draftRevision + 1,
      }),
    );
    expect((await s.usecases.overview(s.people.hillevi)).entrances).toEqual([alla]);
  });

  test("the overview's address is no entrance's: refused in Swedish when one is made", async () => {
    const s = stack();
    await expect(s.usecases.create(s.people.mikael, { slug: 'overview', name: 'Översikt' })).rejects.toThrow(
      RESERVED_ADDRESS,
    );
    expect(s.memory.audit).toEqual([]);
  });
});
