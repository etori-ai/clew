import { Value } from 'typebox/value';
import { TOOL_START_SHOWN_MAX, ToolStartSchema, type ToolStart, type ToolStartRef } from '@clew/contracts';
import {
  TOOL_LIST_ENTRIES_MAX,
  TOOL_LIST_ENTRY_MAX,
  TOOL_LONG_TEXT_MAX,
  TOOL_TEXT_MAX,
  toolValueProblems,
  type ToolField,
  type ToolValue,
} from '@clew/contracts/tools';
import { CapabilityError } from '@clew/connectors';
import { parseActionId } from './actions';
import { sourceLine } from './context';
import type { ClewTool } from './model';

/**
 * A prepared tool start (D176 item 3, step 2): the assistant fetches the form of one tool of the tools profile that the
 * person may run, fills in what it can from what the person said, and the person opens the tool's page with the form
 * filled in and presses Kör themself. The model never starts a tool and never reads a run, a result or a file: the
 * one thing of a tool it is given besides the listing is its form (`Registry.toolFormForModel`). What it filled in is
 * kept with the answer that prepared it (`MessageMeta.toolStart`, as the product owner decided on 2026-12-11), so the
 * person sees it and the form opens filled in when they return, and nowhere else: never in an audit row, a log line, a
 * span or an address. Pure: no I/O but the port it is given, no clock.
 */
export const PREPARE_TOOL = 'clew.prepare';

/** One tool's form as the assistant reaches it (`Registry.toolFormForModel`, through `AssistantDeps.catalogue.form`). */
export interface PreparableForm {
  connector: string;
  /** The system's label, as the person reads it. */
  source: string;
  ref: string;
  name: string;
  description?: string;
  fields: ToolField[];
  /** The file slots, which the person hands in themself; the model cannot. */
  files: Array<{ name: string; label: string; required: boolean }>;
  answer: 'text' | 'document' | 'value';
}

/** A tool's id as the model writes it (`toolId`), split at its first colon; undefined when it is not one. */
export function parseToolId(id: unknown): { connector: string; ref: string } | undefined {
  if (typeof id !== 'string') return undefined;
  const at = id.indexOf(':');
  const connector = id.slice(0, at).trim(),
    ref = id.slice(at + 1).trim();
  return at > 0 && connector && ref ? { connector, ref } : undefined;
}

const said = (text: string, max = 200) => sourceLine(text, max);
/** What a source wrote that a tool's form says, bounded and on one line: a label, a help line, an option's label. */
const LABEL_MAX = 200;
const HELP_MAX = 400;
const DESCRIPTION_MAX = 400;

/** What a field takes, in words, with the format a value must have. */
function kindWords(field: ToolField): string {
  switch (field.kind) {
    case 'text':
      return `text på en rad, högst ${TOOL_TEXT_MAX} tecken`;
    case 'long-text':
      return `text, gärna flera stycken, högst ${TOOL_LONG_TEXT_MAX} tecken`;
    case 'date':
      return 'ett datum, skrivet ÅÅÅÅ-MM-DD';
    case 'number':
      return field.integer ? 'ett heltal, som tal och inte som text' : 'ett tal, som tal och inte som text';
    case 'choice':
      return 'ett av alternativen: ange alternativets värde';
    case 'choices':
      return 'ett eller flera av alternativen: en lista med alternativens värden';
    case 'list':
      return `en lista med rader, högst ${TOOL_LIST_ENTRIES_MAX} rader om högst ${TOOL_LIST_ENTRY_MAX} tecken`;
  }
}
const ANSWER_WORDS: Record<PreparableForm['answer'], string> = {
  text: 'en text',
  document: 'ett dokument',
  value: 'uppgifter i en tabell eller lista',
};

/** One field as the model reads it: the key to fill it under, what it is called, what it takes and its options. */
function fieldOfForm(field: ToolField) {
  return {
    nyckel: field.name,
    fält: said(field.label, LABEL_MAX),
    tar: kindWords(field),
    krävs: field.required,
    ...(field.help ? { hjälp: said(field.help, HELP_MAX) } : {}),
    ...(field.kind === 'choice' || field.kind === 'choices'
      ? { alternativ: field.options.map(o => ({ värde: said(o.value), etikett: said(o.label, LABEL_MAX) })) }
      : {}),
    ...(field.kind === 'number' && field.minimum !== undefined ? { minst: field.minimum } : {}),
    ...(field.kind === 'number' && field.maximum !== undefined ? { högst: field.maximum } : {}),
  };
}

