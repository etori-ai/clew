import { checkContract, type AuthenticatedContext, type Capability, type ConnectorAudience } from '@clew/contracts';
import {
  ENTRANCE_SLUGS_RESERVED,
  EntranceSlugSchema,
  FAVOURITES_KEPT_MAX,
  FAVOURITES_MAX,
  entranceItemRef,
  type FavouriteCard,
  type FavouriteSourcesAnswer,
  type FavouriteInputType,
  type FavouriteStarred,
  type FavouritesAnswer,
  type EntranceContactPerson,
  type EntrancePageReading,
  type EntranceAdminList,
  type EntranceAdminRow,
  type EntranceAdminView,
  type EntranceAssistants,
  entranceEditorSettings,
  type EntranceChangeInputType,
  type EntranceCreateInputType,
  type EntranceDocument,
  type EntranceEditorsInputType,
  type EntranceFigureValue,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceListing,
  type EntranceOverview,
  type EntranceOverviewAccess,
  type EntranceOverviewRow,
  type EntranceNames,
  type EntranceOffer,
  type EntranceOffers,
  type EntrancePublishInputType,
  type EntranceReading,
  type EntranceTools,
  type EntranceItem,
} from '@clew/contracts/entrances';
import { ForbiddenError, InputError } from '../../context';
import {
  audienceIds,
  canonical,
  changeSummary,
  contactBlocks,
  documentAudiences,
  everyItem,
  documentProblem,
  firstView,
  itemChecks,
  itemCounts,
  namedUnresolved,
  normalizeDocument,
  pageCardItems,
  placedAnew,
  placedItems,
  placedRef,
  placedTools,
  placements,
  publishProblem,
  reachTarget,
  refKind,
  resolvePlaced,
  sayable,
  starsPlacedIn,
  resolveAssistants,
  resolvePage,
  resolveReading,
  resolveTools,
  shownOfPage,
  shownOfReading,
  unresolved,
  type CatalogueAnswer,
  type EntranceShown,
} from './domain';
import type {
  CatalogueAssistant,
  CatalogueSilentSource,
  CatalogueSilentTool,
  CatalogueTool,
  EntranceDeps,
  EntranceRecord,
  EntranceStarRead,
  EntranceSummary,
  EntranceTx,
  PublishedOutline,
  ReachTarget,
} from './ports';

/**
 * Audience entrances (D178): a page per profession that its department keeps, from items that point at what connected
 * systems declare. Every use case takes the person first and decides what they may do here, from the capability
 * `admin.entrances` and the entrance's editors, an audience tested by the one rule for audiences (D160).
 *
 * - A reader reads the published document alone, and only while in its audience or keeping the entrance (`mayRead`;
 *   the product owner, 2026-12-04: whoever keeps an entrance may always read its published page): anyone else, and
 *   anyone asking for a name nobody made, is answered the same, undefined, which the route answers 404. A draft is
 *   never read here, by a keeper either. The list of entrances is its audience's alone (`listedFor`).
 * - What an item points at is resolved for the reader by the catalogue, and an item that resolves to nothing is not
 *   drawn. Placing a thing gives no access: nothing here widens an audience or a scope.
 * - `admin.entrances` makes and removes an entrance and sets its editors, who are named (roles, units, groups), never
 *   everyone. Its editors, and whoever holds the capability, change the draft and publish it, unless publishing is kept
 *   to the capability (D178 item 6).
 * - An editor is offered only what they may use themselves (`offers` is the catalogue's answer for them), and may place
 *   only that, placement by placement: an item placed by someone else that the editor may not use stays where it is,
 *   and cannot be placed again by them (the system design, section 7). Each offer says how many of the draft's
 *   audience Clew would offer it to (D178 item 7), and an item that resolves for the editor and for nobody in the
 *   audience says so, both from the reach port, as sums that name nobody, and only over an audience of at least
 *   `ENTRANCE_REACH_FLOOR` people.
 * - A guidance page is the entrance's own (D178 item 8): it is kept in the entrance's document, read only from the
 *   published one by a reader in its audience, and a `page` item or a card that names it resolves for every such
 *   reader. Its cards that lead somewhere are placements like an entrance's items, resolved and checked as they are. A
 *   contact person is a role the directory is asked about when the page is read, never a person kept (item 9). Two kinds
 *   of block are not usable yet, files and an assistant, and no draft holds them.
 * - An entrance is exported as its draft document and taken in as a new one by `admin.entrances` (D178, answer 8). Its
 *   references are kept as they are, those that do not resolve there marked so, as one placed by another editor is: the
 *   check that an editor places only what they may use is for an editor's own placements, not a document handed over.
 * - A document is checked by the module's checks (`EntranceChecks`): its contract by a compiled validator and its
 *   texts by a CommonMark parser, once per request that brings one. A published document, and a draft, never changes
 *   at a revision, so whether one at a revision is fit is remembered (`DOCUMENTS_CHECKED_MAX` of them) and a reader's
 *   request validates nothing after the first; one that no longer fits is said once in the log and is not drawn, in the
 *   list of entrances as on its page. A reader reads the published document alone, never the draft, and the list of
 *   Administration › Ingångar reads summaries, never the documents.
 * - A tool (D175, D179) is placed as an assistant is: offered to an editor from the sources' listing for them, with
 *   "Avgörs i Eneo" and no count, and resolved for a reader by its declaration, asked of its source as the reader (D179
 *   item 2), so it is drawn only for a reader the source lets run it (D175 item 5). Nothing of a run is read here.
 * - The governance is read once per answer, before its reads. A reader's assistants, and whether they may run each
 *   placed tool, are kept a short time by the person, their authority's version and their groups, and never when a
 *   source failed.
 * - A reader stars single things of an entrance's views, which stand on their Start under "Mina verktyg" (2026-12-04).
 *   A star is kept as the person, the entrance and the thing's reference, and nothing of the thing: it is resolved for
 *   the person whenever their stars are read, by the same checks the entrance's own read makes, so starring gives no
 *   access, and a star that no longer resolves is not drawn and is kept. Only what is placed in the published entrance
 *   and resolves for the person may be starred, anything else answered as for an address nobody made; at most
 *   `FAVOURITES_MAX` of a person's stars count (those of published entrances they read whose thing is still placed)
 *   and at most `FAVOURITES_KEPT_MAX` are kept, and taking away a star that is not there succeeds. Their stars are
 *   read with each starred entrance's outline, never its pages, and the assistants and tools from what the module
 *   keeps of the person's for a short time; a source is asked only by the second read (`favouriteSources`).
 * - Every change is one transaction with its audit row (`entrance.create`, `entrance.change`, `entrance.publish`,
 *   `entrance.editors`, `entrance.remove`, `favourite.add`, `favourite.remove`), naming the entrance, the revision, the
 *   kinds and references touched, one per placement, and every audience changed, by ids, never a text (D178 item 4); a
 *   star's rows name the entrance and the kind of the thing alone. A change that changes nothing writes nothing. A
 *   change of the draft or a publish is made against the draft's revision and refused when another was saved since; a
 *   publish reads the draft as stored and refuses one that no longer fits. Once a write has committed, a read for its
 *   answer that fails leaves out what it would add and is logged, so the editor is not sent to retry.
 */
