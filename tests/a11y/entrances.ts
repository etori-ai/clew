import type { Route } from '@playwright/test';
import type { AreaFigure, EffectPreview, StandaloneAction, Thread } from '@clew/contracts';
import type {
  EntranceAssistants,
  EntranceFigureValue,
  EntranceListing,
  EntranceOverview,
  EntranceOverviewRow,
  EntranceReadAssistant,
  EntranceReading,
  EntranceReadTool,
  EntranceTools,
  FavouriteCard,
  FavouriteInputType,
  FavouritePending,
  FavouritesAnswer,
  FavouriteSourcesAnswer,
  FavouriteStarred,
} from '@clew/contracts/entrances';
import { NOW, thread } from './data';

/**
 * Audience entrances (D165) as a reader's browser sees them, answered over the mock's own state as the server's reader
 * routes would (`apps/server/src/routes/entrances.ts`): the published entrances the reader may read, one resolved for
 * them (anything else the one 404, "Okänd adress."), a placed figure's value one request at a time, and the assistants
 * the reader may ask; and the actions that stand by themselves (`/api/actions`), which an entrance's card starts. The
 * content is the managers' entrance of canvas boards 18 and 19, on the assumed content those boards draw: what the
 * page holds is invented, the shape is the contract's.
 */
export const MANAGERS = 'chef';
export const MANAGERS_PATH = '/entrances/chef';
export const NEW_MANAGER_VIEW = 'ny-som-chef';
export const UNKNOWN = 'Okänd adress.';
/** The server's refusal of a 25th star (`FAVOURITES_FULL`, `modules/entrances/usecases.ts`). */
export const FAVOURITES_FULL =
  'Du kan ha högst 24 saker i Mina verktyg. Ta bort en stjärna innan du lägger till en ny.';

/** An execute about nobody that asks, with a required text, a required choice and an optional message, and an effect. */
export const ORDER: StandaloneAction = {
  capability: 'servicedesk.newcomer',
  connector: 'servicedesk',
  source: 'IT-tjänster',
  title: 'Beställ till ny medarbetare',
  description: 'Beställer dator, telefon och behörigheter inför första dagen.',
  kind: 'execute',
  path: {
    asks: [
      { kind: 'text', property: 'name', label: 'Den nya medarbetarens namn', required: true },
      {
        kind: 'choice',
        property: 'kit',
        label: 'Utrustning',
        required: true,
        options: [
          { value: 'laptop', label: 'Bärbar dator och telefon' },
          { value: 'desk', label: 'Stationär dator' },
        ],
      },
      { kind: 'long-text', property: 'note', label: 'Meddelande till IT', required: false },
    ],
    effect: true,
    description: 'Beställer dator, telefon och behörigheter inför första dagen.',
  },
};
/** A propose about nobody that asks one thing and has no effect read: "Det här händer" is its description. */
export const REPORT: StandaloneAction = {
  capability: 'incidents.reportNearMiss',
  connector: 'incidents',
  source: 'Avvikelsesystemet',
  title: 'Rapportera tillbud',
  description: 'Förbereder en anmälan av ett tillbud i arbetsmiljön.',
  kind: 'propose',
  path: {
    asks: [{ kind: 'text', property: 'what', label: 'Vad hände', required: true }],
    effect: false,
    description: 'Förbereder en anmälan av ett tillbud i arbetsmiljön.',
  },
};

/**
 * Another system's assistant the reader may ask, placed in Verktyg between the two actions: the suite's own
 * (`hrAssistant` in `data.ts`), so the conversation it opens has it beside the transcript.
 */
export const HR_ASSISTANT: EntranceReadAssistant = {
  kind: 'assistant',
  key: 'hr-assistenten',
  ref: 'assistant:kunskap:hr',
  view: 'chef',
  section: 'verktyg',
  order: 2,
  id: 'kunskap:hr',
  name: 'HR-assistenten',
  connector: 'kunskap',
  source: 'Kunskapsbanken',
  line: 'Svarar på frågor om avtal, ledighet och arbetsrätt.',
};
/** An assistant in a section of its own, which the page draws only when the assistants say the reader may ask it. */
export const GUIDE_ASSISTANT: EntranceReadAssistant = {
  kind: 'assistant',
  key: 'chefsguiden',
  ref: 'assistant:kunskap:chefsguiden',
  view: 'chef',
  section: 'fraga',
  order: 0,
  id: 'kunskap:chefsguiden',
  name: 'Chefsguiden',
  connector: 'kunskap',
  source: 'Kunskapsbanken',
};

