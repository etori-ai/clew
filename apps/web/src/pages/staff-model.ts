import {
  fieldTone,
  markFields,
  needsPerson,
  type EntityCard,
  type EntityColumn,
  type EntityList,
  type EntityRef,
  type EntityRows,
  type EntitySource,
  type View,
  type ViewField,
  type ViewTone,
} from '@clew/contracts';
import { statusWord } from '../components/views/panel-labels';
import { sourceReads, type PageRead } from '../components/conversation/page-conversation';
import { wholeRow } from '../view-fields';

/**
 * Personal as D97 places it (artboards A2, B, A3): what the page reads from the sources an administrator chose, as pure
 * functions over the API's answers. No React, no request. The page draws; this file decides what a row needs, which
 * marks it carries, how a lens is sorted and counted, and what a source's page way in points to.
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
const keyOf = (key: unknown) => (typeof key === 'string' ? key.toLowerCase() : '');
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

/** The most a row needs the reader: `alert` over `warn`; null when nothing in it does. */
export function needOf(fields: ViewField[], row: Row | undefined): 'alert' | 'warn' | null {
  if (!row) return null;
  let need: 'alert' | 'warn' | null = null;
  for (const f of fields) {
    const tone = fieldTone(f, row[f.key]);
    if (!needsPerson(tone)) continue;
    if (tone === 'alert') return 'alert';
    need = 'warn';
  }
  return need;
}
/** The fields a lens draws that can need the reader: the marking fields of its whole row, the compact one left out (D97). */
const lensMarks = (view: View): ViewField[] => wholeRow(markFields(view));
/**
 * The people under a lens, sorted by need (artboard B): first a row whose title value needs the reader (`alert`, then
 * `warn`: "Saknas"), then a row where another field the lens draws does ("2 försenade"), then the rest, and last the
 * people the source has no row for. Inside each the directory's order stands.
 */
export function byNeed(entities: EntityRef[], lens: EntitySource, answer: Answer | undefined): EntityRef[] {
  const title = titleField(lens.view);
  const others = lensMarks(lens.view).filter(f => f.key !== title?.key);
  const rank = (e: EntityRef) => {
    const row = rowOf(answer, e.sourceKey);
    if (!row) return 4;
    const own = title ? fieldTone(title, row[title.key]) : 'none';
    if (own === 'alert') return 0;
    if (own === 'warn') return 1;
    return needOf(others, row) ? 2 : 3;
  };
  return entities
    .map((e, i) => ({ e, i, r: rank(e) }))
    .sort((a, b) => a.r - b.r || a.i - b.i)
    .map(x => x.e);
}

/** Source rows for distinct people in this register and how many carry a warning or alert. */
export function lensSummary(lens: EntitySource, answer: Answer | undefined, groups: EntityList['groups']) {
  if (answer?.status !== 'ok') return null;
  const fields = lensMarks(lens.view);
  const people = new Map(groups.flatMap(g => g.entities.map(person => [person.key, person] as const)));
  const rows: Row[] = [];
  let marked = 0;
  let tone: 'warn' | 'alert' | null = null;
  for (const person of people.values()) {
    const row = rowOf(answer, person.sourceKey);
    if (!row) continue;
    rows.push(row);
    const need = needOf(fields, row);
    if (need) {
      marked++;
      if (tone !== 'alert') tone = need;
    }
  }
  return { rows, marked, tone };
}

/** A status word as it reads inside a sentence: "Hållet" becomes "hållet". */
const lowered = (word: string) => word.charAt(0).toLocaleLowerCase('sv-SE') + word.slice(1);
/** Where a value's count stands on the lens's fact line: what is done first, then the plain, then what needs the reader. */
const countOrder: Record<ViewTone, number> = { ok: 0, none: 1, warn: 2, alert: 3 };
/**
 * The lens's counts per value of its title field (artboard B: "1 hållet, 3 bokat, 1 saknas"): the values toned `ok`
 * first, then those without a tone or toned `none`, then `warn` and `alert`; within each in the order the view names the
 * values in its tones and then as they first appear. Empty when the title field is not a status. The words are the
 * source's, lower-cased; Clew does not inflect them.
 */
