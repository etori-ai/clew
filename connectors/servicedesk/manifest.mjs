// The service desk connector's contract (D21, D38, D123, D151): what the asking person ordered or reported and waits
// for, one such request with its free text, a comment the person adds to one of their requests from its page (D137), an
// order placed for a person from the desk's catalogue with what it will do, the equipment the desk has registered to a
// person, the errands a person handles as one of the desk's staff (D89), and a fault report the assistant prepares and
// the person sends. The system it stands for is a municipality's IT service desk; no vendor is named here (D52).
// connector.mjs holds the handlers, desk.mjs the source port and the one mapping to these rows.

export const CONNECTOR = 'servicedesk';
export const SOURCE = 'IT-servicedesken';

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
const calendarDay = { type: 'string', pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 };
const instant = { type: 'string', format: 'date-time', maxLength: 40 };
/** A person's user name as the directory spells it (D97): the key Clew asks with. */
const userName = { type: 'string', minLength: 1, maxLength: 256 };

/** The most keys one call about people takes (D97). */
export const KEYS_MAX = 200;
/** Who a read or an order about a person answers for (D117): the caller, and a manager's direct reports. Never a colleague. */
export const ADMITS = ['self', 'managed'];

/**
 * `request:servicedesk:<the desk's number or id of the case>` (D123). Clew treats it as opaque. The fixture's numbers
 * are `SD-` and digits; another desk's are its own, so the pattern is as wide as an id can be.
 */
export const requestRefPattern = '^request:servicedesk:[A-Za-z0-9-]{1,80}$';
/** `errand:servicedesk:<the same>` (D89): the same case as the person who handles it meets it. */
export const errandRefPattern = '^errand:servicedesk:[A-Za-z0-9-]{1,80}$';
/** The shared state of an errand (D89): what lets lists from several case systems be ordered together. */
export const ERRAND_STATES = ['new', 'active', 'waiting-on-me', 'waiting-on-others', 'closed'];
/** Where a request stands, seen from the person who waits (D123): whose move it is. */
export const STATES = ['waiting-on-me', 'new', 'active', 'closed'];

/**
 * What can be ordered from the desk's catalogue through Clew, in the person's words. The value is the order's input; the
 * desk's own category, the group that handles it and how long it takes are the desk's (fixture.mjs).
 */
export const CATALOGUE = [
  { value: 'laptop', label: 'Bärbar dator' },
  { value: 'phone', label: 'Mobiltelefon' },
  { value: 'access-card', label: 'Passerkort' },
  { value: 'system-access', label: 'Behörighet till ett system' },
];

/** The protocol's RequestRow (D123), written out: a connector does not import the repository. */
const requestRow = {
  ref: { type: 'string', minLength: 1, maxLength: 200, pattern: requestRefPattern },
  label: { type: 'string', minLength: 1, maxLength: 200 },
  state: { type: 'string', enum: STATES },
  status: { type: 'string', minLength: 1, maxLength: 80 },
  since: instant,
  expectedAt: { anyOf: [calendarDay, instant] },
  link: { type: 'string', maxLength: 1000, pattern: '^https?://[^\\s]+$' },
};
const requiredRow = ['ref', 'label', 'state', 'status', 'since'];
const text = maxLength => ({ type: 'string', minLength: 1, maxLength });
/** The longest comment the person may add to a request (D137). */
export const COMMENT_MAX = 1000;

// The shared state (`state`) is a code for Clew to order by: Clew's combined list says it in its own words (D123 item
// 6). The desk's own views draw the desk's own word for it, `status`, so none of them shows a code.
/** What a row opens: one request, in the panel. */
export const REQUEST_TITLE = 'Beställning eller felanmälan';

// The requests profile (D123): what the person ordered or reported, by number and type only. Clew asks every such read
// in the person's scope as `clew.requests` and shows that list; this one is never offered to the model beside it.
const requests = {
  name: 'servicedesk.requests',
  kind: 'read',
  title: 'Mina beställningar i IT-servicedesken',
  description:
    'Det personen har beställt eller felanmält i IT-servicedesken: nummer, typ, status och när det beräknas klart. Även det som är stängt, sist. Aldrig rubrik, beskrivning eller namn.',
  model: true,
  scope: {},
  input: empty,
  output: object({ rows: { type: 'array', maxItems: 500, items: object(requestRow, requiredRow) } }),
  view: {
    kind: 'list',
    title: 'label',
    ref: 'ref',
    modelReads: 'summary',
    noun: { one: 'beställning eller felanmälan', other: 'beställningar och felanmälningar' },
    empty: 'Du har inga beställningar eller felanmälningar i IT-servicedesken.',
    open: { capability: 'servicedesk.request', title: REQUEST_TITLE, params: { ref: 'ref' } },
    fields: [
      { key: 'label', label: 'Beställning eller felanmälan' },
      { key: 'status', label: 'Status' },
      { key: 'expectedAt', label: 'Beräknas klar', format: 'date' },
      { key: 'since', label: 'Registrerad', format: 'date' },
    ],
  },
};

// One request with its free text, read live for the panel: the person's own only. Never a tool: the text is the
// person's and the desk's.
const request = {
  name: 'servicedesk.request',
  kind: 'read',
  title: REQUEST_TITLE,
  description:
    'En beställning eller felanmälan som personen själv har gjort, med rubrik, beskrivning och det servicedesken senast skrev.',
  model: false,
  scope: {},
  input: object({ ref: { type: 'string', pattern: requestRefPattern, maxLength: 200 } }),
  output: object(
    {
      ...requestRow,
      group: text(120),
      title: text(200),
      // Its history, the person's comments in it (desk.mjs, `HISTORY_MAX`).
      description: text(12000),
      latest: text(1000),
    },
    // The group is the desk's to name: a desk that names none for a case shows none.
    [...requiredRow, 'title'],
  ),
  view: {
    kind: 'detail',
    title: 'label',
    fields: [
      { key: 'status', label: 'Status' },
      { key: 'expectedAt', label: 'Beräknas klar', format: 'date' },
      { key: 'since', label: 'Registrerad', format: 'date' },
      { key: 'group', label: 'Handläggs av' },
      // The case's own words are read in the page's column, the facts beside them.
      { key: 'title', label: 'Rubrik', format: 'long-text' },
      { key: 'description', label: 'Beskrivning och kommentarer', format: 'long-text' },
      { key: 'latest', label: 'Senast från servicedesken', format: 'long-text' },
      { key: 'link', label: 'Öppna i IT-servicedesken', format: 'link' },
    ],
  },
};

// ---- The errands a person handles (D35, D89): the desk's own staff. ----

const errandRow = {
  ref: { type: 'string', pattern: errandRefPattern, maxLength: 200 },
  label: string,
  state: { type: 'string', enum: ERRAND_STATES },
  status: string,
  waitingOn: string,
  since: string,
  area: string,
  link: string,
};
const requiredErrandRow = ['ref', 'label', 'state', 'status', 'since', 'area'];
// Only the person the errand waits on is given a tone; every other value stays neutral.
const waitingOnField = { key: 'waitingOn', label: 'Väntar på', format: 'status', tones: { Dig: 'warn' } };