/** An entrance the person reads, as Ingångar lists it. */
export const readsRow = (r: Pick<EntranceReading, 'slug' | 'name' | 'line'>): EntranceOverviewRow => ({
  name: r.name,
  ...(r.line ? { line: r.line } : {}),
  access: 'reads',
  slug: r.slug,
});
/** Published entrances the test person does not read: named in Ingångar, without an address. */
export const NOT_READ_ROWS: EntranceOverviewRow[] = [
  { name: 'Kommunikation', line: 'För alla som kommunicerar i tjänsten.', access: 'none' },
  { name: 'Skolsköterskor', access: 'none' },
];

/** The managers' entrance as the server resolves it for the test person, a manager (boards 18 and 19). */
export const managersEntrance = (): EntranceReading => ({
  slug: MANAGERS,
  name: 'Chef',
  line: 'Läget på din enhet, verktyg och vägledning i ditt uppdrag som chef.',
  opensFirst: 'chef',
  // The test person reads it and keeps nothing of it; a spec that makes them its editor sets `keeps`.
  keeps: false,
  starred: [],
  views: [
    {
      key: 'chef',
      name: 'Chef',
      sections: [
        {
          key: 'din-enhet',
          heading: 'Din enhet',
          line: 'Skönsmons skola, 34 medarbetare.',
          items: [
            {
              kind: 'figure',
              key: 'sjukfranvaro',
              ref: 'figure:qlik/sick-leave',
              order: 0,
              connector: 'qlik',
              area: 'sick-leave',
              name: 'Sjukfrånvaro',
              source: 'Beslutsstödet',
            },
            {
              kind: 'figure',
              key: 'budget',
              ref: 'figure:finance/budget',
              order: 1,
              connector: 'finance',
              area: 'budget',
              name: 'Budget',
              source: 'Ekonomisystemet',
            },
            {
              kind: 'figure',
              key: 'vikarier',
              ref: 'figure:hr/staffing',
              order: 2,
              connector: 'hr',
              area: 'staffing',
              name: 'Bemanning',
              source: 'Bemanningssystemet',
            },
            {
              kind: 'figure',
              key: 'tillbud',
              ref: 'figure:incidents/incidents',
              order: 3,
              connector: 'incidents',
              area: 'incidents',
              name: 'Avvikelser',
              source: 'Avvikelsesystemet',
            },
          ],
        },
        {
          key: 'verktyg',
          heading: 'Verktyg',
          line: 'Det du gör som chef, samlat från flera system.',
          items: [
            {
              kind: 'view',
              key: 'telefonbok',
              ref: 'view:phonebook.directory',
              order: 0,
              capability: 'phonebook.directory',
              name: 'Telefonbok',
              connector: 'phonebook',
              source: 'Telefonboken',
              line: 'Kollegor, enheter och kontaktvägar.',
              path: '/tools/phonebook.directory',
            },
            {
              kind: 'action',
              key: 'bestall',
              ref: `action:${ORDER.capability}`,
              order: 1,
              capability: ORDER.capability,
              name: ORDER.title,
              connector: ORDER.connector,
              source: ORDER.source,
              line: 'Dator, telefon och behörigheter inför första dagen.',
            },
            {
              kind: 'action',
              key: 'tillbud',
              ref: `action:${REPORT.capability}`,
              order: 3,
              capability: REPORT.capability,
              name: REPORT.title,
              connector: REPORT.connector,
              source: REPORT.source,
              line: 'Anmäl en händelse eller en risk i arbetsmiljön.',
            },
          ],
        },
        // Only an assistant is placed here: the section is in the answer with nothing else in it.
        { key: 'fraga', heading: 'Fråga om ditt uppdrag', items: [] },
        {
          key: 'vagledning',
          heading: 'Vägledning',
          line: 'Så gör du, steg för steg.',
          items: [
            {
              kind: 'link',
              key: 'ny-som-chef',
              ref: 'link:https://kompetens.example.se/ny-som-chef',
              order: 0,
              address: 'https://kompetens.example.se/ny-som-chef',
              name: 'Ny som chef',
              line: 'Kommunens introduktionsutbildning för nya chefer.',
            },
          ],
        },
      ],
    },
    {
      key: NEW_MANAGER_VIEW,
      name: 'Ny som chef',
      sections: [
        {
          key: 'forsta-tiden',
          heading: 'Din första tid',
          line: 'Det första du behöver, i ordning.',
          items: [
            {
              kind: 'link',
              key: 'introduktion',
              ref: 'link:https://kompetens.example.se/introduktion',
              order: 0,
              address: 'https://kompetens.example.se/introduktion',
              name: 'Introduktion för chefer',
              line: 'Fem träffar under ditt första halvår.',
            },
            {
              kind: 'view',
              key: 'telefonbok',
              ref: 'view:phonebook.directory',
              order: 1,
              capability: 'phonebook.directory',
              name: 'Telefonbok',
              connector: 'phonebook',
              source: 'Telefonboken',
              path: '/tools/phonebook.directory',
            },
          ],
        },
      ],
    },
  ],
});

