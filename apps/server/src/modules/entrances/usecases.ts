import { checkContract, type AuthenticatedContext, type Capability, type ConnectorAudience } from '@clew/contracts';
import {
  EntranceSlugSchema,
  entranceItemRef,
  type EntranceContactPerson,
  type EntrancePageReading,
  type EntranceAdminList,
  type EntranceAdminRow,
  type EntranceAdminView,
  type EntranceAssistants,
  type EntranceChangeInputType,
  type EntranceCreateInputType,
  type EntranceDocument,
  type EntranceEditorsInputType,
  type EntranceFigureValue,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceListing,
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
  asAssignment,
  audienceIds,
  canonical,
  changeSummary,
  contactBlocks,
  documentAudiences,
  everyItem,
  documentProblem,
  itemChecks,
  itemCounts,
  namedUnresolved,
  normalizeDocument,
  pageCardItems,
  placedAnew,
  placedItems,
  placedTools,
  placements,
  publishProblem,
  reachTarget,
  sayable,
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
  CatalogueTool,
  EntranceDeps,
  EntranceRecord,
  EntranceSummary,
  ReachTarget,
} from './ports';

/**
 * Audience entrances (D165): a page per profession that its department keeps, from items that point at what connected
 * systems declare. Every use case takes the person first and decides what they may do here, from the capability
 * `admin.entrances` and the entrance's editors, an audience tested by the one rule for audiences (D160).
 *
 * - A reader reads the published document alone, and only while in its audience: anyone else, and anyone asking for a
 *   name nobody made, is answered the same, undefined, which the route answers 404. A draft is never read here.
 * - What an item points at is resolved for the reader by the catalogue, and an item that resolves to nothing is not
 *   drawn. Placing a thing gives no access: nothing here widens an audience or a scope.
 * - `admin.entrances` makes and removes an entrance and sets its editors, who are named (roles, units, groups), never
 *   everyone. Its editors, and whoever holds the capability, change the draft and publish it, unless publishing is kept
 *   to the capability (D165 item 6).
 * - An editor is offered only what they may use themselves (`offers` is the catalogue's answer for them), and may place
 *   only that, placement by placement: an item placed by someone else that the editor may not use stays where it is,
 *   and cannot be placed again by them (the system design, section 7). Each offer says how many of the draft's
 *   audience Clew would offer it to (D165 item 7), and an item that resolves for the editor and for nobody in the
 *   audience says so, both from the reach port, as sums that name nobody, and only over an audience of at least
 *   `ENTRANCE_REACH_FLOOR` people.
 * - A guidance page is the entrance's own (D165 item 8): it is kept in the entrance's document, read only from the
 *   published one by a reader in its audience, and a `page` item or a card that names it resolves for every such
 *   reader. Its cards that lead somewhere are placements like an entrance's items, resolved and checked as they are. A
 *   contact person is a role the directory is asked about when the page is read, never a person kept (item 9). Two kinds
 *   of block are not usable yet, files and an assistant, and no draft holds them.
 * - An entrance is exported as its draft document and taken in as a new one by `admin.entrances` (D165, answer 8). Its
 *   references are kept as they are, those that do not resolve there marked so, as one placed by another editor is: the
 *   check that an editor places only what they may use is for an editor's own placements, not a document handed over.
 * - A document is checked by the module's checks (`EntranceChecks`): its contract by a compiled validator and its
 *   texts by a CommonMark parser, once per request that brings one. A published document, and a draft, never changes
 *   at a revision, so whether one at a revision is fit is remembered (`DOCUMENTS_CHECKED_MAX` of them) and a reader's
 *   request validates nothing after the first; one that no longer fits is said once in the log and is not drawn, in the
 *   list of entrances as on its page. A reader reads the published document alone, never the draft, and the list of
 *   Administration › Ingångar reads summaries, never the documents.
 * - A tool (D164, D166) is placed as an assistant is: offered to an editor from the sources' listing for them, with
 *   "Avgörs i Eneo" and no count, and resolved for a reader by its declaration, asked of its source as the reader (D166
 *   item 2), so it is drawn only for a reader the source lets run it (D164 item 5). Nothing of a run is read here.
 * - The governance is read once per answer, before its reads. A reader's assistants, and whether they may run each
 *   placed tool, are kept a short time by the person, their authority's version and their groups, and never when a
 *   source failed.
 * - Every change is one transaction with its audit row (`entrance.create`, `entrance.change`, `entrance.publish`,
 *   `entrance.editors`, `entrance.remove`), naming the entrance, the revision, the kinds and references touched, one per
 *   placement, and every audience changed, by ids, never a text (D165 item 4). A change that changes nothing writes
 *   nothing. A change of the draft or a publish is made against the draft's revision and refused when another was
 *   saved since; a publish reads the draft as stored and refuses one that no longer fits. Once a write has committed,
 *   a read for its answer that fails leaves out what it would add and is logged, so the editor is not sent to retry.
 */
