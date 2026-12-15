import { Type, type Static, type TSchema } from 'typebox';
import { SeriesSchema } from './presentation';

/**
 * The workbench profile of the connector protocol (D176 item 5): a connector holds short-lived **working material**
 * for a person (a file they handed the assistant, and a table Clew kept from a read too long to hand a model), and
 * answers questions about it with small results. Clew's database holds a reference that expires, never the material;
 * the whole of a file or a table never enters a model's context.
 *
 * A manifest declares it with the root field `workbench: { material, inspect, query, bars, lines }`, five of its own
 * reads, all `model: false` (Clew's assistant reaches them through its own tools, which never show a reference), and
 * the connector serves two routes of its own, which `protocol.ts` names: `POST /clew/workbench/put` (the bytes of one
 * item, named by the assertion's `material` claim) and `POST /clew/workbench/release` (erase one item or a whole
 * space). Every call is made as the person; an item belongs to the person who put it and to one **space**, Clew's key
 * for the working material of one conversation. A space or an item of another person does not exist to the caller.
 *
 * The engine behind the connector is its own matter. The connector in this repository (`connectors/workbench`) runs
 * its own instance of the tool runtime; Clew never speaks to that.
 *
 * Its own path in the package (`@clew/contracts/workbench`). Words a person reads are Swedish.
 */
const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });

/** The largest item one put may hold, in bytes: a file as handed in, or a table as JSON Lines. */
export const WORKBENCH_BYTES_MAX = 20 * 1024 * 1024;
/** The most items one space holds. */
export const WORKBENCH_ITEMS_MAX = 20;
/** The most rows of a read Clew keeps as one table. */
export const WORKBENCH_TABLE_ROWS_MAX = 50_000;
/** The most columns an inspection names, and a result has. */
export const WORKBENCH_COLUMNS_MAX = 200;
/** The most rows one query answers. A longer result is cut and says so. */
export const WORKBENCH_ROWS_MAX = 500;
/** The longest query, in characters. */
export const WORKBENCH_SQL_MAX = 10_000;
/** The most other items one query may join with the one it is asked of. */
export const WORKBENCH_JOINED_MAX = 4;
/** The file names a person may hand in, by their ending, lower case. */
export const WORKBENCH_FILE_ENDINGS = ['.csv', '.tsv', '.xlsx'] as const;
/** The media type of a table Clew puts: JSON Lines, one object per row, its keys the columns' names. */
export const WORKBENCH_TABLE_MEDIA = 'application/x-ndjson';

const SHA256 = '^[a-f0-9]{64}$';
/** No control character, no `/` and no `\`: a name is a label, never a path. */
const NAME = '^[^\\u0000-\\u001f\\u007f/\\\\]+$';

export const WorkbenchSpaceSchema = Type.String({
  pattern: '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$',
  description:
    "Clew's key for the working material of one conversation: a random UUID Clew makes before the first put. It is bound to the person of that first put; to anyone else it does not exist.",
});
export type WorkbenchSpace = Static<typeof WorkbenchSpaceSchema>;
export const WorkbenchRefSchema = Type.String({
  minLength: 1,
  maxLength: 80,
  pattern: '^[A-Za-z0-9][A-Za-z0-9._-]*$',
  description: "The connector's own key for one item. It holds within its space until the item expires or is released.",
});
export type WorkbenchRef = Static<typeof WorkbenchRefSchema>;
export const WorkbenchKindSchema = Type.Union([Type.Literal('file'), Type.Literal('table')], {
  description: '`file`: handed in by the person. `table`: rows of a read, put by Clew as JSON Lines.',
});
export type WorkbenchKind = Static<typeof WorkbenchKindSchema>;
const name = Type.String({
  minLength: 1,
  maxLength: 200,
  pattern: NAME,
  description:
    "What the person reads: a file's name as they handed it in, or for a table the title of the read and its system.",
});
const sheet = Type.String({
  minLength: 1,
  maxLength: 120,
  description: 'One sheet of a workbook, by its exact name. Without it the first sheet is meant.',
});

