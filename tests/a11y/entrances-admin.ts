import { isDeepStrictEqual } from 'node:util';
import type { Route } from '@playwright/test';
import type { ConnectorAudience } from '@clew/contracts';
import {
  ENTRANCE_SLUGS_RESERVED,
  entranceItemRef,
  entranceEditorSettings,
  type EntranceEditorsInputType,
  type EntranceCreateInputType,
  type EntranceAdminList,
  type EntranceAdminRow,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceOffer,
} from '@clew/contracts/entrances';
import { NOW } from './data';

/**
 * Administration › Ingångar (D178) as the browser sees it, answered over the mock's own state as the server would
 * (`apps/server/src/routes/entrances-admin.ts`, `modules/entrances/usecases.ts`): the list of the entrances the person
 * keeps, every one for whoever holds `admin.entrances`; one draft with each item's check; what the editor may place,
 * with "Erbjuds" counted; a change made against the draft's revision, refused with the 409 when another editor saved
 * since (`savedElsewhere`); publishing, refused to an editor when an administrator keeps it; the editors; removal;
 * the draft as a file (`/export`), and a new entrance taken in from one (`document`). A guidance page's entries are
 * held to the rules the server holds them to that a spec reaches (`pagesProblem`): a link in a text, a test's one right
 * answer, and files, which no draft may hold yet.
 *
 * Two entrances: Chefer (`managers`), a draft with changes not yet published and an item of the HR system that no
 * longer resolves for the editor, kept by the unit IT och digitalisering; and Kommunikation (`communication`),
 * published as it stands, kept by the group Rektorer with publishing kept to an administrator. The units and the group
 * are the suite's own (`data.ts`), so the audience editor names them.
 */
export const MANAGERS = 'managers';
export const COMMUNICATION = 'communication';
const CONFLICT = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.';
const UNKNOWN = 'Okänd adress.';
const DENIED = 'Du saknar behörighet för åtgärden.';
const PUBLISH_KEPT = 'Den här ingången publiceras av en administratör.';
const NOT_OFFERED = 'Du kan bara lägga till sådant som du själv får använda.';
/** The server's refusals of a new entrance's address and editors (`modules/entrances/usecases.ts`). */
export const RESERVED_ADDRESS = 'Den adressen används av Clew. Välj en annan adress för ingången.';
export const EDITORS_NAMED = 'Välj vilka som får ändra ingången bland roller, enheter och grupper.';

/** What the connected systems declare that the editor may use: a hundred is realistic, these are enough to read. */
export const offers = (): EntranceOffer[] => [
  {
    kind: 'figure',
    ref: 'figure:hr/sickLeave',
    connector: 'hr',
    area: 'sickLeave',
    name: 'Sjukfrånvaro',
    description: 'Senaste månadens sjukfrånvaro för läsarens enhet.',
    source: 'Personalsystemet',
    offered: { count: 198, of: 212 },
  },
  {
    kind: 'view',
    ref: 'view:hr.absenceByUnit',
    capability: 'hr.absenceByUnit',
    connector: 'hr',
    name: 'Sjukfrånvaro per enhet',
    description: 'Månad för månad, för de enheter läsaren leder.',
    source: 'Personalsystemet',
    offered: { count: 198, of: 212 },
  },
  {
    kind: 'view',
    ref: 'view:finance.budget',
    capability: 'finance.budget',
    connector: 'finance',
    name: 'Budgetuppföljning',
    description: 'Konton och avvikelser för läsarens kostnadsställen.',
    source: 'Ekonomisystemet',
    offered: { count: 187, of: 212 },
  },
  {
    kind: 'action',
    ref: 'action:servicedesk.orderForNewcomer',
    capability: 'servicedesk.orderForNewcomer',
    connector: 'servicedesk',
    name: 'Beställ till ny medarbetare',
    description: 'Dator, telefon och behörigheter inför första dagen.',
    source: 'IT-tjänster',
    offered: { count: 212, of: 212 },
  },
  {
    kind: 'assistant',
    ref: 'assistant:eneo:hr-assistant',
    id: 'eneo:hr-assistant',
    connector: 'eneo',
    name: 'HR-assistenten',
    description: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
    source: 'Eneo',
    offered: 'source-decides',
  },
  {
    kind: 'view',
    ref: 'view:incidents.open',
    capability: 'incidents.open',
    connector: 'incidents',
    name: 'Öppna tillbud',
    source: 'Avvikelsesystemet',
  },
];
/** Things that exist and were placed by someone who may use them, but not the editor reading the draft. */
const LOST = new Set(['view:hr.salaryReview']);
/**
 * What the server names a lost thing by when the editor may know of its system (D23: switched on and they in its
 * audience): its title and the system. Said only while `knownLost` is set; otherwise the editor is outside its audience.
 */
