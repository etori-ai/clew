import type { ConnectorAudience, ManifestBreak, ManifestLoss } from '@clew/contracts';
import {
  ENTRANCE_ITEMS_MAX,
  ENTRANCE_ITEM_KINDS,
  ENTRANCE_VIEW_FIGURES_MAX,
  entranceItemRef,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceItemTarget,
  type EntranceReadAssistant,
  type EntranceReadItem,
  type EntranceReading,
  type EntranceView,
} from '@clew/contracts/entrances';
import type {
  CatalogueAction,
  CatalogueAssistant,
  CatalogueFigure,
  CatalogueView,
  EntranceRecord,
  ReachTarget,
} from './ports';

/**
 * The entrances module's pure rules (D165): what a document must be, how it is resolved for one reader against what
 * the catalogue answers for them, which view opens first, and what an audit row says of a change. No I/O, no clock.
 */

/** An item where it stands: the view and section it is in and its place among the section's items. */
export interface PlacedItem {
  view: string;
  section: string;
  order: number;
  item: EntranceItem;
}
/** What the catalogue answered for one person, as the resolution reads it. Assistants only where they were asked. */
export interface CatalogueAnswer {
  views: readonly CatalogueView[];
  figures: readonly CatalogueFigure[];
  actions: readonly CatalogueAction[];
  assistants?: readonly CatalogueAssistant[];
}

const trimmed = (value: string | undefined) => {
  const text = value?.trim();
  return text ? text : undefined;
};
const withLine = (value: string | undefined) => {
  const line = trimmed(value);
  return line ? { line } : {};
};
function normalizeItem(item: EntranceItem): EntranceItem {
  switch (item.kind) {
    case 'view':
      return { kind: 'view', key: item.key, capability: item.capability, ...withLine(item.line) };
    case 'figure':
      return { kind: 'figure', key: item.key, connector: item.connector, area: item.area, ...withLine(item.line) };
    case 'assistant':
      return { kind: 'assistant', key: item.key, id: item.id, ...withLine(item.line) };
    case 'action':
      return { kind: 'action', key: item.key, capability: item.capability, ...withLine(item.line) };
    case 'link':
      return {
        kind: 'link',
        key: item.key,
        address: item.address.trim(),
        name: item.name.trim(),
        ...withLine(item.line),
      };
  }
}
/** The document as it is kept: every text trimmed, and an optional line left empty not kept. */
export function normalizeDocument(document: EntranceDocument): EntranceDocument {
  return {
    name: document.name.trim(),
    ...withLine(document.line),
    audience: document.audience,
    views: document.views.map(view => ({
      key: view.key,
      name: view.name.trim(),
      opensFirstFor: view.opensFirstFor,
      sections: view.sections.map(section => ({
        key: section.key,
        heading: section.heading.trim(),
        ...withLine(section.line),
        items: section.items.map(normalizeItem),
      })),
    })),
  };
}
/** Every item of the document where it stands, view by view and section by section, in order. */
export const placedItems = (document: EntranceDocument): PlacedItem[] =>
  document.views.flatMap(view =>
    view.sections.flatMap(section =>
      section.items.map((item, order) => ({ view: view.key, section: section.key, order, item })),
    ),
  );
/**
 * Why a normalised document cannot be kept as a draft, in Swedish for the editor, or undefined when it can. The
 * contract bounds its shape; this holds what the contract cannot say.
 */