/**
 * An entrance with six views (the contract allows six of 40 letters), realistic names for a municipality's managers:
 * what "Visa som" has to hold on a phone (the review of 2026-12-02 found its segments cut to "C… N… R…").
 */
export const SIX_VIEWS = [
  'Chef',
  'Ny som chef',
  'Rektor',
  'Förskolechef',
  'Enhetschef i äldreomsorgen',
  'Avdelningschef',
];
export const sixViewsEntrance = (): EntranceReading => ({
  slug: 'chefer',
  name: 'Chefer',
  line: 'Vägledning för chefer i alla förvaltningar.',
  opensFirst: 'v0',
  keeps: false,
  starred: [],
  views: SIX_VIEWS.map((name, i) => ({
    key: `v${i}`,
    name,
    sections: [
      {
        key: `s${i}`,
        heading: `Stöd för ${name.toLocaleLowerCase('sv-SE')}`,
        items: [
          {
            kind: 'link' as const,
            key: `l${i}`,
            ref: `link:https://kompetens.example.se/${i}`,
            order: 0,
            address: `https://kompetens.example.se/${i}`,
            name: `Introduktion: ${name}`,
          },
        ],
      },
    ],
  })),
});

/** What each placed figure's system answers; `vikarier` answers none for the reader, so its tile is not drawn. */
const figures = (): Record<string, AreaFigure | null> => ({
  sjukfranvaro: {
    label: 'Sjukfrånvaro',
    tone: 'warn',
    value: '6,2 %',
    comparison: 'Över målet 5,0 %',
    opens: { capability: 'qlik.sickLeaveByUnit', title: 'Sjukfrånvaro per enhet' },
    observedAt: NOW,
  },
  budget: { label: 'Utfall mot budget', tone: 'ok', value: '98 %', comparison: 'Inom budget', observedAt: NOW },
  vikarier: null,
  tillbud: {
    label: 'Öppna tillbud',
    tone: 'none',
    value: '2',
    comparison: 'Äldsta från 14 november',
    opens: { capability: 'incidents.deviations', title: 'Avvikelser och tillbud' },
    observedAt: NOW,
  },
});