// The errands a person handles: assigned to them, or waiting unassigned in a group they belong to. The name is the
// errand profile's: Clew lists every connector's `<id>.errands` together as `clew.errands`, and that list is the one a
// person sees. The profile's `view` is taken, since Clew's list says it to every system, but what a person reported
// to the desk is a request (`servicedesk.requests`), so `reported` answers no rows here.
const errands = {
  name: 'servicedesk.errands',
  kind: 'read',
  title: 'Ärenden i IT-servicedesken',
  description:
    'Öppna ärenden i IT-servicedesken som personen handlägger: tilldelade personen eller väntande i personens grupp. Ärendenummer, typ, status och grupp; aldrig rubrik, beskrivning eller parter.',
  model: true,
  scope: {},
  input: {
    type: 'object',
    properties: { view: { type: 'string', enum: ['assigned', 'reported'] } },
    additionalProperties: false,
  },
  output: {
    type: 'object',
    properties: {
      rows: { type: 'array', items: { type: 'object', properties: errandRow, required: requiredErrandRow } },
    },
    required: ['rows'],
  },
  view: {
    kind: 'list',
    title: 'label',
    ref: 'ref',
    open: { capability: 'servicedesk.errand', title: 'Ärende', params: { ref: 'ref' } },
    modelReads: 'summary',
    noun: { one: 'ärende', other: 'ärenden' },
    empty: 'Du har inga öppna ärenden här.',
    fields: [
      { key: 'label', label: 'Ärende' },
      { key: 'status', label: 'Status' },
      waitingOnField,
      { key: 'area', label: 'Område' },
      { key: 'since', label: 'Senast ändrat', format: 'date' },
    ],
  },
};

// One errand the person handles, with the reporter's own text, read live. Never a tool: the text may name anyone.
const errand = {
  name: 'servicedesk.errand',
  kind: 'read',
  title: 'Ärende',
  description:
    'Ett ärende som personen handlägger, med rubrik och beskrivning, läst direkt från IT-servicedesken för personen som öppnar det.',
  model: false,
  scope: {},
  input: object({ ref: { type: 'string', pattern: errandRefPattern, maxLength: 200 } }),
  output: {
    type: 'object',
    properties: { ...errandRow, title: string, description: string },
    required: requiredErrandRow,
  },
  view: {
    kind: 'detail',
    title: 'label',
    fields: [
      { key: 'status', label: 'Status' },
      waitingOnField,
      { key: 'area', label: 'Område' },
      { key: 'since', label: 'Senast ändrat', format: 'date' },
      { key: 'title', label: 'Rubrik', format: 'long-text' },
      { key: 'description', label: 'Beskrivning', format: 'long-text' },
      { key: 'link', label: 'Öppna i IT-servicedesken', format: 'link' },
    ],
  },
};

/** A comment's input: the request it is on, by the ref the request's read takes, and what the person writes. */
const commentInput = object({
  ref: { type: 'string', pattern: requestRefPattern, maxLength: 200, description: 'Beställningen eller felanmälan.' },
  text: { type: 'string', minLength: 1, maxLength: COMMENT_MAX, description: 'Kommentaren till servicedesken.' },
});

/** What every execute answers (the protocol's ExecuteResult), read back row by row. */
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
/** What an `effect` read answers (D112, the protocol's EffectOutput): what a write will do where, without writing. */
const effectOutput = object(
  {
    rows: {
      type: 'array',
      minItems: 1,
      maxItems: 10,
      items: object(
        {
          label: { type: 'string', minLength: 1, maxLength: 200 },
          detail: { type: 'string', maxLength: 400 },
          source: { type: 'string', minLength: 1, maxLength: 80 },
        },
        ['label'],
      ),
    },
    undoMinutes: { type: 'integer', minimum: 1, maximum: 1440 },
  },
  ['rows'],
);
/** Every write is deduplicated by Clew's approved operation id and read back through `servicedesk.lookup` (D45). */
const deduplicated = { strategy: 'deduplicated', retentionSeconds: 86400, lookup: 'servicedesk.lookup' };

/** An order's input: the person it is for by user name, what from the catalogue, and an optional message to the desk. */
const orderInput = object(
  {
    person: { ...userName, description: 'Användarnamnet på den som beställningen gäller.' },
    item: { type: 'string', enum: CATALOGUE.map(c => c.value), description: 'Vad som beställs ur katalogen.' },
    note: { type: 'string', maxLength: 1000, description: 'Ett meddelande till servicedesken.' },
  },
  ['person', 'item'],
);

// An action about a person (D97): "Beställ från IT-servicedesken" in the person's menu, for the person themself or, for
// a manager, someone who reports to them (D117). The desk records the order as the caller's, for the person by key.
const order = {
  name: 'servicedesk.order',
  kind: 'execute',
  title: 'Beställ från IT-servicedesken',
  description:
    'Lägger en beställning ur IT-servicedeskens katalog åt dig själv eller åt en medarbetare du är chef för. Beställningen blir din och följs tills servicedesken har levererat.',
  model: false,
  scope: {},
  about: { entity: 'person', param: 'person' },
  person: { admits: ADMITS },
  execution: deduplicated,
  input: orderInput,
  output: executeResult,
  // The dialog (D112): what to order, and a message the person may add; then what the desk will do.
  asks: [
    { kind: 'choice', property: 'item', label: 'Vad', required: true, options: CATALOGUE },
    { kind: 'long-text', property: 'note', label: 'Meddelande till servicedesken', required: false },
  ],
  effect: 'servicedesk.orderEffect',
};

// What servicedesk.order will do with the same input, checked as the order checks it and written nowhere (D112). It
// names what the order names and admits what the order admits, without saying so (D117).
const orderEffect = {
  name: 'servicedesk.orderEffect',
  kind: 'read',
  title: 'Det här händer när beställningen läggs',
  description: 'Vad en beställning gör i IT-servicedesken, utan att något skrivs.',
  model: false,
  scope: {},
  input: orderInput,
  output: effectOutput,
};

// An action about one record (D137): "Lägg till en kommentar" on the page of a request the person made, which Clew
// opens with `servicedesk.request` and its `ref`. Clew fills `ref` from that page and asks for the text; the desk takes a
// comment on the caller's own request only, and the request's read shows it afterwards.
const comment = {
  name: 'servicedesk.comment',
  kind: 'execute',
  title: 'Lägg till en kommentar',
  description:
    'Lägger till din kommentar på beställningen eller felanmälan i IT-servicedesken, där handläggarna ser den. Bara på det du själv har beställt eller felanmält.',
  model: false,
  scope: {},
  about: { record: 'servicedesk.request', params: { ref: 'ref' } },
  execution: deduplicated,
  input: commentInput,
  output: executeResult,
  asks: [{ kind: 'long-text', property: 'text', label: 'Kommentar', required: true }],
  effect: 'servicedesk.commentEffect',
};

// What servicedesk.comment will do with the same input, checked as the comment checks it and written nowhere (D112).
const commentEffect = {
  name: 'servicedesk.commentEffect',
  kind: 'read',
  title: 'Det här händer när kommentaren läggs till',
  description: 'Vad en kommentar gör i IT-servicedesken, utan att något skrivs.',
  model: false,
  scope: {},
  input: commentInput,
  output: effectOutput,
};

// ---- Reporting a fault. The assistant prepares, the person sends. ----