/** An answer that says nothing at all: what the person did not say is left for them to fill in. */
const empty = (value: unknown) =>
  value === undefined ||
  value === null ||
  (typeof value === 'string' && !value.trim()) ||
  (Array.isArray(value) && value.length === 0);
const NUMERIC = /^-?\d+(\.\d+)?$/;
/** Text compared as a person would: the same letters whatever the case and the spaces around them. */
const loose = (text: string) => text.normalize('NFC').trim().toLocaleLowerCase('sv');
/**
 * An option the model named, by its value or, where that is unambiguous, by its value as the model was shown it or by
 * its label: the option's own value, or the name as given when none or several match, for the check to refuse.
 */
function optionValue(field: Extract<ToolField, { kind: 'choice' | 'choices' }>, named: unknown): unknown {
  if (typeof named !== 'string') return named;
  if (field.options.some(o => o.value === named)) return named;
  const shown = field.options.filter(o => said(o.value) === named);
  if (shown.length === 1) return shown[0]!.value;
  const labelled = field.options.filter(o => loose(o.label) === loose(named));
  return labelled.length === 1 ? labelled[0]!.value : named;
}
/**
 * A value as the model gave it, made what the field takes where that is unambiguous: a number written as text for a
 * number field, and an option named by its label for a choice. Anything else stands as given, for the check to judge.
 */
function coerced(field: ToolField, value: unknown): unknown {
  if (field.kind === 'number' && typeof value === 'string' && NUMERIC.test(value.trim())) return Number(value.trim());
  if (field.kind === 'choice') return optionValue(field, value);
  if (field.kind === 'choices' && Array.isArray(value)) return value.map(v => optionValue(field, v));
  return value;
}

/** A field's or a slot's label as the person reads it, on one line and bounded; its key when nothing readable is left. */
const labelOf = (part: { name: string; label: string }) => said(part.label, LABEL_MAX) || part.name;
/** Text on one line: every run of whitespace and control characters one space, and none at the ends. */
const oneLine = (text: string) =>
  text
    .normalize('NFC')
    .replace(/[\s\p{Cc}]+/gu, ' ')
    .trim();
/**
 * A value as the person reads it on the answer's card (`ToolStartSchema.filled`): an option by its label, several of
 * them and a list's lines joined with commas, a number with a decimal comma, a date as it stands, and every run of
 * whitespace one space. Longer than `TOOL_START_SHOWN_MAX`, it is cut with an ellipsis and marked `cut`.
 */
function inWords(field: ToolField, value: ToolValue): { value: string; cut?: true } {
  const option = (v: string) => {
    const found =
      field.kind === 'choice' || field.kind === 'choices' ? field.options.find(o => o.value === v) : undefined;
    return (found && oneLine(found.label)) || v;
  };
  const words = oneLine(
    typeof value === 'number'
      ? String(value).replace('.', ',')
      : Array.isArray(value)
        ? value.map(option).join(', ')
        : option(value),
  );
  const chars = [...words];
  return chars.length > TOOL_START_SHOWN_MAX
    ? {
        value:
          chars
            .slice(0, TOOL_START_SHOWN_MAX - 1)
            .join('')
            .trimEnd() + '…',
        cut: true,
      }
    : { value: words };
}

/** The most characters of the line a prepared start is heard by in a later turn (`heardStart`). */
export const HEARD_START_MAX = 1_500;
/** Room kept in that line for saying that fields were left out of it. */
const MORE_ROOM = 40;
const HEARD_CUT = ' Ett avkortat värde står inte helt här: fyll inte i det igen.';
/**
 * A tool start an earlier answer prepared, as the model hears that answer in a later turn of the conversation
 * (`heardBody`): one line of Clew's own after the answer's words, which says which tool, by its id, and what was filled
 * in, each field by its label and its value in words, so a follow-up ("ändra antalet till 200") is prepared again with
 * the rest as it was. Every part is on one line and bounded (`sourceLine`), and the whole at most `HEARD_START_MAX`
 * characters: the fields that do not fit are counted, never cut. A value cut on the card is said to be cut, so it is
 * not filled in again as if whole. Nothing for a start kept before its values were (`ToolStartRef`).
 */
