// The workbench's contract (D176 item 5): the workbench profile of the connector protocol, mirrored from Clew's
// published contract (`packages/contracts/src/workbench.ts`) since a connector imports nothing of Clew's. A person's
// working material, a file they handed the assistant and a read Clew kept as a table, held for a few hours and asked
// small questions of. connector.mjs holds the handlers.

export const CONNECTOR = 'workbench';

/** The largest item one put may hold, in bytes: a file as handed in, or a table as JSON Lines. */
export const BYTES_MAX = 20 * 1024 * 1024;
/** The most items one space holds. */
export const ITEMS_MAX = 20;
/** The most rows of a read Clew keeps as one table. */
export const TABLE_ROWS_MAX = 50_000;
/** The most columns an inspection names, and a result has. */
export const COLUMNS_MAX = 200;
/** The most rows one query answers. A longer result is cut and says so. */
export const ROWS_MAX = 500;
/** The longest query, in characters. */
export const SQL_MAX = 10_000;
/** The most other items one query may join with the one it is asked of. */
export const JOINED_MAX = 4;
/** The longest `problem`, in characters: the engine's message for whoever wrote the query. */
export const PROBLEM_MAX = 600;
/** The most categories and series of a chart (Clew's `Series`). */
export const CATEGORIES_MAX = 100;
export const SERIES_MAX = 6;
/** The file names a person may hand in, by their ending, lower case. */
export const FILE_ENDINGS = ['.csv', '.tsv', '.xlsx'];
/** The media type of a table Clew puts: JSON Lines, one object per row, its keys the columns' names. */
export const TABLE_MEDIA = 'application/x-ndjson';

/** Clew's key for one conversation's working material: a random UUID, lower case. */
export const SPACE = '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$';
/** The connector's own key for one item. Here it is always a lower-case UUID. */
export const REF = '^[A-Za-z0-9][A-Za-z0-9._-]*$';
/** No control character, no `/` and no `\`: a name is a label, never a path. */
export const NAME = '^[^\\u0000-\\u001f\\u007f/\\\\]+$';
export const ALIAS = '^[a-z][a-z0-9_]{0,30}$';

const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const space = { type: 'string', pattern: SPACE };
const ref = { type: 'string', minLength: 1, maxLength: 80, pattern: REF };
const kind = { enum: ['file', 'table'] };
const name = { type: 'string', minLength: 1, maxLength: 200, pattern: NAME };
const sheet = { type: 'string', minLength: 1, maxLength: 120 };
const cell = {
  anyOf: [{ type: 'string', maxLength: 4000 }, { type: 'number' }, { type: 'boolean' }, { type: 'null' }],
};
const problem = { type: 'string', minLength: 1, maxLength: PROBLEM_MAX };

export const itemSchema = object(
  {
    ref,
    kind,
    name,
    size: { type: 'integer', minimum: 1, maximum: BYTES_MAX },
    sha256: { type: 'string', pattern: '^[a-f0-9]{64}$' },
    rows: { type: 'integer', minimum: 0 },
    columns: { type: 'integer', minimum: 0, maximum: COLUMNS_MAX },
    sheets: { type: 'array', items: sheet, minItems: 1, maxItems: 20 },
    expires: { type: 'string', format: 'date-time' },
  },
  ['ref', 'kind', 'name', 'size', 'sha256', 'rows', 'columns', 'expires'],
);

const from = { space, item: ref, sheet };
const query = {
  ...from,
  with: {
    type: 'array',
    maxItems: JOINED_MAX,
    items: object({ item: ref, sheet, as: { type: 'string', pattern: ALIAS } }, ['item', 'as']),
  },
  sql: { type: 'string', minLength: 1, maxLength: SQL_MAX },
};

const material = {
  name: 'workbench.material',
  kind: 'read',
  title: 'Arbetsmaterial',
  description:
    'Filerna och tabellerna i ett samtals arbetsmaterial: namn, storlek, rader, kolumner och när de tas bort.',
  model: false,
  scope: {},
  input: object({ space }),
  output: object({ items: { type: 'array', items: itemSchema, maxItems: ITEMS_MAX } }),
};

