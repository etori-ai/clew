import type { AboutAction, AboutRead } from '@clew/connectors';
import {
  ENTITY_COLUMNS_MAX,
  ENTITY_KEY_MAX,
  ENTITY_KEYS_MAX,
  foldSourceKey,
  viewRows,
  type EntityAction,
  type EntityAttention,
  type EntityColumn,
  type EntityKind,
  type EntityList,
  type EntityRef,
  type EntitySource,
  type LinePerson,
  type PersonProfile,
  type PersonRelation,
  type ProtocolPersonRelation,
  type ReportingLine,
  type UnitRelation,
  type View,
} from '@clew/contracts';
import type {
  DirectoryLine,
  DirectoryPerson,
  DirectoryProfile,
  DirectoryUnit,
  LineStep,
  NamedCard,
  Reach,
  ReachPerson,
} from './model';

/**
 * The pure part of the entities module (D97): who may be asked about, which keys a source is sent, and what of its
 * answer is kept. No I/O and no clock: everything depends on the directory and the answer handed in.
 *
 * An entity has two keys (D122). Clew's key names it in Clew's own records and addresses: a person's id, which never
 * changes and is never reused, and a unit's id. The source's key is what a source is asked with and answers its rows
 * with: a person's user name (D96 talks item 8), compared without regard to case, and a unit's id.
 */

/** The longest person key: Clew's ids (`id` in `@clew/contracts`). */
const PERSON_KEY_MAX = 80;
/**
 * A key that can name an entity of this kind in Clew: never a NUL, which names nothing anywhere in Clew (PostgreSQL
 * refuses to compare one), and no longer than the kind's key, counted as the schema counts it: a person's id, a unit's
 * id that fits a key on the wire (`SubjectSchema` in `@clew/contracts`).
 */
export const isKey = (kind: EntityKind, value: string) =>
  value.length >= 1 &&
  !value.includes('\u0000') &&
  [...value].length <= (kind === 'person' ? PERSON_KEY_MAX : ENTITY_KEY_MAX);
/** A source's key that fits on the wire (`SubjectSchema`), its length counted as the schema counts it. */
const fitsWire = (value: string) => value.length >= 1 && [...value].length <= ENTITY_KEY_MAX;

/**
 * The key a source is asked about a person by, their user name, or undefined: a person without one that fits a key, or a
 * deactivated one, is never asked about.
 */
export const personKey = (person: Pick<DirectoryPerson, 'id' | 'userName' | 'enabled'>) =>
  person.enabled && isKey('person', person.id) && person.userName !== null && fitsWire(person.userName)
    ? person.userName
    : undefined;
export const personRef = (person: DirectoryPerson & { userName: string }, unit: DirectoryUnit | null): EntityRef => ({
  kind: 'person',
  key: person.id,
  sourceKey: person.userName,
  ...(person.hasPhoto && { hasPhoto: true }),
  name: person.name,
  ...(unit ? { detail: unit.unitLabel } : {}),
  id: person.id,
});
/**
 * One person of a reporting line as a page draws them (D155): by Clew's key, with `opens` where they have a page of
 * their own, which is that a source can be asked about them (`personKey`).
 */
const linePerson = (step: LineStep): LinePerson => ({
  key: step.id,
  name: step.name,
  ...(step.hasPhoto && { hasPhoto: true }),
  ...(step.title ? { title: step.title } : {}),
  ...(personKey({ ...step, enabled: true }) ? { opens: true as const } : {}),
});
/** A person's profile as their page draws it: each employment with whom it reports to (`linePerson`). */
export const pageProfile = (profile: DirectoryProfile): PersonProfile => ({
  ...profile,
  employments: profile.employments.map(({ above, ...employment }) => ({
    ...employment,
    ...(above ? { above: above.map(step => step.map(linePerson)) } : {}),
  })),
});
/**
 * What a person's page says of their reporting beside the employments (D155): each unit the person leads with `opens`
 * where the reader may open its page, as `opensUnit` says.
 */
