import type { PanelViewSpec, ViewField, ViewFormat } from '@clew/contracts';
import {
  TOOL_LIST_ENTRIES_MAX,
  TOOL_UNKEPT_ERASE_MS,
  type ToolAnswer,
  type ToolDeclaration,
  type ToolFailureCode,
  type ToolField,
  type ToolValue,
  type ToolValueRecord,
  type ToolValues,
} from '@clew/contracts/tools';

/**
 * What a tool's page reads and sends (D166), from the declaration alone: its address, the form's state before it is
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

/** A field as the form starts: empty, and a list with one empty entry to type in. Nothing is prefilled (D166 item 3). */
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
 * The values a press sends (D166 item 3 and `ToolValuesSchema`): a field left empty is not sent, whether or not it is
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
 * The form drawn anew from a changed declaration (D166 item 7: the tool was published again since the form was drawn):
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

/** How many minutes a source keeps a run that is not kept, at the latest, from when it ended (D166 item 9). */
export const ERASED_WITHIN_MINUTES = Math.round(TOOL_UNKEPT_ERASE_MS / 60_000);
/**
 * What is saved of a run, as the tool's page says it (D164 item 9, D166 item 9): for a tool its source does not keep,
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

/** Why a run failed, by the protocol's code (D166 item 8), in plain Swedish. */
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
 * page's outline never skips a level (1.3.1; axe's heading-order). ATX and setext headings outside fenced code count; a
 * text with none starts under the result's heading.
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
    const atx = /^ {0,3}(#{1,6})(?:[ \t]|$)/.exec(line)?.[1];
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
/** How a property is drawn, by its JSON Schema: a number as one, a date and an instant in Swedish, the rest as text. */
function formatOf(property: Record<string, unknown> | undefined): ViewFormat {
  const types = Array.isArray(property?.type) ? property.type : [property?.type];
  if (types.includes('number') || types.includes('integer')) return 'number';
  if (property?.format === 'date') return 'date';
  if (property?.format === 'date-time') return 'instant';
  return 'text';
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
 * A value answer as one of the two views of Clew's closed catalogue (D166 item 5, D100), drawn by the one renderer:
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
const plainOf = (record: ToolValueRecord): Record<string, unknown> =>
  Object.fromEntries(
    Object.entries(record).map(([key, value]) => [key, typeof value === 'boolean' ? (value ? 'Ja' : 'Nej') : value]),
  );
/** A value answer's output as its view reads it: the record of a detail, a table's rows under `rows`. */
export function valueOutput(value: ToolValueRecord | ToolValueRecord[]): unknown {
  return Array.isArray(value) ? { rows: value.map(plainOf) } : plainOf(value);
}
