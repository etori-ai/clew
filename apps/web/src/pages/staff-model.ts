import {
  ENTITY_PAGE_SIZES,
  ENTITY_KEY_MAX,
  ENTITY_PAGES_MAX,
  ENTITY_PAGE_MAX,
  ENTITY_CAPABILITY_MAX,
  ENTITY_WORDS_MAX,
  fieldTone,
  foldSourceKey,
  markFields,
  needsPerson,
  type EntityCard,
  type EntityColumn,
  type EntityGroup,
  type EntityList,
  type EntityPageSize,
  type EntityRef,
  type EntityRows,
  type EntitySelect,
  type EntityValueCount,
  type View,
  type ViewField,
  type ViewTone,
} from '@clew/contracts';
import { statusWord } from '../components/views/panel-labels';
import { sourceReads, type PageRead } from '../components/conversation/page-conversation';

/**
 * Personal as D97 places it (artboards A2, B, A3): what the page reads from the sources an administrator chose, as pure
 * functions over the API's answers. No React, no request. The page draws; this file decides what the address asks the
 * server for, which marks a row carries, how a lens's counts are worded, and what a source's page way in points to.
 * Who is on a page, the search and a lens's order are the server's (D161): the browser holds the people it draws.
 */

export type Row = Record<string, unknown>;
/** The kinds of card "Just nu" counts on Personal: those waiting for the reader's decision, and Clew's proposals. */
export type CountedKind = Exclude<EntityCard['kind'], 'fyi'>;
/** How one source answered for the page: its rows by key, or why there are none. `pending` is still on its way. */
export type Answer =
  | { status: 'ok'; rows: Map<string, Row>; heading?: string; note?: string }
  | { status: 'unavailable' | 'timeout' | 'failed' | 'pending' };
/** A source that did not answer, by the name the person knows it by. */
export interface Silent {
  source: string;
  status: 'unavailable' | 'timeout' | 'failed';
}
/** One mark on a row on "Alla" (D97 item 2): a field of a chosen source whose value needs the reader. */
export interface Mark {
  id: string;
  tone: 'warn' | 'alert';
  text: string;
}

/**
 * A source's row names its person by the source's key, the user name, compared without regard to case (D97); the page
 * finds a person's row by `EntityRef.sourceKey`, and everything Clew keeps by `EntityRef.key`, the person's id (D122).
 */
const keyOf = (key: unknown) => (typeof key === 'string' ? foldSourceKey('person', key) : '');
/** One source's answer as the page uses it; a request that failed is a source that did not answer. */
export function answerOf(rows: EntityRows | undefined, failed: boolean): Answer {
  if (failed) return { status: 'failed' };
  if (!rows) return { status: 'pending' };
  if (rows.status !== 'ok') return { status: rows.status };
  return {
    status: 'ok',
    rows: new Map(rows.rows.map(row => [keyOf(row.key), row])),
    ...(rows.heading ? { heading: rows.heading } : {}),
    ...(rows.note ? { note: rows.note } : {}),
  };
}
/** Combine independent unit pages of a column, preserving a failed or pending source. */
export function unitAnswers(parts: Answer[]): Answer {
  const pending = parts.find(p => p.status === 'pending');
  if (pending) return pending;
  const rows = new Map<string, Row>();
  for (const part of parts) {
    if (part.status !== 'ok') return part;
    for (const [key, row] of part.rows) rows.set(key, row);
  }
  return { status: 'ok', rows };
}

export const staffKeys = (list: EntityList) => [...new Set(list.groups.flatMap(g => g.entities.map(e => e.key)))];

/** Independent reads can straddle a directory or governance change. Ask for the complete selection if they disagree. */
function scopeOf(list: EntityList) {
  return JSON.stringify([
    list.allGroups,
    list.people,
    list.found,
    list.columns,
    list.lenses,
    list.actions,
    list.lens?.summary,
  ]);
}