const LOST_NAMES: Record<string, { name: string; source: string }> = {
  'view:hr.salaryReview': { name: 'Lönerevision', source: 'Personalsystemet' },
};

interface Record_ {
  id: string;
  slug: string;
  draft: EntranceDocument;
  revision: number;
  published: EntranceDocument | null;
  publishedRevision: number | null;
  editors: ConnectorAudience;
  publishKept: boolean;
  updatedAt: string;
  publishedAt: string | null;
}
const managersDraft = (): EntranceDocument => ({
  name: 'Chefer',
  line: 'Det du behöver som chef, från alla system',
  audience: { mode: 'selected', roles: ['manager'] },
  views: [
    {
      key: 'view-chef',
      name: 'Chef',
      opensFirstFor: { mode: 'all' },
      sections: [
        {
          key: 'section-unit',
          heading: 'Din enhet',
          line: 'Siffror för den enhet du leder.',
          items: [
            {
              kind: 'figure',
              key: 'item-sick',
              connector: 'hr',
              area: 'sickLeave',
              line: 'Senaste månadens sjukfrånvaro för läsarens enhet.',
            },
            { kind: 'view', key: 'item-salary', capability: 'hr.salaryReview', line: 'Lönerevisionen i år.' },
            {
              kind: 'view',
              key: 'item-budget',
              capability: 'finance.budget',
              line: 'Konton och avvikelser för läsarens kostnadsställen.',
            },
          ],
        },
        {
          key: 'section-help',
          heading: 'Ta hjälp av HR',
          items: [
            {
              kind: 'link',
              key: 'item-handbook',
              name: 'Chefshandboken',
              address: 'https://intranat.kommunen.se/chefshandboken',
            },
          ],
        },
        { key: 'section-new', heading: 'Ny som chef', items: [] },
      ],
    },
    {
      key: 'view-rektor',
      name: 'Rektor',
      opensFirstFor: { mode: 'selected', groups: ['S-1-5-21-rektorer'] },
      sections: [{ key: 'section-year', heading: 'Rektorns år', items: [] }],
    },
  ],
});
const communicationDraft = (): EntranceDocument => ({
  name: 'Kommunikation',
  line: 'För alla som kommunicerar i tjänsten',
  audience: { mode: 'all' },
  views: [{ key: 'view-all', name: 'Medarbetare', opensFirstFor: { mode: 'all' }, sections: [] }],
});
const names = {
  units: { 'unit-it': 'IT och digitalisering', 'unit-skola': 'Bergsåkers skola', 'unit-omsorg': 'Hemtjänst Centrum' },
  groups: { 'S-1-5-21-rektorer': 'Rektorer', 'S-1-5-21-it-staff': 'IT-personal' },
};
const itemsOf = (document: EntranceDocument): EntranceItem[] =>
  document.views.flatMap(v => v.sections.flatMap(s => s.items));
/** The items of the cards on the document's guidance pages, which the server checks and resolves as items. */
const cardItemsOf = (document: EntranceDocument): EntranceItem[] =>
  (document.pages ?? []).flatMap(page =>
    page.blocks.flatMap(entry =>
      entry.kind === 'cards' ? entry.cards.flatMap(card => ('item' in card ? [card.item] : [])) : [],
    ),
  );
const LINK_PROBLEM =
  'En länk i en text får bara gå till en adress som börjar med https://, http:// eller mailto:, till en sida i Clew eller till en del av sidan.';