// As little as possible is asked: what is wrong. The computer's name and the place are there for who wants to say them,
// and the desk's own staff give the case its category.
const faultProperties = {
  about: {
    type: 'string',
    enum: ['own-computer', 'other-computer', 'not-computer'],
    description:
      'Om felet gäller personens egen dator ("min dator", "datorn"), en annan dator (en kollegas, en lånedator) eller inte en dator (program, inloggning, skrivare, telefon, nätverk). Ange det varje gång du anropar verktyget.',
  },
  problem: {
    type: 'string',
    maxLength: 4000,
    description:
      'Vad som inte fungerar, med personens egna ord, och det personen har sagt om vilken sak det gäller, vems den är, rum eller våning. Utelämna om personen bara har sagt vilken sak det gäller, var den finns eller att den ska felanmälas: det säger inte vad som är fel, så fråga.',
  },
  computer: {
    type: 'string',
    maxLength: 80,
    description:
      'Datornamnet, som står på en etikett på datorn. Bara när felet gäller en dator. Utelämna om personen inte har sagt det, och gissa aldrig. IT-servicedesken fyller i personens egen dator, eller säger vilka personen har att välja mellan. Gäller det en annan dator, eller fyllde servicedesken inte i något: fråga en gång efter datornamnet. Personen får hoppa över det.',
  },
  place: {
    type: 'string',
    maxLength: 200,
    description:
      'Platsen, om personen själv har sagt den: namnet på huset, skolan eller arbetsplatsen, eller gatuadressen, och inget mer. Aldrig enheten eller avdelningen personen är anställd på. Fråga aldrig efter platsen.',
  },
};
const faultInput = {
  type: 'object',
  properties: {
    problem: { type: 'string', minLength: 1, maxLength: 4000 },
    computer: { type: 'string', minLength: 1, maxLength: 80 },
    place: { type: 'string', minLength: 1, maxLength: 200 },
    // Whom the desk contacts about the case (D165): filled in with the person themselves, theirs to change.
    contactName: { type: 'string', minLength: 1, maxLength: 120 },
    contactPhone: { type: 'string', minLength: 1, maxLength: 40 },
    contactEmail: { type: 'string', minLength: 1, maxLength: 254 },
  },
  required: ['problem'],
  additionalProperties: false,
};

// A propose the model may call: it writes nothing and answers a work item whose one button sends the report. Clew
// starts that item, and shows what the assistant was told as a draft of the answers the person can change. `about` is
// the assistant's alone and is nothing the form asks: it decides whether the person's own computer is suggested.
const reportFault = {
  name: 'servicedesk.reportFault',
  kind: 'propose',
  title: 'Felanmäl IT',
  description:
    'Förbereder en felanmälan till IT som utkast. Gäller felet en annan dator än personens egen: fråga efter datornamnet. Aldrig för fel i lokaler (lampa, lås, värme): säg att det anmäls på annat håll.',
  model: true,
  scope: {},
  input: { type: 'object', properties: faultProperties, additionalProperties: false },
  output: {
    type: 'object',
    properties: {
      topic: string,
      area: string,
      title: string,
      summary: string,
      reason: string,
      items: { type: 'array', items: { type: 'object' } },
      actions: { type: 'array', items: { type: 'object' } },
    },
    required: ['topic', 'area', 'title', 'summary', 'reason', 'items', 'actions'],
  },
};

// The write. Never a tool: it runs only when the person has decided. A desk may have no way to tell a repeated create
// from a new one, so Clew never repeats it by itself (`manual`).
const createCase = {
  name: 'servicedesk.createCase',
  kind: 'execute',
  title: 'Skicka felanmälan',
  description: 'Skapar ett ärende i IT-servicedesken med personen som anmälare.',
  model: false,
  scope: {},
  execution: { strategy: 'manual' },
  effect: 'servicedesk.createEffect',
  asks: [
    { kind: 'long-text', property: 'problem', label: 'Vad är fel?', required: true },
    { kind: 'text', property: 'computer', label: 'Datornamn, om det gäller en dator', required: false },
    { kind: 'text', property: 'place', label: 'Plats', required: false, search: 'servicedesk.places' },
    { kind: 'text', property: 'contactName', label: 'Kontaktperson', required: false },
    { kind: 'text', property: 'contactPhone', label: 'Telefonnummer', required: false },
    { kind: 'text', property: 'contactEmail', label: 'E-postadress', required: false },
  ],
  input: faultInput,
  output: executeResult,
};

// What the write will do, for exactly the input it would get, without writing anything: "Det här händer".
const createEffect = {
  name: 'servicedesk.createEffect',
  kind: 'read',
  title: 'Vad felanmälan gör',
  description: 'Vad som skapas i IT-servicedesken när felanmälan skickas.',
  model: false,
  scope: {},
  input: faultInput,
  output: effectOutput,
};

// The desk's places that match what the person has written, for the place of a fault report (D163). Never a tool: Clew
// asks it while the person writes, and once for a place the assistant has passed on.
const places = {
  name: 'servicedesk.places',
  kind: 'read',
  title: 'Sök plats',
  description: 'Platser i IT-servicedesken vars namn, beskrivning eller adress stämmer med det som skrivs.',
  model: false,
  scope: {},
  input: object({ query: { type: 'string', minLength: 1, maxLength: 200 } }),
  output: object(
    {
      options: {
        type: 'array',
        maxItems: 25,
        items: object({ value: { type: 'string', maxLength: 200 }, label: { type: 'string', maxLength: 120 } }),
      },
      more: { const: true },
    },
    ['options'],
  ),
};

const lookup = {
  name: 'servicedesk.lookup',
  kind: 'read',
  title: 'Läs tillbaka en åtgärd',
  description: 'Om en åtgärd med ett givet operations-id finns i IT-servicedeskens logg, och vad den gav.',
  model: false,
  scope: {},
  input: object({ operationId: { type: 'string', minLength: 1, maxLength: 200 } }),
  output: object({ found: boolean, result: executeResult }, ['found']),
};

const devices = { one: 'enhet', other: 'enheter' };
// About a person (D97): a section on the opened person, one row per key the desk knows, the count of what is registered
// to them and of what is ordered for them and not yet delivered; the row opens the equipment itself. Read about oneself,
// every such order counts; read by anyone else (a manager), only the orders someone else placed on the person's behalf,
// never what the person ordered for themself.
const person = {
  name: 'servicedesk.person',
  kind: 'read',
  title: 'IT-utrustning',
  description:
    'Enheter som IT-servicedesken har registrerade på personen, och beställningar till personen som inte är levererade. Om någon annan räknas bara det andra har beställt åt personen.',
  model: false,
  scope: {},
  about: { entity: 'person' },
  person: { admits: ADMITS },
  input: object({ keys: { type: 'array', items: userName, maxItems: KEYS_MAX } }),
  output: object({
    rows: {
      type: 'array',
      maxItems: KEYS_MAX,
      items: object(
        {
          key: userName,
          devices: { type: 'integer', minimum: 0 },
          ordered: { type: 'integer', minimum: 1 },
          // What the person's services cost for a year at the desk's prices, only when the desk says so for all of them.
          cost: { type: 'number', minimum: 0 },
        },
        ['key', 'devices'],
      ),
    },
  }),
  view: {
    kind: 'list',
    title: 'devices',
    empty: 'IT-servicedesken har inga uppgifter om dem.',
    fields: [
      { key: 'devices', label: 'Registrerat', format: 'number', unit: devices },
      {
        key: 'ordered',
        label: 'Beställt, inte levererat',
        format: 'number',
        unit: { one: 'beställning', other: 'beställningar' },
      },
    ],
    open: { capability: 'servicedesk.equipment', title: 'IT-utrustning', params: { person: 'key' } },
  },
};

