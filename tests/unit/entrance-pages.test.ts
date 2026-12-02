import { describe, expect, test } from 'bun:test';
import Ajv2020 from 'ajv/dist/2020';
import { checkContract, type AuthenticatedContext } from '@clew/contracts';
import {
  ENTRANCE_DOCUMENT_MAX,
  ENTRANCE_PAGES_MAX,
  ENTRANCE_PAGE_BLOCKS_MAX,
  ENTRANCE_TEXT_MAX,
  EntranceAdminViewSchema,
  EntrancePageReadingSchema,
  EntranceReadingSchema,
  entranceDocumentSchema,
  type EntranceContactPerson,
  type EntranceDocument,
  type EntranceItem,
  type EntrancePage,
  type EntrancePageEntry,
} from '@clew/contracts/entrances';
import { audiencedActorOf, inAudience } from '../../packages/connectors/src/index';
import { ForbiddenError } from '../../apps/server/src/context';
import { memoryEntranceStore } from '../../apps/server/src/modules/entrances/adapters/memory';
import { markdownProblem, nearestHolder, nearestLead, unitChain } from '../../apps/server/src/modules/entrances/domain';
import type {
  CatalogueView,
  EntranceCatalogue,
  EntranceDirectory,
} from '../../apps/server/src/modules/entrances/ports';
import { NOT_OFFERED, UnknownEntranceError, entranceUsecases } from '../../apps/server/src/modules/entrances/usecases';
import { everyBlockPage, usablePage } from '../entrance-page-fixture';

/**
 * Guidance pages (D165 items 3, 8 and 9; build plan, step 2) on the memory store, a catalogue and a directory of the
 * test's own: a page is kept in the entrance's one document and published with it, its blocks are a closed list of
 * eleven kinds of which two are not usable yet, its text keeps the Markdown rule, its cards that lead somewhere are
 * placements as an entrance's items are, and a contact person is a role the directory answers for each reader. An
 * entrance is exported as its draft and taken in as a new one by `admin.entrances`. Every change's audit row names
 * pages by key and kinds of block, never a title or a text.
 */
const T = '2026-12-02T08:00:00.000Z';
const views: Array<CatalogueView & { who: 'all' | string[] }> = [
  { capability: 'phonebook.search', name: 'Telefonbok', connector: 'phonebook', source: 'Telefonboken', who: 'all' },
  {
    capability: 'qlik.sickleaveByUnit',
    name: 'Sjukfrånvaro per enhet',
    connector: 'qlik',
    source: 'Beslutsstödet',
    who: ['hillevi', 'mikael'],
  },
];
const sofia: EntranceContactPerson = {
  id: 'sofia',
  name: 'Sofia Åberg',
  title: 'Kommunikationsansvarig',
  unit: 'Barn och utbildning',
  email: 'sofia.aberg@example.se',
  phones: [{ type: 'work', value: '060-19 10 00' }],
};
const bo: EntranceContactPerson = { id: 'bo', name: 'Bo Chef', title: 'Förvaltningschef', hasPhoto: true };

function stack() {
  const store = memoryEntranceStore();
  let n = 0;
  const asked: Array<[string, string]> = [];
  const catalogue: EntranceCatalogue = {
    views: async p => views.filter(v => v.who === 'all' || v.who.includes(p.id)).map(({ who: _w, ...v }) => v),
    figures: async () => [],
    figure: async () => undefined,
    actions: async () => [
      {
        capability: 'incidents.report',
        name: 'Rapportera tillbud',
        connector: 'incidents',
        source: 'Avvikelsesystemet',
      },
    ],
    assistants: async () => ({ assistants: [], complete: true }),
    inAudience: (audience, p) => inAudience(audience, audiencedActorOf(p)),
  };
  // Hillevi has a communicator near her; Hassan has none. Both have a manager above them.
  const directory: EntranceDirectory = {
    contact: async (persona, role) => {
      asked.push([persona.id, role.kind]);
      if (role.kind === 'manager') return bo;
      return persona.id === 'hillevi' && role.code === 'kommunikator' ? sofia : undefined;
    },
  };
  const usecases = entranceUsecases({ store, catalogue, directory, clock: () => new Date(T), ids: () => `e${++n}` });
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
    authorize: async () => ({ version: 'v1' }),
  });
  const people = {
    mikael: persona('mikael', 'unit-it', ['admin.entrances']),
    karin: persona('karin', 'unit-kommunikation'),
    hillevi: persona('hillevi', 'unit-skola'),
    hassan: persona('hassan', 'unit-omsorg'),
    ulla: persona('ulla', 'unit-ekonomi'),
  };
  return { store, usecases, people, asked };
}
type Stack = ReturnType<typeof stack>;