export class EntranceMock {
  /** The published entrances the reader may read, by address name; any other is the one 404. */
  readings: Record<string, EntranceReading> = { [MANAGERS]: managersEntrance() };
  /** Each placed figure's value by its key; `fails` answers 503, as a system that does not answer behind the route. */
  figures: Record<string, AreaFigure | null | 'fails'> = figures();
  /** The assistants the reader may ask, by entrance; held (`holdAssistants`) so a test sees the page before they come. */
  assistants: EntranceReadAssistant[] = [HR_ASSISTANT];
  private assistantsHeld?: Promise<void>;
  private releaseAssistants?: () => void;
  /** The list of actions the reader may start waits until the test lets it go (`holdActions`). */
  private actionsHeld?: Promise<void>;
  private releaseActions?: () => void;
  /** The assistants' read answers 503, as the route does when its sources cannot be asked. */
  assistantsFail = false;
  /** The tools of connected systems the reader may run (D166), each where it is drawn; none unless a spec places one. */
  tools: EntranceReadTool[] = [];
  /** The tools' read answers 503, as the route does when their sources cannot be asked. */
  toolsFail = false;
  /** The tools' read waits until the test lets it go (`holdTools`); one never let go never answers. */
  private toolsHeld?: Promise<void>;
  holdTools(): () => void {
    let release = () => {};
    this.toolsHeld = new Promise(resolve => (release = resolve));
    return () => release();
  }
  /** A figure's read waits until the test lets it go (`holdFigure`), by the figure's key; one never let go never ends. */
  private figuresHeld = new Map<string, Promise<void>>();
  /** The actions that stand by themselves which the reader may start (`GET /api/actions`). */
  actions: StandaloneAction[] = [ORDER, REPORT];
  /** Every read of the entrance routes, as its path, in order. */
  reads: string[] = [];
  /** Every action started, decided and its effect read, as the route's body. */
  started: Array<{ capability: string; values?: Record<string, string> }> = [];
  decided: Array<{ capability: string; values?: Record<string, string> }> = [];
  effects: Array<{ capability: string; values?: Record<string, string> }> = [];
  /**
   * Ingångar's answer (`/api/entrances/overview`): every published entrance with what the person has of it. Unset, the
   * entrances they read (`readings`), each `reads`; a spec gives the others, `keeps` and `none`, itself.
   */
  overview: EntranceOverviewRow[] | null = null;
  /** The person may make an entrance (`admin.entrances`). */
  makes = false;
  /** The overview's read answers 503, as the route does when the database does not answer. */
  overviewFails = false;
  /** The overview's read waits until the test lets it go (`holdOverview`). */
  private overviewHeld?: Promise<void>;
  holdOverview(): () => void {
    let release = () => {};
    this.overviewHeld = new Promise(resolve => (release = resolve));
    return () => release();
  }
  /** The next start or decision is refused with this sentence; it resets itself after that one. */
  refusal: string | null = null;
  /**
   * The person's stars (`/api/favourites`), in the order starred: the entrance and the thing's reference in it. A star
   * whose thing the entrance no longer places, or no longer offers the reader, is kept and not answered, as the server
   * does. The reader's read of an entrance says its own (`starred`).
   */
  stars: Array<{ entrance: string; ref: string }> = [];
  /** Every star asked for, as the route's body. */
  starWrites: FavouriteInputType[] = [];
  /** The stars' read answers 503, as the route does when the database does not answer. */
  favouritesFail = false;
  /** How often the stars were read (`GET /api/favourites`). */
  favouritesReads = 0;
  /** The stars' read waits until the test lets it go (`holdFavourites`). */
  private favouritesHeld?: Promise<void>;
  holdFavourites(): () => void {
    let release = () => {};
    this.favouritesHeld = new Promise(resolve => (release = resolve));
    return () => release();
  }
  /**
   * The server keeps no answer of the sources for the person (`/api/favourites` answers a starred assistant or tool as
   * pending), so Start asks `/api/favourites/sources`. Off, the first answer draws them as cards, as when it keeps one.
   */
  sourcesUnkept = false;
  /** The sources' read answers 503, as the route does when no source can be asked. */
  sourcesFail = false;
  /** Starred assistants and tools, by reference, that their source does not answer for the person: left out. */
  sourcesWithout = new Set<string>();
  /** How often the sources were read. */
  sourcesReads = 0;
  /** The sources' read waits until the test lets it go (`holdSources`). */
  private sourcesHeld?: Promise<void>;
  holdSources(): () => void {
    let release = () => {};
    this.sourcesHeld = new Promise(resolve => (release = resolve));
    return () => release();
  }
  /** Every star's answer waits until the test lets them go (`holdStars`), after it is recorded in `starWrites`. */
  private starsHeld?: Promise<void>;
  holdStars(): () => void {
    let release = () => {};
    this.starsHeld = new Promise(resolve => (release = resolve));
    return () => release();
  }
  /** The next star is refused with this status and sentence; it resets itself after that one. */
  starRefusal: { status: number; error: string } | null = null;