export function heardStart(start: ToolStart | ToolStartRef): string | undefined {
  if (!('filled' in start) || !Array.isArray(start.filled)) return undefined;
  const tool = `verktyget "${said(start.name, 120)}" i ${said(start.source)}, id ${said(`${start.connector}:${start.tool}`)}`;
  if (!start.filled.length) return `(Du förberedde ${tool}, utan något ifyllt.)`;
  const head = `(Du förberedde ${tool}, med det här ifyllt: `;
  const room = HEARD_START_MAX - [...head].length - [...HEARD_CUT].length - 2 - MORE_ROOM;
  const kept: string[] = [];
  let used = 0,
    cut = false;
  for (const field of start.filled) {
    const pair = `${said(field.label, LABEL_MAX)}: ${said(field.value, TOOL_START_SHOWN_MAX)}${field.cut ? ' (avkortat)' : ''}`;
    const size = [...pair].length + (kept.length ? 2 : 0);
    if (used + size > room) break;
    kept.push(pair);
    used += size;
    cut ||= !!field.cut;
  }
  const more = start.filled.length - kept.length;
  return (
    head +
    kept.join('; ') +
    (more ? `${kept.length ? '; ' : ''}och ${more} fält till som inte står här` : '') +
    '.' +
    (cut ? HEARD_CUT : '') +
    ')'
  );
}

/** What the model is told when the tool cannot be prepared for the person, whichever the reason (D23). */
const MISSING = 'Verktyget finns inte för personen. Säg det, och gissa aldrig vad det skulle ha gjort.';
/** What the model is told when the tool's system did not answer: Clew's words, never the source's. */
const UNANSWERED =
  'Verktygets system svarar inte just nu, så formuläret gick inte att hämta. Säg det, och att personen kan försöka igen senare.';
const FORM_NOTE =
  'Inget är ifyllt ännu. Anropa clew__prepare igen med samma verktyg och values: de fält du kan fylla i utifrån det personen har sagt eller det du har läst i den här frågan, med fältets nyckel som nyckel. Hitta aldrig på ett värde, och utelämna det du inte vet: personen fyller i resten själv. Filer lämnar personen själv; det kan inte du.';
const PREPARED_NOTE =
  'Formuläret står ifyllt hos personen, och det du fyllt i står under ditt svar. Inget är startat: personen granskar formuläret och trycker på Kör själv. Säg kort vilket verktyg du fyllt i; du behöver inte upprepa varje värde. Skriv aldrig att verktyget har körts, och skriv aldrig verktygets id i svaret.';

/**
 * `clew.prepare`: the model's one way to a tool's form, and the only thing it does with a tool of the tools profile.
 * Called with the tool's id alone it answers the form as data, every text from the source bounded and on one line, and
 * prepares nothing. Called with `values` (an empty object too) it checks each against its field with the check a start
 * makes (`toolValueProblems`), where a required field not given is no problem: the person fills in the rest. A number
 * written as text and an option named by its label are taken as what they unambiguously are; a value that does not fit,
 * and a name the form does not have, is left out and named with the reason, and the rest stands. What stands is heard by
 * `prepared` (a later call in the same turn replaces it) as the whole start the answer keeps: the values, and the same
 * fields in the form's order as the person reads them (`inWords`), the required fields still empty and the file slots,
 * each by its label. The model is told which fields it filled in, by their labels: it has their values already. The
 * form is read once per tool in a turn (`read`, the turn's); a tool the person may not run, of a system closed to the
 * assistant, or an id that is not one is one that does not exist for them, all said alike; a source that fails is said
 * in Clew's words, never the source's.
 *
 * An action that stands by itself (D176 item 3) is prepared with the same tool, by its id (`actionId`): `action` takes
 * the action's capability and what the model gave as `values` (undefined without them) and answers the model, and the
 * turn starts the work item with nothing sent. `read` absent: the person has no tools, and only actions are prepared.
 */
