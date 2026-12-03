// The communication fixture's contract (D21, D38): the municipality's notices and the person's read receipts. The system
// it stands for is an internal communication system; no vendor is named (D52). connector.mjs holds the handlers.

export const CONNECTOR = 'communication';

const string = { type: 'string' };
const integer = { type: 'integer' };
const boolean = { type: 'boolean' };
const object = (properties, required = Object.keys(properties)) => ({
  type: 'object',
  properties,
  required,
  additionalProperties: false,
});
const array = items => ({ type: 'array', items });
const empty = object({});

export const executeResult = object(
  {
    headline: string,
    rows: array(
      object({
        ref: string,
        label: string,
        outcome: { enum: ['done', 'failed', 'unknown', 'skipped'] },
        detail: string,
      }),
    ),
    undoCapability: string,
    undoMinutes: integer,
    undoInput: {},
  },
  ['headline', 'rows'],
);
const deduplicated = { strategy: 'deduplicated', retentionSeconds: 86400, lookup: 'communication.lookup' };
const everyone = {};

const notices = {
  name: 'communication.notices',
  kind: 'read',
  title: 'Viktigt nu',
  description: 'Meddelanden från kommunen som kräver läskvitto, och om den inloggade kvitterat.',
  model: true,
  scope: everyone,
  input: empty,
  output: object({
    rows: array(object({ ref: string, title: string, requiresReceipt: boolean, acknowledged: boolean })),
  }),
  // The view (D38): the notices as a list that says which still need the person's receipt: one status badge whose word
  // is the field's label ("Kvitterad", "Inte kvitterad"), in warning only for the receipt still owed (D71).
  view: {
    kind: 'list',
    title: 'title',
    ref: 'ref',
    noun: { one: 'meddelande', other: 'meddelanden' },
    empty: 'Inga meddelanden just nu.',
    fields: [
      { key: 'title', label: 'Titel' },
      { key: 'acknowledged', label: 'Kvitterad', format: 'status', tones: { false: 'warn' } },
    ],
  },
};

const acknowledge = {
  name: 'communication.acknowledge',
  kind: 'execute',
  title: 'Jag har läst',
  description: 'Kvitterar ett meddelande.',
  model: false,
  scope: everyone,
  execution: deduplicated,
  input: object({ refs: array({ type: 'string', pattern: '^communication:notice:' }) }),
  output: executeResult,
};

// The news profile (D112): every notice is news the person may read, newest first. One the system shows in full has
// its `link`, and leaves Clew there; the others open in Clew with their text. Clew joins this with every other news
// source as `clew.news`, Hem's "Nyheter" and "Alla nyheter".
const news = {
  name: 'communication.news',
  kind: 'read',
  title: 'Nyheter',
  description:
    'Kommunens nyheter som den inloggade får läsa: rubrik, avsändare, när de publicerades och länk till hela texten.',
  model: false,
  scope: everyone,
  input: empty,
  output: object({
    rows: array(
      object(
        {
          ref: string,
          title: string,
          sender: string,
          publishedAt: { type: 'string', format: 'date-time' },
          link: { type: 'string', pattern: '^https://' },
        },
        ['ref', 'title', 'sender', 'publishedAt'],
      ),
    ),
  }),
  view: {
    kind: 'list',
    title: 'title',
    ref: 'ref',
    open: { capability: 'communication.newsItem', title: 'Nyhet', params: { ref: 'ref' } },
    noun: { one: 'nyhet', other: 'nyheter' },
    empty: 'Inga nyheter just nu.',
    fields: [
      { key: 'title', label: 'Rubrik' },
      { key: 'sender', label: 'Avsändare' },
      { key: 'publishedAt', label: 'Publicerad', format: 'date' },
    ],
  },
};

const newsItem = {
  name: 'communication.newsItem',
  kind: 'read',
  title: 'Nyhet',
  description: 'En nyhet med sin text, som den inloggade får läsa.',
  model: false,
  scope: everyone,
  input: object({ ref: { type: 'string', minLength: 1, maxLength: 200 } }),
  output: object({ ref: string, title: string, sender: string, publishedAt: string, body: string }),
  view: {
    kind: 'detail',
    title: 'title',
    fields: [
      { key: 'sender', label: 'Avsändare' },
      { key: 'publishedAt', label: 'Publicerad', format: 'instant' },
      { key: 'body', label: 'Text' },
    ],
  },
};

