import {
  ENTRANCE_ITEMS_MAX,
  ENTRANCE_SECTION_ITEMS_MAX,
  ENTRANCE_SECTIONS_MAX,
  ENTRANCE_SLUG_MAX,
  ENTRANCE_VIEW_FIGURES_MAX,
  ENTRANCE_VIEWS_MAX,
  entranceItemRef,
  type EntranceAdminView,
  type EntranceDocument,
  type EntranceItem,
  type EntranceItemCheck,
  type EntranceItemKind,
  type EntranceOffer,
  type EntrancePage,
  type EntranceSection,
  type EntranceView,
} from '@clew/contracts/entrances';
import type { ConnectorAudience } from '@clew/contracts';
import type { EntranceCard } from '../../entrance-address';
import { silentName } from './entrance-words';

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
/** The item gone. */
export const removeItem = (document: EntranceDocument, key: string): EntranceDocument =>
  mapSections(document, section => ({ ...section, items: section.items.filter(item => item.key !== key) }));
/** An item moved to `to` within its section. */
export const moveItem = (document: EntranceDocument, key: string, to: number): EntranceDocument =>
  mapSections(document, section =>
    section.items.some(item => item.key === key) ? { ...section, items: moveTo(section.items, key, to) } : section,
  );
/** The fields of an item the workspace's Egenskaper writes: the line under its name, and a link's name and address. */
export type ItemField = 'line' | 'name' | 'address';
/**
 * Raw text as the editor writes it: kept as typed while they write (a space typed last stays), and tidied once, when the
 * draft is saved (`tidyDocument`). An empty line is no line.
 */
const lineAsWritten = (line: string): { line?: string } => (line ? { line } : {});
/**
 * An item with one of its fields as written: the line under its name, and for a link its name and address. A field an
 * item does not have (a view's name, which is its source's) leaves it as it is.
 */
export function itemWith(item: EntranceItem, field: ItemField, value: string): EntranceItem {
  if (field === 'line') {
    const { line: _line, ...rest } = item;
    return { ...rest, ...lineAsWritten(value) } as EntranceItem;
  }
  if (item.kind !== 'link') return item;
  return field === 'name' ? { ...item, name: value } : { ...item, address: value };
}
/** One field of an item changed in the document, as written. */
export const changeItemField = (
  document: EntranceDocument,
  key: string,
  field: ItemField,
  value: string,
): EntranceDocument =>
  mapSections(document, section => ({
    ...section,
    items: section.items.map(item => (item.key === key ? itemWith(item, field, value) : item)),
  }));
/** A section's heading or the line under it, as written where they stand on the canvas. */
export function changeSectionField(
  document: EntranceDocument,
  key: string,
  field: 'heading' | 'line',
  value: string,
): EntranceDocument {
  return mapSection(document, key, ({ line: _line, ...section }) =>
    field === 'heading'
      ? { ...section, heading: value, ...lineAsWritten(_line ?? '') }
      : { ...section, ...lineAsWritten(value) },
  );
}
/** The entrance's name or the line under it, as written in Egenskaper. */
export function changeEntranceField(
  document: EntranceDocument,
  field: 'name' | 'line',
  value: string,
): EntranceDocument {
  if (field === 'name') return { ...document, name: value };
  const { line: _line, ...rest } = document;
  return { ...rest, ...lineAsWritten(value) };
}
/**
 * The draft as it is saved: every name, heading, line and address trimmed, and a line with nothing left in it left out,
 * as the dialogs that make a section, a link or a view already keep them; a guidance page's title, address and line
 * likewise. A page's entries are kept as they are written.
 */
export function tidyDocument(document: EntranceDocument): EntranceDocument {
  const { line, pages, ...rest } = document;
  return {
    ...rest,
    name: document.name.trim(),
    ...lineOf(line),
    ...(pages
      ? {
          pages: pages.map(({ line: pageLine, ...page }) => ({
            ...page,
            title: page.title.trim(),
            slug: page.slug.trim(),
            ...lineOf(pageLine),
          })),
        }
      : {}),
    views: document.views.map(view => ({
      ...view,
      name: view.name.trim(),
      sections: view.sections.map(({ line: sectionLine, ...section }) => ({
        ...section,
        heading: section.heading.trim(),
        ...lineOf(sectionLine),
        items: section.items.map(item => {
          const { line: itemLine, ...bare } = item;
          const lined = { ...bare, ...lineOf(itemLine) } as EntranceItem;
          return lined.kind === 'link' ? { ...lined, name: lined.name.trim(), address: lined.address.trim() } : lined;
        }),
      })),
    })),
  };
}
/** A value as one string whatever order its objects' keys were written in. */
const canonical = (value: unknown): string =>
  Array.isArray(value)
    ? `[${value.map(canonical).join(',')}]`
    : value && typeof value === 'object'
      ? `{${Object.keys(value)
          .sort()
          .filter(key => (value as Record<string, unknown>)[key] !== undefined)
          .map(key => `${JSON.stringify(key)}:${canonical((value as Record<string, unknown>)[key])}`)
          .join(',')}}`
      : JSON.stringify(value);