// One person's equipment as the desk has it registered: what it is, the model, its inventory number and since when it is
// the person's. Opened from the section's row with the person's key.
const equipment = {
  name: 'servicedesk.equipment',
  kind: 'read',
  title: 'IT-utrustning',
  description:
    'Utrustningen IT-servicedesken har registrerad på en person: typ, modell, inventarienummer och sedan när.',
  model: false,
  scope: {},
  person: { param: 'person', admits: ADMITS },
  input: object({ person: userName }),
  output: object({
    rows: {
      type: 'array',
      maxItems: 200,
      items: object(
        {
          ref: { type: 'string', maxLength: 200 },
          kind: text(80),
          model: text(120),
          inventoryNumber: text(40),
          since: calendarDay,
          // Where the desk invoices what a person holds: the price, and what it is for ("per år", "per styck").
          // How many the agreement is for, where it is more than one; the price is for all of them (D166).
          quantity: { type: 'integer', minimum: 2 },
          price: { type: 'number', minimum: 0 },
          period: text(40),
          // What the item a service is for is, where the desk says: the kind of thing, the article, its serial number,
          // its short designation and whether it is the person's own or shared.
          hardware: text(120),
          article: text(120),
          serial: text(80),
          designation: text(40),
          shared: text(20),
        },
        ['ref', 'kind', 'model', 'since'],
      ),
    },
  }),
  view: {
    kind: 'list',
    title: 'kind',
    ref: 'ref',
    noun: devices,
    empty: 'Ingen utrustning är registrerad på personen.',
    fields: [
      { key: 'kind', label: 'Typ' },
      { key: 'model', label: 'Modell' },
      { key: 'inventoryNumber', label: 'Inventarienummer' },
      { key: 'since', label: 'Registrerad', format: 'date' },
    ],
  },
};

export const manifest = {
  protocol: 1,
  id: CONNECTOR,
  kind: 'passthrough',
  source: SOURCE,
  uses: [],
  scan: true,
  // The fault report is filled in with the person's own address and phone number from Clew's directory (D165).
  contact: true,
  areas: [
    {
      id: 'it-service',
      title: 'IT-service',
      icon: 'clock',
      roles: ['manager', 'employee'],
      standing: ['servicedesk.requests'],
      schedules: [{ label: 'Beställningar och felanmälningar som inte är klara', when: 'Varje vardag 06:00' }],
    },
  ],
  capabilities: [
    requests,
    request,
    comment,
    commentEffect,
    order,
    orderEffect,
    lookup,
    person,
    equipment,
    errands,
    errand,
    reportFault,
    createCase,
    createEffect,
    places,
  ],
};

const services = { one: 'tjänst', other: 'tjänster' };
const money = { format: 'number', unit: { one: 'kr', other: 'kr' } };
/**
 * The two reads about what a person holds, as a desk that invoices its services words them (D151): services with a
 * price where the fixture has devices. The names, the inputs, the outputs and who they admit are the same.
 */
const invoiced = {
  'servicedesk.person': {
    title: 'IT-tjänster',
    description:
      'IT-tjänster som IT-servicedesken har registrerade på personen, och vad de kostar per år enligt servicedeskens priser.',
    view: {
      kind: 'list',
      title: 'devices',
      empty: 'IT-servicedesken har inga uppgifter om dem.',
      fields: [
        { key: 'devices', label: 'Registrerat', format: 'number', unit: services },
        { key: 'cost', label: 'Pris per år enligt IT-servicedesken', ...money },
      ],
      open: { capability: 'servicedesk.equipment', title: 'IT-tjänster', params: { person: 'key' } },
    },
  },
  'servicedesk.equipment': {
    title: 'IT-tjänster',
    description:
      'IT-tjänsterna IT-servicedesken har registrerade på en person: tjänst, typ, utrustningens nummer, pris och sedan när.',
    view: {
      kind: 'list',
      title: 'model',
      ref: 'ref',
      noun: services,
      empty: 'Inga IT-tjänster är registrerade på personen.',
      fields: [
        { key: 'model', label: 'Tjänst' },
        { key: 'kind', label: 'Typ' },
        { key: 'hardware', label: 'Utrustning' },
        { key: 'article', label: 'Modell' },
        { key: 'designation', label: 'Beteckning' },
        { key: 'serial', label: 'Serienummer' },
        { key: 'inventoryNumber', label: 'Utrustningens nummer' },
        { key: 'shared', label: 'Personlig eller gemensam' },
        { key: 'quantity', label: 'Antal', format: 'number' },
        { key: 'price', label: 'Pris', ...money },
        { key: 'period', label: 'Priset gäller' },
        { key: 'since', label: 'Sedan', format: 'date' },
      ],
    },
  },
};

/** What a count of services with nobody registered is followed by, so the cell reads "2 utan registrerad person". */
const withoutPerson = { one: 'utan registrerad person', other: 'utan registrerad person' };
/** The word a row of "per person" carries for the person's record on a unit: the connector's own, and opaque. */
const holderRef = { type: 'string', pattern: '^holder:servicedesk:[0-9a-f]{24}$', maxLength: 60 };
/** Key figures and a series as Clew's published view schemas define them; validated at the protocol boundary. */
const metrics = { type: 'array', maxItems: 12, items: { type: 'object' } };
const series = { type: 'object' };

// The person's own services, as a page of its own: the tool "Mina IT-tjänster", a record with the key figures first
// (what they cost for a year, how many there are) and then the rows of `servicedesk.equipment` for the caller, who is
// never asked for by key.
const mine = {
  name: 'servicedesk.mine',
  kind: 'read',
  title: 'Mina IT-tjänster',
  menu: { label: 'Mina IT-tjänster', icon: 'document' },
  description:
    'Datorer, mobiler, abonnemang och licenser som IT-servicedesken har registrerade på dig, med servicedeskens pris för var och en. En dators namn står som beteckning (designation).',
  // The assistant may read it: the person's own services, asked for by nobody's key, so it can say what the person
  // has and name the right computer in a fault report instead of asking for what the desk already knows.
  model: true,
  scope: {},
  input: empty,
  output: object({ title: text(200), note: text(400), metrics, rows: equipment.output.properties.rows }, [
    'title',
    'note',
    'metrics',
    'rows',
  ]),
  view: {
    kind: 'record',
    title: 'title',
    fields: [{ key: 'note', label: 'Om priserna' }],
    metrics: 'metrics',
    items: {
      rows: 'rows',
      title: 'model',
      fields: invoiced['servicedesk.equipment'].view.fields,
    },
  },
};

/**
 * One of the units the caller is manager of, by its id; left out, every one of them. And one of their cost centres,
 * by its responsibility number; left out, every one of the units asked for.
 */
const unitInput = object(
  {
    unit: { type: 'string', minLength: 1, maxLength: 256, description: 'En av enheterna du är chef för.' },
    account: { type: 'string', pattern: '^[0-9]{1,20}$', description: 'Ett av enheternas kostnadsställen.' },
  },
  [],
);
/** "IT-kostnader" narrowed further, to one type of service (D166): the type as the desk names it. */
const costsInput = object(
  {
    ...unitInput.properties,
    kind: {
      type: 'string',
      minLength: 1,
      maxLength: 80,
      description: 'En typ av tjänst, som servicedesken namnger den.',
    },
  },
  [],
);
/** The cost centres a page of costs can be narrowed to, as its answer carries them for the page's choice (D156). */
const choices = {
  type: 'array',
  maxItems: 50,
  items: object({ value: { type: 'string', maxLength: 20 }, label: text(120) }, ['value', 'label']),
};
/** The choice itself: which cost centre, or all of them. Drawn only when the answer carries two or more. */
const accountChoice = { key: 'account', label: 'Kostnadsställe', all: 'Alla kostnadsställen', optionsFrom: 'choices' };
const accountFilter = { filter: accountChoice };

