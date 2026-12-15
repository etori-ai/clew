import type { PanelViewSpec, ViewField, ViewFormat } from '@clew/contracts';
import {
  TOOL_LIST_ENTRIES_MAX,
  TOOL_PROGRESS_LABEL_MAX,
  TOOL_PROGRESS_STEPS_MAX,
  TOOL_UNKEPT_ERASE_MS,
  toolValueProblems,
  type ToolAnswer,
  type ToolDeclaration,
  type ToolFailureCode,
  type ToolField,
  type ToolProgress,
  type ToolValue,
  type ToolValueRecord,
  type ToolValues,
} from '@clew/contracts/tools';
import { DOT } from './dot';

/**
 * What a tool's page reads and sends (D179), from the declaration alone: its address, the form's state before it is
 * values, the values a press sends, what is kept of a form when the tool has changed, and the words the page says about
 * a field's bounds, a run's failure, what the tool answers and what is saved of a run. Pure: no React, no request.
 */

/**
 * A tool's page (D43, D126 rule 1: a thing has one page and its name leads there): `/tools/<connector>/<ref>`, beside a
 * view's page at `/tools/<capability>`. A capability's name always has a dot and never a slash, so the two addresses
 * never meet; the connector and the tool's `ref` are the API's own (`/api/tools/:connector/:tool`).
 */
export const toolPagePath = (connector: string, ref: string) =>
  `/tools/${encodeURIComponent(connector)}/${encodeURIComponent(ref)}`;

/**
 * One field as the form holds it before it is a value: the text typed (a line, a paragraph, a date, a choice's value),
 * the number committed or none, the options chosen, or a list's entries, one empty entry to type in included.
 */
export type ToolDraft = string | number | null | readonly string[];
export type ToolDrafts = Readonly<Record<string, ToolDraft>>;

/**
 * A field as the form starts: empty, and a list with one empty entry to type in. A declaration fills in nothing (D179
 * item 3); what the assistant filled in for a prepared start is `toolDrafts` (D176 item 3).
 */
export function emptyDraft(field: ToolField): ToolDraft {
  switch (field.kind) {
    case 'number':
      return null;
    case 'choices':
      return [];
    case 'list':
      return [''];
    default:
      return '';
  }
}
export const emptyDrafts = (declaration: Pick<ToolDeclaration, 'fields'>): Record<string, ToolDraft> =>
  Object.fromEntries(declaration.fields.map(field => [field.name, emptyDraft(field)]));

const blank = (text: string) => text.trim() === '';

/**
 * The values a press sends (D179 item 3 and `ToolValuesSchema`): a field left empty is not sent, whether or not it is
 * required (`toolValueProblems` says a required one is missing), a text as it was typed, a number as committed, the
 * options chosen, and a list's entries that hold anything, in their order.
 */
export function toolValues(declaration: Pick<ToolDeclaration, 'fields'>, drafts: ToolDrafts): ToolValues {
  const values: Record<string, ToolValue> = {};
  for (const field of declaration.fields) {
    const draft = drafts[field.name];
    switch (field.kind) {
      case 'number':
        if (typeof draft === 'number' && Number.isFinite(draft)) values[field.name] = draft;
        break;
      case 'choices':
        if (Array.isArray(draft) && draft.length) values[field.name] = [...draft];
        break;
      case 'list': {
        const entries = Array.isArray(draft) ? draft.filter(entry => !blank(entry)) : [];
        if (entries.length) values[field.name] = entries;
        break;
      }
      default:
        if (typeof draft === 'string' && !blank(draft)) values[field.name] = draft;
    }
  }
  return values;
}

/**
 * The inverse of `toolValues`: the form's state from values someone else filled in (D176 item 3, the assistant's
 * prepared start), checked field by field against the declaration the page itself read, with the contract's own
 * `toolValueProblems`. A value that fits its field is the field's draft; one that does not, and a name the form does
 * not have, is dropped, and that field starts empty. Nothing is a problem yet: a required field left empty is said
 * when the person presses, as on a form they filled in themself. A list keeps its entries that hold anything, and one
 * empty entry to type in when none do. What a press would send from it is what fitted (`toolValues` of the result).
 */
