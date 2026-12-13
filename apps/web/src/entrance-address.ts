import type { AreaFigure, ViewEntry } from '@clew/contracts';
import type {
  EntranceFigureValue,
  EntranceListing,
  EntranceOverviewRow,
  EntranceReadAssistant,
  EntranceReadItem,
  EntranceReading,
  EntranceReadTool,
  EntranceReadView,
  FavouriteCard,
} from '@clew/contracts/entrances';
import { insideClew, wayBack } from './person-address';
import { declaredPage, offersView, viewPageHref } from './view-address';
import { toolPagePath } from './tool-run';
import { DOT } from './dot';

/**
 * Where an audience entrance is and what its page draws (D178 items 2, 5 and 8; the system design for entrances,
 * sections 4 and 6). An entrance is a page of its own, `/entrances/<slug>`, a board as Start is; the view the reader
 * looks at is in the address (`view`, D43), so a reload and the way back from what a card opened show the same view.
 * Pure: no React, no request.
 */
export const ENTRANCE_VIEW_PARAM = 'view';
const ENTRANCES = '/entrances/';

/**
 * Ingångar, every published entrance for everyone signed in (the product owner, 2026-12-05): those the person reads or
 * keeps lead to their page, the others are named and cannot be opened.
 */
export const ENTRANCES_OVERVIEW_PATH = '/entrances';
/** Ingångar among Clew's pages in the header (`ShellNav.pages`), under Verktyg as "Alla ingångar". */
export const ENTRANCES_OVERVIEW_ID = 'entrances';
/**
 * The overview's entrances as its page draws them: those the person may open first (they read it, or keep it), then
 * those they may not, each group in the order the server gives.
 */
export function overviewOrder<T extends Pick<EntranceOverviewRow, 'access'>>(rows: readonly T[]): T[] {
  return [...rows.filter(r => r.access !== 'none'), ...rows.filter(r => r.access === 'none')];
}

/** The entrance's page at a view; without one, at the view that opens first for the reader. */
export function entranceHref(slug: string, view?: string | null): string {
  const path = ENTRANCES + encodeURIComponent(slug);
  return view ? `${path}?${ENTRANCE_VIEW_PARAM}=${encodeURIComponent(view)}` : path;
}

/**
 * Where the entrance is edited: its workspace in Administration › Ingångar, which "Redigera" on the reader's page leads
 * to for whoever keeps it (board 1; the read's `keeps`).
 */
export const entranceWorkspaceHref = (slug: string) => `/admin/entrances/${encodeURIComponent(slug)}`;