/** What the server refuses of a draft's pages that a spec reaches, in its words (`modules/entrances/domain.ts`). */
export function pagesProblem(document: EntranceDocument): string | undefined {
  for (const page of document.pages ?? [])
    for (const entry of page.blocks) {
      if (entry.kind === 'files')
        return 'Filer kan inte läggas på en sida ännu: var filer och bilder ska sparas är inte bestämt.';
      const texts = entry.kind === 'text' ? [entry.text] : entry.kind === 'notice' && entry.text ? [entry.text] : [];
      for (const text of texts)
        for (const [, address] of text.matchAll(/\]\(\s*([^\s)]*)/g))
          if (!/^(https?:\/\/\S+|mailto:\S+|\/(?!\/)\S*|#[\w-]+)$/i.test(address!)) return LINK_PROBLEM;
      if (
        entry.kind === 'questions' &&
        entry.scoring === 'correct' &&
        entry.questions.some(q => q.answers.filter(a => a.correct).length !== 1)
      )
        return 'Varje fråga i ett test har ett enda rätt svar.';
    }
  return undefined;
}
const trimmed = (document: EntranceDocument): EntranceDocument => JSON.parse(JSON.stringify(document));

export class EntrancesAdminMock {
  records: Record_[] = [
    {
      id: 'e-managers',
      slug: MANAGERS,
      draft: managersDraft(),
      revision: 4,
      published: { ...managersDraft(), views: managersDraft().views.slice(0, 1) },
      publishedRevision: 3,
      editors: { mode: 'selected', units: ['unit-it'] },
      publishKept: false,
      updatedAt: '2026-11-03T14:00:00.000Z',
      publishedAt: '2026-11-02T09:00:00.000Z',
    },
    {
      id: 'e-communication',
      slug: COMMUNICATION,
      draft: communicationDraft(),
      revision: 2,
      published: communicationDraft(),
      publishedRevision: 2,
      editors: { mode: 'selected', groups: ['S-1-5-21-rektorer'] },
      publishKept: true,
      updatedAt: '2026-10-28T10:00:00.000Z',
      publishedAt: '2026-10-28T10:00:00.000Z',
    },
  ];
  /** The entrances the session's person keeps as an editor; whoever holds `admin.entrances` keeps every one. */
  keeps: string[] = [];
  offers: EntranceOffer[] = offers();
  /** Every write, in order, with its body. */
  writes: Array<{ method: string; path: string; body?: unknown }> = [];
  /** Every entrance made, as the body that made it. */
  created: EntranceCreateInputType[] = [];
  /** The next change of the draft finds it saved by another editor since: the 409. */
  savedElsewhere = false;
  /** How long a change of the draft takes to answer, in ms. */
  changeDelay = 0;
  /** The change of the draft with this number (the first is 1) is refused with this sentence, a 400. */
  refuseOn: { put: number; message: string } | null = null;
  /** How many changes of the draft were asked for. */
  puts = 0;
  /** The list's read fails (a 503), as when the database does not answer. */
  listFails = false;
  /** How often the list was read. */
  listReads = 0;
  /**
   * The draft is answered with no item's check and no names, as the server answers after a saved change whose
   * follow-up reads failed: every item is then unknown, not unresolved.
   */
  bare = false;
  /** The editor may know of the system of a lost thing: the check names it by its title, and it still does not resolve. */
  knownLost = false;
  /**
   * The references whose system did not answer when it was asked for the editor, each with the system's label: the
   * check says so, with no name, instead of that the thing does not resolve for them.
   */
  silent: Record<string, string> = {};

  constructor(options: { empty?: boolean } = {}) {
    if (options.empty) this.records = [];
  }
  private record(slug: string, holds: boolean) {
    const found = this.records.find(r => r.slug === slug);
    return found && (holds || this.keeps.includes(slug)) ? found : undefined;
  }
  private check(item: EntranceItem, document: EntranceDocument): EntranceItemCheck {
    if (item.kind === 'link') return { resolves: true };
    // A page is the entrance's own: it resolves while the document holds it, named by its title.
    if (item.kind === 'page') {
      const page = document.pages?.find(p => p.key === item.page);
      return page ? { resolves: true, name: page.title } : { resolves: false };
    }
    const ref = entranceItemRef(item);
    if (this.silent[ref]) return { resolves: false, silent: true, source: this.silent[ref] };
    const offer = this.offers.find(o => o.ref === ref);
    if (!offer || LOST.has(ref))
      return this.knownLost && LOST_NAMES[ref] ? { resolves: false, ...LOST_NAMES[ref] } : { resolves: false };
    return {
      resolves: true,
      name: offer.name,
      source: offer.source,
      ...(offer.offered && offer.offered !== 'source-decides' && offer.offered.count === 0 ? { nobody: true } : {}),
    };
  }
  private counts(document: EntranceDocument): Record<EntranceItemKind, number> {
    const counts = { view: 0, figure: 0, assistant: 0, action: 0, link: 0, page: 0, tool: 0 };
    for (const item of itemsOf(document)) counts[item.kind]++;
    return counts;
  }
  private fields(r: Record_) {
    return {
      id: r.id,
      slug: r.slug,
      editors: r.editors,
      publishKept: r.publishKept,
      published: r.published !== null,
      changed: r.publishedRevision !== r.revision,
      updatedAt: r.updatedAt,
      publishedAt: r.publishedAt,
    };
  }
  row(r: Record_): EntranceAdminRow {
    return {
      ...this.fields(r),
      name: r.draft.name,
      ...(r.draft.line ? { line: r.draft.line } : {}),
      audience: r.draft.audience,
      views: r.draft.views.map(v => v.name),
      counts: this.counts(r.draft),
    };
  }
  view(r: Record_, holds: boolean): EntranceAdminView {
    return {
      ...this.fields(r),
      draft: r.draft,
      revision: r.revision,
      publishedRevision: r.publishedRevision,
      mayPublish: holds || !r.publishKept,
      mayManage: holds,
      items: this.bare
        ? {}
        : Object.fromEntries(
            [...itemsOf(r.draft), ...cardItemsOf(r.draft)].map(item => [item.key, this.check(item, r.draft)]),
          ),
      names: this.bare ? { units: {}, groups: {} } : names,
    };
  }
  /** What the session says (`keepsEntrance`): the person holds the capability, or keeps an entrance as its editor. */
  keepsAny(holds: boolean): boolean {
    return holds || this.records.some(r => this.keeps.includes(r.slug));
  }
  list(holds: boolean): EntranceAdminList {
    return {
      entrances: this.records.filter(r => holds || this.keeps.includes(r.slug)).map(r => this.row(r)),
      mayCreate: holds,
      names,
    };
  }
  /** Answers `/api/admin/entrances…` (the path without `/api`); `holds` is whether the session holds `admin.entrances`. */
  async handle(route: Route, path: string, holds: boolean) {
    const request = route.request(),
      method = request.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const refuse = (status: number, error: string) =>
      route.fulfill({ status, json: { error, ...(status === 403 ? { code: 'denied' } : {}) } });
    const body = () => (request.postData() ? request.postDataJSON() : undefined);
    if (method !== 'GET') this.writes.push({ method, path, body: body() });
    if (path === '/admin/entrances') {
      if (method === 'GET') {
        this.listReads++;
        if (this.listFails) return refuse(503, 'Något gick fel. Försök igen.');
        return json(this.list(holds));
      }
      if (!holds) return refuse(403, DENIED);
      const { slug, name, document, audience, editors } = body() as EntranceCreateInputType;
      if (ENTRANCE_SLUGS_RESERVED.includes(slug)) return refuse(400, RESERVED_ADDRESS);
      if (!name.trim()) return refuse(400, 'Ge ingången ett namn.');
      if (editors?.mode === 'all') return refuse(400, EDITORS_NAMED);
      if (this.records.some(r => r.slug === slug)) return refuse(400, 'Adressen används redan av en annan ingång.');
      // A document taken in is held to every rule of a draft, under the name given and with the readers chosen.
      const problem = document ? pagesProblem(document) : undefined;
      if (problem) return refuse(400, problem);
      this.created.push(body() as EntranceCreateInputType);
      const made: Record_ = {
        id: `e-${slug}`,
        slug,
        draft: document
          ? { ...trimmed(document), name: name.trim(), ...(audience ? { audience } : {}) }
          : // Without a file, one view named as the entrance and opened first for everyone, as the server makes it.
            {
              name: name.trim(),
              audience: audience ?? { mode: 'all' },
              views: [{ key: 'view-first', name: name.trim(), opensFirstFor: { mode: 'all' }, sections: [] }],
            },
        revision: 1,
        published: null,
        publishedRevision: null,
        editors: editors ?? { mode: 'selected' },
        publishKept: false,
        updatedAt: NOW,
        publishedAt: null,
      };
      this.records.push(made);
      return json(this.view(made, holds), 201);
    }
    const match = /^\/admin\/entrances\/([^/]+)(\/offers|\/draft|\/publish|\/editors|\/export)?$/.exec(path);
    const r = match ? this.record(decodeURIComponent(match[1]!), holds) : undefined;
    if (!match || !r) return refuse(404, UNKNOWN);
    const part = match[2];
    if (!part && method === 'GET') return json(this.view(r, holds));
    if (!part && method === 'DELETE') {
      if (!holds) return refuse(403, DENIED);
      if (new URL(request.url()).searchParams.get('id') !== r.id)
        return refuse(409, 'En annan ingång finns nu på adressen. Ingen ingång togs bort.');
      this.records = this.records.filter(x => x !== r);
      return route.fulfill({ status: 204, body: '' });
    }
    if (part === '/offers') return json({ offers: this.offers });
    if (part === '/export')
      return route.fulfill({
        status: 200,
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Content-Disposition': `attachment; filename="${r.slug}.entrance.json"`,
        },
        body: JSON.stringify(r.draft, null, 2) + '\n',
      });
    if (part === '/draft' && method === 'PUT') {
      if (this.changeDelay) await new Promise(resolve => setTimeout(resolve, this.changeDelay));
      const { id, revision, document } = body() as { id: string; revision: number; document: EntranceDocument };
      this.puts++;
      if (this.refuseOn?.put === this.puts) return refuse(400, this.refuseOn.message);
      if (this.savedElsewhere) {
        this.savedElsewhere = false;
        r.revision += 1;
        r.draft = { ...r.draft, line: 'Ändrad av en annan redaktör' };
      }
      for (const view of document.views) {
        if (!view.name.trim()) return refuse(400, 'Ge varje vy ett namn.');
        const figures = view.sections.flatMap(s => s.items).filter(i => i.kind === 'figure').length;
        if (figures > 4) return refuse(400, 'En vy kan visa högst 4 siffror.');
        if (view.sections.some(s => !s.heading.trim())) return refuse(400, 'Ge varje avsnitt en rubrik.');
      }
      const problem = pagesProblem(document);
      if (problem) return refuse(400, problem);
      if (id !== r.id || revision !== r.revision) return refuse(409, CONFLICT);
      const before = new Set([...itemsOf(r.draft), ...cardItemsOf(r.draft)].map(i => entranceItemRef(i)));
      const added = [...itemsOf(document), ...cardItemsOf(document)].filter(
        i => i.kind !== 'link' && i.kind !== 'page' && !before.has(entranceItemRef(i)),
      );
      if (added.some(i => !this.offers.some(o => o.ref === entranceItemRef(i)))) return refuse(400, NOT_OFFERED);
      r.draft = trimmed(document);
      r.revision += 1;
      r.updatedAt = NOW;
      return json(this.view(r, holds));
    }
    if (part === '/publish' && method === 'POST') {
      if (!(holds || !r.publishKept)) return refuse(403, PUBLISH_KEPT);
      const { id, revision } = body() as { id: string; revision: number };
      if (id !== r.id || revision !== r.revision) return refuse(409, CONFLICT);
      if (!r.draft.views.length) return refuse(400, 'Ingången behöver minst en vy för att kunna publiceras.');
      r.published = trimmed(r.draft);
      r.publishedRevision = r.revision;
      r.publishedAt = NOW;
      return json(this.view(r, holds));
    }
    if (part === '/editors' && method === 'PUT') {
      if (!holds) return refuse(403, DENIED);
      const { expected, editors, publishKept } = body() as EntranceEditorsInputType;
      if (!isDeepStrictEqual(expected, entranceEditorSettings(r))) return refuse(409, 'Inställningarna har ändrats.');
      // As the server refuses it: editors are always chosen, never everyone.
      if (editors.mode === 'all')
        return refuse(400, 'Välj vilka som får ändra ingången bland roller, enheter och grupper.');
      r.editors = editors;
      r.publishKept = publishKept;
      return json(this.view(r, holds));
    }
    return refuse(404, UNKNOWN);
  }
  /** The draft of one entrance as the mock holds it now. */
  draft(slug: string): EntranceDocument {
    return this.records.find(r => r.slug === slug)!.draft;
  }
}