/** The `material` claim of the assertion on `POST /clew/workbench/put`: the only place the item is named. */
export const WorkbenchPutClaimSchema = object(
  {
    space: WorkbenchSpaceSchema,
    kind: WorkbenchKindSchema,
    name,
    mediaType: Type.String({ maxLength: 191, description: "The item's media type as Clew has it." }),
  },
  "The assertion's `material` claim on `POST /clew/workbench/put`. Take it from the verified assertion and nowhere else; the body is the bytes alone. A `file` is read by its name's ending (`.csv`, `.tsv`, `.xlsx`); a `table` is JSON Lines in UTF-8.",
);
export type WorkbenchPutClaim = Static<typeof WorkbenchPutClaimSchema>;

/** One item of working material, as the connector answers it: what it is, how large, and when it is gone. */
export const WorkbenchItemSchema = object(
  {
    ref: WorkbenchRefSchema,
    kind: WorkbenchKindSchema,
    name,
    size: Type.Integer({ minimum: 1, maximum: WORKBENCH_BYTES_MAX, description: 'The bytes taken.' }),
    sha256: Type.String({ pattern: SHA256, description: 'The SHA-256 of the bytes taken, lower-case hex.' }),
    rows: Type.Integer({ minimum: 0, description: 'The rows read, of the first sheet for a workbook.' }),
    columns: Type.Integer({ minimum: 0, maximum: WORKBENCH_COLUMNS_MAX, description: 'How many columns.' }),
    sheets: Type.Optional(
      Type.Array(sheet, { minItems: 1, maxItems: 20, description: "A workbook's sheets, in its order." }),
    ),
    expires: Type.String({ format: 'date-time', description: 'When the connector erases the item by itself.' }),
  },
  'One item of working material: its key, what the person reads of it, the bytes taken by size and SHA-256 (which Clew compares with what it sent), its rows and columns as read, and when it expires.',
);
export type WorkbenchItem = Static<typeof WorkbenchItemSchema>;
export const WorkbenchPutAnswerSchema = object(
  { item: WorkbenchItemSchema },
  'What `POST /clew/workbench/put` answers. A file that cannot be read as a table is refused with a Swedish message for the person, and nothing is kept.',
);
export type WorkbenchPutAnswer = Static<typeof WorkbenchPutAnswerSchema>;

/** The body of `POST /clew/workbench/release`: one item, or without `item` every item of the space. Answered 204. */
export const WorkbenchReleaseSchema = object(
  { space: WorkbenchSpaceSchema, item: Type.Optional(WorkbenchRefSchema) },
  'Erase one item now, or the whole space. An item or a space that is gone already is no error.',
);
export type WorkbenchRelease = Static<typeof WorkbenchReleaseSchema>;

/** The `material` read: what a space holds now. */
export const WorkbenchMaterialInputSchema = object({ space: WorkbenchSpaceSchema });
export const WorkbenchMaterialSchema = object(
  { items: Type.Array(WorkbenchItemSchema, { maxItems: WORKBENCH_ITEMS_MAX }) },
  'The items of the space that still exist, oldest first. A space that does not exist to the caller holds none.',
);
export type WorkbenchMaterial = Static<typeof WorkbenchMaterialSchema>;

const cell = Type.Union([Type.String({ maxLength: 4000 }), Type.Number(), Type.Boolean(), Type.Null()]);
const from = { space: WorkbenchSpaceSchema, item: WorkbenchRefSchema, sheet: Type.Optional(sheet) };

/** The `inspect` read: what one item's table looks like. */
export const WorkbenchInspectInputSchema = object(from);
export type WorkbenchInspectInput = Static<typeof WorkbenchInspectInputSchema>;
export const WorkbenchInspectionSchema = object(
  {
    name,
    sheet: Type.Optional(sheet),
    rows: Type.Integer({ minimum: 0 }),
    rejected: Type.Optional(Type.Integer({ minimum: 1, description: 'Rows that could not be read.' })),
    columns: Type.Array(
      object({
        name: Type.String({ minLength: 1, maxLength: 200 }),
        type: Type.String({
          minLength: 1,
          maxLength: 40,
          description: "The engine's type, such as VARCHAR or DOUBLE.",
        }),
        distinct: Type.Optional(Type.Integer({ minimum: 0 })),
        values: Type.Optional(
          Type.Array(Type.String({ maxLength: 200 }), {
            maxItems: 20,
            description: 'Every distinct value, when there are few.',
          }),
        ),
        min: Type.Optional(cell),
        max: Type.Optional(cell),
        examples: Type.Optional(Type.Array(Type.String({ maxLength: 200 }), { maxItems: 3 })),
        hint: Type.Optional(
          Type.String({ maxLength: 300, description: 'How to read the column as a number or a date in a query.' }),
        ),
      }),
      { maxItems: WORKBENCH_COLUMNS_MAX },
    ),
    sample: Type.Array(Type.Array(cell, { maxItems: WORKBENCH_COLUMNS_MAX }), {
      maxItems: 5,
      description: 'The first rows, each aligned with `columns`.',
    }),
  },
  'One table as read: its columns with their types and a short profile, and its first rows. In a query the item asked of is the table `t`.',
);
export type WorkbenchInspection = Static<typeof WorkbenchInspectionSchema>;