export function pageLine(line: DirectoryLine, opensUnit: (unitId: string) => boolean): ReportingLine {
  return {
    ...(line.circle?.length ? { circle: line.circle.map(linePerson) } : {}),
    ...(line.gap ? { gap: line.gap } : {}),
    leads: line.leads.map(unit => ({
      id: unit.unitId,
      label: unit.unitLabel,
      ...(opensUnit(unit.unitId) ? { opens: true as const } : {}),
    })),
    reports: line.reports,
  };
}
export const unitRef = (unit: DirectoryUnit): EntityRef => ({
  kind: 'unit',
  key: unit.unitId,
  sourceKey: unit.unitId,
  name: unit.unitLabel,
  ...([...unit.unitId].length <= 80 ? { id: unit.unitId } : {}),
});
/** A person who can be asked about: active, with a user name that fits a key. */
export const askable = <P extends DirectoryPerson>(person: P): person is P & { userName: string } =>
  !!personKey(person);

/**
 * The units the reader leads or belongs to, each once, by label in Swedish order: their assignments and nothing else. A
 * unit that only holds one of their reports is not theirs (D147: who reports to a person says nothing of the unit).
 */
export function readerUnits(reach: Reach): DirectoryUnit[] {
  const units = new Map<string, DirectoryUnit>();
  for (const u of reach.units)
    if (isKey('unit', u.unitId) && !units.has(u.unitId))
      units.set(u.unitId, { unitId: u.unitId, unitLabel: u.unitLabel });
  return [...units.values()].sort(
    (a, b) => a.unitLabel.localeCompare(b.unitLabel, 'sv') || a.unitId.localeCompare(b.unitId),
  );
}
/**
 * The units below the reader that they follow up (D117): the units led by the managers who report to the reader (D147),
 * each once; never one of `own`, by default every unit the reader leads or belongs to, as the entity list groups them.
 * `under` is the reader's own unit that manager is employed on, where they are: the unit's page lists the unit below
 * there and the unit below leads back to it. A manager employed elsewhere, on the unit they lead for one, gives none:
 * the unit is below the reader, and under no unit of theirs.
 */
export function unitsBelow(
  reach: Reach,
  own: ReadonlySet<string> = new Set(readerUnits(reach).map(u => u.unitId)),
): Array<DirectoryUnit & { under?: string }> {
  const found = new Map<string, DirectoryUnit & { under?: string }>();
  for (const unit of reach.managed)
    for (const person of unit.people) {
      // Someone who also manages the reader is not their report (`reportsTo`), so what they lead is not below. Neither
      // is what a deactivated report is still listed as leading: a leaver left in a unit's manager group leads nobody
      // (D99 item 4), and the reader follows up no unit through them. The row stays on Personal, marked as it is.
      if (reach.above.includes(person.id) || !person.enabled) continue;
      // The units this report leads: the one they are listed under, where they lead it, and the others (`below`).
      for (const b of [
        ...(person.role === 'manager' ? [{ ...unit, role: 'manager' as const }] : []),
        ...(person.below ?? []),
      ])
        if (b.role === 'manager' && isKey('unit', b.unitId) && !own.has(b.unitId) && !found.has(b.unitId))
          found.set(b.unitId, {
            unitId: b.unitId,
            unitLabel: b.unitLabel,
            ...(own.has(unit.unitId) ? { under: unit.unitId } : {}),
          });
    }
  return [...found.values()].sort(
    (a, b) => a.unitLabel.localeCompare(b.unitLabel, 'sv') || a.unitId.localeCompare(b.unitId),
  );
}
/** Whether the reader leads this unit of theirs: they hold a manager's role on it. */
const manages = (reach: Reach, unitId: string) => reach.units.some(u => u.unitId === unitId && u.role === 'manager');
const below = (reach: Reach): DirectoryUnit[] =>
  unitsBelow(reach).map(({ unitId, unitLabel }) => ({ unitId, unitLabel }));
/** The units of the list (D117): the reader's own, managed or placed on, then the ones below, each once. */
const listedUnits = (reach: Reach): DirectoryUnit[] => [...readerUnits(reach), ...below(reach)];
/**
 * Every unit the reader follows up (D117), the `units` a source is told: the ones they manage, then the ones below,
 * each once. Never a unit they are only placed on (D135 item 5): a source reads `units` as the units a manager may see
 * figures for, and an employee's unit is not one of them. A unit below one they manage is followed up even where they
 * are placed on it as well: the units below are found against the managed ones alone.
 */
