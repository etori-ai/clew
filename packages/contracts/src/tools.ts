import { Type, type Static, type TSchema } from 'typebox';
import { Value } from 'typebox/value';
import { contractProblems, literals } from './index';
import { DocumentBundleSchema, MAX_DOCUMENT_BYTES, type DocumentBundle } from './presentation';

/**
 * The tools profile of the connector protocol (D166, D175 item 4): a connector lists the tools a person may run now,
 * declares what one takes in and gives back, runs it as the person and answers its result, and Clew keeps nothing of a
 * run. A manifest declares it with the root field `tools: { list, describe, result }`, three of its own reads; a run
 * has routes of its own (`/clew/tools/run`, `/clew/tools/run/state`, `/clew/tools/run/release`, `/clew/tools/files`),
 * which `protocol.ts` names. This file holds the shapes both sides read: the listing, the declaration with its seven
 * kinds of field, its file slots and its answer, a run's values, start, state and result, a file's reference and a
 * refusal that names fields; and the pure checks the server and the browser run alike (`toolValueProblems`,
 * `toolFilesProblems`, `toolFileFitProblem`, `toolDeclarationProblems`, `toolResultProblem`).
 *
 * Its own path in the package (`@clew/contracts/tools`), as `entrances.ts` is: it builds on the index and the index
 * does not import it back. Words a person reads are Swedish; a problem with a declaration or an answer is English, for
 * the people who build and run the connector, and names no value.
 */
const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });

/** The most tools one listing holds (D166 item 2). A tool placed on an entrance is checked with `describe`, never looked for here. */
export const TOOLS_LISTED_MAX = 100;
/** The most fields one declaration holds (D166 item 3). */
export const TOOL_FIELDS_MAX = 30;
/** The most file slots one declaration holds (D166 item 4). */
export const TOOL_SLOTS_MAX = 5;
/** The most files one slot takes (D166 item 4). */
export const TOOL_SLOT_FILES_MAX = 10;
/** The largest file one slot may take, as for every document (D166 items 10 and 11). */
export const TOOL_FILE_BYTES_MAX = MAX_DOCUMENT_BYTES;
/** The longest value of a `text` field (D166 item 3), the bound of an ask. */
export const TOOL_TEXT_MAX = 4000;
/** The longest value of a `long-text` field (D166 item 3). */
export const TOOL_LONG_TEXT_MAX = 20_000;
/** The fewest and the most options of a `choice` or a `choices` field (D166 item 3). */
export const TOOL_OPTIONS_MIN = 2;
export const TOOL_OPTIONS_MAX = 50;
/** The most entries of a `list` field, and the longest entry (D166 item 3). */
export const TOOL_LIST_ENTRIES_MAX = 50;
export const TOOL_LIST_ENTRY_MAX = 400;
/** The longest name of a field, a slot or a property of a value. */
export const TOOL_KEY_MAX = 64;
export const TOOL_REF_MAX = 120;
/** The longest reference to a run or a file, the source's own. */
export const TOOL_RUN_REF_MAX = 200;
export const TOOL_VERSION_MAX = 100;
export const TOOL_NAME_MAX = 120;
export const TOOL_DESCRIPTION_MAX = 400;
export const TOOL_LABEL_MAX = 200;
export const TOOL_HELP_MAX = 400;
export const TOOL_OPTION_VALUE_MAX = 200;
/** The most media types one slot accepts. */
export const TOOL_MEDIA_TYPES_MAX = 20;
export const TOOL_FILE_NAME_MAX = 255;
/** The longest text answer, Markdown. */
export const TOOL_RESULT_TEXT_MAX = 100_000;
/** A value answer: the most properties of one object, the most rows of a table and the longest text in one cell. */
export const TOOL_VALUE_PROPERTIES_MAX = 50;
export const TOOL_VALUE_ROWS_MAX = 500;
export const TOOL_VALUE_TEXT_MAX = 20_000;
/**
 * The most fields one refusal may name: one for each field and each slot of the largest declaration, one for the names
 * among the answers the form does not have and one for the slots it does not have. `toolValueProblems` and
 * `toolFilesProblems` together never give more.
 */
export const TOOL_REFUSAL_FIELDS_MAX = TOOL_FIELDS_MAX + TOOL_SLOTS_MAX + 2;
/** How long a source waits for a run to end before it answers a start (D166 item 8), inside Clew's limit. */
export const TOOL_START_WAIT_MS = 8000;
/** How long Clew waits for a start, a state and a release (D166 item 8). */
export const TOOL_CALL_MS = 10_000;
/** How long Clew waits for a file to be taken (D166 item 11). */
export const TOOL_FILE_CALL_MS = 60_000;
/** How often Clew asks for the state of a run at most, and for how long from the start (D166 item 8). */
export const TOOL_POLL_MS = 2000;
export const TOOL_RUN_LIMIT_MS = 10 * 60_000;
/** When a source erases a run that is not kept and was not released, from `done` (D166 item 9). */
export const TOOL_UNKEPT_ERASE_MS = 15 * 60_000;

/** The most steps a running run may say it has (D166, amended 2026-12-03: how far a running run has come). */
export const TOOL_PROGRESS_STEPS_MAX = 50;
/** The longest name of the step a running run is at: the tool's author's own words. */
export const TOOL_PROGRESS_LABEL_MAX = 120;

/** The kinds of field a form is declared in (D166 item 3), a closed list. */
export const TOOL_FIELD_KINDS = ['text', 'long-text', 'date', 'number', 'choice', 'choices', 'list'] as const;
export type ToolFieldKind = (typeof TOOL_FIELD_KINDS)[number];
/** What a document answer may be (D166 item 5): PDF and Word only. */
export const TOOL_DOCUMENT_MEDIA = [
  'application/pdf',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
] as const;
/** The two views of Clew's closed catalogue a value answer is drawn in (D166 item 5, D100). */
export const TOOL_VALUE_VIEWS = ['detail', 'table'] as const;
export type ToolValueView = (typeof TOOL_VALUE_VIEWS)[number];
/** What a run is (D166 item 8): a source's queue is `running`, a cancelled run `failed`. */
export const TOOL_RUN_STATES = ['running', 'done', 'failed'] as const;
export type ToolRunStateName = (typeof TOOL_RUN_STATES)[number];
/** The protocol's error codes a failed run carries (D166 item 8). */
export const TOOL_FAILURE_CODES = ['invalid', 'denied', 'unavailable', 'unknown'] as const;
export type ToolFailureCode = (typeof TOOL_FAILURE_CODES)[number];

