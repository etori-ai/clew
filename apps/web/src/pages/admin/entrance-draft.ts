import {
  ENTRANCE_ITEMS_MAX,
  ENTRANCE_LINE_MAX,
  ENTRANCE_SECTION_ITEMS_MAX,
  ENTRANCE_SECTIONS_MAX,
  ENTRANCE_SLUG_MAX,
  ENTRANCE_VIEW_FIGURES_MAX,
  ENTRANCE_VIEWS_MAX,
  entranceItemRef,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemKind,
  type EntranceItemState,
  type EntranceOffer,
  type EntrancePage,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import type { ConnectorAudience } from '@clew/contracts';

/**
 * An entrance's draft as Administration › Ingångar changes it (D165 item 4): the whole document is what the page sends,
 * so each change here is a function from one document to the next, and never changes the one it is given. The keys of
 * new views, sections and items are made here too, from bytes the caller draws, so nothing random is hidden in a render
 * and a test can name them. This file imports no React and no query, so a unit test loads it on its own.
 */

/** The contract's pattern for a key, which every key made here matches. */
export const KEY_PATTERN = /^[a-z0-9][a-z0-9-]*$/;
const KEY_MAX = 40;
const BASE36 = 'abcdefghijklmnopqrstuvwxyz0123456789';
/** How many characters of chance a key carries after its prefix: 36^6, two billion. */
const KEY_CHARS = 6;
export type KeyPrefix = 'view' | 'section' | 'item' | 'page';

/**
 * Every key the document holds, which a new key must not repeat: its views', sections' and items', its guidance pages'
 * and those of the items its pages' cards lead to, since the server holds them unique across the whole document.
 */
export function keysOf(document: EntranceDocument): Set<string> {
  const keys = new Set<string>();
  for (const view of document.views) {
    keys.add(view.key);
    for (const section of view.sections) {
      keys.add(section.key);
      for (const item of section.items) keys.add(item.key);
    }
  }
  for (const page of document.pages ?? []) {
    keys.add(page.key);
    for (const entry of page.blocks)
      if (entry.kind === 'cards') for (const card of entry.cards) if ('item' in card) keys.add(card.item.key);
  }
  return keys;
}
/**
 * A key for a new view, section, item or page: its kind, then six characters a–z and 0–9 drawn from `bytes`, so it
 * matches the contract's pattern and is unlike every key in `taken`. `bytes(n)` gives n random bytes: the browser's
 * `crypto.getRandomValues` on the page, fixed bytes in a test.
 */
export function newKey(prefix: KeyPrefix, taken: ReadonlySet<string>, bytes: (count: number) => Uint8Array): string {
  return drawKey(prefix, taken, bytes);
}
/**
 * A key or an id of any prefix (`newKey`'s rule): the prefix, a hyphen and six characters drawn from `bytes`, unlike
 * every one in `taken`. A guidance page's ids are drawn by it too, unique within their page.
 */
export function drawKey(prefix: string, taken: ReadonlySet<string>, bytes: (count: number) => Uint8Array): string {
  for (let attempt = 0; attempt < 32; attempt++) {
    const drawn = bytes(KEY_CHARS);
    let chars = '';
    for (let i = 0; i < KEY_CHARS; i++) chars += BASE36[(drawn[i] ?? 0) % BASE36.length];
    const key = `${prefix}-${chars}`.slice(0, KEY_MAX);
    if (!taken.has(key)) return key;
  }
  // Thirty-two draws that all hit a key in use are not chance: a counter after them still gives a key nobody holds.
  for (let n = 1; ; n++) {
    const key = `${prefix}-${n}`;
    if (!taken.has(key)) return key;
  }
}
/** Bytes from the browser's own source of chance, for `newKey` in an event handler. */
export const browserBytes = (count: number): Uint8Array => crypto.getRandomValues(new Uint8Array(count));

/**
 * The address name a new entrance is offered from its name: small letters a–z and digits, the Swedish letters without
 * their marks, everything else one hyphen, at most the contract's length. Empty when the name has nothing to give.
 */
export function slugOf(name: string): string {
  return name
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, ENTRANCE_SLUG_MAX)
    .replace(/-+$/, '');
}
/** The contract's pattern for an address name. */
export const isSlug = (slug: string) => /^[a-z0-9]+(-[a-z0-9]+)*$/.test(slug) && slug.length <= ENTRANCE_SLUG_MAX;