/**
 * The first page of every unit with the pages a reader stepped to in their place. A replacement answers the page of
 * one unit: that unit's group is taken from it, by its id, and nothing else. An answer that draws more than the unit it
 * was asked for (a unit that is no longer one of those drawn narrows nothing, D161 item 4) therefore never puts another
 * unit's people under this unit's heading. Undefined when the reads disagree about what the list is.
 */
export function staffPages(base: EntityList, replacements: ReadonlyMap<string, EntityList>): EntityList | undefined {
  if (!replacements.size) return base;
  const scope = scopeOf(base);
  if ([...replacements.values()].some(list => scopeOf(list) !== scope)) return undefined;
  const replaced = new Map<string, { list: EntityList; group: EntityGroup }>();
  for (const [id, list] of replacements) {
    const group = list.groups.find(g => g.id === id);
    if (group) replaced.set(id, { list, group });
  }
  const groups = base.groups.map(g => replaced.get(g.id)?.group ?? g);
  const attention = new Map<string, EntityList['attention'][number]>();
  const lensRows = new Map<string, Row>();
  // The baseline contains the old page of every replaced unit. Only retain data for its remaining visible rows.
  const parts = [
    { source: base, visible: base.groups.filter(g => !replaced.has(g.id)) },
    ...[...replaced.values()].map(({ list, group }) => ({ source: list, visible: [group] })),
  ];
  for (const { source, visible } of parts) {
    const ids = new Set(visible.flatMap(g => g.entities.map(e => e.key)));
    const names = new Set(visible.flatMap(g => g.entities.map(e => keyOf(e.sourceKey))));
    for (const a of source.attention) if (ids.has(a.key)) attention.set(a.key, a);
    for (const row of source.lens?.rows ?? []) if (names.has(keyOf(row.key))) lensRows.set(keyOf(row.key), row);
  }
  return {
    ...base,
    groups,
    attention: [...attention.values()],
    ...(base.lens && { lens: { ...base.lens, rows: [...lensRows.values()] } }),
  };
}

/** The person's row in a source's answer by their source key (`EntityRef.sourceKey`), if the source answered and knows them. */
export const rowOf = (answer: Answer | undefined, key: string): Row | undefined =>
  answer?.status === 'ok' ? answer.rows.get(keyOf(key)) : undefined;

/** The fields a table or list view draws, in its order; none for any other kind. */
export const viewFields = (view: View): ViewField[] =>
  view.kind === 'table' || view.kind === 'list' ? view.fields : [];
/** The field that names a row of the view: on a source about a person it is the row's state ("Samtal"). */
export const titleField = (view: View): ViewField | undefined =>
  view.kind === 'table' || view.kind === 'list' ? view.fields.find(f => f.key === view.title) : undefined;

/** Every capability the page reads: the lenses, then the columns of sources that are not lenses, each once. */
export function sourcesRead(list: EntityList): string[] {
  return [...new Set([...list.lenses.map(l => l.capability), ...list.columns.map(c => c.capability)])];
}
/** The name a source is known by on the page, from its lens or its column. */
export const sourceName = (list: EntityList, capability: string): string =>
  list.lenses.find(l => l.capability === capability)?.source ??
  list.columns.find(c => c.capability === capability)?.source ??
  capability;

/** A status word as it reads inside a sentence: "Hållet" becomes "hållet". */
const lowered = (word: string) => word.charAt(0).toLocaleLowerCase('sv-SE') + word.slice(1);
/** Where a value's count stands on the lens's fact line: what is done first, then the plain, then what needs the reader. */
const countOrder: Record<ViewTone, number> = { ok: 0, none: 1, warn: 2, alert: 3 };
/**
 * The lens's counts per value of its title field (artboard B: "1 hållet, 3 bokat, 1 saknas"), from the counts the
 * server made over everybody (`EntitySummary.values`, D161): the values toned `ok` first, then those without a tone or
 * toned `none`, then `warn` and `alert`; within each in the order the view names the values in its tones and then as
 * they first appear. Empty when the title field is not a status. The words are the source's, lower-cased; Clew does not
 * inflect them.
 */