/** Whether two drafts say the same, in whatever order their keys stand: what the workspace holds against what is saved. */
export const sameDocument = (a: EntranceDocument, b: EntranceDocument) => canonical(a) === canonical(b);
/**
 * Where a draft's problem stands: the field it is about. The entrance's own, its views', sections' and cards' are drawn
 * by its workspace; a guidance page's own fields (`page`) and its entries' (`entry`, by the page's key, the entry's id
 * and the field's path in it) by the page's editor.
 */
export type ProblemAt =
  | { kind: 'entrance'; field: 'name' }
  | { kind: 'view'; key: string }
  | { kind: 'section'; key: string; field: 'heading' }
  | { kind: 'item'; key: string; field: 'name' | 'address' }
  | { kind: 'page'; key: string; field: string }
  | { kind: 'entry'; page: string; id: string; field: string };
/** One problem's id, by which its field finds it. */
export const problemId = (at: ProblemAt) =>
  at.kind === 'entrance'
    ? 'entrance:name'
    : at.kind === 'view'
      ? `view:${at.key}`
      : at.kind === 'entry'
        ? `${entryProblemPrefix(at.page, at.id)}${at.field}`
        : `${at.kind}:${at.key}:${at.field}`;
/** What every problem of one entry of a guidance page begins with: its id less the field. */
export const entryProblemPrefix = (page: string, id: string) => `entry:${page}:${id}:`;
/** Whether a problem is drawn by a guidance page's editor rather than the entrance's workspace. */
export const onAPage = (at: ProblemAt): at is Extract<ProblemAt, { kind: 'page' | 'entry' }> =>
  at.kind === 'page' || at.kind === 'entry';
/**
 * What in a draft (as it is saved, `tidyDocument`) the server would refuse that the editor wrote, each with the field it
 * stands at and the server's words, in the order the page shows them: checked before "Spara ändringar" sends anything,
 * so the refusal stands where it is to be put right.
 */
export function draftProblems(document: EntranceDocument): Array<{ at: ProblemAt; message: string }> {
  const problems: Array<{ at: ProblemAt; message: string }> = [];
  if (!document.name) problems.push({ at: { kind: 'entrance', field: 'name' }, message: 'Ge ingången ett namn.' });
  for (const view of document.views) {
    if (!view.name) problems.push({ at: { kind: 'view', key: view.key }, message: 'Ge vyn ett namn.' });
    for (const section of view.sections) {
      if (!section.heading)
        problems.push({
          at: { kind: 'section', key: section.key, field: 'heading' },
          message: 'Ge avsnittet en rubrik.',
        });
      for (const item of section.items) {
        if (item.kind !== 'link') continue;
        if (!item.name)
          problems.push({ at: { kind: 'item', key: item.key, field: 'name' }, message: 'Ge länken ett namn.' });
        if (!isAddress(item.address))
          problems.push({
            at: { kind: 'item', key: item.key, field: 'address' },
            message: 'Skriv en adress som börjar med http:// eller https://.',
          });
      }
    }
  }
  return problems;
}
/** A section's name as the workspace says it: its heading, or that it has none yet. */
export const sectionName = (section: Pick<EntranceSection, 'heading'>) => section.heading.trim() || 'utan rubrik';
/**
 * Why an item cannot be moved to another section of its view, in the server's words, or undefined when it can: a
 * section holds at most forty. A figure moved within its view leaves the view's figures as many as they were.
 */
export function moveProblem(document: EntranceDocument, sectionKey: string): string | undefined {
  const found = sectionOf(document, sectionKey);
  if (!found) return 'Avsnittet finns inte längre.';
  if (found.section.items.length >= ENTRANCE_SECTION_ITEMS_MAX)
    return `Ett avsnitt rymmer högst ${ENTRANCE_SECTION_ITEMS_MAX} kort.`;
  return undefined;
}
/**
 * An item moved to another section of its view: last there (Egenskaper's "Avsnitt"), or at `to` (dropped there on the
 * canvas). The document as it was when the item or the section is not there, or the item already stands in it.
 */
export function moveItemToSection(
  document: EntranceDocument,
  key: string,
  sectionKey: string,
  to?: number,
): EntranceDocument {
  const found = itemOf(document, key);
  if (!found || found.section.key === sectionKey || !sectionOf(document, sectionKey)) return document;
  const moved = addItem(removeItem(document, key), sectionKey, found.item);
  return to === undefined ? moved : moveItem(moved, key, to);
}
/**
 * The item an offer becomes: what it points at, with no line under its name. What a source declares about a thing is
 * written for the model, so it is never put before a reader (D169 item 4); the editor writes the line.
 */