/** An optional line as the document keeps it: trimmed, and left out when nothing is left. */
export const lineOf = (line: string | undefined): { line?: string } => {
  const trimmed = (line ?? '').trim();
  return trimmed ? { line: trimmed } : {};
};
/** The same list with one entry moved to `to`, counted in the list after the move; the list as it was when it cannot move. */
export function moveTo<T extends { key: string }>(list: readonly T[], key: string, to: number): T[] {
  const from = list.findIndex(entry => entry.key === key);
  if (from < 0) return [...list];
  const place = Math.max(0, Math.min(list.length - 1, to));
  const next = list.filter(entry => entry.key !== key);
  next.splice(place, 0, list[from]!);
  return next;
}
const mapViews = (document: EntranceDocument, change: (view: EntranceView) => EntranceView): EntranceDocument => ({
  ...document,
  views: document.views.map(change),
});
const mapSections = (
  document: EntranceDocument,
  change: (section: EntranceSection) => EntranceSection,
): EntranceDocument => mapViews(document, view => ({ ...view, sections: view.sections.map(change) }));
const mapSection = (document: EntranceDocument, key: string, change: (section: EntranceSection) => EntranceSection) =>
  mapSections(document, section => (section.key === key ? change(section) : section));

// --- The entrance --------------------------------------------------------------------------------------------------

/** The entrance's name, its line and who may read it, as the form on Inställningar saves them. */
export function withDetails(
  document: EntranceDocument,
  details: { name: string; line: string; audience: ConnectorAudience },
): EntranceDocument {
  const { line: _line, ...rest } = document;
  return { ...rest, name: details.name.trim(), ...lineOf(details.line), audience: details.audience };
}

// --- Views ---------------------------------------------------------------------------------------------------------

export const viewOf = (document: EntranceDocument, key: string | null | undefined) =>
  document.views.find(view => view.key === key);
/** Whether one more view fits (the contract's six). */
export const mayAddView = (document: EntranceDocument) => document.views.length < ENTRANCE_VIEWS_MAX;
/** A new view, last, with no section yet. */
export function addView(
  document: EntranceDocument,
  view: { key: string; name: string; opensFirstFor: ConnectorAudience },
): EntranceDocument {
  return {
    ...document,
    views: [
      ...document.views,
      { key: view.key, name: view.name.trim(), opensFirstFor: view.opensFirstFor, sections: [] },
    ],
  };
}
/** A view's name and whom it opens first for. */
export function changeView(
  document: EntranceDocument,
  key: string,
  change: { name: string; opensFirstFor: ConnectorAudience },
): EntranceDocument {
  return mapViews(document, view =>
    view.key === key ? { ...view, name: change.name.trim(), opensFirstFor: change.opensFirstFor } : view,
  );
}
/** The view gone, with every section and item in it. */
export const removeView = (document: EntranceDocument, key: string): EntranceDocument => ({
  ...document,
  views: document.views.filter(view => view.key !== key),
});
/** A view moved to `to` among the views. */
export const moveView = (document: EntranceDocument, key: string, to: number): EntranceDocument => ({
  ...document,
  views: moveTo(document.views, key, to),
});

// --- Sections ------------------------------------------------------------------------------------------------------

/** The section with this key, the view it stands in and its place there. */
export function sectionOf(document: EntranceDocument, key: string | null | undefined) {
  for (const view of document.views) {
    const index = view.sections.findIndex(section => section.key === key);
    if (index >= 0) return { view, section: view.sections[index]!, index };
  }
  return undefined;
}
/** Whether one more section fits in the view (the contract's twenty). */
export const mayAddSection = (view: EntranceView) => view.sections.length < ENTRANCE_SECTIONS_MAX;
/** A new section, last in its view, with nothing in it yet. */
export function addSection(
  document: EntranceDocument,
  viewKey: string,
  section: { key: string; heading: string; line: string },
): EntranceDocument {
  return mapViews(document, view =>
    view.key === viewKey
      ? {
          ...view,
          sections: [
            ...view.sections,
            { key: section.key, heading: section.heading.trim(), ...lineOf(section.line), items: [] },
          ],
        }
      : view,
  );
}
/** A section's heading and the line under it. */
export function changeSection(
  document: EntranceDocument,
  key: string,
  change: { heading: string; line: string },
): EntranceDocument {
  return mapSection(document, key, ({ line: _line, ...section }) => ({
    ...section,
    heading: change.heading.trim(),
    ...lineOf(change.line),
  }));
}
/** The section gone, with every item in it. */
export const removeSection = (document: EntranceDocument, key: string): EntranceDocument =>
  mapViews(document, view => ({ ...view, sections: view.sections.filter(section => section.key !== key) }));
