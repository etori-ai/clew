import type { ConnectorAudience } from '@clew/contracts';
import { ENTRANCE_SLUGS_RESERVED, type EntranceAdminRow } from '@clew/contracts/entrances';
import { isSlug } from './entrance-draft';
import { countsWords } from './entrance-words';

/**
 * What Administration › Ingångar's list and the page an entrance is made on say and where they lead (D165; canvas
 * boards 7 and 9). Pure, so a unit test reads it.
 */

/** Where an entrance is made (board 7): a page of its own, before `/admin/entrances/<slug>` in the routes. */
export const NEW_ENTRANCE_PATH = '/admin/entrances/new';
/** The list's editors' dialog over it, by the entrance's address name (D83 rule 8: it writes nothing before Spara). */
export const EDITORS_PARAM = 'editors';
/** The list with the editors' dialog of one entrance over it. */
export const editorsHref = (slug: string) => `/admin/entrances?${EDITORS_PARAM}=${encodeURIComponent(slug)}`;

/** What an entrance holds, under its name in the list (board 9): its views and its items kind by kind, or "Inget ännu". */
export function holdsWords(row: Pick<EntranceAdminRow, 'views' | 'counts'>): string {
  const views = row.views.length;
  const items = countsWords(row.counts);
  const parts = [views ? `${views} ${views === 1 ? 'vy' : 'vyer'}` : null, items === 'Inget ännu' ? null : items];
  return parts.filter(Boolean).join(', ') || 'Inget ännu';
}

/** The fields of the page an entrance is made on that a refusal can stand at; anything else stands under its buttons. */
export type NewEntranceField = 'name' | 'slug' | 'audience' | 'editors' | 'file';
const SLUG_RULE = 'Små bokstäver a–z, siffror och bindestreck, och inget bindestreck först eller sist.';
/** Said of an address Clew's own pages stand at, in the server's words (`RESERVED_ADDRESS`). */
export const RESERVED = 'Den adressen används av Clew. Välj en annan adress för ingången.';
/**
 * Which field the server's refusal of a new entrance is about, by its words (its refusals carry no field): the
 * entrance's address, its name, who keeps it, who reads it, and with a file chosen anything else, which is about the
 * document taken in (a link in it that leads somewhere it may not is no refusal of the address). Null for what concerns
 * none of them.
 */
export function refusalField(message: string, withFile: boolean): NewEntranceField | null {
  if (/^(Adressen|Den adressen)\b/.test(message)) return 'slug';
  if (/ingången ett namn/i.test(message)) return 'name';
  if (/får ändra ingången|redaktör/i.test(message)) return 'editors';
  if (/får läsa ingången/i.test(message)) return 'audience';
  return withFile ? 'file' : null;
}
/** What the browser says of an address before it is sent: the contract's pattern, and none of Clew's own. */
export function slugProblem(slug: string): string | null {
  if (!isSlug(slug)) return SLUG_RULE;
  if (ENTRANCE_SLUGS_RESERVED.includes(slug)) return RESERVED;
  return null;
}

type Chosen = Extract<ConnectorAudience, { mode: 'selected' }>;
/** Nobody chosen: only those who hold `admin.entrances` change the entrance. */
export const NOBODY: Chosen = { mode: 'selected', roles: [], units: [], groups: [] };

/**
 * Editors are always chosen (the server refuses everyone, D165 item 6): an entrance kept by everyone from before is
 * offered as nobody chosen yet, and every list is present, so two audiences that name the same people compare equal.
 */
export function chosenEditors(editors: ConnectorAudience): Chosen {
  if (editors.mode === 'all') return { ...NOBODY };
  return { mode: 'selected', roles: editors.roles ?? [], units: editors.units ?? [], groups: editors.groups ?? [] };
}
const sorted = (list: readonly string[] | undefined) => [...(list ?? [])].sort().join('\n');
/** Whether two choices of editors name the same roles, units and groups, whatever order they were chosen in. */
export function sameEditors(a: ConnectorAudience, b: ConnectorAudience): boolean {
  const x = chosenEditors(a);
  const y = chosenEditors(b);
  return (
    sorted(x.roles) === sorted(y.roles) && sorted(x.units) === sorted(y.units) && sorted(x.groups) === sorted(y.groups)
  );
}