export function documentProblem(document: EntranceDocument): string | undefined {
  if (!document.name) return 'Ge ingången ett namn.';
  const keys = new Set<string>();
  const taken = (key: string) => keys.size === keys.add(key).size;
  let items = 0;
  for (const view of document.views) {
    if (!view.name) return 'Ge varje vy ett namn.';
    if (taken(view.key)) return 'Två delar av ingången har samma nyckel.';
    let figures = 0;
    for (const section of view.sections) {
      if (!section.heading) return 'Ge varje avsnitt en rubrik.';
      if (taken(section.key)) return 'Två delar av ingången har samma nyckel.';
      for (const item of section.items) {
        if (item.kind === 'link' && !item.name) return 'Ge varje länk ett namn.';
        if (taken(item.key)) return 'Två delar av ingången har samma nyckel.';
        if (item.kind === 'figure') figures++;
        items++;
      }
    }
    if (figures > ENTRANCE_VIEW_FIGURES_MAX) return `En vy kan visa högst ${ENTRANCE_VIEW_FIGURES_MAX} siffror.`;
  }
  if (items > ENTRANCE_ITEMS_MAX) return `En ingång rymmer högst ${ENTRANCE_ITEMS_MAX} kort.`;
  return undefined;
}
/** Why a draft cannot be published, or undefined when it can: a reader's page needs a view to open. */
export const publishProblem = (document: EntranceDocument): string | undefined =>
  document.views.length ? undefined : 'Ingången behöver minst en vy för att kunna publiceras.';
/**
 * The view that opens first for a reader (D165 item 5): of the views whose audience names people, the first in order
 * the reader is in; otherwise the first view for everyone; otherwise the first view. A view for a group is therefore
 * found before a view for everyone, wherever the editor put it.
 */
export function opensFirst(
  views: readonly EntranceView[],
  inAudience: (audience: ConnectorAudience) => boolean,
): string | undefined {
  const named = views.find(view => view.opensFirstFor.mode !== 'all' && inAudience(view.opensFirstFor));
  return (named ?? views.find(view => view.opensFirstFor.mode === 'all') ?? views[0])?.key;
}
const lookups = (answer: CatalogueAnswer) => ({
  views: new Map(answer.views.map(v => [v.capability, v])),
  figures: new Map(answer.figures.map(f => [`${f.connector}/${f.area}`, f])),
  actions: new Map(answer.actions.map(a => [a.capability, a])),
  assistants: new Map((answer.assistants ?? []).map(a => [a.id, a])),
});
/** Clew's page a view opens at: the read's own page where it has one, else its page under `/tools`. */
export const viewPath = (view: Pick<CatalogueView, 'capability' | 'page'>) =>
  view.page ?? `/tools/${encodeURIComponent(view.capability)}`;
/**
 * The published document resolved for one reader (the system design, section 6): every item against what the catalogue
 * answered for them, dropped when it resolves to nothing, for whatever reason. Assistants are left for their own read.
 * A section with nothing left is left out unless it holds an assistant, which may still arrive.
 */
