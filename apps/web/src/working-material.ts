import {
  daysUntil,
  stockholmDate,
  type ConversationMaterial,
  type MaterialItem,
  type MaterialOffer,
  type MaterialRef,
  type MaterialStep,
  type ThreadMessage,
} from '@clew/contracts';
import { WORKBENCH_ITEMS_MAX } from '@clew/contracts/workbench';
import { dayLabel, localClock, timeLabel, today } from '@clew/calendar/dates';
import { ApiError } from './api-error';
import { DOT } from './dot';

/**
 * A conversation's working material in words (D176 item 5): what the box's drawer says of each item, when the material
 * goes by itself, what is no longer there, what the transcript says under an answer that kept a table, the steps of a
 * turn that used the material, and a chart whose table is gone. Pure, so the drawer, the transcript and the tests say it
 * alike.
 */
const number = (n: number) => n.toLocaleString('sv-SE');
const rowCount = (rows: number) => `${number(rows)} ${rows === 1 ? 'rad' : 'rader'}`;

/**
 * How many rows an item has, as the drawer's row says it: "1 840 rader". A workbook of several sheets says how many it
 * has, and that the rows are its first sheet's, as the workbench counts them.
 */
export function rowsWords(item: Pick<MaterialItem, 'rows' | 'sheets'>): string {
  const sheets = item.sheets?.length ?? 0;
  return sheets > 1 ? `${sheets} blad${DOT}${rowCount(item.rows)} i det första` : rowCount(item.rows);
}
/** The line under an item's name: its rows, and for a table the assistant kept that it did (its name says which read). */
export const itemWords = (item: Pick<MaterialItem, 'kind' | 'rows' | 'sheets'>): string =>
  item.kind === 'table' ? `Sparad av assistenten${DOT}${rowsWords(item)}` : rowsWords(item);

/** An instant as the line under the list says it, in Swedish time: "i kväll kl. 22:15", "i morgon kl. 09:30". */
function whenWords(instant: string, now: string): string {
  const date = stockholmDate(instant);
  const days = daysUntil(date, now);
  const evening = Number(localClock(instant).slice(11, 13)) >= 18;
  const day = days <= 0 ? (evening ? 'i kväll' : 'i dag') : days === 1 ? 'i morgon' : dayLabel(date);
  return `${day} kl. ${timeLabel(instant)}`;
}
/**
 * When the working material goes by itself, from its items' `expires`: one line under the list. Items handed in at
 * different times go at different times, and then the line says when the first goes. Nothing when nothing is listed.
 */
export function expiryWords(expires: readonly string[], now = today()): string | null {
  if (!expires.length) return null;
  const first = expires.reduce((a, b) => (Date.parse(b) < Date.parse(a) ? b : a));
  const same = expires.every(e => localClock(e) === localClock(first));
  return same
    ? `Tas bort automatiskt ${whenWords(first, now)}`
    : `Det första tas bort automatiskt ${whenWords(first, now)}`;
}

/** An item the conversation's messages refer to that is gone (expired or removed), said once in plain words. */
export const goneWords = (item: Pick<MaterialRef, 'kind' | 'name'>): string =>
  item.kind === 'file'
    ? `${item.name} finns inte kvar. Lägg till filen igen om du vill fortsätta räkna på den.`
    : `${item.name} finns inte kvar. Fråga igen så hämtas den på nytt.`;

/** Under an answer that kept a table from a read too long for the model: what it kept, as facts. */
export const keptWords = (item: Pick<MaterialRef, 'name' | 'rows'>): string =>
  item.rows === undefined
    ? `Sparat som arbetsmaterial: ${item.name}`
    : `Sparat som arbetsmaterial: ${item.name}, ${rowCount(item.rows)}`;