const KEY = `^[A-Za-z0-9][A-Za-z0-9_-]{0,${TOOL_KEY_MAX - 1}}$`;
const OPAQUE = '^[A-Za-z0-9][A-Za-z0-9._:-]*$';
const MEDIA_TYPE = '^[a-z0-9][a-z0-9!#$&^_.+-]{0,63}/[a-z0-9][a-z0-9!#$&^_.+-]{0,126}$';
const FILE_NAME = '^[^\\u0000-\\u001f\\u007f/\\\\]+$';
const SHA256 = '^[a-f0-9]{64}$';
const DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

export const ToolRefSchema = Type.String({
  minLength: 1,
  maxLength: TOOL_REF_MAX,
  pattern: OPAQUE,
  description: "The source's own stable key for the tool. Opaque to Clew, which sends it back unchanged.",
});
export const ToolRunRefSchema = Type.String({
  minLength: 1,
  maxLength: TOOL_RUN_REF_MAX,
  pattern: OPAQUE,
  description:
    "The source's own key for one run. Opaque to Clew, which asks about, reads and releases the run by it, as the person who started it and nobody else.",
});
export const ToolFileRefSchema = Type.String({
  minLength: 1,
  maxLength: TOOL_RUN_REF_MAX,
  pattern: OPAQUE,
  description:
    "The source's own key for a file handed in through `POST /clew/tools/files`. It holds for the same person and tool, in one start; the source erases a file no run took.",
});
export const ToolVersionSchema = Type.String({
  minLength: 1,
  maxLength: TOOL_VERSION_MAX,
  pattern: OPAQUE,
  description:
    'The published version a declaration describes. A start sends back the version the form was drawn from, and a source whose tool has been published again since answers `invalid` and runs nothing.',
});
export const ToolKeySchema = Type.String({
  minLength: 1,
  maxLength: TOOL_KEY_MAX,
  pattern: KEY,
  description: 'The name of a field or a slot: a letter or a digit, then letters, digits, `_` and `-`.',
});
const label = (description: string) => Type.String({ minLength: 1, maxLength: TOOL_LABEL_MAX, description });
const toolName = Type.String({
  minLength: 1,
  maxLength: TOOL_NAME_MAX,
  description: 'What the tool is called, as its author wrote it in the source.',
});
const toolDescription = Type.String({
  minLength: 1,
  maxLength: TOOL_DESCRIPTION_MAX,
  description:
    "What the tool is for, as its author wrote it. Clew's assistant knows the tools a person may reach by their names and descriptions (D175 item 7).",
});
const personal = Type.Boolean({
  description: 'The tool is the person\'s own and not shared with them: what "Mina verktyg" lists (D175 item 6).',
});
const model = Type.Boolean({ description: 'Some step of the tool calls a model.' });
const kept = Type.Boolean({
  description:
    "Whether the source keeps the tool's runs: the tool's own property, set by its author and part of its published version (D166 item 9). `false`: the source erases the values, every step's result, the result's files and the files handed in when Clew releases the run, and at the latest 15 minutes after it ended.",
});

/** One tool the person may run now, as the `list` read answers it (D166 item 2). */
export const SourceToolSchema = object(
  {
    ref: ToolRefSchema,
    name: toolName,
    description: Type.Optional(toolDescription),
    personal,
    model,
    kept,
  },
  'One tool the person behind the call may run now.',
);
export type SourceTool = Static<typeof SourceToolSchema>;
export const SourceToolsOutputSchema = object(
  { tools: Type.Array(SourceToolSchema, { maxItems: TOOLS_LISTED_MAX }) },
  "What a connector's `tools.list` read answers: the tools the person behind the call may run now, at most 100. The source decides which; a tool published or withdrawn there is no change to the manifest. Do not list a tool whose form goes over the profile's bounds.",
);
export type SourceToolsOutput = Static<typeof SourceToolsOutputSchema>;
/** A tool as Clew lists it to the person: the connector that has it and the source's label beside the listing's own fields. */
export const ListedToolSchema = object({
  connector: Type.String({ minLength: 1, maxLength: 40, pattern: '^[a-z][a-z0-9-]*$' }),
  source: Type.String({ minLength: 1, maxLength: 200, description: 'Swedish label of the system, as on cards.' }),
  ...SourceToolSchema.properties,
});
export type ListedTool = Static<typeof ListedToolSchema>;

/** The input of the `tools.describe` read. */
export const ToolDescribeInputSchema = object(
  { tool: ToolRefSchema },
  "The input of the `tools.describe` read: the tool's `ref`. Answer its declaration as the person may run it, or `not-found`.",
);
export type ToolDescribeInput = Static<typeof ToolDescribeInputSchema>;
/** The input of the `tools.result` read. */
export const ToolResultInputSchema = object(
  { run: ToolRunRefSchema },
  'The input of the `tools.result` read: the run. Answer its result to the person who started it, and `not-found` to anyone else and for a run that is erased.',
);
export type ToolResultInput = Static<typeof ToolResultInputSchema>;