  /** The cards one entrance draws for the reader now: its items, and the assistants and tools they may use. */
  private cardsOf(slug: string) {
    const reading = this.readings[slug];
    if (!reading) return [];
    return [
      ...reading.views.flatMap(v => v.sections.flatMap(s => s.items)),
      ...this.assistants.filter(a => reading.views.some(v => v.key === a.view)),
      ...this.tools.filter(t => reading.views.some(v => v.key === t.view)),
    ];
  }
  /** One star as Start draws it, or null when its thing no longer resolves for the reader. */
  private cardOf(star: { entrance: string; ref: string }, position = 0): FavouriteCard | null {
    const found = this.cardsOf(star.entrance).find(c => c.ref === star.ref);
    const entranceName = this.readings[star.entrance]?.name ?? star.entrance;
    return found ? ({ ...found, entrance: star.entrance, entranceName, position } as FavouriteCard) : null;
  }
  /** Star things as the person had starred them before the page opened, keeping each entrance's read in step. */
  star(entrance: string, ...refs: string[]) {
    for (const ref of refs) this.stars.push({ entrance, ref });
    this.syncStarred();
  }
  private syncStarred() {
    for (const [slug, reading] of Object.entries(this.readings))
      reading.starred = this.stars.filter(s => s.entrance === slug).map(s => s.ref);
  }

  /** The assistants' answer waits until `release()`. */
  /** The answer to one figure's read waits until `release()`; without it, never. */
  holdFigure(key: string): () => void {
    let release = () => {};
    this.figuresHeld.set(key, new Promise(resolve => (release = resolve)));
    return () => release();
  }

  /** The answer to `GET /api/actions` waits until `release()`. */
  holdActions(): () => void {
    this.actionsHeld = new Promise(resolve => (this.releaseActions = resolve));
    return () => this.releaseActions?.();
  }

  holdAssistants(): () => void {
    this.assistantsHeld = new Promise(resolve => (this.releaseAssistants = resolve));
    return () => this.releaseAssistants?.();
  }