export function followedUnits(reach: Reach): DirectoryUnit[] {
  const managed = readerUnits(reach).filter(u => manages(reach, u.unitId));
  const under = unitsBelow(reach, new Set(managed.map(u => u.unitId)));
  return [...managed, ...under.map(({ unitId, unitLabel }) => ({ unitId, unitLabel }))];
}
/** The groups of `GET /api/entities/:kind`: for a person one per unit the reader manages (none for an employee), for a unit the reader's own and the ones below. */
export function groupsOf(kind: EntityKind, reach: Reach): EntityList['groups'] {
  if (kind === 'unit') {
    const units = readerUnits(reach),
      below = unitsBelow(reach);
    return [
      ...(units.length ? [{ id: 'units', label: 'Mina enheter', entities: units.map(unitRef) }] : []),
      ...(below.length ? [{ id: 'below', label: 'Enheter under dig', entities: below.map(unitRef) }] : []),
    ];
  }
  return reach.managed.map(unit => ({
    id: unit.unitId,
    label: unit.unitLabel,
    entities: unit.people.filter(askable).map(p => personRef(p, unit)),
  }));
}
/** A person on the reader's list as `people.reports` gives them: no key but the user name another read takes. */
export interface ReportRow {
  name: string;
  userName: string;
  title?: string;
  /** The units they are listed under, which are the units of their employments, by label in the list's order. */
  unit: string;
}
/**
 * The people of `GET /api/entities/person` (`groupsOf`), each once, by name in Swedish order, with the units that list
 * them and their title where `titles` has one, by id. Exactly the list's people: the rule of who is on it is
 * `groupsOf`'s, never derived again here.
 */
export function reportRows(reach: Reach, titles: ReadonlyMap<string, string>): ReportRow[] {
  const found = new Map<string, { name: string; userName: string; units: string[] }>();
  for (const group of groupsOf('person', reach))
    for (const person of group.entities) {
      const seen = found.get(person.key);
      if (seen) {
        if (!seen.units.includes(group.label)) seen.units.push(group.label);
      } else found.set(person.key, { name: person.name, userName: person.sourceKey, units: [group.label] });
    }
  return [...found]
    .map(([id, p]) => ({
      name: p.name,
      userName: p.userName,
      ...(titles.get(id) ? { title: titles.get(id)! } : {}),
      unit: p.units.join(', '),
    }))
    .sort((a, b) => a.name.localeCompare(b.name, 'sv') || a.userName.localeCompare(b.userName));
}
/** An entity of the list by both its keys: Clew's (`key`) and the source's (`sourceKey`). */
export interface Listed {
  key: string;
  sourceKey: string;
}
/**
 * Every entity the reader may ask a source about over the whole list, each once, in the list's order: for a unit every
 * one of the list, their own and the ones below (D117); the registry keeps from each read the units it admits.
 */
export function listedKeys(kind: EntityKind, reach: Reach): Listed[] {
  const listed = new Map<string, Listed>();
  if (kind === 'unit') for (const u of listedUnits(reach)) listed.set(u.unitId, { key: u.unitId, sourceKey: u.unitId });
  else
    for (const unit of reach.managed)
      for (const p of unit.people)
        if (askable(p) && !listed.has(p.id)) listed.set(p.id, { key: p.id, sourceKey: p.userName });
  return [...listed.values()];
}
/** A person on the reader's list with the unit they are listed under, which is the unit of their employment. */
export interface Managed {
  person: DirectoryPerson & { userName: string };
  unit: DirectoryUnit;
  placed: boolean;
}
/**
 * A person on the reader's list, by Clew's key (their id), with the unit of the first card in the list's order that
 * holds them. Everyone listed is employed on the unit they are listed under (D147), so `placed` is always true.
 */
export function managedPerson(reach: Reach, id: string): Managed | undefined {
  for (const unit of reach.managed)
    for (const person of unit.people)
      if (askable(person) && person.id === id)
        return { person, unit: { unitId: unit.unitId, unitLabel: unit.unitLabel }, placed: true };
  return undefined;
}
/**
 * Whether someone on the reader's list reports to the reader (D147): everyone on it does, since the list is the people
 * whose employments name the reader as manager and leaves out anyone who also manages the reader (`above`), which only
 * a chain of managers that comes round can give. Asked all the same wherever a person is taken for a report, so that a
 * list built some other way cannot make a manager of somebody's own manager.
 */