const fieldBase = {
  name: ToolKeySchema,
  label: label('Swedish. What the field is called on the form.'),
  help: Type.Optional(
    Type.String({ minLength: 1, maxLength: TOOL_HELP_MAX, description: 'Swedish. One line under the field.' }),
  ),
  required: Type.Boolean({ description: 'The person must answer it before the tool can run.' }),
};
export const ToolOptionSchema = object({
  value: Type.String({
    minLength: 1,
    maxLength: TOOL_OPTION_VALUE_MAX,
    description: 'What is sent when the option is chosen.',
  }),
  label: label('Swedish. What the person reads.'),
});
export type ToolOption = Static<typeof ToolOptionSchema>;
const options = Type.Array(ToolOptionSchema, {
  minItems: TOOL_OPTIONS_MIN,
  maxItems: TOOL_OPTIONS_MAX,
  description: 'The options, 2 to 50, each value once.',
});
export const ToolTextFieldSchema = object(
  { kind: Type.Literal('text'), ...fieldBase },
  'A line of text: a string of at most 4000 characters.',
);
export const ToolLongTextFieldSchema = object(
  { kind: Type.Literal('long-text'), ...fieldBase },
  'A paragraph: a string of at most 20 000 characters. A source whose form does not tell a line from a paragraph declares this.',
);
export const ToolDateFieldSchema = object({ kind: Type.Literal('date'), ...fieldBase }, 'A date: `YYYY-MM-DD`.');
export const ToolNumberFieldSchema = object(
  {
    kind: Type.Literal('number'),
    ...fieldBase,
    minimum: Type.Optional(Type.Number({ description: 'The smallest number taken.' })),
    maximum: Type.Optional(Type.Number({ description: 'The largest number taken.' })),
    integer: Type.Optional(Type.Boolean({ description: 'Only a whole number is taken.' })),
  },
  'A number: a JSON number.',
);
export const ToolChoiceFieldSchema = object(
  { kind: Type.Literal('choice'), ...fieldBase, options },
  'One of the options: its value, a string.',
);
export const ToolChoicesFieldSchema = object(
  { kind: Type.Literal('choices'), ...fieldBase, options },
  'Several of the options: an array of their values, each once.',
);
export const ToolListFieldSchema = object(
  { kind: Type.Literal('list'), ...fieldBase },
  'A list: an array of at most 50 strings of at most 400 characters each.',
);
/**
 * One field of a tool's form (D166 item 3), of seven kinds. No field depends on another's value and none is prefilled
 * in this version.
 */
export const ToolFieldSchema = Type.Union(
  [
    ToolTextFieldSchema,
    ToolLongTextFieldSchema,
    ToolDateFieldSchema,
    ToolNumberFieldSchema,
    ToolChoiceFieldSchema,
    ToolChoicesFieldSchema,
    ToolListFieldSchema,
  ],
  {
    description:
      "One field of the form, by `kind`: `text` (a string, at most 4000 characters), `long-text` (at most 20 000), `date` (`YYYY-MM-DD`), `number` (a JSON number, with optional `minimum`, `maximum` and `integer`), `choice` (one option's value), `choices` (an array of option values) and `list` (at most 50 strings of at most 400 characters). Each has a `name`, a Swedish `label`, an optional `help` line and `required`.",
  },
);
export type ToolField = Static<typeof ToolFieldSchema>;

/** A slot a file is handed in through (D166 item 4). */
export const ToolFileSlotSchema = object(
  {
    name: ToolKeySchema,
    label: label('Swedish. What the slot is called on the form.'),
    required: Type.Boolean({ description: 'At least one file must be handed in before the tool can run.' }),
    maxFiles: Type.Integer({
      minimum: 1,
      maximum: TOOL_SLOT_FILES_MAX,
      description: 'How many files the slot takes, at most 10.',
    }),
    maxBytes: Type.Integer({
      minimum: 1,
      maximum: TOOL_FILE_BYTES_MAX,
      description: 'The largest size of one file, in bytes, at most 25 MiB.',
    }),
    mediaTypes: Type.Array(
      Type.String({ maxLength: 191, pattern: MEDIA_TYPE, description: 'A media type, lower case.' }),
      { minItems: 1, maxItems: TOOL_MEDIA_TYPES_MAX, uniqueItems: true, description: 'The media types it accepts.' },
    ),
  },
  'A file slot: Clew checks the size and the type of each file against it before the file is sent.',
);
export type ToolFileSlot = Static<typeof ToolFileSlotSchema>;

/** What a run answers (D166 item 5): text, a document, or a value drawn in one of two views. */
export const ToolAnswerSchema = Type.Union(
  [
    object({ kind: Type.Literal('text') }, "Text, which Clew draws as Markdown, as it draws an assistant's answer."),
    object(
      {
        kind: Type.Literal('document'),
        mediaTypes: Type.Array(literals(TOOL_DOCUMENT_MEDIA), {
          minItems: 1,
          maxItems: TOOL_DOCUMENT_MEDIA.length,
          uniqueItems: true,
          description: 'PDF and Word only.',
        }),
      },
      'Documents: the `result` read answers a DocumentBundle whose `ref` is the run, one document per file, and Clew fetches the bytes through `POST /clew/documents`. The manifest declares `documents: true`.',
    ),
    object(
      {
        kind: Type.Literal('value'),
        view: literals(TOOL_VALUE_VIEWS, {
          description: '`detail`: an object of plain values. `table`: a list of such objects.',
        }),
        schema: Type.Record(Type.String(), Type.Unknown(), {
          description:
            'The schema of the value, in a closed part of JSON Schema that Clew checks itself and never compiles. For `detail`: `{ type: "object", properties, required?, title?, description? }`, each property `{ type, title?, description? }` with `type` one of `string`, `number`, `integer` and `boolean`, at most 50 properties named by letters, digits, `_` and `-`. For `table`: `{ type: "array", items, maxItems?, title?, description? }`, `items` such an object and `maxItems` at most 500. No other keyword, at any depth: no `pattern`, `format`, `enum`, `$ref`, `allOf`, `patternProperties` or nesting. A property that is not required may be left out of a value or be null.',
        }),
      },
      "A value, drawn in one of the two views of Clew's closed catalogue (D100). Offer a tool with a value as its answer only when the value fits one of them.",
    ),
  ],
  { description: 'What the run answers: `text`, `document` or `value`.' },
);
export type ToolAnswer = Static<typeof ToolAnswerSchema>;