const pageCards = (
  cards: Array<Extract<EntrancePageEntry, { kind: 'cards' }>['cards'][number]>,
): EntrancePageEntry => ({
  kind: 'cards',
  id: 'leder-vidare',
  cards,
});
/** The communication entrance: one view placing two pages, the first with every usable kind of block and cards that lead on. */
function guide(): EntranceDocument {
  const evenemang = usablePage();
  evenemang.blocks.splice(
    1,
    0,
    pageCards([
      { id: 'till-telefonbok', item: { kind: 'view', key: 'kort-telefonbok', capability: 'phonebook.search' } },
      { id: 'till-sjuk', item: { kind: 'view', key: 'kort-sjuk', capability: 'qlik.sickleaveByUnit' } },
      { id: 'till-tillbud', item: { kind: 'action', key: 'kort-tillbud', capability: 'incidents.report' } },
      { id: 'till-media', item: { kind: 'page', key: 'kort-media', page: 'media', line: 'Om media hör av sig.' } },
    ]),
  );
  const media: EntrancePage = {
    key: 'media',
    slug: 'hantera-fragor-fran-media',
    title: 'Hantera frågor från media',
    blocks: [{ kind: 'text', id: 'text', text: 'Vem som svarar, de första stegen och intervjun.' }],
  };
  return {
    name: 'Kommunikation',
    line: 'Verktyg och vägledning när du ska kommunicera.',
    audience: { mode: 'selected', units: ['unit-skola', 'unit-omsorg', 'unit-kommunikation', 'unit-it'] },
    views: [
      {
        key: 'medarbetare',
        name: 'Medarbetare',
        opensFirstFor: { mode: 'all' },
        sections: [
          {
            key: 'kommunicera',
            heading: 'Kommunicera och nå ut',
            items: [
              { kind: 'page', key: 'till-media', page: 'media' },
              { kind: 'page', key: 'till-evenemang', page: 'evenemang', line: 'Vem du behöver nå och när.' },
            ],
          },
        ],
      },
    ],
    pages: [evenemang, media],
  };
}
/** Made by the administrator, kept by the communication unit, changed to `doc` by the administrator. */
async function drafted(s: Stack, doc: EntranceDocument = guide(), slug = 'kommunikation') {
  await s.usecases.create(s.people.mikael, { slug, name: doc.name });
  await s.usecases.setEditors(s.people.mikael, slug, {
    editors: { mode: 'selected', units: ['unit-kommunikation'] },
    publishKept: false,
  });
  return s.usecases.change(s.people.mikael, slug, { revision: 1, document: doc });
}
async function published(s: Stack, doc: EntranceDocument = guide(), slug = 'kommunikation') {
  const view = await drafted(s, doc, slug);
  return s.usecases.publish(s.people.mikael, slug, { revision: view.revision });
}
const TEXTS = [
  'Kommunicera evenemang',
  'Vem du behöver nå',
  'Hantera frågor från media',
  'Besökarna',
  'Informationsutskick',
  'intranat.example.se/utskick',
  'Hur stort är evenemanget',
  'Vägen är avstängd',
  'Kommunikationsansvarig',
  'Om media hör av sig',
];
const withoutText = (value: unknown) => {
  const json = JSON.stringify(value);
  for (const text of TEXTS) expect(json).not.toContain(text);
};