export const reportsTo = (reach: Pick<Reach, 'above'>, person: { id: string }) => !reach.above.includes(person.id);
/**
 * The units of the reader's list, each with only the people on it who report to the reader (`reportsTo`): exactly the
 * `managed` relation (D147, D117). For a domain of Clew's own that works with a manager's reports through a port of its
 * own (the competence module's `Staff`), bound in composition, since a module never imports another. A unit keeps its
 * place when nobody on it reports to the reader.
 */
export function reportsByUnit<P extends ReachPerson, U extends DirectoryUnit & { people: readonly P[] }>(
  reach: Pick<Reach, 'above'> & { managed: readonly U[] },
): Array<Omit<U, 'people'> & { people: P[] }> {
  return reach.managed.map(unit => ({ ...unit, people: unit.people.filter(p => reportsTo(reach, p)) }));
}
/** A source's key for a person that Clew can compare (`foldSourceKey`): one that fits on the wire, never a NUL. */
export const isSourceKey = (value: string) => fitsWire(value) && !value.includes('\u0000');
/**
 * A report of the reader's (`reportsTo`) by the source's key, their user name compared as Clew compares a source's key
 * (`foldSourceKey`), with the first unit they report on.
 */
export function reportOf(
  reach: Reach,
  key: string,
): { person: ReachPerson & { userName: string }; unit: DirectoryUnit } | undefined {
  const folded = foldSourceKey('person', key);
  for (const unit of reach.managed)
    for (const person of unit.people)
      if (askable(person) && foldSourceKey('person', person.userName) === folded && reportsTo(reach, person))
        return { person, unit: { unitId: unit.unitId, unitLabel: unit.unitLabel } };
  return undefined;
}
/** Whether the person behind Clew's key (their id) is a report of the reader's (`reportsTo`) who can be asked about. */
export const isReport = (reach: Reach, id: string) =>
  reach.managed.some(unit => unit.people.some(p => p.id === id && askable(p) && reportsTo(reach, p)));
/**
 * A report of the reader's named by Clew's own id (D117), for a core capability of Clew's own domains that takes a
 * person by id: one without a user name, whom nothing else names, as the talks domain names them, and one with a user
 * name that can be asked about, whom Clew's own records name by id (D122: a card's action, written by the core).
 */
export function reportById(reach: Reach, id: string): ReachPerson | undefined {
  for (const unit of reach.managed)
    for (const person of unit.people)
      if (
        person.id === id &&
        person.enabled &&
        (person.userName === null || askable(person)) &&
        reportsTo(reach, person)
      )
        return person;
  return undefined;
}
/** A unit the reader manages or belongs to, by its id. */
export const memberUnit = (reach: Reach, key: string) => readerUnits(reach).find(u => u.unitId === key);
/** A unit below the reader whose manager reports to them (D117), by its id. */
export const belowUnit = (reach: Reach, key: string) => unitsBelow(reach).find(u => u.unitId === key);
/**
 * How the reader stands to a unit (D117, both records): `manages` it, is placed on it otherwise (`member`), leads a unit
 * whose manager reports to them (`below`, `belowUnit`), or undefined. The one rule: the opened unit and the registry's
 * check of every call both ask it.
 */
export function unitRelation(reach: Reach, key: string): UnitRelation | undefined {
  if (!memberUnit(reach, key)) return belowUnit(reach, key) ? 'below' : undefined;
  return manages(reach, key) ? 'manages' : 'member';
}
/** The managed and followed units the assistant may name on an open page (D136). */
export function assistantUnits(reach: Reach): { id: string; name: string }[] {
  return followedUnits(reach)
    .filter(unit => unitRelation(reach, unit.unitId) !== 'member')
    .map(unit => ({ id: unit.unitId, name: unit.unitLabel }));
}