/** What the `tools.describe` read answers (D166 items 2 to 5). */
export const ToolDeclarationSchema = object(
  {
    ref: ToolRefSchema,
    version: ToolVersionSchema,
    name: toolName,
    description: Type.Optional(toolDescription),
    model,
    kept,
    fields: Type.Array(ToolFieldSchema, { maxItems: TOOL_FIELDS_MAX, description: 'The form, at most 30 fields.' }),
    files: Type.Array(ToolFileSlotSchema, { maxItems: TOOL_SLOTS_MAX, description: 'The file slots, at most 5.' }),
    answer: ToolAnswerSchema,
  },
  "What the `tools.describe` read answers: the tool's published version, its form, its file slots and what it answers. Clew draws the page from it with no code for any one tool, and refuses a declaration over the profile's bounds.",
);
export type ToolDeclaration = Static<typeof ToolDeclarationSchema>;

/** One answer of the form: a string (text, long-text, date, choice), a number, or an array of strings (choices, list). */
export const ToolValueSchema = Type.Union([
  Type.String({ maxLength: TOOL_LONG_TEXT_MAX }),
  Type.Number(),
  Type.Array(Type.String({ maxLength: TOOL_LIST_ENTRY_MAX }), { maxItems: TOOL_LIST_ENTRIES_MAX }),
]);
export type ToolValue = Static<typeof ToolValueSchema>;
export const ToolValuesSchema = Type.Record(ToolKeySchema, ToolValueSchema, {
  maxProperties: TOOL_FIELDS_MAX,
  additionalProperties: false,
  description:
    "The person's answers by field name: a string for `text`, `long-text`, `date` and `choice`, a number for `number`, an array of strings for `choices` and `list`. An optional field left empty is not sent. Clew checked them against the declaration before it sent them; check them again.",
});
export type ToolValues = Static<typeof ToolValuesSchema>;
export const ToolFilesSchema = Type.Record(
  ToolKeySchema,
  Type.Array(ToolFileRefSchema, { minItems: 1, maxItems: TOOL_SLOT_FILES_MAX, uniqueItems: true }),
  {
    maxProperties: TOOL_SLOTS_MAX,
    additionalProperties: false,
    description:
      'The files handed in, by slot name: the references `POST /clew/tools/files` answered, for this person and tool.',
  },
);
export type ToolFiles = Static<typeof ToolFilesSchema>;
/** The `run` of a start: the tool, the version the form was drawn from, the answers and the files. */
export const ToolRunStartSchema = object(
  { tool: ToolRefSchema, version: ToolVersionSchema, values: ToolValuesSchema, files: Type.Optional(ToolFilesSchema) },
  "A start: the tool, the version Clew drew the form from, the person's answers and the files handed in.",
);
export type ToolRunStart = Static<typeof ToolRunStartSchema>;

const plain = Type.Union([Type.String({ maxLength: TOOL_VALUE_TEXT_MAX }), Type.Number(), Type.Boolean(), Type.Null()]);
export const ToolValueRecordSchema = Type.Record(ToolKeySchema, plain, {
  maxProperties: TOOL_VALUE_PROPERTIES_MAX,
  additionalProperties: false,
  description:
    'An object of plain values: strings, numbers and booleans, each of the type its schema declares. A property the schema does not require may be left out or be null, which says there is nothing to say.',
});
export type ToolValueRecord = Static<typeof ToolValueRecordSchema>;
/** What a run gives back (D166 item 2): text, a value, or a DocumentBundle whose `ref` is the run. */
export const ToolResultSchema = Type.Union(
  [
    object({ text: Type.String({ maxLength: TOOL_RESULT_TEXT_MAX, description: 'Markdown.' }) }, 'A text answer.'),
    object(
      {
        value: Type.Union([
          ToolValueRecordSchema,
          Type.Array(ToolValueRecordSchema, { maxItems: TOOL_VALUE_ROWS_MAX }),
        ]),
      },
      "A value: one object for a `detail` answer, a list of objects for a `table` answer, following the declaration's schema.",
    ),
    DocumentBundleSchema,
  ],
  {
    description:
      'What the `tools.result` read answers, and a start that ended within the wait: `{ text }`, `{ value }` or a DocumentBundle whose `ref` is the run, one document per file (PDF or Word), each readable through `POST /clew/documents` from `done` until the release.',
  },
);
export type ToolResult = Static<typeof ToolResultSchema>;
/**
 * Characters a progress label never holds: control characters, the invisible ones, and those that turn the direction of
 * text, so the line a person reads is the line the author wrote.
 */
const HIDDEN = '\\u0000-\\u001f\\u007f-\\u009f\\u00ad\\u200b-\\u200f\\u2028-\\u202e\\u2060-\\u206f\\ufeff';
/**
 * How far a running run has come (D166, amended 2026-12-03): `done` of `of` steps, and the step now running by the
 * name its author gave it. Never anything of the run's content.
 */
export const ToolProgressSchema = object(
  {
    done: Type.Integer({
      minimum: 0,
      maximum: TOOL_PROGRESS_STEPS_MAX,
      description: 'How many steps are done, from 0 to `of`. `done: 0` without a label is a run waiting to start.',
    }),
    of: Type.Integer({
      minimum: 1,
      maximum: TOOL_PROGRESS_STEPS_MAX,
      description: 'How many steps the run has, from 1 to 50. It does not change while the run goes on.',
    }),
    label: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: TOOL_PROGRESS_LABEL_MAX,
        pattern: `^[^\\s${HIDDEN}](?:[^${HIDDEN}]*[^\\s${HIDDEN}])?$`,
        description:
          "The tool's author's own name of the step now running, as plain text of at most 120 characters, trimmed: no control or invisible character. Never anything of the run's content: no value, no file's name and nothing a model wrote.",
      }),
    ),
  },
  'How far a running run has come (D166, amended 2026-12-03): legal only while the state is `running`. Clew draws it as one line and a progress indicator and keeps none of it. A source that cannot say sends none.',
);
export type ToolProgress = Static<typeof ToolProgressSchema>;