describe('a guidance page in the draft', () => {
  test('is made as part of the draft and placed by a page item; the audit row names pages by key and the kinds of block', async () => {
    const s = stack();
    const view = await drafted(s);
    expect(checkContract(EntranceAdminViewSchema, view)).toBe(true);
    expect(view.draft.pages?.map(p => p.key)).toEqual(['evenemang', 'media']);
    // A page item and a card that leads somewhere are checked as every item is, by key.
    expect(view.items['till-evenemang']).toEqual({ resolves: true, name: 'Kommunicera evenemang' });
    expect(view.items['kort-media']).toEqual({ resolves: true, name: 'Hantera frågor från media' });
    expect(view.items['kort-telefonbok']).toEqual({ resolves: true, name: 'Telefonbok', source: 'Telefonboken' });
    expect(view.items['utskick-lank']).toEqual({ resolves: true, name: 'Informationsutskick' });
    const row = s.store.audit.at(-1)!;
    expect(row.action).toBe('entrance.change');
    expect(row.details).toMatchObject({
      revision: 2,
      kinds: ['action', 'link', 'page', 'view'],
      added: [
        'action:incidents.report',
        'link:https://intranat.example.se',
        'page:evenemang',
        'page:media',
        'page:media',
        'view:phonebook.search',
        'view:qlik.sickleaveByUnit',
      ],
      removed: [],
      pages: { added: ['evenemang', 'media'], removed: [], changed: [] },
      blocks: ['cards', 'checklist', 'chooser', 'comparison', 'contact', 'copy', 'notice', 'part', 'questions', 'text'],
    });
    withoutText(row);
    // The list says how many page items the entrance places.
    expect((await s.usecases.list(s.people.mikael)).entrances[0]!.counts.page).toBe(2);
  });
  test('a change of one block names its page as changed and the kind of that block alone', async () => {
    const s = stack();
    const first = await drafted(s);
    const doc = structuredClone(first.draft);
    const notice = doc.pages![0]!.blocks.find(b => b.id === 'varning')!;
    if (notice.kind === 'notice') notice.text = 'Skicka ett nytt besked och säg vad som är nytt.';
    await s.usecases.change(s.people.karin, 'kommunikation', { revision: first.revision, document: doc });
    const row = s.store.audit.at(-1)!;
    expect(row.details).toEqual({
      revision: first.revision + 1,
      kinds: [],
      added: [],
      removed: [],
      changed: [],
      parts: [],
      pages: { added: [], removed: [], changed: ['evenemang'] },
      blocks: ['notice'],
    });
  });
  test('a page published with its entrance: the audit row says so, and the draft is never what a reader reads', async () => {
    const s = stack();
    const view = await drafted(s);
    expect(await s.usecases.page(s.people.hillevi, 'kommunikation', 'kommunicera-evenemang')).toBeUndefined();
    await s.usecases.publish(s.people.karin, 'kommunikation', { revision: view.revision });
    const row = s.store.audit.at(-1)!;
    expect(row).toMatchObject({
      action: 'entrance.publish',
      details: { from: null, pages: { added: ['evenemang', 'media'], removed: [], changed: [] } },
    });
    withoutText(row);
    // Renamed in the draft, not yet published: the reader still reads the published title.
    const doc = structuredClone(view.draft);
    doc.pages![1]!.title = 'Media';
    await s.usecases.change(s.people.karin, 'kommunikation', { revision: view.revision, document: doc });
    expect((await s.usecases.page(s.people.hillevi, 'kommunikation', 'hantera-fragor-fran-media'))?.title).toBe(
      'Hantera frågor från media',
    );
  });
  test('an editor places on a page only what they may use themselves; a page is never one they may not', async () => {
    const s = stack();
    const doc = guide();
    // Without the card of a view Karin may not use, made by the administrator.
    const cards = doc.pages![0]!.blocks[1]!;
    if (cards.kind === 'cards') cards.cards = cards.cards.filter(c => c.id !== 'till-sjuk');
    const first = await drafted(s, doc);
    const audited = s.store.audit.length;
    const more = structuredClone(first.draft);
    const block = more.pages![0]!.blocks[1]!;
    if (block.kind === 'cards')
      block.cards.push({
        id: 'till-sjuk',
        item: { kind: 'view', key: 'kort-sjuk', capability: 'qlik.sickleaveByUnit' },
      });
    await expect(
      s.usecases.change(s.people.karin, 'kommunikation', { revision: first.revision, document: more }),
    ).rejects.toThrow(NOT_OFFERED);
    expect(s.store.audit).toHaveLength(audited);
    // Another card to a page of the entrance is hers to place.
    const page = structuredClone(first.draft);
    const again = page.pages![0]!.blocks[1]!;
    if (again.kind === 'cards')
      again.cards.push({ id: 'igen', item: { kind: 'page', key: 'kort-igen', page: 'evenemang' } });
    const saved = await s.usecases.change(s.people.karin, 'kommunikation', {
      revision: first.revision,
      document: page,
    });
    expect(saved.items['kort-igen']).toEqual({ resolves: true, name: 'Kommunicera evenemang' });
  });
});