/**
 * How the reader stands to a person of the directory (D97 item 8, D117), by Clew's key, the person's id (D122): the
 * reader themself (`self`); a direct report on D99's line (`managed`, `reportsTo`); anyone else (`colleague`), a
 * co-manager of the reader's unit and their own manager included. The one rule: the opened entity and the registry's
 * check of every call both ask it.
 *
 * `registrar` (D121 item 1) stands in for `colleague`, and only where the caller says so: the reader holds the grant and
 * the read asked about admits it (`registrarFor`). `self` and `managed` come first, so a manager who is a registrar too
 * is never demoted, and a read that does not admit it sees a registrar as the colleague they are, nothing more.
 */
export function personRelation(reader: { id: string }, reach: Reach, person: { id: string }): ProtocolPersonRelation;
export function personRelation(
  reader: { id: string },
  reach: Reach,
  person: { id: string },
  registrar: boolean,
): PersonRelation;
export function personRelation(
  reader: { id: string },
  reach: Reach,
  person: { id: string },
  registrar = false,
): PersonRelation {
  if (person.id === reader.id) return 'self';
  return isReport(reach, person.id) ? 'managed' : registrar ? 'registrar' : 'colleague';
}
/**
 * Whether a reader stands as `registrar` (D121) to the people a read asks about: they hold the grant, from their current
 * access record, and the read admits the relation. Anything else stands as it did before the relation existed.
 */
export const registrarFor = (reader: { relationGrants?: readonly string[] }, admits: readonly string[]) =>
  !!reader.relationGrants?.includes('registrar') && admits.includes('registrar');

/** Keys in calls of at most `size` (never more than `ENTITY_KEYS_MAX`), in order. */
export function chunk(keys: string[], size: number): string[][] {
  const step = Math.max(1, Math.min(ENTITY_KEYS_MAX, Math.floor(size)));
  const out: string[][] = [];
  for (let i = 0; i < keys.length; i += step) out.push(keys.slice(i, i + step));
  return out;
}

/** A source's answer as Clew keeps it: rows about asked keys only, each once, and the two optional lines. */
export interface Checked {
  rows: Record<string, unknown>[];
  heading?: string;
  note?: string;
}
/** The row properties a table or list draws or opens with: nothing else reaches the browser. */
function drawn(view: View): Set<string> {
  const keys = new Set(['key']);
  if (view.kind !== 'table' && view.kind !== 'list') return keys;
  keys.add(view.title);
  for (const f of view.fields) keys.add(f.key);
  if (view.ref) keys.add(view.ref);
  // The entity a row names (D97 item 6): the web links the row's title with it.
  if (view.subject) keys.add(view.subject.key);
  for (const from of Object.values(view.open?.params ?? {})) keys.add(from);
  return keys;
}
/**
 * What is kept of one answer to `{ keys: asked }` (D97 item 7): a row whose `key` was not asked is dropped (a person's
 * key compared without regard to case, and the row answers with the spelling Clew asked with), a second row for a key
 * is dropped, a row keeps only what its view draws, and `heading` and `note` pass when they are strings. Undefined when
 * the answer does not hold rows where the view says: a broken source, never an empty one.
 */
export function checkRows(
  kind: EntityKind,
  asked: readonly string[],
  view: View,
  output: unknown,
): Checked | undefined {
  const rows = viewRows(view, output);
  if (!rows) return undefined;
  const spelling = new Map(asked.map(k => [foldSourceKey(kind, k), k]));
  const keep = drawn(view);
  const seen = new Set<string>();
  const kept: Record<string, unknown>[] = [];
  for (const row of rows) {
    if (typeof row.key !== 'string') continue;
    const folded = foldSourceKey(kind, row.key);
    const key = spelling.get(folded);
    if (key === undefined || seen.has(folded)) continue;
    seen.add(folded);
    kept.push({ ...Object.fromEntries(Object.entries(row).filter(([k]) => keep.has(k))), key });
  }
  const out = output as Record<string, unknown>;
  return {
    rows: kept,
    ...(typeof out.heading === 'string' ? { heading: out.heading } : {}),
    ...(typeof out.note === 'string' ? { note: out.note } : {}),
  };
}
/** The answers of one source's calls as one: rows in call order, the first heading and note any call gave. */
export function combine(answers: Checked[]): Checked {
  const heading = answers.find(a => a.heading !== undefined)?.heading;
  const note = answers.find(a => a.note !== undefined)?.note;
  return {
    rows: answers.flatMap(a => a.rows),
    ...(heading !== undefined ? { heading } : {}),
    ...(note !== undefined ? { note } : {}),
  };
}