/** A section moved to `to` within its view. */
export const moveSection = (document: EntranceDocument, key: string, to: number): EntranceDocument =>
  mapViews(document, view =>
    view.sections.some(section => section.key === key) ? { ...view, sections: moveTo(view.sections, key, to) } : view,
  );

// --- Items ---------------------------------------------------------------------------------------------------------

/** The item with this key, with the view and section it stands in and its place there. */
export function itemOf(document: EntranceDocument, key: string | null | undefined) {
  for (const view of document.views)
    for (const section of view.sections) {
      const index = section.items.findIndex(item => item.key === key);
      if (index >= 0) return { view, section, item: section.items[index]!, index };
    }
  return undefined;
}
const itemCount = (document: EntranceDocument) =>
  document.views.reduce((n, view) => n + view.sections.reduce((m, section) => m + section.items.length, 0), 0);
/**
 * Why an item of this kind cannot be added to the section, in the server's words, or undefined when it can: a section
 * holds at most forty, an entrance two hundred, and a view shows at most four figures, as Hem does.
 */
export function addProblem(document: EntranceDocument, sectionKey: string, kind: EntranceItemKind): string | undefined {
  const found = sectionOf(document, sectionKey);
  if (!found) return 'Avsnittet finns inte längre.';
  if (found.section.items.length >= ENTRANCE_SECTION_ITEMS_MAX)
    return `Ett avsnitt rymmer högst ${ENTRANCE_SECTION_ITEMS_MAX} kort.`;
  if (itemCount(document) >= ENTRANCE_ITEMS_MAX) return `En ingång rymmer högst ${ENTRANCE_ITEMS_MAX} kort.`;
  if (kind === 'figure') {
    const figures = found.view.sections.reduce((n, s) => n + s.items.filter(i => i.kind === 'figure').length, 0);
    if (figures >= ENTRANCE_VIEW_FIGURES_MAX) return `En vy kan visa högst ${ENTRANCE_VIEW_FIGURES_MAX} siffror.`;
  }
  return undefined;
}
/** An item added last in its section. */
export const addItem = (document: EntranceDocument, sectionKey: string, item: EntranceItem): EntranceDocument =>
  mapSection(document, sectionKey, section => ({ ...section, items: [...section.items, item] }));
/**
 * What an item drawn as a card says under its rule (D167 item 7): who owns the service, trimmed and left out when
 * nothing is left, and whether it is new or coming, left out for none.
 */
export const serviceOf = (owner: string | undefined, state: EntranceItemState | undefined) => {
  const trimmed = (owner ?? '').trim();
  return { ...(trimmed ? { owner: trimmed } : {}), ...(state ? { state } : {}) };
};
/**
 * The line under an item's name, and for a link its name and its address. Given `owner` and `state` (D167 item 7), an
 * item drawn as a card says them under its rule, and an empty owner or no state takes them away; a figure has neither.
 */
export function changeItem(
  document: EntranceDocument,
  key: string,
  change: { line: string; name?: string; address?: string; owner?: string; state?: EntranceItemState | null },
): EntranceDocument {
  const service = 'owner' in change || 'state' in change;
  return mapSections(document, section => ({
    ...section,
    items: section.items.map(item => {
      if (item.key !== key) return item;
      const { line: _line, ...rest } = item;
      let lined = { ...rest, ...lineOf(change.line) } as EntranceItem;
      if (service && lined.kind !== 'figure') {
        const { owner: _owner, state: _state, ...bare } = lined;
        lined = {
          ...bare,
          ...serviceOf(
            'owner' in change ? change.owner : lined.owner,
            'state' in change ? (change.state ?? undefined) : lined.state,
          ),
        } as EntranceItem;
      }
      return lined.kind === 'link'
        ? {
            ...lined,
            name: (change.name ?? lined.name).trim(),
            address: (change.address ?? lined.address).trim(),
          }
        : lined;
    }),
  }));
}
/** The item gone. */
export const removeItem = (document: EntranceDocument, key: string): EntranceDocument =>
  mapSections(document, section => ({ ...section, items: section.items.filter(item => item.key !== key) }));