describe('what a draft may not hold', () => {
  const refused = async (change: (doc: EntranceDocument) => void, message: string) => {
    const s = stack();
    const first = await drafted(s);
    const audited = s.store.audit.length;
    const doc = structuredClone(first.draft);
    change(doc);
    await expect(
      s.usecases.change(s.people.mikael, 'kommunikation', { revision: first.revision, document: doc }),
    ).rejects.toThrow(message);
    expect(s.store.audit).toHaveLength(audited);
    expect((await s.store.read('kommunikation'))!.draftRevision).toBe(first.revision);
  };
  const evenemang = (doc: EntranceDocument) => doc.pages![0]!;
  const push = (doc: EntranceDocument, entry: unknown) => evenemang(doc).blocks.push(entry as EntrancePageEntry);
  test('a kind of block outside the closed list, or a limit passed, is out of contract', async () => {
    await refused(
      doc => push(doc, { kind: 'video', id: 'film', address: 'https://example.se/film.mp4' }),
      'Ogiltig förfrågan.',
    );
    await refused(
      doc => push(doc, { kind: 'part', id: 'lang', heading: 'Del', short: 'Ett kort namn som är för långt' }),
      'Ogiltig förfrågan.',
    );
    await refused(doc => {
      const page = evenemang(doc);
      while (page.blocks.length <= ENTRANCE_PAGE_BLOCKS_MAX)
        page.blocks.push({ kind: 'text', id: `t${page.blocks.length}`, text: 'x' });
    }, 'Ogiltig förfrågan.');
    await refused(doc => {
      for (let i = doc.pages!.length; i <= ENTRANCE_PAGES_MAX; i++)
        doc.pages!.push({ key: `p${i}`, slug: `sida-${i}`, title: 'Sida', blocks: [] });
    }, 'Ogiltig förfrågan.');
    await refused(
      doc => push(doc, { kind: 'text', id: 'lang-text', text: 'x'.repeat(ENTRANCE_TEXT_MAX + 1) }),
      'Ogiltig förfrågan.',
    );
  });
  test('files and an assistant are kinds of block that cannot be used yet, and say why', async () => {
    const every = everyBlockPage();
    await refused(
      doc =>
        push(
          doc,
          every.blocks.find(b => b.kind === 'files'),
        ),
      'Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.',
    );
    await refused(
      doc =>
        push(
          doc,
          every.blocks.find(b => b.kind === 'assistant'),
        ),
      'En assistent kan inte läggas på en sida ännu: om en sidas text får ges till en assistent är inte bestämt.',
    );
  });
  test('a text that breaks the Markdown rule is refused, in Swedish', async () => {
    const LINK =
      'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, eller till en sida i Clew.';
    await refused(doc => push(doc, { kind: 'text', id: 'js', text: '[Klicka](javascript:alert(1))' }), LINK);
    await refused(
      doc => push(doc, { kind: 'text', id: 'html', text: 'Hej <script>alert(1)</script>' }),
      'En text får inte innehålla HTML.',
    );
    await refused(
      doc => push(doc, { kind: 'text', id: 'bild', text: '![Logga](https://example.se/logga.png)' }),
      'En text får inte innehålla bilder.',
    );
    await refused(
      doc => push(doc, { kind: 'notice', id: 'rubrik', tone: 'tip', title: 'Tips', text: '## En rubrik' }),
      'Rubriker på första och andra nivån görs med en ny del på sidan, inte i en text.',
    );
  });
  test('ids twice in a page, a page item to no page, two pages at one address and a key twice in the document', async () => {
    await refused(
      doc => push(doc, { kind: 'text', id: 'intro', text: 'Igen.' }),
      'Två delar av en sida har samma nyckel.',
    );
    await refused(
      doc => doc.views[0]!.sections[0]!.items.push({ kind: 'page', key: 'till-ingen', page: 'ingen' } as EntranceItem),
      'Ett kort leder till en sida som inte finns i ingången.',
    );
    await refused(doc => (doc.pages![1]!.slug = doc.pages![0]!.slug), 'Två sidor i ingången har samma adress.');
    await refused(doc => (doc.pages![1]!.key = 'till-media'), 'Två delar av ingången har samma nyckel.');
  });
  test('questions keep their rules: one right answer in a test, an outcome an answer names, an outcome for points', async () => {
    const questions = (scoring: 'correct' | 'points', answers: unknown[], outcomes: unknown[] = []) => ({
      kind: 'questions',
      id: 'fragor',
      scoring,
      questions: [{ id: 'f1', text: 'Fråga?', answers }],
      outcomes,
    });
    await refused(
      doc =>
        push(
          doc,
          questions('correct', [
            { id: 'a', label: 'A', correct: true },
            { id: 'b', label: 'B', correct: true },
          ]),
        ),
      'Varje fråga i ett test har ett enda rätt svar.',
    );
    await refused(
      doc =>
        push(
          doc,
          questions(
            'points',
            [
              { id: 'a', label: 'A', outcome: 'ingen' },
              { id: 'b', label: 'B' },
            ],
            [{ id: 'u', title: 'U' }],
          ),
        ),
      'Ett svar leder till ett utfall som inte finns.',
    );
    await refused(
      doc =>
        push(
          doc,
          questions('points', [
            { id: 'a', label: 'A' },
            { id: 'b', label: 'B' },
          ]),
        ),
      'Frågor med poäng behöver minst ett utfall.',
    );
  });
  test('a document larger than the limit is refused whole', async () => {
    await refused(doc => {
      for (let i = doc.pages!.length; i < ENTRANCE_PAGES_MAX; i++)
        doc.pages!.push({
          key: `p${i}`,
          slug: `sida-${i}`,
          title: 'Sida',
          blocks: Array.from(
            { length: Math.ceil(ENTRANCE_DOCUMENT_MAX / ENTRANCE_PAGES_MAX / ENTRANCE_TEXT_MAX) + 1 },
            (_, b) => ({
              kind: 'text' as const,
              id: `t${b}`,
              text: 'å'.repeat(ENTRANCE_TEXT_MAX),
            }),
          ),
        });
    }, 'Ingången är för stor för att sparas. Korta texterna eller dela upp innehållet på färre sidor.');
  });
});