export function toolDrafts(declaration: Pick<ToolDeclaration, 'fields'>, values: unknown): Record<string, ToolDraft> {
  const drafts = emptyDrafts(declaration);
  if (!values || typeof values !== 'object' || Array.isArray(values)) return drafts;
  for (const field of declaration.fields) {
    if (!Object.prototype.hasOwnProperty.call(values, field.name)) continue;
    const given = (values as Record<string, unknown>)[field.name];
    if (toolValueProblems({ fields: [field] }, { [field.name]: given }).length) continue;
    switch (field.kind) {
      case 'number':
        if (typeof given === 'number') drafts[field.name] = given;
        break;
      case 'choices':
        if (Array.isArray(given)) drafts[field.name] = given.filter(v => typeof v === 'string');
        break;
      case 'list': {
        const entries = Array.isArray(given) ? given.filter(v => typeof v === 'string' && !blank(v)) : [];
        if (entries.length) drafts[field.name] = entries;
        break;
      }
      default:
        if (typeof given === 'string' && !blank(given)) drafts[field.name] = given;
    }
  }
  return drafts;
}

/**
 * The form drawn anew from a changed declaration (D179 item 7: the tool was published again since the form was drawn):
 * a field that is still there with the same name and kind keeps what the person filled in, less any option the field no
 * longer has; every other field starts empty.
 */
export function keptDrafts(
  next: Pick<ToolDeclaration, 'fields'>,
  before: Pick<ToolDeclaration, 'fields'>,
  drafts: ToolDrafts,
): Record<string, ToolDraft> {
  const kept: Record<string, ToolDraft> = {};
  for (const field of next.fields) {
    const was = before.fields.find(f => f.name === field.name);
    const draft = drafts[field.name];
    if (!was || was.kind !== field.kind || draft === undefined) kept[field.name] = emptyDraft(field);
    else if (field.kind === 'choice')
      kept[field.name] = typeof draft === 'string' && field.options.some(o => o.value === draft) ? draft : '';
    else if (field.kind === 'choices')
      kept[field.name] = Array.isArray(draft) ? draft.filter(v => field.options.some(o => o.value === v)) : [];
    else kept[field.name] = draft;
  }
  return kept;
}

/** The first field a list of problems names, in the form's order: where the focus goes. */
export function firstProblem(
  declaration: Pick<ToolDeclaration, 'fields'>,
  problems: ReadonlyMap<string, string>,
): string | undefined {
  return declaration.fields.find(field => problems.has(field.name))?.name;
}

/** A number as a Swedish sentence writes it: a decimal comma. */
const sv = (n: number) => n.toLocaleString('sv-SE', { maximumFractionDigits: 20 });
/** What a number field takes, in a sentence, or undefined when it takes any number. */
function numberBounds(field: Extract<ToolField, { kind: 'number' }>): string | undefined {
  const { minimum: min, maximum: max } = field;
  const what = field.integer ? 'Ett heltal' : 'Ett tal';
  if (min !== undefined && max !== undefined) return `${what} från ${sv(min)} till ${sv(max)}.`;
  if (min !== undefined) return field.integer ? `Ett heltal, minst ${sv(min)}.` : `Minst ${sv(min)}.`;
  if (max !== undefined) return field.integer ? `Ett heltal, högst ${sv(max)}.` : `Högst ${sv(max)}.`;
  return field.integer ? 'Ett heltal.' : undefined;
}
/**
 * The line under a field's label: the help its author wrote, then what the profile bounds that a person can run into, a
 * number's bounds and a list's length. A text's length is said by the field itself (a paragraph's counter) and is no
 * line of its own.
 */