const failureCode = literals(TOOL_FAILURE_CODES, {
  description:
    "Why the run failed, one of the protocol's codes: `invalid`, `denied`, `unavailable` or `unknown`. A cancelled run is `failed`.",
});
/** What a start answers (D166 items 6 and 8). */
export const ToolRunAnswerSchema = Type.Union(
  [
    object({ run: ToolRunRefSchema, state: Type.Literal('running'), progress: Type.Optional(ToolProgressSchema) }),
    object({ run: ToolRunRefSchema, state: Type.Literal('done'), result: ToolResultSchema }),
    object({ run: ToolRunRefSchema, state: Type.Literal('failed'), code: failureCode }),
  ],
  {
    description:
      'What `POST /clew/tools/run` answers: the run and its state, `running` (a queue too) with optionally its `progress`, `done` with the `result`, or `failed` with its `code`. `progress` only with `running`. Wait at most 8 seconds for the run to end before answering.',
  },
);
export type ToolRunAnswer = Static<typeof ToolRunAnswerSchema>;
/** What a question about a run answers (D166 item 8). */
export const ToolRunStateSchema = Type.Union(
  [
    object({ state: Type.Literal('running'), progress: Type.Optional(ToolProgressSchema) }),
    object({ state: Type.Literal('done') }),
    object({ state: Type.Literal('failed'), code: failureCode }),
  ],
  {
    description:
      'What `POST /clew/tools/run/state` answers: `running` with optionally its `progress`, `done` (read the result with the `result` read) or `failed` with its `code`. `progress` only with `running`.',
  },
);
export type ToolRunState = Static<typeof ToolRunStateSchema>;
/** Why a progress is not one Clew takes beyond its schema (D166, amended 2026-12-03): more steps done than it has. */
export function toolProgressProblem(progress: ToolProgress): string | undefined {
  return progress.done > progress.of ? 'a progress says more steps are done than it has' : undefined;
}
/**
 * Why an answer of a start (`'start'`) or of a run's state (`'state'`) is out of the profile's shape, in English and
 * naming nothing of the run; undefined when it is in shape: its schema, `progress` beside a state that is not
 * `running`, and a progress with more steps done than it has. For the transport, the check and the browser alike.
 */
export function toolRunAnswerProblem(kind: 'start' | 'state', answer: unknown): string | undefined {
  const schema = kind === 'start' ? ToolRunAnswerSchema : ToolRunStateSchema;
  if (!Value.Check(schema, answer)) {
    const said = answer as { state?: unknown; progress?: unknown } | null;
    if (said && typeof said === 'object' && 'progress' in said && said.state !== 'running')
      return 'progress only while the run is running';
    if (
      said &&
      typeof said === 'object' &&
      said.progress !== undefined &&
      !Value.Check(ToolProgressSchema, said.progress)
    )
      return "a progress is out of the profile's shape";
    return kind === 'start' ? 'the answer is not a ToolRunAnswer' : 'the answer is not a ToolRunState';
  }
  const progress = (answer as { progress?: ToolProgress }).progress;
  return progress ? toolProgressProblem(progress) : undefined;
}

/** The `file` claim of the assertion on `POST /clew/tools/files` (D166 item 11): the only place the file is named. */
export const ToolFileClaimSchema = object(
  {
    tool: ToolRefSchema,
    slot: ToolKeySchema,
    name: Type.String({
      minLength: 1,
      maxLength: TOOL_FILE_NAME_MAX,
      pattern: FILE_NAME,
      description: "The file's name as the person handed it in: no control character, no `/` and no `\\`.",
    }),
    mediaType: Type.String({ maxLength: 191, pattern: MEDIA_TYPE, description: "The file's media type." }),
  },
  "The assertion's `file` claim on `POST /clew/tools/files`: the tool, the slot, the file's name and its media type. Take them from the verified assertion and nowhere else; the body is the bytes alone.",
);
export type ToolFileClaim = Static<typeof ToolFileClaimSchema>;
export const ToolFileAnswerSchema = object(
  {
    file: object({
      ref: ToolFileRefSchema,
      size: Type.Integer({ minimum: 1, maximum: TOOL_FILE_BYTES_MAX, description: 'The bytes taken.' }),
      sha256: Type.String({ pattern: SHA256, description: 'The SHA-256 of the bytes taken, lower-case hex.' }),
    }),
  },
  "What `POST /clew/tools/files` answers: the file's reference, its size and its SHA-256, which Clew compares with what it sent.",
);
export type ToolFileAnswer = Static<typeof ToolFileAnswerSchema>;
export type ToolFileReference = ToolFileAnswer['file'];

/** One field a refusal of the values is about, with a Swedish line Clew draws at the field (D166 item 7). */
export const ToolFieldProblemSchema = object({
  name: ToolKeySchema,
  message: Type.String({ minLength: 1, maxLength: 200, description: 'Swedish. Drawn at the field.' }),
});
export interface ToolFieldProblem {
  name: string;
  message: string;
}
/** A start's refusal: the protocol's error, which may name the fields it is about (D166 item 7). */
export const ToolRefusalSchema = object(
  {
    error: object({
      code: literals(['invalid', 'denied', 'not-found', 'unavailable', 'unknown']),
      message: Type.String({ minLength: 1, maxLength: 200, description: 'Swedish. Shown to the person.' }),
      fields: Type.Optional(
        Type.Array(ToolFieldProblemSchema, {
          minItems: 1,
          maxItems: TOOL_REFUSAL_FIELDS_MAX,
          description:
            'With `invalid` on a start: the fields or slots the refusal of the values is about, each with a Swedish line.',
        }),
      ),
    }),
  },
  "An error answer of the tools routes: the protocol's error, and on a start's `invalid` optionally the fields it is about. A stale version is `invalid` without fields.",
);
export type ToolRefusal = Static<typeof ToolRefusalSchema>;

/** Whether a string is a date of the calendar written `YYYY-MM-DD`. */
export function isToolDate(value: string): boolean {
  const m = DATE.exec(value);
  if (!m) return false;
  const year = Number(m[1]),
    month = Number(m[2]),
    day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
  const days = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1]!;
  return day <= days;
}
/** A number as a Swedish sentence writes it: a decimal comma. */
const sv = (n: number) => String(n).replace('.', ',');
const own = (values: unknown, key: string) =>
  values && typeof values === 'object' && !Array.isArray(values) && Object.prototype.hasOwnProperty.call(values, key)
    ? (values as Record<string, unknown>)[key]
    : undefined;