describe('a reader', () => {
  test('reads a published page: cards resolved for them or left out, the contact person, every page in order', async () => {
    const s = stack();
    await published(s);
    const page = (await s.usecases.page(s.people.hillevi, 'kommunikation', 'kommunicera-evenemang'))!;
    expect(checkContract(EntrancePageReadingSchema, page)).toBe(true);
    expect(page).toMatchObject({
      entrance: { slug: 'kommunikation', name: 'Kommunikation', path: '/entrances/kommunikation' },
      key: 'evenemang',
      slug: 'kommunicera-evenemang',
      title: 'Kommunicera evenemang',
      path: '/entrances/kommunikation/kommunicera-evenemang',
      // In the order the entrance places them: media first in its view.
      pages: [
        {
          key: 'media',
          slug: 'hantera-fragor-fran-media',
          title: 'Hantera frågor från media',
          path: '/entrances/kommunikation/hantera-fragor-fran-media',
        },
        {
          key: 'evenemang',
          slug: 'kommunicera-evenemang',
          title: 'Kommunicera evenemang',
          path: '/entrances/kommunikation/kommunicera-evenemang',
        },
      ],
    });
    const ids = usablePage().blocks.map(b => b.id);
    expect(page.blocks.map(b => b.id)).toEqual([ids[0]!, 'leder-vidare', ...ids.slice(1)]);
    expect(page.blocks[1]).toEqual({
      kind: 'cards',
      id: 'leder-vidare',
      cards: [
        {
          id: 'till-telefonbok',
          item: {
            kind: 'view',
            key: 'kort-telefonbok',
            order: 0,
            capability: 'phonebook.search',
            name: 'Telefonbok',
            connector: 'phonebook',
            source: 'Telefonboken',
            path: '/tools/phonebook.search',
          },
        },
        {
          id: 'till-sjuk',
          item: {
            kind: 'view',
            key: 'kort-sjuk',
            order: 1,
            capability: 'qlik.sickleaveByUnit',
            name: 'Sjukfrånvaro per enhet',
            connector: 'qlik',
            source: 'Beslutsstödet',
            path: '/tools/qlik.sickleaveByUnit',
          },
        },
        {
          id: 'till-tillbud',
          item: {
            kind: 'action',
            key: 'kort-tillbud',
            order: 2,
            capability: 'incidents.report',
            name: 'Rapportera tillbud',
            connector: 'incidents',
            source: 'Avvikelsesystemet',
          },
        },
        {
          id: 'till-media',
          item: {
            kind: 'page',
            key: 'kort-media',
            order: 3,
            page: 'media',
            slug: 'hantera-fragor-fran-media',
            name: 'Hantera frågor från media',
            line: 'Om media hör av sig.',
            path: '/entrances/kommunikation/hantera-fragor-fran-media',
          },
        },
      ],
    });
    expect(page.blocks.filter(b => b.kind === 'contact')).toEqual([
      { kind: 'contact', id: 'kontakt-person', line: 'Kommunikationsansvarig för din förvaltning.', person: sofia },
      { kind: 'contact', id: 'chefen', person: bo },
    ]);
    // Hassan may not use the sick-leave view, and nobody near him holds the communicator's position.
    const hassan = (await s.usecases.page(s.people.hassan, 'kommunikation', 'kommunicera-evenemang'))!;
    const cards = hassan.blocks[1]!;
    expect(cards.kind === 'cards' && cards.cards.map(c => c.id)).toEqual([
      'till-telefonbok',
      'till-tillbud',
      'till-media',
    ]);
    expect(hassan.blocks.filter(b => b.kind === 'contact').map(b => b.id)).toEqual(['chefen']);
  });
  test("a page item in the entrance resolves to the page's title and address", async () => {
    const s = stack();
    await published(s);
    const reading = (await s.usecases.read(s.people.hillevi, 'kommunikation'))!;
    expect(checkContract(EntranceReadingSchema, reading)).toBe(true);
    expect(reading.views[0]!.sections[0]!.items).toEqual([
      {
        kind: 'page',
        key: 'till-media',
        order: 0,
        page: 'media',
        slug: 'hantera-fragor-fran-media',
        name: 'Hantera frågor från media',
        path: '/entrances/kommunikation/hantera-fragor-fran-media',
      },
      {
        kind: 'page',
        key: 'till-evenemang',
        order: 1,
        page: 'evenemang',
        slug: 'kommunicera-evenemang',
        name: 'Kommunicera evenemang',
        line: 'Vem du behöver nå och när.',
        path: '/entrances/kommunikation/kommunicera-evenemang',
      },
    ]);
  });
  test('outside the audience, before it is published and for a page nobody made, the answer is that of an unknown name', async () => {
    const s = stack();
    await drafted(s);
    expect(await s.usecases.page(s.people.hillevi, 'kommunikation', 'kommunicera-evenemang')).toBeUndefined();
    const view = await s.usecases.draft(s.people.mikael, 'kommunikation');
    await s.usecases.publish(s.people.mikael, 'kommunikation', { revision: view.revision });
    for (const [who, slug, page] of [
      [s.people.ulla, 'kommunikation', 'kommunicera-evenemang'],
      [s.people.hillevi, 'kommunikation', 'ingen-sida'],
      [s.people.hillevi, 'kommunikation', 'Inte En Adress'],
      [s.people.hillevi, 'ingen', 'kommunicera-evenemang'],
    ] as const)
      expect(await s.usecases.page(who, slug, page)).toBeUndefined();
    // The directory is never asked for someone the page is not for.
    expect(s.asked.filter(([id]) => id === 'ulla')).toEqual([]);
  });
});