// What the units the caller is manager of pay for, as one page: the tool "IT-kostnader", a record with the key figures
// first (the price for a year, how many services, how many with nobody registered, how many people), then the price by
// type of service as bars, then one row a service. With `unit`, as a row of "IT-kostnader per enhet" opens it, one unit
// alone; a unit in the input is taken only when Clew signed the caller as its manager (D135, D151 item 4). No person is
// named. While some of the cost centres asked for are still being read the page shows the units that are read and
// names the rest (`pending`), and every key figure, the series and the sum say how many of the units they are over
// (D151 item 9); with none read yet it answers that the desk does not answer.
const costs = {
  name: 'servicedesk.costs',
  kind: 'read',
  title: 'IT-kostnader',
  menu: { label: 'IT-kostnader', icon: 'chart' },
  description:
    'Vad enheterna du är chef för betalar för IT-tjänster: pris per år, antal och fördelning efter typ av tjänst.',
  model: false,
  scope: { roles: ['manager'] },
  input: costsInput,
  output: object(
    {
      title: text(200),
      units: text(400),
      pending: text(400),
      noAccount: text(400),
      excluded: text(200),
      choices,
      kinds: {
        type: 'array',
        maxItems: 50,
        items: object({ value: text(80), label: text(120) }, ['value', 'label']),
      },
      metrics,
      series,
      rows: {
        type: 'array',
        maxItems: 500,
        items: object(
          {
            ref: { type: 'string', maxLength: 200 },
            model: text(120),
            kind: text(80),
            count: { type: 'integer', minimum: 0 },
            unassigned: { type: 'integer', minimum: 0 },
            cost: { type: 'number', minimum: 0 },
            account: text(40),
            unitName: text(200),
            unit: { type: 'string', minLength: 1, maxLength: 256 },
          },
          ['ref', 'model', 'count'],
        ),
      },
    },
    ['title', 'metrics', 'series', 'rows'],
  ),
  view: {
    kind: 'record',
    title: 'title',
    // The facts are what the title and the rows do not say: which units, where there are several, and what the page is
    // not over. A page over one unit with every price for a year has none, and no panel of facts.
    fields: [
      { key: 'units', label: 'Enheter' },
      { key: 'pending', label: 'Hämtas fortfarande' },
      { key: 'noAccount', label: 'Saknar kostnadsställe' },
      { key: 'excluded', label: 'Inte medräknat' },
    ],
    // The page can be narrowed to one cost centre and to one type of service, chosen under its title (D156, D166).
    input: {
      filters: [
        accountChoice,
        { key: 'kind', label: 'Typ av tjänst', all: 'Alla typer av tjänster', optionsFrom: 'kinds' },
      ],
    },
    metrics: 'metrics',
    series: 'series',
    items: {
      rows: 'rows',
      title: 'model',
      // A service opens what it is made of: how many, whom each is registered to, and those registered to nobody
      // (D166). The sum names no unit and opens nothing.
      open: {
        capability: 'servicedesk.service',
        title: 'IT-tjänst',
        params: { unit: 'unit', account: 'account', service: 'model' },
      },
      // Four columns: a service with its type under it, the cost centre with its unit under it, and last the two
      // numbers, how many (with how many of them have nobody registered) and the price. The numbers end the row, so
      // neither stands against the start of a column of words.
      fields: [
        { key: 'model', label: 'Tjänst' },
        { key: 'kind', label: 'Typ', beside: true },
        { key: 'account', label: 'Kostnadsställe' },
        { key: 'unitName', label: 'Enhet', beside: true },
        { key: 'count', label: 'Antal', format: 'number' },
        // Under the count in a table; where a row is drawn as a list the label stands before it: "Varav 2 utan
        // registrerad person".
        { key: 'unassigned', label: 'Varav', format: 'number', unit: withoutPerson, beside: true },
        { key: 'cost', label: 'Pris per år', ...money },
      ],
    },
  },
};

/** One service on one cost centre of a unit the caller is manager of, and whom of them to show (D166). */
const serviceInput = object(
  {
    unit: unitInput.properties.unit,
    account: unitInput.properties.account,
    service: { type: 'string', minLength: 1, maxLength: 120, description: 'Tjänsten, som servicedesken namnger den.' },
    who: {
      type: 'string',
      enum: ['person', 'nobody'],
      description: 'Bara de som är registrerade på en person, eller bara de som inte är det.',
    },
  },
  ['unit', 'account', 'service'],
);
// One row of "IT-kostnader" opened (D166): one service on one cost centre of a unit the caller is manager of. The key
// figures count them, those registered to a person and those registered to nobody, and what they cost; then one row
// each, with whom it is registered to (the name leads to the person in Clew where the desk's record carries their
// account), the item's designation (a computer's name), model and serial number, since when, its price, and whether the person has left or belongs to another
// unit. A registered row opens that person's services on the unit, where a manager orders them ended or moved. The page
// can show only those registered to a person, or only those registered to nobody.
const service = {
  name: 'servicedesk.service',
  kind: 'read',
  title: 'IT-tjänst',
  description:
    'En IT-tjänst på ett av kostnadsställena för en enhet du är chef för: hur många, vilka personer de är registrerade på och vilka som inte är registrerade på någon.',
  model: false,
  scope: { roles: ['manager'] },
  input: serviceInput,
  output: object(
    {
      title: text(200),
      kind: text(80),
      unitName: text(200),
      account: text(40),
      excluded: text(200),
      metrics,
      rows: {
        type: 'array',
        maxItems: 500,
        items: object(
          {
            ref: { type: 'string', maxLength: 200 },
            name: text(200),
            person: userName,
            unit: { type: 'string', minLength: 1, maxLength: 256 },
            holder: holderRef,
            designation: text(80),
            article: text(120),
            serial: text(80),
            since: { type: 'string', format: 'date' },
            cost: { type: 'number', minimum: 0 },
            quantity: { type: 'integer', minimum: 2 },
            status: text(200),
          },
          ['ref', 'name'],
        ),
      },
    },
    ['title', 'metrics', 'rows'],
  ),
  view: {
    kind: 'record',
    title: 'title',
    fields: [
      { key: 'kind', label: 'Typ' },
      { key: 'unitName', label: 'Enhet' },
      { key: 'account', label: 'Kostnadsställe' },
      { key: 'excluded', label: 'Inte medräknat' },
    ],
    input: {
      filter: {
        key: 'who',
        label: 'Visa',
        all: 'Alla',
        options: [
          { value: 'person', label: 'Registrerade på en person' },
          { value: 'nobody', label: 'Utan registrerad person' },
        ],
      },
    },
    metrics: 'metrics',
    items: {
      rows: 'rows',
      title: 'name',
      subject: { entity: 'person', key: 'person' },
      open: {
        capability: 'servicedesk.holder',
        title: 'IT-tjänster på enheten',
        params: { unit: 'unit', holder: 'holder' },
      },
      fields: [
        { key: 'name', label: 'Registrerad på' },
        { key: 'status', label: 'Läge', beside: true },
        // What the item is called (a computer's name), its model and its serial number, as on a person's list of
        // services.
        { key: 'designation', label: 'Beteckning' },
        { key: 'article', label: 'Modell' },
        { key: 'serial', label: 'Serienummer' },
        { key: 'since', label: 'Sedan', format: 'date' },
        // How many the one agreement is for, where it is more than one: its price is for all of them (D166).
        { key: 'quantity', label: 'Antal', format: 'number' },
        { key: 'cost', label: 'Pris per år', ...money },
      ],
    },
  },
};

