import type { ConnectorAudience } from '@clew/contracts';
import type {
  EntranceAdminRow,
  EntranceItem,
  EntranceItemCheck,
  EntranceItemKind,
  EntranceNames,
  EntranceOffered,
  EntranceView,
} from '@clew/contracts/entrances';
import { roleLabel } from './labels';

/**
 * The words Administration › Ingångar says (D165): what a kind of item is called, how much an entrance holds, whom an
 * audience names, how many readers a thing is offered to, and an entrance's state. Pure, so a unit test reads it.
 */

/** A kind of item, as an item's line over its name and the offers' column "Sort" say it. */
export const KIND_WORD: Record<EntranceItemKind, string> = {
  view: 'Vy',
  figure: 'Siffra',
  assistant: 'Assistent',
  action: 'Åtgärd',
  link: 'Länk',
};
const KIND_COUNT: Record<EntranceItemKind, [one: string, many: string]> = {
  view: ['vy', 'vyer'],
  figure: ['siffra', 'siffror'],
  assistant: ['assistent', 'assistenter'],
  action: ['åtgärd', 'åtgärder'],
  link: ['länk', 'länkar'],
};
const number = (n: number) => n.toLocaleString('sv-SE');
const counted = (n: number, [one, many]: readonly [string, string]) => `${number(n)} ${n === 1 ? one : many}`;
/** What a draft holds, kind by kind: "2 vyer, 3 siffror, 1 länk"; "Inget ännu" for none. */
export function countsWords(counts: Record<EntranceItemKind, number>): string {
  const parts = (Object.keys(KIND_COUNT) as EntranceItemKind[])
    .filter(kind => counts[kind] > 0)
    .map(kind => counted(counts[kind], KIND_COUNT[kind]));
  return parts.length ? parts.join(', ') : 'Inget ännu';
}
/** What a view holds: "3 avsnitt, 12 kort", as board 16 says it. */
export function viewHoldsWords(view: EntranceView): string {
  const items = view.sections.reduce((n, section) => n + section.items.length, 0);
  return `${counted(view.sections.length, ['avsnitt', 'avsnitt'])}, ${counted(items, ['kort', 'kort'])}`;
}

/** A unit's or a group's name as the answer names it, or what it is when the directory no longer has it. */
const unitName = (names: EntranceNames, id: string) => names.units[id] ?? 'En enhet som inte finns längre';
const groupName = (names: EntranceNames, id: string) => names.groups[id] ?? 'En grupp som inte finns längre';
/** One named part of an audience: what it is and its name, for a list of editors. */
export interface AudiencePart {
  kind: 'role' | 'unit' | 'group';
  id: string;
  name: string;
}
/** The roles, units and groups an audience names, each with its name, in that order. Empty for everyone or nobody. */
export function audienceParts(audience: ConnectorAudience, names: EntranceNames): AudiencePart[] {
  if (audience.mode === 'all') return [];
  return [
    ...(audience.roles ?? []).map(id => ({ kind: 'role' as const, id, name: roleLabel[id] })),
    ...(audience.units ?? []).map(id => ({ kind: 'unit' as const, id, name: unitName(names, id) })),
    ...(audience.groups ?? []).map(id => ({ kind: 'group' as const, id, name: groupName(names, id) })),
  ];
}
/** An audience with one named part taken out. */
export function withoutPart(audience: ConnectorAudience, part: Pick<AudiencePart, 'kind' | 'id'>): ConnectorAudience {
  if (audience.mode === 'all') return audience;
  return {
    mode: 'selected',
    roles: (audience.roles ?? []).filter(r => !(part.kind === 'role' && r === part.id)),
    units: (audience.units ?? []).filter(u => !(part.kind === 'unit' && u === part.id)),
    groups: (audience.groups ?? []).filter(g => !(part.kind === 'group' && g === part.id)),
  };
}
const list = new Intl.ListFormat('sv', { type: 'conjunction' });
/** Whom an audience names, by name: "alla", "Chefer och Kommunikatörer", "ingen". */
export function audienceWords(audience: ConnectorAudience, names: EntranceNames): string {
  if (audience.mode === 'all') return 'alla';
  const parts = audienceParts(audience, names);
  return parts.length ? list.format(parts.map(p => p.name)) : 'ingen';
}
/** Whom a view opens first for, as its row says it: "Visas först för alla." */
export const opensFirstWords = (view: Pick<EntranceView, 'opensFirstFor'>, names: EntranceNames) =>
  `Visas först för ${audienceWords(view.opensFirstFor, names)}.`;