const size = (bytes: number) =>
  bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toLocaleString('sv-SE', { maximumFractionDigits: 1 })} MB`
    : `${Math.max(1, Math.round(bytes / 1024)).toLocaleString('sv-SE')} kB`;
/** What the file field tells a screen reader it takes, from the offer: "En tabell som .csv, .tsv eller .xlsx, högst 20 MB." */
export const offerWords = (offer: MaterialOffer): string =>
  `En tabell som ${new Intl.ListFormat('sv-SE', { type: 'disjunction' }).format(offer.endings)}, högst ${size(offer.maxBytes)}.`;

/** A file larger than this installation takes (`offer.maxBytes`, which may be less than the workbench's own limit). */
export const tooLargeWords = (offer: MaterialOffer): string => `Filen är för stor. Högst ${size(offer.maxBytes)}.`;
/** Why no more can be handed in: the space holds as many items as it may. */
export const FULL = `Arbetsmaterialet rymmer högst ${WORKBENCH_ITEMS_MAX} filer och tabeller. Ta bort något för att lägga till en fil.`;
/** The working material could not be read: said where it is listed, and nothing else waits for it. */
export const UNREACHABLE = 'Arbetsmaterialet går inte att nå just nu.';

/**
 * The steps of a turn that used its working material (D176 item 5): looked at a table (`clew.inspect`), counted on
 * tables (`clew.query`), drew a chart (`clew.chart`) and kept a read too long for the model as a table (`clew.keep`).
 * The server streams each with its whole sentence as its title ("Tittar på budget.csv"), so the transcript draws it as
 * that title alone, never as a read ("Läser …").
 */
export const MATERIAL_STEPS: ReadonlySet<string> = new Set(['clew.inspect', 'clew.query', 'clew.chart', 'clew.keep']);

type Named = Pick<MaterialRef, 'name' | 'rows'>;
/**
 * What the conversation calls each item of its working material, by its ref: what its messages brought or kept
 * (`MessageMeta.material`), then what the conversation's material holds now and what it no longer has. The first
 * name found stands.
 */
export function materialNames(
  messages: readonly Pick<ThreadMessage, 'meta'>[],
  listed?: Pick<ConversationMaterial, 'items' | 'gone'> | null,
): (ref: string) => Named | undefined {
  const names = new Map<string, Named>();
  const add = (item: Pick<MaterialRef, 'ref' | 'name' | 'rows'>) => {
    if (!names.has(item.ref))
      names.set(item.ref, { name: item.name, ...(item.rows !== undefined ? { rows: item.rows } : {}) });
  };
  for (const m of messages) for (const item of m.meta?.material?.items ?? []) add(item);
  for (const item of listed?.items ?? []) add(item);
  for (const item of listed?.gone ?? []) add(item);
  return ref => names.get(ref);
}
/** A ref the conversation has no name for: the material as a whole. */
const UNNAMED = 'arbetsmaterialet';
/** The names of several items in a sentence, as the server says them while the turn runs: "a", "a och b", "a, b och c". */
const joined = (names: readonly string[]) =>
  names.length <= 1 ? (names[0] ?? UNNAMED) : `${names.slice(0, -1).join(', ')} och ${names.at(-1)}`;
/**
 * A step of the working material in an answer read again (`MessageMeta.materialSteps`), in the words the turn's step
 * ended with: past tense, or what could not be done. The answer keeps only the kind of step and the items' refs; each
 * ref is named by `nameOf`, and one it does not know is "arbetsmaterialet". A table kept is named with its system and
 * its rows, as the answer keeps it ("Fakturor · Ekonomisystemet").
 */
export function materialStepWords(step: MaterialStep, nameOf: (ref: string) => Named | undefined): string {
  const names = joined([...new Set(step.items.map(ref => nameOf(ref)?.name ?? UNNAMED))]);
  switch (step.kind) {
    case 'inspect':
      return step.failed ? `Kunde inte titta på ${names}` : `Tittade på ${names}`;
    case 'query':
      return step.failed ? `Kunde inte räkna på ${names}` : `Räknade på ${names}`;
    case 'chart':
      return step.failed ? 'Kunde inte rita diagrammet' : 'Ritade ett diagram';
    case 'keep': {
      const kept = step.items[0] === undefined ? undefined : nameOf(step.items[0]);
      const what = kept?.name ?? 'en tabell';
      if (step.failed) return `Kunde inte spara ${what} som arbetsmaterial`;
      return kept?.rows === undefined
        ? `Sparade ${what} som arbetsmaterial`
        : `Sparade ${what} som arbetsmaterial (${rowCount(kept.rows)})`;
    }
  }
}

/** The workbench's refusal of an item it no longer has (`not-found`), in its words, as `POST /api/cap` passes it on. */
const NOT_THERE = 'Arbetsmaterialet finns inte.';
/** In the place of an answer's chart whose table has expired or was taken away. */
export const CHART_GONE = 'Diagrammet går inte att rita igen: tabellen det räknades på finns inte kvar.';
/**
 * Whether an answer's chart (a view of the workbench's `bars` or `lines`, D176 item 5) could not be drawn again because
 * the table it was counted on is gone: its read was refused with the workbench's `not-found`, which the server passes
 * on as a refusal (400) in the workbench's words.
 */
export const chartTableGone = (capability: string, error: unknown): boolean =>
  /\.(bars|lines)$/.test(capability) &&
  error instanceof ApiError &&
  error.status === 400 &&
  error.message === NOT_THERE;