const keysOf = (values: unknown) =>
  values && typeof values === 'object' && !Array.isArray(values) ? Object.keys(values) : [];
const isStrings = (value: unknown): value is string[] =>
  Array.isArray(value) && value.every(v => typeof v === 'string');
const UNKNOWN_FIELD = 'Fältet finns inte i formuläret.';
const UNKNOWN_FIELDS = 'Formuläret har inte alla fält som svaret anger.';
/**
 * The names among `given` that `known` does not have, as one problem at the first of them, or none: however many there
 * are, they are one thing to say, so a refusal stays within `TOOL_REFUSAL_FIELDS_MAX`.
 */
function unknownNames(given: unknown, known: Set<string>): ToolFieldProblem[] {
  const unknown = keysOf(given).filter(key => !known.has(key));
  if (!unknown.length) return [];
  return [{ name: unknown[0]!, message: unknown.length === 1 ? UNKNOWN_FIELD : UNKNOWN_FIELDS }];
}
const WRONG_FORM = 'Svaret har fel form.';

/** Why one answer does not fit its field, in Swedish; undefined when it does. `given` is defined. */
function fieldProblem(field: ToolField, given: unknown): string | undefined {
  switch (field.kind) {
    case 'text':
    case 'long-text': {
      const max = field.kind === 'text' ? TOOL_TEXT_MAX : TOOL_LONG_TEXT_MAX;
      if (typeof given !== 'string') return WRONG_FORM;
      if (given.length > max) return `Högst ${max} tecken.`;
      return field.required && !given.trim() ? 'Fyll i fältet.' : undefined;
    }
    case 'date':
      return typeof given === 'string' && isToolDate(given) ? undefined : 'Ange ett datum som ÅÅÅÅ-MM-DD.';
    case 'number':
      if (typeof given !== 'number' || !Number.isFinite(given)) return 'Ange ett tal.';
      if (field.integer && !Number.isInteger(given)) return 'Ange ett heltal.';
      if (field.minimum !== undefined && given < field.minimum) return `Minst ${sv(field.minimum)}.`;
      if (field.maximum !== undefined && given > field.maximum) return `Högst ${sv(field.maximum)}.`;
      return undefined;
    case 'choice':
      return typeof given === 'string' && field.options.some(o => o.value === given)
        ? undefined
        : 'Välj ett av alternativen.';
    case 'choices': {
      if (!isStrings(given)) return WRONG_FORM;
      if (given.some(v => !field.options.some(o => o.value === v))) return 'Välj bland alternativen.';
      if (new Set(given).size !== given.length) return 'Samma alternativ är valt två gånger.';
      return field.required && !given.length ? 'Välj minst ett alternativ.' : undefined;
    }
    case 'list': {
      if (!isStrings(given)) return WRONG_FORM;
      if (given.length > TOOL_LIST_ENTRIES_MAX) return `Högst ${TOOL_LIST_ENTRIES_MAX} rader.`;
      if (given.some(v => v.length > TOOL_LIST_ENTRY_MAX)) return `En rad får ha högst ${TOOL_LIST_ENTRY_MAX} tecken.`;
      return field.required && !given.some(v => v.trim()) ? 'Fyll i minst en rad.' : undefined;
    }
  }
}
const missing: Record<ToolFieldKind, string> = {
  text: 'Fyll i fältet.',
  'long-text': 'Fyll i fältet.',
  date: 'Ange ett datum.',
  number: 'Ange ett tal.',
  choice: 'Välj ett av alternativen.',
  choices: 'Välj minst ett alternativ.',
  list: 'Fyll i minst en rad.',
};
/**
 * Every way the person's answers do not fit a declaration's form (D166 items 3 and 7), one Swedish line per field, in
 * the form's order: a required field left out or empty, an answer of the wrong kind, a text over its length, a date
 * that is not one of the calendar written `YYYY-MM-DD`, a number outside its bounds or not whole where it must be, a
 * choice that is not one of the options, a list over its bounds; then one line for the names the form does not have,
 * at the first of them. At most one per field of the largest form and one more (`TOOL_REFUSAL_FIELDS_MAX`). An
 * optional field left out is no problem. Clew runs it before a run is started and the browser before the form is
 * sent; the source checks again. Anything but an object counts as no answers.
 */
export function toolValueProblems(declaration: Pick<ToolDeclaration, 'fields'>, values: unknown): ToolFieldProblem[] {
  const problems: ToolFieldProblem[] = [];
  for (const field of declaration.fields.slice(0, TOOL_FIELDS_MAX)) {
    const given = own(values, field.name);
    if (given === undefined) {
      if (field.required) problems.push({ name: field.name, message: missing[field.kind] });
      continue;
    }
    const problem = fieldProblem(field, given);
    if (problem) problems.push({ name: field.name, message: problem });
  }
  return [...problems, ...unknownNames(values, new Set(declaration.fields.map(f => f.name)))];
}
/**
 * Every way the files handed in do not fit a declaration's slots (D166 item 4), one Swedish line per slot: a required
 * slot with no file, more files than the slot takes, a file named twice, anything but a list of references; then one
 * line for the slots the form does not have, at the first of them. Whether each file fits its slot is
 * `toolFileFitProblem`, checked before the file is sent.
 */