export const ENTRANCES_CAPABILITY: Capability = 'admin.entrances';
/** How long an entrance keeps a reader's assistants (the system design, section 6): asked once, kept for a short time. */
export const ASSISTANTS_KEPT_MS = 120_000;
/** The most readers whose assistants are kept at once; the oldest is let go first. */
const ASSISTANTS_KEPT_MAX = 2000;
/** How long an entrance keeps whether a reader may run a placed tool: as long as their assistants (D179 item 2). */
export const TOOLS_KEPT_MS = ASSISTANTS_KEPT_MS;
/** The entrance, draft revision or editor settings no longer match what the caller opened. The route answers 409. */
export class EntranceConflictError extends InputError {
  constructor(message = 'Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.') {
    super(message);
    this.name = 'EntranceConflictError';
  }
}
/** An entrance the person may not know of, or that nobody made: the same answer for both. The route answers 404. */
export class UnknownEntranceError extends Error {
  constructor() {
    super('Okänd adress.');
    this.name = 'UnknownEntranceError';
  }
}
export const NOT_OFFERED = 'Du kan bara lägga till sådant som du själv får använda.';
export const PUBLISH_KEPT = 'Den här ingången publiceras av en administratör.';
export const EDITORS_NAMED = 'Välj vilka som får ändra ingången bland roller, enheter och grupper.';
/** An address Clew's own pages stand at (`ENTRANCE_SLUGS_RESERVED`). */
export const RESERVED_ADDRESS = 'Den adressen används av Clew. Välj en annan adress för ingången.';
/**
 * Why a star was taken away when its person added another (`favourite.remove`'s `reason`, a closed value; a star the
 * person takes away themselves has none): its thing is no longer placed in its entrance's published views.
 */
export const FAVOURITE_NOT_PLACED = 'not-placed';
/**
 * The other `reason`: the star did not count (its entrance not the person's to read now) and was the oldest such when
 * the person held `FAVOURITES_KEPT_MAX` stars and added one more.
 */
export const FAVOURITE_NOT_READABLE = 'not-readable';
/** What an operator's erasure of a person's stars did, or why it refused, writing nothing. */
export type EntranceErasure = { refused: 'unknown' | 'active' } | { stars: number };
/** A person who keeps as many stars as one may, and stars one more. The route answers 400. */
export const FAVOURITES_FULL = `Du kan ha högst ${FAVOURITES_MAX} saker i Mina verktyg. Ta bort en stjärna innan du lägger till en ny.`;
/** A stored draft that cannot be published as it is: why, when it can be said, and what to do. The route answers 400. */
export const unpublishable = (problem: string | undefined) =>
  `${problem ? problem + ' ' : ''}Utkastet kan inte publiceras som det är sparat. Spara det igen och publicera sedan.`;
const subjectOf = (record: Pick<EntranceRecord, 'id'>) => 'entrance:' + record.id;
/** The order every list of entrances has: by name in Swedish order, then by address name. */
const inListOrder = (a: { name: string; slug: string }, b: { name: string; slug: string }) =>
  a.name.localeCompare(b.name, 'sv') || (a.slug < b.slug ? -1 : a.slug > b.slug ? 1 : 0);
const actorOf = (persona: AuthenticatedContext) => persona.principal.id;
const isSlug = (slug: string) => checkContract(EntranceSlugSchema, slug);
const has = (document: EntranceDocument, kind: EntranceItemKind) =>
  placedItems(document).some(p => p.item.kind === kind);
/** How many documents' checks are remembered at once, by entrance and revision; the oldest is let go first. */
export const DOCUMENTS_CHECKED_MAX = 1000;