export function resolveReading(
  slug: string,
  document: EntranceDocument,
  answer: CatalogueAnswer,
  inAudience: (audience: ConnectorAudience) => boolean,
): EntranceReading {
  const found = lookups(answer);
  const resolve = (item: EntranceItem, order: number): EntranceReadItem | undefined => {
    const line = item.line ? { line: item.line } : {};
    switch (item.kind) {
      case 'view': {
        const view = found.views.get(item.capability);
        return view
          ? {
              kind: 'view',
              key: item.key,
              order,
              capability: item.capability,
              name: view.name,
              connector: view.connector,
              source: view.source,
              ...line,
              path: viewPath(view),
            }
          : undefined;
      }
      case 'figure': {
        const figure = found.figures.get(`${item.connector}/${item.area}`);
        return figure
          ? {
              kind: 'figure',
              key: item.key,
              order,
              connector: item.connector,
              area: item.area,
              name: figure.name,
              source: figure.source,
              ...line,
            }
          : undefined;
      }
      case 'action': {
        const action = found.actions.get(item.capability);
        return action
          ? {
              kind: 'action',
              key: item.key,
              order,
              capability: item.capability,
              name: action.name,
              connector: action.connector,
              source: action.source,
              ...line,
            }
          : undefined;
      }
      case 'link':
        return { kind: 'link', key: item.key, order, address: item.address, name: item.name, ...line };
      case 'assistant':
        return undefined;
    }
  };
  return {
    slug,
    name: document.name,
    ...(document.line ? { line: document.line } : {}),
    opensFirst: opensFirst(document.views, inAudience)!,
    views: document.views.map(view => ({
      key: view.key,
      name: view.name,
      sections: view.sections.flatMap(section => {
        const items = section.items.flatMap((item, order) => {
          const resolved = resolve(item, order);
          return resolved ? [resolved] : [];
        });
        return items.length || section.items.some(item => item.kind === 'assistant')
          ? [{ key: section.key, heading: section.heading, ...(section.line ? { line: section.line } : {}), items }]
          : [];
      }),
    })),
  };
}
/** The document's assistants the reader may ask, each where it is drawn; one the sources did not list is left out. */
export function resolveAssistants(
  document: EntranceDocument,
  listed: readonly CatalogueAssistant[],
): EntranceReadAssistant[] {
  const byId = new Map(listed.map(a => [a.id, a]));
  return placedItems(document).flatMap(({ view, section, order, item }) => {
    if (item.kind !== 'assistant') return [];
    const assistant = byId.get(item.id);
    return assistant
      ? [
          {
            kind: 'assistant' as const,
            key: item.key,
            view,
            section,
            order,
            id: assistant.id,
            name: assistant.name,
            connector: assistant.connector,
            source: assistant.source,
            ...(item.line ? { line: item.line } : {}),
          },
        ]
      : [];
  });
}
/**
 * Each item's check for the editor reading the draft (the system design, section 4): whether it resolves for them, and
 * the source's name and label when it does. A link always resolves; an assistant only where the sources were asked.
 */
export function itemChecks(document: EntranceDocument, answer: CatalogueAnswer): Record<string, EntranceItemCheck> {
  const check = checker(answer);
  return Object.fromEntries(placedItems(document).map(({ item }) => [item.key, check(item)]));
}
/** The items that do not resolve for the person the catalogue answered for: what they may not place. */
export const unresolved = (items: readonly EntranceItem[], answer: CatalogueAnswer): EntranceItem[] => {
  const check = checker(answer);
  return items.filter(item => !check(item).resolves);
};
function checker(answer: CatalogueAnswer) {
  const found = lookups(answer);
  return (item: EntranceItem): EntranceItemCheck => {
    const thing =
      item.kind === 'view'
        ? found.views.get(item.capability)
        : item.kind === 'figure'
          ? found.figures.get(`${item.connector}/${item.area}`)
          : item.kind === 'action'
            ? found.actions.get(item.capability)
            : item.kind === 'assistant'
              ? found.assistants.get(item.id)
              : undefined;
    if (item.kind === 'link') return { resolves: true, name: item.name };
    return thing ? { resolves: true, name: thing.name, source: thing.source } : { resolves: false };
  };
}
/** How many items of each kind the document holds, every view counted. */
export function itemCounts(document: EntranceDocument): Record<EntranceItemKind, number> {
  const counts = Object.fromEntries(ENTRANCE_ITEM_KINDS.map(kind => [kind, 0])) as Record<EntranceItemKind, number>;
  for (const { item } of placedItems(document)) counts[item.kind]++;
  return counts;
}
/**
 * The placements `after` makes that `before` did not: every item whose key is new, and every item whose key stays and
 * now points at something else. What an editor places must be offered to them, placement by placement, so a thing
 * placed once by someone who may use it cannot be placed again by someone who may not (the system design, section 7).
 */
export function placedAnew(before: EntranceDocument | null, after: EntranceDocument): EntranceItem[] {
  const had = new Map((before ? placedItems(before) : []).map(p => [p.item.key, entranceItemRef(p.item)]));
  return placedItems(after)
    .map(p => p.item)
    .filter(item => had.get(item.key) !== entranceItemRef(item));
}
/** A value as JSON with every object's keys in order, so two documents read back from different stores compare equal. */
export const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, v: unknown) =>
    v && typeof v === 'object' && !Array.isArray(v)
      ? Object.fromEntries(Object.entries(v).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)))
      : v,
  );