export function fieldLine(field: ToolField): string | undefined {
  const bounds =
    field.kind === 'number'
      ? numberBounds(field)
      : field.kind === 'list'
        ? `Högst ${TOOL_LIST_ENTRIES_MAX} rader.`
        : undefined;
  const line = [field.help?.trim(), bounds].filter(Boolean).join(' ');
  return line || undefined;
}

/** How many minutes a source keeps a run that is not kept, at the latest, from when it ended (D179 item 9). */
export const ERASED_WITHIN_MINUTES = Math.round(TOOL_UNKEPT_ERASE_MS / 60_000);
/**
 * What is saved of a run, as the tool's page says it (D175 item 9, D179 item 9): for a tool its source does not keep,
 * that what is filled in and the result are not saved after the answer has been given, and for a document that it is
 * erased when the person leaves the page and at the latest after 15 minutes; for a tool it keeps, that the run is saved
 * in the source, by its name. Never that nothing is ever saved: until the release the content is in the source.
 */
export function savedLine(declaration: Pick<ToolDeclaration, 'kept' | 'answer'>, source: string): string {
  if (declaration.kept) return `Det du fyller i och resultatet sparas i ${source}.`;
  if (declaration.answer.kind === 'document')
    return `Det du fyller i och dokumentet sparas inte efter att svaret har getts. Dokumentet raderas när du lämnar sidan, senast efter ${ERASED_WITHIN_MINUTES} minuter.`;
  return 'Det du fyller i och resultatet sparas inte efter att svaret har getts.';
}

/** What the tool answers, in the words of the page's facts ("Du får"). */
export function answerWords(answer: ToolAnswer): string {
  switch (answer.kind) {
    case 'text':
      return 'En text';
    case 'document': {
      const pdf = answer.mediaTypes.includes('application/pdf');
      const word = answer.mediaTypes.some(m => m !== 'application/pdf');
      return pdf && word ? 'Ett dokument, PDF eller Word' : pdf ? 'Ett dokument, PDF' : 'Ett dokument, Word';
    }
    case 'value':
      return answer.view === 'table' ? 'En tabell' : 'Uppgifter';
  }
}

/** Why a run failed, by the protocol's code (D179 item 8), in plain Swedish. */
export function failureWords(code: ToolFailureCode, source: string): string {
  switch (code) {
    case 'invalid':
      return `${source} tog inte emot uppgifterna. Ändra dem och kör igen.`;
    case 'denied':
      return `${source} låter dig inte köra verktyget.`;
    case 'unavailable':
      return `${source} svarar inte just nu. Försök igen om en stund.`;
    case 'unknown':
      return `Något gick fel i ${source}. Försök igen.`;
  }
}

/**
 * The level a text answer's `#` is drawn at, so that its first level of heading stands right under the result's own
 * heading (`under`) whatever level the source began at: a text whose headings start at `##` is moved up one, so the
 * page's outline never skips a level (1.3.1; axe's heading-order). ATX and setext headings outside fenced code count,
 * one in a quote or a list item too; a text with none starts under the result's heading. Only `#` can be moved: a text
 * whose highest heading is `####` cannot have it at level 3, and the levels inside a text keep the gaps it has.
 * `UntrustedMarkdown` takes no hook that would remap each heading (its props are the text, `headingLevelStart` and the
 * citations), so this is as far as the page can go without a component of its own.
 */