export const ENTRANCES_CAPABILITY: Capability = 'admin.entrances';
/** How long an entrance keeps a reader's assistants (the system design, section 6): asked once, kept for a short time. */
export const ASSISTANTS_KEPT_MS = 120_000;
/** The most readers whose assistants are kept at once; the oldest is let go first. */
const ASSISTANTS_KEPT_MAX = 2000;
/** How long an entrance keeps whether a reader may run a placed tool: as long as their assistants (D166 item 2). */
export const TOOLS_KEPT_MS = ASSISTANTS_KEPT_MS;
/** A change or a publish made against a draft that has been saved since. The route answers 409. */
export class EntranceConflictError extends InputError {
  constructor() {
    super('Ingången har ändrats sedan du öppnade den. Läs in den igen och gör om ändringen.');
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
/** A stored draft that cannot be published as it is: why, when it can be said, and what to do. The route answers 400. */
export const unpublishable = (problem: string | undefined) =>
  `${problem ? problem + ' ' : ''}Utkastet kan inte publiceras som det är sparat. Spara det igen och publicera sedan.`;
const subjectOf = (record: Pick<EntranceRecord, 'id'>) => 'entrance:' + record.id;
const actorOf = (persona: AuthenticatedContext) => persona.principal.id;
const isSlug = (slug: string) => checkContract(EntranceSlugSchema, slug);
const has = (document: EntranceDocument, kind: EntranceItemKind) =>
  placedItems(document).some(p => p.item.kind === kind);
/** How many documents' checks are remembered at once, by entrance and revision; the oldest is let go first. */
export const DOCUMENTS_CHECKED_MAX = 1000;

export function entranceUsecases(deps: EntranceDeps) {
  const { store, catalogue } = deps;
  const holds = (persona: AuthenticatedContext) => persona.capabilities.includes(ENTRANCES_CAPABILITY);
  const edits = (persona: AuthenticatedContext, record: EntranceRecord) =>
    holds(persona) || catalogue.inAudience(record.editors, persona);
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
  /** The entrance a reader may read: published and fit, and the reader in its audience. Anything else is unknown. */
  async function readable(persona: AuthenticatedContext, slug: string) {
    const found = isSlug(slug) ? await store.published(slug) : undefined;
    if (!found || !publishedFits(found) || !catalogue.inAudience(found.document.audience, persona)) return undefined;
    return { record: { id: found.id, slug: found.slug }, published: found.document, publishedAt: found.publishedAt };
  }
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
  async function assistantsOf(persona: AuthenticatedContext, fresh = false): Promise<CatalogueAssistant[]> {
    const key = keptKey(persona);
    const now = deps.clock().getTime();
    const hit = kept.get(key);
    if (hit && hit.until > now && !fresh) return hit.assistants;
    const { assistants, complete } = await catalogue.assistants(persona);
    kept.delete(key);
    if (complete) kept.set(key, { until: now + ASSISTANTS_KEPT_MS, assistants });
    while (kept.size > ASSISTANTS_KEPT_MAX) kept.delete(kept.keys().next().value!);
    return assistants;
  }
  // Whether a reader may run each placed tool, kept for a short time by the same key as their assistants: each tool is
  // asked of its source once (D166 item 2), not on every page. Only an answer in which every source answered is kept,
  // and the tools a person may not run are kept too, as `null`, so a page of tools they may not run asks nothing again.
  const keptTools = new Map<string, { until: number; tools: Map<string, CatalogueTool | null> }>();
  async function toolsOf(
    persona: AuthenticatedContext,
    ids: readonly string[],
    fresh = false,
  ): Promise<CatalogueTool[]> {
    if (!ids.length) return [];
    const key = keptKey(persona);
    const now = deps.clock().getTime();
    const hit = keptTools.get(key);
    const known = hit && hit.until > now && !fresh ? hit.tools : new Map<string, CatalogueTool | null>();
    const asked = ids.filter(id => !known.has(id));
    let answered: CatalogueTool[] = [];
    if (asked.length) {
      const { tools, complete } = catalogue.placedTools
        ? await catalogue.placedTools(persona, asked)
        : { tools: [], complete: true };
      answered = tools;
      if (complete) {
        const byId = new Map(tools.map(t => [t.id, t]));
        const next = new Map(known);
        for (const id of asked) next.set(id, byId.get(id) ?? null);
        keptTools.delete(key);
        keptTools.set(key, { until: known === hit?.tools ? hit.until : now + TOOLS_KEPT_MS, tools: next });
        while (keptTools.size > ASSISTANTS_KEPT_MAX) keptTools.delete(keptTools.keys().next().value!);
      }
    }
    const fromAnswer = new Map(answered.map(t => [t.id, t]));
    return ids.flatMap(id => {
      const tool = known.get(id) ?? fromAnswer.get(id);
      return tool ? [tool] : [];
    });
  }
  /**
   * What the catalogue answers for the person, asked only for the kinds the items are of: the assistants the sources
   * list, and whether the person may run each tool among the items, only when `sources` asks for them.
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
      kinds.has('assistant') && sources !== 'skip' ? assistantsOf(persona, sources === 'fresh') : undefined,
      tools.length && sources !== 'skip' ? toolsOf(persona, tools, sources === 'fresh') : undefined,
    ]);
    return {
      views,
      figures,
      actions,
      ...(listed ? { assistants: listed } : {}),
      ...(runnable ? { tools: runnable } : {}),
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
  async function read(persona: AuthenticatedContext, slug: string): Promise<EntranceReading | undefined> {
    const found = await readable(persona, slug);
    if (!found) return undefined;
    const answer = await answerFor(
      persona,
      placedItems(found.published).map(p => p.item),
    );
    // A reader with several assignments (D135) is told, for each, the view that opens first as that assignment alone
    // (D167 item 6): the assignments are the session's own, so nothing the browser says decides what is in the answer.
    const held = (persona.assignments?.length ?? 0) > 1 ? persona.assignments! : [];
    return resolveReading(
      found.record.slug,
      found.published,
      answer,
      audience => catalogue.inAudience(audience, persona),
      held.map(assignment => {
        const as = asAssignment(persona, assignment);
        return { unitId: assignment.unitId, inAudience: audience => catalogue.inAudience(audience, as) };
      }),
    );
  }

  return {
    /** The published entrances the reader may read, by name: where entrances are reached from. */
    async entrances(persona: AuthenticatedContext): Promise<EntranceListing> {
      // Each published document's name, line and audience, read without the documents themselves. One is listed only
      // while its page can be read, so a document that no longer fits its contract is left out here too: the check is
      // remembered by revision, so a document is read whole for it at most once.
      const listed = await store.listing();
      const entrances: EntranceListing['entrances'] = [];
      for (const { id, slug, published } of listed) {
        if (!published || !catalogue.inAudience(published.audience, persona)) continue;
        const known = checked.get(keyOf(id, PUBLISHED, published.revision));
        const fit = known ?? (await store.published(slug).then(found => !!found && publishedFits(found)));
        if (fit) entrances.push({ slug, name: published.name, ...(published.line ? { line: published.line } : {}) });
      }
      return { entrances: entrances.sort((a, b) => a.name.localeCompare(b.name, 'sv') || (a.slug < b.slug ? -1 : 1)) };
    },
    /** A reader's page: the published entrance resolved for them, or undefined, as for a name nobody made. */
    read,
    /**
     * What a reader has open at one view of the entrance, by name only, as the assistant beside the page is told it (the
     * system design, section 8; `shownOfReading`): read as `read` reads it, so only what resolves for them, and
     * undefined where `read` is, outside the audience as for a name nobody made.
     */
    async shown(
      persona: AuthenticatedContext,
      slug: string,
      view: string | undefined,
    ): Promise<EntranceShown | undefined> {
      const reading = await read(persona, slug);
      return reading && shownOfReading(reading, view);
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
    /** One placed figure's value for the reader, read after the page's first answer, with the time Clew read it. */
    async figure(persona: AuthenticatedContext, slug: string, key: string): Promise<EntranceFigureValue | undefined> {
      const found = await readable(persona, slug);
      const item = found && placedItems(found.published).find(p => p.item.key === key)?.item;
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
     * The entrance's tools the reader may run, each where it is drawn (D166 item 2, D164 item 5): every placed tool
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
     * One guidance page of the published entrance, resolved for the reader (D165 item 8): its cards that lead somewhere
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
      // The page says when what its reader sees last changed: when its entrance's document was published (D167 item 8).
      const reading = resolvePage(found.record.slug, found.published, page, answer, new Map(contacts));
      return found.publishedAt ? { ...reading, publishedAt: found.publishedAt } : reading;
    },

    /**
     * Administration › Ingångar: the entrances the person keeps, every one with `admin.entrances`. Anyone else is
     * answered from who keeps each first, so a person who keeps none costs no read of a document.
     */
    async list(persona: AuthenticatedContext): Promise<EntranceAdminList> {
      if (!holds(persona) && !(await keptBy(persona)).size)
        return { entrances: [], mayCreate: false, names: { units: {}, groups: {} } };
      // Summaries, never the documents: what a row draws is picked out of each draft in the store.
      const mine = (await store.summaries()).filter(
        row => holds(persona) || catalogue.inAudience(row.editors, persona),
      );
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
     * offer it to (D165 item 7, "Erbjuds"), a sum over the directory that names nobody; an assistant and a tool say that
     * their source decides, since only the source can tell, asked as each reader. The tools are those the sources list
     * for the editor to run now (D166 item 2).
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
     * them read the units and groups of the directory, to choose an audience and editors (D165 item 6), and what the
     * session answer tells the browser (`keepsEntrance`). Reads who keeps each entrance, never a document.
     */
    async keeps(persona: AuthenticatedContext): Promise<boolean> {
      return holds(persona) || (await keptBy(persona)).size > 0;
    },
    /** A new entrance, by `admin.entrances`: its address name and name, no view yet, kept by nobody else yet. */
    async create(persona: AuthenticatedContext, input: EntranceCreateInputType): Promise<EntranceAdminView> {
      if (!holds(persona)) throw new ForbiddenError();
      const name = input.name.trim();
      if (!isSlug(input.slug)) throw new InputError('Adressen får bara ha små bokstäver a–z, siffror och bindestreck.');
      if (!name) throw new InputError('Ge ingången ett namn.');
      // A document taken in (D165, answer 8) is held to every rule a saved draft is, under the name given. What it
      // points at is not asked: an entrance handed over keeps its references, and those that do not resolve here are
      // marked so on the draft, as one placed by another editor is.
      const imported = input.document === undefined ? undefined : keepable({ ...input.document, name });
      await persona.authorize();
      const record = await store.transaction(async tx => {
        const at = deps.clock().toISOString();
        const made: EntranceRecord = {
          id: deps.ids(),
          slug: input.slug,
          draft: imported ?? { name, audience: { mode: 'all' }, views: [] },
          draftRevision: 1,
          published: null,
          publishedRevision: null,
          editors: { mode: 'selected' },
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
            ...(imported ? { imported: true, ...changeSummary(null, imported) } : {}),
          },
        });
        return made;
      });
      remembered(keyOf(record.id, DRAFT, record.draftRevision), () => true);
      return adminView(persona, record, true);
    },
    /**
     * The draft as a document (D165, answer 8): what one installation hands another, and what `create` takes in. Its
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
      if (record.draftRevision !== input.revision) throw new EntranceConflictError();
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
      if (record.draftRevision !== input.revision) throw new EntranceConflictError();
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
      // Editors are named, never everyone: a department keeps its entrance (D165 item 6).
      if (input.editors.mode === 'all') throw new InputError(EDITORS_NAMED);
      const saved = await change(
        persona,
        slug,
        'entrance.editors',
        () => {
          if (!holds(persona)) throw new ForbiddenError();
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
    async remove(persona: AuthenticatedContext, slug: string): Promise<void> {
      await manageable(persona, slug);
      await persona.authorize();
      await store.transaction(async tx => {
        const current = await tx.read(slug);
        if (!current) throw new UnknownEntranceError();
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