export function valueCounts(view: View, values: readonly EntityValueCount[]): string {
  const field = titleField(view);
  if (!field || field.format !== 'status') return '';
  const counts = new Map<string, number>();
  for (const name of Object.keys(field.tones ?? {})) if (name !== '*') counts.set(name, 0);
  for (const { value, count } of values) counts.set(value, (counts.get(value) ?? 0) + count);
  const typed = (name: string): unknown => (name === 'true' ? true : name === 'false' ? false : name);
  return [...counts]
    .map(([name, n], i) => ({ name, n, i, rank: countOrder[fieldTone(field, typed(name))] }))
    .sort((a, b) => a.rank - b.rank || a.i - b.i)
    .map(({ name, n }) => [name, n] as const)
    .filter(([, n]) => n > 0)
    .map(
      ([value, n]) =>
        `${n} ${lowered(statusWord(field.label, value === 'true' ? true : value === 'false' ? false : value))}`,
    )
    .join(', ');
}

/**
 * A mark's words (D97 item 2). The view's title field is the row's state, a word that does not say what it is about
 * ("Saknas"), so it carries the field's label: "Samtal saknas". Any other field is drawn as the source phrases its value
 * ("2 försenade"); a source that wants a mark to read alone says it in the value.
 */
export function markText(view: View, field: ViewField, value: unknown): string {
  const word = statusWord(field.label, value);
  if (typeof value === 'boolean' || field.key !== titleField(view)?.key) return word;
  return `${field.label} ${lowered(word)}`;
}
/**
 * The marks on one person's row on "Alla" (D97 item 2): for every chosen source, a lens or a column, each field of the
 * person's row toned `warn` or `alert`, unless the field is already a column. A source whose column already shows this
 * person a value that needs the reader says it there and marks nothing more ("Inte bokat" in the column, no "Samtal
 * saknas" beside it). A source known only by its column has no view here, so only its column is drawn.
 */
export function marksFor(list: EntityList, answers: ReadonlyMap<string, Answer>, key: string): Mark[] {
  const shown = (c: string, f: string) => list.columns.some(col => col.capability === c && col.field.key === f);
  const marks: Mark[] = [];
  for (const source of list.lenses) {
    const row = rowOf(answers.get(source.capability), key);
    if (!row) continue;
    const said = list.columns.some(
      col => col.capability === source.capability && needsPerson(fieldTone(col.field, row[col.field.key])),
    );
    if (said) continue;
    for (const f of markFields(source.view)) {
      if (shown(source.capability, f.key)) continue;
      const tone = fieldTone(f, row[f.key]);
      if (tone === 'warn' || tone === 'alert')
        marks.push({ id: `${source.capability}:${f.key}`, tone, text: markText(source.view, f, row[f.key]) });
    }
  }
  return marks;
}
/** The column's value for a person: the field of their row in the column's source, if it answered and knows them. */
export const columnValue = (column: EntityColumn, answers: ReadonlyMap<string, Answer>, key: string): unknown =>
  rowOf(answers.get(column.capability), key)?.[column.field.key];

/** One link in "Just nu" (artboard A2): the kind of card it counts, the words, and the card it opens when there is exactly one. */
export interface CardLink {
  kind: CountedKind;
  text: string;
  threadId?: string;
}
/** How many cards of a kind, in "Just nu"'s words: "2 att agera på", "1 förslag". */
export const countText = (kind: CountedKind, n: number): string =>
  kind === 'act' ? `${n} att agera på` : `${n} förslag`;
/**
 * "Just nu"'s links for one person (D97 item 5): "1 att agera på" or "N att agera på" for the cards that wait for the
 * reader's decision, "1 förslag" or "N förslag" for Clew's proposals. Each opens the card beside Personal when the
 * server named the one card there is (it names one only when the person has exactly one card in all), and otherwise
 * leads to the person's page at Behöver dig (D111, amended 2026-11-11), where each card opens beside that page.
 */