export function markdownHeadingStart(text: string, under: 1 | 2 | 3 | 4 | 5 = 2): 1 | 2 | 3 | 4 | 5 | 6 {
  let fence: string | null = null;
  let shallowest = 7;
  let previous = '';
  for (const line of text.split(/\r?\n/)) {
    const opens = /^ {0,3}(`{3,}|~{3,})/.exec(line)?.[1];
    if (fence) {
      if (opens && opens[0] === fence[0] && opens.length >= fence.length) fence = null;
      previous = '';
      continue;
    }
    if (opens) {
      fence = opens;
      previous = '';
      continue;
    }
    // A heading inside a quote or a list item is one too: its markers go before it is read.
    const bare = line.replace(/^(?: {0,3}>[ \t]?)+/, '').replace(/^(?: {0,3}(?:[-*+]|\d{1,9}[.)])[ \t]+)+/, '');
    const atx = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(bare)?.[1];
    if (atx) shallowest = Math.min(shallowest, atx.length);
    else if (previous.trim() && /^ {0,3}=+[ \t]*$/.test(line)) shallowest = Math.min(shallowest, 1);
    else if (previous.trim() && !/^ {0,3}[-*_]/.test(previous) && /^ {0,3}-+[ \t]*$/.test(line))
      shallowest = Math.min(shallowest, 2);
    previous = line;
  }
  const first = under + 1;
  return (shallowest > 6 ? first : Math.max(1, Math.min(6, first - (shallowest - 1)))) as 1 | 2 | 3 | 4 | 5 | 6;
}

const asRecord = (value: unknown): Record<string, unknown> | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : undefined;
/** The object a value answer's schema declares: the detail's own, a table's items. */
const objectSchema = (answer: Extract<ToolAnswer, { kind: 'value' }>) =>
  answer.view === 'table' ? asRecord(asRecord(answer.schema)?.items) : asRecord(answer.schema);
/** How a property is drawn, by its type in the schema's closed allowlist (D179 item 5): a number as one, the rest as text. */
function formatOf(property: Record<string, unknown> | undefined): ViewFormat {
  return property?.type === 'number' || property?.type === 'integer' ? 'number' : 'text';
}
/** The fields of a value answer's view: each property its schema declares, labelled by its `title` or its name. */
function valueFields(answer: Extract<ToolAnswer, { kind: 'value' }>): ViewField[] {
  const properties = asRecord(objectSchema(answer)?.properties) ?? {};
  return Object.entries(properties).map(([key, schema]) => {
    const property = asRecord(schema);
    const title = typeof property?.title === 'string' && property.title.trim() ? property.title.trim() : key;
    return { key, label: title, format: formatOf(property) };
  });
}
/**
 * A value answer as one of the two views of Clew's closed catalogue (D179 item 5, D100), drawn by the one renderer:
 * `detail` a record's facts, named by no property of its own (the result's heading names it), `table` its rows named by
 * the first property. The rows live in the source (`external`), so the view says that nothing of it is stored in Clew.
 */
export function valueView(
  answer: Extract<ToolAnswer, { kind: 'value' }>,
  tool: { connector: string; ref: string; source: string },
): PanelViewSpec {
  const fields = valueFields(answer);
  const about = {
    capability: `${tool.connector}.${tool.ref}`,
    connector: tool.connector,
    source: tool.source,
    chip: false,
    external: true,
  };
  return answer.view === 'table'
    ? { kind: 'table', title: fields[0]?.key ?? '', fields, noun: { one: 'rad', other: 'rader' }, ...about }
    : { kind: 'detail', title: '', fields, ...about };
}
/** A plain value as the view draws it: yes and no in Swedish, the rest as it is. */
/**
 * A record as a view draws it: a boolean in words, and a property that is null left out, as one left out is: the
 * contract lets a property the schema does not require be null, which says there is nothing to say.
 */
const plainOf = (record: ToolValueRecord): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(record)
      .filter(([, value]) => value !== null)
      .map(([key, value]) => [key, typeof value === 'boolean' ? (value ? 'Ja' : 'Nej') : value]),
  );
/** A value answer's output as its view reads it: the record of a detail, a table's rows under `rows`. */
export function valueOutput(value: ToolValueRecord | ToolValueRecord[]): unknown {
  return Array.isArray(value) ? { rows: value.map(plainOf) } : plainOf(value);
}

/** "En uppgift behöver rättas.", "3 uppgifter behöver rättas.": what a press with problems says, every time. */
export const problemsWords = (count: number) =>
  count === 1 ? 'En uppgift behöver rättas.' : `${count} uppgifter behöver rättas.`;

/**
 * Why a date or a number field holds typed text it did not take (Astryx's `onEntryErrorChange`), in the page's words: a
 * field with such text holds no value a press may send, whatever it held before (D179 item 7).
 */
export function entryErrorWords(
  kind: 'number' | 'date',
  error: { kind: string },
  field?: Pick<Extract<ToolField, { kind: 'number' }>, 'integer'>,
): string {
  if (kind === 'number') return error.kind === 'fractional' || field?.integer ? 'Ange ett heltal.' : 'Ange ett tal.';
  switch (error.kind) {
    case 'nonexistent':
      return 'Skriv ett datum som finns.';
    case 'outOfRange':
    case 'unavailable':
      return 'Datumet går inte att välja.';
    default:
      return 'Skriv ett helt datum, till exempel 2026-11-01.';
  }
}

/**
 * Whether a tool needs a file to run (D179 item 4): a required slot. Files are not handed in on the tool's page yet, so
 * such a tool is drawn without its form or its button.
 */
export const needsFile = (declaration: Pick<ToolDeclaration, 'files'>) => declaration.files.some(slot => slot.required);
/** What "Om verktyget" says of a tool's file slots, by the source's name; undefined for a tool that takes no file. */
export function filesLine(declaration: Pick<ToolDeclaration, 'files'>, source: string): string | undefined {
  if (!declaration.files.length) return undefined;
  return needsFile(declaration)
    ? `Verktyget behöver en fil, som kan lämnas i ${source} men inte här ännu.`
    : `En fil kan lämnas i ${source} men inte här ännu.`;
}

/**
 * A refusal's fields (D179 item 7) split by where the page draws them: those that are fields of the form at the field,
 * and every other one, a file slot by its label and a name the declaration does not have by that name, as a line of the
 * refusal's notice. None is left out.
 */
export function refusalPlaces(
  declaration: Pick<ToolDeclaration, 'fields' | 'files'>,
  fields: ReadonlyArray<{ name: string; message: string }>,
): { atFields: Map<string, string>; lines: string[] } {
  const atFields = new Map<string, string>();
  const lines: string[] = [];
  for (const { name, message } of fields) {
    if (declaration.fields.some(f => f.name === name)) atFields.set(name, message);
    else lines.push(`${declaration.files.find(s => s.name === name)?.label ?? name}: ${message}`);
  }
  return { atFields, lines };
}

/** What a file name may not hold: control characters, the marks that turn text around, and zero-width characters. */
const UNSEEN = /[\u0000-\u001f\u007f-\u009f\u061c\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g;
/** What no file system takes in a name: the separators of paths, and Windows's reserved characters. */
const SEPARATING = /[\\/:*?"<>|]/g;
/** The extension a document of a media type is saved with (D179 item 5: PDF and Word). */
const EXTENSIONS: Readonly<Record<string, string>> = {
  'application/pdf': 'pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};
/** The longest name, before its extension, in code points. */
export const FILE_NAME_MAX = 120;
/**
 * The name a document of a run is saved under (D179 item 10): the source's name made safe in the browser, since the
 * source chooses it. No control, direction or zero-width character; no path separator or character a file system
 * refuses; no leading dot or trailing dot or space; at most `FILE_NAME_MAX` code points; and the extension its declared
 * media type has, whatever the name said: "Kallelse.pdf.exe" is saved as "Kallelse.pdf", "x.html" as "x.pdf". Empty,
 * it is "dokument".
 */
export function documentFileName(name: string, mediaType: string): string {
  const extension = EXTENSIONS[mediaType];
  let base = name.normalize('NFC').replace(UNSEEN, '').replace(SEPARATING, '-').replace(/\s+/g, ' ').trim();
  if (extension) {
    // A last extension that is not the type's own goes, and then the type's own, so it is written once.
    const last = /\.([A-Za-z][A-Za-z0-9]{0,7})$/.exec(base)?.[1];
    if (last && last.toLowerCase() !== extension) base = base.slice(0, -last.length - 1);
    if (base.toLowerCase().endsWith(`.${extension}`)) base = base.slice(0, -extension.length - 1);
  }
  base = Array.from(base.replace(/^[.\s]+/, ''))
    .slice(0, FILE_NAME_MAX)
    .join('')
    .replace(/[.\s]+$/, '');
  return `${base || 'dokument'}${extension ? `.${extension}` : ''}`;
}

/** How often at most a new step is said aloud: the latest change in that time wins. */
export const PROGRESS_SAID_MS = 5000;

/**
 * The progress an answer of a running run carries (its start, or a question about it; `ToolProgress`, D179 amended
 * 2026-12-03), or undefined: none sent, or one outside the profile's bounds, which the server refuses already and the
 * page draws as no progress rather than as something it cannot be. A label is plain text, trimmed and held to its bound;
 * an empty one is none.
 */
export function progressOf(answer: unknown): ToolProgress | undefined {
  const given = answer && typeof answer === 'object' ? (answer as { progress?: unknown }).progress : undefined;
  if (!given || typeof given !== 'object') return undefined;
  const { done, of, label } = given as { done?: unknown; of?: unknown; label?: unknown };
  if (typeof of !== 'number' || !Number.isInteger(of) || of < 1 || of > TOOL_PROGRESS_STEPS_MAX) return undefined;
  if (typeof done !== 'number' || !Number.isInteger(done) || done < 0 || done > of) return undefined;
  const named = typeof label === 'string' ? Array.from(label.trim()).slice(0, TOOL_PROGRESS_LABEL_MAX).join('') : '';
  return { done, of, ...(named ? { label: named } : {}) };
}
/** A run that has said it has steps and has not begun the first: no step done and none named. */
const waiting = (p: ToolProgress) => p.done === 0 && !p.label;
/**
 * The count as a person reads it, the progress indicator's value in words: "Väntar på att starta", "Steg 2 av 3" (the
 * step now running, one after those done) or, every step done, "3 av 3 steg klara". Never a percentage.
 */
export function progressCount(p: ToolProgress): string {
  if (waiting(p)) return 'Väntar på att starta';
  if (p.done >= p.of) return `${p.of} av ${p.of} steg klara`;
  return `Steg ${p.done + 1} av ${p.of}`;
}
/** The line beside the indicator: the step's name with the count after it, or the count alone. */
export const progressLine = (p: ToolProgress): string =>
  p.label ? `${p.label}${DOT}${progressCount(p)}` : progressCount(p);
/** What is said aloud of a new step: "Steg 2 av 3: Sammanfattar." */
export const progressSaid = (p: ToolProgress): string =>
  p.label ? `${progressCount(p)}: ${p.label}.` : `${progressCount(p)}.`;
/**
 * Whether an answer is a new step, to be said: more steps done than before, or a new step named with as many done. The
 * first progress of a run is none (the run's start is said), a step backwards is drawn and not said, and a count of
 * steps that changes alone says nothing.
 */
export function isNewStep(previous: ToolProgress | null | undefined, next: ToolProgress): boolean {
  if (!previous) return false;
  if (next.done !== previous.done) return next.done > previous.done;
  return !!next.label && next.label !== previous.label;
}
/**
 * Saying new steps politely, at most once every `PROGRESS_SAID_MS` (the throttle's decision; the page keeps the timer).
 * A change while nothing was said lately is said at once, and the quiet time starts; a change during it waits, the
 * latest replacing any before it; when the quiet time is over, what waits is said and the quiet time starts again, and
 * with nothing waiting the next change is said at once.
 */
export interface Saying {
  quiet: boolean;
  waiting: string | null;
}
export type SayingEvent = { kind: 'change'; text: string } | { kind: 'quiet-over' };
export function saying(state: Saying, event: SayingEvent): { state: Saying; say: string | null } {
  if (event.kind === 'change')
    return state.quiet
      ? { state: { quiet: true, waiting: event.text }, say: null }
      : { state: { quiet: true, waiting: null }, say: event.text };
  return state.waiting
    ? { state: { quiet: true, waiting: null }, say: state.waiting }
    : { state: { quiet: false, waiting: null }, say: null };
}