/** Clew's own domain (D97): a source of a core connector is captioned "Clew" where a section or a lens names it. */
const ownOf = (from: { core?: true }) => (from.core ? { own: true as const } : {});
export const sourceOf = (read: AboutRead): EntitySource => ({
  capability: read.name,
  connector: read.connectorId,
  source: read.source,
  title: read.title,
  view: read.view,
  ...(read.page ? { page: read.page } : {}),
  ...(read.overviews?.length ? { overviews: read.overviews } : {}),
  ...ownOf(read),
});
export const actionOf = (action: AboutAction): EntityAction => ({
  capability: action.name,
  connector: action.connectorId,
  source: action.source,
  title: action.title,
  kind: action.kind,
  param: action.param,
  path: action.path,
  ...ownOf(action),
});
const plain = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
const ordered = (reads: AboutRead[]) =>
  [...reads].sort((a, b) => plain(a.connectorId, b.connectorId) || plain(a.name, b.name));
/**
 * Sources as a person meets them (D97, artboards A2 and C): Clew's own domain first, then the others by the name of
 * their source in Swedish order, and by title and name within one source.
 */
export const bySource = (reads: AboutRead[]): AboutRead[] =>
  [...reads].sort(
    (a, b) =>
      (a.core ? 0 : 1) - (b.core ? 0 : 1) ||
      a.source.localeCompare(b.source, 'sv') ||
      a.title.localeCompare(b.title, 'sv') ||
      plain(a.name, b.name),
  );
/** The lenses an administrator offers (D97 item 3), in the order of `bySource`, as the Visa menu lists them. */
export const lensesOf = (reads: AboutRead[]): EntitySource[] => bySource(reads.filter(r => r.lens)).map(sourceOf);
/** The sections of an opened entity (D97 item 5), in the order of `bySource`. */
export const sectionsOf = (reads: AboutRead[]): EntitySource[] => bySource(reads).map(sourceOf);
/** The columns on "Alla" (D97 item 4), connector by connector and by name within one, at most `ENTITY_COLUMNS_MAX`. */
export function columnsOf(reads: AboutRead[]): EntityColumn[] {
  return ordered(reads)
    .flatMap(r => {
      const field =
        r.column !== undefined && (r.view.kind === 'table' || r.view.kind === 'list')
          ? r.view.fields.find(f => f.key === r.column)
          : undefined;
      return field ? [{ capability: r.name, source: r.source, title: r.title, field, ...ownOf(r) }] : [];
    })
    .slice(0, ENTITY_COLUMNS_MAX);
}
/**
 * "Just nu" (D97 item 5): per entity of the list, in its order and by Clew's key, how many of the reader's cards name it
 * that wait for the reader's decision and how many are Clew's proposals, with the card when there is exactly one of
 * those. A card only for information counts for neither, and an entity that no such card names is absent.
 */
export function attentionOf(keys: readonly string[], cards: readonly NamedCard[]): EntityAttention[] {
  const counted = new Map<string, { act: number; proposals: number; threads: string[] }>();
  for (const card of cards) {
    if (card.kind === 'fyi') continue;
    for (const { key } of card.subjects) {
      const c = counted.get(key) ?? { act: 0, proposals: 0, threads: [] };
      if (card.kind === 'act') c.act++;
      else c.proposals++;
      if (!c.threads.includes(card.threadId)) c.threads.push(card.threadId);
      counted.set(key, c);
    }
  }
  return keys.flatMap(key => {
    const c = counted.get(key);
    if (!c) return [];
    return [{ key, act: c.act, proposals: c.proposals, ...(c.threads.length === 1 ? { threadId: c.threads[0] } : {}) }];
  });
}
/** A read the list may call over every entity: one an administrator placed as a lens or a column. Nobody's choice, no call. */
export const placed = (reads: AboutRead[], capability: string) =>
  reads.find(r => r.name === capability && (r.lens || columnsOf(reads).some(c => c.capability === capability)));