/**
 * What an audit row names an item by: its reference, and for a link only the origin of its address, since the rest of
 * an address an editor typed may carry anything.
 */
export function auditRef(item: EntranceItem): string {
  if (item.kind !== 'link') return entranceItemRef(item);
  try {
    return `link:${new URL(item.address).origin}`;
  } catch {
    return 'link';
  }
}
const sorted = (values: Iterable<string>) => [...new Set(values)].sort();
/**
 * What an audit row of a change or a publish says (D165 item 4): the kinds and references touched and which parts of
 * the document changed, never a text. By placement: `added` names the reference of every item whose key is new or now
 * points at something else, and `removed` of every item whose key is gone or pointed at something else, once per
 * placement, so a second placement of a thing is recorded; `changed` the references of items that stayed and moved or
 * got another line; `parts` which of the entrance's own parts changed (its name, its line, its audience, its views,
 * its sections). When an audience changes, the entrance's or a view's, the row carries it as it is now (`audience`,
 * `opensFirstFor` by view): roles, unit ids and group external ids, never a name, so that what an editor's counts were
 * taken over can be read back (D165 item 7).
 */
export function changeSummary(before: EntranceDocument | null, after: EntranceDocument) {
  const was = new Map((before ? placedItems(before) : []).map(p => [p.item.key, p]));
  const is = new Map(placedItems(after).map(p => [p.item.key, p]));
  const touched: EntranceItem[] = [];
  const added: string[] = [];
  const removed: string[] = [];
  const changed: string[] = [];
  for (const [key, now] of is) {
    const then = was.get(key);
    if (!then) {
      touched.push(now.item);
      added.push(auditRef(now.item));
    } else if (entranceItemRef(then.item) !== entranceItemRef(now.item)) {
      touched.push(then.item, now.item);
      removed.push(auditRef(then.item));
      added.push(auditRef(now.item));
    } else if (canonical(then) !== canonical(now)) {
      touched.push(then.item, now.item);
      changed.push(auditRef(now.item));
    }
  }
  for (const [key, then] of was)
    if (!is.has(key)) {
      touched.push(then.item);
      removed.push(auditRef(then.item));
    }
  const shape = (document: EntranceDocument | null) =>
    canonical(
      (document?.views ?? []).map(view => ({
        key: view.key,
        name: view.name,
        opensFirstFor: view.opensFirstFor,
        sections: view.sections.map(s => s.key),
      })),
    );
  const sections = (document: EntranceDocument | null) =>
    canonical(
      (document?.views ?? []).flatMap(view =>
        view.sections.map(s => ({ key: s.key, heading: s.heading, line: s.line })),
      ),
    );
  const audienceChanged = canonical(before?.audience ?? null) !== canonical(after.audience);
  const opened = new Map((before?.views ?? []).map(view => [view.key, canonical(view.opensFirstFor)]));
  const opensFirstFor = Object.fromEntries(
    after.views
      .filter(view => opened.get(view.key) !== canonical(view.opensFirstFor))
      .map(view => [view.key, view.opensFirstFor]),
  );
  return {
    kinds: sorted(touched.map(item => item.kind)),
    added: added.sort(),
    removed: removed.sort(),
    changed: changed.sort(),
    parts: [
      ...(before?.name !== after.name ? ['name'] : []),
      ...(before?.line !== after.line ? ['line'] : []),
      ...(audienceChanged ? ['audience'] : []),
      ...(shape(before) !== shape(after) ? ['views'] : []),
      ...(sections(before) !== sections(after) ? ['sections'] : []),
    ],
    ...(audienceChanged ? { audience: after.audience } : {}),
    ...(Object.keys(opensFirstFor).length ? { opensFirstFor } : {}),
  };
}
/** The unit ids and group external ids the audiences name, each once, for their names to be read. */
export function audienceIds(audiences: readonly ConnectorAudience[]) {
  const units = new Set<string>();
  const groups = new Set<string>();
  for (const audience of audiences)
    if (audience.mode === 'selected') {
      for (const unit of audience.units ?? []) units.add(unit);
      for (const group of audience.groups ?? []) groups.add(group);
    }
  return { units: [...units].sort(), groups: [...groups].sort() };
}
/** Every audience a record's draft and editors name. */
export const documentAudiences = (document: EntranceDocument): ConnectorAudience[] => [
  document.audience,
  ...document.views.map(view => view.opensFirstFor),
];
/**
 * The fewest people an audience must hold for Clew to say how many of them a thing is offered to, or that it is offered
 * to nobody (D165 item 7): under it an editor who sets the draft's audience to a small group would learn what one or two
 * people may use. Five, chosen by the builders; the product owner has not chosen the number. The audit row of every
 * change of an audience names it, so a probe can be read back.
 */
