/**
 * Seed the development stack's audience entrance for managers (D178; boards 18 and 19 of the canvas "Clew · audience
 * entrances and their tools"): "Chef", read by managers, kept by HR-avdelningen, with a view that opens first for
 * managers and one for everyone, made only of what the fixture connectors declare (the figures of the statistics, time
 * reporting and deviations, views of the HR, finance, time, communication and statistics fixtures, the standalone
 * action `incidents.report`, and the communication fixture's two tools, "Utskick" and "Sammanfatta en text", under
 * "Verktyg" (build plan, step 3; D179)) and two links to the intranet stand-in's places
 * (`connectors/intranet/menu.json`), and one guidance page (build plan, step 2), "Rehabilitering steg för steg", placed
 * in "Ny som chef": written in Clew of the kinds of block that are usable, with cards to the entrance's own tools and
 * the reader's manager as its contact person. What the board draws that no fixture declares (a Flow of Eneo's, its
 * assistant, files) is left out: nothing points nowhere.
 *
 * Through the entrances' own use cases, so every step writes its audit row: the operator (`operator:cli`, holding
 * `admin.entrances`) makes the entrance and sets its editors; then one of its editors, the first manager among them by
 * id, who may use every thing placed, fills the draft and publishes it, as an editor would (the use cases offer an
 * editor only what they may use themselves). Anything that does not resolve for that editor here, a fixture not
 * registered, say, is left out and said. Idempotent: an entrance at the address that an editor has changed or published
 * is kept as it is; one only made, by an earlier run that stopped, is finished. `--replace` removes the entrance at the
 * address first, through the use case and with its audit row, and seeds it anew: how an entrance seeded before the
 * guidance page or the tools existed gets them.
 *
 * Runs inside the app container with the server's local settings (DATABASE_URL, MASTER_KEY, PUBLIC_URL), after the
 * provisioner has pushed the directory and `bun run dev:connectors` has registered the fixtures; that command runs it
 * last.
 *
 *   bun scripts/entrance-seed.ts [--replace]
 *
 * Synthetic data only.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { closeDatabase } from '@clew/db';
import type { AuthenticatedContext, ConnectorAudience } from '@clew/contracts';
import {
  entranceEditorSettings,
  entranceItemRef,
  type EntranceDocument,
  type EntranceItem,
  type EntrancePage,
  type EntrancePageEntry,
} from '@clew/contracts/entrances';
import { inAudience } from '@clew/connectors';
import { postgresConnectorStore } from '../apps/server/src/connectors/adapters/postgres';
import { applyAllRows } from '../apps/server/src/connectors/reconcile';
import {
  CONNECTOR_CALL_MS,
  bundledIds,
  internalIds,
  offAtFirstBoot,
  registry,
} from '../apps/server/src/connectors/registry';
import {
  registerConnector,
  secretPurpose,
  settingPurpose,
  unregisterConnector,
} from '../apps/server/src/connectors/remote';
import { openSecret, sealSecret } from '../apps/server/src/auth-crypto';
import { entrances } from '../apps/server/src/composition/entrances';
import { directoryPeople } from '../apps/server/src/composition/entrance-reach';
import { systemContext } from '../apps/server/src/system-context';
import { requireFixtureDevelopment } from './fixture-development';
import { DEVELOPMENT_ROUND } from './talk-round';

export const SLUG = 'chef';
/** HR-avdelningen of the synthetic directory (`scripts/provisioner/directory.ts`) keeps the managers' entrance. */
export const EDITORS: ConnectorAudience = { mode: 'selected', units: ['unit-hr'] };
const managers: ConnectorAudience = { mode: 'selected', roles: ['manager'] };
const view = (key: string, capability: string, line: string): EntranceItem => ({ kind: 'view', key, capability, line });
const figure = (key: string, connector: string, area: string, line: string): EntranceItem => ({
  kind: 'figure',
  key,
  connector,
  area,
  line,
});
const action = (key: string, capability: string, line: string): EntranceItem => ({
  kind: 'action',
  key,
  capability,
  line,
});
/** A tool of a connected system (D179), `<connector>:<ref>`. */
const tool = (key: string, id: string, line: string): EntranceItem => ({ kind: 'tool', key, id, line });
/** A place of the intranet stand-in by its id in the fixture's menu, on Clew's own address; none without one. */
function intranetLink(key: string, place: string, line: string): EntranceItem[] {
  const origin = process.env.PUBLIC_URL?.replace(/\/+$/, '');
  const menu = JSON.parse(readFileSync(resolve(import.meta.dir, '../connectors/intranet/menu.json'), 'utf8')) as {
    items: Array<{ id: string; label: string; href: string }>;
  };
  const found = menu.items.find(item => item.id === place);
  return origin && /^https?:\/\//.test(origin) && found
    ? [{ kind: 'link', key, address: origin + found.href, name: found.label, line }]
    : [];
}
/** The page's key and address inside the entrance. */
export const REHAB_PAGE = { key: 'rehabilitering', slug: 'rehabilitering-steg-for-steg' };
const card = (id: string, title: string, text: string) => ({ id, title, text });
const option = (id: string, label: string, title: string, text: string) => ({ id, label, title, text });
const tick = (id: string, label: string, description?: string) => ({
  id,
  label,
  ...(description ? { description } : {}),
});
/**
 * "Rehabilitering steg för steg", a guidance page for managers (board 18 lists it under Vägledning), written of the
 * kinds of block a draft may hold: steps, a notice, a chooser, a checklist in groups, a comparison, cards to the
 * entrance's own tools, questions with an outcome, a text to copy and the reader's manager as the contact person. The
 * rules it states are the Swedish employer's in general (sick pay days 2 to 14, a doctor's certificate from day 8, the
 * report to Försäkringskassan after day 14, a plan for the return to work by day 30); a municipality writes its own
 * routine in. Synthetic.
 */
