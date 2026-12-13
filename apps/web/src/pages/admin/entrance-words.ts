import type { ConnectorAudience } from '@clew/contracts';
import type {
  EntranceAdminRow,
  EntranceDocument,
  EntranceItem,
  EntranceItemCheck,
  EntranceItemKind,
  EntranceNames,
  EntranceOffered,
  EntranceSection,
  EntranceView,
} from '@clew/contracts/entrances';
import { roleLabel } from './labels';

/**
 * The words Administration › Ingångar says (D178): what a kind of item is called, how much an entrance holds, whom an
 * audience names, how many readers a thing is offered to, and an entrance's state. Pure, so a unit test reads it.
 */

/**
 * A kind of item, as the reader's page says it over an item's name (`kindLine`) and the offers' column "Sort" says it.
 * Only a tool of the tools profile (D179) is "Verktyg" (product owner, 2026-12-13); a view of a connected system is
 * "Vy" and an action "Åtgärd", the words the assistant has for them. What an entrance holds is still counted with the
 * three together as "verktyg" (`countsWords`, board 14), as the header's menu and "Mina verktyg" use the word.
 */
export const KIND_WORD: Record<EntranceItemKind, string> = {
  view: 'Vy',
  figure: 'Siffra',
  assistant: 'Assistent',
  action: 'Åtgärd',
  link: 'Länk',
  page: 'Sida',
  tool: 'Verktyg',
};
/** The kinds as the offers' filter "Sort" chooses among them, by the word each has in the column. */
export const SORTS = [
  { value: 'view', label: 'Vy', kinds: ['view'] },
  { value: 'action', label: 'Åtgärd', kinds: ['action'] },
  { value: 'tool', label: 'Verktyg', kinds: ['tool'] },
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
/**
 * Who reads an entrance, for the list's column "Läsare" (board 9): everyone signed in, the roles, units and groups by
 * name, or, for a selection with none in it, that nobody is chosen yet, as the audience editor says it.
 */
export function readersWords(audience: ConnectorAudience, names: EntranceNames): string {
  if (audience.mode === 'all') return 'Alla som är inloggade';
  const parts = audienceParts(audience, names);
  return parts.length ? parts.map(p => p.name).join(', ') : 'Ingen är vald';
}

/**
 * What the column says where the server leaves the count out: the entrance's audience is too small for a count to be
 * said without telling what one or two people may use (the server's floor, D178 item 7).
 */
export const TOO_FEW = 'För få läsare för att räknas';
/**
 * How many of the entrance's readers Clew would offer a thing (D178 item 7, the column "Erbjuds ingångens läsare"):
 * "312 av 340", "Alla 212" when it is every one of them, and for what only its source can answer, "Avgörs i Eneo"
 * with the source's own name. Where the server leaves the count out, that the audience is too few to count (`TOO_FEW`).
 */
export function offeredWords(offered: EntranceOffered | undefined, source: string): string {
  if (offered === undefined) return TOO_FEW;
  if (offered === 'source-decides') return `Avgörs i ${source}`;
  if (offered.of > 0 && offered.count === offered.of) return `Alla ${number(offered.of)}`;
  return `${number(offered.count)} av ${number(offered.of)}`;
}

/**
 * "Erbjuds …" on an offer's row in the workspace's panel (board 5), after its kind and system: "Erbjuds alla 212",
 * "Erbjuds 198 av 212", what only its source can say ("Avgörs i Eneo"), or that the audience is too few to count.
 */
export function offerLine(offered: EntranceOffered | undefined, source: string): string {
  if (offered === undefined || offered === 'source-decides') return offeredWords(offered, source);
  return `Erbjuds ${offeredWords(offered, source).toLocaleLowerCase('sv')}`;
}
/**
 * The thing a card leads to, as the words about whom it is offered to name it (board 3: "… får också använda
 * verktyget"): what it is, and what a reader does with it. A view, an action and a tool of a connected system are all a
 * tool, as the kind's line says.
 */
const TOOL = { the: 'Verktyget', gone: 'avstängt eller borttaget', verb: 'använda', does: 'använda verktyget' };
const THING: Record<
  'view' | 'action' | 'tool' | 'figure' | 'assistant',
  { the: string; gone: string; verb: string; does: string }
> = {
  view: TOOL,
  action: TOOL,
  tool: TOOL,
  figure: { the: 'Siffran', gone: 'avstängd eller borttagen', verb: 'se', does: 'se siffran' },
  assistant: { the: 'Assistenten', gone: 'avstängd eller borttagen', verb: 'fråga', does: 'fråga assistenten' },
};
/**
 * That a card's system did not answer when it was asked for the editor ("Eneo svarar inte"): what its mark and
 * Egenskaper say in place of "Visas inte för dig", which would claim the editor may not use it.
 */
export const silentWords = (source: string) => `${source} svarar inte`;
/**
 * What a card is called while its system does not answer, so nothing has named it: its kind and the system, "Verktyg
 * från Eneo". Undefined where the check names it or says nothing of a silent system.
 */
export const silentName = (kind: EntranceItemKind, check: EntranceItemCheck | undefined): string | undefined =>
  check?.silent && check.source && !check.name ? `${KIND_WORD[kind]} från ${check.source}` : undefined;
/**
 * What the editor is told of a card in Egenskaper (board 3): that its system did not answer, to how many of the
 * entrance's readers Clew would offer it and what that means, that only its source can say, that it is offered to
 * nobody, or that it does not resolve for the editor, each said of the kind of thing it is. `offered` is the offers' answer for the card's reference, where the
 * editor is offered the thing.
 */
export function reachWords(
  item: EntranceItem,
  check: EntranceItemCheck | undefined,
  offered: EntranceOffered | undefined | null,
  source: string,
): { title: string; about: string; tone: 'neutral' | 'warning' } | null {
  if (item.kind === 'link' || item.kind === 'page') return null;
  const thing = THING[item.kind];
  if (check?.silent && check.source)
    return {
      title: silentWords(check.source),
      about: `Clew fick inget svar från ${check.source} just nu. Därför går det inte att se vad ${thing.the.toLocaleLowerCase('sv')} heter eller om du får ${thing.does}. Kortet står kvar i ingången.`,
      tone: 'warning',
    };
  if (check?.resolves === false)
    return {
      title: 'Visas inte för dig',
      about: `${thing.the} kan vara ${thing.gone} i sitt system, eller något du själv inte får ${thing.verb}. Den som får ${thing.does} ser kortet fortfarande, och den som inte får det ser det aldrig.`,
      tone: 'warning',
    };
  if (check?.nobody)
    return {
      title: 'Erbjuds ingen läsare',
      about: `Ingen som får läsa ingången får ${thing.does} just nu, så kortet visas inte för någon av dem.`,
      tone: 'warning',
    };
  if (offered === 'source-decides')
    return {
      title: `Avgörs i ${source}`,
      about: `${source} avgör för varje läsare om kortet visas.`,
      tone: 'neutral',
    };
  if (offered === undefined) return { title: TOO_FEW, about: 'Antalet sägs inte för så få läsare.', tone: 'neutral' };
  if (offered === null) return null;
  const all = offered.count === offered.of;
  return {
    title: `Erbjuds ${number(offered.count)} av ${number(offered.of)} läsare`,
    about: all
      ? `Alla som får läsa ingången får också ${thing.does}.`
      : `Bara de som får ${thing.does} i sitt system ser kortet.`,
    tone: 'neutral',
  };
}
/**
 * What a card on the workspace's canvas is marked with, under it (board 2): that its system did not answer, that it
 * does not resolve for the editor, that it is offered to nobody, or to how few of the entrance's readers; nothing where
 * every reader is offered it or its source decides.
 */
export function cardMark(
  item: EntranceItem,
  check: EntranceItemCheck | undefined,
  offered: EntranceOffered | undefined | null,
): string | null {
  if (item.kind === 'link' || item.kind === 'page') return null;
  if (check?.silent && check.source) return silentWords(check.source);
  if (check?.resolves === false) return 'Visas inte för dig';
  if (check?.nobody) return 'Erbjuds ingen läsare';
  if (offered && offered !== 'source-decides' && offered.count < offered.of)
    return `Erbjuds ${number(offered.count)} av ${number(offered.of)} läsare`;
  return null;
}
/** Where a card stands, as Egenskaper says it: "Kort 1 av 6 i Verktyg". */
export const cardPlaceWords = (index: number, total: number, heading: string) =>
  `Kort ${number(index + 1)} av ${number(total)} i ${heading}`;
/** What a section holds, as its row in the panel says it (board 2): "4 siffror", "6 kort", "2 siffror, 3 kort". */
export function sectionHoldsWords(section: Pick<EntranceSection, 'items'>): string {
  const figures = section.items.filter(i => i.kind === 'figure').length;
  const cards = section.items.length - figures;
  const parts = [
    ...(figures ? [counted(figures, ['siffra', 'siffror'])] : []),
    ...(cards ? [counted(cards, ['kort', 'kort'])] : []),
  ];
  return parts.length ? parts.join(', ') : 'Inget ännu';
}
const day = new Intl.DateTimeFormat('sv-SE', { day: 'numeric', month: 'short', year: 'numeric' });
/**
 * The line under the workspace's title (boards 2 and 8): that the entrance is being edited and when readers last got it,
 * or that it is not published yet, and with one view, which.
 */
export function workspaceMeta(
  row: Pick<EntranceAdminRow, 'publishedAt'>,
  document: Pick<EntranceDocument, 'views'>,
  names: EntranceNames,
): string {
  if (row.publishedAt)
    return `Du redigerar ingången. Läsarna ser det som publicerades ${day.format(new Date(row.publishedAt))}.`;
  const [only, ...more] = document.views;
  if (!only) return 'Ingången är inte publicerad ännu.';
  if (more.length) return `Ingången är inte publicerad ännu. Den har ${number(document.views.length)} vyer.`;
  return `Ingången är inte publicerad ännu. Den har vyn ${only.name}, som visas först för ${audienceWords(only.opensFirstFor, names)}.`;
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

/** A list's facts line: "3 ingångar, 2 publicerade". */
export function entrancesMeta(rows: readonly Pick<EntranceAdminRow, 'published'>[]): string {
  const published = rows.filter(r => r.published).length;
  return `${counted(rows.length, ['ingång', 'ingångar'])}, ${number(published)} ${published === 1 ? 'publicerad' : 'publicerade'}`;
}