export function entranceUsecases(deps: EntranceDeps) {
  const { store, catalogue } = deps;
  const holds = (persona: AuthenticatedContext) => persona.capabilities.includes(ENTRANCES_CAPABILITY);
  /**
   * Whether the person keeps the entrance: they are among its editors, or hold `admin.entrances`. Whether publishing is
   * kept to the capability does not change it: an editor who may not publish keeps the entrance all the same.
   */
  const keepsIt = (persona: AuthenticatedContext, entrance: { editors: ConnectorAudience }) =>
    holds(persona) || catalogue.inAudience(entrance.editors, persona);
  const edits = keepsIt;
  /**
   * The one rule of who may read an entrance's published document (D160, and the product owner's decision of
   * 2026-12-04): whoever is in its audience, and whoever keeps it, so that its editors and the administrators can read
   * the page they change wherever its audience points. Every reader's route of an entrance asks it (the page, its
   * figures, assistants, tools and guidance pages, and what is told beyond the page), and so do a star's addition, what
   * counts towards the most a person keeps and Start, so none of them can drift from the others. It decides who reads
   * the page, never what a card on it resolves to: that is still asked for the person themselves. Where entrances are
   * listed is `listedFor`'s.
   */
  const mayRead = (
    persona: AuthenticatedContext,
    entrance: { audience: ConnectorAudience; editors: ConnectorAudience },
  ) => keepsIt(persona, entrance) || catalogue.inAudience(entrance.audience, persona);
  /**
   * Whom a published entrance is listed for where entrances are reached from (`GET /api/entrances`, which the menu's
   * "Verktyg › Ingångar" draws): its audience alone (the product owner, 2026-12-04: "Bara i målgruppen"). It differs
   * from `mayRead` on purpose: the list is the readers' way to their entrances, and a keeper outside the audience reaches
   * the page they keep from Administration › Ingångar and by its address, which `mayRead` lets them read; listed for its
   * keepers too, every published entrance would stand in an administrator's menu.
   */
  const listedFor = (persona: AuthenticatedContext, entrance: { audience: ConnectorAudience }) =>
    catalogue.inAudience(entrance.audience, persona);
  /**
   * What the person has of a published entrance, as the overview says it (the product owner, 2026-12-05): `reads` in its
   * audience (`listedFor`), `keeps` outside it and keeping it (`keepsIt`), `none` otherwise. Made of the two rules above,
   * so it opens exactly what `mayRead` lets the person read: everything but `none`.
   */
  const accessOf = (
    persona: AuthenticatedContext,
    entrance: { audience: ConnectorAudience; editors: ConnectorAudience },
  ): EntranceOverviewAccess => (listedFor(persona, entrance) ? 'reads' : keepsIt(persona, entrance) ? 'keeps' : 'none');
  const publishes = (persona: AuthenticatedContext, record: EntranceRecord) =>
    holds(persona) || (!record.publishKept && catalogue.inAudience(record.editors, persona));
  const parse = (markdown: string) => deps.checks.parse(markdown);
  /**
   * A document an editor sends, held to its contract by the compiled validator and then, trimmed, to the rules of the
   * domain: the one check of a request that brings a document. What may be kept, or an `InputError` that says why not.
   */
  function keepable(document: unknown): EntranceDocument {
    if (!deps.checks.fits(document)) throw new InputError('Ogiltig förfrågan.');
    const normal = normalizeDocument(document);
    const problem = documentProblem(normal, parse);
    if (problem) throw new InputError(problem);
    return normal;
  }
  // Whether a document at a revision is fit, remembered: neither a published document nor a draft changes at one.
  const checked = new Map<string, boolean>();
  function remembered(key: string, check: () => boolean): boolean {
    const known = checked.get(key);
    if (known !== undefined) return known;
    const fit = check();
    checked.set(key, fit);
    while (checked.size > DOCUMENTS_CHECKED_MAX) checked.delete(checked.keys().next().value!);
    return fit;
  }
  const PUBLISHED = 'published';
  const DRAFT = 'draft';
  const keyOf = (id: string, which: string, revision: number) => `${id}\u0000${which}\u0000${revision}`;
  /**
   * Whether a published document still fits the contract: asked once per entrance and revision. One that does not is
   * said once in the log and is not drawn, in the list of entrances as on its page.
   */
  const publishedFits = (published: { id: string; revision: number; document: unknown }) =>
    remembered(keyOf(published.id, PUBLISHED, published.revision), () => {
      if (deps.checks.fits(published.document)) return true;
      deps.log?.('a published entrance does not fit the contract and is not drawn', { entrance: published.id });
      return false;
    });
  /** The entrance a reader may read: published and fit, and theirs to read (`mayRead`). Anything else is unknown. */
  async function readable(persona: AuthenticatedContext, slug: string) {
    const found = isSlug(slug) ? await store.published(slug) : undefined;
    if (
      !found ||
      !publishedFits(found) ||
      !mayRead(persona, { audience: found.document.audience, editors: found.editors })
    )
      return undefined;
    return { record: { id: found.id, slug: found.slug, editors: found.editors }, published: found.document };
  }
  /**
   * Whether a published entrance in the store's listing fits the contract at its revision, so a list may name it: what
   * is remembered, or its document read whole once for that revision.
   */
  async function listedFits(id: string, slug: string, revision: number): Promise<boolean> {
    const known = checked.get(keyOf(id, PUBLISHED, revision));
    return known ?? (await store.published(slug).then(found => !!found && publishedFits(found)));
  }
  /** Every star the person holds, at most `FAVOURITES_KEPT_MAX`, in the order starred. */
  const starsOf = (persona: AuthenticatedContext) => store.stars(persona.id, FAVOURITES_KEPT_MAX);
  /**
   * Whether a published outline's document fits the contract at its revision, as `publishedFits` says of the document:
   * remembered by revision, so the whole document is read for it only the first time a revision is met.
   */
  async function outlineFits(outline: PublishedOutline): Promise<boolean> {
    const known = checked.get(keyOf(outline.id, PUBLISHED, outline.revision));
    if (known !== undefined) return known;
    const found = await store.published(outline.slug);
    return !!found && found.id === outline.id && found.revision === outline.revision && publishedFits(found);
  }
  /**
   * Of these published outlines, by id, those the person may read now: theirs to read (`mayRead`), and the document fits
   * the contract (one that does not places nothing). Asks no source.
   */
  async function readableOf(
    persona: AuthenticatedContext,
    outlines: readonly PublishedOutline[],
  ): Promise<Map<string, PublishedOutline>> {
    const theirs = outlines.filter(outline => mayRead(persona, outline));
    const fits = await Promise.all(theirs.map(outlineFits));
    return new Map(theirs.filter((_, i) => fits[i]).map(outline => [outline.id, outline]));
  }
  /** One entrance's outline the reader may read, by address name, or undefined, as for a name nobody made. */
  async function readableOutline(persona: AuthenticatedContext, slug: string) {
    const outline = isSlug(slug) ? await store.outline(slug) : undefined;
    return outline && (await readableOf(persona, [outline])).get(outline.id);
  }
  /**
   * The person's stars that Start may draw: each with its place in the order starred, whose entrance they may read now
   * and whose thing is placed in its views, with where it stands. One read of their stars and one of the outlines of
   * the entrances starred, never a whole document after its revision is first met.
   */
  async function starredPlacements(persona: AuthenticatedContext) {
    const stars = await starsOf(persona);
    if (!stars.length) return [];
    const readable = await readableOf(persona, await store.outlines([...new Set(stars.map(star => star.entrance))]));
    return stars.flatMap((star, position) => {
      const outline = readable.get(star.entrance);
      const placed = outline && placedRef(outline, star.ref);
      return outline && placed ? [{ star, position, outline, placed }] : [];
    });
  }
  /** The references a person has starred in one entrance, in the order starred. */
  const starredIn = (stars: readonly EntranceStarRead[], entrance: string) =>
    stars.filter(star => star.entrance === entrance).map(star => star.ref);
  /** The entrance an editor may work on, or unknown, as for a name nobody made. */
  async function editable(persona: AuthenticatedContext, slug: string) {
    const record = isSlug(slug) ? await store.read(slug) : undefined;
    if (!record || !edits(persona, record)) throw new UnknownEntranceError();
    return record;
  }
  /** The ids of the entrances whose editors the person is among, from who keeps each, with no document read. */
  async function keptBy(persona: AuthenticatedContext): Promise<Set<string>> {
    return new Set(
      (await store.editors()).filter(row => catalogue.inAudience(row.editors, persona)).map(row => row.id),
    );
  }
  /** One that only `admin.entrances` may change: forbidden to its editors, unknown to anyone else. */
  async function manageable(persona: AuthenticatedContext, slug: string) {
    const record = await editable(persona, slug);
    if (!holds(persona)) throw new ForbiddenError();
    return record;
  }

  // A reader's assistants, kept for a short time: the sources are asked once, not on every page. Kept by the person,
  // the version of their authority and their groups, since a connector's audience may name a group; an answer in which
  // a source failed or ran out of time is used once and not kept.
  const kept = new Map<string, { until: number; assistants: CatalogueAssistant[] }>();
  const keptKey = (persona: AuthenticatedContext) =>
    [persona.id, persona.authorizationVersion, ...[...(persona.groups ?? [])].sort()].join('\u0000');
  /** The assistants kept of the sources' last whole answer for the person, or undefined when none is kept now. */
  function keptAssistantsOf(persona: AuthenticatedContext): CatalogueAssistant[] | undefined {
    const hit = kept.get(keptKey(persona));
    return hit && hit.until > deps.clock().getTime() ? hit.assistants : undefined;
  }
  /** The assistants the sources list for the person, kept or asked now, and the systems that did not answer this time. */
  async function assistantsAsked(
    persona: AuthenticatedContext,
    fresh = false,
  ): Promise<{ assistants: CatalogueAssistant[]; silent: CatalogueSilentSource[] }> {
    const key = keptKey(persona);
    const now = deps.clock().getTime();
    const hit = kept.get(key);
    if (hit && hit.until > now && !fresh) return { assistants: hit.assistants, silent: [] };
    const { assistants, complete, silent } = await catalogue.assistants(persona);
    kept.delete(key);
    if (complete) kept.set(key, { until: now + ASSISTANTS_KEPT_MS, assistants });
    while (kept.size > ASSISTANTS_KEPT_MAX) kept.delete(kept.keys().next().value!);
    return { assistants, silent: complete ? [] : (silent ?? []) };
  }
  const assistantsOf = async (persona: AuthenticatedContext, fresh = false): Promise<CatalogueAssistant[]> =>
    (await assistantsAsked(persona, fresh)).assistants;
  // Whether a reader may run each placed tool, kept for a short time by the same key as their assistants: each tool is
  // asked of its source once (D179 item 2), not on every page. Only an answer in which every source answered is kept,
  // and the tools a person may not run are kept too, as `null`, so a page of tools they may not run asks nothing again.
  type KeptTool = { tool: CatalogueTool | null; holder: { readonly source: string } | undefined };
  const keptTools = new Map<string, { until: number; tools: Map<string, KeptTool> }>();
  /** A change of source or access invalidates both a declaration and a previous refusal, even within the TTL. */
  function discardChanged(persona: AuthenticatedContext, tools: Map<string, KeptTool>) {
    if (!catalogue.toolSource) return;
    for (const [id, entry] of tools) {
      if (catalogue.toolSource(persona, id) !== entry.holder) tools.delete(id);
    }
  }
  async function keptToolsOf(persona: AuthenticatedContext) {
    const hit = keptTools.get(keptKey(persona));
    if (!hit || hit.until <= deps.clock().getTime()) return undefined;
    if (catalogue.toolSource) {
      await catalogue.refresh?.();
      await persona.authorize();
      discardChanged(persona, hit.tools);
    }
    return hit;
  }
  /** Of `ids`, the tools the person may run, kept or asked now, and those whose source did not answer this time. */
  async function toolsAsked(
    persona: AuthenticatedContext,
    ids: readonly string[],
    fresh = false,
  ): Promise<{ tools: CatalogueTool[]; silent: CatalogueSilentTool[] }> {
    if (!ids.length) return { tools: [], silent: [] };
    const key = keptKey(persona);
    const now = deps.clock().getTime();
    const hit = fresh ? undefined : await keptToolsOf(persona);
    const known = hit?.tools ?? new Map<string, KeptTool>();
    const asked = ids.filter(id => !known.has(id));
    let answered: CatalogueTool[] = [];
    let silent: CatalogueSilentTool[] = [];
    if (asked.length) {
      const {
        tools,
        complete,
        silent: unanswered,
      } = catalogue.placedTools ? await catalogue.placedTools(persona, asked) : { tools: [], complete: true };
      // The final governance refresh for the new declarations applies to the kept ones too.
      discardChanged(persona, known);
      answered = tools;
      if (!complete) silent = unanswered ?? [];
      if (complete) {
        const byId = new Map(tools.map(t => [t.id, t]));
        const next = new Map(known);
        for (const id of asked)
          next.set(id, { tool: byId.get(id) ?? null, holder: catalogue.toolSource?.(persona, id) });
        keptTools.delete(key);
        keptTools.set(key, { until: hit?.until ?? now + TOOLS_KEPT_MS, tools: next });
        while (keptTools.size > ASSISTANTS_KEPT_MAX) keptTools.delete(keptTools.keys().next().value!);
      }
    }
    const fromAnswer = new Map(answered.map(t => [t.id, t]));
    return {
      tools: ids.flatMap(id => {
        const tool = known.get(id)?.tool ?? fromAnswer.get(id);
        return tool ? [tool] : [];
      }),
      silent,
    };
  }
  const toolsOf = async (persona: AuthenticatedContext, ids: readonly string[], fresh = false) =>
    (await toolsAsked(persona, ids, fresh)).tools;
  /**
   * What the catalogue answers for the person, asked only for the kinds the items are of: the assistants the sources
   * list, and whether the person may run each tool among the items, only when `sources` asks for them, with what did
   * not answer this time.
   */
  async function answerFor(
    persona: AuthenticatedContext,
    items: ReadonlyArray<EntranceItem>,
    sources: 'skip' | 'kept' | 'fresh' = 'skip',
  ): Promise<CatalogueAnswer> {
    const kinds = kindsOf(items);
    // The governance read once for the whole answer, not once per read.
    if (kinds.has('view') || kinds.has('figure') || kinds.has('action')) await catalogue.refresh?.();
    const tools = [...new Set(items.flatMap(item => (item.kind === 'tool' ? [item.id] : [])))];
    const [views, figures, actions, listed, runnable] = await Promise.all([
      kinds.has('view') ? catalogue.views(persona) : [],
      kinds.has('figure') ? catalogue.figures(persona) : [],
      kinds.has('action') ? catalogue.actions(persona) : [],
      kinds.has('assistant') && sources !== 'skip' ? assistantsAsked(persona, sources === 'fresh') : undefined,
      tools.length && sources !== 'skip' ? toolsAsked(persona, tools, sources === 'fresh') : undefined,
    ]);
    const silent = { sources: listed?.silent ?? [], tools: runnable?.silent ?? [] };
    return {
      views,
      figures,
      actions,
      ...(listed ? { assistants: listed.assistants } : {}),
      ...(runnable ? { tools: runnable.tools } : {}),
      ...(silent.sources.length || silent.tools.length ? { silent } : {}),
    };
  }
  const kindsOf = (items: ReadonlyArray<{ kind: EntranceItemKind }>) => new Set(items.map(i => i.kind));
  async function namesOfAudiences(audiences: readonly ConnectorAudience[]): Promise<EntranceNames> {
    const ids = audienceIds(audiences);
    if (!deps.names || (!ids.units.length && !ids.groups.length)) return { units: {}, groups: {} };
    return deps.names.names(ids);
  }
  const namesOf = (records: readonly EntranceRecord[]) =>
    namesOfAudiences(records.flatMap(r => [r.editors, ...documentAudiences(r.draft)]));
  const recordFields = (record: EntranceRecord) => ({
    id: record.id,
    slug: record.slug,
    editors: record.editors,
    publishKept: record.publishKept,
    published: record.published !== null,
    changed: record.publishedRevision !== record.draftRevision,
    updatedAt: record.updatedAt,
    publishedAt: record.publishedAt,
  });
  const summaryRow = (row: EntranceSummary): EntranceAdminRow => {
    const counts = itemCounts({ name: '', audience: row.audience, views: [] });
    for (const kind of row.kinds) if (kind in counts) counts[kind]++;
    return {
      id: row.id,
      slug: row.slug,
      editors: row.editors,
      publishKept: row.publishKept,
      published: row.publishedRevision !== null,
      changed: row.publishedRevision !== row.draftRevision,
      updatedAt: row.updatedAt,
      publishedAt: row.publishedAt,
      name: row.name,
      ...(row.line ? { line: row.line } : {}),
      audience: row.audience,
      views: row.views.map(view => view.name),
      counts,
    };
  };
  /**
   * The draft as its editors work on it. After a write has committed (`written`), a read of the catalogue, the reach or
   * the names that fails does not fail the answer, which the editor would otherwise retry against a revision that is no
   * longer the draft's: the view is answered with no item checks (`items` empty, which the page draws as not checked
   * yet), no item marked for nobody, or no names, and the log says which read failed.
   */
  async function adminView(
    persona: AuthenticatedContext,
    record: EntranceRecord,
    written = false,
  ): Promise<EntranceAdminView> {
    const tolerated = <T>(part: string, read: () => Promise<T>, instead: T): Promise<T> =>
      written
        ? read().catch((error: unknown) => {
            deps.log?.('an entrance was saved, and a read for its answer failed and is left out', {
              entrance: record.id,
              part,
              error: error instanceof Error ? error.name : typeof error,
            });
            return instead;
          })
        : read();
    const [answer, names] = await Promise.all([
      tolerated<CatalogueAnswer | undefined>(
        'checks',
        () => answerFor(persona, everyItem(record.draft), 'kept'),
        undefined,
      ),
      tolerated('names', () => namesOf([record]), { units: {}, groups: {} }),
    ]);
    // An item that does not resolve for the editor is still named where they may know its connector (D23).
    const checks = answer
      ? namedUnresolved(record.draft, itemChecks(record.draft, answer), target => catalogue.named?.(persona, target))
      : {};
    return {
      ...recordFields(record),
      draft: record.draft,
      revision: record.draftRevision,
      publishedRevision: record.publishedRevision,
      mayPublish: publishes(persona, record),
      mayManage: holds(persona),
      items: answer ? await tolerated('reach', () => forNobody(record.draft, checks), checks) : {},
      names,
    };
  }
  /**
   * The checks with an item that resolves for nobody said so (the system design, section 4): a view, a figure or an
   * action that resolves for the editor and that Clew would offer to none of the people in the draft's audience. Asked
   * only of what resolves for the editor, so it tells nothing of a thing they may not know of; each thing asked once,
   * the count stopping at the first person it is offered to. Said only of an audience of at least
   * `ENTRANCE_REACH_FLOOR` people, as the count is.
   */
  async function forNobody(document: EntranceDocument, checks: Record<string, EntranceItemCheck>) {
    if (!deps.reach) return checks;
    const asked = new Map<string, { target: ReachTarget; keys: string[] }>();
    for (const { item } of placements(document)) {
      const target = reachTarget(item);
      if (!target || !checks[item.key]?.resolves) continue;
      const ref = entranceItemRef(item);
      asked.set(ref, { target, keys: [...(asked.get(ref)?.keys ?? []), item.key] });
    }
    if (!asked.size) return checks;
    const things = [...asked.values()];
    const { of, anyone } = await deps.reach.anyone(
      document.audience,
      things.map(t => t.target),
    );
    if (!sayable(of)) return checks;
    const said = { ...checks };
    things.forEach((thing, i) => {
      if (!anyone[i]) for (const key of thing.keys) said[key] = { ...said[key]!, nobody: true };
    });
    return said;
  }
  /**
   * The offers with the count under "Erbjuds" filled in for every view, figure and action: how many of the people in the
   * audience Clew would offer it to, of how many there are. One pass over the people for all of them. Under
   * `ENTRANCE_REACH_FLOOR` people no count is said, so an audience of one cannot tell what one person may use.
   */
  async function counted(audience: ConnectorAudience, offers: EntranceOffer[]): Promise<EntranceOffer[]> {
    const asked = offers.flatMap((offer, i) => {
      const target =
        offer.kind === 'view' || offer.kind === 'action'
          ? reachTarget({ kind: offer.kind, capability: offer.capability })
          : offer.kind === 'figure'
            ? reachTarget({ kind: 'figure', connector: offer.connector, area: offer.area })
            : undefined;
      return target ? [{ i, target }] : [];
    });
    if (!deps.reach || !asked.length) return offers;
    const { of, counts } = await deps.reach.count(
      audience,
      asked.map(a => a.target),
    );
    if (!sayable(of)) return offers;
    const out = [...offers];
    asked.forEach(({ i }, j) => {
      const offer = out[i]!;
      if (offer.kind !== 'assistant' && offer.kind !== 'tool')
        out[i] = { ...offer, offered: { count: counts[j] ?? 0, of } };
    });
    return out;
  }
  /**
   * One audited change of an entrance, in one transaction: the record read again and held, checked with `allowed`, and
   * the next record from it, or null when nothing would change and nothing is written.
   */
  async function change(
    persona: AuthenticatedContext,
    slug: string,
    action: string,
    allowed: (record: EntranceRecord) => void,
    next: (current: EntranceRecord, at: string) => { record: EntranceRecord; details: Record<string, unknown> } | null,
  ): Promise<EntranceRecord> {
    await persona.authorize();
    return store.transaction(async tx => {
      const current = await tx.read(slug);
      if (!current || !edits(persona, current)) throw new UnknownEntranceError();
      allowed(current);
      const changed = next(current, deps.clock().toISOString());
      if (!changed) return current;
      await tx.write(changed.record);
      await tx.audit({ actor: actorOf(persona), action, subject: subjectOf(current), details: changed.details });
      return changed.record;
    });
  }
  /**
   * The published entrance resolved for the reader, with whether they keep it and what of it they have starred (read
   * only when `stars`, since what is told beyond the page has no use of them).
   */
  async function reading(
    persona: AuthenticatedContext,
    slug: string,
    stars: boolean,
  ): Promise<EntranceReading | undefined> {
    const found = await readable(persona, slug);
    if (!found) return undefined;
    const [answer, starred] = await Promise.all([
      answerFor(
        persona,
        placedItems(found.published).map(p => p.item),
      ),
      stars ? starsOf(persona).then(all => starredIn(all, found.record.id)) : [],
    ]);
    return resolveReading(
      found.record.slug,
      found.published,
      answer,
      audience => catalogue.inAudience(audience, persona),
      { keeps: keepsIt(persona, found.record), starred },
    );
  }
  const read = (persona: AuthenticatedContext, slug: string) => reading(persona, slug, true);

  return {
    /** The published entrances the reader may read, by name: where entrances are reached from. */
    async entrances(persona: AuthenticatedContext): Promise<EntranceListing> {
      // Each published document's name, line and audience, read without the documents themselves. One is listed for its
      // audience alone (`listedFor`, not its keepers), and only while its page can be read, so a document that no longer
      // fits its contract is left out here too.
      const entrances: EntranceListing['entrances'] = [];
      for (const { id, slug, published } of await store.listing())
        if (published && listedFor(persona, published) && (await listedFits(id, slug, published.revision)))
          entrances.push({ slug, name: published.name, ...(published.line ? { line: published.line } : {}) });
      return { entrances: entrances.sort(inListOrder) };
    },
    /**
     * The overview of every published entrance, for everyone signed in (`GET /api/entrances/overview`; the product owner,
     * 2026-12-05): each with what the person has of it (`accessOf`), and its address only when they may open it, so one
     * they may not read is named by its published name and line and nothing else. In the order of the reader's list.
     * One read of every entrance's name, line, audience and who keeps it, never a document whole after its revision is
     * first met; an entrance with nothing published is in no one's overview, and neither is one whose published document
     * no longer fits the contract, which no page draws. A read: nothing is written.
     */
    async overview(persona: AuthenticatedContext): Promise<EntranceOverview> {
      const rows: Array<EntranceOverviewRow & { order: string }> = [];
      for (const { id, slug, editors, published } of await store.listing()) {
        if (!published || !(await listedFits(id, slug, published.revision))) continue;
        const access = accessOf(persona, { audience: published.audience, editors });
        rows.push({
          name: published.name,
          ...(published.line ? { line: published.line } : {}),
          access,
          ...(access === 'none' ? {} : { slug }),
          order: slug,
        });
      }
      return {
        entrances: rows
          .sort((a, b) => inListOrder({ name: a.name, slug: a.order }, { name: b.name, slug: b.order }))
          .map(({ order: _order, ...row }) => row),
        makes: holds(persona),
      };
    },
    /** A reader's page: the published entrance resolved for them, or undefined, as for a name nobody made. */
    read,
    /**
     * What a reader has open at one view of the entrance, by name only, as the assistant beside the page is told it (the
     * system design, section 8; `shownOfReading`): read as `read` reads it, so only what resolves for them, with the
     * tools they may run and the assistants they may ask where the view draws them, and undefined where `read` is,
     * outside the audience as for a name nobody made.
     */
    async shown(
      persona: AuthenticatedContext,
      slug: string,
      view: string | undefined,
    ): Promise<EntranceShown | undefined> {
      const read = await reading(persona, slug, false);
      if (!read) return undefined;
      // The tools and the assistants the reader may run or ask (D176 item 2), as the page reads them after its first
      // answer: asked of their sources once and kept a while. A source that fails tells of none; the rest is told.
      const found = await readable(persona, slug);
      const placed = found ? placedTools(found.published) : [];
      const [tools, assistants] = await Promise.all([
        found && placed.length
          ? toolsOf(persona, placed).then(
              answered => resolveTools(found.published, answered),
              () => [],
            )
          : [],
        found && has(found.published, 'assistant')
          ? assistantsOf(persona).then(
              listed => resolveAssistants(found.published, listed),
              () => [],
            )
          : [],
      ]);
      return shownOfReading(read, view, { tools, assistants });
    },
    /**
     * A guidance page the reader has open, by its title and its entrance's name (`shownOfPage`), as the assistant beside
     * it is told it; nothing of its blocks is read. Undefined where `page` is.
     */
    async shownPage(persona: AuthenticatedContext, slug: string, pageSlug: string): Promise<EntranceShown | undefined> {
      const found = await readable(persona, slug);
      const page = found && isSlug(pageSlug) ? found.published.pages?.find(p => p.slug === pageSlug) : undefined;
      return found && page ? shownOfPage(found.published.name, page.title) : undefined;
    },
    /**
     * One placed figure's value for the reader, read after the page's first answer, with the time Clew read it. The
     * entrance is read as its outline, not its whole document: a page of four figures reads no guidance page four times.
     */
    async figure(persona: AuthenticatedContext, slug: string, key: string): Promise<EntranceFigureValue | undefined> {
      const found = await readableOutline(persona, slug);
      const item = found && placedItems(found).find(p => p.item.key === key)?.item;
      if (!item || item.kind !== 'figure') return undefined;
      const figure = await catalogue.figure(persona, item.connector, item.area);
      if (figure === undefined) return undefined;
      return {
        figure: figure && !figure.unavailable ? { ...figure, observedAt: deps.clock().toISOString() } : figure,
      };
    },
    /** The entrance's assistants the reader may ask, each where it is drawn: the sources asked once and kept a while. */
    async assistants(persona: AuthenticatedContext, slug: string): Promise<EntranceAssistants | undefined> {
      const found = await readable(persona, slug);
      if (!found) return undefined;
      if (!has(found.published, 'assistant')) return { assistants: [] };
      return { assistants: resolveAssistants(found.published, await assistantsOf(persona)) };
    },
    /**
     * The entrance's tools the reader may run, each where it is drawn (D179 item 2, D175 item 5): every placed tool
     * checked with its declaration as the reader, asked once and kept a while. Read after the page's first answer.
     */
    async tools(persona: AuthenticatedContext, slug: string): Promise<EntranceTools | undefined> {
      const found = await readable(persona, slug);
      if (!found) return undefined;
      const ids = placedTools(found.published);
      if (!ids.length) return { tools: [] };
      return { tools: resolveTools(found.published, await toolsOf(persona, ids)) };
    },
    /**
     * One guidance page of the published entrance, resolved for the reader (D178 item 8): its cards that lead somewhere
     * resolved as items are, its contact people asked of the directory for this reader, and every page of the entrance
     * for its menu. Undefined, as for a name nobody made, outside the audience, before it is published, and for a page
     * the published document does not hold.
     */
    async page(
      persona: AuthenticatedContext,
      slug: string,
      pageSlug: string,
    ): Promise<EntrancePageReading | undefined> {
      const found = await readable(persona, slug);
      const page = found && isSlug(pageSlug) ? found.published.pages?.find(p => p.slug === pageSlug) : undefined;
      if (!found || !page) return undefined;
      const cards = pageCardItems({ ...found.published, pages: [page] }).map(p => p.item);
      // The directory as this reader's page asks it: what the contact blocks share is read once, and a block whose
      // person cannot be read is left out and said in the log, never the page's failure.
      const reader = deps.directory?.forReader(persona);
      const [answer, contacts] = await Promise.all([
        answerFor(persona, cards),
        Promise.all(
          contactBlocks(page).map(async (block): Promise<[string, EntranceContactPerson | undefined]> => {
            try {
              return [block.id, reader ? await reader.contact(block.role) : undefined];
            } catch (error) {
              deps.log?.('a contact person of a guidance page could not be read and is left out', {
                entrance: found.record.id,
                page: page.key,
                block: block.id,
                error: error instanceof Error ? error.name : typeof error,
              });
              return [block.id, undefined];
            }
          }),
        ),
      ]);
      return resolvePage(found.record.slug, found.published, page, answer, new Map(contacts));
    },

    /**
     * A star added to one thing of an entrance, or taken away (`PUT /api/favourites`). Only a thing placed in the
     * published entrance's views that resolves for the person now may be starred, its assistants and tools by what the
     * module keeps of theirs; anything else, and an entrance they may not read, is answered as for an address nobody
     * made, and so is an entrance removed while the star is being added. A star there already, and taking away one that
     * is not there, write nothing. The answer is the person's stars in that entrance after the change. Taking a star away
     * asks nothing of the entrance, which may be one the person no longer reads: the answer names only their own stars,
     * whatever the address.
     *
     * A star counts towards `FAVOURITES_MAX` only while its entrance is published, the person is in its audience and the
     * thing is placed in its published views (a document that no longer fits the contract places nothing); one that does
     * not count is kept, so that its card comes back with the rights. When a star is added, in its transaction: the
     * person's stars whose thing is no longer placed (it has left the views, or the entrance is not published) are taken
     * away first, each with a `favourite.remove` row whose reason is `FAVOURITE_NOT_PLACED`; then the stars that count
     * are counted; then, when the person would hold more than `FAVOURITES_KEPT_MAX`, the oldest that do not count are
     * taken away, each with a row whose reason is `FAVOURITE_NOT_READABLE`. Of the entrances starred only their outlines
     * are read, and no source is asked.
     */
    async setFavourite(persona: AuthenticatedContext, input: FavouriteInputType): Promise<FavouriteStarred> {
      const removed = async (tx: EntranceTx, star: EntranceStarRead, reason?: string) => {
        await tx.unstar(persona.id, star.entrance, star.ref);
        await tx.audit({
          actor: actorOf(persona),
          action: 'favourite.remove',
          subject: subjectOf({ id: star.entrance }),
          details: { kind: refKind(star.ref) ?? null, ...(reason ? { reason } : {}) },
        });
      };
      if (!input.starred) {
        await persona.authorize();
        return store.transaction(async tx => {
          const stars = await tx.stars(persona.id);
          const star = stars.find(s => s.slug === input.entrance && s.ref === input.ref);
          if (!star) return { starred: stars.filter(s => s.slug === input.entrance).map(s => s.ref) };
          await removed(tx, star);
          return { starred: starredIn(stars, star.entrance).filter(ref => ref !== star.ref) };
        });
      }
      const target = await readableOutline(persona, input.entrance);
      const placed = target && placedRef(target, input.ref);
      if (!target || !placed) throw new UnknownEntranceError();
      const answer = await answerFor(persona, [placed.item], 'kept');
      if (!resolvePlaced(target.slug, target, placed, answer)) throw new UnknownEntranceError();
      await persona.authorize();
      return store.transaction(async tx => {
        const had = await tx.stars(persona.id);
        const entrance = target.id;
        if (had.some(s => s.entrance === entrance && s.ref === input.ref)) return { starred: starredIn(had, entrance) };
        // Held before any star is written, so a removal of the entrance waits for this one, or has already gone.
        if (!(await tx.hold(entrance))) throw new UnknownEntranceError();
        const published = new Map(
          (await tx.outlines([...new Set(had.map(s => s.entrance))])).map(outline => [outline.id, outline]),
        );
        const stillPlaced = new Set(starsPlacedIn(had, published));
        for (const star of had) if (!stillPlaced.has(star)) await removed(tx, star, FAVOURITE_NOT_PLACED);
        let stars = had.filter(star => stillPlaced.has(star));
        const counting = new Set(starsPlacedIn(stars, await readableOf(persona, [...published.values()])));
        if (counting.size >= FAVOURITES_MAX) throw new InputError(FAVOURITES_FULL);
        const over = stars.length + 1 - FAVOURITES_KEPT_MAX;
        if (over > 0) {
          const oldest = new Set(stars.filter(star => !counting.has(star)).slice(0, over));
          for (const star of oldest) await removed(tx, star, FAVOURITE_NOT_READABLE);
          stars = stars.filter(star => !oldest.has(star));
        }
        const star = { person: persona.id, entrance, ref: input.ref, starredAt: deps.clock().toISOString() };
        if (await tx.star(star)) {
          await tx.audit({
            actor: actorOf(persona),
            action: 'favourite.add',
            subject: subjectOf({ id: entrance }),
            details: { kind: placed.item.kind },
          });
          stars.push({ ...star, slug: target.slug });
        }
        return { starred: starredIn(stars, entrance) };
      });
    },
    /**
     * The person's starred things, "Mina verktyg" on their Start (`GET /api/favourites`), in the order starred, each at
     * its `position` and resolved for them now as the entrance's own read resolves it, drawn as its card there. Answered
     * at once: no source is asked. A starred assistant or tool is resolved from what the module keeps of the sources'
     * last answer for the person, and is pending where it keeps none, for `favouriteSources` to ask. A star is left out,
     * and kept, while its entrance is not published or not theirs to read, the thing is not placed in its views any more,
     * or it does not resolve for them. Bounded: at most `FAVOURITES_KEPT_MAX` stars read, the outlines of their entrances
     * in one read and never their guidance pages, and the governance and the catalogue's views, figures and actions once.
     */
    async favourites(persona: AuthenticatedContext): Promise<FavouritesAnswer> {
      const starred = await starredPlacements(persona);
      if (!starred.length) return { items: [] };
      const answer = await answerFor(
        persona,
        starred.map(p => p.placed.item),
      );
      const assistants = keptAssistantsOf(persona);
      const tools = starred.some(p => p.placed.item.kind === 'tool') ? (await keptToolsOf(persona))?.tools : undefined;
      const known: CatalogueAnswer = {
        ...answer,
        ...(assistants ? { assistants } : {}),
        tools: [...(tools?.values() ?? [])].flatMap(({ tool }) => (tool ? [tool] : [])),
      };
      return {
        items: starred.flatMap(({ star, position, outline, placed }): FavouritesAnswer['items'] => {
          const { item } = placed;
          const pending = (kind: 'assistant' | 'tool') => [
            {
              pending: true as const,
              position,
              entrance: outline.slug,
              entranceName: outline.name,
              ref: star.ref,
              kind,
            },
          ];
          if (item.kind === 'assistant' && !assistants) return pending('assistant');
          if (item.kind === 'tool' && !tools?.has(item.id)) return pending('tool');
          const card = resolvePlaced(outline.slug, outline, placed, known);
          return card ? [{ ...card, entrance: outline.slug, entranceName: outline.name, position }] : [];
        }),
      };
    },
    /**
     * The person's starred assistants and tools asked of their sources (`GET /api/favourites/sources`): what Start's
     * first answer left pending, at the same `position`. Asked as the entrance's own reads ask, within their budgets, and
     * kept as they keep, so the next `favourites` has them; one the sources do not answer for the person is left out,
     * and an answer in which a source failed is used and not kept. Asks nothing when nothing of the kind is starred.
     */
    async favouriteSources(persona: AuthenticatedContext): Promise<FavouriteSourcesAnswer> {
      const starred = (await starredPlacements(persona)).filter(
        p => p.placed.item.kind === 'assistant' || p.placed.item.kind === 'tool',
      );
      if (!starred.length) return { items: [] };
      const answer = await answerFor(
        persona,
        starred.map(p => p.placed.item),
        'kept',
      );
      return {
        items: starred.flatMap(({ position, outline, placed }): FavouriteCard[] => {
          const card = resolvePlaced(outline.slug, outline, placed, answer);
          return card ? [{ ...card, entrance: outline.slug, entranceName: outline.name, position }] : [];
        }),
      };
    },
    /**
     * Every star of a person erased by an operator (`scripts/entrances-erase.ts`), one of the steps that erase a leaver
     * (D123): in one transaction, with one `entrances.person_erased` row about `person:<id>` that holds the count alone,
     * never a reference or an address. Refused, writing nothing and no row, for an id the installation does not hold and
     * for a person who is still active, as every module's erasure is. With nothing to erase it still writes its row.
     */
    async erasePerson(actor: string, personId: string): Promise<EntranceErasure> {
      return store.transaction(async tx => {
        const enabled = await tx.lockPersonForErasure(personId);
        if (enabled === undefined) return { refused: 'unknown' };
        if (enabled) return { refused: 'active' };
        const stars = await tx.eraseStars(personId);
        await tx.audit({ actor, action: 'entrances.person_erased', subject: 'person:' + personId, details: { stars } });
        return { stars };
      });
    },

    /**
     * Administration › Ingångar: the entrances the person keeps, every one with `admin.entrances`. Anyone else is
     * answered from who keeps each first, so a person who keeps none costs no read of a document.
     */
    async list(persona: AuthenticatedContext): Promise<EntranceAdminList> {
      if (!holds(persona) && !(await keptBy(persona)).size)
        return { entrances: [], mayCreate: false, names: { units: {}, groups: {} } };
      // Summaries, never the documents: what a row draws is picked out of each draft in the store.
      const mine = (await store.summaries()).filter(row => keepsIt(persona, row));
      return {
        entrances: mine.map(summaryRow),
        mayCreate: holds(persona),
        names: await namesOfAudiences(mine.flatMap(r => [r.editors, r.audience, ...r.views.map(v => v.opensFirstFor)])),
      };
    },
    /** The draft as its editors work on it, each item checked for the editor; unknown to anyone who does not keep it. */
    async draft(persona: AuthenticatedContext, slug: string): Promise<EntranceAdminView> {
      return adminView(persona, await editable(persona, slug));
    },
    /**
     * What the editor may place: the catalogue's answer for them as the person they are, so an entrance cannot be used
     * to learn what exists. Each view, figure and action says how many of the people in the draft's audience Clew would
     * offer it to (D178 item 7, "Erbjuds"), a sum over the directory that names nobody; an assistant and a tool say that
     * their source decides, since only the source can tell, asked as each reader. The tools are those the sources list
     * for the editor to run now (D179 item 2).
     */
    async offers(persona: AuthenticatedContext, slug: string): Promise<EntranceOffers> {
      const record = await editable(persona, slug);
      // The governance read once for the whole answer, not once per read.
      await catalogue.refresh?.();
      const [views, figures, actions, assistants, tools] = await Promise.all([
        catalogue.views(persona),
        catalogue.figures(persona),
        catalogue.actions(persona),
        assistantsOf(persona, true),
        catalogue.tools ? catalogue.tools(persona) : { tools: [], complete: true },
      ]);
      const described = (description: string | undefined) => (description ? { description } : {});
      const offers: EntranceOffer[] = [
        ...views.map((v): EntranceOffer => ({
          kind: 'view',
          ref: entranceItemRef({ kind: 'view', capability: v.capability }),
          capability: v.capability,
          name: v.name,
          ...described(v.description),
          connector: v.connector,
          source: v.source,
        })),
        ...figures.map((f): EntranceOffer => ({
          kind: 'figure',
          ref: entranceItemRef({ kind: 'figure', connector: f.connector, area: f.area }),
          area: f.area,
          name: f.name,
          connector: f.connector,
          source: f.source,
        })),
        ...actions.map((a): EntranceOffer => ({
          kind: 'action',
          ref: entranceItemRef({ kind: 'action', capability: a.capability }),
          capability: a.capability,
          name: a.name,
          ...described(a.description),
          connector: a.connector,
          source: a.source,
        })),
        ...assistants.map((a): EntranceOffer => ({
          kind: 'assistant',
          ref: entranceItemRef({ kind: 'assistant', id: a.id }),
          id: a.id,
          name: a.name,
          ...described(a.description),
          connector: a.connector,
          source: a.source,
          offered: 'source-decides',
        })),
        ...tools.tools.map((t): EntranceOffer => ({
          kind: 'tool',
          ref: entranceItemRef({ kind: 'tool', id: t.id }),
          id: t.id,
          tool: t.tool,
          name: t.name,
          ...described(t.description),
          connector: t.connector,
          source: t.source,
          model: t.model,
          kept: t.kept,
          personal: t.personal ?? false,
          offered: 'source-decides',
        })),
      ];
      return { offers: await counted(record.draft.audience, offers) };
    },
    /**
     * Whether the person keeps any entrance: holds `admin.entrances`, or is among the editors of at least one. What lets
     * them read the units and groups of the directory, to choose an audience and editors (D178 item 6), and what the
     * session answer tells the browser (`keepsEntrance`). Reads who keeps each entrance, never a document.
     */
    async keeps(persona: AuthenticatedContext): Promise<boolean> {
      return holds(persona) || (await keptBy(persona)).size > 0;
    },
    /**
     * A new entrance, by `admin.entrances`: its address name and name, who reads it (everyone signed in unless chosen)
     * and who keeps it (nobody else unless chosen), and either a document taken in or one view named as the entrance
     * and opened first for everyone, so it never stands without one. One transaction: its `entrance.create` row, and the
     * `entrance.editors` row a change of its editors writes when editors are chosen.
     */
    async create(persona: AuthenticatedContext, input: EntranceCreateInputType): Promise<EntranceAdminView> {
      if (!holds(persona)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!isSlug(input.slug)) throw new InputError('Adressen får bara ha små bokstäver a–z, siffror och bindestreck.');
      if (ENTRANCE_SLUGS_RESERVED.includes(input.slug)) throw new InputError(RESERVED_ADDRESS);
      if (!name) throw new InputError('Ge ingången ett namn.');
      // Editors are named, never everyone: a department keeps its entrance (D178 item 6).
      if (input.editors?.mode === 'all') throw new InputError(EDITORS_NAMED);
      // A document taken in (D178, answer 8) is held to every rule a saved draft is, under the name given and with the
      // audience chosen, if one was. What it points at is not asked: an entrance handed over keeps its references, and
      // those that do not resolve here are marked so on the draft, as one placed by another editor is.
      const imported = input.document !== undefined;
      const draft = keepable(
        imported
          ? { ...input.document, name, ...(input.audience ? { audience: input.audience } : {}) }
          : { name, audience: input.audience ?? { mode: 'all' }, views: [firstView(name)] },
      );
      // An empty selection is nobody chosen: kept by `admin.entrances` alone, as when none is given.
      const editors: ConnectorAudience =
        input.editors && (input.editors.roles?.length || input.editors.units?.length || input.editors.groups?.length)
          ? input.editors
          : { mode: 'selected' };
      await persona.authorize();
      const record = await store.transaction(async tx => {
        const at = deps.clock().toISOString();
        const made: EntranceRecord = {
          id: deps.ids(),
          slug: input.slug,
          draft,
          draftRevision: 1,
          published: null,
          publishedRevision: null,
          editors,
          publishKept: false,
          createdAt: at,
          updatedAt: at,
          publishedAt: null,
        };
        if (!(await tx.insert(made))) throw new InputError('Adressen används redan av en annan ingång.');
        await tx.audit({
          actor: actorOf(persona),
          action: 'entrance.create',
          subject: subjectOf(made),
          details: {
            slug: made.slug,
            revision: made.draftRevision,
            ...(imported ? { imported: true } : {}),
            ...changeSummary(null, draft),
          },
        });
        // Editors chosen when it is made are recorded as a change of its editors is, from nobody.
        const nobody = { editors: { mode: 'selected' }, publishKept: false };
        if (canonical(nobody) !== canonical({ editors, publishKept: false }))
          await tx.audit({
            actor: actorOf(persona),
            action: 'entrance.editors',
            subject: subjectOf(made),
            details: { revision: made.draftRevision, from: nobody, to: { editors, publishKept: false } },
          });
        return made;
      });
      remembered(keyOf(record.id, DRAFT, record.draftRevision), () => true);
      return adminView(persona, record, true);
    },
    /**
     * The draft as a document (D178, answer 8): what one installation hands another, and what `create` takes in. Its
     * references are kept as they are. For whoever keeps the entrance; unknown to anyone else.
     */
    async exported(persona: AuthenticatedContext, slug: string): Promise<EntranceDocument> {
      return (await editable(persona, slug)).draft;
    },
    /**
     * The draft replaced by the editor's, made against the draft revision they had. Every placement they make, an item
     * with a new key or one whose key now points at something else, must be something they may use themselves, asked of
     * the sources afresh for an assistant; what others placed stays whether the editor may use it or not.
     */
    async change(
      persona: AuthenticatedContext,
      slug: string,
      input: EntranceChangeInputType,
    ): Promise<EntranceAdminView> {
      const record = await editable(persona, slug);
      const document = keepable(input.document);
      if (record.id !== input.id || record.draftRevision !== input.revision) throw new EntranceConflictError();
      // What the editor places must be something they may use themselves, placement by placement; a link points at
      // nothing of Clew's to check, and a page is the entrance's own. An assistant is asked of its source afresh, not
      // from what was kept, and so is a tool, by its declaration as the editor.
      const added = placedAnew(record.draft, document).filter(item => item.kind !== 'link' && item.kind !== 'page');
      if (added.length && unresolved(added, await answerFor(persona, added, 'fresh')).length)
        throw new InputError(NOT_OFFERED);
      const saved = await change(
        persona,
        slug,
        'entrance.change',
        current => {
          if (current.id !== record.id || current.draftRevision !== input.revision) throw new EntranceConflictError();
        },
        (current, at) =>
          canonical(current.draft) === canonical(document)
            ? null
            : {
                record: { ...current, draft: document, draftRevision: current.draftRevision + 1, updatedAt: at },
                details: { revision: current.draftRevision + 1, ...changeSummary(current.draft, document) },
              },
      );
      // The draft saved at this revision was checked above: a publish of it checks nothing again.
      if (saved.draftRevision === input.revision + 1)
        remembered(keyOf(saved.id, DRAFT, saved.draftRevision), () => true);
      return adminView(persona, saved, true);
    },
    /** The draft published as it stands at the revision the editor saw. Publishing what is published writes nothing. */
    async publish(
      persona: AuthenticatedContext,
      slug: string,
      input: EntrancePublishInputType,
    ): Promise<EntranceAdminView> {
      const record = await editable(persona, slug);
      if (!publishes(persona, record)) throw new ForbiddenError(PUBLISH_KEPT);
      if (record.id !== input.id || record.draftRevision !== input.revision) throw new EntranceConflictError();
      // The draft as it is stored, which a later contract or rule may no longer take, is never published unread: it is
      // checked here, before the row is held, once per revision. The revision is asked again under the lock, and a draft
      // does not change at a revision, so what was checked is what is published.
      const stored = () => deps.checks.fits(record.draft);
      if (
        !remembered(
          keyOf(record.id, DRAFT, record.draftRevision),
          () => stored() && !documentProblem(record.draft, parse),
        )
      )
        throw new InputError(unpublishable(stored() ? documentProblem(record.draft, parse) : undefined));
      const problem = publishProblem(record.draft);
      if (problem) throw new InputError(problem);
      const saved = await change(
        persona,
        slug,
        'entrance.publish',
        current => {
          if (current.id !== record.id || current.draftRevision !== input.revision) throw new EntranceConflictError();
          if (!publishes(persona, current)) throw new ForbiddenError(PUBLISH_KEPT);
        },
        (current, at) =>
          current.publishedRevision === current.draftRevision
            ? null
            : {
                record: {
                  ...current,
                  published: current.draft,
                  publishedRevision: current.draftRevision,
                  publishedAt: at,
                  updatedAt: at,
                },
                details: {
                  revision: current.draftRevision,
                  from: current.publishedRevision,
                  ...changeSummary(current.published, current.draft),
                },
              },
      );
      return adminView(persona, saved, true);
    },
    /** Who keeps the entrance, and whether publishing is kept to `admin.entrances`: the capability's alone. */
    async setEditors(
      persona: AuthenticatedContext,
      slug: string,
      input: EntranceEditorsInputType,
    ): Promise<EntranceAdminView> {
      await manageable(persona, slug);
      // Editors are named, never everyone: a department keeps its entrance (D178 item 6).
      if (input.editors.mode === 'all') throw new InputError(EDITORS_NAMED);
      const saved = await change(
        persona,
        slug,
        'entrance.editors',
        current => {
          if (!holds(persona)) throw new ForbiddenError();
          if (canonical(entranceEditorSettings(current)) !== canonical(input.expected))
            throw new EntranceConflictError(
              'Inställningarna har ändrats. Stäng dialogen och öppna den igen för att läsa de aktuella inställningarna.',
            );
        },
        (current, at) =>
          canonical(current.editors) === canonical(input.editors) && current.publishKept === input.publishKept
            ? null
            : {
                record: { ...current, editors: input.editors, publishKept: input.publishKept, updatedAt: at },
                details: {
                  revision: current.draftRevision,
                  from: { editors: current.editors, publishKept: current.publishKept },
                  to: { editors: input.editors, publishKept: input.publishKept },
                },
              },
      );
      return adminView(persona, saved, true);
    },
    /** The entrance gone, draft and published, by `admin.entrances`. Its page is an address nobody made from then on. */
    async remove(persona: AuthenticatedContext, slug: string, id: string): Promise<void> {
      await manageable(persona, slug);
      await persona.authorize();
      await store.transaction(async tx => {
        const current = await tx.read(slug);
        if (!current) throw new UnknownEntranceError();
        // A new entrance may have been created at this address since the administrator opened the dialog.
        if (current.id !== id)
          throw new EntranceConflictError('En annan ingång finns nu på adressen. Ingen ingång togs bort.');
        await tx.remove(current.id);
        await tx.audit({
          actor: actorOf(persona),
          action: 'entrance.remove',
          subject: subjectOf(current),
          details: {
            slug: current.slug,
            revision: current.draftRevision,
            publishedRevision: current.publishedRevision,
            kinds: [...kindsOf(placedItems(current.draft).map(p => p.item))].sort(),
          },
        });
      });
    },
  };
}
export type EntranceUsecases = ReturnType<typeof entranceUsecases>;