/** The entrance an address is the page of (`/entrances/<slug>`, with or without a view), or null for any other. */
export function entranceOf(path: string | null | undefined): string | null {
  const slug = path ? /^\/entrances\/([^/?#]+)\/?(?:[?#]|$)/.exec(path)?.[1] : undefined;
  if (!slug) return null;
  try {
    return decodeURIComponent(slug);
  } catch {
    return null;
  }
}

/**
 * The view the page shows: the one the address names when the entrance has it, else the one the server says opens first
 * for the reader (by the views' audiences, D178 item 5), else the first. A view the address names that is gone (the
 * entrance was changed since the link was made) is no error: the page opens as it would without it.
 */
export function shownView(reading: Pick<EntranceReading, 'views' | 'opensFirst'>, named: string | null) {
  const { views, opensFirst } = reading;
  return views.find(v => v.key === named) ?? views.find(v => v.key === opensFirst) ?? views[0]!;
}

/**
 * What the address's `view` should be once the page shows `shown`: `undefined` while it names no view or the one shown.
 * A view it names that is gone is replaced by the one shown in its place, or dropped (`null`) when that is the one that
 * opens first, so the address never keeps a view as if it were open.
 */
export function viewParamFor(
  reading: Pick<EntranceReading, 'opensFirst'>,
  named: string | null,
  shown: string,
): string | null | undefined {
  if (named === null || named === shown) return undefined;
  return shown === reading.opensFirst ? null : shown;
}

/** The page's search with `view` set, or without it for `null`; every other part of it (the assistant's pane) kept. */
export function withViewParam(search: URLSearchParams | string, view: string | null): string {
  const q = new URLSearchParams(search);
  if (view) q.set(ENTRANCE_VIEW_PARAM, view);
  else q.delete(ENTRANCE_VIEW_PARAM);
  const s = q.toString();
  return s ? `?${s}` : '';
}

/**
 * About how wide one segment of "Visa som" is for its label, in px: Astryx's `SegmentedControl` at its middle size sets a
 * label in about 8 px a letter, the selected one bold, inside 14 px at each side. Generous on purpose: a segment estimated
 * too wide only gives the selector a little earlier, one estimated too narrow cuts its label.
 */
const segmentWidth = (name: string) => Math.ceil(name.length * 8.5) + 28;
/** The track around the segments. */
const TRACK = 8;
/** What stands beside the control on the title's line on a wide window: "Fråga AI" and the gap before it. */
const BESIDE_ON_LINE = 160;
/** The page's inset at both sides of the header: 32 px of the shell's column on a wide window, 24 px on a phone. */
const WIDE_INSET = 64;
const PHONE_INSET = 48;
/**
 * The window query under which "Visa som" can be drawn as segments with every label whole (1.4.10: a label is never
 * cut): on a wide window the segments as wide as their labels, on the title's line beside "Fråga AI"; on a phone the
 * segments share the column's width equally (`layout="fill"`), so the widest label decides. Where it does not hold the
 * page draws a selector instead. A window query, moved by the assistant's pane where it stands beside the page
 * (`useColumnQuery`), since Astryx has no container query and a width measured by hand would rebuild `useMediaQuery`.
 * `beside`: what else takes the window's width beside the page's column on a wide window, in px (an editor's panel
 * beside the entrance drawn on its canvas, D169).
 */
export function viewsFitQuery(names: readonly string[], phone: boolean, beside = 0): string {
  const need = phone
    ? names.length * Math.max(...names.map(segmentWidth)) + TRACK + PHONE_INSET
    : names.reduce((sum, n) => sum + segmentWidth(n), 0) + TRACK + BESIDE_ON_LINE + WIDE_INSET + beside;
  return `(min-width: ${need}px)`;
}

/**
 * The page a card opens inside Clew, with the entrance at the view shown as its way back (`from`, D116): the page the
 * server resolved for the item, its own query kept. A view's own page (`/tools/<capability>`) is also given the name the
 * card showed (`title`, the name it was opened under, `viewPageHref`), so the page is called what the card called it.
 * A path that is not inside Clew is not followed: null.
 */
export function withFrom(path: string, from: string, title?: string): string | null {
  const inside = insideClew(path);
  if (!inside) return null;
  const hash = inside.indexOf('#');
  const bare = hash < 0 ? inside : inside.slice(0, hash);
  const at = bare.indexOf('?');
  const q = new URLSearchParams(at < 0 ? '' : bare.slice(at + 1));
  if (title && bare.startsWith('/tools/') && !q.has('title')) q.set('title', title);
  const back = wayBack(from);
  if (back) q.set('from', back);
  const query = q.toString();
  return `${at < 0 ? bare : bare.slice(0, at)}${query ? `?${query}` : ''}${hash < 0 ? '' : inside.slice(hash)}`;
}

/**
 * The guidance page an address is (`/entrances/<entrance>/<page>`, D178 item 8: a page of its own under its entrance),
 * by the entrance's and the page's address names, or null for any other address.
 */
export function entrancePageOf(path: string | null | undefined): { entrance: string; page: string } | null {
  const match = path ? /^\/entrances\/([^/?#]+)\/([^/?#]+)\/?(?:[?#]|$)/.exec(path) : null;
  if (!match) return null;
  try {
    return { entrance: decodeURIComponent(match[1]!), page: decodeURIComponent(match[2]!) };
  } catch {
    return null;
  }
}

/**
 * Where a guidance page leads back to (D116): the place it was opened from inside its own entrance, named by it, the
 * entrance at the view it was opened at, or another of its pages by that page's title; from anywhere else, or opened
 * by its address alone, the entrance as it opens. A page of an entrance is a page under it, so its way back never
 * leaves the entrance.
 */
export function guidanceWayBack(
  from: string | null,
  reading: {
    entrance: { slug: string; name: string; path: string };
    slug: string;
    pages: ReadonlyArray<{ slug: string; title: string }>;
  },
): { label: string; href: string } {
  const inside = insideClew(from);
  const home = { label: reading.entrance.name, href: reading.entrance.path };
  if (!inside) return home;
  if (entranceOf(inside) === reading.entrance.slug) return { label: reading.entrance.name, href: inside };
  const opened = entrancePageOf(inside);
  if (opened?.entrance !== reading.entrance.slug || opened.page === reading.slug) return home;
  const page = reading.pages.find(p => p.slug === opened.page);
  return page ? { label: page.title, href: inside } : home;
}

/**
 * A guidance page a view's page or a work item was opened from, named as its way back: by the page's title, as the
 * page's own read gives it (the reader has just read it, so it is at hand), or null for any other address.
 */
export function guidanceOrigin(
  from: string | null,
  reading: { title: string; entrance: { slug: string }; slug: string } | undefined,
): { label: string; href: string } | null {
  const opened = entrancePageOf(from);
  if (!opened || !from || !reading) return null;
  return reading.entrance.slug === opened.entrance && reading.slug === opened.page
    ? { label: reading.title, href: from }
    : null;
}

/** An entrance among Clew's pages in the header (`ShellNav.pages`), so the one that is open is the one marked. */
export const entrancePageId = (slug: string) => 'entrance:' + slug;
/**
 * The entrances the person may read as pages of the header under Verktyg (D178 item 8 as amended by the product owner,
 * 2026-12-02), in the listing's order, each by its name and leading to its page. They are `more`: on a wide window the
 * Verktyg menu holds them, and on a phone the header's "Meny" lists them with the other pages. None for a person with
 * no entrance.
 */
export function entrancePages(
  entrances: Pick<EntranceListing, 'entrances'>['entrances'],
): Array<{ id: string; label: string; href: string; more: true }> {
  return entrances.map(e => ({ id: entrancePageId(e.slug), label: e.name, href: entranceHref(e.slug), more: true }));
}

/** Where a page was opened from, named as its way back: an entrance by its name, as the reader's listing gives it. */
export function entranceOrigin(
  from: string | null,
  listing: Pick<EntranceListing, 'entrances'> | undefined,
): { label: string; href: string } | null {
  const slug = entranceOf(from);
  const name = slug ? listing?.entrances.find(e => e.slug === slug)?.name : undefined;
  return name && from ? { label: name, href: from } : null;
}

/**
 * One card of a section: an item resolved for the reader, or what arrives later because its source is asked for the
 * reader: an assistant they may ask, a tool they may run (D179 item 2).
 */
export type EntranceCard = EntranceReadItem | EntranceReadAssistant | EntranceReadTool;
/** What arrives after the entrance's first answer, each with the view, the section and the place it is drawn at. */
export type EntranceArrived = EntranceReadAssistant | EntranceReadTool;
/** A tool's page (D179), as its card leads to it: the connector and the tool's key, which the tool's read gives. */
export const entranceToolPath = (tool: Pick<EntranceReadTool, 'connector' | 'tool'>) =>
  toolPagePath(tool.connector, tool.tool);
/**
 * A card of the entrance as Start's "Mina verktyg" draws it once starred: the card the entrance's read gives, and the
 * entrance it was starred in (`GET /api/favourites` answers the same shape).
 */
export const favouriteOf = (
  item: EntranceCard,
  entrance: Pick<EntranceReading, 'slug' | 'name'>,
  position = 0,
): FavouriteCard => ({ ...item, entrance: entrance.slug, entranceName: entrance.name, position }) as FavouriteCard;
/** Whether the reader has starred a card, by its reference, as the entrance's read says (`starred`). */
export const isStarred = (reading: Pick<EntranceReading, 'starred'>, item: Pick<EntranceCard, 'ref'>) =>
  reading.starred.includes(item.ref);
export interface EntranceSectionShown {
  key: string;
  heading: string;
  line?: string | undefined;
  items: EntranceCard[];
}

/**
 * A view's sections as the page draws them (the system design, section 6): each section's items in their stored order,
 * the assistants the reader may ask and the tools they may run put in at theirs once those answers are here, and an
 * item the page has found resolves to nothing (`gone`: a figure whose system answered none) left out. A section with
 * nothing to draw is not drawn: one that holds only an assistant or a tool appears once it does.
 */
export function sectionsOf(
  view: EntranceReadView,
  later: readonly EntranceArrived[] | undefined,
  gone: (item: EntranceCard) => boolean = () => false,
): EntranceSectionShown[] {
  return view.sections.flatMap(section => {
    const arrived = (later ?? []).filter(a => a.view === view.key && a.section === section.key);
    const items = [...section.items, ...arrived].filter(item => !gone(item)).sort((a, b) => a.order - b.order);
    return items.length
      ? [{ key: section.key, heading: section.heading, ...(section.line ? { line: section.line } : {}), items }]
      : [];
  });
}

/**
 * Whether a section's things hold a key figure: such a section stands in the figures' columns, its cards as cells among
 * them (`SectionGrid`); else in the card grid's.
 */
export function holdsFigures(items: ReadonlyArray<{ kind: string }>): boolean {
  return items.some(item => item.kind === 'figure');
}

/**
 * A section's items in runs, in their order: the figures that stand next to each other, read together (the figures of
 * a run are drawn once all of them have answered, `drawnSections`), and every other item between them.
 */
export function runsOf(items: readonly EntranceCard[]): Array<{ figures: boolean; items: EntranceCard[] }> {
  const runs: Array<{ figures: boolean; items: EntranceCard[] }> = [];
  for (const item of items) {
    const figures = item.kind === 'figure';
    const last = runs.at(-1);
    if (last && last.figures === figures) last.items.push(item);
    else runs.push({ figures, items: [item] });
  }
  return runs;
}

/** The host a link leads to, as a reader knows a site ("kompetens.sundsvall.se"), or null for an address it cannot read. */
export function linkHost(address: string): string | null {
  try {
    const host = new URL(address).hostname;
    return host.replace(/^www\./, '') || null;
  } catch {
    return null;
  }
}
/** An address's origin (scheme, host and port), or null for one that cannot be read. */
const originOf = (address: string): string | null => {
  try {
    return new URL(address).origin;
  } catch {
    return null;
  }
};

/**
 * What a card leads to and where the thing is from, in small capitals over its name (boards 10 and 18): a view of a
 * connected system ("Vy · Personalsystemet"), an action of one ("Åtgärd · Personalsystemet"), a tool of the tools
 * profile ("Verktyg · Kommunikation"), another system's assistant, and a link the site it leaves for. Only a tool is
 * called "Verktyg" (product owner, 2026-12-13): the boards said it of a view and an action too, and the assistant,
 * asked which tools a page has, names the tools alone (`THING_WORDS` in the server's `assistant/context.ts` says the
 * same three words). A figure is a tile and says its system in its foot. A link has no
 * site's name in the contract, so it says its host; one on the address Clew itself is served at (an intranet's page beside
 * Clew) says the site's name the header gives (`here.site`), since its host is the one every page has.
 */
export function kindLine(item: EntranceCard, here?: { origin: string; site: string }): string {
  switch (item.kind) {
    case 'view':
      return `Vy${DOT}${item.source}`;
    case 'action':
      return `Åtgärd${DOT}${item.source}`;
    case 'tool':
      return `Verktyg${DOT}${item.source}`;
    case 'assistant':
      return `Assistent${DOT}${item.source}`;
    case 'link': {
      if (here && originOf(item.address) === here.origin) return here.site ? `Länk${DOT}${here.site}` : 'Länk';
      const host = linkHost(item.address);
      return host ? `Länk${DOT}${host}` : 'Länk';
    }
    case 'figure':
      return item.source;
    case 'page':
      return 'Vägledning';
  }
}

/**
 * A placed figure as its tile draws it (D54; the system design, section 6): its value is read after the page's first
 * answer, one request per figure, so a system that is slow or does not answer costs one tile and never the page.
 * `loading` until its answer is here; `gone` when the system answered no figure for the reader, or the figure is no
 * longer on the entrance (an item that resolves to nothing is not drawn); `silent` when the system did not answer or
 * the read failed; else the figure.
 */
export type FigureState =
  | { kind: 'loading' }
  | { kind: 'gone' }
  | { kind: 'silent'; observedAt?: string | undefined }
  | { kind: 'shown'; figure: AreaFigure };
export function figureState(
  answer: EntranceFigureValue | undefined,
  failure: 'missing' | 'failed' | null,
): FigureState {
  if (failure === 'missing') return { kind: 'gone' };
  if (failure === 'failed') return { kind: 'silent' };
  if (!answer) return { kind: 'loading' };
  const { figure } = answer;
  if (!figure) return { kind: 'gone' };
  if (figure.unavailable) return { kind: 'silent', ...(figure.observedAt ? { observedAt: figure.observedAt } : {}) };
  return { kind: 'shown', figure };
}

/**
 * Where a figure's tile leads (board 18: "each is the way to the view it comes from"): the view the figure opens, as the
 * server resolved it for the reader, on the page Clew's own read declares for its rows, else on its own page with the
 * entrance as the way back. None while the reader's reads are not known, and none for a view they may not open.
 */
export function figureOpensHref(
  figure: Pick<AreaFigure, 'opens'>,
  catalogue: { views?: ViewEntry[] | undefined } | undefined,
  from: string,
): string | null {
  const opens = figure.opens;
  if (!opens || !catalogue || !offersView(catalogue.views, opens.capability)) return null;
  return declaredPage(catalogue.views, opens.capability) ?? viewPageHref(opens, from);
}

/**
 * The figures' states as the page keeps them once it has drawn them (the product owner, 2026-12-02: the page draws once
 * and stays put). A figure's first settled state is kept (`kept`); after that a new answer (a change notice, a read
 * again) updates a tile in place, a value or "Svarar inte", and never takes it away or brings back one that answered
 * nothing, which would move what stands below. A figure still loading, now or the first time, keeps what it had.
 */
export function keptFigureStates(
  kept: ReadonlyMap<string, FigureState>,
  live: ReadonlyMap<string, FigureState>,
): Map<string, FigureState> {
  const next = new Map(kept);
  for (const [key, state] of live) {
    if (state.kind === 'loading') continue;
    const was = next.get(key);
    if (!was) next.set(key, state);
    else if (was.kind !== 'gone' && state.kind !== 'gone') next.set(key, state);
  }
  return next;
}

/**
 * A view's sections as the page draws them, with the figures' rows held until all of theirs have answered: a row of
 * figures that stand together (`runsOf`) is drawn once, when every figure in it has an answer (`states`, as
 * `keptFigureStates` keeps them), with those that have something to show; until then its figures are `waiting`, and
 * none of them is left out. A figure that answered nothing is left out of a row that is complete, a row left with none is
 * not drawn, and a section left with nothing is not either (`sectionsOf`), unless the reader has starred it (`kept`):
 * a starred thing is always drawn, so its star stays in reach.
 */
export function drawnSections(
  view: EntranceReadView,
  later: readonly EntranceArrived[] | undefined,
  states: ReadonlyMap<string, FigureState>,
  kept: (item: EntranceCard) => boolean = () => false,
): { sections: EntranceSectionShown[]; waiting: ReadonlySet<string> } {
  const waiting = new Set<string>();
  for (const section of sectionsOf(view, later))
    for (const run of runsOf(section.items))
      if (run.figures && run.items.some(item => !states.has(item.key)))
        for (const item of run.items) waiting.add(item.key);
  const sections = sectionsOf(
    view,
    later,
    item => item.kind === 'figure' && !waiting.has(item.key) && states.get(item.key)?.kind === 'gone' && !kept(item),
  );
  return { sections, waiting };
}