// What each unit the caller is manager of pays for, one row a unit: the tool "IT-kostnader per enhet", so a manager of
// several sees them beside each other, with a sum when every one of them is read. A unit's name leads to the unit, and
// its row opens "IT-kostnader" for that unit. A unit whose cost centre is still being read says so and has no
// figures.
const costsByUnit = {
  name: 'servicedesk.costsByUnit',
  kind: 'read',
  title: 'IT-kostnader per enhet',
  menu: { label: 'IT-kostnader per enhet', icon: 'chart' },
  description: 'Vad varje enhet du är chef för betalar för IT-tjänster: antal och pris per år.',
  model: false,
  scope: { roles: ['manager'] },
  input: empty,
  output: object({
    rows: {
      type: 'array',
      maxItems: 100,
      items: object(
        {
          ref: { type: 'string', maxLength: 200 },
          unit: { type: 'string', minLength: 1, maxLength: 256 },
          name: text(200),
          account: text(200),
          count: { type: 'integer', minimum: 0 },
          unassigned: { type: 'integer', minimum: 0 },
          cost: { type: 'number', minimum: 0 },
          excluded: text(200),
          status: text(200),
        },
        ['ref', 'name'],
      ),
    },
  }),
  view: {
    kind: 'table',
    title: 'name',
    ref: 'ref',
    subject: { entity: 'unit', key: 'unit' },
    noun: { one: 'rad', other: 'rader' },
    empty: 'Du är inte chef för någon enhet med IT-tjänster.',
    open: { capability: 'servicedesk.costs', title: 'IT-kostnader', params: { unit: 'unit' } },
    // Four columns. A unit without figures says why under its name (still being read, no cost centre, more services
    // than can be shown); how many services have nobody registered stands under the count, and what a price leaves
    // out under the price, each only on the rows that have it.
    fields: [
      { key: 'name', label: 'Enhet' },
      { key: 'status', label: 'Läge', beside: true },
      { key: 'account', label: 'Kostnadsställe' },
      { key: 'count', label: 'Tjänster', format: 'number' },
      { key: 'unassigned', label: 'Varav', format: 'number', unit: withoutPerson, beside: true },
      { key: 'cost', label: 'Pris per år', ...money },
      { key: 'excluded', label: 'Inte medräknat', beside: true },
    ],
  },
};

// The same cost centres by who each service is registered to: the tool "IT-kostnader per person". Everyone the desk has
// a service on the cost centre for is a row, whether or not they are the caller's people today: what the unit pays for
// someone who has moved or left is what the page is for. The name is the desk's own; where the desk's record carries
// an account, the name leads to that person in Clew for a reader who may open them. Services with nobody registered
// are one row, and the sum is last.
const costsByPerson = {
  name: 'servicedesk.costsByPerson',
  kind: 'read',
  title: 'IT-kostnader per person',
  menu: { label: 'IT-kostnader per person', icon: 'people' },
  description:
    'Vad enheterna du är chef för betalar för IT-tjänster, per person de är registrerade på. Även personer som har slutat eller bytt enhet.',
  model: false,
  scope: { roles: ['manager'] },
  input: unitInput,
  output: object({
    choices,
    rows: {
      type: 'array',
      maxItems: 1000,
      items: object(
        {
          ref: { type: 'string', maxLength: 200 },
          name: text(200),
          person: userName,
          count: { type: 'integer', minimum: 0 },
          cost: { type: 'number', minimum: 0 },
          excluded: text(200),
          status: text(200),
          unitName: text(200),
          unit: text(200),
          holder: holderRef,
        },
        ['ref', 'name'],
      ),
    },
  }),
  view: {
    kind: 'table',
    title: 'name',
    ref: 'ref',
    subject: { entity: 'person', key: 'person' },
    // The row's own read: the services registered to that person on that unit, where a manager orders them ended or
    // moved. The person is named by an opaque word of the connector's, never by an account, so no address carries one.
    open: {
      capability: 'servicedesk.holder',
      title: 'IT-tjänster på enheten',
      params: { unit: 'unit', holder: 'holder' },
    },
    input: accountFilter,
    noun: { one: 'rad', other: 'rader' },
    empty: 'Inga IT-tjänster finns på enhetens kostnadsställe.',
    fields: [
      { key: 'name', label: 'Registrerad på' },
      { key: 'count', label: 'Tjänster', format: 'number' },
      { key: 'cost', label: 'Pris per år', ...money },
      // Under the price in a table, the services its sum leaves out.
      { key: 'excluded', label: 'Inte medräknat', beside: true },
      // Whether the person has left or belongs to another unit and what is ordered, under the label the list of
      // services to act on has for the same words.
      { key: 'status', label: 'Läge' },
      { key: 'unitName', label: 'Enhet' },
    ],
  },
};
// The services a manager has reason to act on, as a page: every service on the cost centres of the units the caller is
// manager of whose person the desk no longer has, or has in another unit. A row a service, sorted by the person, so a
// manager sees at once what is still paid for and for whom; the row opens that person's services on the unit, where
// the order is placed for all of them at once. The key figure "Slutat eller bytt enhet" of "IT-kostnader" leads here.
const attention = {
  name: 'servicedesk.attention',
  kind: 'read',
  title: 'IT-tjänster där personen har slutat eller bytt enhet',
  menu: { label: 'Slutat eller bytt enhet', icon: 'people' },
  description:
    'IT-tjänsterna på kostnadsställena för enheterna du är chef för som står på en person som har slutat eller hör till en annan enhet: tjänst, vem, läge och pris per år.',
  model: false,
  scope: { roles: ['manager'] },
  input: unitInput,
  output: object({
    choices,
    rows: {
      type: 'array',
      maxItems: 1000,
      items: object(
        {
          ref: { type: 'string', maxLength: 200 },
          model: text(120),
          kind: text(80),
          name: text(200),
          status: text(200),
          cost: { type: 'number', minimum: 0 },
          quantity: { type: 'integer', minimum: 2 },
          account: text(40),
          unitName: text(200),
          unit: text(200),
          holder: holderRef,
        },
        ['ref', 'model'],
      ),
    },
  }),
  view: {
    kind: 'table',
    title: 'model',
    ref: 'ref',
    open: {
      capability: 'servicedesk.holder',
      title: 'IT-tjänster på enheten',
      params: { unit: 'unit', holder: 'holder' },
    },
    input: accountFilter,
    noun: { one: 'tjänst', other: 'tjänster' },
    empty: 'Ingen som har slutat eller bytt enhet har tjänster kvar här.',
    fields: [
      // The type under the service and the price last, as on "IT-kostnader".
      { key: 'model', label: 'Tjänst' },
      { key: 'kind', label: 'Typ', beside: true },
      { key: 'name', label: 'Registrerad på' },
      { key: 'status', label: 'Läge' },
      { key: 'account', label: 'Kostnadsställe' },
      { key: 'unitName', label: 'Enhet', beside: true },
      // How many the one agreement is for, where it is more than one: its price is for all of them (D166).
      { key: 'quantity', label: 'Antal', format: 'number' },
      { key: 'cost', label: 'Pris per år', ...money },
    ],
  },
};
/** One person's services on one unit: the unit by its id, the person by the word a row of "per person" carries. */
const holderInput = object(
  {
    unit: { type: 'string', minLength: 1, maxLength: 200, description: 'Enheten, en av dem du är chef för.' },
    holder: { ...holderRef, description: 'Personen, som raden i IT-kostnader per person anger den.' },
  },
  ['unit', 'holder'],
);
// The services registered to one person on the cost centres of one unit the caller is manager of (D151 item 7), as a
// page: who they are registered to, whether that person has left or belongs to another unit, what they cost, each
// service, and what has been ordered for them. Its heading names the unit and how many services, never the person: an
// action started from here becomes a work item that carries the heading, and no card names a person (D151 item 10).
// The facts are what the heading and the rows do not say; what a manager can do stands as the page's actions.
const holder = {
  name: 'servicedesk.holder',
  kind: 'read',
  title: 'IT-tjänster på enheten',
  description:
    'IT-tjänsterna på en enhets kostnadsställe som är registrerade på en viss person: vem, om personen har slutat eller bytt enhet, pris per år och vad som är beställt.',
  model: false,
  scope: { roles: ['manager'] },
  input: holderInput,
  output: object(
    {
      title: text(200),
      person: text(200),
      status: text(200),
      ordered: text(400),
      excluded: text(200),
      metrics,
      rows: {
        type: 'array',
        maxItems: 500,
        items: object(
          {
            ref: { type: 'string', maxLength: 200 },
            model: text(120),
            kind: text(80),
            since: { type: 'string', format: 'date' },
            cost: { type: 'number', minimum: 0 },
            quantity: { type: 'integer', minimum: 2 },
            account: text(40),
            ordered: text(200),
          },
          ['ref', 'model'],
        ),
      },
    },
    ['title', 'person', 'metrics', 'rows'],
  ),
  view: {
    kind: 'record',
    title: 'title',
    fields: [
      { key: 'person', label: 'Registrerad på' },
      { key: 'status', label: 'Läge' },
      { key: 'ordered', label: 'Beställt' },
      { key: 'excluded', label: 'Inte medräknat' },
    ],
    metrics: 'metrics',
    items: {
      rows: 'rows',
      title: 'model',
      fields: [
        // The type under the service and the price last, as on "IT-kostnader".
        { key: 'model', label: 'Tjänst' },
        { key: 'kind', label: 'Typ', beside: true },
        { key: 'since', label: 'Sedan', format: 'date' },
        { key: 'account', label: 'Kostnadsställe' },
        { key: 'ordered', label: 'Beställt' },
        // How many the one agreement is for, where it is more than one: its price is for all of them (D166).
        { key: 'quantity', label: 'Antal', format: 'number' },
        { key: 'cost', label: 'Pris per år', ...money },
      ],
    },
  },
};
/** What an order about those services takes: the page's own input, and for a move what the manager adds. */
const moveInput = object(
  {
    ...holderInput.properties,
    note: { type: 'string', maxLength: 1000, description: 'Ett meddelande till IT-servicedesken.' },
  },
  ['unit', 'holder'],
);
/**
 * What an order to end services takes besides the page's own input: where the equipment is fetched and whom the desk
 * contacts about it, as the desk's own form for ending a service asks, and what the manager adds. The contact is the
 * manager unless they name someone else.
 */