describe('an entrance handed over', () => {
  test('whoever keeps it exports its draft, and admin.entrances takes it in as a new one, references kept as they are', async () => {
    const s = stack();
    await drafted(s);
    const exported = await s.usecases.exported(s.people.karin, 'kommunikation');
    expect(exported).toEqual((await s.store.read('kommunikation'))!.draft);
    // As another installation would hand it over: with a view nobody here has, which is kept and said not to resolve.
    const handed = structuredClone(exported);
    handed.views[0]!.sections[0]!.items.push({ kind: 'view', key: 'okand', capability: 'annan.kommunsVy' });
    // The published JSON Schema takes it, as another installation would check it before taking it in.
    const schema = new Ajv2020({ strict: false }).compile(entranceDocumentSchema());
    expect(schema(exported)).toBe(true);
    expect(schema({ ...exported, pages: [{ ...exported.pages![0]!, blocks: [{ kind: 'video', id: 'v' }] }] })).toBe(
      false,
    );
    const view = await s.usecases.create(s.people.mikael, {
      slug: 'kommunikation-kopia',
      name: 'Kommunikation, kopia',
      document: JSON.parse(JSON.stringify(handed)),
    });
    expect(view.revision).toBe(1);
    expect(view.published).toBe(false);
    expect(view.editors).toEqual({ mode: 'selected' });
    expect(view.draft).toEqual({ ...handed, name: 'Kommunikation, kopia' });
    expect(view.items['okand']).toEqual({ resolves: false });
    const row = s.store.audit.at(-1)!;
    expect(row).toMatchObject({
      actor: 'person:mikael',
      action: 'entrance.create',
      subject: 'entrance:' + view.id,
      details: {
        slug: 'kommunikation-kopia',
        revision: 1,
        imported: true,
        kinds: ['action', 'link', 'page', 'view'],
        pages: { added: ['evenemang', 'media'], removed: [], changed: [] },
      },
    });
    expect((row.details as { added: string[] }).added).toContain('view:annan.kommunsVy');
    withoutText(row);
  });
  test('an editor cannot take one in, someone who keeps none cannot export one, and a document is held to every rule', async () => {
    const s = stack();
    const first = await drafted(s);
    await expect(
      s.usecases.create(s.people.karin, { slug: 'kopia', name: 'Kopia', document: first.draft }),
    ).rejects.toThrow(ForbiddenError);
    await expect(s.usecases.exported(s.people.hassan, 'kommunikation')).rejects.toThrow(UnknownEntranceError);
    const withFiles = structuredClone(first.draft);
    withFiles.pages![0] = everyBlockPage();
    await expect(
      s.usecases.create(s.people.mikael, { slug: 'kopia', name: 'Kopia', document: withFiles }),
    ).rejects.toThrow('Filer kan inte läggas på en sida ännu');
    expect(await s.store.read('kopia')).toBeUndefined();
  });
});