export function rehabPage(): EntrancePage {
  const blocks: EntrancePageEntry[] = [
    {
      kind: 'text',
      id: 'inledning',
      text: 'När någon i ditt team blir sjuk är det du som chef som ansvarar för att arbetet med rehabilitering kommer i gång. Det handlar om att hålla kontakten, göra det lagen kräver i tid och tillsammans med medarbetaren se vad som kan underlätta en återgång.\n\nSidan följer sjukperioden från första dagen. Kommunens egen rutin och HR:s stöd gäller före det som står här.',
    },
    { kind: 'part', id: 'sjukperioden', heading: 'Det här gäller under sjukperioden', short: 'Sjukperioden' },
    {
      kind: 'cards',
      id: 'steg',
      layout: 'steps',
      cards: [
        card(
          'dag-1',
          'Dag 1: sjukanmälan',
          'Medarbetaren sjukanmäler sig till dig. Registrera frånvaron samma dag. Första dagen görs ett karensavdrag.',
        ),
        card(
          'dag-2',
          'Dag 2–14: sjuklön',
          'Kommunen betalar sjuklön. Hör av dig under första veckan och fråga hur det går, men inte om diagnosen.',
        ),
        card(
          'dag-8',
          'Dag 8: läkarintyg',
          'Från och med den åttonde dagen behöver medarbetaren ett läkarintyg. Påminn om det i god tid.',
        ),
        card(
          'dag-15',
          'Efter dag 14: Försäkringskassan',
          'Pågår sjukperioden efter dag 14 anmäler du den till Försäkringskassan inom sju dagar.',
        ),
        card(
          'dag-30',
          'Senast dag 30: plan för återgång',
          'Väntas medarbetaren vara borta minst 60 dagar gör ni en plan för återgång i arbete senast dag 30.',
        ),
      ],
    },
    {
      kind: 'notice',
      id: 'plan-dag-30',
      tone: 'warning',
      title: 'Planen för återgång i arbete har en tidsgräns',
      text: 'Bedömer du att sjukfrånvaron kommer att vara minst 60 dagar ska planen vara klar senast dag 30 i sjukperioden. Gör den tillsammans med medarbetaren och ta hjälp av HR.',
    },
    { kind: 'part', id: 'vad-du-gor', heading: 'Vad du gör beror på hur länge och hur ofta', short: 'Vad du gör' },
    {
      kind: 'chooser',
      id: 'hur-lange',
      question: 'Hur länge har medarbetaren varit sjuk?',
      options: [
        option(
          'under-en-vecka',
          'Kortare än en vecka',
          'Håll kontakten',
          'Hör av dig och fråga hur det går. Mer behövs inte om det inte händer ofta.',
        ),
        option(
          'en-till-tva-veckor',
          'En till två veckor',
          'Be om läkarintyg och boka ett samtal',
          '- Påminn om läkarintyget från dag 8\n- Boka ett samtal om hur det går och vad som kan underlätta',
        ),
        option(
          'langre',
          'Längre än två veckor',
          'Anmäl och planera',
          '- Anmäl till Försäkringskassan inom sju dagar efter dag 14\n- Bedöm om en plan för återgång i arbete behövs\n- Kontakta HR',
        ),
        option(
          'ofta',
          'Ofta korta perioder',
          'Boka ett rehabiliteringssamtal',
          'Sex sjukperioder eller fler på tolv månader är en signal. Boka ett samtal om orsakerna och om vad arbetsplatsen kan göra.',
        ),
      ],
    },
    {
      kind: 'checklist',
      id: 'att-gora',
      groups: [
        {
          id: 'forsta-veckan',
          title: 'Första veckan',
          items: [
            tick('registrera', 'Frånvaron är registrerad', 'Samma dag som sjukanmälan.'),
            tick('kontakt', 'Du har hört av dig och frågat hur det går'),
          ],
        },
        {
          id: 'efter-dag-14',
          title: 'Efter dag 14',
          items: [
            tick('anmalan', 'Sjukfallet är anmält till Försäkringskassan', 'Inom sju dagar.'),
            tick('bedomning', 'Du har bedömt om en plan för återgång behövs'),
          ],
        },
        {
          id: 'tillbaka',
          title: 'När medarbetaren kommer tillbaka',
          items: [
            tick('samtal', 'Ni har haft ett samtal första dagen'),
            tick('uppfoljning', 'Anpassningarna är uppföljda efter två veckor'),
          ],
        },
      ],
    },
    {
      kind: 'comparison',
      id: 'gor-undvik',
      columns: [
        {
          title: 'Gör så här',
          mark: 'good',
          text: '- Hör av dig tidigt och regelbundet\n- Fråga vad som skulle underlätta en återgång\n- Skriv ner det ni kommer överens om',
        },
        {
          title: 'Undvik',
          mark: 'bad',
          text: '- Att fråga om diagnos eller orsak\n- Att vänta på att medarbetaren hör av sig\n- Att lova anpassningar du inte kan hålla',
        },
      ],
    },
    {
      kind: 'questions',
      id: 'utredning',
      title: 'Behöver du starta en rehabiliteringsutredning?',
      scoring: 'points',
      questions: [
        {
          id: 'manga-ganger',
          text: 'Har medarbetaren varit sjuk sex gånger eller fler de senaste tolv månaderna?',
          answers: [
            { id: 'manga-ja', label: 'Ja', points: 2 },
            { id: 'manga-nej', label: 'Nej', points: 0 },
          ],
        },
        {
          id: 'lange',
          text: 'Har sjukfrånvaron pågått längre än fyra veckor?',
          answers: [
            { id: 'lange-ja', label: 'Ja', points: 2 },
            { id: 'lange-nej', label: 'Nej', points: 0 },
          ],
        },
        {
          id: 'arbetet',
          text: 'Har medarbetaren sagt att arbetet påverkar hälsan?',
          answers: [
            { id: 'arbetet-ja', label: 'Ja', points: 1 },
            { id: 'arbetet-nej', label: 'Nej', points: 0 },
            { id: 'arbetet-vet-inte', label: 'Vet inte', outcome: 'fraga-hr' },
          ],
        },
      ],
      outcomes: [
        { id: 'folj-upp', title: 'Fortsätt följa upp', text: 'Håll kontakten som vanligt.', min: 0, max: 0 },
        {
          id: 'rehabsamtal',
          title: 'Boka ett rehabiliteringssamtal',
          text: 'Prata om hur arbetet fungerar och vad som kan anpassas.',
          min: 1,
          max: 1,
        },
        {
          id: 'utred',
          title: 'Starta en rehabiliteringsutredning',
          text: 'Kontakta HR, som hjälper dig att utreda behovet av åtgärder.',
          min: 2,
        },
        { id: 'fraga-hr', title: 'Fråga HR', text: 'Ta reda på mer tillsammans med HR innan du bestämmer dig.' },
      ],
    },
    {
      kind: 'copy',
      id: 'meddelande',
      title: 'Ett meddelande till medarbetaren',
      text: 'Hej! Jag hoppas att du mår bättre. Hör av dig när du vet mer om när du kan komma tillbaka, och säg till om det finns något i arbetet som vi kan anpassa. Ingen brådska, ta hand om dig.',
    },
    { kind: 'part', id: 'verktyg', heading: 'Det du behöver i systemen', short: 'Verktyg' },
    {
      kind: 'cards',
      id: 'i-systemen',
      cards: [
        {
          id: 'franvaron',
          item: view('sida-franvaro', 'hr.absenceOverview', 'Vem som är frånvarande och hur länge.') as Extract<
            EntranceItem,
            { kind: 'view' }
          >,
        },
        {
          id: 'rutinen',
          item: view('sida-rehabrutin', 'hr.rehabRoutine', 'Kommunens rutin, med vad du ska göra när.') as Extract<
            EntranceItem,
            { kind: 'view' }
          >,
        },
      ],
    },
    { kind: 'part', id: 'stod', heading: 'Behöver du stöd?', short: 'Stöd' },
    {
      kind: 'contact',
      id: 'din-chef',
      role: { kind: 'manager' },
      line: 'Din närmaste chef, om ett ärende blir svårt.',
    },
  ];
  return {
    ...REHAB_PAGE,
    title: 'Rehabilitering steg för steg',
    line: 'Från första sjukdagen till återgång i arbete, med vad du ska göra när.',
    blocks,
  };
}
/** The managers' entrance as boards 18 and 19 draw it, of what the fixtures declare, and its guidance page. */
export function managersEntrance(): EntranceDocument {
  return {
    name: 'Chef',
    line: 'Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.',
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
              figure('sjukfranvaro', 'qlik', 'sick-leave', 'Sjukfrånvaron, månad för månad.'),
              figure('ekonomi', 'qlik', 'economy', 'Utfall mot budget.'),
              figure('bemanning', 'timesheet', 'staffing', 'Dagens pass och vem som saknas.'),
              figure('arbetsmiljo', 'incidents', 'work-environment', 'Avvikelser och tillbud som är öppna.'),
            ],
          },
          {
            key: 'verktyg',
            heading: 'Verktyg',
            line: 'Det du gör som chef, samlat från flera system.',
            items: [
              action('rapportera', 'incidents.report', 'Anmäl en händelse eller en risk i arbetsmiljön.'),
              view('ledighet', 'hr.leaveRequests', 'Ansökningar som väntar på ditt beslut.'),
              view('fakturor', 'finance.invoices', 'Fakturor som väntar på din attest.'),
              view('franvaro', 'hr.absenceOverview', 'Vem som är frånvarande och hur länge.'),
              view('pass', 'timesheet.today', 'Dagens pass på din enhet.'),
              tool('utskick', 'communication:mailing', 'Ett brev till hushållen i områdena du väljer, som en PDF.'),
              tool('sammanfatta', 'communication:summary', 'En kort sammanfattning i punktform av en text.'),
            ],
          },
          {
            key: 'vagledning',
            heading: 'Vägledning',
            line: 'Så gör du, steg för steg.',
            items: [
              view('rehab', 'hr.rehabRoutine', 'Från första sjukdagen till avslut, med vad du ska göra när.'),
              ...intranetLink(
                'arbetsmiljoansvar',
                'anstallning-arbetsmiljo',
                'Det som gäller för anställning och ditt arbetsmiljöansvar.',
              ),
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
            heading: 'Kom igång',
            line: 'Det du behöver de första veckorna som chef.',
            items: [
              view('rehabrutinen', 'hr.rehabRoutine', 'Vad du gör när någon i ditt team blir sjuk.'),
              view('budget', 'finance.budget', 'Budget mot prognos för din enhet.'),
              view('sjuk-per-enhet', 'qlik.sickLeaveByUnit', 'Sjukfrånvaron på dina enheter.'),
              view('viktigt', 'communication.notices', 'Det som är viktigt att läsa nu.'),
              ...intranetLink('kompetens', 'kompetensforsorjning', 'Intranätets sidor om kompetensförsörjning.'),
              {
                kind: 'page',
                key: 'rehab-sidan',
                page: REHAB_PAGE.key,
                line: 'Från första sjukdagen till återgång i arbete.',
              },
            ],
          },
        ],
      },
    ],
    pages: [rehabPage()],
  };
}
/**
 * The document with what is not offered to the editor here left out, each said by its reference: an item of a view, or
 * a card of a page that leads to it (a group of cards left with none goes with them). A link and a page are the
 * entrance's own and stay.
 */