export function toolFilesProblems(declaration: Pick<ToolDeclaration, 'files'>, files: unknown): ToolFieldProblem[] {
  const problems: ToolFieldProblem[] = [];
  for (const slot of declaration.files.slice(0, TOOL_SLOTS_MAX)) {
    const given = own(files, slot.name);
    if (given === undefined || (Array.isArray(given) && !given.length)) {
      if (slot.required) problems.push({ name: slot.name, message: 'Lägg till en fil.' });
      continue;
    }
    if (!isStrings(given)) problems.push({ name: slot.name, message: WRONG_FORM });
    else if (given.length > slot.maxFiles)
      problems.push({
        name: slot.name,
        message: slot.maxFiles === 1 ? 'Högst en fil.' : `Högst ${slot.maxFiles} filer.`,
      });
    else if (new Set(given).size !== given.length)
      problems.push({ name: slot.name, message: 'Samma fil är bifogad två gånger.' });
  }
  return [...problems, ...unknownNames(files, new Set(declaration.files.map(s => s.name)))];
}
/** A size as a person reads it: `25 MB`, `1,5 MB`, `300 kB`. */
export function toolSizeWords(bytes: number): string {
  const round = (n: number) => sv(Math.round(n * 10) / 10);
  if (bytes >= 1024 * 1024) return `${round(bytes / (1024 * 1024))} MB`;
  if (bytes >= 1024) return `${round(bytes / 1024)} kB`;
  return `${bytes} byte`;
}
/**
 * Why one file does not fit its slot (D166 item 11), in Swedish; undefined when it does: an empty file, one over the
 * slot's size or 25 MiB, a media type the slot does not accept, or a name Clew cannot pass on. Clew checks it before
 * the file is sent; the browser may check it before the file is chosen.
 */
export function toolFileFitProblem(
  slot: Pick<ToolFileSlot, 'maxBytes' | 'mediaTypes'>,
  file: { name: string; mediaType: string; size: number },
): string | undefined {
  if (!(file.size > 0)) return 'Filen är tom.';
  const max = Math.min(slot.maxBytes, TOOL_FILE_BYTES_MAX);
  if (file.size > max) return `Filen är för stor. Den får vara högst ${toolSizeWords(max)}.`;
  if (!slot.mediaTypes.includes(file.mediaType.toLowerCase())) return 'Filtypen tas inte emot här.';
  if (!Value.Check(ToolFileClaimSchema.properties.name, file.name)) return 'Filnamnet går inte att använda.';
  return undefined;
}

/** The types a property of a value answer may have (D166 item 5). */
export const TOOL_VALUE_TYPES = ['string', 'number', 'integer', 'boolean'] as const;
export type ToolValueType = (typeof TOOL_VALUE_TYPES)[number];
/**
 * The keywords a value answer's schema may use, at each of its levels (D166 item 5): an object (`detail`'s schema, or
 * `table`'s `items`), a table, and a property. Anything else is refused, at any depth: Clew checks a value itself and
 * never compiles a source's schema, so nothing in it can make the check slow or reach elsewhere.
 */
export const TOOL_VALUE_SCHEMA_KEYWORDS = {
  object: ['type', 'properties', 'required', 'title', 'description'],
  table: ['type', 'items', 'maxItems', 'title', 'description'],
  property: ['type', 'title', 'description'],
} as const;
/** What a value answer's schema says, once it is found inside the allowlist: the type of each property, which are required, how many rows. */
export interface ToolValueShape {
  properties: ReadonlyMap<string, ToolValueType>;
  required: readonly string[];
  rows: number;
}
type Plain = Record<string, unknown>;
const asRecord = (value: unknown): Plain | undefined =>
  value && typeof value === 'object' && !Array.isArray(value) ? (value as Plain) : undefined;
const KEY_PATTERN = new RegExp(KEY);
/** Why one level of a value's schema uses more than its keywords, or a title or description out of bounds. */
function levelProblem(schema: Plain, allowed: readonly string[], at: string): string | undefined {
  if (Object.keys(schema).some(k => !allowed.includes(k)))
    return `${at}: takes only the keywords ${allowed.join(', ')}`;
  if (schema.title !== undefined && !(typeof schema.title === 'string' && schema.title.length <= TOOL_LABEL_MAX))
    return `${at}.title: a string of at most ${TOOL_LABEL_MAX} characters`;
  if (
    schema.description !== undefined &&
    !(typeof schema.description === 'string' && schema.description.length <= TOOL_DESCRIPTION_MAX)
  )
    return `${at}.description: a string of at most ${TOOL_DESCRIPTION_MAX} characters`;
  return undefined;
}
/** The object of a value answer (`detail`'s schema or `table`'s `items`), or why it is not one Clew takes. */
function objectShape(value: unknown, at: string): Omit<ToolValueShape, 'rows'> | string {
  const schema = asRecord(value);
  if (!schema || schema.type !== 'object') return `${at}: a value is an object; declare type "object"`;
  const level = levelProblem(schema, TOOL_VALUE_SCHEMA_KEYWORDS.object, at);
  if (level) return level;
  const declared = asRecord(schema.properties);
  const keys = Object.keys(declared ?? {});
  if (!declared || !keys.length) return `${at}.properties: declare the properties of the value, at least one`;
  if (keys.length > TOOL_VALUE_PROPERTIES_MAX)
    return `${at}.properties: at most ${TOOL_VALUE_PROPERTIES_MAX} properties`;
  const properties = new Map<string, ToolValueType>();
  for (const key of keys) {
    if (!KEY_PATTERN.test(key))
      return `${at}.properties: a property name is a letter or a digit, then letters, digits, _ and -, at most ${TOOL_KEY_MAX} characters`;
    const property = asRecord(declared[key]);
    if (!property) return `${at}.properties: each property is a schema`;
    const inner = levelProblem(property, TOOL_VALUE_SCHEMA_KEYWORDS.property, `${at}.properties.*`);
    if (inner) return inner;
    const type = TOOL_VALUE_TYPES.find(t => t === property.type);
    if (!type)
      return `${at}.properties: each property is a plain value; declare its type as one of ${TOOL_VALUE_TYPES.join(', ')}`;
    properties.set(key, type);
  }
  const required = schema.required ?? [];
  if (
    !Array.isArray(required) ||
    required.some(r => typeof r !== 'string' || !properties.has(r)) ||
    new Set(required).size !== required.length
  )
    return `${at}.required: a list of declared properties, each once`;
  return { properties, required: required as string[] };
}
/**
 * What a value answer's schema says (D166 item 5), when it stays inside the allowlist (`TOOL_VALUE_SCHEMA_KEYWORDS`)
 * and fits its view; otherwise why not, in English and naming no value. For the server and the browser alike.
 */