describe('the Markdown rule', () => {
  test('keeps what a guide writes', () => {
    for (const text of [
      ...usablePage().blocks.flatMap(b => (b.kind === 'text' ? [b.text] : [])),
      'Läs [tidplanen](#tidplan) och skriv till [oss](mailto:info@example.se).',
      'Koden `<div>` och\n\n```\n<script>visas som kod</script>\n```\n\när text.',
      'Se <https://www.example.se/sida> och [Personal](/people?unit=skola).',
      '### En mellanrubrik\n\n> Ett citat ur lagen.\n\n- en\n- lista\n\n---\n\nEfter strecket.',
      'x < y och 3 > 2.',
    ])
      expect([text, markdownProblem(text)]).toEqual([text, undefined]);
  });
  test('refuses raw HTML, pictures, addresses of any other kind, and the first two levels of heading', () => {
    for (const text of [
      '<b>fet</b>',
      '<!-- en kommentar -->',
      '<img src=x onerror=alert(1)>',
      '<javascript:alert(1)>',
      '[x](javascript:alert(1))',
      '[x](<javascript:alert(1)>)',
      '[x](//annan.example.se)',
      '[x](data:text/html;base64,PHNjcmlwdD4=)',
      '[x][r]\n\n[r]: javascript:alert(1)',
      '[x](&#x6A;avascript:alert(1))',
      '\\`[x](javascript:alert(1))\\`',
      '`kod` och [x](javascript:alert(1)) och `kod`',
      '![bild](https://example.se/bild.png)',
      '# Rubrik',
      '## Rubrik',
      'Rubrik\n===',
      'Rubrik\n---',
    ])
      expect([text, markdownProblem(text)]).not.toEqual([text, undefined]);
  });
});