/** An item moved to `to` within its section. */
export const moveItem = (document: EntranceDocument, key: string, to: number): EntranceDocument =>
  mapSections(document, section =>
    section.items.some(item => item.key === key) ? { ...section, items: moveTo(section.items, key, to) } : section,
  );
/**
 * The item an offer becomes: what it points at, and the line under its name filled with what its source declares about
 * it (the system design, section 4), which the editor then changes as they will.
 */
export function itemOfOffer(offer: EntranceOffer, key: string): EntranceItem {
  const line = lineOf(offer.description?.slice(0, ENTRANCE_LINE_MAX));
  switch (offer.kind) {
    case 'view':
      return { kind: 'view', key, capability: offer.capability, ...line };
    case 'figure':
      return { kind: 'figure', key, connector: offer.connector, area: offer.area, ...line };
    case 'assistant':
      return { kind: 'assistant', key, id: offer.id, ...line };
    case 'action':
      return { kind: 'action', key, capability: offer.capability, ...line };
    case 'tool':
      return { kind: 'tool', key, id: offer.id, ...line };
  }
}
/** A link, the one item that keeps its own name. */
export const linkItem = (key: string, link: { name: string; address: string; line: string }): EntranceItem => ({
  kind: 'link',
  key,
  name: link.name.trim(),
  address: link.address.trim(),
  ...lineOf(link.line),
});
/**
 * What the items of one section point at, as an offer's `ref` names it: what is already where a thing is being added.
 * The same thing may stand in another section or another view, as the boards place one tool in two views.
 */
export const placedRefs = (document: EntranceDocument, sectionKey: string): Set<string> =>
  new Set(sectionOf(document, sectionKey)?.section.items.map(entranceItemRef) ?? []);
/**
 * A card to a page the entrance already has, as "Sida i ingången" places it in a section or among a page's cards: the
 * page by its key, and the line under its name, which starts empty as the card of a new page does ("Ny sida").
 */
export const pageItem = (
  key: string,
  place: { page: string; line: string },
): Extract<EntranceItem, { kind: 'page' }> => ({
  kind: 'page',
  key,
  page: place.page,
  ...lineOf(place.line),
});
/**
 * The entrance's pages as a section's "Sida i ingången" offers them, in the entrance's order, each marked when the
 * section already has a card to it: that page is shown and not offered twice. The same page may stand in another
 * section or another view, as the server allows.
 */
export function pageChoices(
  document: EntranceDocument,
  sectionKey: string,
): Array<{ page: EntrancePage; placed: boolean }> {
  const placed = placedRefs(document, sectionKey);
  return (document.pages ?? []).map(page => ({
    page,
    placed: placed.has(entranceItemRef({ kind: 'page', page: page.key })),
  }));
}
/** Why "Sida i ingången" has no page to offer the section, or undefined when it has one. */
export function pageChoiceProblem(choices: ReadonlyArray<{ placed: boolean }>): string | undefined {
  if (!choices.length) return 'Ingången har ingen sida ännu.';
  if (choices.every(choice => choice.placed)) return 'Avsnittet har redan ett kort till varje sida i ingången.';
  return undefined;
}
/** An address outside Clew as the contract takes one: http or https, and no space. */
export const isAddress = (address: string) => /^https?:\/\/[^\s]+$/.test(address.trim());
/**
 * The newer of the draft a read answered with and the one the last save answered with, by revision: a read that left
 * while a save was on its way and lands after it never draws the older draft. On an equal revision the read wins, since
 * it also says what a publish or a change of the editors has done since.
 */
export const newestOf = (
  read: EntranceAdminView | undefined,
  saved: EntranceAdminView | null,
): EntranceAdminView | undefined =>
  !read ? (saved ?? undefined) : saved && saved.revision > read.revision ? saved : read;