export function cardLinkTexts(list: EntityList, key: string): CardLink[] {
  const a = list.attention.find(x => x.key === key);
  if (!a) return [];
  const thread = a.threadId ? { threadId: a.threadId } : {};
  return [
    ...(a.act > 0 ? [{ kind: 'act' as const, text: countText('act', a.act), ...thread }] : []),
    ...(a.proposals > 0 ? [{ kind: 'proposal' as const, text: countText('proposal', a.proposals), ...thread }] : []),
  ];
}
/** How many people of a unit a page draws: twenty unless the reader chooses another of these. */
export const STAFF_PAGE_SIZES = ENTITY_PAGE_SIZES;
/**
 * What the register's address says of its list (D43): the tab (`show`, a lens's capability), one unit (`unit`), a unit's
 * page and how many a page draws; the first page of twenty is said by neither. Each unit is stepped through on its own,
 * so `page` names the unit where the register shows several, once per unit that is past its first page
 * (`?page=unit-a:3&page=unit-b:2`), and is the number alone where it shows one unit (`?page=2`).
 */
export const SHOW = 'show';
export const STAFF_UNIT = 'unit';
export const STAFF_PAGE = 'page';
export const STAFF_SIZE = 'size';
/** One `page` of the address: the unit it names, if any, and the page. A page it cannot mean is the first. */
function pageValue(value: string): { unitId: string | null; page: number } {
  const at = value.lastIndexOf(':');
  const page = Number(at < 0 ? value : value.slice(at + 1));
  return {
    unitId: at < 0 ? null : value.slice(0, at),
    page: Number.isInteger(page) && page > 1 ? Math.min(page, ENTITY_PAGE_MAX) : 1,
  };
}
/** How many a page draws, as the address asks. Anything it cannot mean is twenty. */
export function sizeAsked(params: URLSearchParams): EntityPageSize {
  const size = Number(params.get(STAFF_SIZE));
  return STAFF_PAGE_SIZES.find(n => n === size) ?? STAFF_PAGE_SIZES[0];
}
/** The words of a search as the server is asked with them: the blanks around and between them made one, no longer than it takes. */
export const wordsAsked = (words: string): string => words.trim().split(/\s+/).join(' ').slice(0, ENTITY_WORDS_MAX);
/**
 * What the server is asked for (D161): the address's tab, unit, size and pages, and the words of the search, which are
 * the page's own and in no address (D100 item 5). Only what narrows is said, so two addresses that mean the same list
 * ask for it the same way. The server decides what each part can mean: a unit or a lens the reader has not, and a page
 * past the last, narrow nothing, so an address never empties a list.
 */
export function selectOf(params: URLSearchParams, words: string): EntitySelect {
  const asked = wordsAsked(words);
  const group = params.get(STAFF_UNIT);
  const lens = params.get(SHOW);
  const validUnit = (id: string | null): id is string =>
    !!id && !id.includes('\u0000') && [...id].length <= ENTITY_KEY_MAX;
  const size = sizeAsked(params);
  let page: number | undefined;
  const pages: NonNullable<EntitySelect['pages']> = [];
  for (const value of params.getAll(STAFF_PAGE)) {
    const named = pageValue(value);
    if (named.page === 1) continue;
    if (named.unitId === null) page ??= named.page;
    else if (validUnit(named.unitId) && pages.length < ENTITY_PAGES_MAX && !pages.some(p => p.group === named.unitId))
      pages.push({ group: named.unitId, page: named.page });
  }
  return {
    ...(asked ? { words: asked } : {}),
    ...(validUnit(group) ? { group } : {}),
    ...(size !== STAFF_PAGE_SIZES[0] ? { size } : {}),
    ...(page ? { page } : {}),
    ...(pages.length ? { pages } : {}),
    ...(lens && lens.length >= 3 && lens.length <= ENTITY_CAPABILITY_MAX ? { lens } : {}),
  };
}
/**
 * Writes one unit's page into the address and leaves the other units where they are. The first page is not written,
 * and a unit shown alone is written as the number alone, with no other unit's page beside it.
 */