describe('who a contact person is', () => {
  // Kommunen › Barn och utbildning › Skolan; Kommunen › Stab › Kommunikation; Kommunen › Omsorg.
  const tree = new Map<string, string | null>([
    ['kommun', null],
    ['bou', 'kommun'],
    ['skola', 'bou'],
    ['bou-stab', 'bou'],
    ['stab', 'kommun'],
    ['kommunikation', 'stab'],
    ['omsorg', 'kommun'],
  ]);
  test('a unit and every unit above it, nearest first, and a unit outside the tree is its own', () => {
    expect(unitChain(tree, 'skola')).toEqual(['skola', 'bou', 'kommun']);
    expect(unitChain(tree, 'okand')).toEqual(['okand']);
    expect(
      unitChain(
        new Map([
          ['a', 'b'],
          ['b', 'a'],
        ]),
        'a',
      ),
    ).toEqual(['a', 'b']);
  });
  test('the holder of a position nearest the reader in the tree, by name at one distance, never the reader', () => {
    const holders = [
      { id: 'kim', name: 'Kim Central', units: ['kommunikation'] },
      { id: 'sofia', name: 'Sofia Åberg', units: ['bou-stab'] },
      { id: 'anna', name: 'Anna Annan', units: ['bou-stab'] },
    ];
    expect(nearestHolder(tree, 'skola', 'hillevi', holders)).toBe('anna');
    expect(nearestHolder(tree, 'omsorg', 'hassan', holders)).toBe('anna');
    expect(nearestHolder(tree, 'kommunikation', 'x', holders)).toBe('kim');
    expect(nearestHolder(tree, 'kommunikation', 'kim', holders)).toBe('anna');
    expect(nearestHolder(tree, 'skola', 'hillevi', [])).toBeUndefined();
    expect(
      nearestHolder(tree, 'skola', 'hillevi', [{ id: 'ute', name: 'Ute', units: ['annat-trad'] }]),
    ).toBeUndefined();
  });
  test("whoever leads the reader's unit, or the nearest unit above that someone other than the reader leads", () => {
    const leads = new Map([
      ['skola', [{ id: 'hillevi', name: 'Hillevi Berg' }]],
      [
        'bou',
        [
          { id: 'bo', name: 'Bo Chef' },
          { id: 'ab', name: 'Ab Chef' },
        ],
      ],
      ['kommun', [{ id: 'kd', name: 'Kommundirektören' }]],
    ]);
    expect(nearestLead(tree, 'skola', 'anna', leads)).toBe('hillevi');
    expect(nearestLead(tree, 'skola', 'hillevi', leads)).toBe('ab');
    expect(nearestLead(tree, 'omsorg', 'hassan', leads)).toBe('kd');
    expect(nearestLead(tree, 'kommun', 'kd', leads)).toBeUndefined();
  });
});
