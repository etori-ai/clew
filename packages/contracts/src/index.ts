import { Type, type Static, type TLiteral, type TSchema, type TSchemaOptions, type TUnion } from 'typebox';
import { Format } from 'typebox/format';
import { Settings } from 'typebox/system';
import { Value } from 'typebox/value';
import { DocumentReviewSchema, ReviewEvidenceSchema } from './presentation';
import { ASK_SOURCES_MAX, AssistantAskSourceSchema, HandoverAssistantSchema, HandoverSchema } from './handover';
import {
  WORKBENCH_ITEMS_MAX,
  WORKBENCH_JOINED_MAX,
  WorkbenchItemSchema,
  WorkbenchKindSchema,
  WorkbenchRefSchema,
  WorkbenchSpaceSchema,
} from './workbench';
import {
  COMPETENCE_CATALOGUE_MAX,
  COMPETENCE_IMPORT_FORMATS,
  COMPETENCE_IMPORT_REQUEST_MAX,
  COMPETENCE_IMPORT_ROWS_MAX,
  COMPETENCE_URI_MAX,
  type CompetenceImportKind,
} from './competence-import';
import {
  BOARDING_CONDITIONS,
  BOARDING_EVENTS,
  BOARDING_IMPORT_ROWS_MAX,
  BOARDING_ITEM_KINDS,
  BOARDING_LAYER_NAME_MAX,
  BOARDING_OFFSET_MAX,
  BOARDING_OWNER_ROLES,
  BOARDING_TIED_TO_MAX,
  BOARDING_TITLE_MAX,
  BOARDING_VALUE_MAX,
  type BoardingCondition,
  type BoardingEvent,
  type BoardingItemKind,
  type BoardingOwnerRole,
} from './boarding-import';
// Explicit exports keep these names visible to the Node ESM server through this package's CommonJS boundary.
export {
  MAX_DOCUMENT_BYTES,
  DocumentMediaSchema,
  DocumentSchema,
  DocumentBundleSchema,
  DocumentRequestSchema,
  ReviewEvidenceSchema,
  DocumentReviewSchema,
  ReviewRecoverySchema,
  MetricSchema,
  MetricsSchema,
  SeriesSchema,
  ActivitySchema,
  type DocumentDescriptor,
  type DocumentBundle,
  type DocumentRequest,
  type DocumentContent,
  type ReviewEvidence,
  type DocumentReview,
  type ReviewRecovery,
  type Metric,
  type Series,
  type Activity,
} from './presentation';

/**
 * One of a person's assignments (D68, D149): a unit they belong to or lead, with its label and their role there.
 * `manager` says that they lead the unit; `employee` that they belong to it and do not lead it.
 */
export interface UserAssignment {
  unitId: string;
  unitLabel: string;
  role: 'manager' | 'employee';
}
/** Directory identity for displaying a person. hasPhoto means the directory published a reference. Its address stays server-side. */
export interface PersonIdentity {
  id: string;
  name: string;
  hasPhoto?: boolean;
}
/** Identity as the browser may see it. Never carries tokens, bindings or grants. */
export interface SessionUser extends PersonIdentity {
  unitId: string;
  unitLabel: string;
  /**
   * Whether the person is a manager (D149): somebody reports to them, or they lead a unit. It does not say that
   * they lead `unitId`, which is the unit they act as, the one they are employed on: `ledUnits` says which they lead.
   */
  role: 'manager' | 'employee';
  /**
   * Every unit the person belongs to or leads, with their role on each, from their current grant (D135). Absent only
   * when there is one and it says what `unitId` and `role` already say: one unit, which they lead exactly when `role`
   * is `manager`. Read through `ledUnits`, never by pairing `role` with `unitId`.
   */
  assignments?: UserAssignment[];
}
/** In-process identity with a revalidation guard. Never serialised to the browser. */
export interface AuthenticatedContext extends SessionUser {
  organisationId: string;
  principal: { id: string; kind: 'person' };
  capabilities: string[];
  /** The external ids of the provisioned groups the person is in (D68): what a connector audience's `groups` match. Absent means none. */
  groups?: string[];
  /**
   * The person's provisioned `userName` (D68): the key another system knows them by, signed into a connector's actor
   * (D44, D97). Absent for a person provisioned without one. Never in `SessionUser`.
   */
  userName?: string;
  /**
   * The person's work address and phone number as the directory holds them (D165): what a form may be filled in with
   * for them, signed into a connector's actor only where its manifest takes them (`contact`). Absent where the
   * directory has none. Never in `SessionUser`.
   */
  email?: string;
  phone?: string;
  /**
   * The relations to people the person holds by grant (D121, `RELATION_GRANTS`), from their current access record.
   * Absent means none. Never a capability: no route consults it to decide what administration a person may do (D118).
   */
  relationGrants?: RelationGrant[];
  /**
   * The units the person follows up (D117): those they manage and those of the managers who report to them (D99's
   * reporting line), set where a read needs them and signed into a connector's actor, so a source can answer for the
   * units below the reader and refuse the rest. Absent where nobody set them; a connector then knows `unitId` alone.
   */
  units?: Array<{ unitId: string; unitLabel: string }>;
  authorizationVersion: string;
  sessionBinding: string;
  expiresAt: string;
  authorize(): Promise<{ version: string }>;
  /** A token the IdP issued for `audience` by token exchange from this session (D26). Absent when no session is behind the context; undefined under a session without IdP tokens. */
  delegate?: (audience: string) => Promise<string | undefined>;
}
/**
 * The order of unit ids (D101 item 8): character by character, by UTF-16 code unit, as `<` and JavaScript's default sort
 * compare. A unit id is an opaque key, so no locale orders it, and no upgrade of ICU or Node moves anyone's primary unit
 * or the authority that covers their assignments. The one comparator for both.
 */
export const byUnitId = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
/**
 * A person's assignments as a stored grant holds them (D135), only those of a well-formed shape, in unit id order by
 * UTF-16 code unit (D101 item 8); absent when the grant holds none, as for a person whose one unit and role say it all
 * (D149).
 */
export function assignmentsOf(values: unknown): UserAssignment[] | undefined {
  if (!Array.isArray(values)) return undefined;
  const held = values
    .filter(
      (v): v is UserAssignment =>
        !!v &&
        typeof v === 'object' &&
        typeof (v as UserAssignment).unitId === 'string' &&
        typeof (v as UserAssignment).unitLabel === 'string' &&
        ((v as UserAssignment).role === 'manager' || (v as UserAssignment).role === 'employee'),
    )
    .map(v => ({ unitId: v.unitId, unitLabel: v.unitLabel, role: v.role }))
    .sort((a, b) => byUnitId(a.unitId, b.unitId));
  return held.length ? held : undefined;
}
/**
 * The units a person leads (D149), by unit id order: the assignments where their role is `manager`. Without
 * assignments the person has one unit, `unitId`, and leads it exactly when `role` is `manager`. The one place that
 * turns a session into "which units does this person answer for": never pair `role` with `unitId` anywhere else, since
 * someone people report to is a manager whether or not they lead the unit they are employed on.
 */
export function ledUnits(
  user: Pick<SessionUser, 'unitId' | 'unitLabel' | 'role' | 'assignments'>,
): Array<{ unitId: string; unitLabel: string }> {
  const held = user.assignments?.length
    ? user.assignments
    : [{ unitId: user.unitId, unitLabel: user.unitLabel, role: user.role }];
  return held.filter(a => a.role === 'manager').map(a => ({ unitId: a.unitId, unitLabel: a.unitLabel }));
}
export const sessionUser = (c: SessionUser): SessionUser => ({
  id: c.id,
  name: c.name,
  ...(c.hasPhoto ? { hasPhoto: true } : {}),
  unitId: c.unitId,
  unitLabel: c.unitLabel,
  role: c.role,
  // D135, D149: the person's units, when they say more than the unit and role above; `units` (D117) is the
  // server's and never leaves.
  ...(c.assignments?.length
    ? { assignments: c.assignments.map(a => ({ unitId: a.unitId, unitLabel: a.unitLabel, role: a.role })) }
    : {}),
});

const object = <T extends Record<string, TSchema>>(properties: T, description?: string) =>
  Type.Object(properties, { additionalProperties: false, ...(description ? { description } : {}) });
/** `Type.Partial` and `Type.Omit` return a new object without the options of the one they were given, so a derived body says again that it is closed. */
const closed = { additionalProperties: false } as const;
/**
 * A union of literals drawn from a closed list, one `anyOf` branch per value. TypeBox reads a union's static type from a
 * tuple and `map` returns an array, so the list's member type is stated here.
 */
export const literals = <const V extends string | number>(values: readonly V[], options?: TSchemaOptions) =>
  Type.Union(
    values.map(value => Type.Literal(value)),
    options,
  ) as unknown as TUnion<[TLiteral<V>]>;
const instant = Type.String({ format: 'date-time', maxLength: 40 });
// TypeBox ships a `date-time` of its own (RFC 3339, lower-case `t` and an RFC 9557 suffix allowed). Clew's replaces it, so every schema with an instant is checked as it always was; Ajv (the routes) has its own.
Format.Set(
  'date-time',
  value =>
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?(Z|[+-]\d{2}:\d{2})$/.test(value) &&
    !Number.isNaN(Date.parse(value)),
);
/** Whether a value fits a contract, checked with the `date-time` registered above. */
export const checkContract = <T extends TSchema>(schema: T, value: unknown): value is Static<T> =>
  Value.Check(schema, value);
/** One way a value fails a contract: where, as a JSON Pointer into the value (empty for the value itself), and why. */
export interface ContractProblem {
  path: string;
  message: string;
}
const pointerKey = (key: string) => key.replace(/~/g, '~0').replace(/\//g, '~1');
/** How many steps into the value a schema path takes: a property, an item or a record value is one, a union branch none. */
const valueDepth = (schemaPath: string) => {
  const steps = schemaPath.split('/').slice(1);
  let depth = 0;
  for (let i = 0; i < steps.length; i++) {
    const step = steps[i];
    if (step === 'properties' || step === 'patternProperties') (depth++, i++);
    else if (step === 'items' || step === 'additionalProperties') depth++;
    else if (step === 'anyOf') i++;
  }
  return depth;
};
const schemaAt = (schema: unknown, schemaPath: string) =>
  schemaPath
    .split('/')
    .slice(1)
    .reduce<unknown>(
      (at, step) => (at as Record<string, unknown> | undefined)?.[step.replace(/~1/g, '/').replace(/~0/g, '~')],
      schema,
    ) as { type?: string } | undefined;
/**
 * Every way a value fails a contract, in Clew's own words, so that what an administrator or a connector author reads
 * does not change with the validation library. A missing or an unexpected property is named at its own path, a value
 * that fits no branch of a union is one problem at the union, and a path is given one reason once. Empty when the value
 * passes. Every problem is listed (D60); a caller that names only the first passes `limit`, and the library then stops
 * looking early instead of walking a large body to its end.
 */
export function contractProblems(schema: TSchema, value: unknown, limit = Number.MAX_SAFE_INTEGER): ContractProblem[] {
  // TypeBox stops at `maxErrors`, eight unless told otherwise, and several of its errors can be one problem or none.
  // So the budget starts above the limit and grows until the limit is met or the library found nothing more.
  const { maxErrors } = Settings.Get();
  try {
    for (let budget = Math.min(Number.MAX_SAFE_INTEGER, Math.max(8, limit * 8)); ; budget *= 8) {
      Settings.Set({ maxErrors: budget });
      const errors = Value.Errors(schema, value);
      const cut = errors.length >= budget;
      // A type error may be followed by the literal's own, which replaces it: cut off there, it is not worded alone.
      const problems = worded(schema, cut && errors.at(-1)?.keyword === 'type' ? errors.slice(0, -1) : errors, value);
      if (!cut || problems.length >= limit) return problems.slice(0, limit);
    }
  } finally {
    Settings.Set({ maxErrors });
  }
}
/** The value at the first `depth` steps of a JSON Pointer into it. */
const valueAt = (value: unknown, pointer: string, depth: number) =>
  pointer
    .split('/')
    .slice(1, depth + 1)
    .reduce<unknown>(
      (at, step) => (at as Record<string, unknown> | undefined)?.[step.replace(/~1/g, '/').replace(/~0/g, '~')],
      value,
    );
/**
 * The branch of a union a value means, when the union's branches are objects that each require a property no other
 * branch requires and the value carries exactly one of those (`about`: `entity` or `record`, D137). Its errors are then
 * the value's, worded as any others, and the other branches' are not. Undefined for any other union, whose value is one
 * that fits no branch.
 */
function meantBranch(union: unknown, value: unknown): number | undefined {
  const variants = (union as { anyOf?: Array<{ type?: unknown; required?: unknown }> } | undefined)?.anyOf;
  if (!variants || !value || typeof value !== 'object' || Array.isArray(value)) return undefined;
  const required = variants.map(v =>
    v.type === 'object' && Array.isArray(v.required) ? (v.required as string[]) : [],
  );
  const own = required.map((r, i) => r.find(key => required.every((o, j) => j === i || !o.includes(key))));
  if (own.some(key => key === undefined)) return undefined;
  const present = own.flatMap((key, i) => (Object.prototype.hasOwnProperty.call(value, key!) ? [i] : []));
  return present.length === 1 ? present[0] : undefined;
}
function worded(schema: TSchema, errors: ReturnType<typeof Value.Errors>, value: unknown): ContractProblem[] {
  const literal = new Set(errors.filter(e => e.keyword === 'const').map(e => e.instancePath + ' ' + e.schemaPath));
  const problems: ContractProblem[] = [];
  const said = new Set<string>();
  const add = (path: string, message: string) => {
    if (said.has(path + ' ' + message)) return;
    said.add(path + ' ' + message);
    problems.push({ path, message });
  };
  /** The branch of the union at `union` that the value at `path` means, by `meantBranch`. */
  const meant = (union: string, path: string) =>
    meantBranch(schemaAt(schema, union), valueAt(value, path, valueDepth(union)));
  errors: for (const error of errors) {
    const { instancePath: path, schemaPath } = error;
    // Through every union whose branch the value says it means: an error of another branch is not the value's.
    let from = 0,
      branch = -1;
    for (;;) {
      const found = schemaPath.slice(from).search(/\/anyOf\/\d+/);
      if (found < 0) break;
      const at = from + found;
      const index = Number(/^\/anyOf\/(\d+)/.exec(schemaPath.slice(at))![1]);
      const chosen = meant(schemaPath.slice(0, at), path);
      if (chosen === undefined) {
        branch = at;
        break;
      }
      if (chosen !== index) continue errors;
      from = at + `/anyOf/${index}`.length;
    }
    // A union whose meant branch said what is wrong says nothing of its own.
    if (branch < 0 && error.keyword === 'anyOf' && meant(schemaPath, path) !== undefined) continue;
    if (branch >= 0 || error.keyword === 'anyOf') {
      const union = branch >= 0 ? schemaPath.slice(0, branch) : schemaPath;
      const steps = path.split('/').slice(0, valueDepth(union) + 1);
      add(steps.join('/'), 'Expected union value');
      continue;
    }
    switch (error.keyword) {
      case 'required':
        for (const key of error.params.requiredProperties)
          add(`${path}/${pointerKey(key)}`, 'Expected required property');
        break;
      case 'additionalProperties':
        for (const key of error.params.additionalProperties) add(`${path}/${pointerKey(key)}`, 'Unexpected property');
        break;
      case 'boolean':
        // The schema `false` that closes an object: `additionalProperties` names the same property.
        if (!schemaPath.endsWith('/additionalProperties')) add(path, 'Unexpected value');
        break;
      case 'type':
        if (!literal.has(path + ' ' + schemaPath)) add(path, `Expected ${[error.params.type].flat().join(' or ')}`);
        break;
      case 'const': {
        const allowed = error.params.allowedValue;
        add(path, `Expected ${typeof allowed === 'string' ? `'${allowed}'` : String(allowed)}`);
        break;
      }
      case 'minLength':
        add(path, `Expected string length greater or equal to ${error.params.limit}`);
        break;
      case 'maxLength':
        add(path, `Expected string length less or equal to ${error.params.limit}`);
        break;
      case 'pattern':
        add(path, `Expected string to match '${error.params.pattern}'`);
        break;
      case 'format':
        add(path, `Expected string to match '${error.params.format}' format`);
        break;
      case 'minItems':
        add(path, `Expected array length to be greater or equal to ${error.params.limit}`);
        break;
      case 'maxItems':
        add(path, `Expected array length to be less or equal to ${error.params.limit}`);
        break;
      case 'uniqueItems':
        add(path, 'Expected array elements to be unique');
        break;
      case 'minimum':
      case 'maximum':
      case 'exclusiveMinimum': {
        const noun = schemaAt(schema, schemaPath)?.type === 'integer' ? 'integer' : 'number';
        const than = { minimum: 'greater or equal to', maximum: 'less or equal to', exclusiveMinimum: 'greater than' }[
          error.keyword
        ];
        add(path, `Expected ${noun} to be ${than} ${error.params.limit}`);
        break;
      }
      default:
        add(path, error.message);
    }
  }
  return problems;
}
export const ID_MAX_LENGTH = 80;
const id = Type.String({ minLength: 1, maxLength: ID_MAX_LENGTH });

/** A calendar occurrence as the browser sees it. Participant names stay inside the calendar surface. */
export const CalendarEventSchema = object({
  /**
   * The source's own handle for the occurrence, as its adapter names it: Nextcloud's is the base64 of the CalDAV path
   * and the recurrence, well over a hundred characters, so the short `id` of Clew's own rows does not fit it.
   */
  id: Type.String({ minLength: 1, maxLength: 1000 }),
  title: Type.String(),
  start: Type.String(),
  end: Type.String(),
  allDay: Type.Boolean(),
  mine: Type.Boolean(),
  room: Type.String(),
  participants: Type.Array(Type.String()),
  /** What a write needs (D11): the source's handle and its revision, whether the person may move or cancel it, and the organizer's name. */
  ref: Type.String(),
  revision: Type.String(),
  canCancel: Type.Boolean(),
  recurring: Type.Boolean(),
  organizer: Type.String(),
  /**
   * The meeting of an invitation to a talk that Clew sent and that still stands (D133): found by the event's id among
   * Clew's own invitations, the reader's or one that invites the reader, never by its title. Absent for any other event.
   */
  talk: Type.Optional(Type.Literal(true)),
});
export type CalendarEvent = Static<typeof CalendarEventSchema>;

/**
 * A proposal's life (D13, D30): drawn, confirmed (invitation sent, undo open), final (undo closed), then what the invitee
 * answered: `accepted`, or `declined-by-invitee` (a counter-proposal, `counter`, is reserved for a source that can carry one).
 * `declined` is the manager's own no, `undone` a lost undo, `superseded` a redraw.
 */
export const ProposalStatus = Type.Union([
  Type.Literal('proposed'),
  Type.Literal('confirmed'),
  Type.Literal('final'),
  Type.Literal('accepted'),
  Type.Literal('declined-by-invitee'),
  Type.Literal('counter'),
  Type.Literal('undone'),
  Type.Literal('declined'),
  Type.Literal('superseded'),
]);
export type ProposalStatus = Static<typeof ProposalStatus>;
export const ProposalSchema = object({
  id: id,
  threadId: id,
  status: ProposalStatus,
  start: instant,
  end: instant,
  participant: object({ name: Type.String(), email: Type.String() }),
  eventRef: Type.Union([Type.String(), Type.Null()]),
  undoUntil: Type.Union([instant, Type.Null()]),
  /** Follow-ups sent to the invitee (D30): how many, and when the last one went. */
  reminders: Type.Integer(),
  remindedAt: Type.Union([instant, Type.Null()]),
});
export type Proposal = Static<typeof ProposalSchema>;

/** A current directory portrait for an accepted invitation on the reader's card. Kept out of the invitation snapshot. */
export interface InviteePhoto {
  proposalId: string;
  personId: string;
}

/** A room the calendar knows (D11): what a booking form offers and what the `calendar.rooms` read draws as a table. */
export const CalendarRoomSchema = object({
  ref: Type.String(),
  name: Type.String(),
  capacity: Type.Integer(),
  equipment: Type.Array(Type.String()),
});
export type CalendarRoom = Static<typeof CalendarRoomSchema>;
/** Today (`calendar.today`): the day's events and its free gaps. */
export const TodayViewSchema = object({
  date: Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
  events: Type.Array(CalendarEventSchema),
  gaps: Type.Array(object({ start: instant, end: instant })),
});
export type TodayView = Static<typeof TodayViewSchema>;
/** A week from a Monday with the person's live proposals; `calendar.week` answers it without the proposals. */
export const WeekViewSchema = object({
  from: Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }),
  events: Type.Array(CalendarEventSchema),
  proposals: Type.Array(ProposalSchema),
});
export type WeekView = Static<typeof WeekViewSchema>;
export const WeekEventsSchema = Type.Omit(WeekViewSchema, ['proposals'], closed);
/** One day with the person's live proposals: the side panel's day view and the dialog's day strip (D28). */
export const DayViewSchema = WeekViewSchema;
export type DayView = WeekView;
/** The four steps of an obligation (D30): drawn, sent, replies coming in, done. */
export const ObligationStepSchema = Type.Union([
  Type.Literal('forslag'),
  Type.Literal('inbjudningar'),
  Type.Literal('svar'),
  Type.Literal('klart'),
]);
export type ObligationStep = Static<typeof ObligationStepSchema>;
export const obligationSteps: readonly ObligationStep[] = ['forslag', 'inbjudningar', 'svar', 'klart'];
const sent = (s: ProposalStatus) => s === 'confirmed' || s === 'final';
const replied = (s: ProposalStatus) => s === 'accepted' || s === 'declined-by-invitee' || s === 'counter';
/** Where an obligation stands, from its proposals alone. */
export function obligationStep(proposals: Array<{ status: ProposalStatus }>): ObligationStep {
  if (proposals.some(p => p.status === 'proposed')) return 'forslag';
  const waiting = proposals.filter(p => sent(p.status)).length,
    answered = proposals.filter(p => replied(p.status)).length;
  if (waiting && !answered) return 'inbjudningar';
  if (waiting) return 'svar';
  return answered ? 'klart' : 'forslag';
}
/** The sum the Svar step shows: who said yes, who said no, who has not answered. */
export function replySummary(proposals: Array<{ status: ProposalStatus }>) {
  const accepted = proposals.filter(p => p.status === 'accepted').length,
    declined = proposals.filter(p => p.status === 'declined-by-invitee' || p.status === 'counter').length;
  const waiting = proposals.filter(p => sent(p.status)).length;
  return { accepted, declined, waiting, total: accepted + declined + waiting };
}

/** Something rendered on the page that the person can point at in the conversation (D12): a card, a row, an event, a proposal, a capability. */
export const ChipKind = Type.Union([
  Type.Literal('thread'),
  Type.Literal('item'),
  Type.Literal('event'),
  Type.Literal('proposal'),
  Type.Literal('capability'),
  Type.Literal('document'),
]);
export type ChipKind = Static<typeof ChipKind>;
export const ChipSchema = object({
  ref: Type.String({ minLength: 1, maxLength: 200, pattern: '^[a-z]+:[A-Za-z0-9:_.@-]+$' }),
  kind: ChipKind,
  label: Type.String({ maxLength: 200 }),
});
export type Chip = Static<typeof ChipSchema>;
/** Svar is a sentence or two, vy opens a view, forslag points at a proposal card, steg is a procedure as numbered steps (D26). */
export const AnswerShape = Type.Union([
  Type.Literal('svar'),
  Type.Literal('vy'),
  Type.Literal('forslag'),
  Type.Literal('steg'),
]);
export type AnswerShape = Static<typeof AnswerShape>;
/**
 * A link into the answering system. Absolute http(s) only, so a page can put it in an `href` or open it in a new tab and
 * no other scheme reaches the browser (D145 item 5): every link a source gives is one.
 */
export const SourceLinkSchema = Type.String({ maxLength: 1000, pattern: '^https?://[^\\s]+$' });
const sourceLink = SourceLinkSchema;
/** A source the answer cites as `[n]` (D26): a ref the person can open or add to the conversation, never the text. */
export const SourceCitationSchema = object({
  n: Type.Integer({ minimum: 1 }),
  ref: Type.String({ maxLength: 260 }),
  label: Type.String(),
  source: Type.String(),
  link: Type.Optional(sourceLink),
  section: Type.Optional(Type.String()),
  owner: Type.Optional(Type.String()),
  reviewedAt: Type.Optional(instant),
  stale: Type.Union([Type.Boolean(), Type.Null()]),
});
export type SourceCitation = Static<typeof SourceCitationSchema>;
/** How the answer was produced: the model with read tools, the deterministic router, or the router because the configured model failed (D8). */
/**
 * How an answer was produced: Clew's model, Clew's router, the router because the model did not answer, or `handover`:
 * an assistant of another system the person handed the conversation to, whose answer is shown as its own.
 */
export const AssistantMode = Type.Union([
  Type.Literal('model'),
  Type.Literal('router'),
  Type.Literal('unavailable'),
  Type.Literal('handover'),
]);
export type AssistantMode = Static<typeof AssistantMode>;
/** Which administered model produced an answer (D24): Clew's own id and the Swedish name the person chose it by. */
export const ModelRefSchema = object({ id: Type.String({ maxLength: 60 }), title: Type.String({ maxLength: 80 }) });
export type ModelRef = Static<typeof ModelRefSchema>;
/** A view the client can open in the side panel: a read capability and its input, rendered by Clew from the output. */
/** `declared` says the capability declares how it is drawn (D38), so the transcript may draw it under the answer without asking first. */
export const ViewRefSchema = object({
  capability: Type.String(),
  input: Type.Record(Type.String(), Type.Unknown()),
  title: Type.String(),
  source: Type.String(),
  declared: Type.Optional(Type.Boolean()),
});
export type ViewRef = Static<typeof ViewRefSchema>;

/**
 * The entities a source's rows can be about (D97): a closed list, as `CAPABILITIES` is. A new kind is a contract change
 * that comes with the core rule saying who may be asked about it. A source knows a person by their directory `userName`,
 * compared without regard to case (a person without one cannot be asked about), and Clew keeps the person's id (D122); a
 * unit's key is its unit id, on both sides.
 */
export const ENTITY_KINDS = ['person', 'unit'] as const;
export const EntityKind = literals(ENTITY_KINDS, {
  description:
    '`person`: a person in the directory, keyed on their provisioned `userName`. `unit`: a unit, keyed on its id.',
});
export type EntityKind = (typeof ENTITY_KINDS)[number];
export const isEntityKind = (value: string): value is EntityKind => (ENTITY_KINDS as readonly string[]).includes(value);
/**
 * The longest key an entity may be named by: a longer one names nobody. Counted as the schema counts it, in Unicode code
 * points (`[...key].length`), so the code beside the schema keeps every key the schema accepts.
 */
export const ENTITY_KEY_MAX = 256;
const entityKey = Type.String({
  minLength: 1,
  maxLength: ENTITY_KEY_MAX,
  description:
    "The entity's key. A source sends a person's `userName` and a unit's id. Clew resolves a user name as it arrives to the person of the reader's organisation who holds it then, and keeps that person's id (D122); a name nobody there holds names nobody.",
});
/** A row that names an entity (D97 item 6): a card row, a search hit or a view field may carry one, so it links to the entity. */
export const SubjectSchema = object(
  { entity: EntityKind, key: entityKey },
  "An entity a row names (D97): the web links the row to it. A source names a person by their `userName`, without regard to case, and a unit by its id. Clew resolves the user name as the row arrives, to whoever of the reader's organisation, active or not, holds it then, and keeps that person's id in its own records, so a later rename or reuse of the name moves nothing it kept (D122). A name nobody there holds names nobody: the row keeps its text and links nowhere. A reader only ever reaches an entity they may ask about.",
);
export type Subject = Static<typeof SubjectSchema>;
/**
 * A key as a source sends it, compared as Clew compares it there (D97): a person's user name without regard to case (RFC
 * 7643's default) and in its composed form (NFC, as a stored user name is), a unit's id exactly. Only for what arrives
 * from a source: Clew's own records key a person by the person's id (D122), compared exactly (`sameSubject`).
 */
export const foldSourceKey = (entity: EntityKind, key: string) =>
  entity === 'person' ? key.normalize('NFC').toLowerCase() : key;
/**
 * Whether a source can be asked about this person (D97), which is also whether they stand on a list of people (D161):
 * active, with an id that can be Clew's key (never a NUL, no longer than an id) and a user name that fits a source's
 * key on the wire, each counted as the schema counts it. The one rule in TypeScript: the entities module's `personKey`
 * and the memory store's pages ask it, and the SQL that cuts the pages in PostgreSQL (`listedReport`) is held to it by
 * the provisioning store's contract (`tests/scim-store-contract.ts`).
 */
export const isAskablePerson = <P extends { id: string; userName: string | null; enabled: boolean }>(
  person: P,
): person is P & { userName: string } =>
  person.enabled &&
  person.id.length >= 1 &&
  !person.id.includes('\u0000') &&
  [...person.id].length <= ID_MAX_LENGTH &&
  person.userName !== null &&
  person.userName.length >= 1 &&
  [...person.userName].length <= ENTITY_KEY_MAX;
/**
 * Whether two subjects of Clew's own records name the same entity (D122): a person by the person's id and a unit by its
 * id, both compared exactly. A source's key (a person's user name) is resolved to the id when it arrives.
 */
export const sameSubject = (a: Subject, b: Subject) => a.entity === b.entity && a.key === b.key;

/**
 * A declared view (D38): how a read capability's output is shown, said by the connector as data and drawn by Clew with
 * Astryx. A closed catalogue of kinds, fields with a Swedish label and a format, and nothing else: no layout, no
 * styling, no HTML. A capability without one is drawn by the generic panel rules, as before.
 */
const viewKey = Type.String({
  pattern: '^[A-Za-z][A-Za-z0-9]*$',
  maxLength: 40,
  description: "A property name in the capability's output (or input).",
});
const viewLabel = Type.String({ minLength: 1, maxLength: 60, description: 'Swedish. Shown to the person.' });
/** How a value is drawn: `phone` and `email` become links that call and write, `link` an http(s) link out, `status` a badge with a tone. */
export const ViewFormat = Type.Union(
  [
    Type.Literal('text'),
    Type.Literal('phone'),
    Type.Literal('email'),
    Type.Literal('link'),
    Type.Literal('date'),
    Type.Literal('instant'),
    Type.Literal('number'),
    Type.Literal('status'),
    Type.Literal('long-text'),
  ],
  {
    description:
      "How the value is drawn: `phone` and `email` become links that call and write, `link` an http(s) link out, `date` and `instant` are formatted in Swedish, `number` is aligned as one, `status` is a badge with a tone from `tones`, `long-text` is free text of more than a line (a case's description, a reply): on a record's own page it is read in the page's column under its label, with its line breaks, and the record's other fields stand beside it; a line of only `---` there ends one entry of a text that holds several (the messages on a case), and a divider is drawn between them; anywhere else it is drawn as `text`. Default `text`.",
  },
);
export type ViewFormat = Static<typeof ViewFormat>;
export const ViewTone = Type.Union([
  Type.Literal('ok'),
  Type.Literal('warn'),
  Type.Literal('alert'),
  Type.Literal('none'),
]);
export type ViewTone = Static<typeof ViewTone>;
/** The key of `tones` that gives the tone of any other value that is present (D97): "2 försenade" warns, nothing does not. */
export const ANY_TONE = '*';
/** A word in its singular and plural (D71 amendment): "plats" and "platser", so one row reads "1 plats" and the rest "12 platser". */
export const ViewNounSchema = object(
  {
    one: Type.String({ minLength: 1, maxLength: 40, description: 'Swedish. The word after 1: "plats".' }),
    other: Type.String({
      minLength: 1,
      maxLength: 40,
      description: 'Swedish. The word after any other number: "platser".',
    }),
  },
  'A Swedish word in its singular and plural, drawn after a number.',
);
export type ViewNoun = Static<typeof ViewNounSchema>;
export const ViewFieldSchema = object({
  key: { ...viewKey, description: 'The property of a record the field shows.' },
  label: { ...viewLabel, description: "Swedish. The column heading or the field's name." },
  format: Type.Optional(ViewFormat),
  tones: Type.Optional(
    Type.Record(Type.String({ maxLength: 40 }), ViewTone, {
      description:
        'For `status`: the tone per value (a yes/no value is keyed `true` and `false`). The key `*` is the tone of any other value that is present, so a count such as "2 försenade" can warn while an absent value stays neutral (D97). A value without one is neutral; give a tone only to the value that needs the person.',
    }),
  ),
  unit: Type.Optional({
    ...ViewNounSchema,
    description:
      'For `number`: the unit drawn after the value, so a row reads "12 platser" and never "Platser: 12". Only where the unit alone says what the number is.',
  }),
  beside: Type.Optional(
    Type.Literal(true, {
      description:
        'Drawn in the same cell or on the same line as the field before it, under that field\'s label: a state and its time ("Bokat", "tors 12 nov kl. 09:00"), a count and what is late in it ("3 öppna", "2 försenade"). Never on the first field (D97).',
    }),
  ),
  compact: Type.Optional(
    Type.Literal(true, {
      description:
        'The row in one value ("tors 12 nov", "Inte bokat"): drawn where there is room for one value, a column on a list or a one-line summary, and left out where the whole row is drawn, a lens, a section or a detail. At most one field of a view (D97).',
    }),
  ),
});
export type ViewField = Static<typeof ViewFieldSchema>;
/**
 * The tone a field gives a value (D38, D97): the tone named for the value, else the `*` tone when the value is present
 * (not absent, null or empty), else `none`. The one reading of `tones`, for the browser and the server alike.
 */
export function fieldTone(field: Pick<ViewField, 'tones'>, value: unknown): ViewTone {
  const tones = field.tones;
  if (!tones) return 'none';
  const named = value === undefined || value === null ? undefined : tones[String(value)];
  if (named) return named;
  return value === undefined || value === null || value === '' ? 'none' : (tones[ANY_TONE] ?? 'none');
}
/** Whether a tone means the value needs the person (D97 item 2): what makes a mark on a row. */
export const needsPerson = (tone: ViewTone) => tone === 'warn' || tone === 'alert';
/** The most choices a view's filter takes from an answer (`optionsFrom`, D156), and the longest value of one. */
export const VIEW_CHOICES_MAX = 50;
export const VIEW_CHOICE_VALUE_MAX = 200;
/** What the person may type or choose above the rows: each control is bound to one property of the capability's input, and a change reads the capability again. */
/** A choice bound to one property of a capability's input (D38, D156): drawn above the rows or under a record's title. */
export const ViewFilterSchema = object(
  {
    key: { ...viewKey, description: 'The input property the chosen value is sent as.' },
    label: viewLabel,
    options: Type.Optional(
      Type.Array(
        object({
          value: Type.String({ minLength: 1, maxLength: 40, description: 'What is sent.' }),
          label: { ...viewLabel, description: 'Swedish. What the person reads.' },
        }),
        {
          minItems: 2,
          maxItems: 6,
          description: 'Two to six choices that are the same for everyone. Either this or `optionsFrom`.',
        },
      ),
    ),
    optionsFrom: Type.Optional({
      ...viewKey,
      description: `The output property holding the choices, for choices only the answer knows, such as the reader's own units (D156): an array of at most ${VIEW_CHOICES_MAX} \`{ value, label }\`, each value a string of at most ${VIEW_CHOICE_VALUE_MAX} characters. Fewer than two choices draw no control. Either this or \`options\`.`,
    }),
    all: Type.Optional({
      ...viewLabel,
      description:
        'Swedish. A first choice that sends nothing: the input property is left out, and the read answers everything ("Alla enheter"). It is the choice when the input names none (D156).',
    }),
  },
  "A choice above the rows, or under a record's title, bound to one property of the capability's input.",
);
export type ViewFilter = Static<typeof ViewFilterSchema>;
/** The most choices a view declares side by side (`filters`, D166). */
export const VIEW_FILTERS_MAX = 3;
/** What the person may type or choose above the rows: each control is bound to one property of the capability's input, and a change reads the capability again. */
export const ViewInputSchema = object(
  {
    query: Type.Optional(
      object(
        {
          key: { ...viewKey, description: 'The input property the typed text is sent as.' },
          label: viewLabel,
          placeholder: Type.Optional(Type.String({ maxLength: 80, description: 'Swedish. Shown in the empty box.' })),
        },
        "A free-text box above the rows, bound to one property of the capability's input; typing reads the capability again.",
      ),
    ),
    filter: Type.Optional(ViewFilterSchema),
    filters: Type.Optional(
      Type.Array(ViewFilterSchema, {
        minItems: 2,
        maxItems: VIEW_FILTERS_MAX,
        description: `Two or three choices side by side, in this order, each bound to its own input property (D166): a cost centre and a type of service, say. Either this or \`filter\`. Each is drawn only when it has two or more choices, and a change to one keeps the others.`,
      }),
    ),
  },
  "What the person may type or choose above the rows. Each control binds to one property of the capability's input, and a change reads the capability again. A record may declare choices, never a text box (D156).",
);
/** The choices a view declares, in order: its one `filter`, or its `filters` (D166). */
export const viewFilters = (input: ViewInput | undefined): ViewFilter[] =>
  input?.filters ?? (input?.filter ? [input.filter] : []);
/** A choice the answer carries for a view's filter (`optionsFrom`, D156): what is sent and what the person reads. */
export const ViewChoiceSchema = object({
  value: Type.String({ minLength: 1, maxLength: VIEW_CHOICE_VALUE_MAX }),
  label: Type.String({ minLength: 1, maxLength: 120 }),
});
export type ViewChoice = Static<typeof ViewChoiceSchema>;
/**
 * The choices of a view's filter as the browser draws them: the declared ones, or the ones the answer carries, read as
 * what they must be and no more than the most there may be. Anything else in the answer is no choice.
 */
export function viewChoices(filter: ViewFilter, output: unknown): ViewChoice[] {
  if (filter.options) return filter.options;
  const carried =
    filter.optionsFrom && output && typeof output === 'object'
      ? (output as Record<string, unknown>)[filter.optionsFrom]
      : undefined;
  if (!Array.isArray(carried)) return [];
  const seen = new Set<string>();
  return carried
    .filter(
      (c): c is ViewChoice =>
        !!c &&
        typeof c === 'object' &&
        typeof (c as ViewChoice).value === 'string' &&
        typeof (c as ViewChoice).label === 'string' &&
        (c as ViewChoice).value.length > 0 &&
        (c as ViewChoice).value.length <= VIEW_CHOICE_VALUE_MAX &&
        (c as ViewChoice).label.trim().length > 0 &&
        !seen.has((c as ViewChoice).value) &&
        !!seen.add((c as ViewChoice).value),
    )
    .slice(0, VIEW_CHOICES_MAX)
    .map(c => ({ value: c.value, label: c.label.slice(0, 120) }));
}
export type ViewInput = Static<typeof ViewInputSchema>;
/** A row opens another read of the same connector as a view: `params` maps that read's input properties to the row's. */
export const ViewOpenSchema = object(
  {
    capability: Type.String({ maxLength: 80, description: 'A read of the same connector, by full name.' }),
    title: { ...viewLabel, description: 'Swedish. The heading of what opens.' },
    params: Type.Record(
      Type.String({ maxLength: 40 }),
      { ...viewKey, description: 'The row property the value is taken from.' },
      {
        description:
          "The read's input property, mapped to the row property it is taken from. A row lacking a value does not open.",
      },
    ),
  },
  'A row opens another read of the same connector as a view (D35, D38).',
);
export type ViewOpen = Static<typeof ViewOpenSchema>;
/** A record names an entity (D97 item 6): the property holding its key, so the web links the row's title to the entity. */
export const RecordSubjectSchema = object(
  {
    entity: EntityKind,
    key: {
      ...viewKey,
      description:
        "The record property holding the entity's key, a string: a person's provisioned `userName`, a unit's id.",
    },
  },
  "The entity a record names (D97): the record property holding its key. Clew links the record's title to the entity for a reader who may open it, a person through the id of whoever of the reader's organisation holds the user name when the read is answered (D122); a record without the property, or whose user name nobody there holds, links nowhere.",
);
export type RecordSubject = Static<typeof RecordSubjectSchema>;
/**
 * What the model is handed when it calls the capability as a tool: the output, or only a summary (how many rows are
 * shown, never their content), so names and numbers reach the person through the view and neither the model nor the
 * stored conversation.
 */
const modelReads = Type.Optional(
  Type.Union([Type.Literal('output'), Type.Literal('summary')], {
    description:
      'What the model is handed when it calls the capability as a tool: the whole `output`, or a `summary` (how many rows are shown, never their content) so names and numbers reach the person through the view and neither the model nor the stored conversation. Default `output`.',
  }),
);
const rowsView = <K extends 'table' | 'list'>(kind: K) =>
  object({
    kind: Type.Literal(kind, {
      description:
        'What is drawn: `table` and `list` over an array of records, `detail` over one record, `text` over one Markdown string.',
    }),
    rows: Type.Optional({
      ...viewKey,
      description: 'The output property holding the array of records. Default `rows`.',
    }),
    title: {
      ...viewKey,
      description: 'The field that names a row; one of `fields`. A list shows it first, a detail as its heading.',
    },
    fields: Type.Array(ViewFieldSchema, {
      minItems: 1,
      maxItems: 12,
      description:
        'The columns of a table or the lines of a list: a record property, its Swedish label and how it is drawn.',
    }),
    ref: Type.Optional({
      ...viewKey,
      description:
        "The record property holding the connector's ref for the row, so a row can be added to the conversation as a chip. Without it rows cannot be chipped.",
    }),
    noun: Type.Optional({
      ...ViewNounSchema,
      description:
        'What a row is called, for the count in the view\'s header: "3 fakturor", "1 rum". Default "rad", "rader".',
    }),
    open: Type.Optional(ViewOpenSchema),
    subject: Type.Optional(RecordSubjectSchema),
    byKey: Type.Optional(
      Type.String({
        maxLength: 80,
        description:
          "The read of the same connector about the entities `subject` names (its `about`, with a `table` or `list` view) that answers these same rows asked by key, one per entity (D127). The rows then have one place in Clew: where an administrator offers that read on the entity list (a tab of Personal for people), whatever opens this read without input (a figure's `opens`, a standing read, an answer's \"Visa allt\") opens that tab, and a row's name the entity's page at it. This read stays what the model, a reader without that tab and an address that names it are given. Requires `subject`, and this read opens without input.",
      }),
    ),
    input: Type.Optional(ViewInputSchema),
    empty: Type.Optional(
      Type.String({ minLength: 1, maxLength: 120, description: 'Swedish. Shown when there are no rows.' }),
    ),
    modelReads,
  });
export const ViewSchema = Type.Union(
  [
    object({
      kind: Type.Literal('document', { description: 'Versioned original documents and attachments.' }),
      body: { ...viewKey, description: 'The output property holding the semantic payload for this view kind.' },
      modelReads,
    }),
    object({
      kind: Type.Literal('metrics', { description: 'Typed measurements, units, reporting periods and freshness.' }),
      body: viewKey,
      modelReads,
    }),
    object({
      kind: Type.Literal('activity', { description: 'Source events in chronological order.' }),
      body: viewKey,
      modelReads,
    }),
    object({
      kind: Type.Literal('series', { description: 'Comparable series drawn as a chart and a data table.' }),
      body: viewKey,
      chart: Type.Union([Type.Literal('line'), Type.Literal('bar')], {
        description: 'Line for trends, bar for category comparisons. Both include a data table.',
      }),
      modelReads,
    }),
    object({
      kind: Type.Literal('record', {
        description: 'A record with facts and bounded document, item, metric, series and activity sections.',
      }),
      title: viewKey,
      fields: Type.Array(ViewFieldSchema, {
        minItems: 1,
        maxItems: 24,
        description: 'Labelled facts in display order.',
      }),
      document: Type.Optional(viewKey),
      recovery: Type.Optional(viewKey),
      metrics: Type.Optional(viewKey),
      series: Type.Optional(viewKey),
      activity: Type.Optional(viewKey),
      input: Type.Optional({
        ...ViewInputSchema,
        description:
          "A choice under the record's title, bound to one property of the capability's input (D156): which of the reader's units the record is about. A record declares a `filter` only, never a `query`.",
      }),
      items: Type.Optional(
        object(
          {
            rows: viewKey,
            title: viewKey,
            fields: Type.Array(ViewFieldSchema, {
              minItems: 1,
              maxItems: 12,
              description: 'The item fields in display order.',
            }),
            open: Type.Optional({
              ...ViewOpenSchema,
              description:
                "An item opens another read of the same connector (D166), as a table's row does: `params` maps that read's input to the item's properties, and an item lacking one does not open.",
            }),
            subject: Type.Optional({
              ...RecordSubjectSchema,
              description:
                "The entity an item names (D166), as a table's `subject` does (D97 item 6): the item's title leads to it, and the item's own read (`open`) is then a link of its own.",
            }),
          },
          'One flat item table, with at most 500 rows.',
        ),
      ),
      modelReads,
    }),
    rowsView('table'),
    rowsView('list'),
    object({
      kind: Type.Literal('detail', { description: 'One record, drawn as a list of labelled fields.' }),
      title: { ...viewKey, description: 'The property that names the record; drawn as the heading.' },
      fields: Type.Array(ViewFieldSchema, {
        minItems: 1,
        maxItems: 24,
        description: "The record's fields, in this order.",
      }),
      subject: Type.Optional(RecordSubjectSchema),
      modelReads,
    }),
    object({
      kind: Type.Literal('text', { description: 'One Markdown string.' }),
      body: { ...viewKey, description: 'The output property holding the Markdown.' },
      modelReads,
    }),
  ],
  {
    description:
      'How Clew draws the output: `table` and `list` over an array of records (`rows`, default "rows"; `title` names the field that names a row and is one of `fields`; `ref` the field holding the connector\'s ref), `detail` over one record, `text` over one Markdown string.',
  },
);
export type View = Static<typeof ViewSchema>;
const isViewRecord = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
export const rowsKey = (view: View) =>
  view.kind === 'table' || view.kind === 'list' ? (view.rows ?? 'rows') : undefined;
/** The records a table or list draws, or undefined when the output does not hold them where the view says. */
export function viewRows(view: View, output: unknown): Record<string, unknown>[] | undefined {
  const key = rowsKey(view);
  if (!key || !isViewRecord(output) || !Array.isArray(output[key])) return undefined;
  return (output[key] as unknown[]).filter(isViewRecord);
}
/** Two 32-bit FNV-1a passes with different offsets, as 16 hex digits: tells rows of one read apart, says nothing of them. */
const digest = (text: string) => {
  const pass = (seed: number) => {
    let h = seed >>> 0;
    for (let i = 0; i < text.length; i++) {
      h ^= text.charCodeAt(i);
      h = Math.imul(h, 0x01000193) >>> 0;
    }
    return h.toString(16).padStart(8, '0');
  };
  return pass(0x811c9dc5) + pass(0x050c5d1f);
};
/** The most work items a message keeps the ids of (`MessageMeta.viewItems`): a menu's worth. */
export const VIEW_ITEMS_MAX = 8;
/** A row's ref when the row is a work item: `thread:<id>` (`MessageMeta.viewItems`, and the link the web draws for it). */
export const ITEM_REF = 'thread:';
/** The shape of a row's mark: what a conversation's message may keep of a row (`MessageMeta.viewRows`). */
export const ROW_MARK = '^[0-9a-f]{16}$';
/**
 * A row's mark: what tells one row of a declared table or list from the others when the read is made again, without
 * saying what the row holds. The connector's ref for the row when the view declares one (stable while the row changes),
 * else a digest of what the view draws of it (a row whose drawn values changed is another row). The server marks the
 * rows an answer names; the browser finds them again in the read it makes as the person. A digest, never a value.
 */
export function rowMark(view: View, row: Record<string, unknown>): string {
  if (view.kind !== 'table' && view.kind !== 'list') return digest(JSON.stringify(row));
  const ref = view.ref ? row[view.ref] : undefined;
  if (typeof ref === 'string' && ref) return digest('ref\u0000' + ref);
  const keys = [...view.fields.map(f => f.key), ...(view.subject ? [view.subject.key] : [])];
  return digest(JSON.stringify(keys.map(k => row[k] ?? null)));
}
/**
 * The Swedish word for a code a source answers with, as a person reads it wherever Clew draws a value: in a view, in the
 * generic panel and in what the model reads of a read. A value with no word here is drawn as the source gave it.
 */
export const VALUE_WORDS: Readonly<Record<string, string>> = {
  // A person in the round of development talks (D96 item 2).
  booked: 'bokat',
  held: 'hållet',
  missing: 'saknas',
  closed: 'stängd',
  // Where a holding stands today (D108 item 4).
  expired: 'utgånget',
  expiring: 'går ut snart',
  valid: 'giltigt',
  // A copied holding whose source type is not mapped to the catalogue (D108 item 9).
  uncounted: 'räknas inte',
  // A person's own registration that waits for their manager, or that the manager rejected (D108 item 7).
  'awaiting-approval': 'väntar på godkännande',
  rejected: 'avvisat',
  done: 'klart',
  failed: 'misslyckades',
  long: 'sjukskriven',
  open: 'öppen',
  short: 'sjuk',
  skipped: 'inte skickad',
  unknown: 'okänt',
  vab: 'vab',
  'waiting-safety-rep': 'väntar på skyddsombud',
};
/** A value's word (`VALUE_WORDS`), or the value as given. */
export const valueWord = (value: string): string =>
  Object.prototype.hasOwnProperty.call(VALUE_WORDS, value) ? VALUE_WORDS[value]! : value;
/**
 * A status's word where it stands alone, a badge or a table's cell (the review of 2026-11-13: one casing everywhere):
 * the word of `VALUE_WORDS` with its first letter capitalised, "Utgånget", "Går ut snart". Inside a sentence the word
 * stays as `valueWord` gives it, which is also what the model reads.
 */
export const statusLabel = (value: string): string => {
  const word = valueWord(value);
  return word.charAt(0).toLocaleUpperCase('sv') + word.slice(1);
};
/**
 * The keys a view's records name people by (`subject` on a person, D97 item 6), each once: a source's key, the user name,
 * which Clew resolves to the person's id before a name links to their page (D122, `PanelViewSpec.people`).
 */
export function subjectKeys(view: View, output: unknown): string[] {
  const subject =
    view.kind === 'table' || view.kind === 'list' || view.kind === 'detail'
      ? view.subject
      : view.kind === 'record'
        ? view.items?.subject
        : undefined;
  if (subject?.entity !== 'person') return [];
  const items =
    view.kind === 'record' && view.items && isViewRecord(output) && Array.isArray(output[view.items.rows])
      ? (output[view.items.rows] as unknown[]).filter(isViewRecord)
      : [];
  const records =
    view.kind === 'detail'
      ? isViewRecord(output)
        ? [output]
        : []
      : view.kind === 'record'
        ? items
        : (viewRows(view, output) ?? []);
  return [
    ...new Set(
      records.flatMap(r => {
        const key = r[subject.key];
        return typeof key === 'string' && key ? [key] : [];
      }),
    ),
  ];
}
/**
 * The fields of a table or list that can mark a row (D97 item 2): those giving some value a `warn` or `alert` tone. A
 * read about an entity with one of them can mark the entity's row where an administrator chose the source.
 */
export const markFields = (view: View | undefined): ViewField[] =>
  view && (view.kind === 'table' || view.kind === 'list')
    ? view.fields.filter(f => Object.values(f.tones ?? {}).some(needsPerson))
    : [];
/** The view a row (or a search hit) opens: the declared read with its input taken from the row. Undefined when the row lacks a value the read needs. */
export function openRef(open: ViewOpen, row: Record<string, unknown>, source: string): ViewRef | undefined {
  const input: Record<string, unknown> = {};
  for (const [param, from] of Object.entries(open.params)) {
    const value = row[from];
    if (value === undefined || value === null || value === '') return undefined;
    input[param] = value;
  }
  return { capability: open.capability, input, title: open.title, source };
}
/** The declared view as the browser gets it beside the output: the declaration, whose it is, and whether a row can be added to the conversation. */
/**
 * `rowViews` is set for a view of Clew's own connectors only (the combined errand list, D35 item 4): each row may then
 * carry the view it opens (`view`, a ViewRef into the connector the row came from), the output may name the systems
 * that did not answer (`unanswered`) and say how many rows it left out (`omitted`, a positive whole number beside the
 * rows, such as the 500 rows a competence list is cut at). A connector outside Clew never gets it, so its rows open
 * only its own reads and nothing of its output beside the rows is read as such.
 *
 * `external` is set where the rows live in a system outside Clew: the connector's kind, as the registry knows it, is
 * not Clew's own domain (`passthrough` or `derived`, D3: the data lives in the connected system and Clew keeps refs and
 * audit rows only; every connector registered over the protocol is one, and so is the calendar). The view then says
 * that nothing of it is stored in Clew. A view of a `core` connector says nothing of the kind: its rows are Clew's own
 * register, or Clew's combination of other systems' answers.
 */
export type PanelViewSpec = View & {
  capability: string;
  connector: string;
  source: string;
  chip: boolean;
  rowViews?: boolean;
  external?: boolean;
  /**
   * The people the output's records name (`subject` on a person, D97 item 6), from the key on the record (the source's,
   * a user name) to Clew's key for the person, their id (D122), so a name links to `/people/<id>`. A key nobody of the
   * reader's organisation holds when the read is answered is absent, and its record links nowhere.
   */
  people?: Record<string, string>;
};

/**
 * A view as a tool in the menu (D40): one click away on every page, under Verktyg. Any read that declares a view and
 * opens without input can be one; an administrator chooses which, view by view. A connector may say what a view's row
 * is called and which of Clew's icons it carries; without that the row takes the capability's title and a plain icon. The same list of
 * icons serves an area (D41, D71): the area's icon marks its cards and views beside the area's name.
 */
export const MENU_ICONS = [
  'phone',
  'people',
  'book',
  'document',
  'chart',
  'search',
  'clock',
  'link',
  'calendar',
  'bell',
] as const;
export const MenuIconSchema = literals(MENU_ICONS, {
  description: "One of Clew's icons. The connector sends a name, never a drawing.",
});
export type MenuIcon = (typeof MENU_ICONS)[number];
export const MenuHintSchema = Type.Object(
  {
    label: Type.String({
      minLength: 1,
      maxLength: 24,
      description: 'Swedish. The row in the menu, the name of the tool: "Telefonbok".',
    }),
    icon: MenuIconSchema,
  },
  {
    additionalProperties: false,
    description:
      "How this capability's view is named and marked when an administrator puts it in Clew's menu under Verktyg (D40). Only on a read that declares a view and needs no input.",
  },
);
export type MenuHint = Static<typeof MenuHintSchema>;
/**
 * How many views an installation may place in the row under the header (D152), across every connector: the row is one
 * line beside Clew's own pages on a wide window, so the place is scarce and the server refuses the next one.
 */
export const ROW_TOOLS_MAX = 3;
/**
 * A menu row as the browser gets it: a view an administrator put in the menu, only for a person who may call its read.
 * `row` is set when the administrator placed it in the row under the header, among Clew's own pages, in place of the
 * "Verktyg" menu (D152).
 */
export const MenuEntrySchema = object({
  connector: Type.String(),
  source: Type.String(),
  capability: Type.String(),
  title: Type.String(),
  label: Type.String(),
  icon: MenuIconSchema,
  row: Type.Optional(Type.Literal(true)),
});
export type MenuEntry = Static<typeof MenuEntrySchema>;
/**
 * A read a person may open, as the browser gets it (D116): its title and, when it declares how it is drawn (D38), the
 * kind of its view. Every one has a page of its own at `/tools/<capability>`; one that answers with rows (a `table` or a
 * `list`) is opened there, anything else beside the page it was opened from. Only for a person who may call the read: a
 * read the person may not call is missing from the list exactly as one that does not exist.
 */
export const ViewEntrySchema = object({
  capability: Type.String(),
  title: Type.String(),
  kind: Type.Optional(
    Type.Union([
      Type.Literal('table'),
      Type.Literal('list'),
      Type.Literal('detail'),
      Type.Literal('record'),
      Type.Literal('text'),
      Type.Literal('document'),
      Type.Literal('metrics'),
      Type.Literal('series'),
      Type.Literal('activity'),
    ]),
  ),
  page: Type.Optional(
    Type.String({
      maxLength: 200,
      pattern: '^/[^/]',
      description:
        "Clew's own page where the read's rows are worked through, a path inside Clew: whatever opens the read without input leads there instead of to the read's page, which stays for an address that names it. Only a read of Clew's own connectors has one (`Capability.page`).",
    }),
  ),
  /**
   * The input property the read takes one person's key in (its `person.param`, D117), when it takes one: what a page
   * that opens the read for a person fills in (a plan's item tied to the read, D124).
   */
  person: Type.Optional(Type.String()),
  /**
   * Beside `person`: the relations to that person the read admits (D117, `PersonRelation`; `self` and `managed` when
   * it declares none), so a page offers to open it for a person only where the server would answer (D124).
   */
  admits: Type.Optional(Type.Array(Type.String())),
  /**
   * The assistant may make this read for the person (D141 rule 4): it is among the tools the model is offered for
   * them, the read's own `model`, its connector's assistant switch and the read's switch all allowing it (D122 item
   * 4). Absent where it may not, so the pane beside a page that shows the read says so before anything is asked.
   */
  assistant: Type.Optional(Type.Literal(true)),
});
export type ViewEntry = Static<typeof ViewEntrySchema>;
/** Whether a view answers with rows (a `table` or a `list`): a list a person works through, which is a page (D116). */
export const answersWithRows = (kind: string | undefined): boolean => kind === 'table' || kind === 'list';
/**
 * A connected system as the browser gets it for its mark (D71): the source's word and its place in the order the
 * administrator registered the systems, which gives the mark its hue. `ordinal` is null for Clew's own (the house).
 */
export const SystemMarkSchema = object({
  connector: Type.String(),
  source: Type.String(),
  ordinal: Type.Union([Type.Integer({ minimum: 1 }), Type.Null()]),
});
export type SystemMark = Static<typeof SystemMarkSchema>;
/**
 * The ordinal a newly registered system takes (D71): the lowest one no other system holds. A removed system frees its
 * place and its colour for the next one, and the others keep theirs.
 */
export const nextOrdinal = (taken: Iterable<number | null | undefined>) => {
  const held = new Set(taken);
  let n = 1;
  while (held.has(n)) n++;
  return n;
};

/** What a search can find (D26): a document or a passage of one, a person, a case, a room. */
export const SearchKind = Type.Union([
  Type.Literal('document'),
  Type.Literal('person'),
  Type.Literal('case'),
  Type.Literal('room'),
]);
export type SearchKind = Static<typeof SearchKind>;
/**
 * One thing a connector's `<id>.search` found (D26): found text with where it lives and who keeps it current. `ref` is
 * the connector's own id for it, stable, and what `<id>.fetch` takes back. Clew stores refs, never the text.
 */
export const SearchHitSchema = object({
  ref: Type.String({ minLength: 1, maxLength: 200, pattern: '^[A-Za-z0-9:_.@-]+$' }),
  kind: SearchKind,
  /** Swedish or the document's own title. */
  label: Type.String({ minLength: 1, maxLength: 200 }),
  /** The passage that matched, or a summary; what the model reads and the person sees under the title. */
  snippet: Type.String({ maxLength: 1200 }),
  /** Where to open it, in the source system. */
  link: Type.Optional(sourceLink),
  /** The source as shown to the person: "Eneo", "Intranätet". */
  source: Type.String({ minLength: 1, maxLength: 80 }),
  /** The heading of the passage inside the document, when the source knows it. */
  section: Type.Optional(Type.String({ maxLength: 200 })),
  /** Who keeps the document current: a role or a unit, never a person's name. */
  owner: Type.Optional(Type.String({ maxLength: 120 })),
  updatedAt: Type.Optional(instant),
  /** When the document was last reviewed, and how often the owner means to; the composite marks it stale from these. */
  reviewedAt: Type.Optional(instant),
  reviewIntervalDays: Type.Optional(Type.Integer({ minimum: 1, maximum: 3650 })),
  /** The source's own relevance, higher is better; only compared within one source. */
  score: Type.Optional(Type.Number()),
  /** The person or unit the hit is (D97 item 6): hits from several sources about the same one become one. */
  subject: Type.Optional(SubjectSchema),
});
export type SearchHit = Static<typeof SearchHitSchema>;
/** What `<id>.search` returns. */
export const SearchOutputSchema = object({ rows: Type.Array(SearchHitSchema, { maxItems: 50 }) });
export type SearchOutput = Static<typeof SearchOutputSchema>;
/** One source's part in a fan-out: it answered, it did not answer, or it did not answer in time. */
export const SearchSourceSchema = object({
  id: Type.String(),
  source: Type.String(),
  status: Type.Union([Type.Literal('ok'), Type.Literal('unavailable'), Type.Literal('timeout')]),
});
export type SearchSource = Static<typeof SearchSourceSchema>;
/** What the composite `clew.search` returns: merged hits, each marked stale or not (null when the source gives no date), and every source's status. */
export const SearchResultSchema = object({
  /**
   * `view` is the read that shows this hit in the panel, when its source declares one (D38): a person's contact card, a
   * case. `sources` is set on a hit that several sources found about the same entity (D97 item 6): every source that
   * answered for it, the hit's own first, in the order their hits came; the hit itself is the first one's.
   */
  rows: Type.Array(
    object({
      ...SearchHitSchema.properties,
      stale: Type.Union([Type.Boolean(), Type.Null()]),
      connector: Type.String(),
      view: Type.Optional(ViewRefSchema),
      sources: Type.Optional(Type.Array(object({ connector: Type.String(), source: Type.String() }), { minItems: 2 })),
    }),
  ),
  sources: Type.Array(SearchSourceSchema),
});
export type SearchResult = Static<typeof SearchResultSchema>;
/**
 * The shared state of an errand (D89): whose move it is, in words every case system can answer in, so that lists from
 * several systems are ordered together. The order here is the order a list is drawn in.
 */
export const ERRAND_STATES = ['waiting-on-me', 'new', 'active', 'waiting-on-others', 'closed'] as const;
export const ErrandState = literals(ERRAND_STATES, {
  description:
    '`waiting-on-me`: the person has to act. `new`: nobody has started. `active`: being handled. `waiting-on-others`: someone else has to act. `closed`: finished.',
});
export type ErrandState = (typeof ERRAND_STATES)[number];
/**
 * One errand as a case system's connector lists it (D35, D89): what Clew needs to list, order and make a card of, and
 * nothing that names a person. The free text and everything only one system has are in the connector's own view.
 */
export const ErrandRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^errand:[a-z][a-z0-9-]*:[A-Za-z0-9:_.-]+$',
      description:
        "`errand:<connector id>:<the system's own identity>`, stable. What `<id>.errand` takes back. Clew treats it as opaque.",
    }),
    label: Type.String({
      minLength: 1,
      maxLength: 200,
      description:
        'The errand number and the category or type display name. Never the title, a name or an account: it is the only errand text a card title or a conversation may carry.',
    }),
    state: ErrandState,
    status: Type.String({ minLength: 1, maxLength: 80, description: "Swedish. The system's own name for the status." }),
    waitingOn: Type.Optional(
      Type.String({ minLength: 1, maxLength: 80, description: 'Swedish. Who or what the errand waits on.' }),
    ),
    since: { ...instant, description: 'When the errand last changed.' },
    dueAt: Type.Optional({ ...instant, description: 'The deadline, where the system has one on the errand.' }),
    area: Type.String({
      minLength: 1,
      maxLength: 80,
      description:
        'Swedish. The business area or namespace, as a label. Clew never reads it for access: the case system decides what the person sees.',
    }),
    link: Type.Optional({ ...sourceLink, description: 'The errand in its own system.' }),
  },
  "One errand in a case system's list (D35, D89).",
);
export type ErrandRow = Static<typeof ErrandRowSchema>;
/** What `<id>.errands` returns. */
export const ErrandsOutputSchema = object(
  { rows: Type.Array(ErrandRowSchema, { maxItems: 500 }) },
  "What `<id>.errands` returns: the person's errands in this system, as the system lets them see them.",
);
export type ErrandsOutput = Static<typeof ErrandsOutputSchema>;
/** What `<id>.errands` and the composite `clew.errands` take: the errands assigned to the person or their group, or the ones the person reported. */
export const ErrandsInputSchema = object({
  view: Type.Optional(Type.Union([Type.Literal('assigned'), Type.Literal('reported')])),
});
export type ErrandsInput = Static<typeof ErrandsInputSchema>;
/**
 * What the composite `clew.errands` returns (D35 item 4): every system's rows in one list, each marked with the
 * connector it came from and the view that opens it there, and every system's part in the answer. `unanswered` names
 * the systems that did not answer, as a person reads them.
 */
export const ErrandsResultSchema = object({
  rows: Type.Array(
    object({
      ...ErrandRowSchema.properties,
      connector: Type.String(),
      system: Type.String(),
      view: Type.Optional(ViewRefSchema),
    }),
  ),
  systems: Type.Array(SearchSourceSchema),
  unanswered: Type.Array(Type.String()),
});
export type ErrandsResult = Static<typeof ErrandsResultSchema>;
/** A calendar day, `YYYY-MM-DD`, read in Swedish time: a round's dates, the day a talk was held, an action point's due date. */
const calendarDay = Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$', maxLength: 10 });
/** A user's account name as provisioned (SCIM `userName`, D68): what another system knows a person by, since it cannot know Clew's ids. */
const userName = Type.String({ minLength: 1, maxLength: 512 });
/**
 * Where something a person ordered or reported stands, seen from the person who waits for it (D123): whose move it is,
 * in words every service desk can answer in, so that lists from several systems are ordered together. The names are the
 * errand states' where the meaning is the same; a request has no `waiting-on-others`, since everything open waits on the
 * desk. A list is drawn with what waits on the person first, then what is open (`new` or `active`), then `closed`.
 */
export const REQUEST_STATES = ['waiting-on-me', 'new', 'active', 'closed'] as const;
export const RequestState = literals(REQUEST_STATES, {
  description:
    '`waiting-on-me`: the desk has asked the person something, or waits for them to confirm or collect. `new`: received, nobody has started. `active`: being handled, a delivery on its way included. `closed`: delivered, solved or withdrawn.',
});
export type RequestState = (typeof REQUEST_STATES)[number];
/**
 * One thing a person ordered or reported, as a service desk's connector lists it for that person (D123): what Clew
 * needs to list and order it, and nothing that names a person. The free text is in the connector's own view of one
 * request, read live.
 */
export const RequestRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^request:[a-z][a-z0-9-]*:[A-Za-z0-9:_.-]+$',
      description:
        "`request:<connector id>:<the system's own identity>`, stable. What the read the view's `open` names takes back. Clew treats it as opaque.",
    }),
    label: Type.String({
      minLength: 1,
      maxLength: 200,
      description:
        'The request number and the category or type display name ("SD-4711 · Dator, Felanmälan"). Never the title, a description, a name or an account: it is the only text of the request a list, a model or a conversation may carry.',
    }),
    state: RequestState,
    status: Type.String({ minLength: 1, maxLength: 80, description: "Swedish. The system's own name for the status." }),
    since: { ...instant, description: 'When the person ordered or reported it.' },
    expectedAt: Type.Optional(
      Type.Union([calendarDay, instant], {
        description: 'When it is expected to be delivered or done, a day or an instant, where the system promises one.',
      }),
    ),
    link: Type.Optional({ ...sourceLink, description: 'The request in its own system.' }),
  },
  "One thing a person ordered or reported in a service desk's list (D123).",
);
export type RequestRow = Static<typeof RequestRowSchema>;
/** What `<id>.requests` and the composite `clew.requests` take: nothing. The source lists what the person ordered or reported. */
export const RequestsInputSchema = object({});
export type RequestsInput = Static<typeof RequestsInputSchema>;
/** What `<id>.requests` returns. */
export const RequestsOutputSchema = object(
  { rows: Type.Array(RequestRowSchema, { maxItems: 500 }) },
  'What `<id>.requests` returns: what the person ordered or reported in this system, as the system lets them see it.',
);
export type RequestsOutput = Static<typeof RequestsOutputSchema>;
/**
 * What the composite `clew.requests` returns (D123): every system's rows in one list, each marked with the connector it
 * came from and the view that opens it there, and every system's part in the answer. `unanswered` names the systems
 * that did not answer, as a person reads them. A row's `state` is Clew's Swedish word for the shared state, which the
 * requests module gives it; a connector answers the code (`RequestRow.state`).
 */
export const RequestsResultSchema = object({
  rows: Type.Array(
    object({
      ...RequestRowSchema.properties,
      state: Type.String({
        minLength: 1,
        maxLength: 40,
        description: "Swedish. Clew's word for where the request stands: Väntar på dig, Ny, Pågår or Stängd.",
      }),
      connector: Type.String(),
      system: Type.String(),
      view: Type.Optional(ViewRefSchema),
    }),
  ),
  systems: Type.Array(SearchSourceSchema),
  unanswered: Type.Array(Type.String()),
});
export type RequestsResult = Static<typeof RequestsResultSchema>;
/**
 * Where one person stands in the round of development talks (D96 item 2, D132): no talk yet, a talk booked, or held.
 * The order here is the order a list is drawn in.
 */
export const TALK_STATES = ['missing', 'booked', 'held'] as const;
export const TalkState = literals(TALK_STATES, {
  description:
    '`missing`: no talk is booked or held. `booked`: the system records when the talk is to take place. `held`: the manager has marked it held.',
});
export type TalkState = (typeof TALK_STATES)[number];
/** The period in which every person on a unit is due a talk with the unit's manager (D96 item 1). */
export const TalkRoundSchema = object(
  {
    label: Type.String({ minLength: 1, maxLength: 120, description: 'Swedish. The round as a person reads it.' }),
    opensOn: { ...calendarDay, description: 'The first day of the round.' },
    dueOn: { ...calendarDay, description: 'The day every talk of the round is due.' },
  },
  'The open round of development talks (D96 item 1).',
);
export type TalkRound = Static<typeof TalkRoundSchema>;
/**
 * One person in the round as the answering system lists them for a manager (D96 items 2 and 8): who, where they stand
 * and how many action points are open. Keyed on the user name; nothing of the talk's content.
 */
export const TalkRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^talk:[a-z][a-z0-9-]*:[A-Za-z0-9:_.-]+$',
      description: "`talk:<connector id>:<the system's own identity>`, stable. Clew treats it as opaque.",
    }),
    userName: { ...userName, description: 'The employee the talk is with, by their provisioned user name.' },
    name: Type.String({ minLength: 1, maxLength: 512, description: "The employee's name." }),
    state: TalkState,
    at: Type.Optional(
      Type.Union([calendarDay, instant], {
        description:
          'When the talk is booked (an instant), or the day it was held (a date). Absent when missing, and for a booked talk the system does not say the time of.',
      }),
    ),
    until: Type.Optional({ ...instant, description: 'For a booked talk: when it ends.' }),
    invited: Type.Optional(
      Type.Boolean({
        description:
          'For a booked talk: true when an invitation the system sent carries the booking, false when a manager registered the time by hand.',
      }),
    ),
    own: Type.Optional(
      Type.Boolean({
        description: "For a booked talk: true when the booking is the reader's own, so theirs to settle.",
      }),
    ),
    calendar: Type.Optional(
      Type.Union([object({ start: instant, end: instant }), object({ gone: Type.Literal(true) })], {
        description:
          'For a booked talk an invitation carries, when the calendar no longer holds what the booking says (D133): the time the event has now, or that it is gone. The booking stands until its manager settles it. Absent while they agree.',
      }),
    ),
    openCommitments: Type.Integer({
      minimum: 0,
      description: 'How many action points with this employee are open, from this round and earlier ones.',
    }),
    link: Type.Optional({ ...sourceLink, description: 'The talk in its own system.' }),
  },
  'One person in the round of development talks (D96).',
);
export type TalkRow = Static<typeof TalkRowSchema>;
/** What `<id>.talks` takes: nothing; the round and the people are the answering system's for the reader. */
export const TalksInputSchema = object({});
export type TalksInput = Static<typeof TalksInputSchema>;
/** What `<id>.talks` returns. */
export const TalksOutputSchema = object(
  {
    round: Type.Union([TalkRoundSchema, Type.Null()], { description: 'The open round; null when none is open.' }),
    rows: Type.Array(TalkRowSchema, { maxItems: 500 }),
    bookedUnknown: Type.Optional(
      Type.Boolean({
        description: 'True when the system could not tell who is booked, so a `missing` row may be booked.',
      }),
    ),
  },
  'What `<id>.talks` returns: the open round and one row per person the reader manages a talk with.',
);
export type TalksOutput = Static<typeof TalksOutputSchema>;
/** Who an action point is for (D96 item 4): the employee the talk is with, or their manager. */
export const COMMITMENT_OWNERS = ['employee', 'manager'] as const;
export const CommitmentOwner = literals(COMMITMENT_OWNERS);
export type CommitmentOwner = (typeof COMMITMENT_OWNERS)[number];
/** The text of an action point: one short line, never in a card, an audit row or a model's context (D96 item 6). */
const commitmentText = Type.String({ minLength: 1, maxLength: 280 });
/**
 * One action point (åtgärdspunkt, D96 item 4) as the answering system lists it: a short line, an owner, a due date and
 * done or open, tied to the employee the talk is with. Open ones from earlier rounds are listed, marked `carried`.
 */
export const CommitmentRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^commitment:[a-z][a-z0-9-]*:[A-Za-z0-9:_.-]+$',
      description: "`commitment:<connector id>:<the system's own identity>`, stable. Clew treats it as opaque.",
    }),
    userName: { ...userName, description: 'The employee the talk is with, by their provisioned user name.' },
    name: Type.String({ minLength: 1, maxLength: 512, description: "That employee's name." }),
    owner: CommitmentOwner,
    mine: Type.Boolean({ description: 'The reader is the owner.' }),
    text: { ...commitmentText, description: 'The action point as written. Free text about a person.' },
    dueOn: { ...calendarDay, description: 'The day it is due.' },
    done: Type.Boolean(),
    doneAt: Type.Optional({ ...instant, description: 'When it was marked done.' }),
    carried: Type.Boolean({ description: 'From an earlier round and still open.' }),
    link: Type.Optional({ ...sourceLink, description: 'The action point in its own system.' }),
  },
  'One action point from a development talk (D96).',
);
export type CommitmentRow = Static<typeof CommitmentRowSchema>;
/**
 * What `<id>.commitments` takes: `person`, a user name, asks for that employee's action points, for a manager of their
 * unit; without it, the reader's: the ones the reader owns and the ones about the reader (D96 item 4: both see them).
 */
export const CommitmentsInputSchema = object({ person: Type.Optional(userName) });
export type CommitmentsInput = Static<typeof CommitmentsInputSchema>;
/** What `<id>.commitments` returns. */
export const CommitmentsOutputSchema = object(
  { rows: Type.Array(CommitmentRowSchema, { maxItems: 500 }) },
  'What `<id>.commitments` returns: the action points the reader may see, as the system lets them see them.',
);
export type CommitmentsOutput = Static<typeof CommitmentsOutputSchema>;
/**
 * What the composite `clew.talks` returns to Clew's own pages (D96 item 8): the one source's answer, checked against
 * the shape, each row mapped to a person on the reader's own units (`personId`), with whether Clew can write
 * (`writable`: the built-in module answered) and the answering system as a person reads it (`source`).
 */
export const TalksResultSchema = object({
  round: TalksOutputSchema.properties.round,
  rows: Type.Array(object({ ...TalkRowSchema.properties, personId: id }), { maxItems: 500 }),
  bookedUnknown: TalksOutputSchema.properties.bookedUnknown,
  writable: Type.Boolean(),
  source: Type.String(),
});
export type TalksResult = Static<typeof TalksResultSchema>;
/**
 * What the composite `clew.commitments` returns (D96 item 8): as `clew.talks`, each row with `personId` (the employee)
 * and, only when `writable` and the reader may mark it done or open it again, `id`: the built-in module's own id of the
 * action point, which its write routes take. The reader may change their own, and a manager's point about someone they
 * manage now whose owner no longer manages that person (Q12).
 */
export const CommitmentsResultSchema = object({
  rows: Type.Array(object({ ...CommitmentRowSchema.properties, personId: id, id: Type.Optional(id) }), {
    maxItems: 500,
  }),
  writable: Type.Boolean(),
  source: Type.String(),
});
export type CommitmentsResult = Static<typeof CommitmentsResultSchema>;
/**
 * A manager registers when a talk is to take place (D132 item 4): a time agreed on that no invitation carries. Nothing is
 * sent and nothing is written to a calendar.
 */
export const TalkBookingBodySchema = object({ start: instant, end: instant });
export type TalkBookingBody = Static<typeof TalkBookingBodySchema>;
/**
 * What the manager whose booking it is decides about the meeting of an invitation (D133, D134). When the calendar no
 * longer holds what the booking says: `adopt` takes the time the event has now, `remove` takes the time off a talk whose
 * event is gone, and `keep` keeps the time of such a talk as one set by hand, with no invitation. When the meeting's
 * time has passed without the talk taking place: `missed` ends the invitation and takes the time off the talk.
 */
export const TALK_CALENDAR_DECISIONS = ['adopt', 'remove', 'keep', 'missed'] as const;
export type TalkCalendarDecision = (typeof TALK_CALENDAR_DECISIONS)[number];
export const TalkCalendarBodySchema = object({ decision: literals(TALK_CALENDAR_DECISIONS) });
export type TalkCalendarBody = Static<typeof TalkCalendarBodySchema>;
/** Marking a talk held (D96 item 2): the day it was held, today in Swedish time when absent. */
export const TalkHeldBodySchema = object({ heldOn: Type.Optional(calendarDay) });
export type TalkHeldBody = Static<typeof TalkHeldBodySchema>;
/** A manager adds an action point in a person's talk (D96 item 4). The text must not be blank, which the domain checks. */
export const CommitmentAddBodySchema = object({
  owner: CommitmentOwner,
  text: commitmentText,
  dueOn: calendarDay,
});
export type CommitmentAddBody = Static<typeof CommitmentAddBodySchema>;

/**
 * The follow-up dialogue (D118): a manager's dialogue about one unit, area by area, with the managers who follow it up.
 * An area is measured (its figure comes from the key-figure source the area names) or assessed (a manager sets its
 * state, per dimension where it has them). Areas, dimensions and questions are configuration an operator loads; the
 * assessments and activities are Clew's own records. A tone is Clew's: `ok`, `warn`, `alert`.
 */
export const DIALOGUE_TONES = ['ok', 'warn', 'alert'] as const;
export type DialogueTone = (typeof DIALOGUE_TONES)[number];
export const DialogueToneSchema = literals(DIALOGUE_TONES);
export const DIALOGUE_AREA_KINDS = ['measured', 'assessed'] as const;
export type DialogueAreaKind = (typeof DIALOGUE_AREA_KINDS)[number];
/**
 * The limits of the free text (D118 item 9), as big-boss-board had them; `note` is an activity's done note and
 * `ownNote` a manager's own note on an area (D120).
 */
export const DIALOGUE_TEXT_MAX = { activity: 4000, note: 1000, comment: 2000, ownNote: 4000 } as const;
const areaKey = Type.String({ pattern: '^[a-z][a-z0-9-]{0,39}$', maxLength: 40 });
const dimensionKey = Type.String({ pattern: '^[a-z][a-z0-9-]{0,39}$', maxLength: 40 });
/** An assessment as the dialogue shows it: the state, its comment, who set it and when. */
export const DialogueAssessmentSchema = object({
  tone: DialogueToneSchema,
  comment: Type.Optional(Type.String({ maxLength: DIALOGUE_TEXT_MAX.comment })),
  /** The author's name; absent once they were erased. */
  by: Type.Optional(Type.String({ maxLength: 200 })),
  at: Type.String({ maxLength: 40 }),
});
export type DialogueAssessment = Static<typeof DialogueAssessmentSchema>;
export const DialogueDimensionSchema = object({
  /** Empty for an area assessed as a whole. */
  key: Type.String({ maxLength: 40 }),
  /** Empty for an area assessed as a whole. */
  title: Type.String({ maxLength: 120 }),
  /** The newest first; the first is the state that counts. */
  history: Type.Array(DialogueAssessmentSchema, { maxItems: 200 }),
});
export type DialogueDimension = Static<typeof DialogueDimensionSchema>;
export const DialogueQuestionSchema = object({
  heading: Type.Optional(Type.String({ maxLength: 120 })),
  text: Type.String({ maxLength: 2000 }),
  /** The statement from the employee survey the question is drawn from. */
  basedOn: Type.Optional(Type.String({ maxLength: 2000 })),
});
export type DialogueQuestion = Static<typeof DialogueQuestionSchema>;
export const DialogueActivitySchema = object({
  id,
  text: Type.String({ maxLength: DIALOGUE_TEXT_MAX.activity }),
  dueOn: Type.Optional(calendarDay),
  /** Who answers for it: its owner's name, absent once they were erased. */
  owner: Type.Optional(Type.String({ maxLength: 200 })),
  /** The reader owns it. */
  mine: Type.Boolean(),
  doneAt: Type.Optional(Type.String({ maxLength: 40 })),
  doneNote: Type.Optional(Type.String({ maxLength: DIALOGUE_TEXT_MAX.note })),
  createdAt: Type.String({ maxLength: 40 }),
});
export type DialogueActivity = Static<typeof DialogueActivitySchema>;
/**
 * A manager's own note on an area of a unit (D120): free text only its author reads, looser than an activity: no owner,
 * no card, nothing to mark done, and it can be removed.
 */
export const DialogueNoteSchema = object({
  id,
  text: Type.String({ maxLength: DIALOGUE_TEXT_MAX.ownNote }),
  createdAt: Type.String({ maxLength: 40 }),
  /** Present when the text was changed after it was written. */
  editedAt: Type.Optional(Type.String({ maxLength: 40 })),
});
export type DialogueNote = Static<typeof DialogueNoteSchema>;
export const DialogueAreaSchema = object({
  key: areaKey,
  title: Type.String({ maxLength: 120 }),
  kind: literals(DIALOGUE_AREA_KINDS),
  /** For a measured area, the read about a unit that answers its figure (`<connector>.<read>`). */
  measure: Type.Optional(Type.String({ maxLength: 120 })),
  /** A fact about the area: how to read it, what the data says and does not. */
  info: Type.Optional(Type.String({ maxLength: 2000 })),
  /** The state that counts: the worst of the dimensions' newest assessments; absent while nothing is assessed. */
  tone: Type.Optional(DialogueToneSchema),
  dimensions: Type.Array(DialogueDimensionSchema, { maxItems: 10 }),
  questions: Type.Array(DialogueQuestionSchema, { maxItems: 50 }),
  activities: Type.Array(DialogueActivitySchema, { maxItems: 500 }),
  /** The reader's own notes on the area, the newest first (D120); nobody else's are ever here. */
  notes: Type.Array(DialogueNoteSchema, { maxItems: 500 }),
});
export type DialogueArea = Static<typeof DialogueAreaSchema>;
/** One unit's dialogue (`GET /api/dialogue/units/:unitId`): every configured area in order. */
export const DialogueUnitSchema = object({
  unit: object({
    id: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }),
    label: Type.String({ maxLength: 200 }),
    relation: literals(['own', 'below'] as const),
  }),
  areas: Type.Array(DialogueAreaSchema, { maxItems: 30 }),
  /** Clew's own module answers for the reader, so the dialogue can be written. */
  writable: Type.Boolean(),
});
export type DialogueUnit = Static<typeof DialogueUnitSchema>;
/** A manager sets an assessed area's state for a unit (D118 item 6); `dimension` only for an area that has them. */
export const DialogueAssessBodySchema = object({
  area: areaKey,
  dimension: Type.Optional(dimensionKey),
  tone: DialogueToneSchema,
  comment: Type.Optional(Type.String({ maxLength: DIALOGUE_TEXT_MAX.comment })),
});
export type DialogueAssessBody = Static<typeof DialogueAssessBodySchema>;
/** A manager adds an activity to a unit's area (D118 item 4); the due date is optional (item 5). */
export const DialogueActivityAddBodySchema = object({
  area: areaKey,
  text: Type.String({ minLength: 1, maxLength: DIALOGUE_TEXT_MAX.activity }),
  dueOn: Type.Optional(calendarDay),
});
export type DialogueActivityAddBody = Static<typeof DialogueActivityAddBodySchema>;
/** An activity's text and due date changed; `dueOn` null takes the date away. */
export const DialogueActivityEditBodySchema = object({
  text: Type.String({ minLength: 1, maxLength: DIALOGUE_TEXT_MAX.activity }),
  dueOn: Type.Union([calendarDay, Type.Null()]),
});
export type DialogueActivityEditBody = Static<typeof DialogueActivityEditBodySchema>;
/** An activity marked done, with an optional note on how it went. */
export const DialogueActivityDoneBodySchema = object({
  note: Type.Optional(Type.String({ maxLength: DIALOGUE_TEXT_MAX.note })),
});
export type DialogueActivityDoneBody = Static<typeof DialogueActivityDoneBodySchema>;
/** A manager writes a note of their own on a unit's area (D120). */
export const DialogueNoteAddBodySchema = object({
  area: areaKey,
  text: Type.String({ minLength: 1, maxLength: DIALOGUE_TEXT_MAX.ownNote }),
});
export type DialogueNoteAddBody = Static<typeof DialogueNoteAddBodySchema>;
/** A note's text changed by its author. */
export const DialogueNoteEditBodySchema = object({
  text: Type.String({ minLength: 1, maxLength: DIALOGUE_TEXT_MAX.ownNote }),
});
export type DialogueNoteEditBody = Static<typeof DialogueNoteEditBodySchema>;
/**
 * The areas, dimensions and questions of an organisation's dialogue (D118 item 3), as an operator loads them from a
 * file (`scripts/dialogue-areas.ts`). A question with `units` is shown only on those units and replaces the area's
 * general questions there, as big-boss-board's organisation-specific questions did.
 */
export const DialogueConfigSchema = object({
  areas: Type.Array(
    object({
      key: areaKey,
      title: Type.String({ minLength: 1, maxLength: 120 }),
      kind: literals(DIALOGUE_AREA_KINDS),
      measure: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
      info: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
      dimensions: Type.Optional(
        Type.Array(object({ key: dimensionKey, title: Type.String({ minLength: 1, maxLength: 120 }) }), {
          maxItems: 10,
        }),
      ),
      questions: Type.Optional(
        Type.Array(
          object({
            heading: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
            text: Type.String({ minLength: 1, maxLength: 2000 }),
            basedOn: Type.Optional(Type.String({ minLength: 1, maxLength: 2000 })),
            units: Type.Optional(
              Type.Array(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }), { minItems: 1, maxItems: 500 }),
            ),
          }),
          { maxItems: 200 },
        ),
      ),
    }),
    { minItems: 1, maxItems: 30 },
  ),
});
export type DialogueConfig = Static<typeof DialogueConfigSchema>;
/**
 * Introduction and leaving (D124): Clew's own domain. A plan is a checklist about one person for one event, anchored on
 * a day the manager enters (the first day, the last day), assembled from an administrator's layers; every open item is
 * a work item in its owner's stream. The phase of an item is its distance from that day.
 */
export const BOARDING_PHASES = [
  'beforeStart',
  'firstDay',
  'firstWeek',
  'first90Days',
  'later',
  'earlier',
  'last90Days',
  'lastWeek',
  'lastDay',
  'afterLeaving',
] as const;
export type BoardingPhase = (typeof BOARDING_PHASES)[number];
/** Swedish. Each phase as a plan's page heads it. */
export const BOARDING_PHASE_WORDS: Record<BoardingPhase, string> = {
  beforeStart: 'Före första dagen',
  firstDay: 'Första dagen',
  firstWeek: 'Första veckan',
  first90Days: 'De första 90 dagarna',
  later: 'Senare',
  earlier: 'Tidigare',
  last90Days: 'De sista 90 dagarna',
  lastWeek: 'Sista veckan',
  lastDay: 'Sista dagen',
  afterLeaving: 'Efter sista dagen',
};
/** How the reader stands to a plan (D124): its manager, the person it is about, or the owner of some of its items. */
export const BOARDING_ACCESS = ['manager', 'person', 'owner'] as const;
export type BoardingAccess = (typeof BOARDING_ACCESS)[number];
/** Swedish. An item's state as a list says it: done, past its due day, or still to do. */
export const BOARDING_ITEM_STATUS_WORDS = ['Klar', 'Försenad', 'Att göra'] as const;
export type BoardingItemStatus = (typeof BOARDING_ITEM_STATUS_WORDS)[number];
/** A plan's state: open, open with an item past its due day, open with every item done, or closed by its manager. */
export const BOARDING_PLAN_STATES = ['open', 'overdue', 'complete', 'closed'] as const;
export type BoardingPlanState = (typeof BOARDING_PLAN_STATES)[number];
/** An item's title as a manager may type one for one plan: one short line (free text about a person's plan, sealed). */
export const BOARDING_ITEM_TEXT_MAX = 200;
const boardingEvent = literals(BOARDING_EVENTS);
const boardingKind = literals(BOARDING_ITEM_KINDS);
const boardingOwnerRole = literals(BOARDING_OWNER_ROLES);
const personName = Type.String({ minLength: 1, maxLength: 512 });
const named = object({ id, name: personName });
/**
 * `POST /api/boarding/plans` and `POST /api/boarding/preview` (D124): the person, the event, the day the plan is anchored
 * on (the first day of an introduction, the last day of a leaving; entered or confirmed by the manager, never taken
 * from the directory) and, optionally, a buddy among the manager's reports.
 */
export const BoardingStartBodySchema = object({
  personId: id,
  event: boardingEvent,
  anchorOn: calendarDay,
  buddyId: Type.Optional(id),
});
export type BoardingStartBody = Static<typeof BoardingStartBodySchema>;
/**
 * `POST /api/boarding/plans/:id/items`: an item the manager adds to one plan. Its title is free text, sealed at rest. It
 * ties to nothing: `tiedTo` is an administrator's, on a layer's item, and a body that carries one is refused.
 */
export const BoardingItemAddBodySchema = object({
  title: Type.String({ minLength: 1, maxLength: BOARDING_ITEM_TEXT_MAX * 2 }),
  kind: boardingKind,
  ownerRole: boardingOwnerRole,
  dueOn: calendarDay,
});
export type BoardingItemAddBody = Static<typeof BoardingItemAddBodySchema>;
/**
 * `POST /api/boarding/layers/import`: a whole file of layers as the page read it (`parseBoardingImport`), each row
 * checked again on the server with the same rule. Lengths here are bounds; the characters are counted there.
 */
export const BoardingImportBodySchema = object({
  rows: Type.Array(
    object({
      row: Type.Integer({ minimum: 2, maximum: BOARDING_IMPORT_ROWS_MAX + 1 }),
      layer: Type.String({ minLength: 1, maxLength: BOARDING_LAYER_NAME_MAX * 2 }),
      event: boardingEvent,
      condition: literals(BOARDING_CONDITIONS),
      value: Type.Union([Type.String({ minLength: 1, maxLength: BOARDING_VALUE_MAX * 2 }), Type.Null()]),
      title: Type.String({ minLength: 1, maxLength: BOARDING_TITLE_MAX * 2 }),
      kind: boardingKind,
      owner: boardingOwnerRole,
      offsetDays: Type.Integer({ minimum: -BOARDING_OFFSET_MAX, maximum: BOARDING_OFFSET_MAX }),
      tiedTo: Type.Union([Type.String({ minLength: 1, maxLength: BOARDING_TIED_TO_MAX * 2 }), Type.Null()]),
    }),
    { minItems: 1, maxItems: BOARDING_IMPORT_ROWS_MAX },
  ),
});
export type BoardingImportBody = Static<typeof BoardingImportBodySchema>;
/** One item of a plan as its page and the read `boarding.plan` list it. */
export const BoardingItemRowSchema = object({
  id,
  title: Type.String({ minLength: 1, maxLength: BOARDING_ITEM_TEXT_MAX * 2 }),
  kind: boardingKind,
  kindLabel: Type.String({ maxLength: 40 }),
  ownerRole: boardingOwnerRole,
  /** Swedish: "Chef", "Medarbetaren", "Fadder". */
  ownerLabel: Type.String({ maxLength: 40 }),
  /** The owner's name; absent once the owner was erased. */
  owner: Type.Optional(personName),
  ownerId: Type.Optional(id),
  mine: Type.Boolean({ description: 'The reader owns it.' }),
  dueOn: calendarDay,
  phase: literals(BOARDING_PHASES),
  phaseLabel: Type.String({ maxLength: 40 }),
  done: Type.Boolean(),
  doneAt: Type.Optional(instant),
  status: literals(BOARDING_ITEM_STATUS_WORDS),
  /** What the item is done with (D124 item 3, `boardingTieOf`): only on an item the reader may tick. */
  tiedTo: Type.Optional(Type.String({ maxLength: BOARDING_TIED_TO_MAX * 2 })),
  /** A manager typed it for this plan: free text, never on a card. False for an item from a layer. */
  added: Type.Boolean(),
  /** The reader may tick it off or open it again: its owner, or the plan's manager, while the plan is open. */
  canTick: Type.Boolean(),
});
export type BoardingItemRow = Static<typeof BoardingItemRowSchema>;
/**
 * One plan (D124), what `boarding.plan` and `GET /api/boarding/plans/:id` answer: the plan, its items grouped by phase
 * for the page, and the same items as `rows` for the declared view. An owner who is neither the plan's manager nor its
 * person (a buddy) is given the items they own and no others.
 */
export const BoardingPlanOutputSchema = object({
  heading: Type.Optional(Type.String({ maxLength: 120 })),
  note: Type.Optional(Type.String({ maxLength: 200 })),
  plan: object({
    id,
    personId: id,
    name: personName,
    userName: Type.Union([Type.String({ maxLength: 512 }), Type.Null()]),
    event: boardingEvent,
    anchorOn: calendarDay,
    buddy: Type.Union([named, Type.Null()]),
    startedBy: Type.Union([named, Type.Null()]),
    startedAt: instant,
    closedAt: Type.Union([instant, Type.Null()]),
    done: Type.Integer({ minimum: 0 }),
    total: Type.Integer({ minimum: 0 }),
    access: literals(BOARDING_ACCESS),
  }),
  phases: Type.Array(
    object({
      phase: literals(BOARDING_PHASES),
      label: Type.String({ maxLength: 40 }),
      items: Type.Array(BoardingItemRowSchema),
    }),
  ),
  rows: Type.Array(BoardingItemRowSchema, { maxItems: 1000 }),
});
export type BoardingPlanOutput = Static<typeof BoardingPlanOutputSchema>;
/** `boarding.plan`: one plan, by its id. Who may read it is the use case's check (D117: a plan id names no person). */
export const BoardingPlanInputSchema = object({ plan: id });
export type BoardingPlanInput = Static<typeof BoardingPlanInputSchema>;
/** One plan in a list (`GET /api/boarding/plans`, a person's plans): status and counts, no item. */
export interface BoardingPlanSummary {
  id: string;
  personId: string;
  name: string;
  userName: string | null;
  event: BoardingEvent;
  anchorOn: string;
  startedAt: string;
  closedAt: string | null;
  done: number;
  total: number;
  /** Open items the reader owns. */
  waiting: number;
  /** Open items past their due day. */
  overdue: number;
  state: BoardingPlanState;
}
/**
 * `GET /api/boarding/plans` (D124 item 12): the list a manager works from and whom the place in the rail applies to, in
 * one read. Every list is open plans only, the nearest day first.
 */
export interface BoardingPlansOutput {
  /** The open plans of the reader's reports, and those the reader holds for someone since deactivated. */
  rows: BoardingPlanSummary[];
  /** The open plans about the reader themself, never among `rows`; `waiting` counts the items they own. */
  own: BoardingPlanSummary[];
  /** The reader manages a unit now (D99): the list is theirs even while no plan is on it. */
  manages: boolean;
}
/** `GET /api/boarding/people/:personId`: one person's plans, as the plan page opens on them. */
export interface BoardingPersonOutput {
  person: { id: string; name: string; userName: string | null; enabled: boolean };
  /** The reader manages the person now, so may start a plan; the person cannot start their own. */
  canStart: boolean;
  /** Open plans first, newest first, then closed ones. */
  plans: BoardingPlanSummary[];
  /** Whom the reader may choose as a buddy: their other reports, by name. Empty unless `canStart`. */
  buddies: Array<{ id: string; name: string }>;
  /**
   * The start date of an employment the directory sent, ahead within the suggestion window and with no introduction:
   * only a suggestion for the first day, which the manager confirms or changes (D124; Clew holds no directory dates).
   */
  suggestedFirstDay?: string;
}
/** `POST /api/boarding/preview`: what starting the plan would make, the start dialog's last step. Nothing is written. */
export interface BoardingPreview {
  person: { id: string; name: string };
  event: BoardingEvent;
  anchorOn: string;
  buddy: { id: string; name: string } | null;
  /**
   * The layers that apply, in the order their items are assembled: everyone, unit, position, employment type. A layer
   * on a unit the directory names carries the unit's name, `unitLabel`.
   */
  layers: Array<{ id: string; name: string; condition: BoardingCondition; value: string | null; unitLabel?: string }>;
  /** The items in due order, each with its owner, its phase and the layer it comes from. */
  items: Array<{
    title: string;
    kind: BoardingItemKind;
    ownerRole: BoardingOwnerRole;
    owner: { id: string; name: string };
    dueOn: string;
    phase: BoardingPhase;
    layerId: string;
  }>;
}
/** One report whose employment starts within the suggestion window and who has no introduction (D124). */
export interface BoardingSuggestion {
  personId: string;
  name: string;
  userName: string | null;
  startOn: string;
}
export interface BoardingSuggestionsOutput {
  rows: BoardingSuggestion[];
}
/**
 * `GET /api/boarding/layers`: the organisation's layers, by event and name, each with its items in order. A layer on a
 * unit the directory names carries the unit's name, `unitLabel`.
 */
export interface BoardingLayersOutput {
  layers: Array<{
    id: string;
    event: BoardingEvent;
    name: string;
    condition: BoardingCondition;
    value: string | null;
    unitLabel?: string;
    updatedAt: string;
    items: Array<{
      id: string;
      title: string;
      kind: BoardingItemKind;
      ownerRole: BoardingOwnerRole;
      offsetDays: number;
      tiedTo: string | null;
      phase: BoardingPhase;
    }>;
  }>;
}
/** What an import did: layers in the file, added, replaced (their condition or items changed) and left as they were. */
export interface BoardingImportOutcome {
  layers: number;
  added: number;
  replaced: number;
  unchanged: number;
}

/**
 * One piece of news as a news source's connector lists it (D112, amended 2026-11-11): what Hem's "Nyheter" and the
 * list "Alla nyheter" draw, and nothing else. A row either leaves Clew by its `link` or opens in Clew by the read its
 * view's `open` names (by convention `<id>.newsItem`). No body, no image, no author: Clew is not a news site (vision).
 */
export const NewsRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^[A-Za-z0-9:_.@-]+$',
      description: "The source's own id for the item, stable. What the read the view's `open` names takes back.",
    }),
    title: Type.String({ minLength: 1, maxLength: 200, description: 'Swedish. The headline as the source has it.' }),
    sender: Type.String({
      minLength: 1,
      maxLength: 80,
      description: 'Swedish. Who published it, as a reader knows the sender: a department, a unit or the newsroom.',
    }),
    publishedAt: { ...instant, description: 'When it was published.' },
    link: Type.Optional({
      ...sourceLink,
      description:
        "The item in its own system, opened in a new tab. Without it the row opens in Clew through the view's `open`.",
    }),
  },
  "One piece of news in a news source's list (D112).",
);
export type NewsRow = Static<typeof NewsRowSchema>;
/** What `<id>.news` and the composite `clew.news` take: nothing. The source lists what the person may read. */
export const NewsInputSchema = object({});
export type NewsInput = Static<typeof NewsInputSchema>;
/** What `<id>.news` returns. */
export const NewsOutputSchema = object(
  { rows: Type.Array(NewsRowSchema, { maxItems: 100 }) },
  'What `<id>.news` returns: the news the person may read in this source, newest first or in any order; Clew orders them.',
);
export type NewsOutput = Static<typeof NewsOutputSchema>;
/**
 * What the composite `clew.news` returns (D112, amended 2026-11-11): every source's rows in one list, newest first,
 * each marked with the connector it came from, the source as a person reads it (`system`) and the view that opens it
 * there when the source declares one. A source that did not answer contributes nothing and is not named.
 */
export const NewsResultSchema = object({
  rows: Type.Array(
    object({
      ...NewsRowSchema.properties,
      connector: Type.String(),
      system: Type.String(),
      view: Type.Optional(ViewRefSchema),
    }),
  ),
});
export type NewsResult = Static<typeof NewsResultSchema>;

/** The most keys Clew sends in one call to a read about an entity (D97 item 7); a longer list is split. */
export const ENTITY_KEYS_MAX = 200;
/** The most columns "Alla" shows for one entity kind across the installation (D97 item 4), chosen by an administrator. */
export const ENTITY_COLUMNS_MAX = 3;
/**
 * What a capability's rows concern (D97 item 1). A source says what, never where: Clew places it from the declaration.
 * `param` only on a propose or execute: the input property that takes the key.
 */
export const EntityAboutSchema = object(
  {
    entity: EntityKind,
    param: Type.Optional({
      ...viewKey,
      description:
        'On a `propose` or `execute` only: the string property of the input that takes the key of the one entity it acts on. A read takes its keys in `keys` and declares none.',
    }),
  },
  "About a person or a unit (D97). A `read` takes `{ keys }` (an array of at most 200 strings, required) and answers `rows` (or its view's rows), one per key it knows, each with a string `key` it was asked with; a key outside the caller's scope is answered as no row, never as a refusal. It declares a `table` or `list` view, is never a tool (`model: false`), and may answer `heading` and `note`, two strings beside the rows. A `propose` or `execute` names in `param` the input property that takes one key. Clew decides where it shows: an action in the entity's menu, a read as a section on the opened entity, a `warn` or `alert` tone as a mark on its row, a table or list as a lens an administrator may offer.",
);
export type EntityAbout = Static<typeof EntityAboutSchema>;
/** An input property of a capability, as an ask names one: what `about.params` maps on both sides. */
const inputProperty = Type.String({ pattern: '^[A-Za-z][A-Za-z0-9_]*$', maxLength: 80 });
/**
 * An action about one record of a read of the same connector (D137 item 1): the read, and the action's input properties
 * mapped to the read's own, the mirror of a view's `open.params`. A record is its read and that read's input, as the
 * page's address holds it; no key a source made up for the purpose.
 */
export const RecordAboutSchema = object(
  {
    record: Type.String({
      pattern: '^[a-z][a-z0-9-]*\\.[a-zA-Z][a-zA-Z0-9]*$',
      maxLength: 80,
      description:
        "A `read` of this connector that answers one record: its view is `record`, `detail`, `text` or `document`, never rows. The action shows on that record's page, under its title.",
    }),
    params: Type.Record(inputProperty, inputProperty, {
      maxProperties: 20,
      additionalProperties: false,
      description:
        "At least one entry: an input property of this action, mapped to the input property of `record` it is filled from. Clew fills each from the input the record's page was read with; the person is never asked for one, and an answer for one is refused.",
    }),
  },
  "About one record of a read (D137). Only on a `propose` or `execute`. Clew lists the action on the record's page for a person who may call it and who can make the record's read with that input, fills the mapped properties from it and asks the rest (`asks`). A `propose` becomes a work item; an `execute` runs after the person's decision, as every execute does. The assistant may fill it in for the record that stands open (`clew.draftAction`), never send it.",
);
export type RecordAbout = Static<typeof RecordAboutSchema>;
/**
 * What a capability is about (D97, D137): a person or a unit (`entity`), or, on a propose or an execute, one record of
 * a read of the same connector (`record`). Two forms, told apart by which of `entity` and `record` they carry.
 */
export const AboutSchema = Type.Union([EntityAboutSchema, RecordAboutSchema], {
  description:
    "What the capability concerns, in one of two forms. `{ entity, param? }` (D97): a person or a unit. `{ record, params }` (D137): on a `propose` or an `execute` only, one record of a read of this connector, the action's inputs filled from the record's. A source says what, never where: Clew places it from the declaration.",
});
export type About = EntityAbout | RecordAbout;
/** The entity form of `about` (D97), or undefined for the record form and for nothing. */
export const aboutEntity = <A extends EntityAbout | RecordAbout>(
  about: A | undefined,
): Extract<A, { entity: unknown }> | undefined =>
  about && 'entity' in about ? (about as Extract<A, { entity: unknown }>) : undefined;
/** The record form of `about` (D137), or undefined for the entity form and for nothing. */
export const aboutRecord = (about: EntityAbout | RecordAbout | undefined): RecordAbout | undefined =>
  about && 'record' in about ? about : undefined;
/**
 * How a caller stands to a person they ask a source about (D97 item 8, D117), from Clew's own directory (D99): the person
 * themself (`self`), one of their direct reports (`managed`) or another active person of the organisation
 * (`colleague`); and, for a reader who holds the grant of that name (D121), `registrar` to every active person of their
 * organisation whom `self` or `managed` does not already name. A closed list, as `ENTITY_KINDS` is: a new relation is a
 * contract change that comes with the rule that resolves it.
 */
export const PERSON_RELATIONS = ['self', 'managed', 'colleague', 'registrar'] as const;
export type PersonRelation = (typeof PERSON_RELATIONS)[number];
/**
 * The person relations of the connector protocol (D117), the ones a manifest may admit and a connector may be told.
 * `registrar` (D121) is not among them: only a capability of Clew's own core connectors may admit it, so it never leaves
 * the installation, and the published protocol is the one D117 set. Opening it to a connector is a protocol change.
 */
export const PROTOCOL_PERSON_RELATIONS = ['self', 'managed', 'colleague'] as const satisfies readonly PersonRelation[];
export type ProtocolPersonRelation = (typeof PROTOCOL_PERSON_RELATIONS)[number];
/**
 * The relations to a person that are granted on their own rather than resolved from the organisation tree (D121): a
 * closed list, mapped from a provisioned group by an administrator with `admin.users` (as a capability is, D85) and
 * derived into the person's access. Never a name in `CAPABILITIES`: a capability is no relation to a person (D118).
 */
export const RELATION_GRANTS = ['registrar'] as const satisfies readonly PersonRelation[];
export type RelationGrant = (typeof RELATION_GRANTS)[number];
export const RelationGrantSchema = literals(RELATION_GRANTS);
export const isRelationGrant = (value: string): value is RelationGrant =>
  (RELATION_GRANTS as readonly string[]).includes(value);
/** The relations of the closed list among stored values, in the list's order; anything else is dropped. */
export const relationGrantsOf = (values: readonly string[] | undefined | null): RelationGrant[] =>
  RELATION_GRANTS.filter(r => values?.includes(r));
/**
 * How a caller stands to a unit (D117, both records): they manage it (`manages`), are placed on it without managing it
 * (`member`), or a manager who reports to them leads it (`below`, D99's reporting line one level down).
 */
export const UNIT_RELATIONS = ['manages', 'member', 'below'] as const;
export type UnitRelation = (typeof UNIT_RELATIONS)[number];
export type Relation = PersonRelation | UnitRelation;
export const RELATIONS: readonly Relation[] = [...PERSON_RELATIONS, ...UNIT_RELATIONS];
/**
 * Whom a call was about, as Clew records it (D150): the person or the unit by Clew's own key (a person's id, D122; a
 * unit's id) and the relations the capability admitted when the call was made. A saved answer keeps it of everyone
 * behind it, and is shown again only while the reader still stands to each of them as one of those relations. Never
 * sent to a connector, which is told the source's key.
 */
export const AboutSubjectSchema = Type.Object(
  {
    entity: EntityKind,
    id: Type.String({ minLength: 1, maxLength: 256 }),
    admits: Type.Array(literals(RELATIONS)),
  },
  { additionalProperties: false },
);
export interface AboutSubject {
  entity: EntityKind;
  id: string;
  admits: Relation[];
}
/** How many people and units a saved answer names at most (D150): past it the answer is kept as about more than Clew can say. */
export const ABOUT_SUBJECTS_MAX = 500;
/** What a capability that names a person admits when it does not say (D117): the person themself and their reports. */
export const STRICT_RELATIONS: readonly PersonRelation[] = ['self', 'managed'];
/** What a capability about a unit admits when it does not say (D117): a unit the caller manages. */
export const STRICT_UNIT_RELATIONS: readonly UnitRelation[] = ['manages'];
export const PersonRelationSchema = literals(PROTOCOL_PERSON_RELATIONS, {
  description:
    "`self`: the caller is the person. `managed`: the person reports to the caller (D99): placed without a manager's role on a unit the caller manages, or reporting to it from below (the managers of the nearest led units below it, and the people of units nobody leads in between); a co-manager of the caller's unit only when their line runs to a unit above it that the caller leads, never someone who manages the caller. `colleague`: any other active person of the caller's organisation.",
});
export const UnitRelationSchema = literals(UNIT_RELATIONS, {
  description:
    "`manages`: the caller holds a manager's role on the unit. `member`: the caller is placed on it otherwise. `below`: the unit is one the caller follows up from above (D117): the nearest unit below one they manage that has a manager, led by a manager who reports to them (D99's reporting line, one level down, never the whole branch).",
});
/**
 * Who may be asked about through a capability (D117). Clew resolves how the caller stands to every person the input
 * names before the connector is called, and lets through only the relations `admits` lists. On a capability about a
 * person the key is where `about` says (`keys`, or `about.param`); any other capability names the input property in
 * `param`.
 */
export const PersonAccessSchema = object(
  {
    param: Type.Optional({
      ...viewKey,
      description:
        "On a capability that is not `about` a person: the plain string property of the input that takes one person's key, a provisioned `userName`, such as the `person` of a read a row of a section opens. Absent on a capability about a person, whose key is in `keys` or `about.param`.",
    }),
    admits: Type.Optional(
      Type.Array(PersonRelationSchema, {
        minItems: 1,
        uniqueItems: true,
        description:
          'The relations a caller may have to a person this capability is asked about. Omitted means `["self", "managed"]`, the strictest that still lets a person read their own and a manager their reports\'.',
      }),
    ),
  },
  "Who may be asked about (D117). Clew resolves the caller's relation to every person the input names from its own directory before the connector is called: a key in `keys` the caller may not ask about is left out of the call, and a call whose single key names such a person, or holds anything but a string there, is refused as an unknown capability is, so the answer never tells whether the person exists. The relation of each key sent travels in the request body's `about`, which the assertion binds. A capability about a person, a `<id>.commitments` read, a read a row of a section about a person opens with the row's `key` and an execute's effect read name a person whether or not they declare this, and each such input must be a plain string property of the input schema; without `admits` they admit `self` and `managed`.",
);
export type PersonAccess = Static<typeof PersonAccessSchema>;
/**
 * What another system knows a unit by (D148): the directory's own word for the kind of identifier, and the value, such
 * as `{ type: 'ansvar', value: '11110000' }` for the code an economy system books the unit's costs on. A unit carries
 * any number of them, several of one type too. They are pushed with the unit over SCIM, stored as sent and told to a
 * connector whose capability asks for the type. Clew reads no meaning from one.
 */
export const UNIT_IDENTIFIER_TYPE_LENGTH = 64;
export const UNIT_IDENTIFIER_VALUE_LENGTH = 256;
/** The most identifiers one unit carries, as the other lists a directory sends for one resource (D114). */
export const UNIT_IDENTIFIER_LIMIT = 50;
export const UnitIdentifierSchema = object({
  type: Type.String({ minLength: 1, maxLength: UNIT_IDENTIFIER_TYPE_LENGTH }),
  value: Type.String({ minLength: 1, maxLength: UNIT_IDENTIFIER_VALUE_LENGTH }),
});
export type UnitIdentifier = Static<typeof UnitIdentifierSchema>;
/** Who may be asked about through a capability about a unit (D117): the relations a caller may have to the unit. */
export const UnitAccessSchema = object(
  {
    admits: Type.Optional(
      Type.Array(UnitRelationSchema, {
        minItems: 1,
        uniqueItems: true,
        description:
          'The relations a caller may have to a unit this capability is asked about. Omitted means `["manages"]`.',
      }),
    ),
    identifiers: Type.Optional(
      Type.Array(Type.String({ minLength: 1, maxLength: UNIT_IDENTIFIER_TYPE_LENGTH }), {
        minItems: 1,
        maxItems: 10,
        uniqueItems: true,
        description:
          'The types of unit identifier this capability reads (D148), spelled as the directory sends them, such as `["ansvar"]`. For every unit the call names, Clew sends the identifiers of these types the directory pushed with the unit, in `about.identifiers`, and none of any other type. Omitted means the capability is told none.',
      }),
    ),
  },
  'Who may be asked about through a capability whose `about.entity` is `unit` (D117). A unit key outside `admits` is left out of `keys`, and a call whose `about.param` names such a unit is refused as an unknown capability is.',
);
export type UnitAccess = Static<typeof UnitAccessSchema>;
/**
 * A page of an owned domain where the person writes about one entity (D95, D96): a core connector's in-process `about`
 * may name one, never a remote manifest. `href` may hold `{key}` and `{id}`, which the web fills in. A path (`/staff?…`)
 * is a page of its own, a destination; a query alone (`?talk={id}`) is something that lies over the page the way in is
 * drawn on, its parameters added to that page's address with everything else in it kept (D111 rule 5).
 */
export const EntityPageSchema = object({
  title: Type.String({ minLength: 1, maxLength: 60 }),
  href: Type.String({ minLength: 1, maxLength: 200, pattern: '^[/?]' }),
});
export type EntityPage = Static<typeof EntityPageSchema>;
/** How one source answered for a list or a section: it answered, it did not, or not in time. */
const entityAnswer = Type.Union([Type.Literal('ok'), Type.Literal('unavailable'), Type.Literal('timeout')]);
/**
 * An entity as the browser gets it (D97). `key` is Clew's key (D122): a person's id, a unit's id; it is the address
 * (`/people/<key>`, `/units/<key>`) and what "Just nu" and a card's row name. `sourceKey` is the key a source knows the
 * entity by and answers its rows with (`row.key`): a person's `userName`, a unit's id. `detail` is one line ("Lärare
 * 4–6 · Bergsåkers skola") when known; `id` is Clew's own id, never sent to a connector.
 */
export const EntityRefSchema = object({
  kind: EntityKind,
  key: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }),
  sourceKey: entityKey,
  name: Type.String(),
  hasPhoto: Type.Optional(Type.Boolean()),
  detail: Type.Optional(Type.String()),
  id: Type.Optional(id),
});
export type EntityRef = Static<typeof EntityRefSchema>;
/**
 * The source is Clew's own domain (D97): a core connector of Clew's, such as the talks module. A section and a lens's
 * fact line then name it "Clew", while a column's second line and the row menu's group keep its `source`.
 */
const own = Type.Optional(Type.Literal(true));
/** A read about an entity kind as a lens or a section (D97): whose it is, the connector's Swedish `source`, its view, and, for Clew's own domain, the page where the person writes. */
export const EntitySourceSchema = object({
  capability: Type.String(),
  connector: Type.String(),
  source: Type.String(),
  title: Type.String(),
  view: ViewSchema,
  page: Type.Optional(EntityPageSchema),
  /**
   * The reads of the same connector the reader may call that answer these rows without keys (their view's `byKey`,
   * D127): whatever opens one of them without input opens this source where it is placed, a lens's tab of the list.
   */
  overviews: Type.Optional(Type.Array(Type.String())),
  own,
});
export type EntitySource = Static<typeof EntitySourceSchema>;
/** One column on "Alla" (D97 item 4): one field of a source's view, chosen by an administrator. */
export const EntityColumnSchema = object({
  capability: Type.String(),
  source: Type.String(),
  title: Type.String(),
  field: ViewFieldSchema,
  own,
});
export type EntityColumn = Static<typeof EntityColumnSchema>;
/**
 * What a write asks the person for (D112 item 10): a closed list of kinds, each naming one property of the capability's
 * own input. Clew draws them as the first step of the action's dialog and merges the answers into the input the source
 * receives; the source never draws a form.
 */
export const ASK_KINDS = ['meeting', 'text', 'long-text', 'date', 'choice'] as const;
export type AskKind = (typeof ASK_KINDS)[number];
/** The most asks one capability declares. */
export const ASKS_MAX = 6;
const ASK_PROPERTY = '^[A-Za-z][A-Za-z0-9_]*$';
const askFields = {
  property: Type.String({
    pattern: ASK_PROPERTY,
    maxLength: 80,
    description:
      "The input property the person's answer fills: one of the input schema's `properties`, of a type the kind takes.",
  }),
  label: Type.String({ minLength: 1, maxLength: 80, description: 'Swedish. The field\'s label: "När", "Plats".' }),
  required: Type.Boolean({
    description:
      'Whether the person must answer before the last step. `true` whenever the input schema requires the property; an optional answer left empty is not sent.',
  }),
};
const askKind = <const K extends AskKind>(kind: K, description: string) => Type.Literal(kind, { description });
export const AskSchema = Type.Union(
  [
    object({
      kind: askKind(
        'meeting',
        'a meeting time, in a `string` property (format `date-time` when it declares one) that takes the start as an ISO 8601 instant. Clew suggests three free times from the person\'s own calendar, offers "Annan tid" and draws the chosen day.',
      ),
      ...askFields,
      durationMinutes: Type.Integer({
        minimum: 5,
        maximum: 480,
        description: 'For `meeting`: how long the meeting is, in minutes. Clew looks for free times this long.',
      }),
    }),
    object({
      kind: askKind('text', 'one line of text, in a `string` property without `enum` or `format`.'),
      ...askFields,
      search: Type.Optional(
        Type.String({
          pattern: '^[a-z][a-z0-9-]*\\.[a-zA-Z][a-zA-Z0-9]*$',
          maxLength: 80,
          description:
            'For `text` (D163): a `read` of this connector that takes `{ query }` and answers an `AskSearchOutput`, the answers it knows that match. Clew calls it as the person while they write; picking one writes its value, and anything else they write is the answer as written.',
        }),
      ),
    }),
    object({
      kind: askKind('long-text', 'a paragraph such as a message, in a `string` property without `enum` or `format`.'),
      ...askFields,
    }),
    object({
      kind: askKind(
        'date',
        'a calendar day as `YYYY-MM-DD`, in a `string` property (format `date` when it declares one).',
      ),
      ...askFields,
    }),
    object({
      kind: askKind('choice', "one of the property's `enum` values, each named in `options`."),
      ...askFields,
      options: Type.Array(
        object({
          value: Type.String({ minLength: 1, maxLength: 80, description: "One of the property's `enum` values." }),
          label: Type.String({ minLength: 1, maxLength: 80, description: 'Swedish. What the person reads.' }),
        }),
        {
          minItems: 2,
          maxItems: 8,
          description: "For `choice`: every value of the property's `enum` once, with its Swedish label, in order.",
        },
      ),
    }),
  ],
  { description: 'One thing a propose or an execute asks the person for, naming one property of its input.' },
);
export type Ask = Static<typeof AskSchema>;
/** The most answers a source suggests for one ask (D162): a bound on what a source sends. One that has more says so (`more`). */
export const ASK_OPTIONS_MAX = 25;
const AskOptionSchema = object({
  value: Type.String({ minLength: 1, maxLength: 400, description: 'The answer, as the ask takes it.' }),
  label: Type.String({ minLength: 1, maxLength: 120, description: 'Swedish. What the person is asked with.' }),
});
/** The longest text a person searches a source's answers with (D163). */
export const ASK_QUERY_MAX = 200;
/** What a `text` ask's `search` read answers (D163): the answers that match the query, the best first. */
export const AskSearchOutputSchema = object(
  {
    options: Type.Array(AskOptionSchema, {
      maxItems: ASK_OPTIONS_MAX,
      description: 'The answers that match, the best first, each value once; empty when none does.',
    }),
    more: Type.Optional(
      Type.Literal(true, {
        description: 'More answers match than `options` holds: the person writes more to see them.',
      }),
    ),
  },
  "What a text ask's `search` read answers for `{ query }`, what the person has written so far. It writes nothing.",
);
export type AskSearchOutput = Static<typeof AskSearchOutputSchema>;
/** `POST /api/asks/search`: the answers the source of a text ask knows for what the person has written (D163). */
export const AskSearchInput = object({
  capability: Type.String({ minLength: 1, maxLength: 120 }),
  property: Type.String({ minLength: 1, maxLength: 80 }),
  query: Type.String({ minLength: 1, maxLength: ASK_QUERY_MAX }),
});
export type AskSearchInput = Static<typeof AskSearchInput>;
/**
 * What a source suggests for one ask of an action on a work item (D162): the answer it would give, or the answers it
 * knows the person may mean. The source knows them from its own records of the person (the one computer registered to
 * them, the two units they are employed on), so the person is not asked for what the system holds.
 */
export const AskSuggestionSchema = object(
  {
    value: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 400,
        description: 'The one answer the source would give, as the ask takes it. Never with `options`.',
      }),
    ),
    options: Type.Optional(
      Type.Array(AskOptionSchema, {
        minItems: 2,
        maxItems: ASK_OPTIONS_MAX,
        description: 'The answers the person may mean, each value once. Never with `value`.',
      }),
    ),
    more: Type.Optional(
      Type.Literal(true, {
        description: 'The source knows more answers than `options` holds. Only with `options`.',
      }),
    ),
  },
  'What the source suggests for one ask: the one answer (`value`) or the answers to choose between (`options`).',
);
export type AskSuggestion = Static<typeof AskSuggestionSchema>;
/** The answers a source suggests for an action's asks (D162), one value a property: what an ask is filled in with before the person or the assistant has said anything. */
export function suggestedAnswers(action: { suggested?: Record<string, AskSuggestion> }): Record<string, string> {
  const answers: Record<string, string> = {};
  for (const [property, suggestion] of Object.entries(action.suggested ?? {}))
    if (typeof suggestion?.value === 'string' && suggestion.value.trim() && !suggestion.options)
      answers[property] = suggestion.value;
  return answers;
}
/**
 * The values a person gave for an action's asks (D112 item 10), by input property: an instant for a meeting, a day for a
 * date, an `enum` value for a choice, the text for the rest. Only the asked properties; Clew refuses anything else.
 */
export const AskValuesSchema = Type.Record(
  Type.String({ pattern: ASK_PROPERTY, maxLength: 80 }),
  Type.String({ maxLength: 4000 }),
  { maxProperties: ASKS_MAX, additionalProperties: false },
);
export type AskValues = Static<typeof AskValuesSchema>;
/** One thing a write will do (D112 item 10), as an `effect` read says it before anything is written. */
export const EffectRowSchema = object(
  {
    label: Type.String({
      minLength: 1,
      maxLength: 200,
      description: 'Swedish. What will be written: "Omtankesamtalet registreras".',
    }),
    detail: Type.Optional(
      Type.String({ maxLength: 400, description: 'Swedish. One line more: on what, with what values.' }),
    ),
    source: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 80,
        description:
          'Swedish. The system it is written in, as cards name a system ("Kalendern"), when it is not the connector\'s own `source`.',
      }),
    ),
  },
  'One thing the write will do, in one system.',
);
export type EffectRow = Static<typeof EffectRowSchema>;
export const EffectOutputSchema = object(
  {
    rows: Type.Array(EffectRowSchema, { minItems: 1, maxItems: 10 }),
    undoMinutes: Type.Optional(
      Type.Integer({
        minimum: 1,
        maximum: 1440,
        description:
          'How long the person can undo the write when the source lets them: "Du kan ångra bokningen i 10 minuter." Absent, Clew promises no undo.',
      }),
    ),
  },
  'What an `effect` read answers (D112 item 10): for exactly the input the execute would get, what it will write where, without writing anything. Drawn as "Det här händer", the dialog\'s last step.',
);
export type EffectOutput = Static<typeof EffectOutputSchema>;
/** `POST /api/threads/:id/effect` and `POST /api/entities/:kind/:key/effect`: the effect read's answer and whose it is. */
export const EffectPreviewSchema = object({
  ...EffectOutputSchema.properties,
  source: Type.String({ description: "The connector's `source`: the system of every row that names none." }),
});
export type EffectPreview = Static<typeof EffectPreviewSchema>;
/**
 * What a propose or an execute draws on its way (D112 item 10), resolved from the registered declaration on every read,
 * never from a draft: what it asks the person, whether "Det här händer" comes from an `effect` read, and the capability's
 * own description for when it does not. The web draws the dialog from it; a write without asks whose result can be
 * undone stays one press.
 */
export const ActionPathSchema = object({
  asks: Type.Array(AskSchema, {
    maxItems: ASKS_MAX,
    description:
      "What the person fills in, in the declared order. A property the action's own input, its rows or the entity already gives is left out.",
  }),
  effect: Type.Boolean({
    description: 'The capability declares an `effect` read: "Det här händer" is its answer for the filled-in input.',
  }),
  description: Type.String({ description: 'The capability\'s own description: "Det här händer" without an effect.' }),
});
export type ActionPath = Static<typeof ActionPathSchema>;
/** An action about an entity (D97): it shows in the entity's menu and runs through the human decision as every propose and execute does. */
export const EntityActionSchema = object({
  capability: Type.String(),
  connector: Type.String(),
  source: Type.String(),
  title: Type.String(),
  kind: Type.Union([Type.Literal('propose'), Type.Literal('execute')]),
  param: Type.String(),
  own,
  /** The way to the decision (D112 item 10); the entity's key is its `param` and never asked. */
  path: Type.Optional(ActionPathSchema),
});
export type EntityAction = Static<typeof EntityActionSchema>;
/**
 * "Just nu" on the list (D97 item 5): for one entity, how many of the reader's cards that name it wait for the reader's
 * decision (`act`) or are Clew's proposals (`proposals`), and the card when there is exactly one of those, so "1 att agera
 * på" opens it. An entity without such a card is absent.
 */
export const EntityAttentionSchema = object({
  /** Clew's key of the entity (`EntityRef.key`): a person's id, a unit's id. */
  key: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }),
  act: Type.Integer({ minimum: 0 }),
  proposals: Type.Integer({ minimum: 0 }),
  threadId: Type.Optional(id),
});
export type EntityAttention = Static<typeof EntityAttentionSchema>;
/** How many entities of a group one page of a list holds: twenty unless the reader chooses another of these. */
export const ENTITY_PAGE_SIZES = [20, 50, 100] as const;
export type EntityPageSize = (typeof ENTITY_PAGE_SIZES)[number];
/** The longest search a list takes: a name, or parts of one. */
export const ENTITY_WORDS_MAX = 100;
/** The most groups one selection names a page for; a group it does not name is at its first page. */
export const ENTITY_PAGES_MAX = 200;
export const ENTITY_PAGE_MAX = 1_000_000;
export const ENTITY_CAPABILITY_MAX = 121;
/** A capability's name as an address or a body names it: `<connector id>.<verb>`. */
const capabilityName = Type.String({ minLength: 3, maxLength: ENTITY_CAPABILITY_MAX });
/**
 * What the reader narrowed a list to (`POST /api/entities/:kind/list`, D161): the words of a search, one group, how many
 * a page holds, the page of each group that is past its first (`pages`, or `page` where one group is drawn alone), and
 * the lens the groups are ordered by. The server
 * applies all of it to everybody the reader may ask about and cuts the pages from what is left, so a search never looks
 * in one page alone. It is posted, never in an address, because the words are a person's name (D100 item 5). Whatever
 * names nothing of the reader's (a group, a lens, a page past the last, a `pageUnit` that is none of the groups drawn)
 * narrows nothing: a selection never empties a list by being mistaken.
 */
export const EntitySelectSchema = object({
  words: Type.Optional(Type.String({ maxLength: ENTITY_WORDS_MAX })),
  group: Type.Optional(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX })),
  /**
   * Answer the page of this group alone, with the counts and a lens's order still those of the whole selection: what a
   * step to another page of one unit asks for. A group that is not one of those drawn narrows nothing.
   */
  pageUnit: Type.Optional(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX })),
  size: Type.Optional(Type.Union([Type.Literal(20), Type.Literal(50), Type.Literal(100)])),
  /** The page of the group, where the answer draws one group alone: the reader's only one, or the one `group` names. */
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: ENTITY_PAGE_MAX })),
  pages: Type.Optional(
    Type.Array(
      object({
        group: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }),
        page: Type.Integer({ minimum: 1, maximum: ENTITY_PAGE_MAX }),
      }),
      { maxItems: ENTITY_PAGES_MAX },
    ),
  ),
  lens: Type.Optional(capabilityName),
});
export type EntitySelect = Static<typeof EntitySelectSchema>;
/**
 * A name, or the words of a search, as they are compared (D161): composed, so "å" typed as one letter is the "å" a
 * directory sent as an "a" and a ring, and lower-cased as Swedish. The one fold in TypeScript; the SQL that searches in
 * PostgreSQL (`matchesName`) is held to it by the provisioning store's contract.
 */
export const foldEntityName = (text: string) => text.normalize('NFC').toLocaleLowerCase('sv-SE');
/** The words of a search as the terms a name must hold: folded (`foldEntityName`) and split at blanks. */
export const entitySearchTerms = (words: string | undefined) =>
  foldEntityName(words ?? '')
    .split(/\s+/)
    .filter(Boolean);
/**
 * Whether a name holds every term of a search (`entitySearchTerms`), wherever in it: "an lind" finds Anna Lindqvist,
 * and the order typed is no matter.
 */
export const entityNameHolds = (name: string, terms: readonly string[]): boolean => {
  const folded = foldEntityName(name);
  return terms.every(term => folded.includes(term));
};
/** One value of a lens's title field and how many of the entities asked about have it ("Bokat", 3). */
export const EntityValueCountSchema = object({ value: Type.String(), count: Type.Integer({ minimum: 0 }) });
export type EntityValueCount = Static<typeof EntityValueCountSchema>;
/** The most values a summary counts; a source with more distinct values than this is counted for the first of them. */
export const ENTITY_VALUES_MAX = 50;
/**
 * A lens over everybody of a list or of one of its groups, as numbers (D161): how many entities were asked about (`of`),
 * how many of them the source has a row for (`covered`), how many of those rows need the reader (`marked`, with the
 * strongest `tone` among them), and the counts per value of the lens's title field where it is a status. The source is
 * asked about every one of them; none of its rows reaches the browser.
 */
export const EntitySummarySchema = object({
  capability: Type.String(),
  status: entityAnswer,
  of: Type.Integer({ minimum: 0 }),
  covered: Type.Integer({ minimum: 0 }),
  marked: Type.Integer({ minimum: 0 }),
  tone: Type.Optional(Type.Union([Type.Literal('warn'), Type.Literal('alert')])),
  values: Type.Array(EntityValueCountSchema, { maxItems: ENTITY_VALUES_MAX }),
});
export type EntitySummary = Static<typeof EntitySummarySchema>;
/**
 * `GET /api/entities/:kind` and `POST /api/entities/:kind/list` (D161): the entities the reader may ask about, a page of
 * each group. `allGroups` is every group of the reader's with how many it holds, whatever the selection, `people` how
 * many distinct entities the groups drawn hold before a search, and `found` how many of those the search leaves: someone
 * in two groups is one in both numbers. A group in `groups` carries `count`, everybody in it, `total`, how many of them
 * the selection leaves, `page`, the page drawn (brought inside what there is), and that page's `entities`. `attention` is about the entities drawn. `lens` is there when the selection named a lens the reader
 * may use: the groups are then in its order of need, and it holds the source's rows for the entities drawn, with its
 * summary over everybody of the groups drawn.
 */
export const EntityListSchema = object({
  kind: EntityKind,
  people: Type.Integer({ minimum: 0 }),
  found: Type.Integer({ minimum: 0 }),
  allGroups: Type.Array(object({ id: Type.String(), label: Type.String(), count: Type.Integer({ minimum: 0 }) })),
  groups: Type.Array(
    object({
      id: Type.String(),
      label: Type.String(),
      count: Type.Integer({ minimum: 0 }),
      total: Type.Integer({ minimum: 0 }),
      page: Type.Integer({ minimum: 1 }),
      entities: Type.Array(EntityRefSchema),
    }),
  ),
  columns: Type.Array(EntityColumnSchema, { maxItems: ENTITY_COLUMNS_MAX }),
  lenses: Type.Array(EntitySourceSchema),
  actions: Type.Array(EntityActionSchema),
  attention: Type.Array(EntityAttentionSchema),
  lens: Type.Optional(
    object({
      capability: Type.String(),
      status: entityAnswer,
      rows: Type.Array(Type.Record(Type.String(), Type.Unknown())),
      heading: Type.Optional(Type.String()),
      note: Type.Optional(Type.String()),
      summary: EntitySummarySchema,
    }),
  ),
});
export type EntityList = Static<typeof EntityListSchema>;
export type EntityGroup = EntityList['groups'][number];
/** The most keys one rows read takes: a page that draws more asks in several. */
export const ENTITY_ROWS_KEYS_MAX = 1000;
/**
 * `POST /api/entities/:kind/rows`: one source about the entities a page draws, named by Clew's key (D122). The keys go
 * in the body, never in an address; one that is not on the reader's list is left out, and the source is asked about the
 * rest alone (D161).
 */
export const EntityRowsInputSchema = object({
  capability: capabilityName,
  keys: Type.Array(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }), { maxItems: ENTITY_ROWS_KEYS_MAX }),
});
export type EntityRowsInput = Static<typeof EntityRowsInputSchema>;
/**
 * The answer: the source's rows for the entities asked about. Each row carries `key`, the source's key of its entity
 * (`EntityRef.sourceKey`); an entity without a row is absent.
 */
export const EntityRowsSchema = object({
  capability: Type.String(),
  status: entityAnswer,
  rows: Type.Array(Type.Record(Type.String(), Type.Unknown())),
  heading: Type.Optional(Type.String()),
  note: Type.Optional(Type.String()),
});
export type EntityRows = Static<typeof EntityRowsSchema>;
/** `POST /api/entities/:kind/summary`: a lens over everybody of the list, or of one group of it, as `EntitySummary`. */
export const EntitySummaryInputSchema = object({
  capability: capabilityName,
  group: Type.Optional(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX })),
});
export type EntitySummaryInput = Static<typeof EntitySummaryInputSchema>;
/** The most fields one match names: what a view's `open` takes from a row. */
export const ENTITY_MATCH_FIELDS_MAX = 10;
/**
 * `POST /api/entities/:kind/match`: the entity of the reader's list whose row in a lens holds these values, each
 * compared as text. It answers a read that was opened from such a row with which entity the row is about, without the
 * browser holding every row (D161). The values go in the body: they may name a person.
 */
export const EntityMatchInputSchema = object({
  capability: capabilityName,
  fields: Type.Record(Type.String({ minLength: 1, maxLength: 80 }), Type.String({ maxLength: 400 }), {
    minProperties: 1,
    maxProperties: ENTITY_MATCH_FIELDS_MAX,
  }),
});
export type EntityMatchInput = Static<typeof EntityMatchInputSchema>;
/** The answer: Clew's key of the entity, absent when no row of the lens holds the values. */
export const EntityMatchSchema = object({
  key: Type.Optional(Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX })),
});
export type EntityMatch = Static<typeof EntityMatchSchema>;
/** A card of the reader's whose rows name the entity: "Behöver dig" on the opened entity (D97 item 5). */
export const EntityCardSchema = object({
  threadId: id,
  title: Type.String(),
  source: Type.String(),
  kind: Type.Union([Type.Literal('act'), Type.Literal('proposal'), Type.Literal('fyi')]),
});
export type EntityCard = Static<typeof EntityCardSchema>;
/**
 * A person's current employments. An employment places the person on its unit (D149): they belong to the unit of
 * each, and act as the unit of the main one. It gives no capability and says nothing of who leads the unit. The
 * title and the other details describe the job. `managerId` is the id of the person this employment reports to, as
 * the directory says it, and the reporting line is read from it (D147, D149).
 *
 * D159: `externalId` is the directory's own id for the employment, and `primary` its mark on the person's main one.
 * The list is held with the main employment first, so the first entry is the main one whether the directory marks
 * one or not, and `primary` is only ever set on the first.
 */
export const SCIM_EMPLOYMENT_SCHEMA = 'urn:clew:params:scim:schemas:extension:employment:2.0:User';
const DirectoryPhoneSchema = object({ type: Type.String(), value: Type.String() });
export type DirectoryPhone = Static<typeof DirectoryPhoneSchema>;
/** A published portrait reference from the directory (SCIM User.photos). */
export type DirectoryPhoto = { type: 'photo' | 'thumbnail'; value: string };
export const EmploymentSchema = object({
  unitId: Type.String(),
  /**
   * The directory's id for this employment, as it sent it. One id is one employment in a person's list, so two that
   * otherwise say the same are two. A provisioner is required to keep it the same for as long as the employment lasts,
   * through a change of title, extent, unit or manager, and never to give it to another employment, also after this
   * one has ended (D159 item 1); nothing here checks that. Absent for a directory that has none, or none that stays:
   * its entries are told apart by what they say.
   */
  externalId: Type.Optional(Type.String()),
  /** Set on the employment the directory marks as the person's main one, and on no other. */
  primary: Type.Optional(Type.Literal(true)),
  title: Type.Optional(Type.String()),
  employmentType: Type.Optional(Type.String()),
  // PostgreSQL's date starts the common era at year 0001.
  startDate: Type.Optional(Type.String({ format: 'date', pattern: '^(?!0000-)', maxLength: 10 })),
  employmentPercentage: Type.Optional(Type.Number({ minimum: 0, maximum: 100 })),
  /** The id of the person this employment reports to: a user of the same organisation, never the person themselves. */
  managerId: Type.Optional(Type.String()),
});
export type Employment = Static<typeof EmploymentSchema>;
/** How many steps of a reporting line a person's page is given for one employment; the walk upwards stops there. */
export const REPORTING_LINE_MAX = 12;
/**
 * One person of a reporting line: Clew's key, the name, whether the directory published a portrait of them (D153) and
 * the titles of their employments, else the directory's own.
 */
const LinePersonSchema = object({
  key: Type.String(),
  name: Type.String(),
  hasPhoto: Type.Optional(Type.Boolean()),
  title: Type.Optional(Type.String()),
  /** Set when the person has a page (`/people/<key>`): someone a source can be asked about (D97). */
  opens: Type.Optional(Type.Literal(true)),
});
export type LinePerson = Static<typeof LinePersonSchema>;
// A profile shows what a job is called, where it is and whom it reports to. The manager's id is the directory's and
// stays out (D147): the profile names the people above the employment instead (`above`). The directory's id for the
// employment is the directory's, and which one is the main one is said by the order.
const {
  managerId: _employmentManager,
  externalId: _employmentKey,
  primary: _employmentMain,
  ...shownEmployment
} = EmploymentSchema.properties;
const PersonProfileSchema = object({
  email: Type.Union([Type.String(), Type.Null()]),
  phoneNumbers: Type.Array(DirectoryPhoneSchema),
  /**
   * `unitLabel` is absent when the unit has been removed since the directory sent the employment. SCIM returns the
   * manager to the organisation's provisioners; a person's profile never carries the id (D147). `above` is whom the
   * employment reports to (D155), read as the reporting line reads it and never from the tree: its first step is the
   * person the employment names as manager, alone, and each step after it is the people the step before reports to,
   * by name in Swedish order, each person once at the step nearest the employment. Absent when the employment names
   * nobody, a deactivated person or someone who names the person back (D147 item 7). The walk stops at a person it
   * has passed, the person the profile is of among them, and after `REPORTING_LINE_MAX` steps.
   */
  employments: Type.Array(
    object({
      ...shownEmployment,
      unitLabel: Type.Optional(Type.String()),
      above: Type.Optional(
        Type.Array(Type.Array(LinePersonSchema, { minItems: 1 }), { minItems: 1, maxItems: REPORTING_LINE_MAX }),
      ),
    }),
  ),
  title: Type.Union([Type.String(), Type.Null()]),
});
export type PersonProfile = Static<typeof PersonProfileSchema>;
/**
 * What a person's page says of their reporting beside the employments (D147, D155). Whom they report to stands on each
 * employment of their profile (`above`). `gap` says why the person reports to nobody, where no employment has anybody
 * above it, and `circle` whom they name who names them back, as Administration › Organisation says it of them. `leads`
 * is the units the person leads, by label in Swedish order, `opens` where the reader may open the unit's page (D117),
 * and `reports` how many active people report to them.
 */
export const ReportingLineSchema = object({
  circle: Type.Optional(Type.Array(LinePersonSchema, { minItems: 1 })),
  gap: Type.Optional(Type.Union([Type.Literal('none'), Type.Literal('inactive'), Type.Literal('round')])),
  leads: Type.Array(object({ id: Type.String(), label: Type.String(), opens: Type.Optional(Type.Literal(true)) })),
  reports: Type.Integer({ minimum: 0 }),
});
export type ReportingLine = Static<typeof ReportingLineSchema>;
/** `GET /api/entities/:kind/:key`: the opened entity, how the reader stands to it, its actions, one section per source and the cards about it. */
export const EntityDetailSchema = object({
  profile: Type.Optional(PersonProfileSchema),
  /** For a person: why they report to nobody where that is so, what they lead and how many report to them (D155). Absent on a unit. */
  line: Type.Optional(ReportingLineSchema),
  entity: object({
    ...EntityRefSchema.properties,
    /**
     * A person's unit: the reader's own for the reader, the unit the reader manages that the person is placed on, else
     * the person's own, also for someone who reports to the reader from below (D99). `opens` when the reader may open
     * the unit's page (`/units/<id>`): a unit they manage or belong to, or one below whose manager reports to them (D117).
     */
    unit: Type.Optional(object({ id: Type.String(), label: Type.String(), opens: Type.Optional(Type.Literal(true)) })),
  }),
  relation: Type.Union([
    Type.Literal('managed'),
    Type.Literal('self'),
    Type.Literal('colleague'),
    Type.Literal('manages'),
    Type.Literal('member'),
    // A unit whose manager reports to the reader (D99's reporting line, D117).
    Type.Literal('below'),
  ]),
  /** For a unit: the units under it whose managers report to the reader, each a page of its own (D117). */
  below: Type.Optional(Type.Array(object({ key: Type.String(), name: Type.String() }), { maxItems: 200 })),
  /** For a unit below the reader (`below`): the reader's own unit its manager reports to, the way up (D117). */
  above: Type.Optional(object({ key: Type.String(), name: Type.String() })),
  actions: Type.Array(EntityActionSchema),
  sections: Type.Array(EntitySourceSchema),
  cards: Type.Array(EntityCardSchema),
});
export type EntityDetail = Static<typeof EntityDetailSchema>;
/** `GET /api/entities/:kind/:key/section?capability=`: one source's answer for one entity. */
export const EntitySectionSchema = object({
  capability: Type.String(),
  status: entityAnswer,
  row: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type EntitySection = Static<typeof EntitySectionSchema>;
/** The most subjects one names read takes: a list that names more asks in several. */
export const ENTITY_NAMES_MAX = 200;
/**
 * `POST /api/entities/names`: the names of the people and units a list's rows are about, by Clew's key (D122). The keys
 * go in the body, never in the address an access log keeps.
 */
export const EntityNamesInputSchema = object({
  subjects: Type.Array(SubjectSchema, { maxItems: ENTITY_NAMES_MAX }),
});
export type EntityNamesInput = Static<typeof EntityNamesInputSchema>;
/**
 * The answer: each subject the reader may open, with the name the directory holds now. One the reader may not open, or
 * that names nobody, is absent, and the answer never tells which.
 */
export const EntityNamesSchema = object({
  names: Type.Array(object({ ...SubjectSchema.properties, name: Type.String() }), { maxItems: ENTITY_NAMES_MAX }),
});
export type EntityNames = Static<typeof EntityNamesSchema>;
export type EntityName = EntityNames['names'][number];
/**
 * `POST /api/entities/:kind/:key/actions`: start one of the entity's actions (D97, D8), named as `EntityAction.capability`.
 * `values` answers a propose's asks (D112): the propose drafts with them. An execute's asks are answered when the person
 * decides on its work item (`ActInput.values`), never here.
 */
export const EntityActionInputSchema = object({
  capability: Type.String({ minLength: 3, maxLength: 120 }),
  values: Type.Optional(AskValuesSchema),
});
export type EntityActionInput = Static<typeof EntityActionInputSchema>;
/** `POST /api/entities/:kind/:key/effect`: what the action would write for the entity with these answers (D112). */
export const EntityEffectInputSchema = object({
  capability: Type.String({ minLength: 3, maxLength: 120 }),
  values: Type.Optional(AskValuesSchema),
});
export type EntityEffectInput = Static<typeof EntityEffectInputSchema>;
/**
 * What starting an action about an entity gave: the card the person decides on, opened as Hem opens a card. The same
 * request while that card is open gives the same card; nothing has reached a source's write.
 */
export const EntityActionStartedSchema = object({ threadId: id });
export type EntityActionStarted = Static<typeof EntityActionStartedSchema>;
/**
 * An action about a record (D137): it shows on the record's page, under its title, for a reader who may call it and who
 * can make the record's read, and runs as an action about a person does. `path` is what the person meets; the
 * properties the record fills (`about.params`) are never among its asks.
 */
export const RecordActionSchema = object({
  capability: Type.String(),
  connector: Type.String(),
  source: Type.String(),
  title: Type.String(),
  kind: Type.Union([Type.Literal('propose'), Type.Literal('execute')]),
  path: ActionPathSchema,
  own,
});
export type RecordAction = Static<typeof RecordActionSchema>;
/** `GET /api/records/:read/actions?input=`: the actions about the record that read draws with that input (D137). */
export const RecordActionsSchema = object({ actions: Type.Array(RecordActionSchema) });
export type RecordActions = Static<typeof RecordActionsSchema>;
/** A record as a page's address holds it (D136, D137): its read's input; never longer than `OPEN_THING_INPUT_MAX` as JSON. */
const recordInput = Type.Record(Type.String(), Type.Unknown());
/**
 * The assistant's draft an action about a record was sent from (D137): the conversation's message that keeps it
 * (`MessageMeta.recordDraft`). Ids only, never what the conversation says.
 */
export const RecordDraftRefSchema = object({ conversationId: id, messageId: id });
export type RecordDraftRef = Static<typeof RecordDraftRefSchema>;
/**
 * `POST /api/records/:read/actions`, `/decide` and `/effect` (D137): the record by the input its read was made with, the
 * action as `RecordAction.capability`, and the person's answers to its asks. `values` answers a propose's asks when it
 * starts and an execute's when it is decided; never a property the record fills. `draft`, on a start or a decision
 * only, names the assistant's draft it was sent from: the server marks that draft as sent with the work item it became,
 * when it is the person's own draft of this action about this record and not yet marked; else the action runs as
 * without it.
 */
export const RecordActionInputSchema = object({
  input: recordInput,
  capability: Type.String({ minLength: 3, maxLength: 120 }),
  values: Type.Optional(AskValuesSchema),
  draft: Type.Optional(RecordDraftRefSchema),
});
export type RecordActionInput = Static<typeof RecordActionInputSchema>;
/**
 * A propose or an execute that stands by itself (the system design for entrances, section 3): about nobody, its required
 * input filled entirely by its asks (`standsAlone` in `@clew/connectors`), listed for a person who may use it now
 * (`Registry.standaloneActions`, `GET /api/actions`). An entrance places it as a card with its title and description;
 * the action dialog draws it from `path`, whose asks are the capability's own, since nothing else fills them.
 */
export const StandaloneActionSchema = object({
  capability: Type.String(),
  connector: Type.String(),
  source: Type.String(),
  title: Type.String(),
  description: Type.String(),
  kind: Type.Union([Type.Literal('propose'), Type.Literal('execute')]),
  /** The way to the decision (D112 item 10): every ask the capability declares, its effect, its description. */
  path: ActionPathSchema,
  own,
});
export type StandaloneAction = Static<typeof StandaloneActionSchema>;
/** `GET /api/actions`: the actions that stand by themselves which the person may start now, by connector and name. */
export const StandaloneActionsSchema = object({ actions: Type.Array(StandaloneActionSchema) });
export type StandaloneActions = Static<typeof StandaloneActionsSchema>;
/**
 * `POST /api/actions`, `/api/actions/decide` and `/api/actions/effect`: start, decide or read "Det här händer" of an
 * action that stands by itself, named as `StandaloneAction.capability`, with the person's answers to its asks. As for an
 * action about an entity (`EntityActionInput`), `values` answers a propose's asks when it starts and an execute's when
 * it is decided; nothing else, and nothing that names a person, a unit or a record.
 */
export const StandaloneActionInputSchema = EntityActionInputSchema;
export type StandaloneActionInput = EntityActionInput;
/**
 * What a competence type is (D108 item 2, D120 item 1). A closed list: a certificate, a competence and a skill are one
 * record, a holding, and the kind says which the type is.
 */
export const COMPETENCE_KINDS = ['certificate', 'degree', 'course', 'authorisation', 'skill'] as const;
export const CompetenceKind = literals(COMPETENCE_KINDS, {
  description:
    '`certificate`: a certificate with an issuer. `degree`: an examination. `course`: a completed course. `authorisation`: a right to perform a task, such as a delegation. `skill`: something a person can do, held at a level (D120) and never ending.',
});
export type CompetenceKind = (typeof COMPETENCE_KINDS)[number];
/** The kind whose holdings carry a level and no dates of their own (D120 item 1). */
export const SKILL_KIND = 'skill' satisfies CompetenceKind;
/**
 * The level a skill is held at (D120 item 1): a closed list of three, what a person can rate consistently and what a
 * matrix cell can show. 1 is the least.
 */
export const COMPETENCE_LEVELS = [1, 2, 3] as const;
export type CompetenceLevel = (typeof COMPETENCE_LEVELS)[number];
export const CompetenceLevelSchema = literals(COMPETENCE_LEVELS, {
  description: '1: Grundläggande, 2: Självständig, 3: Expert (D120 item 1).',
});
/** Swedish. Each level as a person reads it, the one wording for the server's rows and the browser's forms. */
export const COMPETENCE_LEVEL_LABELS: Record<CompetenceLevel, string> = {
  1: 'Grundläggande',
  2: 'Självständig',
  3: 'Expert',
};
/** Swedish. What each level means, as a form explains it beside the choice. */
export const COMPETENCE_LEVEL_DESCRIPTIONS: Record<CompetenceLevel, string> = {
  1: 'Kan grunderna och arbetar med stöd.',
  2: 'Arbetar på egen hand.',
  3: 'Kan lära ut och leda andra.',
};
/** Whether a value is one of the three levels. */
export const isCompetenceLevel = (value: unknown): value is CompetenceLevel =>
  (COMPETENCE_LEVELS as readonly unknown[]).includes(value);
/** Swedish. The mark of a skill that only the person has rated, until a manager confirms it (D120 item 2). */
export const SELF_RATED_WORD = 'Egen bedömning';
/** Swedish. The mark of a skill the person wants to develop (D120 item 3). */
export const INTEREST_WORD = 'Vill utveckla';
/**
 * Where a person stands on a type on a day (D108 items 4 and 6), computed when read and never stored. The order here is
 * the order a list is drawn in and the precedence of one word for a person: what needs a person first. An expired
 * holding comes before a missing one, since something the person was relied on for has lapsed; both come before one
 * that is about to run out.
 */
export const COMPETENCE_STATUSES = ['expired', 'missing', 'expiring', 'valid'] as const;
export const CompetenceStatus = literals(COMPETENCE_STATUSES, {
  description:
    '`expired`: the end date has passed. `missing`: required of the person by a position, a unit or a requirement of their own, and they hold nothing of it that counts. `expiring`: it ends within 90 days. `valid`: it ends later, or never.',
});
export type CompetenceStatus = (typeof COMPETENCE_STATUSES)[number];
/**
 * Where a row of a read stands (D108 items 4, 7 and 9): one of the statuses; `awaiting-approval` for a holding the person
 * registered themselves that waits for their manager's decision, and `rejected` for one the manager turned down, both
 * counting towards nothing; or `uncounted` for a holding copied from a source whose type no administrator has mapped to
 * the catalogue yet, listed under the source's own label. What counts towards nothing comes last in the order a list is
 * drawn in. The words are their own (`awaiting-approval`, not `pending`), so a browser that words every source's values
 * alike never gives another system's `pending` this meaning.
 */
export const COMPETENCE_ROW_STATUSES = [...COMPETENCE_STATUSES, 'awaiting-approval', 'rejected', 'uncounted'] as const;
export type CompetenceRowStatus = (typeof COMPETENCE_ROW_STATUSES)[number];
/** How a holding is attested (D108 items 7 and 9): read from a system, registered by a manager, or the person's own word. */
export const COMPETENCE_EVIDENCE = ['system', 'manager', 'self'] as const;
export type CompetenceEvidence = (typeof COMPETENCE_EVIDENCE)[number];
const competenceName = Type.String({ minLength: 1, maxLength: 120 });
const competenceArea = Type.String({ minLength: 1, maxLength: 80 });
const validityMonths = Type.Integer({ minimum: 1, maximum: 600 });
/** One row of the catalogue (D108 item 2) as the administration and the registration form list it. */
export const CompetenceTypeSchema = object(
  {
    id: id,
    name: { ...competenceName, description: 'Swedish. The type as a person reads it: "Heta arbeten".' },
    area: { ...competenceArea, description: 'Swedish. The group the type is listed under: "Säkerhet".' },
    kind: CompetenceKind,
    validityMonths: Type.Optional({
      ...validityMonths,
      description:
        "The employer's rule: a holding ends this many months after it was issued, whole years (a multiple of 12). Absent: no rule.",
    }),
    archived: Type.Boolean({ description: 'An archived type takes no new holdings; the ones it has stay.' }),
    uri: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: COMPETENCE_URI_MAX,
        description:
          "The address the type came with from an imported file (D120 item 7), such as an ESCO concept's `conceptUri`. An import is idempotent on it. Absent: added by hand, or imported without one.",
      }),
    ),
    mergedInto: Type.Optional({
      ...id,
      description:
        'The type this one was merged into (D108 item 2): its holdings, requirements and mappings are there, and it is archived. Absent: not merged.',
    }),
  },
  'A competence type in the catalogue (D108).',
);
export type CompetenceType = Static<typeof CompetenceTypeSchema>;
export const CompetenceTypesOutputSchema = object({
  rows: Type.Array(CompetenceTypeSchema, { maxItems: COMPETENCE_CATALOGUE_MAX }),
});
export type CompetenceTypesOutput = Static<typeof CompetenceTypesOutputSchema>;
/** One holding as a read lists it (D108): who, what, since when, until when and where it stands today. */
export const CompetenceHoldingRowSchema = object(
  {
    ref: Type.String({
      minLength: 1,
      maxLength: 200,
      pattern: '^holding:[a-z][a-z0-9-]*:[A-Za-z0-9:_.-]+$',
      description: "`holding:<connector id>:<the system's own identity>`, stable. Clew treats it as opaque.",
    }),
    userName: { ...userName, description: 'The person who holds it, by their provisioned user name.' },
    name: Type.String({ minLength: 1, maxLength: 512, description: "The person's name." }),
    competence: {
      ...competenceName,
      description: "The type's name; for a copied holding whose type is not mapped, the source's own label.",
    },
    typeId: Type.Optional({
      ...id,
      description:
        "The catalogue type's id, which the person's own page registers a new one of from the row. Absent for a copied holding whose type is not mapped. Not drawn, and not read by the model.",
    }),
    area: Type.Optional({ ...competenceArea, description: 'Absent for a copied holding whose type is not mapped.' }),
    kind: Type.Optional(
      literals(COMPETENCE_KINDS, { description: 'Absent for a copied holding whose type is not mapped.' }),
    ),
    issuedOn: Type.Optional({
      ...calendarDay,
      description: 'The day it was issued. Absent on a `missing` row, which is no holding.',
    }),
    expiresOn: Type.Optional({
      ...calendarDay,
      description: "The last day it is valid: the issuer's date, else the employer's rule. Absent: it does not end.",
    }),
    status: literals(COMPETENCE_ROW_STATUSES, {
      description:
        "`expired`, `missing`, `expiring` or `valid` as computed today (`missing`: a type required of the person that they hold nothing of that counts); `awaiting-approval`: registered by the person themselves and waiting for their manager's decision; `rejected`: registered by the person and turned down by their manager, listed to the person alone; `uncounted`: copied from a source whose type is not mapped to the catalogue. The last three count towards nothing.",
    }),
    evidence: Type.Optional(
      literals(COMPETENCE_EVIDENCE, {
        description: 'How it is attested. Absent on a `missing` row, which is no holding.',
      }),
    ),
    source: Type.Optional(
      Type.String({
        minLength: 1,
        maxLength: 120,
        description:
          'Swedish. The system it was copied from, as a person reads it (D108 item 9). Absent: registered in Clew.',
      }),
    ),
    readAt: Type.Optional({ ...instant, description: 'When it was last read from that system. Absent with `source`.' }),
    level: Type.Optional(
      literals(Object.values(COMPETENCE_LEVEL_LABELS), {
        description:
          'Swedish. The level a skill is held at (D120 item 1): "Grundläggande", "Självständig" or "Expert". Absent on every other kind, and on a skill required of the person that they hold nothing of.',
      }),
    ),
    assessment: Type.Optional(
      Type.Literal(SELF_RATED_WORD, {
        description:
          'Swedish. "Egen bedömning": a skill only the person has rated, which no manager has confirmed and which meets no requirement (D120 item 2). Absent once confirmed.',
      }),
    ),
    interest: Type.Optional(
      Type.Literal(INTEREST_WORD, {
        description:
          'Swedish. "Vill utveckla": the person wants to develop this skill (D120 item 3). It counts towards nothing.',
      }),
    ),
    required: Type.Optional(
      literals(Object.values(COMPETENCE_LEVEL_LABELS), {
        description:
          'Swedish. On a `missing` skill: the least level required of the person, which a confirmed holding must reach (D120 item 4).',
      }),
    ),
  },
  'One holding of one person (D108).',
);
export type CompetenceHoldingRow = Static<typeof CompetenceHoldingRowSchema>;
/** What `competence.holdings` takes: a person the reader manages, by user name (or id when they have none); absent for the reader's own. */
export const CompetenceHoldingsInputSchema = object({ person: Type.Optional(userName) });
export type CompetenceHoldingsInput = Static<typeof CompetenceHoldingsInputSchema>;
export const CompetenceHoldingsOutputSchema = object(
  { rows: Type.Array(CompetenceHoldingRowSchema, { maxItems: 500 }) },
  'The holdings of one person: for each type the one that decides its status, what needs the person first.',
);
export type CompetenceHoldingsOutput = Static<typeof CompetenceHoldingsOutputSchema>;
/** What `competence.attention` takes: nothing; the people are the reader's reports. */
export const CompetenceAttentionInputSchema = object({});
export type CompetenceAttentionInput = Static<typeof CompetenceAttentionInputSchema>;
export const CompetenceAttentionOutputSchema = object(
  {
    rows: Type.Array(CompetenceHoldingRowSchema, { maxItems: 500 }),
    omitted: Type.Optional(
      Type.Integer({
        minimum: 1,
        description:
          'How many more there are than the 500 rows given: those that run out last. Absent when every one is given.',
      }),
    ),
  },
  "The requirements not met among the reader's reports (`competenceRequirementUnmet`): a type required of a person that is missing (a skill below the level asked included), has expired or expires within 90 days, the expired first. A holding nothing requires of the person is not one (D108 items 6 and 11).",
);
export type CompetenceAttentionOutput = Static<typeof CompetenceAttentionOutputSchema>;
/** An administrator adds a type to the catalogue (D108 item 2). */
export const CompetenceTypeBodySchema = object({
  name: competenceName,
  area: competenceArea,
  kind: CompetenceKind,
  validityMonths: Type.Optional(Type.Union([validityMonths, Type.Null()])),
});
export type CompetenceTypeBody = Static<typeof CompetenceTypeBodySchema>;
/** A change of a type: what is absent is kept; `validityMonths: null` removes the employer's rule. */
export const CompetenceTypePatchSchema = object({
  name: Type.Optional(competenceName),
  area: Type.Optional(competenceArea),
  kind: Type.Optional(CompetenceKind),
  validityMonths: Type.Optional(Type.Union([validityMonths, Type.Null()])),
});
export type CompetenceTypePatch = Static<typeof CompetenceTypePatchSchema>;
/**
 * One type of a file an administrator imports (D120 item 7), as the page sends it once chosen: every column filled, an
 * ESCO row with the area the administrator chose. The server checks it again with `competenceImportRowProblem`, the
 * rule the page read the file with. `row` is the row's number in the file, for a refusal to name.
 */
export const CompetenceImportRowSchema = object({
  row: Type.Integer({ minimum: 1, maximum: COMPETENCE_IMPORT_ROWS_MAX + 1 }),
  // In UTF-16 units, twice the catalogue's limits in characters; the shared check counts the characters.
  name: Type.String({ minLength: 1, maxLength: 240 }),
  area: Type.String({ minLength: 1, maxLength: 160 }),
  kind: CompetenceKind,
  validityMonths: Type.Union([validityMonths, Type.Null()]),
  uri: Type.Union([Type.String({ minLength: 1, maxLength: COMPETENCE_URI_MAX }), Type.Null()]),
});
export type CompetenceImportRowBody = Static<typeof CompetenceImportRowSchema>;
/**
 * `POST /api/competence/types/import`: the chosen rows of one file, at most `COMPETENCE_IMPORT_REQUEST_MAX` a request
 * (the page sends more in parts), and the file's format, which the audit row records. A row the catalogue holds already
 * is skipped, not refused, so a part sent again changes nothing.
 */
export const CompetenceImportBodySchema = object({
  format: literals(COMPETENCE_IMPORT_FORMATS),
  rows: Type.Array(CompetenceImportRowSchema, { minItems: 1, maxItems: COMPETENCE_IMPORT_REQUEST_MAX }),
});
export type CompetenceImportBody = Static<typeof CompetenceImportBodySchema>;
/** What an import did: how many types it added and how many rows the catalogue held already. */
export interface CompetenceImportOutcome {
  added: number;
  skipped: number;
}
/** `POST /api/competence/types/:id/merge`: the type the one in the path is merged into (D108 item 2). */
export const CompetenceMergeBodySchema = object({ into: id });
export type CompetenceMergeBody = Static<typeof CompetenceMergeBodySchema>;
/**
 * The least number of people a count shown to an administrator may stand for (D118, D108 item 8): below it, and above
 * none, a count of people or of what people hold is said only as fewer than this, never as the number.
 */
export const COMPETENCE_GROUP_MIN = 5;
/** A count of people or of their holdings as an administrator is shown it: the number at 0 and from `COMPETENCE_GROUP_MIN`, else `few`. */
export type CompetenceShownCount = number | 'few';
/**
 * What merging one type into another would move (D108 item 2), counted before it is confirmed, and what a merge answers
 * once it is done; nothing is written by the preview, which locks nothing. Counted as an administrator may see it
 * (D118): the holdings of active people that count or did (not a registration of a person's own that waits or was
 * rejected), the requirements set on positions and units (one a manager set on one person moves too and is not
 * counted), the share targets and the sources' mappings. A count of people or holdings below `COMPETENCE_GROUP_MIN` is
 * `few`. The merge's audit row keeps the exact counts.
 */
export interface CompetenceMergePreview {
  /** Holdings of active people that move to the other type. */
  holdings: CompetenceShownCount;
  /** The people those holdings are of. */
  people: CompetenceShownCount;
  /** Requirements on positions and units moved, and of them those whose target the other type already had: one is kept, the stricter. */
  requirements: number;
  requirementsFolded: number;
  /** Share targets moved, and of them those the other type already had for the position and unit: the higher kept. */
  shareTargets: number;
  shareTargetsFolded: number;
  /** Sources' types mapped to the type, mapped to the other from now on. */
  mappings: number;
  /** People who hold a skill of both: the one that does not decide is set aside (revoked), with its history kept. */
  skillsSetAside: CompetenceShownCount;
  /** Holdings that end by the employer's rule and are counted from the other type's rule from now on. */
  ruled: CompetenceShownCount;
  /** Whether registrations of people's own wait for both types: while any do, the merge is refused. Never how many. */
  waiting: boolean;
}
/**
 * What a change of a type's validity would do to the holdings counted from it (D108 item 3), before it is confirmed.
 * Counted as an administrator may see it (D118), as a merge's preview is: active people's holdings only, and a count
 * below `COMPETENCE_GROUP_MIN` is `few`. A rule and its preview are whole years (`isCompetenceValidity`), and each
 * preview is audited (`competence.validity_previewed`).
 */
export interface CompetenceValidityImpact {
  /** Holdings that end by the rule: the ones with no date of the issuer's. */
  holdings: CompetenceShownCount;
  /**
   * Of them, those the new validity turns expired today and those it turns valid again: `few` for one to four, else
   * rounded down to a multiple of `COMPETENCE_GROUP_MIN` and read as "at least" (25 is 25 to 29), so stepping the rule a
   * year at a time does not tell when one more holding changes. Absent when the holdings are of fewer than
   * `COMPETENCE_GROUP_MIN` people, however many holdings they have: for so few, what changes would date their holdings.
   */
  turnExpired?: CompetenceShownCount;
  turnValid?: CompetenceShownCount;
}
/**
 * A manager registers a certificate for a person who reports to them, or a person registers their own for their manager
 * to approve (D108 item 7): the type, the day it was issued and, where the issuer set one, the day it ends.
 */
export const CompetenceHoldingBodySchema = object({
  typeId: id,
  issuedOn: calendarDay,
  expiresOn: Type.Optional(calendarDay),
});
export type CompetenceHoldingBody = Static<typeof CompetenceHoldingBodySchema>;
/**
 * A person adds a skill of their own (D120 items 2 and 3): the type, the level and whether they want to develop it.
 * Stored at once as their own rating; a skill they hold already is refused, and changed instead
 * (`CompetenceSkillChangeBody`). It names no person: it is always the reader's own.
 */
export const CompetenceSkillRatingBodySchema = object({
  typeId: id,
  level: CompetenceLevelSchema,
  interest: Type.Boolean(),
});
export type CompetenceSkillRatingBody = Static<typeof CompetenceSkillRatingBodySchema>;
/** A person changes a skill of their own, by its holding (D120 items 2 and 3): the level and the interest mark. */
export const CompetenceSkillChangeBodySchema = object({ level: CompetenceLevelSchema, interest: Type.Boolean() });
export type CompetenceSkillChangeBody = Static<typeof CompetenceSkillChangeBodySchema>;
/** The manager a person reports to registers a skill for them at a level, confirmed at once (D120 item 2). */
export const CompetenceSkillBodySchema = object({ typeId: id, level: CompetenceLevelSchema });
export type CompetenceSkillBody = Static<typeof CompetenceSkillBodySchema>;
/** The manager a person reports to confirms a skill's level, or sets another (D120 item 2). Absent: as rated. */
export const CompetenceValidationBodySchema = object({ level: Type.Optional(CompetenceLevelSchema) });
export type CompetenceValidationBody = Static<typeof CompetenceValidationBodySchema>;
/**
 * One skill the reader holds (D120 items 2 and 3), as their own page lists it with its actions: the level, whether a
 * manager has confirmed it, the interest mark, and, where a requirement asks for more than it meets, the least level
 * asked.
 */
export interface CompetenceOwnSkill {
  holdingId: string;
  typeId: string;
  /** The type's name, as a person reads it. */
  competence: string;
  area: string;
  level: CompetenceLevel;
  /** Confirmed, or registered, by a manager: false while it is the person's own rating alone. */
  validated: boolean;
  interest: boolean;
  /** Required of the person and not met by this holding: the least level asked (D120 item 4). */
  short?: CompetenceLevel;
}
/**
 * A skill as the manager a person reports to confirms it (D120 item 2): who holds it, which skill, the level they or a
 * manager set, and whether it is confirmed already.
 */
export interface CompetenceSkillValidation {
  holdingId: string;
  personId: string;
  name: string;
  typeId: string;
  competence: string;
  area: string;
  level: CompetenceLevel;
  validated: boolean;
  interest: boolean;
}
/** One of the reader's own registrations that waits for their manager's decision (D108 item 7). */
export interface CompetenceOwnPending {
  holdingId: string;
  typeId: string;
  /** The type's name, as a person reads it. */
  competence: string;
  issuedOn: string;
  /** The last day it would be valid: the issuer's date, else the employer's rule. Absent: it does not end. */
  expiresOn?: string;
}
/**
 * What the reader's own registration needs to know (D108 item 7): whether anyone would decide it (`approver`: the reader
 * reports to a manager now, D99 item 4; false, a registration cannot be sent), and the registrations waiting for a
 * decision, oldest first.
 */
export interface CompetenceOwnOutput {
  approver: boolean;
  pending: CompetenceOwnPending[];
  /** The reader's own registrations their manager rejected (D108 item 7), oldest first: theirs alone to see and remove. */
  rejected: CompetenceOwnPending[];
  /** The skills the reader holds (D120), by area and name. */
  skills: CompetenceOwnSkill[];
}
/**
 * A registration of a person's own as the manager who decides it reads it (D108 item 7): who registered it, which
 * competence, and its dates. Only for a registration that waits, and only for a manager the person reports to now.
 */
export interface CompetenceApproval {
  holdingId: string;
  personId: string;
  /** The person's user name, or Clew's id for a person provisioned without one. */
  key: string;
  name: string;
  typeId: string;
  competence: string;
  area: string;
  issuedOn: string;
  /** The last day it would be valid: the issuer's date, else the employer's rule. Absent: it does not end. */
  expiresOn?: string;
  /** When the person registered it. */
  registeredAt: string;
}
/** The manager's decision on a registration of a person's own (D108 item 7). */
export const COMPETENCE_DECISIONS = ['approve', 'reject'] as const;
export type CompetenceDecision = (typeof COMPETENCE_DECISIONS)[number];
export const CompetenceDecisionBodySchema = object({ decision: literals(COMPETENCE_DECISIONS) });
export type CompetenceDecisionBody = Static<typeof CompetenceDecisionBodySchema>;
/**
 * How one read of a source ended (D108 item 9). `complete`: read to the end with nothing marked partial. `partial`: read
 * to the end, but the source marked some of it partial, so nothing was revoked. `failed`: a page could not be read; what
 * was read before it is kept and nothing is revoked, and the source is read again at the next run.
 */
export const COMPETENCE_READ_OUTCOMES = ['complete', 'partial', 'failed'] as const;
export type CompetenceReadOutcome = (typeof COMPETENCE_READ_OUTCOMES)[number];
/**
 * What one read of a source did for one organisation, in counts only (D108 item 9): never a name or a key. A source is
 * the installation's, so its read is too; each organisation is told what the read did with its own people.
 */
export interface CompetenceReadCounts {
  /** Holdings the source answered for people of the organisation it may keep rows for. */
  read: number;
  /** New or changed in Clew's copy. */
  stored: number;
  /** Already in the copy as read. */
  unchanged: number;
  /** Holdings that could not be used: an id, a type, a label or a date the copy cannot hold. */
  invalid: number;
  /** Types of the source with no mapping to the catalogue among what was read. */
  unmapped: number;
  /** Copied rows the source no longer has, revoked: only after a complete read of a source that reports withdrawals. */
  revoked: number;
  /**
   * People of the organisation the source answered for who are outside the source's audience or the competence
   * module's (D23): nothing of theirs is kept.
   */
  outside: number;
  /** Copied rows deleted because their person has left an audience or is no longer active. */
  removed: number;
}
/** One source's last read as the administration shows it. */
export interface CompetenceSourceRead {
  /** When the read began and ended. */
  startedAt: string;
  finishedAt: string;
  outcome: CompetenceReadOutcome;
  /** Keys that matched no active person: counted, never stored. They belong to no organisation, so every one is told. */
  unmatched: number;
  /** What the read did for the administrator's own organisation. */
  counts: CompetenceReadCounts;
}
/** One type of a source (D108 item 9): its id and label in the source, how many copied holdings carry it, and its mapping. */
export interface CompetenceSourceType {
  sourceType: string;
  label: string;
  /** Holdings of active people of the organisation that carry it now, revoked ones not counted. */
  holdings: number;
  /** The catalogue type it is mapped to; absent while it is not mapped and its holdings count towards nothing. */
  typeId?: string;
}
/** One system that answers, or answered, the holdings profile, as Administration › Kompetens › Källor lists it. */
export interface CompetenceSource {
  connectorId: string;
  /** Swedish. The system's name as a person reads it. */
  source: string;
  /** Whether it answers the profile now: a source that does not is listed for its copied rows and mappings alone. */
  answering: boolean;
  /** A read is under way now. */
  reading: boolean;
  lastRead?: CompetenceSourceRead;
  types: CompetenceSourceType[];
}
export interface CompetenceSourcesOutput {
  rows: CompetenceSource[];
}
/** An administrator maps one type of a source to a catalogue type, or removes the mapping with `typeId: null`. */
export const CompetenceMappingBodySchema = object({
  sourceType: Type.String({ minLength: 1, maxLength: 200 }),
  typeId: Type.Union([id, Type.Null()]),
});
export type CompetenceMappingBody = Static<typeof CompetenceMappingBodySchema>;
/**
 * What a requirement is set on (D108 item 6): a position (everyone who holds it), a unit (everyone placed on it) or one
 * person. A person with two positions is under both sets.
 */
export const COMPETENCE_REQUIREMENT_TARGETS = ['position', 'unit', 'person'] as const;
export type CompetenceRequirementTarget = (typeof COMPETENCE_REQUIREMENT_TARGETS)[number];
/** One requirement as Administration › Kompetens › Krav lists it. */
export interface CompetenceRequirement {
  id: string;
  typeId: string;
  on: CompetenceRequirementTarget;
  /** The position's code, the unit's id (from its `unit:` key) or the person's id. */
  targetId: string;
  /**
   * Swedish. The position's label or the unit's name; a one-person requirement is never listed to an administrator.
   * The key itself where the position or the unit is gone.
   */
  targetLabel: string;
  /** On a skill (D120 item 4): the least level a confirmed holding must reach. Absent on every other kind. */
  minLevel?: CompetenceLevel;
  /**
   * The position or the unit is no longer one the organisation has: the requirement counts towards nothing until one
   * comes back under the same key, and is listed so that it can be removed.
   */
  gone?: true;
}
/** A position of the organisation (D108 item 5) as a requirement or a share target is set on it, by its code. */
export interface CompetencePosition {
  code: string;
  label: string;
}
/** A unit of the organisation's tree as a requirement or a share target is set on it, nobody placed on it or not. */
export interface CompetenceUnit {
  id: string;
  label: string;
}
/** The requirements set on positions and units, and the positions and units they can be set on. */
export interface CompetenceRequirementsOutput {
  rows: CompetenceRequirement[];
  positions: CompetencePosition[];
  units: CompetenceUnit[];
}
const positionCode = Type.String({
  minLength: 1,
  maxLength: 200,
  description: 'A position by its code in the organisation, as the provisioner sends it (`position:<code>`).',
});
/**
 * A requirement is added for exactly one of a position (by its code) or a unit (by its id), as an administrator with
 * `admin.competence`, or one person, as the manager that person reports to (D118). `personId` is Clew's id of the person.
 */
export const CompetenceRequirementBodySchema = object({
  typeId: id,
  positionCode: Type.Optional(positionCode),
  unitId: Type.Optional(id),
  personId: Type.Optional(id),
  minLevel: Type.Optional({
    ...CompetenceLevelSchema,
    description: 'On a skill only (D120 item 4): the least level a confirmed holding must reach. Absent: 1.',
  }),
});
export type CompetenceRequirementBody = Static<typeof CompetenceRequirementBodySchema>;
/**
 * A share target (D108 item 6): of the people who hold a position, at least this share holds a type, on a unit's branch
 * or across the whole organisation. Kept by an administrator with `admin.competence`; it names no person.
 */
export interface CompetenceShareTarget {
  id: string;
  typeId: string;
  positionCode: string;
  positionLabel: string;
  /** Absent: the whole organisation. */
  unitId?: string;
  unitLabel?: string;
  /** The least share, in whole percent from 1 to 100. */
  minShare: number;
  /** The position or the unit is gone: the target counts towards nothing and is listed so that it can be removed. */
  gone?: true;
  /**
   * For a target across the whole organisation, measured over it once and naming nobody: the share of the position's
   * holders who meet it, rounded down, and whether that reaches the least share; `tooFew` where fewer than five hold the
   * position, so no figure is shown. Absent for a unit's target, which its unit's manager reads, and for one that counts
   * towards nothing.
   */
  outcome?: { holders: number; meeting: number; share: number; met: boolean } | { tooFew: true };
}
export interface CompetenceShareTargetsOutput {
  rows: CompetenceShareTarget[];
}
export const CompetenceShareTargetBodySchema = object({
  typeId: id,
  positionCode,
  unitId: Type.Optional({
    ...id,
    description: 'The unit whose branch the target is for. Absent: the whole organisation.',
  }),
  minShare: Type.Integer({ minimum: 1, maximum: 100, description: 'The least share, in whole percent.' }),
});
export type CompetenceShareTargetBody = Static<typeof CompetenceShareTargetBodySchema>;
/**
 * The manager's matrix (D108 item 11): the people who report to the reader against the competence types required of
 * at least one of them, at most this many columns at a time. Where more types are required, the reader chooses the
 * types of one area or of one position, and a set larger than this is shown in parts. Thirty since a cell is one
 * compact control (2026-11-13; ten before, when a cell was a word, a day and a menu of its own): a set the reader
 * narrows to one area or position, or to what needs attention, fits it, and more than thirty columns is no longer a
 * table one reads across.
 */
export const COMPETENCE_MATRIX_COLUMNS = 30;
/** What a set of the matrix's columns is chosen by: an area of the catalogue, or a position the reports hold. */
export const COMPETENCE_MATRIX_GROUPS = ['area', 'position'] as const;
export type CompetenceMatrixGroupKind = (typeof COMPETENCE_MATRIX_GROUPS)[number];
/**
 * Where a person stands on one column (D108 items 4 and 6): one of the statuses, or `none` when they hold nothing of a
 * type that is not required of them.
 */
export const COMPETENCE_MATRIX_STATUSES = [...COMPETENCE_STATUSES, 'none'] as const;
export type CompetenceMatrixStatus = (typeof COMPETENCE_MATRIX_STATUSES)[number];
const matrixBy = Type.String({
  minLength: 1,
  maxLength: 200,
  description: '`area:<the area as the catalogue names it>` or `position:<the position code>`.',
});
const matrixPart = Type.Integer({ minimum: 1, maximum: 99 });
/** One set of columns the reader may choose, as the selector offers it. */
export const CompetenceMatrixGroupSchema = object({
  by: matrixBy,
  part: { ...matrixPart, description: 'Which part of a set larger than `COMPETENCE_MATRIX_COLUMNS`, from 1.' },
  parts: {
    ...matrixPart,
    description: 'How many parts the set is shown in; 1 for a set of `COMPETENCE_MATRIX_COLUMNS` or fewer.',
  },
  kind: literals(COMPETENCE_MATRIX_GROUPS),
  label: Type.String({ minLength: 1, maxLength: 512, description: "Swedish. The area, or the position's label." }),
  types: Type.Integer({ minimum: 1, maximum: COMPETENCE_MATRIX_COLUMNS, description: 'The columns of this part.' }),
});
export type CompetenceMatrixGroup = Static<typeof CompetenceMatrixGroupSchema>;
/** One column: a competence type required of at least one of the reports. */
export const CompetenceMatrixColumnSchema = object({
  typeId: id,
  name: competenceName,
  area: competenceArea,
  kind: CompetenceKind,
  levels: Type.Optional(
    Type.Array(CompetenceLevelSchema, {
      maxItems: 3,
      description:
        'On a skill (D120 item 4): the least levels required of the people shown, each once, the lowest first.',
    }),
  ),
});
export type CompetenceMatrixColumn = Static<typeof CompetenceMatrixColumnSchema>;
/** What requires a type of a person: a position they hold, a unit they are placed on, or their manager's requirement. */
export const CompetenceMatrixReasonSchema = object({
  on: literals(COMPETENCE_REQUIREMENT_TARGETS),
  label: Type.Optional(
    Type.String({ minLength: 1, maxLength: 512, description: "Swedish. The position's label or the unit's name." }),
  ),
  requirementId: Type.Optional({
    ...id,
    description: 'On a requirement set on the person alone: its id, which the manager may remove.',
  }),
});
export type CompetenceMatrixReason = Static<typeof CompetenceMatrixReasonSchema>;
/** How one person stands to one column. */
export const CompetenceMatrixCellSchema = object({
  typeId: id,
  status: literals(COMPETENCE_MATRIX_STATUSES),
  expiresOn: Type.Optional({ ...calendarDay, description: 'The last day the holding that decides is valid.' }),
  required: Type.Boolean(),
  through: Type.Array(CompetenceMatrixReasonSchema, { maxItems: 100 }),
  holdingId: Type.Optional({
    ...id,
    description:
      'The holding that decides the status, when one does; on a skill held below what is required, or not yet confirmed, that skill (D120).',
  }),
  evidence: Type.Optional(literals(COMPETENCE_EVIDENCE)),
  revocable: Type.Boolean({
    description:
      "Whether the reader may revoke that holding: one registered in Clew, never one copied from a source; of a skill only one a manager registered, never the person's own rating (D120).",
  }),
  pending: Type.Optional({
    ...id,
    description:
      "The person's own registration of this type that waits for the reader's decision (D108 item 7), by its id. It counts towards nothing, so the status is what it is without it.",
  }),
  level: Type.Optional({
    ...CompetenceLevelSchema,
    description:
      'On a skill the person holds (D120): its level. With `holdingId`, also where the status is `missing` because the level is too low or not confirmed.',
  }),
  validated: Type.Optional(
    Type.Boolean({
      description: "On a skill the person holds: whether a manager has confirmed it. False: the person's own rating.",
    }),
  ),
  interest: Type.Optional(Type.Literal(true, { description: 'The person wants to develop this skill (D120 item 3).' })),
  least: Type.Optional({
    ...CompetenceLevelSchema,
    description: 'On a skill required of the person: the least level asked of them (D120 item 4).',
  }),
});
export type CompetenceMatrixCell = Static<typeof CompetenceMatrixCellSchema>;
/** One person who reports to the reader, with one cell per column in the columns' order. */
export const CompetenceMatrixRowSchema = object({
  personId: id,
  key: { ...userName, description: "The user name, or Clew's id for a person provisioned without one." },
  name: Type.String({ minLength: 1, maxLength: 512 }),
  cells: Type.Array(CompetenceMatrixCellSchema, { maxItems: COMPETENCE_MATRIX_COLUMNS }),
});
export type CompetenceMatrixRow = Static<typeof CompetenceMatrixRowSchema>;
/**
 * A registration of a report's own that waits for the reader's decision (D108 item 7), as the matrix lists it above its
 * columns: whatever its type, since a type nobody requires has no column.
 */
export const CompetenceMatrixAwaitingSchema = object({
  holdingId: id,
  personId: id,
  key: { ...userName, description: "The user name, or Clew's id for a person provisioned without one." },
  name: Type.String({ minLength: 1, maxLength: 512 }),
  typeId: id,
  competence: competenceName,
  issuedOn: calendarDay,
  expiresOn: Type.Optional({
    ...calendarDay,
    description: "The last day it would be valid: the issuer's date, else the employer's rule.",
  }),
});
export type CompetenceMatrixAwaiting = Static<typeof CompetenceMatrixAwaitingSchema>;
export const CompetenceMatrixOutputSchema = object(
  {
    by: Type.Optional({
      ...matrixBy,
      description:
        'The set shown; absent when every required type is shown, which it is when they fit and none is chosen.',
    }),
    part: Type.Optional(matrixPart),
    groups: Type.Array(CompetenceMatrixGroupSchema, {
      maxItems: 2000,
      description:
        'The sets to choose from: every area and every position of a report, each in parts where it is larger than the most shown; where every required type fits, only the sets that narrow it, so empty when none does.',
    }),
    columns: Type.Array(CompetenceMatrixColumnSchema, { maxItems: COMPETENCE_MATRIX_COLUMNS }),
    rows: Type.Array(CompetenceMatrixRowSchema, { maxItems: 5000 }),
    required: Type.Integer({ minimum: 0, description: 'How many types are required of anyone, over every set.' }),
    awaiting: Type.Array(CompetenceMatrixAwaitingSchema, {
      maxItems: 5000,
      description: "Every registration of the reports' own that waits for the reader's decision, oldest first.",
    }),
  },
  "The reader's reports against what is required of them (D108 item 11).",
);
export type CompetenceMatrixOutput = Static<typeof CompetenceMatrixOutputSchema>;
/**
 * What the matrix and its file are read with: the set of columns, and which part of a set larger than the most shown.
 * `only: 'attention'` narrows the file to what needs the manager (`competenceMatrixNeeding`), as the page narrows what
 * it shows; the matrix's read itself is never narrowed, so turning the switch asks the server nothing.
 */
export interface CompetenceMatrixInput {
  by?: string;
  part?: number;
  only?: 'attention';
}
/** Where a person stands on a type that is a requirement not met now or soon: missing, expired, expiring. */
export const COMPETENCE_UNMET_STATUSES = ['missing', 'expired', 'expiring'] as const;
/**
 * What needs a manager's action (the product owner, 2026-11-13), the one definition every surface counts with: a
 * requirement not met now or soon. A type required of the person that is missing (a skill held below the level asked,
 * or only rated by the person, is `missing`), has expired or expires within 90 days. A holding nothing requires of the
 * person is a fact about them, never attention, whatever its status. The server counts its rows with it (the figure
 * on Hem, the manager's card, `competence.attention`), the matrix its cells.
 */
export const competenceRequirementUnmet = (standing: { required: boolean; status: string }): boolean =>
  standing.required && (COMPETENCE_UNMET_STATUSES as readonly string[]).includes(standing.status);
/**
 * Whether a cell of the matrix needs the manager: a requirement not met now or soon (`competenceRequirementUnmet`), or
 * the person's own registration of the type that waits for the manager's decision (D108 item 7), which the matrix has
 * always counted and which a registration waiting as a card counts too.
 */
export const competenceNeedsAttention = (
  cell: Pick<CompetenceMatrixCell, 'required' | 'status' | 'pending'>,
): boolean => !!cell.pending || competenceRequirementUnmet(cell);
/**
 * The matrix narrowed to what needs the manager (`only=attention`): the columns where a cell does, and the people with
 * such a cell among them. The page narrows what it read with it, and the file the same, so what is downloaded is what
 * is shown.
 */
export function competenceMatrixNeeding<T extends Pick<CompetenceMatrixOutput, 'columns' | 'rows'>>(data: T): T {
  const columns = data.columns.flatMap((_, i) =>
    data.rows.some(r => competenceNeedsAttention(r.cells[i]!)) ? [i] : [],
  );
  return {
    ...data,
    columns: columns.map(i => data.columns[i]!),
    rows: data.rows
      .filter(r => columns.some(i => competenceNeedsAttention(r.cells[i]!)))
      .map(r => ({ ...r, cells: columns.map(i => r.cells[i]!) })),
  };
}
/**
 * Kompetenssökning (D121 item 4): who in the reader's organisation holds every one of up to five types, read only
 * through the relation `registrar`. Asked for in a request body; the page names what it asks in its own address, by ids
 * and codes only (`apps/web/src/competence-address.ts`). A page at a time, sorted and filtered on the server before the
 * page is cut, so every page is a slice of one order.
 */
export const COMPETENCE_SEARCH_PAGE_SIZES = [25, 50, 100] as const;
/** The highest page a search may ask for: past the end the last page is answered. */
export const COMPETENCE_SEARCH_PAGE_MAX = 100_000;
/** The most types one search asks for: a person is found when they hold every one of them. */
export const COMPETENCE_SEARCH_TYPES_MAX = 5;
/**
 * Where a chosen type's holding stands, as the status filter narrows: one or more of the three. It applies to every
 * chosen type that can end; a skill never ends and is `valid`, so a skill is narrowed by its least level instead.
 */
export const COMPETENCE_SEARCH_STATUSES = ['valid', 'expiring', 'expired'] as const;
export type CompetenceSearchStatus = (typeof COMPETENCE_SEARCH_STATUSES)[number];
/**
 * The validity window, in days: a holding of a type that can end, still valid today and ending within this many days
 * (the last day counted). Like the status filter it applies to every chosen type that can end, each by itself.
 */
export const COMPETENCE_SEARCH_WINDOWS = [30, 90, 180] as const;
export type CompetenceSearchWindow = (typeof COMPETENCE_SEARCH_WINDOWS)[number];
/**
 * What the result is sorted by. With several types, `status` is the worst of the chosen types' (run out before about
 * to run out before valid), `until` the earliest day one of them ends (one that never ends after every day) and `level`
 * the lowest level among the chosen skills. Ties go by name in Swedish order, then by id, so pages never shuffle.
 */
export const COMPETENCE_SEARCH_SORTS = ['name', 'unit', 'status', 'until', 'level'] as const;
export type CompetenceSearchSort = (typeof COMPETENCE_SEARCH_SORTS)[number];
/** Ascending: A to Ö, run out first, the earliest day first, the lowest level first. */
export const COMPETENCE_SEARCH_ORDERS = ['asc', 'desc'] as const;
export type CompetenceSearchOrder = (typeof COMPETENCE_SEARCH_ORDERS)[number];
/** An id as a body names a type or a unit: 1 to 80 characters, none of them a control character. */
const searchId = Type.String({ minLength: 1, maxLength: 80, pattern: '^[^\\u0000-\\u001F\\u007F]+$' });
const searchUnit = {
  ...searchId,
  description: "A unit of the organisation's tree, by its id; the people placed on it or on any unit below it.",
};
const searchTypes = Type.Array(searchId, {
  minItems: 1,
  maxItems: COMPETENCE_SEARCH_TYPES_MAX,
  uniqueItems: true,
  description: 'The types asked for, in the order chosen: a person is found when they hold every one.',
});
const searchNarrowing = {
  typeIds: searchTypes,
  minLevel: Type.Optional({
    ...CompetenceLevelSchema,
    description:
      'On the chosen skills: the least level held, confirmed or the person\'s own rating ("Egen bedömning"). Refused when no chosen type is a skill.',
  }),
  unitId: Type.Optional(searchUnit),
  status: Type.Optional(
    Type.Array(literals(COMPETENCE_SEARCH_STATUSES), {
      minItems: 1,
      maxItems: COMPETENCE_SEARCH_STATUSES.length,
      uniqueItems: true,
      description:
        'Where each chosen type that can end stands today, one of these. Refused when every chosen type is a skill.',
    }),
  ),
  until: Type.Optional(
    literals(COMPETENCE_SEARCH_WINDOWS, {
      description:
        'Each chosen type that can end is still valid and ends within this many days. Refused when every chosen type is a skill.',
    }),
  ),
  sort: Type.Optional(literals(COMPETENCE_SEARCH_SORTS)),
  order: Type.Optional(literals(COMPETENCE_SEARCH_ORDERS)),
};
/** What the file of a search is asked with: what the page shows, every page of it, in the page's order. */
export const CompetenceSearchFileBodySchema = object(searchNarrowing);
export type CompetenceSearchFileBody = Static<typeof CompetenceSearchFileBodySchema>;
export const CompetenceSearchBodySchema = object({
  ...searchNarrowing,
  page: Type.Optional(Type.Integer({ minimum: 1, maximum: COMPETENCE_SEARCH_PAGE_MAX })),
  pageSize: Type.Optional(literals(COMPETENCE_SEARCH_PAGE_SIZES)),
});
export type CompetenceSearchBody = Static<typeof CompetenceSearchBodySchema>;
/** One chosen type as a found person holds it: the holding that decides (D108 item 9). */
export interface CompetenceSearchHeld {
  typeId: string;
  /** Where the holding stands today; a skill never ends, so it is `valid`. */
  status: Exclude<CompetenceStatus, 'missing'>;
  /** The last day it is valid; absent when it does not end. */
  expiresOn?: string;
  /** On a skill (D120): the level held, and whether a manager has confirmed it (false: "Egen bedömning"). */
  level?: CompetenceLevel;
  validated?: boolean;
}
/** One person who holds every type searched for. */
export interface CompetenceSearchRow {
  personId: string;
  /** The user name the person's page is opened by; null for a person provisioned without one, who has no page. */
  key: string | null;
  name: string;
  /** The units the person is placed on, by name in Swedish order; empty when none. */
  units: string[];
  /** Each chosen type as the person holds it, in the order the types were asked for. */
  held: CompetenceSearchHeld[];
}
export interface CompetenceSearchPage {
  /** The types asked for, in the order asked, as the catalogue names them: what the page labels its field and columns with. */
  types: Array<{ id: string; name: string; area: string; kind: CompetenceKind }>;
  rows: CompetenceSearchRow[];
  /** How many people the search found, every filter applied, across every page. */
  total: number;
  /**
   * How many hold every type as the unit and the least level narrow them, before the status and the validity window
   * do: what "2 av 9" counts from, and how the page tells which filter left nobody.
   */
  unfiltered: number;
  /** The page read, 1-based: the one asked for, or the last one when there are fewer. */
  page: number;
  pageSize: number;
}
/**
 * What the search page narrows by, and whether the reader may search at all: the organisation's units (D99), by name in
 * Swedish order, `parentLabel` telling two of one name apart. Refused to anyone without the relation.
 */
export interface CompetenceSearchOptions {
  units: Array<{ id: string; label: string; parentLabel: string | null }>;
}
/** The most types the type field is offered at a time (D121 item 4): a catalogue may hold thousands. */
export const COMPETENCE_TYPE_SEARCH_MAX = 20;
/**
 * What the type field asks the catalogue with, in a body: the words typed, matched against a type's name and area; or
 * the ids an address names (`ids`), so the field can name the types a search was opened with before its answer, and
 * say which of them the catalogue does not hold. The catalogue names nobody, so neither is logged.
 */
export const CompetenceTypeSearchBodySchema = Type.Union([
  object({ text: Type.String({ maxLength: 120 }) }),
  object({ ids: Type.Array(searchId, { minItems: 1, maxItems: COMPETENCE_SEARCH_TYPES_MAX, uniqueItems: true }) }),
]);
export type CompetenceTypeSearchBody = Static<typeof CompetenceTypeSearchBodySchema>;
export interface CompetenceTypeSearchOutput {
  /**
   * With `text`, the types that are not archived whose name or area hold every word, by name in Swedish order; with
   * `ids`, the reader's organisation's types of those ids, archived ones too, in the order asked, an unknown id left out.
   */
  rows: CompetenceType[];
  /** More types match than are listed: the field asks for more words. */
  more: boolean;
}
/**
 * One read of competence about other people (D108 item 15, D121 item 5): a search across the organisation, one person's
 * holdings opened, or an export (a search's file, or a manager's matrix as a file). The read log holds who read, as which
 * relation, which type or whom, when and how many rows; never a name and never content.
 */
export const COMPETENCE_READ_KINDS = ['search', 'person', 'export'] as const;
export type CompetenceReadKind = (typeof COMPETENCE_READ_KINDS)[number];
/**
 * The relations a read of competence is logged under: a manager's report, or `registrar` (D121). A person's own read
 * discloses nothing and is not logged (the decision of 2026-11-13).
 */
export const COMPETENCE_READ_RELATIONS = ['managed', 'registrar'] as const satisfies readonly PersonRelation[];
export type CompetenceReadRelation = (typeof COMPETENCE_READ_RELATIONS)[number];
/**
 * Who made a logged read (D122 item 6): the person, or the assistant reading for them in a conversation. The assistant
 * reads only as `managed` and only one person's holdings: never as `registrar`, never a search or a file (D122 item 5).
 */
export const COMPETENCE_READ_CALLERS = ['person', 'assistant'] as const;
export type CompetenceReadCaller = (typeof COMPETENCE_READ_CALLERS)[number];
/** A Clew-side action the conversation proposes; executed only after the person confirms, through the thread endpoints. */
export const ClewActionSchema = object({
  n: Type.Integer(),
  kind: Type.Union([Type.Literal('dismiss'), Type.Literal('snooze')]),
  threadId: id,
  label: Type.String(),
});
export type ClewAction = Static<typeof ClewActionSchema>;
/**
 * A change the conversation made to a card as a draft. The card's own button executes; the conversation never touches a
 * source. `action` (D112 item 8) is one of the work item's actions filled in by the assistant: which action and the
 * values for what it asks, checked against the asks when drafted and again when the person sends. It is kept in the
 * conversation only, and the person opens it in the action's own dialog; nothing is executed from it.
 */
/**
 * The properties of an `action` draft's `values` that nobody said (D162): the item's source suggested them. They are
 * shown and sent as any value; a later draft reads the source's suggestion again instead of keeping them as said, so
 * an answer the source no longer gives does not stand on.
 */
const DraftFromSourceSchema = Type.Array(Type.String({ pattern: ASK_PROPERTY, maxLength: 80 }), {
  maxItems: ASKS_MAX,
});
export const DraftSchema = object({
  kind: Type.Union([Type.Literal('select'), Type.Literal('replan'), Type.Literal('action')]),
  threadId: id,
  refs: Type.Optional(Type.Array(Type.String())),
  week: Type.Optional(Type.String()),
  actionId: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
  values: Type.Optional(AskValuesSchema),
  fromSource: Type.Optional(DraftFromSourceSchema),
});
export type Draft = Static<typeof DraftSchema>;
/**
 * An action about the record that stood open, filled in by the assistant (D137 item 4), beside the work item's draft
 * (`DraftSchema`): the action, the record by its read and the input the page drew it with, and the values for what the
 * action asks, checked against the asks as the decision checks them. Kept in the conversation only; the person opens it
 * in the action's own dialog on the record and sends it from there. Nothing is executed from it. `sent` is written by
 * the server alone, in the transaction that makes the work item the person sent it as (`RecordActionInput.draft`), so
 * the draft says it was sent and offers no second send, after a reload too.
 */
export const RecordDraftSchema = object({
  capability: Type.String({ minLength: 3, maxLength: 120 }),
  record: object({ capability: Type.String({ minLength: 1, maxLength: 120 }), input: recordInput }),
  values: AskValuesSchema,
  sent: Type.Optional(object({ threadId: id })),
});
export type RecordDraft = Static<typeof RecordDraftSchema>;
/**
 * A decision of Clew's own that the assistant has filled in and checked, and not sent (the product owner, 2026-11-18):
 * where a `draft` is a work item's action, this is a human decision that belongs to no work item. The page the
 * decision is made on draws it in the form the person would have filled in, and the person's own button sends it;
 * nothing is executed from it. `calendar.move` is a new time for a meeting of the person's own: the meeting as it
 * stands (so a page can find it and say what it was) and the time it is proposed for. `calendar.cancel` is that
 * meeting to be cancelled: the page asks the person its own question, "Ställ in mötet?", and the person answers it.
 * Neither carries a `ref` or a `revision`: the page saves with the ones it reads from the calendar, and the model never
 * sees either.
 */
export const PreparedSchema = Type.Union([
  object({
    kind: Type.Literal('calendar.move'),
    event: object({
      id: Type.String({ minLength: 1, maxLength: 1000 }),
      title: Type.String(),
      start: instant,
      end: instant,
    }),
    start: instant,
    end: instant,
  }),
  object({
    kind: Type.Literal('calendar.cancel'),
    event: object({
      id: Type.String({ minLength: 1, maxLength: 1000 }),
      title: Type.String(),
      start: instant,
      end: instant,
    }),
  }),
]);
export type Prepared = Static<typeof PreparedSchema>;
/**
 * An answer of another system's assistant that Clew's own assistant asked for in the middle of its turn (D176 item 3,
 * step 3; D177 item 9): which assistant, its answer unchanged, the sources it cites and the way on in its own system.
 * It is kept with Clew's answer of that turn and drawn as that assistant's own, above what Clew's assistant wrote.
 * `failed`: the assistant did not answer, and `body` is Clew's words for that, never the source's. `cut`: the answer
 * was longer than Clew keeps.
 */
export const ConsultedAnswerSchema = object({
  assistant: HandoverAssistantSchema.properties.id,
  name: HandoverAssistantSchema.properties.name,
  source: HandoverAssistantSchema.properties.source,
  body: Type.String({ maxLength: 60_000 }),
  link: Type.Optional(HandoverSchema.properties.link),
  cites: Type.Optional(Type.Array(AssistantAskSourceSchema, { maxItems: ASK_SOURCES_MAX })),
  failed: Type.Optional(Type.Literal(true)),
  cut: Type.Optional(Type.Literal(true)),
});
export type ConsultedAnswer = Static<typeof ConsultedAnswerSchema>;
/** The most assistants one turn consults (D177 item 9). */
export const CONSULTS_MAX = 2;
/**
 * A tool start the assistant prepared (D176 item 3): which tool of a connected system, by its connector and the
 * source's own key for it, with the tool's name and its system as the person reads them. The part of a prepared start
 * that an audit row may name; what the assistant filled in is `ToolStartSchema`'s.
 */
export const ToolStartRefSchema = object({
  connector: Type.String({ pattern: '^[a-z][a-z0-9-]*$', minLength: 1, maxLength: 40 }),
  /** The source's key for the tool: the bounds of `ToolRefSchema` (`./tools`). */
  tool: Type.String({ minLength: 1, maxLength: 120, pattern: '^[A-Za-z0-9][A-Za-z0-9._:-]*$' }),
  name: Type.String({ minLength: 1, maxLength: 120 }),
  source: Type.String({ minLength: 1, maxLength: 200 }),
});
export type ToolStartRef = Static<typeof ToolStartRefSchema>;
/** The most characters of one filled-in value as the answer's card words it (`ToolStartSchema.filled`). */
export const TOOL_START_SHOWN_MAX = 300;
/**
 * A prepared tool start as it is kept with the answer that prepared it (D176 item 3, as the product owner changed it
 * on 2026-12-11: a person who returns to a conversation must see what was filled in, and the card must open the form
 * filled in after a reload). The tool; `values`, what the assistant filled in, each checked against the tool's form
 * when it was prepared, which the tool's page fills its form with and checks again against the form it reads; `filled`,
 * the same fields in the form's order as a person reads them, each by its label and its value in words (an option by
 * its label, a list joined, a long text cut to `TOOL_START_SHOWN_MAX` and marked `cut`); `remaining`, the labels of the
 * required fields still empty; and `files`, the labels of the file slots, which the person fills themself. It is what
 * the assistant filled in, never what the person finally sent: the person presses Kör, and a model never starts a tool
 * (D179 item 6). The values are kept in the message and nowhere else: never in an audit row, a log line or an address.
 * `values` has the shape of `ToolValuesSchema` (`./tools`), which this file cannot import since that file imports this
 * one; `tests/unit/tool-start-contract.test.ts` holds the two to the same bounds.
 */
export const ToolStartSchema = object({
  ...ToolStartRefSchema.properties,
  filled: Type.Array(
    object({
      key: Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' }),
      label: Type.String({ minLength: 1, maxLength: 200 }),
      value: Type.String({ maxLength: TOOL_START_SHOWN_MAX }),
      cut: Type.Optional(Type.Literal(true)),
    }),
    { maxItems: 30 },
  ),
  remaining: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: 30 })),
  files: Type.Optional(Type.Array(Type.String({ minLength: 1, maxLength: 200 }), { minItems: 1, maxItems: 10 })),
  values: Type.Record(
    Type.String({ minLength: 1, maxLength: 64, pattern: '^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$' }),
    Type.Union([
      Type.String({ maxLength: 20_000 }),
      Type.Number(),
      Type.Array(Type.String({ maxLength: 400 }), { maxItems: 50 }),
    ]),
    { maxProperties: 30, additionalProperties: false },
  ),
});
export type ToolStart = Static<typeof ToolStartSchema>;
/** A verb about one chipped object, derived from its actions and Clew's standard actions, never from the model. */
export const VerbSchema = object({
  id: Type.String(),
  label: Type.String(),
  kind: Type.Union([
    Type.Literal('dismiss'),
    Type.Literal('snooze'),
    Type.Literal('why'),
    Type.Literal('primary'),
    Type.Literal('replan'),
  ]),
  threadId: id,
  refs: Type.Optional(Type.Array(Type.String())),
  week: Type.Optional(Type.String()),
});
export type Verb = Static<typeof VerbSchema>;
/**
 * What one model call cost and where its trace is (D91): the provider, the wall time, the steps, the tokens, how the
 * model stopped and the OpenTelemetry trace id when the turn was traced. A call that failed or was stopped has what is
 * known of it: the provider, the wall time and the trace. Metadata only: never the prompt or the answer. `tools` and
 * `toolChars` are how many tool definitions the turn's first step carried and how many characters they were, and
 * `indexed` how many of the person's reads stood in the index instead (D176 item 4): the measure the tool budget is
 * judged by.
 */
export const ModelCallSchema = object({
  providerId: Type.String({ maxLength: 60 }),
  durationMs: Type.Integer({ minimum: 0 }),
  steps: Type.Optional(Type.Integer({ minimum: 0 })),
  inputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
  outputTokens: Type.Optional(Type.Integer({ minimum: 0 })),
  finishReason: Type.Optional(Type.String({ maxLength: 40 })),
  traceId: Type.Optional(Type.String({ maxLength: 32 })),
  tools: Type.Optional(Type.Integer({ minimum: 0 })),
  toolChars: Type.Optional(Type.Integer({ minimum: 0 })),
  /** Largest serialized request in the turn (including a rejected step) and its byte ceiling, never its body. */
  peakRequestBytes: Type.Optional(Type.Integer({ minimum: 0 })),
  requestByteLimit: Type.Optional(Type.Integer({ minimum: 1 })),
  indexed: Type.Optional(Type.Integer({ minimum: 0 })),
  /**
   * The bounds of a turn that computed on working material (D176 item 5), present only then: how many steps the model
   * could call tools in and how long the turn could take, in milliseconds.
   */
  toolSteps: Type.Optional(Type.Integer({ minimum: 0 })),
  turnMs: Type.Optional(Type.Integer({ minimum: 0 })),
});
export type ModelCall = Static<typeof ModelCallSchema>;
/** Per-message memory of a conversation: what was pointed at, what came back, and how it was produced. */
/**
 * One item of a conversation's working material as Clew keeps it with a message (D176 item 5): the reference, which
 * expires, and what the person reads of it, so a conversation read again can say which item is gone. Never the
 * material, its size or its checksum.
 */
export const MaterialRefSchema = object({
  ref: WorkbenchRefSchema,
  /** Only a table saved from a read has an origin. Recheck that read before reuse. */
  origin: Type.Optional(
    object({
      connector: Type.String({ minLength: 1, maxLength: 60 }),
      capability: Type.String({ minLength: 1, maxLength: 200 }),
    }),
  ),
  kind: WorkbenchKindSchema,
  name: WorkbenchItemSchema.properties.name,
  rows: Type.Optional(Type.Integer({ minimum: 0 })),
});
export type MaterialRef = Static<typeof MaterialRefSchema>;
/**
 * The working material a message brought to its conversation: on the person's message the files they handed in with
 * it, on the assistant's the tables the turn kept from reads too long to hand a model. `space` is the conversation's
 * key at the workbench; a conversation has one, the first its messages name.
 */
export const MessageMaterialSchema = object({
  space: WorkbenchSpaceSchema,
  items: Type.Array(MaterialRefSchema, { minItems: 1, maxItems: WORKBENCH_ITEMS_MAX }),
});
export type MessageMaterial = Static<typeof MessageMaterialSchema>;
/**
 * One item of working material as the browser gets it: what the workbench answers of it without its checksum, which
 * is the audit row's.
 */
export const MaterialItemSchema = object({
  ref: WorkbenchRefSchema,
  kind: WorkbenchKindSchema,
  name: WorkbenchItemSchema.properties.name,
  size: WorkbenchItemSchema.properties.size,
  rows: WorkbenchItemSchema.properties.rows,
  columns: WorkbenchItemSchema.properties.columns,
  sheets: WorkbenchItemSchema.properties.sheets,
  expires: WorkbenchItemSchema.properties.expires,
});
export type MaterialItem = Static<typeof MaterialItemSchema>;
/**
 * A conversation's working material as the browser reads it: the space and what it holds now. `gone` names the items
 * the conversation's messages refer to that the workbench no longer has (expired or removed), so the page can say so.
 */
export const ConversationMaterialSchema = object({
  space: WorkbenchSpaceSchema,
  items: Type.Array(MaterialItemSchema, { maxItems: WORKBENCH_ITEMS_MAX }),
  gone: Type.Optional(Type.Array(MaterialRefSchema, { maxItems: WORKBENCH_ITEMS_MAX })),
});
export type ConversationMaterial = Static<typeof ConversationMaterialSchema>;
/** Whether, and what, the person may hand the assistant: the file names by their endings and the largest file. Absent, nothing. */
export const MaterialOfferSchema = object({
  endings: Type.Array(Type.String({ maxLength: 12 }), { minItems: 1, maxItems: 12 }),
  maxBytes: Type.Integer({ minimum: 1 }),
});
export type MaterialOffer = Static<typeof MaterialOfferSchema>;
/**
 * One thing a turn did with its conversation's working material (D176 item 5), for the step its answer shows when the
 * conversation is read again, as the live turn showed it: looked at an item (`inspect`), counted on items (`query`, the
 * item asked of first), drew a chart (`chart`) or kept a read's answer too long for the model as a table (`keep`). The
 * items by their refs, named in the conversation's `material`; never a query, a column or a value.
 */
/**
 * The assistant's own data in Clew, which is the person's (D176 items 8 and 9): reminders it set for them and notes
 * it keeps about them. The person reads and removes every one; nothing is kept that they cannot see.
 */
export const OWN_REMINDERS_MAX = 50;
export const OWN_NOTES_MAX = 50;
export const OWN_REMINDER_TEXT_MAX = 300;
export const OWN_NOTE_TEXT_MAX = 300;
/** How far ahead a reminder may be set, in days. */
export const OWN_REMINDER_DAYS_MAX = 730;
/** How often a reminder comes back: every day, every working day (Monday to Friday), every week or every month, at the same local time. */
export const RecurrenceSchema = Type.Union([
  Type.Literal('day'),
  Type.Literal('weekday'),
  Type.Literal('week'),
  Type.Literal('month'),
]);
export type Recurrence = Static<typeof RecurrenceSchema>;
/**
 * A task of the assistant's for the person (D176 item 9). The one kind built is a reminder: at `dueAt` the text comes
 * to the person as a work item in Att göra, and with `every` it is set again for the next time. `state` is `active`
 * while it waits, `done` once a reminder without `every` has come, `cancelled` when the person or the assistant took
 * it away and `blocked` when it could not be delivered to the person.
 */
export const AssistantTaskSchema = object({
  id,
  kind: Type.Literal('reminder'),
  text: Type.String({ minLength: 1, maxLength: OWN_REMINDER_TEXT_MAX }),
  dueAt: instant,
  every: Type.Optional(RecurrenceSchema),
  state: Type.Union([Type.Literal('active'), Type.Literal('done'), Type.Literal('cancelled'), Type.Literal('blocked')]),
  createdAt: instant,
  /** The conversation it was set in, while that conversation exists. */
  conversation: Type.Optional(id),
});
export type AssistantTask = Static<typeof AssistantTaskSchema>;
/** How many standing tasks a person may have that are still active, and how long one's text may be. */
export const OWN_TASKS_MAX = 10;
export const OWN_TASK_TEXT_MAX = 300;
/**
 * A standing task ("uppdrag") of the assistant's for the person (D176 item 9): `text` is what the person asked to have
 * done, and it is set off either by a time (`dueAt`, again with `every`) or by a connected system (`on`: a new work
 * item of that connection for the person). Set off, it is carried out as the person only while they are present
 * (D103 item 4); until then it waits and says so (`waiting`). What it answered arrives as a work item in Att göra
 * (`last.thread`), and the answer itself stands in a conversation of the person's (`last.conversation`). `state` is
 * `active` while it stands, `done` once a task with one time has been carried out, `cancelled` when the person or the
 * assistant took it away and `blocked` when Clew may no longer bring anything to the person.
 */
export const StandingTaskSchema = object({
  id,
  kind: Type.Literal('task'),
  text: Type.String({ minLength: 1, maxLength: OWN_TASK_TEXT_MAX }),
  /** When its time next sets it off; absent on a task a system sets off. */
  dueAt: Type.Optional(instant),
  every: Type.Optional(RecurrenceSchema),
  /** The connection whose new work item sets it off, and that system's name as the person knows it. */
  on: Type.Optional(
    object({ connector: Type.String({ maxLength: 40 }), system: Type.String({ minLength: 1, maxLength: 120 }) }),
  ),
  state: Type.Union([Type.Literal('active'), Type.Literal('done'), Type.Literal('cancelled'), Type.Literal('blocked')]),
  /** Since when it has been set off and not yet carried out. */
  pendingSince: Type.Optional(instant),
  /** It was set off while the person was away, and is carried out when they are next here. */
  waiting: Type.Optional(Type.Literal(true)),
  /** The last time it was carried out: when, how it went, and the work item and conversation it left while they exist. */
  last: Type.Optional(
    object({
      at: instant,
      outcome: Type.Union([Type.Literal('answered'), Type.Literal('failed')]),
      thread: Type.Optional(id),
      conversation: Type.Optional(id),
    }),
  ),
  createdAt: instant,
  /** The conversation it was set in, while that conversation exists. */
  conversation: Type.Optional(id),
});
export type StandingTask = Static<typeof StandingTaskSchema>;
/** A note the assistant keeps about the person because they asked it to remember something (D176 item 9). */
export const AssistantNoteSchema = object({
  id,
  text: Type.String({ minLength: 1, maxLength: OWN_NOTE_TEXT_MAX }),
  createdAt: instant,
  /** The conversation it was written in, while that conversation exists. */
  conversation: Type.Optional(id),
});
export type AssistantNote = Static<typeof AssistantNoteSchema>;
/**
 * `GET /api/assistant/own`: the person's active reminders, the soonest first, their active standing tasks, the ones
 * that wait first and then the soonest, every note, the newest first, and whether the assistant may keep new notes
 * (`memory.on`; switched off, the notes already kept stay and are still told to the assistant until removed).
 */
export const AssistantOwnSchema = object({
  reminders: Type.Array(AssistantTaskSchema, { maxItems: OWN_REMINDERS_MAX }),
  tasks: Type.Array(StandingTaskSchema, { maxItems: OWN_TASKS_MAX }),
  notes: Type.Array(AssistantNoteSchema, { maxItems: OWN_NOTES_MAX }),
  memory: object({ on: Type.Boolean() }),
});
export type AssistantOwn = Static<typeof AssistantOwnSchema>;
/** `PUT /api/assistant/memory`: whether the assistant may keep new notes about the person. */
export const AssistantMemoryInputSchema = object({ on: Type.Boolean() });
export type AssistantMemoryInput = Static<typeof AssistantMemoryInputSchema>;
/** How many rows one page of the assistant's activity holds. */
export const ASSISTANT_ACTIVITY_PAGE = 50;
/**
 * One thing the assistant did for the person outside what they pressed themselves (D176 items 8 and 9), read from the
 * audit rows whose actor is the assistant: a reminder or a note it wrote or took away, a reminder that came or could
 * not be brought, a standing task it set, took away, carried out, left waiting or failed at, and an action of a
 * connected system the server carried out under an administrator's rule. What the person did themselves is not here.
 */
export const AssistantActivityKindSchema = Type.Union([
  Type.Literal('reminder-set'),
  Type.Literal('reminder-removed'),
  Type.Literal('reminder-came'),
  Type.Literal('reminder-blocked'),
  Type.Literal('note-added'),
  Type.Literal('note-removed'),
  Type.Literal('task-set'),
  Type.Literal('task-removed'),
  Type.Literal('task-ran'),
  Type.Literal('task-waiting'),
  Type.Literal('task-failed'),
  Type.Literal('task-blocked'),
  Type.Literal('action'),
]);
export type AssistantActivityKind = Static<typeof AssistantActivityKindSchema>;
export const AssistantActivitySchema = object({
  /** The audit row's id. */
  id: Type.String({ minLength: 1, maxLength: 80 }),
  at: instant,
  kind: AssistantActivityKindSchema,
  /** The reminder's, the note's or the task's text, while the person still has it: an audit row holds no text. */
  text: Type.Optional(Type.String({ maxLength: OWN_REMINDER_TEXT_MAX })),
  /** The work item it brought or was carried out on, while the person may see it; an action is taken back from there. */
  thread: Type.Optional(object({ id, title: Type.String() })),
  /** For an action: the system and the action of the administrator's rule that let the assistant carry it out. */
  rule: Type.Optional(object({ system: Type.String(), action: Type.String() })),
  /** The conversation it happened in or left its answer in, while that conversation exists. */
  conversation: Type.Optional(id),
});
export type AssistantActivity = Static<typeof AssistantActivitySchema>;
/** `GET /api/assistant/activity`: one page, the newest first; `next` is what `after` takes for the page after it. */
export const AssistantActivityPageSchema = object({
  items: Type.Array(AssistantActivitySchema, { maxItems: ASSISTANT_ACTIVITY_PAGE }),
  next: Type.Optional(Type.String({ maxLength: 200 })),
});
export type AssistantActivityPage = Static<typeof AssistantActivityPageSchema>;
/**
 * The audit actor of what the assistant did alone in a turn (D176 item 8): a reminder or a note it wrote, and a
 * decision the server made for it under an administrator's rule. The row's details say whose turn it was (`owner`).
 */
export const ASSISTANT_ACTOR = 'assistant:turn';
/** How many acts one answer keeps. */
export const ACTS_MAX = 10;
/**
 * One thing the assistant carried out alone in a turn (D176 item 8), kept on its answer so the conversation read later
 * draws the receipt: a reminder set, a note written, one of them taken away, or an action of a connected system
 * decided under an administrator's rule (`thread` is the work item the decision was made on, whose receipt and undo
 * are the item's own). What stands now, whether the reminder still waits or the action was undone, is read from the
 * person's own data, never from here.
 */
export const AssistantActSchema = Type.Union([
  object({
    kind: Type.Literal('reminder'),
    id,
    text: Type.String({ maxLength: OWN_REMINDER_TEXT_MAX }),
    dueAt: instant,
    every: Type.Optional(RecurrenceSchema),
  }),
  object({ kind: Type.Literal('note'), id, text: Type.String({ maxLength: OWN_NOTE_TEXT_MAX }) }),
  /** A standing task set: by a time (`dueAt`, `every`) or by a system, named as the person knows it. */
  object({
    kind: Type.Literal('task'),
    id,
    text: Type.String({ maxLength: OWN_TASK_TEXT_MAX }),
    dueAt: Type.Optional(instant),
    every: Type.Optional(RecurrenceSchema),
    system: Type.Optional(Type.String({ maxLength: 120 })),
  }),
  object({
    kind: Type.Literal('removed'),
    of: Type.Union([Type.Literal('reminder'), Type.Literal('note'), Type.Literal('task')]),
    id,
    text: Type.String({ maxLength: OWN_REMINDER_TEXT_MAX }),
  }),
  object({
    kind: Type.Literal('action'),
    thread: id,
    capability: Type.String({ maxLength: 80 }),
    connector: Type.String({ maxLength: 40 }),
  }),
]);
export type AssistantAct = Static<typeof AssistantActSchema>;
export const MaterialStepSchema = object({
  kind: Type.Union([Type.Literal('inspect'), Type.Literal('query'), Type.Literal('chart'), Type.Literal('keep')]),
  items: Type.Array(WorkbenchRefSchema, { maxItems: 1 + WORKBENCH_JOINED_MAX }),
  failed: Type.Optional(Type.Literal(true)),
});
export type MaterialStep = Static<typeof MaterialStepSchema>;
/** The most reads an answer keeps for what it rests on (`MessageMeta.evidence`): as many as it keeps of `reads`. */
export const EVIDENCE_MAX = 20;
/** The longest input, as JSON, an answer keeps of a read (`EvidenceReadSchema`): a longer one is not kept. */
export const EVIDENCE_INPUT_MAX = 1000;
/**
 * One read an answer rests on, kept so the person can open it again under the answer ("Underlag"; the product owner,
 * 2026-12-21): which capability, how many rows it answered or that it failed, and, only for a capability that declares
 * its view (D38) and whose input is short enough (`EVIDENCE_INPUT_MAX`), the input it was asked with. Never what it
 * answered: opening it is a new read, made as the person who opens it, and the reference gives no access. Two reads of
 * one capability with different inputs are two of these; the same request made twice is one, and a failure never
 * stands in for a request that also answered.
 *
 * `modelScope` says the count is of what the assistant may have, which can be less than the person's own read holds:
 * the read is one of Clew's own, made in process, where a capability that joins other systems' sources or work items
 * leaves out those an administrator has closed to the assistant (D122 item 4, `RunContext.forModel`). Such a count is
 * never compared with the person's read of today ("Ändrat sedan svaret"; the product owner, 2026-12-21). A connected
 * system is never told that a model reads, so its count is the person's own.
 */
export const EvidenceReadSchema = object({
  capability: Type.String({ maxLength: 120 }),
  input: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  rows: Type.Optional(Type.Integer({ minimum: 0 })),
  failed: Type.Optional(Type.Literal(true)),
  modelScope: Type.Optional(Type.Literal(true)),
});
export type EvidenceRead = Static<typeof EvidenceReadSchema>;
export const MessageMetaSchema = object({
  access: Type.Optional(
    object({
      connectors: Type.Array(Type.String()),
      capabilities: Type.Array(Type.String()),
      authorizationVersion: Type.Optional(Type.String()),
      /**
       * D150: the people and units the answer is about: those its reads named, the people the turn brought in, and
       * whom the earlier answers and the work items it was written from were about. The answer is shown again only
       * while the reader stands to each of them as one of the relations kept. Absent on an answer about nobody.
       */
      about: Type.Optional(Type.Array(AboutSubjectSchema, { maxItems: ABOUT_SUBJECTS_MAX })),
      /** D150: the reads behind the answer were about more people than `about` holds, so it is shown to nobody again. */
      aboutMore: Type.Optional(Type.Literal(true)),
    }),
  ),
  /**
   * D150: set on an answer as it is read, never stored. The answer is about a person or a unit the reader may no longer
   * be asked about, so nothing of it is sent: no text, no rows and no card. The message stands in its place in the
   * conversation, and the page says why.
   */
  withheld: Type.Optional(Type.Literal('about')),
  chips: Type.Optional(Type.Array(ChipSchema)),
  refs: Type.Optional(Type.Array(Type.String())),
  /** On a question: the key the page sent it with (`ConversationInput.turn`), so the same question sent again is not asked again. */
  turn: Type.Optional(Type.String()),
  /** Digest of the keyed question's page subject, open thing and newly submitted working material, when supplied. */
  turnPageHash: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$' })),
  /** Which attached object was open when this keyed question was sent. Null records that none was open. */
  turnBeside: Type.Optional(Type.Union([ChipSchema.properties.ref, Type.Null()])),
  shape: Type.Optional(AnswerShape),
  view: Type.Optional(ViewRefSchema),
  /**
   * What the answer's card draws of its view's rows, decided when the answer was written and kept so the card is the
   * same whenever it is read again: `all` the read as the input asked it, `named` only the rows the answer names (their
   * marks, `rowMark`), `none` no rows, since the answer is about rows it does not name and an unrelated card is worse
   * than none. `count` is how many rows the read answered then, which a folded card says without reading. Marks, never
   * rows. Absent on a view that is not a table or a list: its card is the read as it is.
   */
  viewRows: Type.Optional(
    object({
      count: Type.Integer({ minimum: 0 }),
      show: Type.Union([Type.Literal('all'), Type.Literal('named'), Type.Literal('none')]),
      marks: Type.Optional(Type.Array(Type.String({ pattern: ROW_MARK }), { maxItems: 50 })),
    }),
  ),
  /**
   * The work items among the rows the answer names, by their ids: a row is a work item when its ref says so
   * (`thread:<id>`, as `clew.work` gives its rows). Kept so that what a conversation's answers are about can be named
   * without making the read again (the menu on the pane beside the conversation). Ids, as `cards`, never what a row
   * holds; the browser names only those the person's own stream still has.
   */
  viewItems: Type.Optional(Type.Array(id, { maxItems: VIEW_ITEMS_MAX })),
  draft: Type.Optional(DraftSchema),
  /** An action about the record that stood open, filled in by the assistant and not sent (D137, `RecordDraftSchema`). */
  recordDraft: Type.Optional(RecordDraftSchema),
  /** A decision of Clew's own, filled in by the assistant and not sent (`PreparedSchema`). */
  prepared: Type.Optional(PreparedSchema),
  /**
   * The tool start the assistant prepared in this answer, with what it filled in (`ToolStartSchema`). A message written
   * before the values were kept holds the tool alone, which readers must bear.
   */
  toolStart: Type.Optional(Type.Union([ToolStartSchema, ToolStartRefSchema])),
  /**
   * The answers of other systems' assistants that Clew's assistant asked for in this turn (`ConsultedAnswerSchema`), in
   * the order they were asked: each drawn as that assistant's own above Clew's own words, which may be empty.
   */
  consulted: Type.Optional(Type.Array(ConsultedAnswerSchema, { minItems: 1, maxItems: CONSULTS_MAX })),
  /** The working material this message brought to the conversation (`MessageMaterialSchema`, D176 item 5). */
  material: Type.Optional(MessageMaterialSchema),
  /** What the turn did with the working material, in order (`MaterialStepSchema`, D176 item 5); on the answer. */
  materialSteps: Type.Optional(Type.Array(MaterialStepSchema, { maxItems: 20 })),
  /** What the assistant carried out alone in this turn, in order (`AssistantActSchema`, D176 item 8); on the answer. */
  acts: Type.Optional(Type.Array(AssistantActSchema, { minItems: 1, maxItems: ACTS_MAX })),
  toolCalls: Type.Optional(Type.Array(object({ capability: Type.String(), input: Type.Unknown() }))),
  /**
   * Every read the turn made through the registry (D122 item 8): which capability, how many rows it answered, or that
   * it failed; never what it answered. The next turn's model is told what was read and when, not what it held.
   */
  reads: Type.Optional(
    Type.Array(
      object({
        capability: Type.String({ maxLength: 120 }),
        rows: Type.Optional(Type.Integer({ minimum: 0 })),
        failed: Type.Optional(Type.Literal(true)),
      }),
      { maxItems: 20 },
    ),
  ),
  /**
   * What the answer rests on, read by read in the order the turn made them (`EvidenceReadSchema`): what "Underlag"
   * under the answer draws, each read to be opened again by the person. For the browser alone: the audit row, the next
   * turn's prompt and a log line carry `reads`, never an input. Absent on an answer written before it was kept, which
   * is drawn from `view` and `reads`.
   */
  evidence: Type.Optional(Type.Array(EvidenceReadSchema, { maxItems: EVIDENCE_MAX })),
  /**
   * The answer this turn refreshed ("Uppdatera svaret", D181), by its message id in the same conversation. On the new
   * answer, and on its question too, which stands when the answer is withheld and binds the turn key to the refresh.
   */
  refreshOf: Type.Optional(id),
  assistant: Type.Optional(AssistantMode),
  source: Type.Optional(Type.String()),
  /** The sources a document answer cites (D26), numbered as `[n]` in the body; refs only. */
  sources: Type.Optional(Type.Array(SourceCitationSchema, { maxItems: 10 })),
  followUps: Type.Optional(Type.Array(Type.String(), { maxItems: 3 })),
  /** The open cards an answer is about (D34, the canvas's H1): the transcript draws them in the turn, live, from the same cache as the page. */
  cards: Type.Optional(Type.Array(id, { maxItems: 3 })),
  /**
   * `rows`: the cards are the asker's open work about a person the question names, found without a model, which cannot
   * tell whether the question is about them. They are drawn as quiet rows, never as whole items.
   */
  cardsAs: Type.Optional(Type.Literal('rows')),
  /** The model that wrote this answer (D24); absent when the router answered. */
  model: Type.Optional(ModelRefSchema),
  /**
   * The model call's cost and trace (D91): of the call that wrote the answer, or, when the router answered after the
   * model failed, of the call that failed (with what is known of it); absent when no model was called. The audit row
   * names the model by id beside it.
   */
  modelCall: Type.Optional(ModelCallSchema),
  /**
   * What the call that wrote the conversation's title cost (D91), beside `modelCall`: on the answer of the turn that
   * started the conversation, when Clew's model was asked for a title from the question (the provider, the wall time,
   * and the tokens and how the model stopped when known), also when the call failed. Never the title or the question.
   */
  titleCall: Type.Optional(ModelCallSchema),
  /**
   * What the answer's text was written from besides its `reads` (D115, D122 item 4): `items`, the work items whose own
   * text beyond their title (a summary, rows, a receipt, why now) it was given or quotes; `connectors`, every connector
   * whose data it was given or quotes; and `capabilities`, the reads of the earlier answers it was handed. An answer
   * written from an earlier answer carries that answer's too. Before an answer is handed to a model again as history, a
   * later turn checks them: an answer about an item that is about a person the conversation names, or from a connector
   * or read the administrator has closed to the assistant since, is not handed over. Ids only, never text.
   */
  basis: Type.Optional(
    object({
      /** Inputs made available to this answer. Model history requires them to be available again. */
      material: Type.Optional(Type.Array(WorkbenchRefSchema, { maxItems: WORKBENCH_ITEMS_MAX })),
      notes: Type.Optional(Type.Array(id, { maxItems: OWN_NOTES_MAX })),
      /** A card copied from an answer that used local material or notes, including steps and receipts. Its text
       * stays out of model context without carrying the original inputs or receipts into the copy. */
      local: Type.Optional(Type.Literal(true)),
      items: Type.Optional(Type.Array(id, { maxItems: 100 })),
      connectors: Type.Optional(Type.Array(Type.String({ maxLength: 60 }), { maxItems: 100 })),
      capabilities: Type.Optional(Type.Array(Type.String({ maxLength: 200 }), { maxItems: 100 })),
    }),
  ),
  /** Why the router answered although a model is configured (D8): the failure in the wire's own words, cut short. */
  fallbackReason: Type.Optional(Type.String({ maxLength: 200 })),
  /**
   * On a question the person sent to a source's assistant: which one, by the name it had then, and the labels of what
   * they chose to send with it. Nothing else of the conversation went along.
   */
  handed: Type.Optional(
    object({
      assistant: HandoverAssistantSchema.properties.id,
      name: HandoverAssistantSchema.properties.name,
      source: HandoverAssistantSchema.properties.source,
      with: Type.Optional(Type.Array(Type.String({ maxLength: 200 }), { maxItems: 8 })),
      /** Clew's own assistant chose where the question went (D125 item 11); absent when the person picked. */
      routed: Type.Optional(Type.Literal(true)),
      /** The assistant did not take the question (D125 item 12): the answer under it is Clew's own. */
      declined: Type.Optional(Type.Literal(true)),
      /** Asked in the panel beside the conversation: the question and its answer are drawn there, not in the transcript. */
      side: Type.Optional(Type.Literal(true)),
      /**
       * With `declined`: the question was asked in the panel, the assistant could not answer it, and the person chose
       * to put it to Clew. It stands in the transcript and says where it came from.
       */
      fromSide: Type.Optional(Type.Literal(true)),
    }),
  ),
  /** On Clew's own answer to a question another system's assistant handed back (D125 item 12): which assistant did. */
  handedBack: Type.Optional(
    object({
      assistant: HandoverAssistantSchema.properties.id,
      name: HandoverAssistantSchema.properties.name,
      source: HandoverAssistantSchema.properties.source,
    }),
  ),
  /**
   * On an answer a source's assistant wrote (`assistant: 'handover'`): which assistant, the sources it cites as the
   * source named them, where the conversation continues there, and `failed` when it did not answer, in which case the
   * body is Clew's own words about that and never an answer in the assistant's name.
   */
  handover: Type.Optional(
    object({
      assistant: HandoverAssistantSchema.properties.id,
      name: HandoverAssistantSchema.properties.name,
      source: HandoverAssistantSchema.properties.source,
      link: Type.Optional(HandoverSchema.properties.link),
      cites: Type.Optional(Type.Array(AssistantAskSourceSchema, { maxItems: ASK_SOURCES_MAX })),
      failed: Type.Optional(Type.Literal(true)),
      cut: Type.Optional(Type.Literal(true)),
      /** The assistant considered the matter done and returned the conversation to Clew with this answer (D125 item 12). */
      returned: Type.Optional(Type.Literal(true)),
      /** The answer to a question asked in the panel beside the conversation: drawn there, not in the transcript. */
      side: Type.Optional(Type.Literal(true)),
      /**
       * With `side`: the assistant did not take the question. The body is empty; the panel says so and offers to put
       * the question to Clew, which is the person's own press.
       */
      declined: Type.Optional(Type.Literal(true)),
    }),
  ),
});
export type MessageMeta = Static<typeof MessageMetaSchema>;
export const ThreadMessageSchema = object({
  id: id,
  role: Type.Union([Type.Literal('assistant'), Type.Literal('user')]),
  body: Type.String(),
  createdAt: instant,
  meta: Type.Optional(MessageMetaSchema),
});
export type ThreadMessage = Static<typeof ThreadMessageSchema>;
/** A row inside a card: an object with a ref the person can tick, point at or add to the conversation (D12). */
export const ThreadItemSchema = object({
  ref: Type.String({ minLength: 1, maxLength: 200 }),
  revision: Type.Optional(
    Type.String({
      minLength: 1,
      maxLength: 200,
      description:
        'The source record/document-bundle revision represented by this item. Versioned review must match it.',
    }),
  ),
  label: Type.String(),
  detail: Type.String(),
  selectable: Type.Boolean(),
  selected: Type.Boolean(),
  subject: Type.Optional({
    ...SubjectSchema,
    description:
      "The person or unit the row is about (D97 item 6): the web links the row to it, and the card shows on that entity for its owner. A key, never a name: a person's `userName`, a unit's id; the row's text stays the source's. Clew resolves a user name as the row arrives to whoever of the reader's organisation holds it then and keeps that person's id, so a later rename or reuse of the name moves nothing on the card (D122); a name nobody there holds names nobody.",
  }),
});
export type ThreadItem = Static<typeof ThreadItemSchema>;
/** One action slot on a card (thread action contract). Connectors contribute actions, never layout. */
export const ActionRole = Type.Union([Type.Literal('primary'), Type.Literal('secondary'), Type.Literal('overflow')]);
export const ThreadActionSchema = object({
  id: id,
  label: Type.String(),
  capability: Type.String(),
  kind: Type.Union([Type.Literal('read'), Type.Literal('propose'), Type.Literal('execute')]),
  role: ActionRole,
  /** Where a read's answer goes (D111): unfolded inside the card, or a link out to the source system in a new tab. */
  target: Type.Optional(
    Type.Union([Type.Literal('panel'), Type.Literal('link')], {
      description:
        "For a `read`: absent or `panel` unfolds the read's answer inside the card, under its buttons (a `table` view opens in the card's place in the panel); `link` marks the button as leaving Clew and opens the `url` the read answers in a new tab (D111 rule 8). Ignored on a propose or execute.",
    }),
  ),
  /** Fixed input merged with the selected item refs at execution time. */
  input: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
  /**
   * What the source suggests for the action's asks (D162), by the asked input property: the one answer it would give
   * (`value`), or the answers it knows the person may mean (`options`). Never both. Only on a propose or an execute,
   * and only for a property the action asks for.
   */
  suggested: Type.Optional(
    Type.Record(Type.String({ pattern: ASK_PROPERTY, maxLength: 80 }), AskSuggestionSchema, {
      maxProperties: ASKS_MAX,
      additionalProperties: false,
      description:
        "For a `propose` or `execute` with asks (D162): what the source already knows about the person's answers, by the asked input property. `value` is the one answer: Clew fills the ask in with it wherever the person meets the action, under whatever the person or the assistant has said, and the person can change it. `options` are the answers the source knows the person may mean, when there is more than one: nothing is filled in, and the assistant is told to ask which. A suggestion for a property the action does not ask for refuses the draft; one that does not fit its ask is left out.",
    }),
  ),
  /** Whether the action takes the selected items as `refs`. */
  usesItems: Type.Optional(Type.Boolean()),
  confirm: Type.Optional(
    Type.String({
      description:
        'Swedish. Asked in a dialog over the card before the action runs, with "Avbryt" and the action\'s own label as the buttons: up to the first "?" is the question, the rest says what follows from yes ("Avvisa filen? Ditt beslut gäller för alla som kan godkänna den.").',
    }),
  ),
  /**
   * The person reviews the items one at a time before this execute runs (D70): Clew opens the review flow from the
   * card's next step, and the write happens once, with the refs the person approved. Only on an execute with `usesItems`.
   */
  review: Type.Optional(Type.Literal('each')),
  /** A read capability of the same connector that takes `{ ref }` for one item and answers a `PreviewOutput` (D70). */
  preview: Type.Optional(Type.String()),
  /**
   * The action is the person's read receipt (D112, amended 2026-11-11): the work item asks the person to acknowledge
   * that they have read something published. Only on an execute, at most one per item. While such an item is open, Hem
   * lifts the most urgent one above its blocks with this action as its button.
   */
  acknowledgement: Type.Optional(
    object(
      { publishedAt: { ...instant, description: 'When what the person acknowledges was published.' } },
      'The action is the read receipt for something published, which Hem lifts until it is given (D112).',
    ),
  ),
});
export type ThreadAction = Static<typeof ThreadActionSchema>;
/**
 * A card action as the API answers it: the draft's action and, for a propose or an execute of the card's own connector,
 * its `path` (D112 item 10), resolved from the registered manifest on every read. A draft cannot carry a path.
 */
export const CardActionSchema = object({
  ...ThreadActionSchema.properties,
  path: Type.Optional(ActionPathSchema),
});
export type CardAction = Static<typeof CardActionSchema>;
/** One item's document, as a review flow shows it beside the decision (D70): an image is drawn, a PDF is offered as a file. */
export const PreviewMediaType = Type.Union([
  Type.Literal('image/svg+xml'),
  Type.Literal('image/png'),
  Type.Literal('image/jpeg'),
  Type.Literal('application/pdf'),
]);
export const PreviewOutputSchema = object(
  {
    title: Type.String({ minLength: 1, maxLength: 200, description: 'Swedish. Names the document.' }),
    mediaType: PreviewMediaType,
    data: Type.String({
      pattern: '^[A-Za-z0-9+/]*={0,2}$',
      maxLength: 4_000_000,
      description: 'The document, base64. At most 3 MB decoded.',
    }),
  },
  "What a `preview` read answers for one item (D70): the item's document as base64, with its media type.",
);
export type PreviewOutput = Static<typeof PreviewOutputSchema>;
export const ReviewPreviewSchema = Type.Union([PreviewOutputSchema, DocumentReviewSchema]);
export type ReviewPreview = Static<typeof ReviewPreviewSchema>;
/** What the source system answered, row by row, read back after an execute. Green only on a read-back. */
export const ReceiptRowSchema = object({
  ref: Type.String(),
  label: Type.String(),
  /**
   * The source's evidence for a row that is done: the event's handle and revision, Clew's uid for it and the id every
   * copy of the meeting carries (`icalUid`, WA-L5), which differs from the uid where Clew's uid is the organiser's alone.
   */
  source: Type.Optional(
    object({
      ref: Type.String(),
      revision: Type.String(),
      uid: Type.Optional(Type.String()),
      icalUid: Type.Optional(Type.String()),
    }),
  ),
  outcome: Type.Union([Type.Literal('done'), Type.Literal('unknown'), Type.Literal('failed'), Type.Literal('skipped')]),
  detail: Type.String(),
});
export const ReceiptSchema = object({
  at: instant,
  headline: Type.String(),
  rows: Type.Array(ReceiptRowSchema),
  undoUntil: Type.Union([instant, Type.Null()]),
  undoCapability: Type.Union([Type.String(), Type.Null()]),
  undoInput: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
});
export type Receipt = Static<typeof ReceiptSchema>;
export type ReceiptRow = Static<typeof ReceiptRowSchema>;

export const ThreadKind = Type.Union([Type.Literal('pushed'), Type.Literal('question')]);
export const ThreadState = Type.Union([Type.Literal('open'), Type.Literal('handled'), Type.Literal('dismissed')]);
/**
 * Why dispatch did not send a started action (D122): the user name it was decided with no longer names the person it is
 * about, renamed or given to someone else since, so the person decides again.
 */
export const SUBJECT_CHANGED = 'subject-changed';
/**
 * Why a decision whose outcome the source never confirmed ended (DE-M2): the person who made it saw in the source that it
 * did not go through and let it go, so the item can be decided again (DE-M1). Clew sent nothing more.
 */
export const RELEASED_BY_PERSON = 'released-by-person';
/** The ledger appends a colon and the step id to a job decision (D55). The result must fit one execution id. */
export const JOB_STEPS_MAX = 10;
export const JOB_DECISION_ID_MAX = 150;
export const JOB_DECISION_ID = new RegExp(`^[A-Za-z0-9:_.-]{1,${JOB_DECISION_ID_MAX}}$`);
export const JOB_STEP_ID = /^[A-Za-z0-9_-]{1,40}$/;
export const ExecutionSummarySchema = object({
  id,
  decisionId: Type.String(),
  operation: Type.String(),
  state: Type.Union([
    Type.Literal('pending'),
    Type.Literal('running'),
    Type.Literal('succeeded'),
    Type.Literal('partial'),
    Type.Literal('failed'),
    Type.Literal('unknown'),
  ]),
  reason: Type.Union([Type.String(), Type.Null()]),
  compensates: Type.Union([Type.String(), Type.Null()]),
});
export type ExecutionSummary = Static<typeof ExecutionSummarySchema>;
/** The longest a record's input may be as JSON for it to be sent as the open thing (D136 item 1). */
export const OPEN_THING_INPUT_MAX = 2000;
/** The longest key a page that holds several things may be named by as the open thing (`OpenThing` of kind `page`). */
export const OPEN_PAGE_KEY_MAX = 200;
/**
 * The thing that stands open on the page a question is asked beside (D136 item 1): a person or a unit by Clew's id, a
 * record by its read and the input that draws it, or a page that holds several things by its subject's key and the
 * part of it shown. It says only which thing: the server resolves it again on every turn, as the asker, and a thing it
 * cannot resolve for them is told to the model as nothing. A work item and a calendar entry are not sent this way: they
 * go as the chip that stands open (`ConversationInput.beside`).
 */
export const OpenThingSchema = Type.Union([
  object({ kind: Type.Literal('person'), id: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }) }),
  object({ kind: Type.Literal('unit'), id: Type.String({ minLength: 1, maxLength: ENTITY_KEY_MAX }) }),
  object({
    kind: Type.Literal('record'),
    capability: Type.String({ minLength: 1, maxLength: 120 }),
    /** The read's input as the page's address holds it; refused when its JSON is longer than `OPEN_THING_INPUT_MAX`. */
    input: Type.Record(Type.String(), Type.Unknown()),
  }),
  object({
    kind: Type.Literal('page'),
    /**
     * The page, by the key its subject has (`AskedBeside.subject`): the kind of page before the colon and the page's
     * own key after it (`entrance:chef`, `entrance-page:chef/rehabilitering`). The server tells the model what is on a
     * page of a kind it has a resolver for, read for the asker by the page's own module; any other key, and a page the
     * asker may not read, is told as nothing. What the page shows is never sent.
     */
    page: Type.String({ minLength: 3, maxLength: OPEN_PAGE_KEY_MAX, pattern: '^[a-z][a-z-]*:\\S+$' }),
    /** The part of the page shown, by the page's own key for it (an entrance's view, `?view=`). */
    part: Type.Optional(Type.String({ minLength: 1, maxLength: 40, pattern: '^[a-z0-9][a-z0-9-]*$' })),
  }),
]);
export type OpenThing = Static<typeof OpenThingSchema>;
/**
 * A question conversation that was asked beside a page (D141 rule 6): the subject the page gave it, so the pane finds
 * the person's latest conversation about that subject again on any device, the words that say what it is about (Alla
 * samtal), and when the person opened it as a conversation. Until then it is not among the rail's latest: a question
 * asked beside each of ten meetings would otherwise push every longer conversation out. Absent on every other thread.
 */
export const AskedBesideSchema = object({
  subject: Type.String({ minLength: 1, maxLength: 1200 }),
  label: Type.String({ minLength: 1, maxLength: 200 }),
  openedAt: Type.Union([instant, Type.Null()]),
  /** The thing the page showed (D136 item 1), kept so every later turn of the conversation is about it. */
  thing: Type.Optional(OpenThingSchema),
});
export type AskedBeside = Static<typeof AskedBesideSchema>;
/**
 * What a source offers the person to say on a card where the next step is someone else's and is taken outside Clew
 * (D139): the button's words ("Jag har bett min chef") and whom the card then waits on ("din chef", as `waitingOn` says
 * it after "Väntar på"). Saying it writes nothing to the source. Not to be confused with `handover`, a conversation's
 * exchange with another system's assistant.
 */
export const HandOnSchema = object({
  label: Type.String({ minLength: 1, maxLength: 60 }),
  waitingOn: Type.String({ minLength: 1, maxLength: 80 }),
});
export type HandOn = Static<typeof HandOnSchema>;
/** Every thread answers "varför ser jag detta?" with trigger, source and time. */
export const ThreadSchema = object({
  /** Revision of the stored decision content, starting at zero. Independent of wall-clock time. */
  decisionRevision: Type.Optional(Type.Integer({ minimum: 0 })),
  /** Clew authority under which source content was projected; absent legacy snapshots are not trusted. */
  sourceAuthorization: Type.Optional(Type.String()),
  id: id,
  kind: ThreadKind,
  topic: Type.String(),
  title: Type.String(),
  state: ThreadState,
  trigger: object({
    reason: Type.String(),
    source: Type.String(),
    at: instant,
    /** When the source last raised the item. A local reminder moves `at` but keeps this instant for standing tasks. */
    sourceRaisedAt: Type.Optional(instant),
    /**
     * A question conversation that is there because a standing task the person gave the assistant was carried out
     * (D176 item 9), not because the person asked: Alla samtal lists it as "Uppdrag". Absent on every other thread.
     */
    standing: Type.Optional(Type.Literal(true)),
  }),
  createdAt: instant,
  updatedAt: instant,
  handledAt: Type.Union([instant, Type.Null()]),
  messages: Type.Array(ThreadMessageSchema),
  proposals: Type.Array(ProposalSchema),
  /** Target week (Monday) for proposal threads. */
  week: Type.Union([Type.String(), Type.Null()]),
  /** The connector (area) the thread belongs to. `calendar` for proposal threads, `clew` for questions. */
  connector: Type.String(),
  area: Type.String(),
  /** One sentence the card leads with. */
  summary: Type.String(),
  /** The assistants of other systems a question conversation has an exchange with, the one asked last first. */
  handover: Type.Optional(HandoverSchema),
  /** A question conversation asked beside a page (D141): what it is about, and when it was opened as a conversation. */
  askedBeside: Type.Optional(AskedBesideSchema),
  items: Type.Array(ThreadItemSchema),
  /**
   * The entities a card of Clew's own is about while none of its rows may name them (D97 item 6, D96 item 6): an action
   * point's card is about the employee of the talk. Never drawn on the card and never read by the assistant; it only
   * places the card under "Behöver dig" on that entity for its owner.
   */
  subjects: Type.Optional(Type.Array(SubjectSchema, { maxItems: 20 })),
  actions: Type.Array(CardActionSchema),
  /** Set when the thread waits on someone else: it is listed under "Pågår utan dig" and never notifies. */
  waitingOn: Type.Union([Type.String(), Type.Null()]),
  /** The source's offer to say that the next step is taken and whom the card then waits on (D139); absent on most cards. */
  handOn: Type.Optional(HandOnSchema),
  /**
   * The person said so (D139): whom the card waits on since, which is its `waitingOn` while this stands, and when they
   * said it. Clew's own record, never the source's; gone when the person takes it back, when a reminder of theirs brings
   * the card back, and when the source changes the card or stops raising it.
   */
  handedOn: Type.Optional(object({ to: Type.String(), at: instant })),
  deadline: Type.Union([Type.String(), Type.Null()]),
  receipt: Type.Union([ReceiptSchema, Type.Null()]),
  execution: Type.Optional(Type.Union([ExecutionSummarySchema, Type.Null()])),
  timers: Type.Optional(
    Type.Array(
      object({
        kind: Type.Union([Type.Literal('reminder'), Type.Literal('snooze')]),
        dueAt: instant,
        state: Type.Union([Type.Literal('queued'), Type.Literal('scheduled'), Type.Literal('blocked')]),
      }),
    ),
  ),
  /** When a reminder the person set brought the card back (D17). Counts for that day: the card sorts first, marked "Påminnelse". */
  remindedAt: Type.Union([instant, Type.Null()]),
  /** "Inte nu" (D28): the card sits in the Inte nu pile until this instant, or until something happens in the thread. */
  snoozedUntil: Type.Union([instant, Type.Null()]),
});
export type Thread = Static<typeof ThreadSchema>;
/** The id of Clew's own connector: the composite search, the question area, and the cards Clew makes itself. */
export const CLEW_CONNECTOR = 'clew';
/** Calendar plans carry a team snapshot, unlike the owner's ordinary meeting cards. */
export const TALK_PLANNING_TOPIC = 'utvecklingssamtal';
/** The topic of a card a person made from an answer (D26), before the answer's message id. */
export const ANSWER_CARD_TOPIC = 'answer:';
/**
 * Whether a work item is a card made from an answer (D26, D150): Clew's own, under that topic. Its summary, its rows
 * and its button repeat the answer. A card a source pushed is never one, whatever its topic says.
 */
export const isAnswerCard = (thread: Pick<Thread, 'kind' | 'connector' | 'topic'>): boolean =>
  thread.kind === 'pushed' && thread.connector === CLEW_CONNECTOR && thread.topic.startsWith(ANSWER_CARD_TOPIC);
/**
 * The id of the connector of the assistant's own work items (D176 item 9): a reminder the assistant set, and what a
 * standing task of its answered, come to the person as work items of this connector.
 */
export const ASSISTANT_CONNECTOR = 'assistant';
/** The topic of the work item a standing task of the assistant's left (D176 item 9), before the task's id. */
export const STANDING_TOPIC = 'assistant:task:';
/**
 * Whether a work item is the one a standing task of the assistant's left (D176 item 9): the assistant's own, under a
 * task's topic. Its title is what the person asked the assistant to do and its summary the assistant's answer, so it is
 * no case from a system: a question's words never name it, and its page leads with the answer. A reminder's item, under
 * another topic of the same connector, is not one.
 */
export const isStandingItem = (thread: Pick<Thread, 'kind' | 'connector' | 'topic'>): boolean =>
  thread.kind === 'pushed' && thread.connector === ASSISTANT_CONNECTOR && thread.topic.startsWith(STANDING_TOPIC);
/** The timestamp and the content revision of the card on which the person decided. */
export const cardDecisionVersion = (thread: Pick<Thread, 'updatedAt' | 'decisionRevision'>): string =>
  thread.decisionRevision ? `${thread.updatedAt}/${thread.decisionRevision}` : thread.updatedAt;
/** These outcomes still block a new decision, including one whose result is unknown (D45, D47). */
export const PENDING_EXECUTION_STATES = [
  'pending',
  'running',
  'unknown',
] as const satisfies readonly ExecutionSummary['state'][];
/** Projection reads can also supply a raw state from the ledger's text column. */
export const executionPending = (state: string | undefined): state is (typeof PENDING_EXECUTION_STATES)[number] =>
  PENDING_EXECUTION_STATES.some(pending => pending === state);
/** Failed and partial work remains visible for recovery, even though its outcome is known. */
export const unresolvedExecution = (t: Pick<Thread, 'execution'>) =>
  executionPending(t.execution?.state) || t.execution?.state === 'partial' || t.execution?.state === 'failed';

/**
 * What happened to a work item, as its "Händelser" lists it (D112 item 4): read from the audit rows the item's own
 * mutations wrote, nothing else. Who did it is the person (`you`) or Clew on its own (`clew`); a row anyone else wrote is
 * left out, so no other person is ever named. No text of a model turn, no source content: what the person reads beside
 * it (the receipt, the action's label) comes from the item they may already see.
 */
export const ItemEventKindSchema = Type.Union([
  /** The item came: from a source, from an answer, as a new try after rejected rows, or started by the person. */
  Type.Literal('created'),
  /** The source changed the item's rows, title or day. */
  Type.Literal('updated'),
  Type.Literal('snoozed'),
  Type.Literal('woken'),
  Type.Literal('reminder-set'),
  Type.Literal('reminder-cancelled'),
  Type.Literal('reminded'),
  /** A reminder the person set could not be kept, because their access changed. */
  Type.Literal('reminder-stopped'),
  Type.Literal('dismissed'),
  Type.Literal('reopened'),
  /** The person said the next step is taken, so the item waits on someone else (D139), and took that back. */
  Type.Literal('handed-on'),
  Type.Literal('handed-back'),
  /** The person decided one of the item's writes; the durable ledger carries it to the source (D45). */
  Type.Literal('decided'),
  /** The person asked to undo the decision. */
  Type.Literal('undo-decided'),
  /** The source answered a decision or its undo: `outcome` says how. */
  Type.Literal('answered'),
  /** The time to undo ran out; the receipt stands. */
  Type.Literal('undo-closed'),
  /** The source no longer lists the item as open. */
  Type.Literal('resolved'),
]);
export type ItemEventKind = Static<typeof ItemEventKindSchema>;
export const ItemEventSchema = object(
  {
    at: instant,
    by: Type.Union([Type.Literal('you'), Type.Literal('clew')]),
    kind: ItemEventKindSchema,
    /** `snoozed` and `reminder-set`: when the item comes back. */
    until: Type.Optional(instant),
    /** `handed-on` and `handed-back`: whom the item waits on, or waited on, in the source's words ("din chef"). */
    to: Type.Optional(Type.String({ maxLength: 80 })),
    /** `woken`: the time came, or the source changed the item. */
    reason: Type.Optional(Type.Union([Type.Literal('time'), Type.Literal('changed')])),
    /** `decided`: the label of the action decided on, as the item names it now; absent when the item no longer has it. */
    action: Type.Optional(Type.String({ maxLength: 200 })),
    /** `answered`: what the source answered. */
    outcome: Type.Optional(
      Type.Union([Type.Literal('succeeded'), Type.Literal('partial'), Type.Literal('failed'), Type.Literal('unknown')]),
    ),
    /** `decided`, `undo-decided` and `answered`: the decision in the ledger, so an answer is matched to its receipt. */
    execution: Type.Optional(id),
  },
  "One thing that happened to a work item (D112 item 4): who, what and when, from the item's audit rows.",
);
export type ItemEvent = Static<typeof ItemEventSchema>;
export const ItemEventsSchema = object({ events: Type.Array(ItemEventSchema) });
export type ItemEvents = Static<typeof ItemEventsSchema>;

/**
 * Attention level of an open card (design canvas "Clew uppmärksamhet", 2026-11-04). Colour on the page follows this
 * level, never the category: `urgent` within three days, `soon` within thirty, `later` beyond that, `notice` without a deadline.
 */
export const AttentionLevelSchema = Type.Union([
  Type.Literal('now'),
  Type.Literal('urgent'),
  Type.Literal('soon'),
  Type.Literal('later'),
  Type.Literal('notice'),
]);
export type AttentionLevel = Static<typeof AttentionLevelSchema>;
/** `now` is a card the person asked to be reminded about today: it sorts above every deadline. */
export const attentionLevels: readonly AttentionLevel[] = ['now', 'urgent', 'soon', 'later', 'notice'];
/** The calendar date in Stockholm of an instant, as an ISO date. */
export const stockholmDate = (instant: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm' }).format(new Date(instant));
/** Whole days from `today` to `date`, both ISO dates; negative when the date has passed. */
export function daysUntil(date: string, today: string): number {
  const utc = (d: string) => Date.UTC(Number(d.slice(0, 4)), Number(d.slice(5, 7)) - 1, Number(d.slice(8, 10)));
  return Math.round((utc(date) - utc(today)) / 86_400_000);
}
export function attentionLevel(
  thread: { deadline: string | null; remindedAt?: string | null },
  today: string,
): AttentionLevel {
  if (thread.remindedAt && stockholmDate(thread.remindedAt) === today) return 'now';
  if (!thread.deadline) return 'notice';
  const days = daysUntil(thread.deadline.slice(0, 10), today);
  return days <= 3 ? 'urgent' : days <= 30 ? 'soon' : 'later';
}
/** The highest level in a list, or null when the list is empty. */
export const worstLevel = (levels: AttentionLevel[]): AttentionLevel | null =>
  levels.length ? attentionLevels[Math.min(...levels.map(l => attentionLevels.indexOf(l)))]! : null;

/** The stream's groups (D28): `nu` is due today, overdue or reminded today; `senare` has a deadline ahead; `notice` has none. */
export const StreamGroupSchema = Type.Union([Type.Literal('nu'), Type.Literal('senare'), Type.Literal('notice')]);
export type StreamGroup = Static<typeof StreamGroupSchema>;
export function streamGroup(
  thread: { deadline: string | null; remindedAt?: string | null },
  today: string,
): StreamGroup {
  if (thread.remindedAt && stockholmDate(thread.remindedAt) === today) return 'nu';
  if (!thread.deadline) return 'notice';
  return daysUntil(thread.deadline.slice(0, 10), today) <= 0 ? 'nu' : 'senare';
}
/**
 * The kinds the page feeds (D34): a requirement (a ladder, a day where one exists, the next step as the primary button),
 * a proposal from the assistant (a soft button, "nej tack" is an answer) and an event (one sentence, no button, gone when
 * read). A figure is Läget and never a thread. Derived from the thread, never stored: proposals or a proposing primary
 * action make a proposal, a deadline or a primary action makes a requirement, the rest is for information.
 */
export const CardKindSchema = Type.Union([Type.Literal('krav'), Type.Literal('forslag'), Type.Literal('handelse')]);
export type CardKind = Static<typeof CardKindSchema>;
export function cardKind(thread: {
  deadline: string | null;
  proposals: readonly unknown[];
  actions: readonly { kind: 'read' | 'propose' | 'execute'; role: 'primary' | 'secondary' | 'overflow' }[];
}): CardKind {
  if (thread.proposals.length > 0) return 'forslag';
  const primary = thread.actions.find(a => a.role === 'primary');
  if (primary?.kind === 'propose' && !thread.deadline) return 'forslag';
  if (thread.deadline || primary) return 'krav';
  return 'handelse';
}
/** A snoozed card is one whose `snoozedUntil` is still ahead of `now`; a passed time counts as awake until the sweep clears it. */
export const isSnoozed = (thread: { snoozedUntil: string | null }, now: string) =>
  !!thread.snoozedUntil && Date.parse(thread.snoozedUntil) > Date.parse(now);
const swedish = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'UTC', ...options });
/** The day word a Senare row carries in place of a colour (D28): "i morgon", the weekday within six days, else the date. */
export function dayWord(date: string, today: string): string {
  const days = daysUntil(date, today);
  if (days <= 0) return 'i dag';
  if (days === 1) return 'i morgon';
  const noon = new Date(date + 'T12:00:00Z');
  return (
    days < 7 ? swedish({ weekday: 'short' }).format(noon) : swedish({ day: 'numeric', month: 'short' }).format(noon)
  )
    .replace(/\.$/, '')
    .replace('.', '');
}
/** Stockholm wall-clock time of an instant, HH:MM. */
export const stockholmClock = (instant: string) =>
  new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', hour: '2-digit', minute: '2-digit' }).format(
    new Date(instant),
  );
/** The instant of a Stockholm wall-clock time (HH:MM) on an ISO date, from Intl alone so the contracts stay dependency-free. */
export function stockholmInstant(date: string, time: string): string {
  const [hour = 0, minute = 0] = time.split(':').map(Number);
  const guess = Date.UTC(
    Number(date.slice(0, 4)),
    Number(date.slice(5, 7)) - 1,
    Number(date.slice(8, 10)),
    hour,
    minute,
  );
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', {
      timeZone: 'Europe/Stockholm',
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
    })
      .formatToParts(new Date(guess))
      .map(p => [p.type, p.value]),
  );
  const asUtc = Date.UTC(
    Number(parts.year),
    Number(parts.month) - 1,
    Number(parts.day),
    Number(parts.hour),
    Number(parts.minute),
  );
  return new Date(guess - (asUtc - guess)).toISOString();
}
/** An ISO date moved by whole days. */
export const shiftDate = (date: string, days: number) =>
  new Date(Date.UTC(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, Number(date.slice(8, 10)) + days))
    .toISOString()
    .slice(0, 10);
/** The next occurrence of a Stockholm wall-clock time strictly after `now`: today if still ahead, else tomorrow. */
export function nextStockholmTime(now: string, time: string): string {
  const today = stockholmDate(now);
  const candidate = stockholmInstant(today, time);
  return Date.parse(candidate) > Date.parse(now) ? candidate : stockholmInstant(shiftDate(today, 1), time);
}
/** "mån 10 nov 06:00" for an instant, in Stockholm. */
export const stockholmDayClock = (instant: string) =>
  `${new Intl.DateTimeFormat('sv-SE', { timeZone: 'Europe/Stockholm', weekday: 'short', day: 'numeric', month: 'short' }).format(new Date(instant)).replace(/\./g, '')} ${stockholmClock(instant)}`;
/** When a snoozed card comes back, in the person's words: "i morgon 06:00", "kl 13:00" today, "fre 09:00" this week, else the date. */
export function snoozeWhen(until: string, now: string): string {
  const today = stockholmDate(now),
    date = stockholmDate(until),
    word = dayWord(date, today);
  return word === 'i dag' ? `kl ${stockholmClock(until)}` : `${word} ${stockholmClock(until)}`;
}

/** A snooze or reminder preset (D29): its name, the instant it lands on and the detail shown beside the name. */
export const SnoozePresetSchema = object({
  id: Type.String(),
  label: Type.String(),
  at: instant,
  detail: Type.String(),
});
export type SnoozePreset = Static<typeof SnoozePresetSchema>;
/** "Inte nu" and "Påminn mig" take a preset, free text in Swedish, or an instant; nothing means the next review. */
export const SnoozeInput = Type.Partial(
  object({
    preset: Type.String({ minLength: 1, maxLength: 40 }),
    text: Type.String({ minLength: 1, maxLength: 80 }),
    until: instant,
  }),
  closed,
);
export type SnoozeInput = Static<typeof SnoozeInput>;
export const MAX_SNOOZE_DAYS = 30;
const stockholmWeekday = (date: string) => new Date(date + 'T12:00:00Z').getUTCDay();
/** The next Monday after today, as an ISO date. */
const nextMonday = (today: string) => shiftDate(today, (8 - stockholmWeekday(today)) % 7 || 7);
/**
 * The presets with their resolved times (D29): an hour, after lunch, the next review, next week, and when the person is
 * back from their next meeting today. Pure: the clock and today's meetings come in.
 */
export function snoozePresets(now: string, events: Array<{ title: string; end: string }> = []): SnoozePreset[] {
  const today = stockholmDate(now);
  const hour = new Date(Date.parse(now) + 3600_000).toISOString();
  const lunch = nextStockholmTime(now, '13:00');
  const tomorrow = stockholmInstant(shiftDate(today, 1), dayRhythm.review);
  const monday = stockholmInstant(nextMonday(today), dayRhythm.review);
  const meeting = events
    .filter(e => Date.parse(e.end) > Date.parse(now) && stockholmDate(e.end) === today)
    .sort((a, b) => a.end.localeCompare(b.end))[0];
  return [
    { id: 'hour', label: 'Om en timme', at: hour, detail: stockholmClock(hour) },
    {
      id: 'lunch',
      label: 'Efter lunch',
      at: lunch,
      detail: stockholmDate(lunch) === today ? stockholmClock(lunch) : `i morgon ${stockholmClock(lunch)}`,
    },
    { id: 'tomorrow', label: 'I morgon', at: tomorrow, detail: `${dayRhythm.review} · i genomgången` },
    { id: 'week', label: 'Nästa vecka', at: monday, detail: stockholmDayClock(monday) },
    ...(meeting
      ? [
          {
            id: 'meeting',
            label: `När jag är tillbaka från ${meeting.title}`,
            at: meeting.end,
            detail: `${stockholmClock(meeting.end)} · från kalendern`,
          },
        ]
      : []),
  ];
}
const numberWords: Record<string, number> = {
  en: 1,
  ett: 1,
  två: 2,
  tre: 3,
  fyra: 4,
  fem: 5,
  sex: 6,
  sju: 7,
  åtta: 8,
  nio: 9,
  tio: 10,
  femton: 15,
  tjugo: 20,
  trettio: 30,
};
const weekdayNames = ['söndag', 'måndag', 'tisdag', 'onsdag', 'torsdag', 'fredag', 'lördag'];
const clockOf = (hour: string | undefined, minute: string | undefined, fallback: string) =>
  hour ? `${hour.padStart(2, '0')}:${(minute ?? '00').padStart(2, '0')}` : fallback;
/**
 * A bounded Swedish time grammar (D29): "om 20 min", "om en timme", "efter lunch", "i morgon", "i morgon kl 9",
 * "fredag kl 9", "på måndag", "nästa vecka", "kl 14", "14:30". Anything else is null; nothing is guessed.
 */
export function parseSwedishTime(text: string, now: string): string | null {
  const q = text.trim().toLowerCase().replace(/\s+/g, ' ');
  const today = stockholmDate(now);
  const ahead = (date: string, time: string) => {
    const at = stockholmInstant(date, time);
    return Date.parse(at) > Date.parse(now) ? at : null;
  };
  let m: RegExpMatchArray | null;
  if ((m = q.match(/^om (\d+|[a-zåäö]+) ?(min|minut|minuter|tim|timme|timmar|h|dag|dagar|vecka|veckor)$/))) {
    const n = /^\d+$/.test(m[1]!) ? Number(m[1]) : numberWords[m[1]!];
    if (!n) return null;
    const unit = m[2]!.startsWith('min')
      ? 60_000
      : m[2]!.startsWith('tim') || m[2] === 'h'
        ? 3600_000
        : m[2]!.startsWith('dag')
          ? 86_400_000
          : 7 * 86_400_000;
    return new Date(Date.parse(now) + n * unit).toISOString();
  }
  if (q === 'efter lunch') return nextStockholmTime(now, '13:00');
  if (q === 'i kväll' || q === 'ikväll') return ahead(today, dayRhythm.quiet);
  if (q === 'nästa vecka') return stockholmInstant(nextMonday(today), dayRhythm.review);
  if ((m = q.match(/^(?:i ?morgon|imorgon)(?: kl\.? ?(\d{1,2})(?:[:.](\d{2}))?)?$/)))
    return stockholmInstant(shiftDate(today, 1), clockOf(m[1], m[2], dayRhythm.review));
  if (
    (m = q.match(/^(?:på )?(måndag|tisdag|onsdag|torsdag|fredag|lördag|söndag)(?: kl\.? ?(\d{1,2})(?:[:.](\d{2}))?)?$/))
  ) {
    const target = weekdayNames.indexOf(m[1]!),
      days = (target - stockholmWeekday(today) + 7) % 7;
    const time = clockOf(m[2], m[3], dayRhythm.review);
    return days === 0
      ? (ahead(today, time) ?? stockholmInstant(shiftDate(today, 7), time))
      : stockholmInstant(shiftDate(today, days), time);
  }
  if ((m = q.match(/^(?:kl\.? ?)?(\d{1,2})(?:[:.](\d{2}))?$/))) {
    const hour = Number(m[1]),
      minute = Number(m[2] ?? '0');
    if (hour > 23 || minute > 59) return null;
    return nextStockholmTime(now, clockOf(m[1], m[2], '00:00'));
  }
  return null;
}

/**
 * Who an administrator lets a connector reach (D23). `all` is every signed-in person; `selected` matches a person whose
 * role is in `roles`, or whose unit is in `units`, or who belongs to a group in `groups` (groups arrive with SCIM and
 * match nothing until then). Any-of across the three lists.
 */
export const RoleSchema = Type.Union([Type.Literal('manager'), Type.Literal('employee')]);
export type Role = Static<typeof RoleSchema>;
/**
 * The grant capabilities Clew enforces (D85), a closed list kept in `scim-group-key.ts` beside the group keys, which the
 * example provisioner and its check read without loading TypeBox. Named one by one, as the theme file's exports are.
 */
export { CAPABILITIES, isCapability, type Capability } from './scim-group-key';
import { CAPABILITIES, type Capability } from './scim-group-key';
export const CapabilitySchema = literals(CAPABILITIES);
/**
 * D108 item 5: a position as a source sends it, a code and a label and nothing else. It arrives as membership of a SCIM
 * group whose `externalId` is `position:<code>`, the group's name being the label, and it is tied to the person, not to
 * a placement on a unit. The code is whatever the installation's source has: Clew builds in no classification.
 */
export interface Position {
  code: string;
  label: string;
}
/** Administration › Användare (D62, D68, D85): a provisioned person as the page lists them. No token, no subject. */
export interface UserAdminRow extends PersonIdentity {
  userName: string | null;
  externalId: string | null;
  email: string | null;
  /** D110, D114: what the person is called at work: the titles of their employments, or the core title; null without one. */
  title: string | null;
  /** D108 item 5: the positions the person's `position:` memberships give, by code; empty when the source sends none. */
  positions: Position[];
  enabled: boolean;
  /** An identity binding exists, so the person has signed in (or was bound by the development seed). */
  bound: boolean;
  assignments: Array<{ unitId: string; unitLabel: string; role: Role }>;
  /** The assignment the person acts as, from the grant projection; null when the person has no unit. */
  active: { unitId: string; unitLabel: string; role: Role } | null;
  capabilities: string[];
  /** D121: the relations to people the person holds by grant, from the grant projection; empty when none. */
  relationGrants: RelationGrant[];
}
/** Personal (D94, D147): someone who reports to the signed-in manager, as the page lists them. No token, no subject. */
export interface StaffPerson extends PersonIdentity {
  userName: string | null;
  email: string | null;
  /** The person's role on the unit they are listed under, not their active one: `manager` where they lead it. */
  role: Role;
  enabled: boolean;
  /**
   * For Personal (D147): the other units this person leads, by label in Swedish order; absent for someone who leads
   * none. For the `reports` of Administration › Organisation, who are placed on other units: the units they lead, or
   * where they lead none the units of the employments that name one of the unit's leaders.
   */
  below?: Array<{ unitId: string; unitLabel: string; role: Role }>;
}
export interface StaffUnit {
  unitId: string;
  unitLabel: string;
  /**
   * The manager's reports under this unit (D147), by name in Swedish order: the people with a current employment on it
   * that names the reader as manager, never the reader. Empty for a unit the reader leads where nobody reports to them.
   */
  people: StaffPerson[];
}
/**
 * The units of the manager's reports and the units the manager leads, by label in Swedish order; the server refuses
 * someone who leads no unit and whom nobody reports to.
 */
export interface StaffOverview {
  units: StaffUnit[];
}
/**
 * Administration › Organisation (D99): one node of the organisation tree as the provisioner pushed it. Deactivated
 * people are counted nowhere here.
 */
export interface OrganisationUnitSummary {
  unitId: string;
  unitLabel: string;
  /** The unit above, null on a root. */
  parentId: string | null;
  /**
   * The people who lead the unit, by name in Swedish order. `home` is set for someone who leads the unit without
   * belonging to it (D149): the unit they act as, which is where they are employed, so that a person on the cards of
   * two units is not read as employed on both.
   */
  managers: Array<PersonIdentity & { title?: string; home?: { unitId: string; unitLabel: string } }>;
  /** How many people belong to the unit itself. Whoever leads it is among them only if they belong to it too (D149). */
  placed: number;
  /** How many people belong to the unit or to a unit below it, each person once. */
  branch: number;
}
export interface OrganisationUnit extends OrganisationUnitSummary {
  /** Whether anybody leads the unit (D147): its own managers, or nobody. The tree passes no line on. */
  line: 'own' | 'none';
  /**
   * D147: how many active people who belong to the unit or lead it report to nobody, because their employments name no
   * manager, name only people who are deactivated, or name only people who report to them in turn. Without those at
   * the top of a reporting line (`top`), who are no gap in the directory.
   */
  unmanaged: number;
  /**
   * How many active people of the unit are at the top of a reporting line: no employment of theirs names a manager,
   * and somebody reports to them. A company's head is one. Each is counted on the units they belong to, and on the
   * units they lead only when they belong to none, so a head who leads several units is not read as several heads.
   */
  top: number;
  /** False when people are assigned to the unit but no `unit:` group names it, so it has no name and no place. */
  pushed: boolean;
}
export interface OrganisationOverview {
  /** Every unit, by label in Swedish order; the tree is `parentId`. */
  units: OrganisationUnit[];
  /** People who are provisioned and active but belong to no unit and lead none, so they can do nothing (D68). */
  unplaced: number;
  /**
   * D147: how many active people who belong to a unit or lead one report to nobody, each person once, without those
   * at the top of a reporting line.
   */
  unmanaged: number;
}
/**
 * Distinct links from the unit of an employment to the home unit of the manager it names (D147, D149), for each unit
 * active people are placed on. A manager placed on the employment's own unit gives no link, wherever their home unit
 * is. A unit's card shows who leads it from the overview, not the people placed there.
 */
export interface OrganisationReporting {
  units: Array<{
    unitId: string;
    managerUnitIds: string[];
  }>;
}
export interface OrganisationDirectoryPerson extends PersonIdentity {
  role: Role;
  opens: boolean;
  title?: string;
  elsewhere?: true;
  /**
   * The people the person reports to (D147), by name in Swedish order, as the person's own page tells every reader
   * of the organisation (D155): the active people their current employments name as manager, without anyone who names
   * the person back. Why somebody reports to nobody is the administrator's to read (`OrganisationPerson.gap`).
   */
  managers: Array<{ id: string; name: string }>;
  /** Set when no employment of the person names a manager and an active person reports to them (D158). */
  top?: true;
}
export interface OrganisationDirectoryUnit {
  unitId: string;
  unitLabel: string;
  people: OrganisationDirectoryPerson[];
}
/**
 * Why a person reports to nobody (D147): no employment of theirs names a manager (`none`), every manager named is
 * deactivated (`inactive`), or everyone named reports to the person in turn, so neither is the other's report (`round`).
 */
export type ManagerGap = 'none' | 'inactive' | 'round';
/** A person on a unit as Administration › Organisation lists them: with whom they report to, or why to nobody. */
export interface OrganisationPerson extends StaffPerson {
  /** The display title from the directory, when provided. */
  title?: string;
  /**
   * The people the person reports to, by name in Swedish order: the active people their current employments name as
   * manager, without anyone who names the person back.
   */
  managers: Array<{ id: string; name: string }>;
  /**
   * The active people the person names as manager who name the person back, by name in Swedish order: neither of two
   * such people is the other's manager. Absent when there is none.
   */
  circle?: Array<{ id: string; name: string }>;
  /** Set when the person reports to nobody; absent for a deactivated person, who reports to nobody anyway. */
  gap?: ManagerGap;
  /**
   * Set with `gap: 'none'` when an active person reports to this one: they are at the top of a reporting line, as a
   * company's head is, and that is said in place of the warning that a manager is missing.
   */
  top?: true;
  /**
   * D149: set when the person leads the unit and does not belong to it, being employed on another. They are
   * listed as its manager and counted where they belong.
   */
  elsewhere?: true;
}
/** The people assigned to one unit, by name in Swedish order, as the tree shows them beside a selected unit. */
export interface OrganisationUnitPeople {
  unitId: string;
  unitLabel: string;
  people: OrganisationPerson[];
  /**
   * Who reports to the people who lead the unit without being placed on it (D147), by name in Swedish order: the
   * people elsewhere whose employments name one of them as manager, each with `below`, the units they lead, or where
   * they lead none the units of those employments. Empty for a unit nobody leads.
   */
  reports: StaffPerson[];
}
/** D85: one group gives one capability. `groupLabel` is the group's name while the group is provisioned, null when only this row remains. */
export interface GroupCapability {
  groupExternalId: string;
  groupLabel: string | null;
  capability: Capability;
}
/**
 * D121: one group gives its members one relation to people by grant (`RELATION_GRANTS`), as a group gives a capability
 * (D85) and kept apart from it (D118). `groupLabel` as in `GroupCapability`.
 */
export interface GroupRelation {
  groupExternalId: string;
  groupLabel: string | null;
  relation: RelationGrant;
}
export interface UsersAdminOverview {
  /** Each row is named by its own group, whichever groups `groups` holds. */
  groupCapabilities: GroupCapability[];
  /** D121: the groups that give a relation to people by grant, `registrar` ("Kompetenssökning"). */
  groupRelations: GroupRelation[];
  /** The provisioned groups with an external id, as the editor offers them. */
  /**
   * The organisation's groups with an external id, by name in Swedish order, at most the first 10 000: what the group
   * picker offers before anything is typed and finds at once. It asks the server for the others
   * (`POST /api/admin/users/groups/search`), so every group can be chosen however many the catalogue pushes.
   */
  groups: Array<{ id: string; label: string }>;
  capabilities: Capability[];
  /** D121: the relations a group may give, as the editor offers them beside the capabilities. */
  relationGrants: RelationGrant[];
  /**
   * The organisation's units as the people list offers them to narrow by (D100): the nodes of the tree (D99), by label
   * in Swedish order. `parentLabel` tells two units with one name apart; null on a root.
   */
  units: Array<{ id: string; label: string; parentLabel: string | null }>;
  /**
   * The clients that push people into this organisation (D68) and when each was last heard from. `silent` is the
   * server's reading of that time: never seen, or not for two days, where a reconciliation is due daily (D109).
   */
  provisioners: ProvisionerAdminRow[];
}
/**
 * D107: one client that pushes people into the organisation, as Administration › Användare lists it. `id` is what the
 * audit names it by. `previousValidUntil` is set while the key that was replaced last still answers. Never the key.
 */
export interface ProvisionerAdminRow {
  id: string;
  label: string;
  lastSeenAt: string | null;
  silent: boolean;
  previousValidUntil: string | null;
}
/** D107: the name a provisioner is issued under, as `scripts/provisioner-token.ts` takes it. */
export const PROVISIONER_ID_PATTERN = '^[a-z0-9][a-z0-9-]{1,63}$';
export const PROVISIONER_LABEL_MAX = 120;
/**
 * D107: what a provisioner's label may hold: one line of text, without a control character (Unicode's Cc: U+0000 to
 * U+001F and U+007F to U+009F). A NUL in particular cannot be stored, so a label with one is refused before it reaches
 * the store.
 */
export const PROVISIONER_LABEL_PATTERN = '^[^\\u0000-\\u001f\\u007f-\\u009f]*$';
/** D107: how long the key that is replaced may still answer, in hours; 0 ends it at once. */
export const PROVISIONER_GRACE_HOURS = [24, 168, 0] as const;
export const ProvisionerIssueInput = Type.Object(
  {
    id: Type.String({ pattern: PROVISIONER_ID_PATTERN }),
    label: Type.String({ minLength: 1, maxLength: PROVISIONER_LABEL_MAX, pattern: PROVISIONER_LABEL_PATTERN }),
  },
  { additionalProperties: false },
);
export type ProvisionerIssueInputType = Static<typeof ProvisionerIssueInput>;
export const ProvisionerRotateInput = Type.Object(
  { graceHours: literals(PROVISIONER_GRACE_HOURS) },
  { additionalProperties: false },
);
export type ProvisionerRotateInputType = Static<typeof ProvisionerRotateInput>;
/**
 * D107: the answer to issuing or rotating a provisioner's key. `token` is the key itself, in this answer and nowhere
 * else: Clew keeps its digest and cannot show it again.
 */
export interface ProvisionerKeyIssued {
  /** The provisioner the key is for; its row is in `overview`. */
  id: string;
  token: string;
  /** Where the provisioner sends the key: the address the SCIM server answers at, as the server knows it. */
  address: string;
  overview: UsersAdminOverview;
  /**
   * Only on a rotation that ended a key early: until when the key replaced before this one would still have answered.
   * Clew keeps one replaced key (D107 item 5), so a rotation inside a grace period ends the key replaced earlier at
   * once, whatever period is chosen.
   */
  endedEarlier?: string;
}
/**
 * D100: what a person's row says about their access, as the people list narrows by it. `disabled` is a deactivated
 * person; of the others, `no-access` has no unit and so no grant (D68), and the two remaining say whether an identity
 * binding exists. The words are addresses (D43), so English.
 */
export const USER_STATUSES = ['signed-in', 'not-signed-in', 'no-access', 'disabled'] as const;
export type UserStatus = (typeof USER_STATUSES)[number];
/** D100: how many people a page of the list may hold; the first is the default. */
export const USERS_PAGE_SIZES = [25, 50, 100] as const;
/**
 * The most characters a key pushed over SCIM may hold (D68): a user's or a group's `externalId`, and so a unit id, which
 * is what follows `unit:` in its group's key. It is the SCIM server's limit for every text attribute it stores. The
 * administration fields that name such a key take it, so that an administrator can name every key SCIM stored: an
 * audience's units and groups, a group-capability row, the people list's unit and a preview's unit (A6). An entity's
 * key is shorter (`ENTITY_KEY_MAX`, D97): a unit whose id is longer than that is stored and may be named in those
 * fields, but is never offered as an entity.
 */
export const PROVISIONED_KEY_LENGTH = 512;
/**
 * D100: the most a question about the people may hold. The page holds what it sends to the same limits, so that
 * nothing a person types or an address names is refused as a malformed request.
 */
export const USERS_QUERY_LIMITS = {
  text: 200,
  unitId: PROVISIONED_KEY_LENGTH,
  personId: PROVISIONED_KEY_LENGTH,
  page: 1_000_000,
} as const;
/**
 * D100: one page of Administration › Användare, asked for in a request body so that a searched name is never part of
 * an address. Every part narrows the list further. `text` is words matched without regard to case against the name,
 * the title, the user name, the e-mail and the titles of the person's employments (D110, D114), each word in one of
 * them. `unitId` is a unit with everything below it in the tree. `role` is a role on some unit, and with `unitId` on
 * one of those units. `personId` is one person by id: the person page asks for that person's row this way, to show an
 * administrator whether they have signed in.
 */
export const UsersAdminQuery = Type.Object(
  {
    text: Type.Optional(Type.String({ maxLength: USERS_QUERY_LIMITS.text })),
    unitId: Type.Optional(Type.String({ minLength: 1, maxLength: USERS_QUERY_LIMITS.unitId })),
    personId: Type.Optional(Type.String({ minLength: 1, maxLength: USERS_QUERY_LIMITS.personId })),
    role: Type.Optional(RoleSchema),
    status: Type.Optional(literals(USER_STATUSES)),
    capability: Type.Optional(CapabilitySchema),
    page: Type.Optional(Type.Integer({ minimum: 1, maximum: USERS_QUERY_LIMITS.page })),
    pageSize: Type.Optional(literals(USERS_PAGE_SIZES)),
  },
  { additionalProperties: false },
);
export type UsersAdminQueryType = Static<typeof UsersAdminQuery>;
/** D100: one page of the people list, by name in Swedish order. */
export interface UsersAdminPage {
  rows: UserAdminRow[];
  /** How many people the query matches, across every page. */
  total: number;
  /** How many people the organisation has, whatever the query. */
  all: number;
  /** The page that was read, 1-based: the one asked for, or the last one when the list has become shorter than that. */
  page: number;
  pageSize: number;
}
/** A unit id or a group's key as an administrator names one: any key SCIM stored (A6). */
const provisionedKey = Type.String({ minLength: 1, maxLength: PROVISIONED_KEY_LENGTH });
export const GroupCapabilityInput = Type.Object(
  { groupExternalId: provisionedKey, capability: CapabilitySchema },
  { additionalProperties: false },
);
export type GroupCapabilityInputType = Static<typeof GroupCapabilityInput>;
/** D121: a group gives, or stops giving, a relation to people by grant. */
export const GroupRelationInput = Type.Object(
  { groupExternalId: Type.String({ minLength: 1, maxLength: 512 }), relation: RelationGrantSchema },
  { additionalProperties: false },
);
export type GroupRelationInputType = Static<typeof GroupRelationInput>;
/** How many groups one search of the group picker on Administration › Användare answers with. */
export const GROUP_SEARCH_LIMIT = 10;
/**
 * The group picker on Administration › Användare asks the server for the organisation's groups whose name or external
 * id holds every word of `text`, without regard to case; in a body, as the people list asks (D100), and no longer than
 * the people list's search text.
 */
export const GroupSearchInput = Type.Object(
  { text: Type.String({ maxLength: USERS_QUERY_LIMITS.text }) },
  { additionalProperties: false },
);
export type GroupSearchInputType = Static<typeof GroupSearchInput>;
/** The answer to a search of the group picker: at most `GROUP_SEARCH_LIMIT` groups, by name in Swedish order. */
export interface GroupSearchResult {
  groups: UsersAdminOverview['groups'];
}
export const ConnectorAudienceSchema = Type.Union([
  object({ mode: Type.Literal('all') }),
  object({
    mode: Type.Literal('selected'),
    roles: Type.Optional(Type.Array(RoleSchema, { uniqueItems: true, maxItems: 2 })),
    units: Type.Optional(Type.Array(provisionedKey, { uniqueItems: true, maxItems: 200 })),
    groups: Type.Optional(Type.Array(provisionedKey, { uniqueItems: true, maxItems: 200 })),
  }),
]);
export type ConnectorAudience = Static<typeof ConnectorAudienceSchema>;
export const ConnectorStateSchema = Type.Union([
  Type.Literal('draft'),
  Type.Literal('enabled'),
  Type.Literal('disabled'),
]);
export type ConnectorState = Static<typeof ConnectorStateSchema>;
export const ConnectorHealthSchema = object({
  status: Type.Union([
    Type.Literal('ok'),
    Type.Literal('unreachable'),
    Type.Literal('manifest-invalid'),
    Type.Literal('secret-rejected'),
    // D167: a required setting has no value, or the connector refused the values it was handed.
    Type.Literal('settings-missing'),
    Type.Literal('settings-refused'),
    Type.Literal('untested'),
  ]),
  at: Type.String(),
  detail: Type.Optional(Type.String()),
});
export type ConnectorHealth = Static<typeof ConnectorHealthSchema>;
/** An administrator's per-capability switch. Narrowing only: `false` is the only value, so nothing can be switched on past the manifest. */
export const CapabilitySwitchSchema = object({
  enabled: Type.Optional(Type.Literal(false)),
  model: Type.Optional(Type.Literal(false)),
});
/** D180. The types of delegation that an administrator can offer per action. */
export const MANDATE_KINDS = ['once', 'conversation', 'period', 'ongoing'] as const;
export type MandateKind = (typeof MANDATE_KINDS)[number];
const mandateKinds = Type.Array(literals(MANDATE_KINDS), {
  minItems: 1,
  maxItems: MANDATE_KINDS.length,
  uniqueItems: true,
});
const mandateRevision = Type.String({ minLength: 1, maxLength: 100 });
/**
 * What is stored per capability: the two narrowing switches, and `menu: true` when the administrator put the capability's
 * view in the menu (D40). The menu is a place, not access, so it is the one value that is switched on, and only for a
 * view that can be a tool. `row: true` moves a view that is in the menu to the row under the header, among Clew's own
 * pages (D152); it is stored only beside `menu: true`. A read about an entity has two more places an administrator
 * chooses (D97): `lens: true` offers it under Visa on the entity's list, and `column` names the one field of its view
 * shown on "Alla".
 */
export const CapabilityOverrideSchema = object({
  enabled: Type.Optional(Type.Literal(false)),
  model: Type.Optional(Type.Literal(false)),
  menu: Type.Optional(Type.Literal(true)),
  row: Type.Optional(Type.Literal(true)),
  lens: Type.Optional(Type.Literal(true)),
  column: Type.Optional({ ...viewKey, description: 'The key of the field of the view shown as a column on "Alla".' }),
  /**
   * On the listing read of the assistants profile only (D177 item 9): the administrator lets Clew's assistant consult
   * this connection's assistants without the person being asked first. Switched on, never a default.
   */
  consult: Type.Optional(Type.Literal(true)),
  /**
   * On a read that answers rows: an administrator has let its answer be handed to the workbench as a table when it is
   * too long to hand a model (D176 item 5, "Svar får räknas på"). Switched on for a connection's reads together,
   * never a default.
   */
  compute: Type.Optional(Type.Literal(true)),
  /** D180: administrative eligibility only. A personal mandate is also required. */
  alone: Type.Optional(Type.Literal(true)),
  mandateKinds: Type.Optional(mandateKinds),
  mandateRevision: Type.Optional(mandateRevision),
});
export type CapabilityOverride = Static<typeof CapabilityOverrideSchema>;
/** What is stored per area of a connector (D54): `figure: false` when the administrator switched its figure off on Hem. Narrowing only. */
export const AreaOverrideSchema = object({ figure: Type.Optional(Type.Literal(false)) });
export type AreaOverride = Static<typeof AreaOverrideSchema>;
const connectorId = Type.String({ pattern: '^[a-z][a-z0-9-]*$', minLength: 1, maxLength: 40 });
const connectorUrl = Type.String({ pattern: '^https?://[^\\s]+$', minLength: 8, maxLength: 500 });
const registrationId = Type.String({ pattern: '^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$' });
const connectorSecret = Type.String({ minLength: 16, maxLength: 500 });
const mandateAction = {
  connector: connectorId,
  capability: Type.String({ minLength: 1, maxLength: 80 }),
  registrationId,
  mandateRevision,
};
const mandateTime = Type.Integer({ minimum: 0, maximum: 8640000000000000 });
export interface MandateInput {
  connector: string;
  capability: string;
  registrationId: string;
  mandateRevision: string;
  kind: MandateKind;
  requestId?: string;
  /** The work item a one-off grant was given on (`once` only), kept so the person's list can name it; never sent back. */
  threadId?: string;
  conversationId?: string;
  from?: number;
  until?: number;
}
export type MandateView = Omit<MandateInput, 'threadId'> & {
  id: string;
  createdAt: string;
  reserved?: boolean;
  /**
   * A one-off grant's work item by its title, only while the person may read it now (the check its own page makes):
   * absent for an item gone or closed to them, and for a grant saved before the item was kept.
   */
  item?: { id: string; title: string };
};
export type MandateOffer = Pick<MandateInput, 'connector' | 'capability' | 'registrationId' | 'mandateRevision'> & {
  title: string;
  source: string;
  kinds: MandateKind[];
};
export const MandateInputSchema = Type.Union([
  object({
    ...mandateAction,
    kind: Type.Literal('once'),
    requestId: Type.String({ pattern: '^[a-f0-9]{64}$' }),
    threadId: Type.Optional(id),
  }),
  object({
    ...mandateAction,
    kind: Type.Literal('conversation'),
    conversationId: Type.String({ minLength: 1, maxLength: 120 }),
  }),
  object({ ...mandateAction, kind: Type.Literal('period'), from: mandateTime, until: mandateTime }),
  object({ ...mandateAction, kind: Type.Literal('ongoing') }),
]);
/** Administration inputs (D23). Validated again on the server; a secret never comes back out. */
export const AddConnectorInput = object({ id: connectorId, url: connectorUrl, secret: connectorSecret });
export type AddConnectorInput = Static<typeof AddConnectorInput>;
export const ConnectorPatchInput = object({
  /**
   * The connector's `version` as the page showed it (DE-M5): a change is made on what the administrator saw, so one
   * saved since, by another administrator or another tab, refuses it instead of being merged with it unseen.
   */
  version: Type.Integer({ minimum: 1 }),
  registrationId: Type.Optional(registrationId),
  state: Type.Optional(ConnectorStateSchema),
  audience: Type.Optional(ConnectorAudienceSchema),
  scanEnabled: Type.Optional(Type.Boolean()),
  toolsEnabled: Type.Optional(Type.Boolean()),
  /**
   * "Assistenter får rådfrågas utan att fråga först" (D177 item 9), for a connection with the assistants profile: true
   * lets Clew's assistant consult its assistants in the middle of a turn, false asks the person first again.
   */
  consultUnasked: Type.Optional(Type.Boolean()),
  /** Whether the connection's answers may be handed to the workbench to be computed on (D176 item 5). */
  computeOn: Type.Optional(Type.Boolean()),
  /** The shared header (D88): true makes this connector the one that gives it, taking it from the previous holder; false gives it up. */
  header: Type.Optional(Type.Boolean()),
  capabilities: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), CapabilitySwitchSchema)),
  url: Type.Optional(connectorUrl),
  /** Views in the menu (D40), by capability name: true puts the view under Verktyg, false takes it out. */
  menu: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Boolean())),
  /**
   * Views in the row under the header (D152), by capability name: true moves a view that is in the menu to the row,
   * false moves it back under Verktyg. At most `ROW_TOOLS_MAX` across the installation.
   */
  row: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Boolean())),
  /**
   * "Får utföras av assistenten" (D176 item 8), by capability name: true allows the administrator to
   * offer kinds of personal mandates for this action (D180). Only an `execute` that declares
   * its `undo`; any other name is refused.
   */
  alone: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Boolean())),
  mandateKinds: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), mandateKinds)),
  /** Lenses on an entity's list (D97), by capability name: true offers the read under Visa, false takes it out. */
  lens: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Boolean())),
  /** Columns on "Alla" (D97), by capability name: the key of the view field shown, null takes the column out. */
  column: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Union([viewKey, Type.Null()]))),
  /** Figures on Hem (D54), by area id: false switches the area's figure off for the connector's audience, true back on. */
  figures: Type.Optional(Type.Record(Type.String({ maxLength: 80 }), Type.Boolean())),
});
export type ConnectorPatchInput = Static<typeof ConnectorPatchInput>;
export const RotateSecretInput = object({ secret: connectorSecret });
export type RotateSecretInput = Static<typeof RotateSecretInput>;
/** The kinds of setting a connector may declare (D167), as the protocol lists them. */
export const CONNECTOR_SETTING_KINDS = ['text', 'url', 'secret'] as const;
export type ConnectorSettingKind = (typeof CONNECTOR_SETTING_KINDS)[number];
/** The most characters of one setting's value, as the protocol bounds it. */
export const CONNECTOR_SETTING_MAX = 4000;
/**
 * The values an administrator gives for a connector's settings (D167). A key left out is unchanged; `null` or an empty
 * string takes the value away. A secret is given only to replace it: it never comes back out.
 */
export const SaveConnectorSettingsInput = object({
  version: Type.Integer({ minimum: 1 }),
  values: Type.Record(
    Type.String({ pattern: '^[a-z][a-z0-9-]*(\\.[a-z][a-zA-Z0-9-]*)*$', maxLength: 60 }),
    Type.Union([Type.String({ maxLength: CONNECTOR_SETTING_MAX }), Type.Null()]),
    { maxProperties: 20 },
  ),
});
export type SaveConnectorSettingsInput = Static<typeof SaveConnectorSettingsInput>;
export const RefreshManifestInput = object({
  apply: Type.Optional(Type.Boolean()),
  /** With `apply`: the revision of the offer the administrator reviewed, so another offer is never applied in its place (D144). */
  offered: Type.Optional(Type.String({ pattern: '^[a-f0-9]{64}$', maxLength: 64 })),
  /** The add dialog may accept an offer only on the draft version it opened. */
  draft: Type.Optional(object({ registrationId, version: Type.Integer({ minimum: 1 }) })),
});
export type RefreshManifestInput = Static<typeof RefreshManifestInput>;
export const PreviewQuery = object({
  role: RoleSchema,
  unitId: Type.Optional(Type.String({ maxLength: PROVISIONED_KEY_LENGTH })),
});
export type PreviewQuery = Static<typeof PreviewQuery>;
export type CheckLevel = 'ok' | 'warn' | 'fail';
/** One line of a check's log: the conformance check's English lines for the CLI, a provider test's Swedish ones for the page. */
export interface CheckFinding {
  level: CheckLevel;
  text: string;
}
/** Where a row of the conformance check belongs on the page (D44). */
export type CheckGroup = 'connection' | 'capabilities' | 'surfaces';
/** One row of the conformance check as an administrator reads it (D44): Swedish, and never an answer from the service. */
export interface CheckItem {
  level: CheckLevel;
  group: CheckGroup;
  label: string;
  description?: string;
  capability?: string;
  /**
   * What the system or the network answered, in its own words (English, as a runtime's errors are): kept apart from
   * the Swedish description so the page shows it to an administrator as a technical cause, marked as English.
   */
  cause?: string;
}
export interface CheckReport {
  ok: boolean;
  items: CheckItem[];
}
/** What the administrator sees of a capability: the manifest's facts plus the effective switches. */
export interface ConnectorCapabilityView {
  name: string;
  kind: 'read' | 'propose' | 'execute';
  title: string;
  description: string;
  model: boolean;
  roles: Role[] | null;
  enabled: boolean;
  tool: boolean;
  /**
   * The row this capability's view would be in the menu (D40) and whether it is there; null when it cannot be a tool (not
   * a read with a view that opens without input). `row` says whether a view that is in the menu stands in the row under
   * the header (D152).
   */
  menu: { label: string; icon: MenuIcon; on: boolean; row: boolean } | null;
  /** The entity kind its rows concern (D97); absent when it declares no `about`. */
  about?: EntityKind;
  /** A read about an entity offered under Visa on the entity's list (D97 item 3) and whether it is; absent when it cannot be a lens. */
  lens?: { on: boolean };
  /**
   * A read about an entity as a column on "Alla" (D97 item 4): the fields of its view it may give and the one shown, null
   * for none; absent when it cannot give a column. At most `ENTITY_COLUMNS_MAX` are shown for one entity kind across the
   * installation, which the server enforces.
   */
  column?: { fields: Array<{ key: string; label: string }>; on: string | null };
  /**
   * An `execute` that declares its `undo` (D176 item 8): whether the administrator has let the assistant carry it out
   * alone, and for how many minutes the connector says it can be undone. Absent for every other capability, which
   * cannot be switched on.
   */
  alone?: { on: boolean; minutes: number; kinds?: MandateKind[] };
}
export interface ConnectorAreaView {
  id: string;
  title: string;
  roles: Role[];
  standing: string[];
  /** The connector declares a figure for the area. */
  figure: boolean;
  /** "Visa nyckeltalet" (D54): the figure is drawn on Hem; false when the administrator switched it off. */
  figureShown: boolean;
  /** The area's icon from the manifest (D41), drawn in its chip on the Områden tab (D71). */
  icon?: MenuIcon;
}
export interface ConnectorSummary {
  id: string;
  bundled: boolean;
  source: string;
  kind: 'core' | 'passthrough' | 'derived' | null;
  /** The system's place in the registration order, which gives its mark the hue (D71); null for Clew's own. */
  ordinal: number | null;
  url: string | null;
  state: ConnectorState;
  health: ConnectorHealth;
  audience: ConnectorAudience;
  scanEnabled: boolean;
  toolsEnabled: boolean;
  /**
   * Present only for a connection with the assistants profile (D177 item 9): whether Clew's assistant may consult its
   * assistants without the person being asked first.
   */
  consultUnasked?: boolean;
  /** Present for a connection that has reads answering rows: whether their answers may be computed on (D176 item 5). */
  computeOn?: boolean;
  /** The connector that gives Clew its shared header (D88): at most one row holds it. */
  header: boolean;
  /** Registered in the live registry right now (a remote draft with no manifest is not). */
  registered: boolean;
  counts: { capabilities: number; execute: number; tools: number };
  manifestAt: string | null;
  secretChangedAt: string | null;
  createdAt: string;
  updatedAt: string;
  /** Raised by every administration write: a change names the version it was made on (`ConnectorPatchInput.version`). */
  version: number;
}
export interface AuditEntryView {
  at: string;
  actor: string;
  action: string;
  details: Record<string, unknown>;
}
/** One setting the connector leaves for an administrator (D167), as the page shows it. A secret's value is never here. */
export interface ConnectorSettingView {
  key: string;
  kind: ConnectorSettingKind;
  label: string;
  description?: string;
  required: boolean;
  /** The value of a `text` or `url` setting, or null when it has none; always null for a secret. */
  value: string | null;
  /** Whether the setting has a value: the only thing said about a secret. */
  set: boolean;
  /** When the value was last given, or null when it has none. */
  changedAt: string | null;
}
/**
 * What came of saving a connector's settings (D167): the connector `applied` them, with what it could not check as
 * problems; it `refused` them, with why per setting in its own Swedish; a required one is still `missing`, so nothing was handed over; it `rejected` Clew's key;
 * or it did not answer (`unreachable`).
 */
export interface ConnectorSettingsOutcome {
  state: 'applied' | 'refused' | 'missing' | 'rejected' | 'unreachable';
  problems: Array<{ key?: string; message: string }>;
}
export interface ConnectorDetail extends ConnectorSummary {
  /** Stable for this registration even when its connector ID is later reused. */
  registrationId: string;
  protocol: number | null;
  scan: boolean;
  /** What the approved manifest lets the connector read back through Clew as the person (`uses`, D144). */
  uses: string[];
  /** The audience whose token the connector is handed (`delegation`), or null when it is handed none. */
  delegation: string | null;
  /**
   * The manifest the service offers when it differs from the approved one: since when, and what it would change. Never
   * live until approved. `breaks` names the items of audience entrances it would break (D178), and is absent when it
   * would break none.
   */
  offered: { at: string; revision: string; diff: ManifestDiff; breaks?: ManifestBreak[] } | null;
  /** The read the manifest names as the header's source (D88), or null when the connector cannot give one. */
  headerCapability: string | null;
  createdBy: string;
  updatedBy: string;
  capabilities: ConnectorCapabilityView[];
  areas: ConnectorAreaView[];
  /** The settings the approved manifest declares (D167), in its order; empty when it declares none. */
  settings: ConnectorSettingView[];
  history: AuditEntryView[];
}
/** The structural preview: what a person with this role and unit would get from one connector. No data, no call to the service. */
export interface ConnectorPreview {
  role: Role;
  unitId: string | null;
  visible: boolean;
  areas: Array<{ id: string; title: string; standing: string[] }>;
  tools: string[];
  /** The labels of the menu rows this person gets (D40). */ menu: string[];
}
/** What changed between the approved manifest and the one the service offers (D144), as the review and the audit row show it. */
export interface ManifestDiff {
  added: string[];
  removed: string[];
  /** Capabilities in both, with the fields of each that changed, by their names in the protocol (`scope`, `output`). */
  changed: Array<{ name: string; fields: string[] }>;
  areasAdded: string[];
  areasRemoved: string[];
  /** Areas in both, with the fields of each that changed (`roles`, `figure`). */
  areasChanged: Array<{ id: string; fields: string[] }>;
  /** Other systems' reads the connector would now call back through Clew as the person (`uses`), and those it no longer would. */
  usesAdded: string[];
  usesRemoved: string[];
  /** The audience whose token the connector is handed (`delegation`), before and after; absent when unchanged. */
  delegation?: { from: string | null; to: string | null };
  /** Every other top-level field of the manifest that changed, by its name in the protocol. */
  fields: string[];
  same: boolean;
}
/**
 * Why a thing an audience entrance places (D178) would stop resolving once an offered manifest is accepted (the system
 * design for entrances, section 4): what it points at goes (`removed`), a view would no longer open without input
 * (`not-a-view`), an action would no longer stand by itself (`not-standalone`), an area would lose its figure
 * (`no-figure`), or a connector that keeps its tools would no longer serve documents (`no-documents`, D179 item 10), so a
 * tool of it that answers a document stops working; which of its tools do, only the source knows, per person.
 */
export type ManifestBreakReason = 'removed' | 'not-a-view' | 'not-standalone' | 'no-figure' | 'no-documents';
/**
 * What of a connector an offered manifest takes away that something placed elsewhere may point at: a view or an action by
 * its capability, an area's figure by the area, every assistant of the connector when its assistants' list goes, and
 * every tool of it when its tools profile goes (D179). Only what qualifies under the approved manifest and would not
 * under the offered one.
 */
export type ManifestLoss =
  | { kind: 'view' | 'action'; capability: string; reason: ManifestBreakReason }
  | { kind: 'figure'; area: string; reason: ManifestBreakReason }
  | { kind: 'assistant' | 'tool'; reason: ManifestBreakReason };
/**
 * An item of an audience entrance (D178) that an offered manifest would break: the entrance by its address name and its
 * draft's name, the documents it is placed in, what it points at (`entranceItemRef`: `view:<capability>`,
 * `figure:<connector>/<area>`, `action:<capability>`, `assistant:<connector>:<ref>`, `tool:<connector>:<ref>`) and why.
 * Names no person. Accepting the offer is still allowed and nothing repairs the item: the administrator tells the
 * entrance's editors.
 */
export interface ManifestBreak {
  entrance: { slug: string; name: string };
  placed: Array<'draft' | 'published'>;
  kind: 'view' | 'figure' | 'action' | 'assistant' | 'tool';
  ref: string;
  reason: ManifestBreakReason;
}

/**
 * Model administration (D24): providers (an OpenAI-compatible endpoint with a sealed key) and the models under them,
 * each with the connector's audience shape, an on/off state, a default flag and a tools switch. A key is never
 * returned; the views say only whether there is one and when it changed.
 */
export const ProviderHealthSchema = object({
  status: Type.Union([
    Type.Literal('ok'),
    Type.Literal('unreachable'),
    Type.Literal('key-rejected'),
    Type.Literal('untested'),
  ]),
  at: Type.String(),
  detail: Type.Optional(Type.String()),
});
export type ProviderHealth = Static<typeof ProviderHealthSchema>;
export const ModelStateSchema = Type.Union([Type.Literal('enabled'), Type.Literal('disabled')]);
export type ModelState = Static<typeof ModelStateSchema>;
/**
 * What a call says about reasoning (D84). `provider-default` says nothing, so an endpoint that does not know the field
 * never sees it; `none` asks the model not to reason, for a model that refuses tools while it does. "Testa" settles it;
 * nobody sets it by hand.
 */
export type ModelReasoning = 'provider-default' | 'none';
const adminSlug = Type.String({ pattern: '^[a-z][a-z0-9-]*$', minLength: 1, maxLength: 60 });
/**
 * A provider's address: http or https, and no user name or password before the host (`https://user:key@host`), which
 * would keep a secret unsealed in the row, in the audit trail and on the page. `providerAddressProblem` says what is
 * wrong in the words the page and the API show.
 */
const endpointUrl = Type.String({ pattern: '^https?://[^\\s/?#@]+([/?#][^\\s]*)?$', minLength: 8, maxLength: 500 });
/** What the page and the API say about an address that is not an http or https address. */
export const PROVIDER_ADDRESS_FORM =
  'En adress som börjar med http:// eller https://, till exempel https://modeller.kommunen.se/v1.';
/** What the page and the API say about an address with a user name or a password in it. */
export const PROVIDER_ADDRESS_USERINFO =
  'Adressen får inte innehålla användarnamn eller lösenord. En nyckel sparas förseglad för sig, aldrig i adressen.';
/**
 * What is wrong with a provider's address as an administrator wrote it (D24), or undefined when nothing is: the same
 * check on the page, which shows it at the field, and in the use case, which refuses with it. An address that does not
 * parse is refused here, not found out when the key is about to be sent.
 */
export function providerAddressProblem(url: string): string | undefined {
  const text = url.trim();
  if (!/^https?:\/\/\S+$/.test(text)) return PROVIDER_ADDRESS_FORM;
  try {
    new URL(text);
  } catch {
    return PROVIDER_ADDRESS_FORM;
  }
  // `https://@host` has an empty user name the URL parser drops: any `@` before the path is refused.
  if (/^https?:\/\/[^/?#]*@/.test(text)) return PROVIDER_ADDRESS_USERINFO;
  return undefined;
}
/** Empty means no key: a local endpoint may need none. */
const providerKey = Type.String({ maxLength: 1000 });
const adminTitle = Type.String({ minLength: 1, maxLength: 80, pattern: '^[^\\r\\n]+$' });
const adminDescription = Type.String({ maxLength: 200, pattern: '^[^\\r\\n]*$' });
/** The id the endpoint knows the model by, sent as `model` in every request. */
const wireModel = Type.String({ minLength: 1, maxLength: 200, pattern: '^[^\\s]+$' });
export const AddProviderInput = object({
  id: adminSlug,
  title: adminTitle,
  baseUrl: endpointUrl,
  apiKey: Type.Optional(providerKey),
});
export type AddProviderInput = Static<typeof AddProviderInput>;
export const ProviderPatchInput = Type.Partial(object({ title: adminTitle, baseUrl: endpointUrl }), closed);
export type ProviderPatchInput = Static<typeof ProviderPatchInput>;
/**
 * A new key, and the address the administrator saw when they gave it (`baseUrl`): the key is for that host, so the
 * server refuses it when the provider has moved to another host since the page was read (D24).
 */
export const ProviderKeyInput = object({ apiKey: providerKey, baseUrl: endpointUrl });
export type ProviderKeyInput = Static<typeof ProviderKeyInput>;
/**
 * A model added under a provider. `mayProcessPersonalData` is the administrator's statement, required and only ever
 * `true`, that the organisation may process its data with the model, personal data included (D122 item 1): a model
 * receives whatever the person who asks may read. The audit row of the addition records it.
 */
export const AddModelInput = object({
  providerId: adminSlug,
  model: wireModel,
  title: Type.Optional(adminTitle),
  description: Type.Optional(adminDescription),
  tools: Type.Optional(Type.Boolean()),
  mayProcessPersonalData: Type.Literal(true),
});
export type AddModelInput = Static<typeof AddModelInput>;
export const ModelPatchInput = Type.Partial(
  object({
    title: adminTitle,
    description: adminDescription,
    model: wireModel,
    state: ModelStateSchema,
    audience: ConnectorAudienceSchema,
    isDefault: Type.Boolean(),
    tools: Type.Boolean(),
  }),
  closed,
);
export type ModelPatchInput = Static<typeof ModelPatchInput>;
/** The person's own pick in the composer; null goes back to the default. */
export const ModelChoiceInput = object({ modelId: Type.Union([adminSlug, Type.Null()]) });
export type ModelChoiceInput = Static<typeof ModelChoiceInput>;
export interface ProviderSummary {
  id: string;
  title: string;
  baseUrl: string;
  hasKey: boolean;
  keyChangedAt: string | null;
  health: ProviderHealth;
  /** How many models are added under it, and how many of them are on. */
  models: number;
  enabledModels: number;
  createdAt: string;
  updatedAt: string;
}
export interface ProviderDetail extends ProviderSummary {
  createdBy: string;
  updatedBy: string;
  history: AuditEntryView[];
}
export interface ModelSummary {
  id: string;
  providerId: string;
  providerTitle: string;
  model: string;
  title: string;
  description: string;
  state: ModelState;
  audience: ConnectorAudience;
  isDefault: boolean;
  tools: boolean;
  reasoning: ModelReasoning;
  /** The provider's health: a model answers when its endpoint does. */
  health: ProviderHealth;
  createdAt: string;
  updatedAt: string;
}
export interface ModelDetail extends ModelSummary {
  createdBy: string;
  updatedBy: string;
  history: AuditEntryView[];
}
/** "Testa": what the endpoint said, the model ids it lists (when it answers `GET /models`), and the health recorded. */
export interface ProviderTestReport {
  ok: boolean;
  findings: CheckFinding[];
  models: string[];
  health: ProviderHealth;
}

/** A figure's tone (D54): the connector sends it, Clew says it in its own words (Lugnt, Bevaka, Behöver dig) or not at all. */
export const FigureToneSchema = Type.Union([
  Type.Literal('ok'),
  Type.Literal('warn'),
  Type.Literal('alert'),
  Type.Literal('none'),
]);
export type FigureTone = Static<typeof FigureToneSchema>;
/**
 * An area's figure as the browser gets it (D54): the connector's answer, with `opens` resolved to the read it names when
 * the person may call it, and the time Clew read it. Without a value the label is a sentence. A connector that did not
 * answer is the registry's one warning figure (`unavailable`, D8), never an empty tile.
 */
export const AreaFigureSchema = object({
  label: Type.String({ maxLength: 120 }),
  tone: FigureToneSchema,
  value: Type.Optional(Type.String({ maxLength: 40 })),
  comparison: Type.Optional(Type.String({ maxLength: 160 })),
  progress: Type.Optional(object({ value: Type.Number({ minimum: 0 }), max: Type.Number({ exclusiveMinimum: 0 }) })),
  opens: Type.Optional(object({ capability: Type.String(), title: Type.String() })),
  unavailable: Type.Optional(Type.Literal(true)),
  observedAt: Type.Optional(instant),
});
export type AreaFigure = Static<typeof AreaFigureSchema>;
/** An area: a lens on one connector for one role (D3), a choice in Hem's area filter. Configuration, not code. */
export const AreaSchema = object({
  id: Type.String(),
  title: Type.String(),
  connector: Type.String(),
  source: Type.String(),
  /** The icon the connector named for the area (D41), from Clew's list; drawn in the area's mark on its cards and views (D71). */
  icon: Type.Optional(MenuIconSchema),
  /** The area's figure (D54): what its connector answered, null when it answered none or the administrator switched it off. */
  figure: Type.Union([AreaFigureSchema, Type.Null()]),
  needsYou: Type.Integer(),
  waiting: Type.Integer(),
  /** The highest attention level among the open cards that need the person; the sidebar count takes its colour from it. */
  urgency: Type.Union([AttentionLevelSchema, Type.Null()]),
  /** The area's standing capabilities: a propose or execute is suggested under "Menar du" as the person types in Hem's box. */
  standing: Type.Array(
    object({
      capability: Type.String(),
      label: Type.String(),
      kind: Type.Union([Type.Literal('read'), Type.Literal('propose'), Type.Literal('execute')]),
    }),
  ),
  schedules: Type.Array(object({ label: Type.String(), when: Type.String() })),
});
export type Area = Static<typeof AreaSchema>;
export const ActInput = object({
  actionId: id,
  /**
   * The work item's `cardDecisionVersion` as the person was shown it (AM-4): a decision is on that version. An item that has
   * changed since is refused, and the person decides again on what it says now; a decision already made on it is
   * replayed, whatever the version.
   */
  version: Type.String({ minLength: 1, maxLength: 40 }),
  refs: Type.Optional(Type.Array(Type.String({ maxLength: 200 }), { maxItems: 50 })),
  reviews: Type.Optional(Type.Array(ReviewEvidenceSchema, { maxItems: 50 })),
  /** The person's answers to the action's asks (D112 item 10): the asked properties only, merged into the input. */
  values: Type.Optional(AskValuesSchema),
});
export type ActInput = Static<typeof ActInput>;
/** A person delegates a single proposal as reviewed. Only the server computes the bound request digest. */
export const OnceMandateInputSchema = object({
  ...mandateAction,
  kind: Type.Literal('once'),
  threadId: id,
  action: ActInput,
});
export type OnceMandateInput = Static<typeof OnceMandateInputSchema>;
export type MandateGrant =
  (Omit<MandateInput, 'requestId' | 'threadId' | 'kind'> & { kind: Exclude<MandateKind, 'once'> }) | OnceMandateInput;
export type PersonalMandates = { grants: MandateView[]; offers: MandateOffer[] };
/** `POST /api/threads/:id/effect`: what the action would write with these rows and answers; nothing is written (D112). */
export const EffectInput = object({
  actionId: id,
  refs: Type.Optional(Type.Array(Type.String({ maxLength: 200 }), { maxItems: 50 })),
  values: Type.Optional(AskValuesSchema),
});
export type EffectInput = Static<typeof EffectInput>;
/**
 * `GET /api/asks/times`: for an ask of kind `meeting`, three free times of the ask's length in the person's own calendar
 * (D112 item 10), and the person's day when `date` is asked for, so the dialog can draw it. Nobody else's calendar is
 * read and nothing is written to a calendar.
 */
export const MeetingTimesSchema = object({
  durationMinutes: Type.Integer({ minimum: 5, maximum: 480 }),
  /** Free times in the window, earliest first, at most one a day where possible; empty when the calendar cannot be read or nothing is free. */
  slots: Type.Array(object({ start: instant, end: instant }), { maxItems: 3 }),
  /** The person's own day for `date`: the calendar family's day view (events and live proposals). */
  day: Type.Optional(DayViewSchema),
});
export type MeetingTimes = Static<typeof MeetingTimesSchema>;

/** The day's rhythm (D28): the review, the bundles and the quiet hours as Stockholm wall-clock times that the scheduler and the page both read. */
export const dayRhythm = { review: '06:00', bundles: ['12:00', '16:00'], quiet: '17:00', graceMinutes: 15 } as const;
/**
 * When the due timer of a card due on `dueOn` fires (an action point's, D96 item 5; a dated activity's, D118 item 4):
 * the day's review on the morning after, never before `at`, so a day already past gives a timer due at once. Composition
 * and the modules' memory card sinks both schedule by it.
 */
export function morningAfterDue(dueOn: string, at: string): string {
  const morning = stockholmInstant(shiftDate(dueOn, 1), dayRhythm.review);
  return Date.parse(morning) > Date.parse(at) ? morning : at;
}
/**
 * The fence of a core module's due timer (D47, D86): it fires only while it is the card's timer of the module's own
 * kind, still active at the generation its workflow was started for, and due by `at`. A replaced, cancelled or already
 * fired generation, and a workflow that runs early, fire nothing. The one check of every card port's `fire`, on the
 * thread store in composition and in the modules' memory card sinks.
 */
export const dueTimerFires = <T extends { kind: string; generation: number; state: string; dueAt: string }>(
  timer: T | undefined,
  kind: string,
  generation: number,
  at: string,
): timer is T =>
  !!timer &&
  timer.kind === kind &&
  timer.generation === generation &&
  timer.state === 'active' &&
  Date.parse(timer.dueAt) <= Date.parse(at);
/**
 * One point on the day track: what it is, when (HH:MM Stockholm), whether it has passed, and the cards it pushed. A scan
 * pushes its cards in one go, so a point is a moment, never a card: `count` says how many cards the moment brought and,
 * for an interruption, `title` names the first. Pushes within `dayRhythm.graceMinutes` of the review or a bundle belong to it.
 */
export const RhythmPointSchema = object({
  kind: Type.Union([
    Type.Literal('review'),
    Type.Literal('interruption'),
    Type.Literal('bundle'),
    Type.Literal('quiet'),
  ]),
  at: Type.String(),
  state: Type.Union([Type.Literal('done'), Type.Literal('next'), Type.Literal('later')]),
  title: Type.Optional(Type.String()),
  count: Type.Optional(Type.Integer()),
});
export type RhythmPoint = Static<typeof RhythmPointSchema>;
export const AttentionSchema = object({
  used: Type.Integer(),
  budget: Type.Integer(),
  bundledUntil: Type.Union([Type.String(), Type.Null()]),
  rhythm: Type.Array(RhythmPointSchema),
});
export type Attention = Static<typeof AttentionSchema>;

/** A question's key as the page makes it (WD-L3): a UUID's characters, no more. */
export const TurnKey = Type.String({ minLength: 8, maxLength: 64, pattern: '^[A-Za-z0-9-]+$' });
/** The composer's input: text plus the chips the person attached (D12). `conversationId` continues an earlier conversation. */
export const ConversationInput = object({
  text: Type.String({ minLength: 1, maxLength: 400, pattern: '^[^\\r\\n]+$' }),
  chips: Type.Optional(Type.Array(ChipSchema, { maxItems: 8 })),
  /**
   * The one of `chips` that stands open in the pane beside the transcript as the question is asked: the model is told
   * so, and reads "the open item", "the card" or "the pane" as that thing. A ref that is not among the chips says nothing.
   */
  beside: Type.Optional(ChipSchema.properties.ref),
  /**
   * The question is asked in the assistant's pane beside a page (D141): the page's subject, by the key the page gives
   * it, and the words for what it is about. A conversation this question starts is kept as asked beside that subject
   * (`Thread.askedBeside`); on a conversation that exists it says nothing.
   */
  page: Type.Optional(
    object({ subject: AskedBesideSchema.properties.subject, label: AskedBesideSchema.properties.label }),
  ),
  conversationId: Type.Optional(id),
  /**
   * The thing that stands open where the question is asked (D136 item 1): on a thing's page beside the assistant's pane,
   * or beside the transcript on the conversation's page. The server resolves it as the asker; with `page`, a
   * conversation this question starts keeps it (`AskedBeside.thing`).
   */
  thing: Type.Optional(OpenThingSchema),
  /**
   * Send this turn to a source's assistant (`HandoverAssistant.id`) and not to Clew's own. The text goes unchanged, and
   * `chips` are then what the person chose to send with it, each checked on the server before anything leaves.
   */
  assistant: Type.Optional(HandoverAssistantSchema.properties.id),
  /** With `assistant`: Clew's own assistant suggested it and the person said yes (D125 item 11). Recorded, never trusted for access. */
  suggested: Type.Optional(Type.Literal(true)),
  /** The person chose to let Clew answer: this turn is not offered to another system's assistant. */
  own: Type.Optional(Type.Literal(true)),
  /**
   * With `assistant`: Clew held the question because it names someone the person manages or one of their cards, and
   * the person chose to send it anyway (D125 item 13). Recorded with the turn.
   */
  confirmed: Type.Optional(Type.Literal(true)),
  /**
   * With `assistant`: the question is asked in the panel beside the conversation, where that assistant's own exchange
   * is drawn.
   */
  side: Type.Optional(Type.Literal(true)),
  /**
   * The page's key for this question (WD-L3): made when it is first sent and kept while the same words stand in the box
   * after a stop or a failure. A turn whose key is already written is not asked again: the answer is the turn as it was
   * written. Unique per question, never reused for other words.
   */
  turn: Type.Optional(TurnKey),
  /**
   * The space returned by the upload for this question (D176 item 5). A conversation already bound to a space
   * keeps its own. Never trusted for access: a space of another person holds nothing for the asker.
   */
  material: Type.Optional(WorkbenchSpaceSchema),
  /** Only the files newly handed in for this question, by their refs within `material`. */
  materialRefs: Type.Optional(
    Type.Array(WorkbenchRefSchema, { minItems: 1, maxItems: WORKBENCH_ITEMS_MAX, uniqueItems: true }),
  ),
});
export type ConversationInput = Static<typeof ConversationInput>;
/**
 * What the assistant may fill in for what stands open (D138 item 7, D137 item 4), asked with the two fields a question
 * carries about it: the chip that stands open (`beside`, a work item or a calendar entry) and the thing on the page
 * (`thing`, a record). The pane says it before anything is asked; it is never a reason to refuse.
 */
export const AssistantReachInput = object({
  beside: Type.Optional(ChipSchema.properties.ref),
  thing: Type.Optional(OpenThingSchema),
});
export type AssistantReachInput = Static<typeof AssistantReachInput>;
/**
 * The actions the assistant would be offered to fill in if a question were asked now with that open, by the rules the
 * turn offers them by, each by its title as the person meets it ("Lägg till en kommentar", "Flytta mötet"). Empty for
 * anything else, for what the person may not see, and without a model that can fill anything in.
 */
export const AssistantReachSchema = object({
  prepares: Type.Array(object({ title: Type.String() })),
});
export type AssistantReach = Static<typeof AssistantReachSchema>;

/**
 * A value as JSON with every object's keys in order, so one input is one text however its address wrote it: the same
 * record is the same subject whether its input said `{ "a", "b" }` or `{ "b", "a" }`. Arrays keep their order.
 */
export function stableJson(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(v => (v === undefined ? 'null' : stableJson(v))).join(',')}]`;
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${stableJson(v)}`).join(',')}}`;
  }
  return JSON.stringify(value) ?? 'null';
}
type TurnPage = Pick<ConversationInput, 'page' | 'thing' | 'material' | 'materialRefs'>;
function turnPageKey({ page, thing, material, materialRefs }: TurnPage): string | null {
  const context = [page?.subject ?? null, thing ?? null];
  // Keep the stored digest of a question without files unchanged. File order does not change the question.
  if (!material && !materialRefs) return page || thing ? stableJson(context) : null;
  return stableJson([...context, material ?? null, materialRefs?.slice().sort() ?? null]);
}
/** Bind a written question to its page and uploads without duplicating their inputs in the transcript. */
export async function turnPageHash(request: TurnPage): Promise<string | null> {
  const key = turnPageKey(request);
  if (key === null) return null;
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(key));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}
/**
 * The identity of a question for retries (WD-L3). Attachment labels and order are presentation.
 * The attachment open beside the question, its conversation and its recipient affect the answer. The browser
 * compares the context itself. Recovery compares its digest, the only copy stored on a keyed question.
 */
function questionKey(request: ConversationInput, context: string | null): string {
  const chips = request.chips ?? [];
  return JSON.stringify([
    request.text,
    request.conversationId ?? null,
    request.assistant ?? null,
    request.side === true,
    chips.map(c => `${c.kind}:${c.ref}`).sort(),
    chips.some(c => c.ref === request.beside) ? request.beside : null,
    context,
  ]);
}
export const turnRequestKey = (request: ConversationInput) => questionKey(request, turnPageKey(request));

/** Shared by a server replay and the browser recovering a broken response. */
export async function matchesWrittenTurn(
  thread: Thread | undefined,
  index: number,
  request: ConversationInput,
): Promise<boolean> {
  const question = thread?.messages[index];
  if (!thread || question?.role !== 'user') return false;
  const meta = question.meta;
  // A pre-existing question with attachments did not record which one was open. Its history is still readable.
  if (meta?.chips?.length && meta.turnBeside === undefined) return false;
  return (
    questionKey(request, await turnPageHash(request)) ===
    questionKey(
      {
        text: question.body,
        conversationId: index === 0 ? undefined : thread.id,
        assistant: meta?.handed?.assistant,
        side: meta?.handed?.side,
        chips: meta?.chips,
        beside: meta?.turnBeside ?? undefined,
      },
      meta?.turnPageHash ?? null,
    )
  );
}
/** Alla samtal (WD-L1): one page of the person's conversations, the latest activity first, and where the next begins. */
export const ConversationPageSchema = object({
  conversations: Type.Array(ThreadSchema),
  /** Pass as `after` for the next page; null when there is none. Opaque to the page. */
  next: Type.Union([Type.String({ maxLength: 160 }), Type.Null()]),
});
export type ConversationPage = Static<typeof ConversationPageSchema>;
/** One turn's answer: its shape, where it came from, and what it produced for the page. */
export const ConversationResponseSchema = object({
  conversationId: id,
  thread: ThreadSchema,
  shape: AnswerShape,
  assistant: AssistantMode,
  answer: object({ body: Type.String(), source: Type.String(), at: instant }),
  view: Type.Optional(ViewRefSchema),
  forslag: Type.Optional(object({ threadId: id })),
  draft: Type.Optional(
    object({
      kind: Type.Union([Type.Literal('select'), Type.Literal('replan'), Type.Literal('action')]),
      threadId: id,
      refs: Type.Optional(Type.Array(Type.String())),
      week: Type.Optional(Type.String()),
      actionId: Type.Optional(Type.String({ minLength: 1, maxLength: 120 })),
      values: Type.Optional(AskValuesSchema),
      fromSource: Type.Optional(DraftFromSourceSchema),
      thread: ThreadSchema,
    }),
  ),
  /**
   * An action about the record that stood open that the answer filled in (D137 item 4), with the action as the person
   * may take it now: the pane draws one row that opens the action's own dialog with the values in it.
   */
  recordDraft: Type.Optional(object({ ...RecordDraftSchema.properties, action: RecordActionSchema })),
  /** A decision of Clew's own that the answer filled in: the page it was asked on draws it in the decision's own form. */
  prepared: Type.Optional(PreparedSchema),
  clewActions: Type.Array(ClewActionSchema),
  verbs: Type.Optional(Type.Array(VerbSchema)),
  followUps: Type.Array(Type.String()),
  sources: Type.Optional(Type.Array(SourceCitationSchema, { maxItems: 10 })),
  model: Type.Optional(ModelRefSchema),
});
export type ConversationResponse = Static<typeof ConversationResponseSchema>;
/**
 * What a question sent with a turn key came to (WD-L3), read after a stop or a failure: the turn as it was written, or
 * null when nothing of it was written.
 */
export const WrittenTurnSchema = object({ written: Type.Union([ConversationResponseSchema, Type.Null()]) });
export type WrittenTurn = Static<typeof WrittenTurnSchema>;
/** "Uppdatera svaret" (D181): a fresh answer to `answerId`, an earlier answer in the conversation, under a turn key. */
export const RefreshAnswerInput = object({ conversationId: id, answerId: id, turn: TurnKey });
export type RefreshAnswerInput = Static<typeof RefreshAnswerInput>;
/**
 * Why an answer cannot be refreshed: it is not an answer in this conversation (`missing`), another system's assistant
 * answered or took part (`handover`), its point was an action (`action`), its question came with something a refresh
 * does not carry (`attached`), or it keeps no read that answered (`evidence`).
 */
export type RefreshRefusal = 'missing' | 'handover' | 'action' | 'attached' | 'evidence';
/**
 * Whether an answer can be refreshed (D181), or why not. The one rule: the server refuses by it and the page hides the
 * button by it. Null when it can. Pure, over the conversation as the person reads it now.
 */
export function refreshRefusal(
  thread: Pick<Thread, 'kind' | 'messages' | 'askedBeside'>,
  answerId: string,
): RefreshRefusal | null {
  const at = thread.messages.findIndex(m => m.id === answerId);
  const answer = thread.messages[at];
  const question = thread.messages[at - 1];
  if (thread.kind !== 'question' || answer?.role !== 'assistant' || question?.role !== 'user') return 'missing';
  const meta = answer.meta ?? {};
  const asked = question.meta ?? {};
  if (meta.assistant === 'handover' || meta.handover || meta.handedBack || meta.consulted?.length || asked.handed)
    return 'handover';
  if (
    meta.shape === 'forslag' ||
    meta.draft ||
    meta.recordDraft ||
    meta.prepared ||
    meta.toolStart ||
    meta.acts?.length
  )
    return 'action';
  // The digest covers the page's subject and what stood open there. Only on the question that started the conversation
  // can the subject alone be told apart: the conversation then keeps the page, and the thing when there was one.
  const pageAlone = at === 1 && !!thread.askedBeside;
  if (
    asked.chips?.length ||
    asked.material ||
    thread.askedBeside?.thing ||
    (asked.turnPageHash && !pageAlone) ||
    meta.material ||
    meta.materialSteps?.length ||
    meta.basis?.material?.length
  )
    return 'attached';
  return meta.evidence?.some(read => !read.failed) ? null : 'evidence';
}
/**
 * A capability the turn reads while the person waits (D36): which system, what it asks, and how long it took. Shown
 * live under the question; the turn's audit row still names the tools once the answer is written.
 */
export const TurnStepSchema = object({
  id: Type.String(),
  capability: Type.String(),
  title: Type.String(),
  source: Type.String(),
  status: Type.Union([Type.Literal('running'), Type.Literal('complete'), Type.Literal('error')]),
  ms: Type.Optional(Type.Integer({ minimum: 0 })),
});
export type TurnStep = Static<typeof TurnStepSchema>;
/** What a turn tells while it runs (D36): a step, or the model's text so far as a delta; `reset` starts the text over (a new model step, the router taking over). */
export const TurnEventSchema = Type.Union([
  object({ type: Type.Literal('step'), step: TurnStepSchema }),
  object({ type: Type.Literal('text'), delta: Type.String(), reset: Type.Optional(Type.Boolean()) }),
  // The turn went to another system's assistant (D125): the text that follows is that assistant's, and is drawn as such from its first word.
  object({
    type: Type.Literal('handed'),
    assistant: object({
      id: HandoverAssistantSchema.properties.id,
      name: HandoverAssistantSchema.properties.name,
      source: HandoverAssistantSchema.properties.source,
    }),
  }),
  // Clew's assistant is consulting another system's assistant in the middle of its turn (D177 item 9): the answer as
  // it is written, for a surface of that assistant's own above Clew's words. `reset` replaces what was heard so far.
  object({
    type: Type.Literal('consult'),
    assistant: object({
      id: HandoverAssistantSchema.properties.id,
      name: HandoverAssistantSchema.properties.name,
      source: HandoverAssistantSchema.properties.source,
    }),
    delta: Type.String(),
    reset: Type.Optional(Type.Boolean()),
  }),
  // The consulted assistant's answer as it is kept: it replaces what `consult` drew for that assistant.
  object({ type: Type.Literal('consulted'), answer: ConsultedAnswerSchema }),
]);
export type TurnEvent = Static<typeof TurnEventSchema>;
/** One server-sent event of `POST /api/conversation/stream` (D36): the turn's events, then the finished turn or the Swedish error. */
export const ConversationEventSchema = Type.Union([
  TurnEventSchema,
  object({ type: Type.Literal('done'), response: ConversationResponseSchema }),
  // Clew's own assistant suggests another system's assistant for the question (D125 item 11). Nothing has left Clew and
  // nothing is saved: the person says yes (the question is sent again with `assistant` and `suggested`) or lets Clew
  // answer (sent again with `own`).
  object({ type: Type.Literal('offer'), assistant: HandoverAssistantSchema }),
  // A question on its way to another system's assistant is held (D125 item 13): it names someone the person manages or
  // one of their open cards. Nothing has left Clew and nothing is saved; the person lets Clew answer (sent again with
  // `own`) or sends it anyway (sent again with `assistant` and `confirmed`).
  object({
    type: Type.Literal('hold'),
    assistant: HandoverAssistantSchema,
    about: Type.Union([Type.Literal('person'), Type.Literal('card')]),
  }),
  object({ type: Type.Literal('error'), message: Type.String() }),
]);
export type ConversationEvent = Static<typeof ConversationEventSchema>;
/** An object the `@` menu can offer: what is visible on the page first, then everything in scope. */
export const ObjectSchema = object({
  ref: Type.String(),
  kind: ChipKind,
  label: Type.String(),
  detail: Type.String(),
  threadId: Type.Optional(id),
  visible: Type.Boolean(),
});
export type ClewObject = Static<typeof ObjectSchema>;
/** One model a person may pick in the composer (D24): its name, what it is good for, and whether it is the installation's default. */
export const ModelChoiceSchema = object({
  id: Type.String(),
  title: Type.String(),
  description: Type.String(),
  isDefault: Type.Boolean(),
});
export type ModelChoice = Static<typeof ModelChoiceSchema>;
/**
 * The model behind the box, for one person (D8, D24): `configured` when they have any model at all, `available` while
 * its endpoint answers, `model` its name for the D8 banner, `current` the one their next question uses and `choices`
 * every model they may pick, the default first.
 */
export const AssistantStatusSchema = object({
  configured: Type.Boolean(),
  available: Type.Boolean(),
  model: Type.Union([Type.String(), Type.Null()]),
  checkedAt: Type.Union([instant, Type.Null()]),
  current: Type.Union([ModelChoiceSchema, Type.Null()]),
  choices: Type.Array(ModelChoiceSchema),
});
export type AssistantStatus = Static<typeof AssistantStatusSchema>;

/** Browser inputs. Everything is validated again on the server before it touches a source. */
export const AskInput = object({ question: Type.String({ minLength: 1, maxLength: 400, pattern: '^[^\\r\\n]+$' }) });
export const ReplyInput = object({ body: Type.String({ minLength: 1, maxLength: 400, pattern: '^[^\\r\\n]+$' }) });
export const ConfirmInput = object({
  proposalIds: Type.Array(id, { minItems: 1, maxItems: 12, uniqueItems: true }),
  /** The planning card's `updatedAt` as the person was shown it (AM-4), as an action's `version` is. */
  version: Type.String({ minLength: 1, maxLength: 40 }),
});
export const ReplanInput = object({ week: Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }) });
export type AskInput = Static<typeof AskInput>;
export type ReplyInput = Static<typeof ReplyInput>;
export type ConfirmInput = Static<typeof ConfirmInput>;
export type ReplanInput = Static<typeof ReplanInput>;
/** A person's own booking and changes to it (D28): one event, one call, re-validated by the use case before the calendar is written. */
const email = Type.String({ format: 'email', maxLength: 200 });
export const CreateEventInput = object({
  decisionId: Type.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9:_.-]+$' }),
  title: Type.String({ minLength: 1, maxLength: 200, pattern: '^[^\\r\\n]+$' }),
  start: instant,
  end: instant,
  participants: Type.Array(email, { maxItems: 8, uniqueItems: true }),
  room: Type.Optional(Type.String({ minLength: 1, maxLength: 400 })),
});
export const RescheduleEventInput = object({
  decisionId: Type.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9:_.-]+$' }),
  ref: Type.String({ minLength: 1, maxLength: 400 }),
  revision: Type.String({ minLength: 1, maxLength: 200 }),
  start: instant,
  end: instant,
});
export const CancelEventInput = object({
  decisionId: Type.String({ minLength: 1, maxLength: 100, pattern: '^[A-Za-z0-9:_.-]+$' }),
  ref: Type.String({ minLength: 1, maxLength: 400 }),
  revision: Type.String({ minLength: 1, maxLength: 200 }),
});
export const MoveProposalInput = object({ start: instant, end: instant });
export const AvailabilityInput = object({
  start: instant,
  end: instant,
  participants: Type.Array(email, { maxItems: 8, uniqueItems: true }),
  room: Type.Optional(Type.String({ minLength: 1, maxLength: 400 })),
});
export const DayInput = object({ date: Type.String({ pattern: '^\\d{4}-\\d{2}-\\d{2}$' }) });
export type CreateEventInput = Static<typeof CreateEventInput>;
export type RescheduleEventInput = Static<typeof RescheduleEventInput>;
export type CancelEventInput = Static<typeof CancelEventInput>;
export type MoveProposalInput = Static<typeof MoveProposalInput>;
export type AvailabilityInput = Static<typeof AvailabilityInput>;
export type DayInput = Static<typeof DayInput>;
/** Who and what a booking form can offer: the unit's members and the rooms the calendar knows. */
export interface CalendarMember {
  name: string;
  email: string;
}
export type AvailabilityState = 'free' | 'busy' | 'unknown';
export interface AvailabilityResult {
  mine: AvailabilityState;
  participants: Array<{ email: string; name: string; state: AvailabilityState }>;
  room: { ref: string; name: string; state: AvailabilityState } | null;
}

/**
 * The connector manifest field by field (D60, item 5): what `GET /api/protocol/manifest-reference.json` answers and the
 * page at `/protocol/manifest` draws. Built from the manifest schema in `@clew/connectors`; the browser only reads it.
 */
export interface ReferenceRule {
  id: string;
  title: string;
  text: string;
  /** The field paths the rule binds together. */
  fields: string[];
  decision?: string;
  /** The decision record's file name, where `decision` is a number that names two records (D117, D119). */
  record?: string;
  /** Where Clew applies it: when the manifest is loaded, when the connector is registered, in the conformance check, or on each call. */
  enforced: 'loader' | 'registry' | 'check' | 'call';
}
export interface ReferenceField {
  /** The heading's element id. */
  id: string;
  /** `capabilities[].view.fields[].key`: a dot per object, `[]` per array. */
  path: string;
  depth: number;
  required: boolean;
  type: string;
  description: string;
  constraints: string[];
  /** Present only in these variants of a union, such as `table` and `list` of a view. */
  variants?: string[];
  example?: unknown;
  rules: ReferenceRule[];
}
export interface ReferenceRecipe {
  id: string;
  title: string;
  text: string;
  example: unknown;
  /** The same example authored in TypeScript with TypeBox, generated from `example`, when it holds a schema. */ typebox?: string;
}
export interface ReferenceSection {
  id: string;
  title: string;
  paths: string[];
}
export interface ManifestReference {
  protocol: number;
  accepted: number[];
  sections: ReferenceSection[];
  fields: ReferenceField[];
  rules: ReferenceRule[];
  recipes: ReferenceRecipe[];
}
/**
 * The shared header (D87, D88): what a connector answers from its `header` capability and what the web app draws above
 * its rail. The menu has the shape `@clew/site-header` reads (`SiteMenu`): the site's name and address, then the places
 * in the band; a place's `children` are the row under the band while the place is current. An address is a path on
 * Clew's origin (`/calendar`) or an http(s) address (the intranet's sections). Ids are stable keys a host marks the
 * current place by. The logo, when the connector has one, is an https address or a path on Clew's origin.
 */
const siteLabel = Type.String({ minLength: 1, maxLength: 60, pattern: '^[^\\r\\n]+$' });
const siteHref = Type.String({ minLength: 1, maxLength: 500, pattern: '^(/(?!/)[^\\s\\\\]*|https?://[^\\s\\\\]+)$' });
const siteId = Type.String({ minLength: 1, maxLength: 60, pattern: '^[a-z0-9][a-z0-9-]*$' });
/**
 * What a place or a page is to Clew beyond the band (D112, amended 2026-11-11): `toolbox` is the intranet's page of
 * tools, which Alla verktyg links to at its foot as "Fler verktyg på intranätet" (D126). The installation marks it in
 * its content system; without a marked page Clew draws no such link.
 */
export const SITE_PURPOSES = ['toolbox'] as const;
const sitePurpose = Type.Optional(
  literals(SITE_PURPOSES, {
    description:
      '`toolbox`: the page that lists the intranet\'s tools. Alla verktyg, the page of every tool, links to it at its foot as "Fler verktyg på intranätet", in a new tab. At most one is used: the first in the band\'s order.',
  }),
);
export const SiteMenuLinkSchema = object({ id: siteId, label: siteLabel, href: siteHref, purpose: sitePurpose });
export type SiteMenuLink = Static<typeof SiteMenuLinkSchema>;
export const SiteMenuPlaceSchema = object({
  id: siteId,
  label: siteLabel,
  href: siteHref,
  children: Type.Optional(Type.Array(SiteMenuLinkSchema, { maxItems: 20 })),
  purpose: sitePurpose,
});
export type SiteMenuPlace = Static<typeof SiteMenuPlaceSchema>;
export const SiteHeaderOutputSchema = object(
  {
    site: object({ name: siteLabel, href: siteHref }),
    items: Type.Array(SiteMenuPlaceSchema, { minItems: 1, maxItems: 12 }),
    logo: Type.Optional(
      object({
        src: Type.String({ minLength: 1, maxLength: 500, pattern: '^(/(?!/)[^\\s\\\\]*|https://[^\\s\\\\]+)$' }),
        alt: siteLabel,
      }),
    ),
  },
  "What a connector's header capability answers (D88): the site's name and address, the places with their own pages, and the logo when the system has one. Clew validates it and draws it on every page for the people in the connector's audience.",
);
export type SiteHeaderOutput = Static<typeof SiteHeaderOutputSchema>;
/** What `GET /api/header` answers a signed-in person: the header their connector gives them, or Clew's default with Start alone. */
export interface SiteHeaderView {
  menu: { version: 1; site: { name: string; href: string }; items: SiteMenuPlace[] };
  logo: { src: string; alt: string } | null;
  /** The connector the header came from, or null for the default. */
  source: { id: string; label: string } | null;
}

// The assistants profile and the handover of a conversation, in a file of its own. Named one by one, as below.
export {
  ASK_ANSWER_MAX,
  ASK_CONTEXT_MAX,
  ASK_CONTEXT_TEXT_MAX,
  ASK_SOURCES_MAX,
  HANDOVERS_MAX,
  SOURCE_ASSISTANTS_MAX,
  AssistantAskContextItemSchema,
  AssistantAskEventSchema,
  AssistantAskSchema,
  AssistantAskSourceSchema,
  HandoverAssistantSchema,
  HandoverEntrySchema,
  HandoverSchema,
  SourceAssistantSchema,
  handoversOf,
  withHandover,
  SourceAssistantsOutputSchema,
  type AssistantAsk,
  type AssistantAskContextItem,
  type AssistantAskEvent,
  type AssistantAskSource,
  type Handover,
  type HandoverAssistant,
  type HandoverEntry,
  type SourceAssistant,
  type SourceAssistantsOutput,
} from './handover';

// The holdings profile (D108 item 9, D119), in a file of its own. Named one by one, as below.
export {
  HOLDINGS_CURSOR_MAX,
  HOLDINGS_PER_ROW_MAX,
  HOLDINGS_ROWS_MAX,
  HOLDING_KINDS,
  HoldingSchema,
  HoldingsInputSchema,
  HoldingsOutputSchema,
  HoldingsRowSchema,
  type Holding,
  type HoldingKind,
  type HoldingsInput,
  type HoldingsOutput,
  type HoldingsRow,
} from './holdings';

// The file of competence types an administrator imports (D120 item 7), in a file of its own. Named one by one, as below.
export {
  COMPETENCE_CATALOGUE_MAX,
  COMPETENCE_IMPORT_AREA_MAX,
  COMPETENCE_IMPORT_COLUMNS,
  COMPETENCE_IMPORT_FORMATS,
  COMPETENCE_IMPORT_KIND_WORDS,
  COMPETENCE_IMPORT_KINDS,
  COMPETENCE_IMPORT_MAX_CHARS,
  COMPETENCE_IMPORT_NAME_MAX,
  COMPETENCE_IMPORT_PROBLEMS_MAX,
  COMPETENCE_IMPORT_REQUEST_MAX,
  COMPETENCE_IMPORT_ROWS_MAX,
  COMPETENCE_IMPORT_VALIDITY_MAX,
  COMPETENCE_URI_MAX,
  COMPETENCE_VALIDITY_PROBLEM,
  COMPETENCE_VALIDITY_STEP,
  ESCO_RELEASED,
  ESCO_SKILL_COLUMNS,
  catalogueMatcher,
  competenceImportRowProblem,
  importKind,
  importText,
  isCompetenceValidity,
  nameKey,
  parseCompetenceImport,
  type CompetenceImportCandidate,
  type CompetenceImportFormat,
  type CompetenceImportKind,
  type CompetenceImportProblem,
  type CompetenceImportResult,
  type CompetenceImportRow,
} from './competence-import';
// The boarding layers' file and the closed lists it names (D124), one by one for the same reason.
export {
  BOARDING_CONDITIONS,
  BOARDING_CONDITION_WORDS,
  BOARDING_EVENTS,
  BOARDING_EVENT_WORDS,
  BOARDING_IMPORT_COLUMNS,
  BOARDING_IMPORT_MAX_CHARS,
  BOARDING_IMPORT_PROBLEMS_MAX,
  BOARDING_IMPORT_ROWS_MAX,
  BOARDING_ITEM_KINDS,
  BOARDING_KIND_WORDS,
  BOARDING_LAYER_ITEMS_MAX,
  BOARDING_LAYER_NAME_MAX,
  BOARDING_OFFSET_MAX,
  BOARDING_OWNER_ROLES,
  BOARDING_OWNER_WORDS,
  BOARDING_TIED_TO_MAX,
  BOARDING_TITLE_MAX,
  BOARDING_VALUE_MAX,
  boardingConditionOf,
  boardingEventOf,
  boardingImportRowProblem,
  boardingKindOf,
  boardingLayersOf,
  boardingOwnerOf,
  boardingText,
  boardingTieOf,
  layerKey,
  parseBoardingImport,
  type BoardingCondition,
  type BoardingEvent,
  type BoardingImportCandidate,
  type BoardingImportLayer,
  type BoardingImportProblem,
  type BoardingImportResult,
  type BoardingImportRow,
  type BoardingItemKind,
  type BoardingOwnerRole,
  type BoardingTie,
} from './boarding-import';

// The year plan (D168): its entries, when one is on and for whom, in a file of its own. Named one by one, as above.
export {
  YEAR_PLAN_DAYS_MAX,
  YEAR_PLAN_ENTRIES_MAX,
  YEAR_PLAN_EXPORT_FORMAT,
  YEAR_PLAN_LEAD_DAYS_MAX,
  YEAR_PLAN_LINK_LABEL_MAX,
  YEAR_PLAN_LINK_MAX,
  YEAR_PLAN_PERIOD_DAYS_MAX,
  YEAR_PLAN_STATES,
  YEAR_PLAN_TEXT_MAX,
  YEAR_PLAN_TIME_KINDS,
  YEAR_PLAN_TITLE_MAX,
  YearPlanAdminEntrySchema,
  YearPlanAdminViewSchema,
  YearPlanAudienceSchema,
  YearPlanEntryChangeSchema,
  YearPlanEntryInputSchema,
  YearPlanExportSchema,
  YearPlanItemSchema,
  YearPlanLinkSchema,
  YearPlanNowSchema,
  YearPlanPreviewInputSchema,
  YearPlanSpanSchema,
  YearPlanTimeSchema,
  YearPlanUnitSchema,
  YearPlanYearSchema,
  isYearPlanDay,
  yearPlanAddDays,
  yearPlanBetween,
  yearPlanDaysBetween,
  yearPlanByText,
  yearPlanDaysText,
  yearPlanInputOf,
  yearPlanInputProblem,
  yearPlanLinkOf,
  yearPlanNext,
  yearPlanOccurrences,
  yearPlanShows,
  yearPlanSpanText,
  yearPlanUntil,
  yearPlanWhenText,
  type YearPlanAdminEntry,
  type YearPlanAdminView,
  type YearPlanAudience,
  type YearPlanEntryChange,
  type YearPlanEntryInput,
  type YearPlanExport,
  type YearPlanItem,
  type YearPlanLink,
  type YearPlanNow,
  type YearPlanPreviewInput,
  type YearPlanShowing,
  type YearPlanSpan,
  type YearPlanState,
  type YearPlanTime,
  type YearPlanTimeKind,
  type YearPlanUnit,
  type YearPlanYear,
} from './year-plan';
/** The import file keeps its own copy of the kinds (it imports nothing of ours); the compiler holds it to this list. */
type SameKinds = [CompetenceImportKind] extends [CompetenceKind]
  ? [CompetenceKind] extends [CompetenceImportKind]
    ? true
    : false
  : false;
export const IMPORT_KINDS_MATCH: SameKinds = true;

// Named one by one: the server runs under Node through tsx, where a star re-export's names are not visible to an importer.
export {
  LOGO_ALT_MAX,
  LOGO_MAX_BYTES,
  LOGO_MEDIA_TYPES,
  SITE_NAME_DEFAULT,
  SITE_NAME_MAX,
  THEME_BASE_COLORS,
  THEME_COLOR_TOKENS,
  THEME_CONTRAST_PAIRS,
  THEME_FILE_MAX_BYTES,
  THEME_NAME_MAX,
  THEME_TEMPLATE,
  checkSiteName,
  checkThemeContrast,
  contrastRatio,
  isThemeHex,
  parseThemeFile,
  themeFileOf,
  themeFileSchema,
  themeColorOf,
  themeFromAccent,
  type InstallationTheme,
  type LogoMediaType,
  type SiteNameProblem,
  type ThemeColorPair,
  type ThemeColorToken,
  type ThemeColors,
  type ThemeContrastToken,
  type ThemeFileResult,
  type ThemeMode,
  type ThemeProblem,
} from './theme-file';
import { SITE_NAME_MAX, type InstallationTheme, type ThemeProblem } from './theme-file';
/**
 * The installation's appearance (D98) as every browser reads it before a person has signed in: its name, the theme, or
 * null for Astryx Neutral, and the logo's addresses on Clew's own origin, or null for none. `revision` changes with
 * every save, so a cached copy is recognised as old and a logo's address is new when its image is.
 */
export interface InstallationAppearance {
  revision: number;
  /** What the tab titles, the sign-in page and Clew's own header call the installation (never the model, D98 item 11); `SITE_NAME_DEFAULT` until named. */
  name: string;
  theme: InstallationTheme | null;
  logo: { src: string; darkSrc?: string; alt: string } | null;
}
/** Administration › Utseende: the same appearance with who saved it and when. */
export interface AppearanceAdminView extends InstallationAppearance {
  updatedAt: string | null;
  updatedBy: string | null;
}
/** A refused theme file names every problem found, for the page to list under the upload (D98). */
export interface ThemeRefusal {
  error: string;
  problems: ThemeProblem[];
}
/** The parsed theme file itself; `parseThemeFile` is the validation, so the schema only bounds the envelope. */
export const AppearanceThemeInput = Type.Object({ file: Type.Unknown() }, { additionalProperties: false });
export type AppearanceThemeInputType = Static<typeof AppearanceThemeInput>;
const LogoImageInput = Type.Object(
  {
    mediaType: Type.Union([Type.Literal('image/png'), Type.Literal('image/svg+xml')]),
    /** The image's bytes in base64. */
    data: Type.String({ minLength: 1, maxLength: 360_000, pattern: '^[A-Za-z0-9+/]+={0,2}$' }),
  },
  { additionalProperties: false },
);
/**
 * A save of the logo. `light` left out keeps the stored image and only the name changes; `dark` left out keeps the
 * stored dark variant and `null` removes it.
 */
export const AppearanceLogoInput = Type.Object(
  {
    alt: Type.String({ minLength: 1, maxLength: 120, pattern: '\\S' }),
    light: Type.Optional(LogoImageInput),
    dark: Type.Optional(Type.Union([LogoImageInput, Type.Null()])),
  },
  { additionalProperties: false },
);
export type AppearanceLogoInputType = Static<typeof AppearanceLogoInput>;
/**
 * A save of the installation's name. `checkSiteName` is the validation, so a name refused is named in Swedish; the
 * schema only bounds the envelope.
 */
export const AppearanceNameInput = Type.Object(
  { name: Type.String({ maxLength: SITE_NAME_MAX * 4 }) },
  { additionalProperties: false },
);
export type AppearanceNameInputType = Static<typeof AppearanceNameInput>;