export const ENTRANCE_REACH_FLOOR = 5;
/** Whether a count over an audience of `of` people may be said: at or above the floor. */
export const sayable = (of: number) => of >= ENTRANCE_REACH_FLOOR;
/**
 * What a count asks about an item or an offer (D165 item 7): a view, an action or a figure, which Clew narrows by what
 * it holds. An assistant is for its source to decide and a link points at nothing of Clew's, so neither is counted.
 */
export const reachTarget = (item: EntranceItemTarget): ReachTarget | undefined =>
  item.kind === 'view' || item.kind === 'action'
    ? { kind: item.kind, capability: item.capability }
    : item.kind === 'figure'
      ? { kind: 'figure', connector: item.connector, area: item.area }
      : undefined;
/** Whether an item of an entrance points at a thing a connector's changed manifest takes away, and why. */
function lostBy(item: EntranceItem, connector: string, losses: readonly ManifestLoss[]) {
  for (const loss of losses) {
    if (loss.kind === 'assistant') {
      if (item.kind === 'assistant' && item.id.startsWith(connector + ':')) return loss.reason;
    } else if (loss.kind === 'figure') {
      if (item.kind === 'figure' && item.connector === connector && item.area === loss.area) return loss.reason;
    } else if (item.kind === loss.kind && item.capability === loss.capability) return loss.reason;
  }
  return undefined;
}
/**
 * The items of every entrance, draft and published, that a connector's changed manifest would break (the system design,
 * section 4: the editor is told): one per entrance and thing pointed at, with the documents it is placed in and why. By
 * the entrance's address name, then the reference. Nothing about a person, and nothing is repaired.
 */
export function brokenPlacements(
  records: ReadonlyArray<Pick<EntranceRecord, 'slug' | 'draft' | 'published'>>,
  connector: string,
  losses: readonly ManifestLoss[],
): ManifestBreak[] {
  if (!losses.length) return [];
  const found = new Map<string, ManifestBreak>();
  for (const record of records)
    for (const [place, document] of [
      ['draft', record.draft],
      ['published', record.published],
    ] as const) {
      if (!document) continue;
      for (const { item } of placedItems(document)) {
        if (item.kind === 'link') continue;
        const reason = lostBy(item, connector, losses);
        if (!reason) continue;
        const ref = entranceItemRef(item);
        const key = `${record.slug}\u0000${ref}`;
        const known = found.get(key);
        if (known) {
          if (!known.placed.includes(place)) known.placed.push(place);
        } else
          found.set(key, {
            entrance: { slug: record.slug, name: record.draft.name },
            placed: [place],
            kind: item.kind,
            ref,
            reason,
          });
      }
    }
  return [...found.values()].sort((a, b) =>
    a.entrance.slug !== b.entrance.slug ? (a.entrance.slug < b.entrance.slug ? -1 : 1) : a.ref < b.ref ? -1 : 1,
  );
}