export function toolValueShape(view: ToolValueView, schema: unknown): ToolValueShape | string {
  if (view === 'detail') {
    const shape = objectShape(schema, '/answer/schema');
    return typeof shape === 'string' ? shape : { ...shape, rows: 1 };
  }
  const table = asRecord(schema);
  if (!table || table.type !== 'array') return '/answer/schema: a table is a list of objects; declare type "array"';
  const level = levelProblem(table, TOOL_VALUE_SCHEMA_KEYWORDS.table, '/answer/schema');
  if (level) return level;
  const rows = table.maxItems ?? TOOL_VALUE_ROWS_MAX;
  if (typeof rows !== 'number' || !Number.isInteger(rows) || rows < 1 || rows > TOOL_VALUE_ROWS_MAX)
    return `/answer/schema.maxItems: a whole number from 1 to ${TOOL_VALUE_ROWS_MAX}`;
  const shape = objectShape(table.items, '/answer/schema.items');
  return typeof shape === 'string' ? shape : { ...shape, rows };
}
const fitsType = (type: ToolValueType, value: unknown) =>
  type === 'string'
    ? typeof value === 'string' && value.length <= TOOL_VALUE_TEXT_MAX
    : type === 'boolean'
      ? typeof value === 'boolean'
      : typeof value === 'number' && Number.isFinite(value) && (type === 'number' || Number.isInteger(value));
/**
 * Why a value does not follow its schema's shape (D166 item 5), in English and naming no value; undefined when it
 * does: one object for `detail` and a list of at most `rows` objects for `table`, each naming only declared
 * properties, each of its declared type or, when it is not required, null, and every required one there. A walk over the value once, in time linear in
 * its size, with no expression of the source's run anywhere.
 */
export function toolValueProblem(view: ToolValueView, shape: ToolValueShape, value: unknown): string | undefined {
  if (view === 'table' && !Array.isArray(value)) return 'a table answers a list of objects';
  if (view === 'detail' && !asRecord(value)) return 'a detail answers one object';
  const rows = view === 'table' ? (value as unknown[]) : [value];
  if (rows.length > shape.rows) return 'a table answers more rows than its schema allows';
  const required = new Set(shape.required);
  for (const item of rows) {
    const row = asRecord(item);
    if (!row) return 'a row of a table is an object';
    const keys = Object.keys(row);
    if (keys.length > TOOL_VALUE_PROPERTIES_MAX) return 'a value names a property its schema does not declare';
    for (const key of keys) {
      const type = shape.properties.get(key);
      if (!type) return 'a value names a property its schema does not declare';
      const given = row[key];
      if (given === null ? required.has(key) : !fitsType(type, given))
        return 'a value is not of the type its schema declares';
    }
    for (const key of shape.required)
      if (!Object.prototype.hasOwnProperty.call(row, key)) return 'a value lacks a property its schema requires';
  }
  return undefined;
}
/**
 * Every problem with a declaration as the `describe` read answered it (D166 items 3 to 5), in English and naming no
 * value: first every way it does not fit the profile's schema (a bound gone over is one), then a name used twice among
 * fields and slots, an option value declared twice, a number field whose bounds admit nothing, a document answer that
 * names a media type twice, and a value answer whose schema does not fit its view. None means Clew would take it.
 */
export function toolDeclarationProblems(declaration: unknown): string[] {
  const errors = contractProblems(ToolDeclarationSchema, declaration, 20);
  if (errors.length) return errors.map(e => `${e.path || '/'}: ${e.message}`);
  const d = declaration as ToolDeclaration;
  const problems: string[] = [];
  const names = new Set<string>();
  d.fields.forEach((field, i) => {
    if (names.has(field.name)) problems.push(`/fields/${i}/name: a name is declared twice among fields and slots`);
    names.add(field.name);
    if (field.kind === 'choice' || field.kind === 'choices') {
      const values = field.options.map(o => o.value);
      if (new Set(values).size !== values.length)
        problems.push(`/fields/${i}/options: an option value is declared twice`);
    }
    if (field.kind === 'number' && field.minimum !== undefined && field.maximum !== undefined) {
      if (field.minimum > field.maximum) problems.push(`/fields/${i}: minimum is above maximum`);
      else if (field.integer && Math.ceil(field.minimum) > Math.floor(field.maximum))
        problems.push(`/fields/${i}: no whole number lies between minimum and maximum`);
    }
  });
  d.files.forEach((slot, i) => {
    if (names.has(slot.name)) problems.push(`/files/${i}/name: a name is declared twice among fields and slots`);
    names.add(slot.name);
  });
  if (d.answer.kind === 'value') {
    const shape = toolValueShape(d.answer.view, d.answer.schema);
    if (typeof shape === 'string') problems.push(shape);
  }
  return problems;
}
/** Whether a result is documents: a DocumentBundle. */
export const isToolDocuments = (result: ToolResult): result is DocumentBundle => 'documents' in result;
/**
 * Why a result does not answer what its declaration says it answers (D166 items 5 and 10), in English and naming no
 * value; undefined when it does: a text for a text answer; a DocumentBundle for a document answer, every document of a
 * declared media type, and its `ref` the run when `run` is given; a value for a value answer that follows its
 * schema (`toolValueProblem`): an object for `detail` and a list for `table`, each property declared, of its type, and
 * every required one there.
 */
export function toolResultProblem(
  declaration: Pick<ToolDeclaration, 'answer'>,
  result: ToolResult,
  run?: string,
): string | undefined {
  const answer = declaration.answer;
  if (answer.kind === 'text') return 'text' in result ? undefined : 'the declaration answers text';
  if (answer.kind === 'document') {
    if (!isToolDocuments(result)) return 'the declaration answers documents, a DocumentBundle';
    if (run !== undefined && result.ref !== run) return "a run's DocumentBundle has the run as its ref";
    return result.documents.every(doc => (answer.mediaTypes as readonly string[]).includes(doc.mediaType))
      ? undefined
      : 'a document is of a media type the declaration does not answer';
  }
  if (!('value' in result)) return 'the declaration answers a value';
  const shape = toolValueShape(answer.view, answer.schema);
  if (typeof shape === 'string') return 'the declaration of the value does not fit its view';
  return toolValueProblem(answer.view, shape, result.value);
}