export function pageSet(params: URLSearchParams, unitId: string, alone: boolean, page: number): void {
  const others = alone
    ? []
    : params.getAll(STAFF_PAGE).filter(value => {
        const named = pageValue(value).unitId;
        return named !== null && named !== unitId;
      });
  params.delete(STAFF_PAGE);
  for (const value of others) params.append(STAFF_PAGE, value);
  if (page > 1) params.append(STAFF_PAGE, alone ? String(page) : `${unitId}:${page}`);
}
/**
 * The page of a unit that is drawn, as the server cut it (D161): the unit with how many it holds and how many the
 * search leaves, its people on this page, and the place in the unit of the first of them, from 1, so a table can say
 * "row 21 of 268".
 */
export interface UnitPage {
  group: EntityGroup;
  people: EntityRef[];
  first: number;
  /** The page whose people are drawn. */
  page: number;
  /**
   * The page the unit's pager stands on: the one the reader stepped to, from the press, while its people are on their
   * way and the page before stands; otherwise the page drawn. Never past the unit's last page.
   */
  asked: number;
}
export const unitPage = (group: EntityGroup, size: number, asked: number = group.page): UnitPage => ({
  group,
  people: group.entities,
  first: (group.page - 1) * size + 1,
  page: group.page,
  asked: Math.min(Math.max(1, asked), Math.max(1, Math.ceil(group.total / size))),
});
/**
 * The page of a unit that a selection asks for, as the server reads one: the page named for the unit, or the number
 * alone where one unit is drawn, or the first.
 */
export const pageAsked = (select: EntitySelect, unitId: string, alone: boolean): number =>
  select.pages?.find(p => p.group === unitId)?.page ?? (alone ? select.page : undefined) ?? 1;

/** The line under the title (board Personal): "Bergsåkers skola · 5 medarbetare", or how many units when there are several. */
export function peopleLine(units: ReadonlyArray<{ label: string }>, people: number): string {
  return units.length === 1
    ? `${units[0]!.label}\u00a0· ${people} medarbetare`
    : `${units.length} enheter\u00a0· ${people} medarbetare`;
}
/** "Personalsystemet", "Personalsystemet och Utvecklingssamtal", "A, B och C". */
const joined = (words: string[]) =>
  words.length < 2 ? (words[0] ?? '') : `${words.slice(0, -1).join(', ')} och ${words.at(-1)}`;
/** The one sentence that says which systems did not answer: "Personalsystemet svarade inte." */
export function silentText(silent: Silent[]): string {
  if (!silent.length) return '';
  const late = silent.filter(s => s.status === 'timeout').map(s => s.source);
  const down = silent.filter(s => s.status !== 'timeout').map(s => s.source);
  return [down.length ? `${joined(down)} svarade inte.` : '', late.length ? `${joined(late)} svarade inte i tid.` : '']
    .filter(Boolean)
    .join(' ');
}
/** The sources among `capabilities` that did not answer, each named once, in the page's order. */
export function silentOf(list: EntityList, answers: ReadonlyMap<string, Answer>, capabilities: string[]): Silent[] {
  const out: Silent[] = [];
  for (const c of capabilities) {
    const a = answers.get(c);
    if (!a || a.status === 'ok' || a.status === 'pending') continue;
    const source = sourceName(list, c);
    if (!out.some(s => s.source === source)) out.push({ source, status: a.status });
  }
  return out;
}

/**
 * What "Medarbetare" shows, as the reads the assistant could make for it (D141 rule 4): the people the reader manages
 * (`people.reports`), and each column through the overviews of its source (`sourceReads`). A column's overviews are
 * known from the lens of the same read; the list carries none for a column whose read is no lens, which is therefore
 * said as closed, named by its system.
 */
export function staffReads(list: Pick<EntityList, 'columns' | 'lenses'>): PageRead[] {
  return [
    { capability: 'people.reports', own: true, label: 'Medarbetare' },
    ...list.columns.flatMap(c => sourceReads(list.lenses.find(l => l.capability === c.capability) ?? c)),
  ];
}