  /**
   * Answers a route of the entrances or of the actions that stand by themselves, or null for any other. `threads` is the
   * suite's work items, which an action's last button adds its work item to, as the server makes one.
   */
  async handle(route: Route, path: string, threads: { threads: Thread[] }): Promise<void | null> {
    const request = route.request();
    const method = request.method();
    const json = (body: unknown, status = 200) => route.fulfill({ status, json: body });
    const unknown = () => json({ error: UNKNOWN }, 404);
    if (path === '/entrances' || path.startsWith('/entrances/')) {
      if (method !== 'GET') return null;
      this.reads.push(path);
      if (path === '/entrances')
        return json({
          entrances: Object.values(this.readings).map(r => ({
            slug: r.slug,
            name: r.name,
            ...(r.line ? { line: r.line } : {}),
          })),
        } satisfies EntranceListing);
      // Ingångar (2026-12-05): every published entrance, the person's own as `reads`, the others as the spec gives them.
      if (path === '/entrances/overview') {
        await this.overviewHeld;
        if (this.overviewFails) return json({ error: 'Något gick fel. Försök igen.' }, 503);
        return json({
          entrances: this.overview ?? Object.values(this.readings).map(readsRow),
          makes: this.makes,
        } satisfies EntranceOverview);
      }
      const [, , slug = '', part, key] = path.split('/');
      const reading = this.readings[decodeURIComponent(slug)];
      if (!reading) return unknown();
      if (part === undefined) return json(reading);
      if (part === 'assistants' && key === undefined) {
        await this.assistantsHeld;
        if (this.assistantsFail) return json({ error: 'Assistenterna kunde inte hämtas.' }, 503);
        return json({ assistants: this.assistants } satisfies EntranceAssistants);
      }
      if (part === 'tools' && key === undefined) {
        await this.toolsHeld;
        return this.toolsFail
          ? json({ error: 'Verktygen kunde inte hämtas.' }, 503)
          : json({ tools: this.tools } satisfies EntranceTools);
      }
      if (part === 'figures' && key !== undefined) {
        const placed = reading.views.some(v =>
          v.sections.some(s => s.items.some(i => i.kind === 'figure' && i.key === key)),
        );
        const value = this.figures[decodeURIComponent(key)];
        if (!placed || value === undefined) return unknown();
        await this.figuresHeld.get(decodeURIComponent(key));
        if (value === 'fails') return json({ error: 'Beslutsstödet svarade inte.' }, 503);
        return json({ figure: value } satisfies EntranceFigureValue);
      }
      return unknown();
    }
    if (path === '/favourites/sources' && method === 'GET') {
      this.sourcesReads++;
      await this.sourcesHeld;
      if (this.sourcesFail) return json({ error: 'Systemen kunde inte frågas.' }, 503);
      // Each starred assistant and tool the source answers for the person, at its place in the order starred.
      return json({
        items: this.stars
          .map((s, i) => (this.sourcesWithout.has(s.ref) ? null : this.cardOf(s, i)))
          .filter((c): c is FavouriteCard => c !== null && (c.kind === 'assistant' || c.kind === 'tool')),
      } satisfies FavouriteSourcesAnswer);
    }
    if (path === '/favourites') {
      if (method === 'GET') {
        this.favouritesReads++;
        await this.favouritesHeld;
        if (this.favouritesFail) return json({ error: 'Något gick fel. Försök igen.' }, 503);
        // At once, asking no source: a starred assistant or tool is pending where the server keeps no answer for it.
        const items = this.stars.flatMap((s, i): Array<FavouriteCard | FavouritePending> => {
          const kind = s.ref.startsWith('assistant:') ? 'assistant' : s.ref.startsWith('tool:') ? 'tool' : null;
          if (kind && this.sourcesUnkept && this.readings[s.entrance])
            return [
              {
                pending: true,
                entrance: s.entrance,
                entranceName: this.readings[s.entrance]!.name,
                position: i,
                ref: s.ref,
                kind,
              },
            ];
          const card = this.cardOf(s, i);
          return card ? [card] : [];
        });
        return json({ items } satisfies FavouritesAnswer);
      }
      if (method !== 'PUT') return null;
      const body = request.postDataJSON() as FavouriteInputType;
      this.starWrites.push(body);
      await this.starsHeld;
      if (this.starRefusal) {
        const { status, error } = this.starRefusal;
        this.starRefusal = null;
        return json({ error }, status);
      }
      // A thing the entrance does not place, or does not offer the reader, is the route's 404, as an unknown address.
      const at = this.stars.findIndex(s => s.entrance === body.entrance && s.ref === body.ref);
      if (body.starred) {
        // Starring a thing of an entrance the reader may not read, or one it does not place, is an unknown address.
        if (!this.readings[body.entrance] || !this.cardOf(body)) return unknown();
        if (at < 0) {
          if (this.stars.length >= 24) return json({ error: FAVOURITES_FULL }, 400);
          this.stars.push({ entrance: body.entrance, ref: body.ref });
        }
      } else if (at >= 0) this.stars.splice(at, 1);
      // Taking a star away succeeds whatever the entrance is now, as the server answers it.
      this.syncStarred();
      const starred = this.stars.filter(s => s.entrance === body.entrance).map(s => s.ref);
      return json({ starred } satisfies FavouriteStarred);
    }
    if (path === '/actions' && method === 'GET') {
      await this.actionsHeld;
      return json({ actions: this.actions });
    }
    if ((path === '/actions' || path === '/actions/decide' || path === '/actions/effect') && method === 'POST') {
      const body = (request.postDataJSON() ?? {}) as { capability?: string; values?: Record<string, string> };
      const action = this.actions.find(a => a.capability === body.capability);
      // One the reader may not start, and a propose decided or an execute started, is the route's 404.
      if (
        !action ||
        (path === '/actions/decide' && action.kind !== 'execute') ||
        (path === '/actions' && action.kind !== 'propose')
      )
        return unknown();
      const asked = { capability: action.capability, ...(body.values ? { values: body.values } : {}) };
      if (path === '/actions/effect') {
        this.effects.push(asked);
        const values = body.values ?? {};
        const kit = action.path.asks.find(a => a.property === 'kit');
        const chosen = kit?.kind === 'choice' ? kit.options.find(o => o.value === values.kit)?.label : undefined;
        return json({
          rows: [
            {
              label: 'En beställning läggs i IT-tjänster',
              detail: [values.name, chosen].filter(Boolean).join(', '),
            },
          ],
          source: action.source,
        } satisfies EffectPreview);
      }
      (path === '/actions/decide' ? this.decided : this.started).push(asked);
      if (this.refusal) {
        const refusal = this.refusal;
        this.refusal = null;
        return json({ error: refusal }, 400);
      }
      const id = `action-${action.capability.replace(/\W/g, '-')}-${this.started.length + this.decided.length}`;
      threads.threads = [
        ...threads.threads.filter(t => t.id !== id),
        thread({
          id,
          title: action.title,
          connector: action.connector,
          area: action.connector,
          trigger: { reason: `Du valde ${action.title}`, source: action.source, at: NOW },
          summary:
            action.kind === 'execute' ? `${action.title} är skickad till ${action.source}.` : 'Inget har gjorts ännu.',
        }),
      ];
      return json({ threadId: id });
    }
    return null;
  }
}