const inspect = {
  name: 'workbench.inspect',
  kind: 'read',
  title: 'Granska en tabell',
  description:
    'Hur en fil eller tabell i arbetsmaterialet ser ut: kolumnerna med typ och några värden, och de första raderna.',
  model: false,
  scope: {},
  input: object(from, ['space', 'item']),
  output: object(
    {
      name,
      sheet,
      rows: { type: 'integer', minimum: 0 },
      rejected: { type: 'integer', minimum: 1 },
      columns: {
        type: 'array',
        maxItems: COLUMNS_MAX,
        items: object(
          {
            name: { type: 'string', minLength: 1, maxLength: 200 },
            type: { type: 'string', minLength: 1, maxLength: 40 },
            distinct: { type: 'integer', minimum: 0 },
            values: { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 20 },
            min: cell,
            max: cell,
            examples: { type: 'array', items: { type: 'string', maxLength: 200 }, maxItems: 3 },
            hint: { type: 'string', maxLength: 300 },
          },
          ['name', 'type'],
        ),
      },
      sample: { type: 'array', maxItems: 5, items: { type: 'array', items: cell, maxItems: COLUMNS_MAX } },
    },
    ['name', 'rows', 'columns', 'sample'],
  ),
};

const queryRead = {
  name: 'workbench.query',
  kind: 'read',
  title: 'Fråga en tabell',
  description:
    'Svarar på en fråga i SQL, en SELECT, över en fil eller tabell i arbetsmaterialet och de som fogas till den. Högst 500 rader.',
  model: false,
  scope: {},
  input: object(query, ['space', 'item', 'sql']),
  output: {
    type: 'object',
    properties: {
      columns: { type: 'array', maxItems: COLUMNS_MAX, items: { type: 'string', minLength: 1, maxLength: 200 } },
      rows: { type: 'array', maxItems: ROWS_MAX, items: { type: 'array', items: cell, maxItems: COLUMNS_MAX } },
      truncated: { const: true },
      problem,
    },
    anyOf: [{ required: ['columns', 'rows'] }, { required: ['problem'] }],
    additionalProperties: false,
  },
};

/** The `bars` and `lines` reads: the same query drawn as Clew's `series` view, as bars or as lines over time. */
const chart = (capability, title, description, drawn) => ({
  name: capability,
  kind: 'read',
  title,
  description,
  model: false,
  scope: {},
  input: object(
    {
      ...query,
      title: { type: 'string', minLength: 1, maxLength: 200 },
      unit: { type: 'string', maxLength: 24 },
    },
    ['space', 'item', 'sql', 'title'],
  ),
  // The series is Clew's own payload (`Series`), checked against Clew's published schema where it is drawn.
  output: {
    type: 'object',
    properties: { series: { type: 'object' }, problem },
    anyOf: [{ required: ['series'] }, { required: ['problem'] }],
    additionalProperties: false,
  },
  view: { kind: 'series', body: 'series', chart: drawn },
});
const bars = chart(
  'workbench.bars',
  'Stapeldiagram',
  'En fråga över arbetsmaterialet ritad som staplar: första kolumnen ger kategorierna, varje annan kolumn en serie tal.',
  'bar',
);
const lines = chart(
  'workbench.lines',
  'Linjediagram',
  'En fråga över arbetsmaterialet ritad som linjer över tid: första kolumnen ger tiden, varje annan kolumn en serie tal.',
  'line',
);

/** The profile's five reads, by their part in it. */
export const READS = {
  material: material.name,
  inspect: inspect.name,
  query: queryRead.name,
  bars: bars.name,
  lines: lines.name,
};

export const manifest = {
  protocol: 1,
  id: CONNECTOR,
  kind: 'passthrough',
  source: 'Räknebordet',
  areas: [],
  uses: [],
  scan: false,
  capabilities: [material, inspect, queryRead, bars, lines],
  // The workbench profile (D176 item 5): these five reads, and the routes `POST /clew/workbench/put` and
  // `POST /clew/workbench/release`.
  workbench: { ...READS },
};