/** A query: one SELECT over the item, as the table `t`, and the items joined with it under their own names. */
const query = {
  ...from,
  with: Type.Optional(
    Type.Array(
      object({
        item: WorkbenchRefSchema,
        sheet: Type.Optional(sheet),
        as: Type.String({
          pattern: '^[a-z][a-z0-9_]{0,30}$',
          description: 'The name the item has in the query. Never `t`.',
        }),
      }),
      { maxItems: WORKBENCH_JOINED_MAX },
    ),
  ),
  sql: Type.String({
    minLength: 1,
    maxLength: WORKBENCH_SQL_MAX,
    description: 'One SELECT statement. Nothing else is run: no change, no second statement, no outside access.',
  }),
};
/**
 * A query that could not be run, in the engine's own words, for whoever wrote the query to mend it: answered in the
 * output, since a refusal's message is for the person. It may quote a value of the table, so it is material: never
 * logged, never in an audit row.
 */
const problem = object({ problem: Type.String({ minLength: 1, maxLength: 600 }) });
export const WorkbenchQueryInputSchema = object(query);
export type WorkbenchQueryInput = Static<typeof WorkbenchQueryInputSchema>;
export const WorkbenchResultSchema = Type.Union(
  [
    object({
      columns: Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { maxItems: WORKBENCH_COLUMNS_MAX }),
      rows: Type.Array(Type.Array(cell, { maxItems: WORKBENCH_COLUMNS_MAX }), { maxItems: WORKBENCH_ROWS_MAX }),
      truncated: Type.Optional(Type.Literal(true, { description: 'More rows matched than are answered.' })),
    }),
    problem,
  ],
  {
    description:
      "What the `query` read answers: the result's columns and rows, each row aligned with `columns`, or `{ problem }` for a query that could not be run.",
  },
);
export type WorkbenchResult = Static<typeof WorkbenchResultSchema>;

/**
 * The `bars` and `lines` reads: the same query drawn as comparable series (the `series` view, which draws a chart and
 * its data table). The result's first column names the categories, at most a hundred; every other column, at most six,
 * is a series of numbers. The two reads differ only in the chart their view declares.
 */
export const WorkbenchChartInputSchema = object({
  ...query,
  title: Type.String({ minLength: 1, maxLength: 200 }),
  unit: Type.Optional(Type.String({ maxLength: 24 })),
});
export type WorkbenchChartInput = Static<typeof WorkbenchChartInputSchema>;
export const WorkbenchChartSchema = Type.Union([object({ series: SeriesSchema }), problem], {
  description:
    "What the `bars` and `lines` reads answer: `{ series }`, drawn by the read's `series` view over the property `series`, or `{ problem }` for a query that could not be run or drawn.",
});
export type WorkbenchChart = Static<typeof WorkbenchChartSchema>;

/** Why a file cannot be handed in, in Swedish for the person, or nothing: checked alike by the browser and the server. */
export function workbenchFileProblem(file: { name: string; size: number }): string | undefined {
  const lower = file.name.toLowerCase();
  if (!WORKBENCH_FILE_ENDINGS.some(e => lower.endsWith(e) && lower.length > e.length))
    return 'Filen måste vara en tabell: CSV, TSV eller Excel (.xlsx).';
  if (file.size < 1) return 'Filen är tom.';
  if (file.size > WORKBENCH_BYTES_MAX) return `Filen är för stor. Högst ${WORKBENCH_BYTES_MAX / (1024 * 1024)} MB.`;
  if (file.name.length > 200 || !new RegExp(NAME).test(file.name)) return 'Filnamnet går inte att använda.';
  return undefined;
}