const endInput = object(
  {
    ...moveInput.properties,
    place: { type: 'string', minLength: 1, maxLength: 200, description: 'Platsen där utrustningen hämtas.' },
    contactName: { type: 'string', minLength: 1, maxLength: 120 },
    contactPhone: { type: 'string', minLength: 1, maxLength: 40 },
    contactEmail: { type: 'string', minLength: 1, maxLength: 254 },
  },
  ['unit', 'holder', 'place'],
);
// An order to the desk to end the services of a person the desk no longer has (D151 item 7): an action about the
// record `servicedesk.holder`, so it stands on that page and Clew fills the unit and the person from it. The desk is
// asked to end them, a case a service; nothing is ended here, and the receipt says ordered, with the desk's case
// numbers.
const endServices = {
  name: 'servicedesk.endServices',
  kind: 'execute',
  title: 'Säg upp tjänsterna',
  description:
    'Beställer hos IT-servicedesken att tjänsterna på enhetens kostnadsställe sägs upp, för en person som inte längre finns kvar hos servicedesken. Servicedesken avslutar dem; inget avslutas direkt.',
  model: false,
  scope: { roles: ['manager'] },
  about: { record: 'servicedesk.holder', params: { unit: 'unit', holder: 'holder' } },
  execution: deduplicated,
  input: endInput,
  output: executeResult,
  asks: [
    {
      kind: 'text',
      property: 'place',
      label: 'Var finns utrustningen?',
      required: true,
      search: 'servicedesk.places',
    },
    { kind: 'text', property: 'contactName', label: 'Kontaktperson vid hämtning, om inte du', required: false },
    { kind: 'text', property: 'contactPhone', label: 'Telefonnummer till kontaktpersonen', required: false },
    { kind: 'text', property: 'contactEmail', label: 'E-postadress till kontaktpersonen', required: false },
    { kind: 'long-text', property: 'note', label: 'Ytterligare information', required: false },
  ],
  effect: 'servicedesk.endServicesEffect',
};
const endServicesEffect = {
  name: 'servicedesk.endServicesEffect',
  kind: 'read',
  title: 'Det här händer när tjänsterna sägs upp',
  description: 'Vad en uppsägning beställer hos IT-servicedesken, utan att något skickas.',
  model: false,
  scope: { roles: ['manager'] },
  input: endInput,
  output: effectOutput,
};
// An order to the desk to move the services of a person who no longer belongs to the unit to the cost centre the person
// belongs to now. The manager of the unit that pays asks; where the person belongs is the desk's to find, and the
// manager may say what they know.
const moveServices = {
  name: 'servicedesk.moveServices',
  kind: 'execute',
  title: 'Begär byte av kostnadsställe',
  description:
    'Beställer hos IT-servicedesken att tjänsterna flyttas till det kostnadsställe personen hör till nu, när personen har bytt enhet. Servicedesken gör flytten; inget flyttas direkt.',
  model: false,
  scope: { roles: ['manager'] },
  about: { record: 'servicedesk.holder', params: { unit: 'unit', holder: 'holder' } },
  execution: deduplicated,
  input: moveInput,
  output: executeResult,
  // The label is short because Clew's dialog makes a button of it ("Lägg till meddelande"), which is cut at 320 px
  // when it is longer; whom the message is to is said by the dialog's own heading.
  asks: [{ kind: 'long-text', property: 'note', label: 'Meddelande', required: false }],
  effect: 'servicedesk.moveServicesEffect',
};
const moveServicesEffect = {
  name: 'servicedesk.moveServicesEffect',
  kind: 'read',
  title: 'Det här händer när byte av kostnadsställe begärs',
  description: 'Vad en begäran om byte av kostnadsställe beställer hos IT-servicedesken, utan att något skickas.',
  model: false,
  scope: { roles: ['manager'] },
  input: moveInput,
  output: effectOutput,
};
// The same order for several people at once, from the card about a unit's people who belong elsewhere (D151 item 7):
// the card's rows are the people, the manager ticks those the move is asked for, and Clew sends their rows' words as
// `refs`. A case a service, as for one person; the receipt is a row a person, so the card knows whom it is done for.
const moveSelectedInput = object(
  {
    // The card of one unit names it; a card about every unit of the manager's names none.
    unit: holderInput.properties.unit,
    refs: {
      ...array(holderRef),
      minItems: 1,
      maxItems: 50,
      description: 'Personerna, som kortets rader anger dem.',
    },
    note: moveInput.properties.note,
  },
  ['refs'],
);
const moveSelected = {
  name: 'servicedesk.moveSelected',
  kind: 'execute',
  title: 'Begär byte av kostnadsställe',
  description:
    'Beställer hos IT-servicedesken att tjänsterna flyttas till det kostnadsställe var och en hör till nu, för de valda personerna som har bytt enhet. Servicedesken gör flytten; inget flyttas direkt.',
  model: false,
  scope: { roles: ['manager'] },
  execution: deduplicated,
  input: moveSelectedInput,
  output: executeResult,
  asks: [{ kind: 'long-text', property: 'note', label: 'Meddelande', required: false }],
  effect: 'servicedesk.moveSelectedEffect',
};
const moveSelectedEffect = {
  name: 'servicedesk.moveSelectedEffect',
  kind: 'read',
  title: 'Det här händer när byte av kostnadsställe begärs för flera',
  description:
    'Vad en begäran om byte av kostnadsställe för de valda personerna beställer hos IT-servicedesken, utan att något skickas.',
  model: false,
  scope: { roles: ['manager'] },
  input: moveSelectedInput,
  output: effectOutput,
};
// What the assistant may use (D151 item 7). None of it takes or answers a person: the read says how many there are
// and what the manager can do, and each propose answers a work item on which the manager picks and decides. The orders
// themselves are never the model's (D8).
// The read is a table a unit, so that a person who is shown it without a model reads rows with labels; what the
// assistant is advised to do is a fact beside the rows, which a table does not draw.
const toActOn = {
  name: 'servicedesk.toActOn',
  kind: 'read',
  title: 'IT-tjänster att säga upp eller flytta',
  description:
    'Per enhet hur många som har slutat eller bytt enhet men har IT-tjänster kvar, utan namn, och råd om vad chefen kan göra. Läs först när chefen vill säga upp IT-tjänster eller byta kostnadsställe.',
  model: true,
  scope: { roles: ['manager'] },
  input: empty,
  output: object(
    {
      rows: {
        type: 'array',
        maxItems: 100,
        items: object(
          {
            ref: { type: 'string', maxLength: 200 },
            unit: { type: 'string', minLength: 1, maxLength: 256 },
            name: text(200),
            left: { type: 'integer', minimum: 0 },
            moved: { type: 'integer', minimum: 0 },
            count: { type: 'integer', minimum: 0 },
            cost: { type: 'number', minimum: 0 },
          },
          ['ref', 'name'],
        ),
      },
      left: { type: 'integer', minimum: 0 },
      moved: { type: 'integer', minimum: 0 },
      advice: { type: 'string', maxLength: 2000 },
    },
    ['rows', 'left', 'moved', 'advice'],
  ),
  view: {
    kind: 'table',
    title: 'name',
    ref: 'ref',
    subject: { entity: 'unit', key: 'unit' },
    noun: { one: 'enhet', other: 'enheter' },
    empty: 'Ingen som har slutat eller bytt enhet har IT-tjänster kvar på dina enheter.',
    open: { capability: 'servicedesk.attention', title: 'Slutat eller bytt enhet', params: { unit: 'unit' } },
    fields: [
      { key: 'name', label: 'Enhet' },
      { key: 'left', label: 'Har slutat', format: 'number' },
      { key: 'moved', label: 'Har bytt enhet', format: 'number' },
      { key: 'count', label: 'Tjänster', format: 'number' },
      { key: 'cost', label: 'Pris per år', ...money },
    ],
  },
};
// A propose answers a work item or is refused: with nobody to choose among it is refused, and Clew tells the model so
// in its own words, never in the connector's. Each description therefore says what a refusal means and what to read.
const prepareMove = {
  name: 'servicedesk.prepareMove',
  kind: 'propose',
  title: 'Byt kostnadsställe för IT-tjänster',
  description:
    'Förbereder ett ärende där chefen väljer bland dem som bytt enhet och begär byte av kostnadsställe. Tar inga namn, skickar inget. Nekas när ingen bytt enhet: läs då råden i läsningen om IT-tjänster.',
  model: true,
  scope: { roles: ['manager'] },
  input: empty,
  output: reportFault.output,
};
const prepareEnd = {
  name: 'servicedesk.prepareEnd',
  kind: 'propose',
  title: 'Säg upp IT-tjänster',
  description:
    'Förbereder uppsägning av IT-tjänsterna för den enda som har slutat. Tar inga namn, skickar inget. Nekas när ingen eller flera har slutat: läs då råden i läsningen om IT-tjänster.',
  model: true,
  scope: { roles: ['manager'] },
  input: empty,
  output: reportFault.output,
};
// The area of a manager's cards about services a unit still pays for though the person has left or belongs elsewhere
// (D151 item 7). Declared only by a desk that takes orders: without them a manager could do nothing about the card.
const costsArea = {
  id: 'it-costs',
  title: 'IT-kostnader',
  icon: 'people',
  roles: ['manager'],
  standing: ['servicedesk.attention'],
  schedules: [{ label: 'IT-tjänster där personen har slutat eller bytt enhet', when: 'Varje vardag 06:00' }],
};
/** What only a desk that invoices its services answers; declared when the desk names them in `supports`. */
const invoicedOnly = [
  mine,
  costs,
  costsByUnit,
  costsByPerson,
  attention,
  holder,
  service,
  endServices,
  endServicesEffect,
  moveServices,
  moveServicesEffect,
  moveSelected,
  moveSelectedEffect,
  toActOn,
  prepareMove,
  prepareEnd,
];