// A notice in full (D111 rule 8): the address the system shows it at, for the work item's link out ("Läs hela
// nyheten", `target: 'link'` on the draft's read). A notice without one has nothing more than its text.
const open = {
  name: 'communication.open',
  kind: 'read',
  title: 'Läs hela nyheten',
  description: 'Länk till meddelandet i sin helhet i kommunikationssystemet.',
  model: false,
  scope: everyone,
  input: object({ ref: { type: 'string', pattern: '^communication:notice:' } }),
  output: object({ url: string }),
};

// The tools profile (D166): three reads, named in the manifest's `tools`. The tools themselves are listed per person at
// the time of asking (tools.mjs), so a tool added or changed here is no change to the manifest. None is offered to the
// model: Clew's model knows a tool by its name and description from the listing, and never starts or reads one.
export const TOOL_READS = {
  list: 'communication.tools',
  describe: 'communication.tool',
  result: 'communication.toolResult',
};
const key = { type: 'string', minLength: 1, maxLength: 200 };
// The answers have the profile's own shapes, which Clew checks them against (SourceToolsOutput, ToolDeclaration and
// ToolResult in the published schema), so each output names its keys and leaves their shapes to the profile. These
// reads are never drawn as a view: nothing here is a field a person reads in a panel.
const toolsList = {
  name: TOOL_READS.list,
  kind: 'read',
  title: 'Verktyg',
  description: 'Verktygen i Kommunikation som den inloggade kan använda.',
  model: false,
  scope: everyone,
  input: empty,
  output: { type: 'object', required: ['tools'], description: 'A SourceToolsOutput (D166).' },
};
const toolDescribe = {
  name: TOOL_READS.describe,
  kind: 'read',
  title: 'Verktygets formulär',
  description: 'Ett verktygs formulär och vad det svarar med.',
  model: false,
  scope: everyone,
  input: object({ tool: key }),
  output: {
    type: 'object',
    required: ['ref', 'version', 'name', 'model', 'kept', 'fields', 'files', 'answer'],
    description: 'A ToolDeclaration (D166).',
  },
};
const toolResult = {
  name: TOOL_READS.result,
  kind: 'read',
  title: 'Resultat',
  description: 'Resultatet av en körning av ett verktyg: en text eller ett dokument.',
  model: false,
  scope: everyone,
  input: object({ run: key }),
  // A text, or a DocumentBundle (D79) whose ref is the run; this connector answers no `value`.
  output: {
    type: 'object',
    anyOf: [{ required: ['text'] }, { required: ['ref', 'revision', 'title', 'documents'] }],
    description: 'A ToolResult (D166): `{ text }` or a DocumentBundle.',
  },
};

const lookup = {
  name: 'communication.lookup',
  kind: 'read',
  title: 'Läs tillbaka en åtgärd',
  description: 'Om ett läskvitto med ett givet operations-id finns registrerat, och vad det gav.',
  model: false,
  scope: everyone,
  input: object({ operationId: { type: 'string', minLength: 1, maxLength: 200 } }),
  output: object({ found: boolean, result: executeResult }, ['found']),
};

export const manifest = {
  protocol: 1,
  id: CONNECTOR,
  kind: 'passthrough',
  source: 'Kommunikation',
  uses: [],
  scan: true,
  areas: [
    {
      id: 'important-now',
      title: 'Viktigt nu',
      icon: 'bell',
      roles: ['manager', 'employee'],
      standing: ['communication.notices'],
      schedules: [{ label: 'Nya meddelanden som kräver läskvitto', when: 'Direkt när de publiceras' }],
      figure: true,
    },
  ],
  capabilities: [notices, acknowledge, news, newsItem, open, lookup, toolsList, toolDescribe, toolResult],
  // A tool's document comes back through the document route (D79, D166 item 10).
  documents: true,
  tools: { ...TOOL_READS },
};