export function itemOfOffer(offer: EntranceOffer, key: string): EntranceItem {
  switch (offer.kind) {
    case 'view':
      return { kind: 'view', key, capability: offer.capability };
    case 'figure':
      return { kind: 'figure', key, connector: offer.connector, area: offer.area };
    case 'assistant':
      return { kind: 'assistant', key, id: offer.id };
    case 'action':
      return { kind: 'action', key, capability: offer.capability };
    case 'tool':
      return { kind: 'tool', key, id: offer.id };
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
 * it also says what a publish or a change of the editors has done since. A read of a replacement at this address wins
 * regardless of the previous entrance’s revision.
 */
export const newestOf = (
  read: EntranceAdminView | undefined,
  saved: EntranceAdminView | null,
): EntranceAdminView | undefined =>
  !read ? (saved ?? undefined) : saved && saved.id === read.id && saved.revision > read.revision ? saved : read;

/**
 * The connected system an item's reference names, before its first `.` or `:`: what a card says it is from when the
 * editor's check names no system.
 */
const connectorOf = (reference: string) => reference.split(/[.:]/)[0] || reference;
/** Where a card stands, for one that is drawn in its place once its source has answered (an assistant, a tool). */
export interface CardPlace {
  view: string;
  section: string;
  order: number;
}
/**
 * One draft item as the reader's page would draw it (`EntranceCard`), for the workspace's canvas and its preview to draw
 * with the reader's own card (`ItemCardWords`, `ItemCard`): named by the editor's check (the source's name), a link by
 * its own and a guidance page by its title in the draft; from the system the check names, or, where the editor may not
 * know it, the one its reference names; one just added, by its offer until its check comes; an assistant or a tool
 * whose system did not answer, by its kind and that system (`silentName`), never by its reference. A view leads to its own
 * page and a page of the entrance to `pagePath` (the page
 * editor, since a draft page has no reader's page yet); a tool's facts are what its offer says, where the editor is
 * offered it.
 */
export function cardOf(
  document: EntranceDocument,
  item: EntranceItem,
  check: EntranceItemCheck | undefined,
  place: CardPlace,
  context: { entrance: string; pagePath?: (slug: string) => string; offers?: readonly EntranceOffer[] | undefined },
): EntranceCard {
  const ref = entranceItemRef(item);
  const line = lineOf(item.line);
  const base = { key: item.key, ref, order: place.order, ...line };
  // A thing just added has no check until its save answers: its offer names it meanwhile.
  const offer = context.offers?.find(o => o.ref === ref);
  const told = check ?? (offer ? { resolves: true, name: offer.name, source: offer.source } : undefined);
  switch (item.kind) {
    case 'view':
    case 'action': {
      const connector = connectorOf(item.capability);
      const named = { name: told?.name ?? item.capability, connector, source: told?.source ?? connector };
      return item.kind === 'view'
        ? { kind: 'view', ...base, capability: item.capability, ...named, path: `/tools/${item.capability}` }
        : { kind: 'action', ...base, capability: item.capability, ...named };
    }
    case 'figure':
      return {
        kind: 'figure',
        ...base,
        connector: item.connector,
        area: item.area,
        name: told?.name ?? `${item.connector}/${item.area}`,
        source: told?.source ?? item.connector,
      };
    case 'link':
      return { kind: 'link', ...base, address: item.address, name: item.name };
    case 'page': {
      const page = (document.pages ?? []).find(p => p.key === item.page);
      const slug = page?.slug ?? item.page;
      return {
        kind: 'page',
        ...base,
        page: item.page,
        slug,
        name: page?.title ?? told?.name ?? item.page,
        path: context.pagePath ? context.pagePath(slug) : `/entrances/${context.entrance}/${slug}`,
      };
    }
    case 'assistant': {
      const connector = connectorOf(item.id);
      return {
        kind: 'assistant',
        ...base,
        view: place.view,
        section: place.section,
        id: item.id,
        name: told?.name ?? silentName(item.kind, check) ?? item.id,
        connector,
        source: told?.source ?? connector,
      };
    }
    case 'tool': {
      const facts = offer?.kind === 'tool' ? offer : undefined;
      const at = item.id.indexOf(':');
      const connector = facts?.connector ?? (at > 0 ? item.id.slice(0, at) : item.id);
      return {
        kind: 'tool',
        ...base,
        view: place.view,
        section: place.section,
        id: item.id,
        connector,
        tool: facts?.tool ?? (at > 0 ? item.id.slice(at + 1) : item.id),
        name: told?.name ?? silentName(item.kind, check) ?? item.id,
        model: facts?.model ?? false,
        kept: facts?.kept ?? false,
        source: told?.source ?? connector,
      };
    }
  }
}