/**
 * The manifest of a connector over a given desk. `supports` names the capabilities the desk stands behind (every one,
 * when it is left out): nothing else is declared, the scan is on only when the desk lists requests or takes a
 * manager's orders, and each of the two areas, with its standing read, goes with its own. `audience` is set when the connector checks the person's own token (D151 item 3):
 * Clew then trades the person's session for a token bound to it. `prices: true` words what a person holds as services
 * with a price.
 */
export function manifestFor({ supports, audience, prices = false } = {}) {
  if (!supports && !audience && !prices) return manifest;
  const declared = [
    ...manifest.capabilities.filter(c => !supports || supports.includes(c.name)),
    ...invoicedOnly.filter(c => supports?.includes(c.name)),
  ]
    .map(c => (prices && invoiced[c.name] ? { ...c, ...invoiced[c.name] } : c))
    // A desk whose places are not searched asks for the place as a line of text.
    .map(c =>
      c.asks && supports && !supports.includes('servicedesk.places')
        ? { ...c, asks: c.asks.map(({ search, ...ask }) => ask) }
        : c,
    );
  const requestsToo = declared.some(c => c.name === 'servicedesk.requests');
  const ordersToo = declared.some(c => c.name === 'servicedesk.endServices');
  return {
    ...manifest,
    scan: requestsToo || ordersToo,
    areas: [...(requestsToo ? manifest.areas : []), ...(ordersToo ? [costsArea] : [])],
    ...(audience ? { delegation: { audience } } : {}),
    // A manager of several units is answered for each of them (D135).
    ...(declared.some(c => c.name === 'servicedesk.costs') ? { assignments: true } : {}),
    // The fault report is filled in with the person's own address and phone number from Clew's directory (D165), and
    // an order to end or move services names the manager who asked as the one to contact.
    ...(declared.some(c => c.name === 'servicedesk.createCase' || c.name === 'servicedesk.endServices')
      ? { contact: true }
      : {}),
    capabilities: declared,
  };
}
/** The audience the person's token is bound to when nothing else is configured. */
export const DEFAULT_AUDIENCE = 'servicedesk';