export function prepareTool(
  read: ((tool: { connector: string; ref: string }) => Promise<PreparableForm>) | undefined,
  prepared: (start: ToolStart) => void,
  options: { action?: (capability: string, values: unknown) => Promise<Record<string, unknown>> } = {},
): ClewTool {
  const forms = new Map<string, Promise<PreparableForm>>();
  const formOf = (tool: { connector: string; ref: string }) => {
    const key = `${tool.connector}:${tool.ref}`;
    let form = forms.get(key);
    if (!form) {
      form = read ? read(tool) : Promise.reject(new CapabilityError('No tools for the person.', 'not-found'));
      // A form that is never asked for is never awaited: its refusal is the answer when it is.
      form.catch(() => undefined);
      forms.set(key, form);
    }
    return form;
  };
  const tools = !!read,
    actions = !!options.action;
  return {
    name: PREPARE_TOOL,
    description:
      (tools
        ? 'Förbered ett verktyg som personen startar själv, genom att fylla i dess formulär. Anropa först med verktygets id, ' +
          'så som clew__find eller sidan anger det, för att få formuläret. Anropa sedan igen med values: de fält du kan fylla ' +
          'i utifrån det personen har sagt. Inget startas: formuläret visas ifyllt för personen, som startar verktyget själv.'
        : '') +
      (actions
        ? (tools ? ' ' : '') +
          'Förbered en åtgärd som clew__find har hittat, med åtgärdens id och values med det personen har sagt: åtgärden ' +
          'blir ett ärende med svaren ifyllda, som personen granskar och skickar själv.'
        : ''),
    input: {
      type: 'object',
      properties: {
        tool: {
          type: 'string',
          minLength: 3,
          maxLength: 200,
          description: actions
            ? 'Verktygets eller åtgärdens id, så som det står vid den.'
            : 'Verktygets id, så som det står vid verktyget.',
        },
        values: {
          type: 'object',
          description:
            'Fältens värden, med fältets nyckel som nyckel. Utelämna values för att bara hämta formuläret. Ange bara det personen har sagt.',
        },
      },
      required: ['tool'],
      additionalProperties: false,
    },
    execute: async input => {
      // An action that stands by itself, by its id: the turn starts its work item (D176 item 3).
      const action = parseActionId(input.tool);
      if (action && options.action) return options.action(action, 'values' in input ? input.values : undefined);
      const id = parseToolId(input.tool);
      if (!id || action) return { prepared: false, note: MISSING };
      let form: PreparableForm;
      try {
        form = await formOf(id);
      } catch (error) {
        return {
          prepared: false,
          note:
            error instanceof CapabilityError && (error.code === 'not-found' || error.code === 'denied')
              ? MISSING
              : UNANSWERED,
        };
      }
      if (!('values' in input) || input.values === undefined)
        return {
          verktyg: said(form.name, 120),
          system: said(form.source),
          ...(form.description ? { gör: said(form.description, DESCRIPTION_MAX) } : {}),
          ger: ANSWER_WORDS[form.answer],
          fält: form.fields.map(fieldOfForm),
          ...(form.files.length
            ? { filer: form.files.map(slot => ({ fält: said(slot.label, LABEL_MAX), krävs: slot.required })) }
            : {}),
          note: FORM_NOTE,
        };
      const given = input.values;
      if (!given || typeof given !== 'object' || Array.isArray(given))
        return {
          prepared: false,
          note: 'values ska vara fältens värden med fältets nyckel som nyckel. Anropa igen med det, eller utan values för att se formuläret.',
        };
      const values: Record<string, ToolValue> = {};
      const leftOut: Array<{ fält: string; varför: string }> = [];
      for (const [key, value] of Object.entries(given as Record<string, unknown>)) {
        const field = form.fields.find(f => f.name === key);
        if (!field) {
          leftOut.push({ fält: said(key, 64), varför: 'Formuläret har inget sådant fält.' });
          continue;
        }
        if (empty(value)) continue;
        const taken = coerced(field, value);
        // The check a start makes, for this field alone: what does not fit is named with its reason.
        const problem = toolValueProblems({ fields: [field] }, { [field.name]: taken })[0];
        if (problem) leftOut.push({ fält: said(field.label, LABEL_MAX), varför: problem.message });
        else values[field.name] = taken as ToolValue;
      }
      const filled = form.fields.filter(f => Object.hasOwn(values, f.name));
      const remaining = form.fields.filter(f => f.required && !Object.hasOwn(values, f.name));
      // The tool and what was filled in as the person reads them, on one line, within the bounds the answer keeps; a
      // start that is not within them is the source's failure, as an answer Clew cannot verify is.
      const start: ToolStart = {
        connector: form.connector,
        tool: form.ref,
        name: said(form.name, 120),
        source: said(form.source),
        filled: filled.map(f => ({ key: f.name, label: labelOf(f), ...inWords(f, values[f.name]!) })),
        ...(remaining.length ? { remaining: remaining.map(labelOf) } : {}),
        ...(form.files.length ? { files: form.files.map(labelOf) } : {}),
        values,
      };
      if (!Value.Check(ToolStartSchema, start)) return { prepared: false, note: UNANSWERED };
      prepared(start);
      return {
        prepared: true,
        ifyllt: filled.map(f => said(f.label, LABEL_MAX)),
        ...(leftOut.length ? { utelämnat: leftOut } : {}),
        ...(remaining.length ? { kvarAttFylla: remaining.map(f => said(f.label, LABEL_MAX)) } : {}),
        ...(form.files.length
          ? {
              filerSomPersonenLämnar: form.files.map(slot => ({
                fält: said(slot.label, LABEL_MAX),
                krävs: slot.required,
              })),
            }
          : {}),
        note: PREPARED_NOTE,
      };
    },
  };
}