/** Who keeps an entrance, for the list's column: by name, everyone, or only whoever holds the capability. */
export function editorsWords(editors: ConnectorAudience, names: EntranceNames): string {
  if (editors.mode === 'all') return 'Alla som är inloggade';
  const parts = audienceParts(editors, names);
  return parts.length ? parts.map(p => p.name).join(', ') : 'Bara administratörer';
}
/** What a named part of the editors is, as its row in Redaktörer says it. */
export const PART_WORD: Record<AudiencePart['kind'], string> = { role: 'Roll', unit: 'Enhet', group: 'Grupp' };

/**
 * How many of the entrance's readers Clew would offer a thing (D165 item 7, the column "Erbjuds ingångens läsare"):
 * "312 av 340", "Alla 212" when it is every one of them, and for what only its source can answer, "Avgörs i Eneo"
 * with the source's own name. Null where it is not counted, and the cell is then empty.
 */
export function offeredWords(offered: EntranceOffered | undefined, source: string): string | null {
  if (offered === undefined) return null;
  if (offered === 'source-decides') return `Avgörs i ${source}`;
  if (offered.of > 0 && offered.count === offered.of) return `Alla ${number(offered.of)}`;
  return `${number(offered.count)} av ${number(offered.of)}`;
}

/** An entrance's state, as its row and its page say it: whether it is published, and whether its draft has changed since. */
export function stateOf(row: Pick<EntranceAdminRow, 'published' | 'changed'>): {
  label: string;
  tone: 'success' | 'neutral' | 'warning';
} {
  if (!row.published) return { label: 'Utkast', tone: 'neutral' };
  return row.changed
    ? { label: 'Ändringar är inte publicerade', tone: 'warning' }
    : { label: 'Publicerad', tone: 'success' };
}

/** What an item points at, said where the source does not name it: the capability, the area, the assistant or the address. */
export function referenceText(item: EntranceItem): string {
  switch (item.kind) {
    case 'view':
    case 'action':
      return item.capability;
    case 'figure':
      return `${item.connector}/${item.area}`;
    case 'assistant':
      return item.id;
    case 'link':
      return item.address;
  }
}
/** An item's name: a link's own, else its source's, else what it points at. */
export function itemName(item: EntranceItem, check: EntranceItemCheck | undefined): string {
  if (item.kind === 'link') return item.name;
  return check?.name ?? referenceText(item);
}
/** The host a link leads to, for the line over its name ("Länk · intranat.kommunen.se"); the address itself if it has none. */
export function hostOf(address: string): string {
  try {
    return new URL(address).host || address;
  } catch {
    return address;
  }
}
/** The line over an item's name: its kind and where it is from. */
export function itemKindLine(item: EntranceItem, check: EntranceItemCheck | undefined): string {
  const from = item.kind === 'link' ? hostOf(item.address) : check?.source;
  return from ? `${KIND_WORD[item.kind]} · ${from}` : KIND_WORD[item.kind];
}
/** A list's facts line: "3 ingångar, 2 publicerade". */
export function entrancesMeta(rows: readonly Pick<EntranceAdminRow, 'published'>[]): string {
  const published = rows.filter(r => r.published).length;
  return `${counted(rows.length, ['ingång', 'ingångar'])}, ${number(published)} ${published === 1 ? 'publicerad' : 'publicerade'}`;
}
