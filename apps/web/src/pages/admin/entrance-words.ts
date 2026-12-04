import type { ConnectorAudience } from '@clew/contracts';
import type {
  EntranceAdminRow,
  EntranceItem,
  EntranceItemCheck,
  EntranceItemKind,
  EntranceItemState,
  EntranceNames,
  EntranceOffered,
  EntranceView,
} from '@clew/contracts/entrances';
import { roleLabel } from './labels';

/**
 * The words Administration › Ingångar says (D165): what a kind of item is called, how much an entrance holds, whom an
 * audience names, how many readers a thing is offered to, and an entrance's state. Pure, so a unit test reads it.
 */

/**
 * What an item's state is called where the editor sets it (D167 item 7): "Inget" for none, then the words the card
 * itself says on its badge.
 */
export const STATE_CHOICES: ReadonlyArray<{ value: EntranceItemState | 'none'; label: string }> = [
  { value: 'none', label: 'Inget' },
  { value: 'new', label: 'Ny' },
  { value: 'coming', label: 'Kommer snart' },
];
/** The word a state is said with in the editor's list, as on the reader's card. */
export const STATE_WORD: Record<EntranceItemState, string> = { new: 'Ny', coming: 'Kommer snart' };
/** What the editor's field for the owner says under its label. */
export const OWNER_HELP =
  'Den som svarar för tjänsten, till exempel HR-avdelningen. Visas som ”Ägs av …” på kortet. Kan lämnas tom.';
/** What the editor's choice of state says under its label. */
export const STATE_HELP = 'Visas på kortet. Ett kort som kommer snart visas utan länk och leder ingenstans än.';

/**
 * A kind of item, as the reader's page and board 15 say it over an item's name and the offers' column "Sort" says it:
 * a view of a connected system, an action and a tool of the tools profile (D166) are all a tool there ("Verktyg"), so
 * "Vy" is only ever the entrance's own view.
 */
export const KIND_WORD: Record<EntranceItemKind, string> = {
  view: 'Verktyg',
  figure: 'Siffra',
  assistant: 'Assistent',
  action: 'Verktyg',
  link: 'Länk',
  page: 'Sida',
  tool: 'Verktyg',
};
/** The kinds as the offers' filter "Sort" chooses among them: a tool is a view, an action or a tool (D166). */
export const SORTS = [
  { value: 'tool', label: 'Verktyg', kinds: ['view', 'action', 'tool'] },
  { value: 'figure', label: 'Siffra', kinds: ['figure'] },
  { value: 'assistant', label: 'Assistent', kinds: ['assistant'] },
] as const satisfies ReadonlyArray<{ value: string; label: string; kinds: readonly EntranceItemKind[] }>;
const COUNTED: ReadonlyArray<{ kinds: readonly EntranceItemKind[]; words: readonly [one: string, many: string] }> = [
  // A guidance page's card first, as board 14 says what an entrance holds: "24 sidor, 4 verktyg".
  { kinds: ['page'], words: ['sida', 'sidor'] },
  { kinds: ['view', 'action', 'tool'], words: ['verktyg', 'verktyg'] },
  { kinds: ['figure'], words: ['siffra', 'siffror'] },
  { kinds: ['assistant'], words: ['assistent', 'assistenter'] },
  { kinds: ['link'], words: ['länk', 'länkar'] },
];
const number = (n: number) => n.toLocaleString('sv-SE');
const counted = (n: number, [one, many]: readonly [string, string]) => `${number(n)} ${n === 1 ? one : many}`;
/**
 * What a draft holds, kind by kind as the kinds are said: "2 sidor, 2 verktyg, 3 siffror, 1 länk"; "Inget ännu" for
 * none. A page is counted by its cards in the views, as every kind is.
 */
export function countsWords(counts: Record<EntranceItemKind, number>): string {
  const parts = COUNTED.map(({ kinds, words }) => [kinds.reduce((n, kind) => n + counts[kind], 0), words] as const)
    .filter(([n]) => n > 0)
    .map(([n, words]) => counted(n, words));
  return parts.length ? parts.join(', ') : 'Inget ännu';
}
/** What a view holds: "3 avsnitt, 12 kort", as board 16 says it. */
export function viewHoldsWords(view: EntranceView): string {
  const items = view.sections.reduce((n, section) => n + section.items.length, 0);
  return `${counted(view.sections.length, ['avsnitt', 'avsnitt'])}, ${counted(items, ['kort', 'kort'])}`;
}

/**
 * Whether the answer named anything at all. After a change that was saved but whose names could not be read the server
 * answers with none, and an id without a name then says nothing of whether the directory still has it.
 */
const named = (names: EntranceNames) => Object.keys(names.units).length + Object.keys(names.groups).length > 0;
/**
 * A unit's or a group's name as the answer names it; where the answer names others but not this one, what it is when
 * the directory no longer has it; and where the answer named nothing, the unit or group by its id.
 */
const unitName = (names: EntranceNames, id: string) =>
  names.units[id] ?? (named(names) ? 'En enhet som inte finns längre' : `Enhet ${id}`);
const groupName = (names: EntranceNames, id: string) =>
  names.groups[id] ?? (named(names) ? 'En grupp som inte finns längre' : `Grupp ${id}`);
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
 * What the column says where the server leaves the count out: the entrance's audience is too small for a count to be
 * said without telling what one or two people may use (the server's floor, D165 item 7).
 */
export const TOO_FEW = 'För få läsare för att räknas';
/**
 * How many of the entrance's readers Clew would offer a thing (D165 item 7, the column "Erbjuds ingångens läsare"):
 * "312 av 340", "Alla 212" when it is every one of them, and for what only its source can answer, "Avgörs i Eneo"
 * with the source's own name. Where the server leaves the count out, that the audience is too few to count (`TOO_FEW`).
 */
export function offeredWords(offered: EntranceOffered | undefined, source: string): string {
  if (offered === undefined) return TOO_FEW;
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

/**
 * What an item points at, said where the source does not name it: the capability, the area, the assistant, the tool or
 * the address.
 */
export function referenceText(item: EntranceItem): string {
  switch (item.kind) {
    case 'view':
    case 'action':
      return item.capability;
    case 'figure':
      return `${item.connector}/${item.area}`;
    case 'assistant':
    case 'tool':
      return item.id;
    case 'link':
      return item.address;
    case 'page':
      return item.page;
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