export function offeredOnly(document: EntranceDocument, offered: ReadonlySet<string>) {
  const left: string[] = [];
  const keep = (item: EntranceItem) => {
    if (item.kind === 'link' || item.kind === 'page' || offered.has(entranceItemRef(item))) return true;
    left.push(entranceItemRef(item));
    return false;
  };
  const kept: EntranceDocument = {
    ...document,
    views: document.views.map(v => ({
      ...v,
      sections: v.sections.map(section => ({ ...section, items: section.items.filter(keep) })),
    })),
    ...(document.pages
      ? {
          pages: document.pages.map(page => ({
            ...page,
            blocks: page.blocks.flatMap((entry): EntrancePageEntry[] => {
              if (entry.kind !== 'cards') return [entry];
              const cards = entry.cards.filter(c => !('item' in c) || keep(c.item));
              return cards.length ? [{ ...entry, cards }] : [];
            }),
          })),
        }
      : {}),
  };
  return { document: kept, left: [...new Set(left)] };
}

/** The operator of the development stack, who holds `admin.entrances` and is no person. */
const operator = (): AuthenticatedContext => ({
  id: 'operator',
  name: 'Utvecklingsmiljön',
  unitId: '',
  unitLabel: '',
  role: 'employee',
  organisationId: DEVELOPMENT_ROUND.organisationId,
  principal: { id: 'operator:cli', kind: 'person' },
  capabilities: ['admin.entrances'],
  authorizationVersion: 'operator',
  sessionBinding: 'operator:cli',
  expiresAt: new Date(Date.now() + 60_000).toISOString(),
  authorize: async () => ({ version: 'operator' }),
});
/** The registry as the server has it: the stored rows applied, remote fixtures included. */
async function liveRegistry() {
  await applyAllRows({
    registry,
    store: postgresConnectorStore(),
    secrets: {
      seal: (value, id) => sealSecret(value, secretPurpose(id)),
      open: (sealed, id) => openSecret(sealed, secretPurpose(id)),
      sealSetting: (value, id, key) => sealSecret(value, settingPurpose(id, key)),
      openSetting: (sealed, id, key) => openSecret(sealed, settingPurpose(id, key)),
    },
    live: {
      register: (source, manifest) =>
        registerConnector(registry, source, manifest, undefined, undefined, CONNECTOR_CALL_MS),
      unregister: id => unregisterConnector(registry, id),
    },
    bundled: bundledIds,
    internal: internalIds,
    offAtFirstBoot,
    clock: () => new Date(),
    log: () => undefined,
  });
}