export function valueCounts(view: View, rows: Row[]): string {
  const field = titleField(view);
  if (!field || field.format !== 'status') return '';
  const counts = new Map<string, number>();
  for (const name of Object.keys(field.tones ?? {})) if (name !== '*') counts.set(name, 0);
  for (const row of rows) {
    const value = row[field.key];
    if (value === undefined || value === null || value === '') continue;
    const name = String(value);
    counts.set(name, (counts.get(name) ?? 0) + 1);
  }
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
 * leads to the person's page at Att agera på (D111, amended 2026-11-11), where each card opens beside that page.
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
/** A person may be listed on several units the reader manages (D94). Count their Clew key once in the register. */
export function peopleCount(groups: EntityList['groups']): number {
  return new Set(groups.flatMap(group => group.entities.map(person => person.key))).size;
}

/** How many people of a unit a page draws: twenty unless the reader chooses another of these. */
export const STAFF_PAGE_SIZES = [20, 50, 100] as const;
/**
 * A unit's page and how many a page draws, in the register's address (D43); the first page of twenty is said by
 * neither. Each unit is stepped through on its own, so `page` names the unit where the register shows several, once per
 * unit that is past its first page (`?page=unit-a:3&page=unit-b:2`), and is the number alone where it shows one unit
 * (`?page=2`).
 */
export const STAFF_PAGE = 'page';
export const STAFF_SIZE = 'size';
/** One `page` of the address: the unit it names, if any, and the page. A page it cannot mean is the first. */
function pageValue(value: string): { unitId: string | null; page: number } {
  const at = value.lastIndexOf(':');
  const page = Number(at < 0 ? value : value.slice(at + 1));
  return { unitId: at < 0 ? null : value.slice(0, at), page: Number.isInteger(page) && page > 1 ? page : 1 };
}
/** How many a page draws, as the address asks. Anything it cannot mean is twenty. */
export function sizeAsked(params: URLSearchParams): number {
  const size = Number(params.get(STAFF_SIZE));
  return STAFF_PAGE_SIZES.find(n => n === size) ?? STAFF_PAGE_SIZES[0];
}
/**
 * The page of one unit that the address asks for. `alone` where the register shows that unit only, whose page the
 * number alone names. Anything the address cannot mean is the first page: an address never empties a list.
 */
export function pageAsked(params: URLSearchParams, unitId: string, alone: boolean): number {
  for (const value of params.getAll(STAFF_PAGE)) {
    const asked = pageValue(value);
    if (asked.unitId === null ? alone : asked.unitId === unitId) return asked.page;
  }
  return 1;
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
/** The page of a unit that is drawn: the unit as the register holds it, and its people on this page. */
export interface UnitPage<G> {
  group: G;
  people: EntityRef[];
  /** The place in the unit of the first person drawn, from 1, so a table can say "row 21 of 268". */
  first: number;
  page: number;
  pages: number;
}
/**
 * One page of a unit: `size` of its people, from where the page asked for begins. The page is brought inside what
 * there is, so a search that leaves fewer pages shows the last one and never an empty page. The search and a lens's
 * order are applied before this: a page is cut from the whole unit, never searched by itself. Every unit of the
 * register is cut on its own, so each stands on the page with its first people whatever the size of the others.
 */
export function pageOf<G extends { entities: EntityRef[] }>(group: G, asked: number, size: number): UnitPage<G> {
  const pages = Math.max(1, Math.ceil(group.entities.length / size));
  const page = Math.min(Math.max(1, asked), pages);
  const from = (page - 1) * size;
  return { group, people: group.entities.slice(from, from + size), first: from + 1, page, pages };
}

/** The line under the title (board Personal): "Bergsåkers skola · 5 medarbetare", or how many units when there are several. */
export function peopleLine(groups: EntityList['groups']): string {
  const people = peopleCount(groups);
  return groups.length === 1
    ? `${groups[0]!.label}\u00a0· ${people} medarbetare`
    : `${groups.length} enheter\u00a0· ${people} medarbetare`;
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