export type SeededEntrance =
  | { state: 'kept' }
  | { state: 'skipped'; reason: string }
  | { state: 'published'; views: number; pages: number; items: number; left: string[] };
/** Seed the managers' entrance; see the file's header. `replace` removes one at the address first. */
export async function seedEntrances(options: { replace?: boolean } = {}): Promise<SeededEntrance> {
  const admin = operator();
  let existing = (await entrances.list(admin)).entrances.find(row => row.slug === SLUG);
  if (existing && options.replace) {
    await entrances.remove(admin, SLUG, existing.id);
    existing = undefined;
  }
  if (existing?.published) return { state: 'kept' };
  if (!existing) await entrances.create(admin, { slug: SLUG, name: 'Chef' });
  let current = await entrances.draft(admin, SLUG);
  // A draft saved since it was made is an editor's: it is theirs to finish.
  if (current.revision > 1) return { state: 'kept' };
  if (current.editors.mode === 'selected' && !current.editors.units?.length && !current.editors.groups?.length)
    current = await entrances.setEditors(admin, SLUG, {
      expected: entranceEditorSettings(current),
      editors: EDITORS,
      publishKept: false,
    });
  await liveRegistry();
  // One of its editors who may use what is placed: the first manager among them, by id.
  const keeper = (await directoryPeople()).find(
    person => person.role === 'manager' && inAudience(current.editors, person),
  );
  const editor = keeper && (await systemContext(keeper.id, 'operator:seed'));
  if (!editor) return { state: 'skipped', reason: 'nobody who keeps it is a manager yet; push the directory first' };
  const offered = new Set((await entrances.offers(editor, SLUG)).offers.map(offer => offer.ref));
  const { document, left } = offeredOnly(managersEntrance(), offered);
  const changed = await entrances.change(editor, SLUG, { id: current.id, revision: current.revision, document });
  await entrances.publish(editor, SLUG, { id: changed.id, revision: changed.revision });
  const items = Object.keys(changed.items).length;
  return { state: 'published', views: document.views.length, pages: document.pages?.length ?? 0, items, left };
}

/** What the seed did, on one line, as `bun run dev:connectors` prints each of its steps. */
export function describeSeededEntrance(seeded: SeededEntrance): string {
  switch (seeded.state) {
    case 'kept':
      return `entrances      kept the entrance "${SLUG}" as its editors have it`;
    case 'skipped':
      return `entrances      not seeded: ${seeded.reason}`;
    case 'published':
      return `entrances      seeded and published "${SLUG}" for managers: ${seeded.views} views, ${seeded.pages} guidance page${seeded.pages === 1 ? '' : 's'}, ${seeded.items} items${seeded.left.length ? `; left out, not offered to its editor here: ${seeded.left.join(', ')}` : ''}`;
  }
}

if (import.meta.main) {
  try {
    process.loadEnvFile(resolve(import.meta.dir, '../apps/server/.env.local'));
  } catch {
    /* settings may come from the environment */
  }
  requireFixtureDevelopment();
  try {
    console.log(describeSeededEntrance(await seedEntrances({ replace: process.argv.includes('--replace') })));
  } finally {
    await closeDatabase();
  }
}
