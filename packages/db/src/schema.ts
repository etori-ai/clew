import {
  pgTable,
  uuid,
  text,
  integer,
  bigint,
  jsonb,
  bigserial,
  boolean,
  date,
  doublePrecision,
  timestamp,
  check,
  primaryKey,
  index,
  uniqueIndex,
  foreignKey,
  type AnyPgColumn,
} from 'drizzle-orm/pg-core';
import { sql, type SQLWrapper } from 'drizzle-orm';
import type {
  CompetenceSearchStatus,
  CompetenceSearchWindow,
  ConnectorAudience,
  DirectoryPhone,
  DirectoryPhoto,
  UnitIdentifier,
  InstallationTheme,
  MandateKind,
  LogoMediaType,
  ConnectorHealth,
  ExecutionSummary,
  MessageMeta,
  ProviderHealth,
  Receipt,
  Subject,
  AskedBeside,
  HandOn,
  Handover,
  Recurrence,
  Thread,
  ThreadAction,
  ThreadItem,
  YearPlanLink,
  YearPlanTime,
} from '@clew/contracts';
import type { EntranceDocument } from '@clew/contracts/entrances';

// Identity. Ported from startsidan: canonical person, explicit subject binding, server-side session with sealed tokens.
export const people = pgTable(
  'auth_person',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    name: text('name').notNull(),
    enabled: boolean('enabled').notNull().default(true),
    // Provisioned identity (D68): the source's stable id, the name a login is matched on, and the work address Clew
    // needs to invite the person. Null on rows written before provisioning existed.
    externalId: text('external_id'),
    userName: text('user_name'),
    email: text('email'),
    photos: jsonb('photos').$type<DirectoryPhoto[]>().notNull().default([]),
    phoneNumbers: jsonb('phone_numbers').$type<DirectoryPhone[]>().notNull().default([]),
    // D110: what the source calls the person's work, SCIM's `title`. Optional, shown and searched, never read for
    // authority.
    title: text('title'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    // When `name` last changed after the row was written, null if it never has. A SCIM Group resource shows each
    // member's name, so its time of change is the later of its own and this time among its members (RFC 7643 §3.1;
    // `memberNamesChanged` in the people store). The person's write sets it; a group row is never written for it.
    nameChangedAt: timestamp('name_changed_at', { withTimezone: true }),
  },
  // Unique across the installation, because a login carries no organisation.
  t => [
    // Partial, though nulls never collide: PostgreSQL counts the column of a whole unique index as a key, so an update
    // that changes it needs `FOR UPDATE` and waits for the key-share lock a membership insert holds on the person,
    // while that insert's transaction waits for the person's row lock (S4). A partial index is no such key.
    uniqueIndex('auth_person_external_id')
      .on(t.externalId)
      .where(sql`${t.externalId} is not null`),
    // `userName` without regard to case, RFC 7643's default for it (Keycloak lowercases account names, Entra does
    // not), folded by ICU's root locale whatever the database's own collation: under the locale C a plain `lower`
    // folds only A to Z, and `Åsa` and `åsa` were two people (L13). Compare a user name with this one expression on
    // both sides, as the people store does (`caseless` in its adapter), so that it folds as the index does and the
    // index serves the lookup.
    uniqueIndex('auth_person_user_name').on(sql`lower(${t.userName} collate "und-x-icu")`),
    // Who holds a user name a source sent (`holders` in the people store, D122 item 2) compares the composed form (NFC)
    // on both sides too, so that a name held by a row stored decomposed beside a composed one names nobody; the unique
    // index above does not fold composition and cannot serve that comparison. This index has its expression, so each
    // lookup finds the holders of the names it asks without reading every person in the installation. It is not
    // unique, since a row stored decomposed may stand beside a composed one.
    index('auth_person_user_name_nfc').on(sql`lower(normalize(${t.userName}, NFC) collate "und-x-icu")`),
  ],
);

/** Project portrait availability without selecting the source URLs into browser-facing read models. */
export function personHasPhoto(person: { enabled: SQLWrapper; photos: SQLWrapper } = people) {
  return sql<boolean>`${person.enabled} and jsonb_array_length(${person.photos}) > 0`;
}

export const identityBindings = pgTable(
  'auth_identity_binding',
  {
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
  },
  t => [primaryKey({ columns: [t.issuer, t.subject] }), uniqueIndex('auth_person_issuer').on(t.issuer, t.personId)],
);
export const accessGrants = pgTable(
  'auth_access_grant',
  {
    personId: text('person_id')
      .primaryKey()
      .references(() => people.id),
    unitId: text('unit_id').notNull(),
    unitLabel: text('unit_label').notNull(),
    // D149: whether the person is a manager, which is that somebody reports to them or they lead a unit. It
    // does not say that they lead `unit_id`, the unit they act as: `auth_unit_lead` says which units they lead.
    role: text('role').$type<'manager' | 'employee'>().notNull(),
    capabilities: jsonb('capabilities').$type<string[]>().notNull(),
    version: integer('version').notNull().default(1),
    // D121: the relations to people the person's memberships give by grant (`RELATION_GRANTS`), apart from the
    // capabilities (D118); derived with them.
    relations: jsonb('relations')
      .$type<string[]>()
      .notNull()
      .default(sql`'[]'::jsonb`),
    // D135, D149: every unit the person belongs to or leads, with its label and `manager` where they lead it.
    // Empty only when there is one and it says what `unit_id` and `role` above already say.
    assignments: jsonb('assignments')
      .$type<Array<{ unitId: string; unitLabel: string; role: 'manager' | 'employee' }>>()
      .notNull()
      .default(sql`'[]'::jsonb`),
  },
  t => [check('auth_grant_role', sql`${t.role} IN ('manager', 'employee')`)],
);
// What a provisioner pushes (D68) and what an administrator maps (D85). `auth_access_grant` above is the derived
// projection of these tables: the unit the person acts as (where they are employed), whether they are a manager, their
// units (D135), and the capabilities the person's memberships give, written in the same transaction as the change
// that moves them. Three facts about a person and the organisation are kept in two places and none is worked out from
// another (D149): an employment (`auth_employment`) says which unit the person belongs to and whom they report
// to, and `auth_unit_lead` says which units they lead.
export const units = pgTable('auth_unit', {
  id: text('id').primaryKey(),
  organisationId: text('organisation_id').notNull(),
  label: text('label').notNull(),
});
/**
 * A person's current employments (D114, D147), one row each, in the order the directory sent them. `unitId` is the id
 * the unit's `unit:` group carries. It is checked when the list is written and kept when the unit is removed
 * afterwards, and a unit nobody is placed on has no row in `auth_unit`, so it is no foreign key. `managerId` is the
 * person the employment reports to: a person of the same organisation and never the person themselves, checked when
 * the list is written. A manager who is deactivated or erased afterwards is still named, as other records name them.
 *
 * D159: `externalId` is the directory's own id for the employment, where it sends one: one row of the person at most
 * carries a given id, and Clew does not look for it on anybody else. `primary` is the directory's mark on the person's
 * main employment. The list is written with that one first, so the first row is the main one for every reader, marked
 * or not, and the mark stands only there: on position 0, below which no row stands.
 */
export const employments = pgTable(
  'auth_employment',
  {
    // A person's row is never removed by the product (an erasure clears it and keeps the id); where one is, its
    // employments go with it and nobody keeps it as a manager.
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    unitId: text('unit_id').notNull(),
    externalId: text('external_id'),
    primary: boolean('is_primary').notNull().default(false),
    managerId: text('manager_id').references(() => people.id, { onDelete: 'set null' }),
    title: text('title'),
    employmentType: text('employment_type'),
    startDate: date('start_date', { mode: 'string' }),
    employmentPercentage: doublePrecision('employment_percentage'),
  },
  t => [
    primaryKey({ columns: [t.personId, t.position] }),
    // Who reports to a person is asked by the manager's id.
    index('auth_employment_manager').on(t.managerId),
    // An id names one employment of the person. Most directories send none, and a row without one is no part of it.
    uniqueIndex('auth_employment_external_id')
      .on(t.personId, t.externalId)
      .where(sql`${t.externalId} IS NOT NULL`),
    check('auth_employment_not_own_manager', sql`${t.managerId} IS DISTINCT FROM ${t.personId}`),
    // Positions count from 0, so the row at 0 is the first one read and the only one the mark may stand on.
    check('auth_employment_position_from_zero', sql`${t.position} >= 0`),
    check('auth_employment_primary_first', sql`NOT ${t.primary} OR ${t.position} = 0`),
  ],
);
/**
 * The units a person belongs to (D149), derived in the transaction that moves them: the units of their current
 * employments that the organisation holds, and the units whose `unit:` group they are in, which is how a directory
 * that sends no employments says it. It says nothing of who leads the unit: that is `auth_unit_lead`.
 */
export const assignments = pgTable(
  'auth_assignment',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id),
  },
  t => [primaryKey({ columns: [t.personId, t.unitId] })],
);
/**
 * The units a person leads (D149), derived in the transaction that moves them from the `unit-manager:` groups
 * they are in. Apart from where they belong: someone leads a unit whether or not they are employed on it, and whoever
 * leads a unit answers for it, whoever its people report to.
 */
export const unitLeads = pgTable(
  'auth_unit_lead',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    unitId: text('unit_id')
      .notNull()
      .references(() => units.id),
  },
  t => [
    primaryKey({ columns: [t.personId, t.unitId] }),
    // Who leads a unit is asked by the unit's id.
    index('auth_unit_lead_unit').on(t.unitId),
  ],
);
/**
 * A group as pushed: Clew's id (what a SCIM client addresses), the organisation of the provisioner that pushed it (a
 * client reads and writes its own organisation's groups only), the source's stable `externalId` when the client set
 * one (unique across the installation, since D68's keys are shared vocabulary), and its name as `label` (SCIM's
 * `displayName`). Meaning comes from D68's keys in `externalId` or a mapping row; a group without an external id is a
 * plain group. A `unit:` group is a node of the organisation tree (D99): `parentUnitId` is the unit id of the node above
 * it, null on a root and on every group that is not a `unit:` group. It names a unit id, not a row, because the parent
 * is another pushed group; the SCIM use case checks that it exists, under the tree's lock. `unitIdentifiers` is what
 * other systems know the unit by (D148), as the directory sent them and in its order, empty on every other group: a
 * unit's own attribute, kept on the row a provisioner writes, so a unit nobody is placed on keeps them too.
 */
export const groups = pgTable(
  'auth_group',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    externalId: text('external_id'),
    label: text('label').notNull(),
    parentUnitId: text('parent_unit_id'),
    unitIdentifiers: jsonb('unit_identifiers').$type<UnitIdentifier[]>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    uniqueIndex('auth_group_external_id').on(t.externalId),
    index('auth_group_parent_unit').on(t.parentUnitId),
    // The organisation tree's nodes, its `unit:` groups, by the organisation and the key's prefix (DE-L12): the operator
    // class compares bytes, so `like 'unit:%'` is a range of the index whatever the database's collation.
    index('auth_group_organisation_key').on(t.organisationId, t.externalId.op('text_pattern_ops')),
  ],
);
export const groupMembers = pgTable(
  'auth_group_member',
  {
    groupId: text('group_id')
      .notNull()
      .references(() => groups.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
  },
  t => [primaryKey({ columns: [t.groupId, t.personId] }), index('auth_group_member_person').on(t.personId)],
);
/**
 * D108 item 5: a position of the organisation, a code and a label and nothing else, as a `position:<code>` group pushes
 * it; the label is the group's name. The row follows its group: written when the group is, removed when the group is
 * removed or takes another key. The code is unique within the organisation, and since a group's key is unique across
 * the installation, one organisation holds a code at a time. `id` is the store's own, for what refers to a position.
 */
export const positions = pgTable(
  'auth_position',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    code: text('code').notNull(),
    label: text('label').notNull(),
  },
  t => [uniqueIndex('auth_position_code').on(t.organisationId, t.code)],
);
/**
 * D108 item 5: who holds which position, derived from the person's `position:` memberships in the same transaction as
 * the change that moves them. Tied to the person, not to a placement on a unit; goes with the person or the position.
 */
export const personPositions = pgTable(
  'auth_person_position',
  {
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    positionId: text('position_id')
      .notNull()
      .references(() => positions.id, { onDelete: 'cascade' }),
  },
  t => [primaryKey({ columns: [t.personId, t.positionId] }), index('auth_person_position_position').on(t.positionId)],
);
/** A client that pushes people and groups (D68): the digest of its bearer token, never the token, and the organisation it fills. */
export const provisioners = pgTable(
  'auth_provisioner',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    label: text('label').notNull(),
    tokenDigest: text('token_digest').notNull(),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    /** The last time the provisioner authenticated, written at most once a minute: how an operator sees that pushes arrive. */
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }),
    /** A rotated-out token's digest, which still authenticates until `previousValidUntil`, so a client switches without a gap. */
    previousTokenDigest: text('previous_token_digest'),
    previousValidUntil: timestamp('previous_valid_until', { withTimezone: true }),
  },
  t => [uniqueIndex('auth_provisioner_token_digest').on(t.tokenDigest)],
);
/**
 * D85: a group gives its members a capability. Keyed on the group's external id without a foreign key, so the row
 * outlives a group the source removes and applies again when the same group returns; the capability is one of
 * `CAPABILITIES` in `@clew/contracts`, checked where the row is written. The row belongs to the organisation whose
 * administrator wrote it and applies to that organisation's groups alone (D101): a row left behind by a group that is
 * gone is not picked up by another organisation's group that takes the same id.
 */
export const groupCapabilities = pgTable(
  'auth_group_capability',
  {
    organisationId: text('organisation_id').notNull(),
    groupExternalId: text('group_external_id').notNull(),
    capability: text('capability').notNull(),
  },
  t => [primaryKey({ columns: [t.organisationId, t.groupExternalId, t.capability] })],
);
/**
 * D121: a group gives its members a relation to people by grant (`RELATION_GRANTS` in `@clew/contracts`, today only
 * `registrar`), as a group gives a capability above and kept apart from it, since a capability is no relation to a
 * person (D118). The same rules as `auth_group_capability`: keyed on the group's external id without a foreign key, the
 * relation checked where the row is written, the row its organisation's alone.
 */
export const groupRelations = pgTable(
  'auth_group_relation',
  {
    organisationId: text('organisation_id').notNull(),
    groupExternalId: text('group_external_id').notNull(),
    relation: text('relation').notNull(),
  },
  // Named: the name Postgres would make is longer than its 63 characters and would be cut.
  t => [primaryKey({ name: 'auth_group_relation_pk', columns: [t.organisationId, t.groupExternalId, t.relation] })],
);
export const loginTransactions = pgTable('auth_login_transaction', {
  digest: text('digest').primaryKey(),
  state: text('state').notNull(),
  nonce: text('nonce').notNull(),
  verifier: text('verifier').notNull(),
  returnTo: text('return_to').notNull(),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});
export const sessions = pgTable(
  'auth_session',
  {
    digest: text('digest').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    issuer: text('issuer').notNull(),
    subject: text('subject').notNull(),
    sid: text('sid'),
    clientId: text('client_id').notNull(),
    csrf: text('csrf').notNull(),
    tokens: text('tokens').notNull(),
    tokenExpiresAt: timestamp('token_expires_at', { withTimezone: true }).notNull(),
    refreshClaim: text('refresh_claim'),
    refreshClaimUntil: timestamp('refresh_claim_until', { withTimezone: true }),
    idleExpiresAt: timestamp('idle_expires_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  t => [
    index('auth_session_sid').on(t.issuer, t.clientId, t.sid),
    // A person's most recently active session (D103 item 4): whether they are present for a standing task's run.
    index('auth_session_person').on(t.personId, t.idleExpiresAt),
    check('auth_session_refresh_claim_pair', sql`(${t.refreshClaim} is null) = (${t.refreshClaimUntil} is null)`),
  ],
);
export const authenticationAudit = pgTable('auth_audit', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  actor: text('actor'),
  action: text('action').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
export const logoutReceipts = pgTable(
  'auth_logout_receipt',
  {
    issuer: text('issuer').notNull(),
    jti: text('jti').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  },
  t => [primaryKey({ columns: [t.issuer, t.jti] })],
);

// Threads: the only unit of attention on the page. One row per thread, messages and proposals hang off it.
export const threads = pgTable(
  'thread',
  {
    sourceAuthorization: text('source_authorization'),
    execution: jsonb('execution').$type<ExecutionSummary | null>(),
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    kind: text('kind').$type<'pushed' | 'question'>().notNull(),
    topic: text('topic').notNull(),
    title: text('title').notNull(),
    state: text('state').$type<'open' | 'handled' | 'dismissed'>().notNull().default('open'),
    trigger: jsonb('trigger').$type<Thread['trigger']>().notNull(),
    week: text('week'),
    decisionRevision: integer('decision_revision').notNull().default(0),
    // Generic cards (D1, D12): the connector, a lead sentence, rows with refs, action slots, waiting state and the receipt.
    connector: text('connector').notNull().default('calendar'),
    area: text('area').notNull().default('calendar'),
    summary: text('summary').notNull().default(''),
    items: jsonb('items').$type<ThreadItem[]>().notNull().default([]),
    // The entities a card of Clew's own is about while no row may name them (D97 item 6): never drawn, never read by the assistant.
    subjects: jsonb('subjects').$type<Subject[]>().notNull().default([]),
    // The source's assistant a question conversation was handed to, with the source's own key for it: null for every other thread.
    handover: jsonb('handover').$type<Handover>(),
    // A question conversation asked beside a page (D141): its subject, what it is about and when it was opened as a
    // conversation. Null for every other thread.
    askedBeside: jsonb('asked_beside').$type<AskedBeside>(),
    actions: jsonb('actions').$type<ThreadAction[]>().notNull().default([]),
    waitingOn: text('waiting_on'),
    // D139: the source's offer to say that the next step is someone else's and taken (`hand_on`), and the person's
    // having said so: whom the card waits on since and when. While `handed_on_at` is set, `waiting_on` is theirs.
    handOn: jsonb('hand_on').$type<HandOn>(),
    handedOnTo: text('handed_on_to'),
    handedOnAt: timestamp('handed_on_at', { withTimezone: true }),
    deadline: text('deadline'),
    receipt: jsonb('receipt').$type<Receipt | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    handledAt: timestamp('handled_at', { withTimezone: true }),
    // A reminder the person set brought the card back at this time (D17). Only the day it happened counts.
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    // "Inte nu" (D28): parked in the Inte nu pile until this time, or until something happens in the thread.
    snoozedUntil: timestamp('snoozed_until', { withTimezone: true }),
  },
  t => [
    index('thread_person_state').on(t.personId, t.state, t.createdAt),
    // Alla samtal pages through a person's conversations, the latest activity first (WD-L1).
    index('thread_conversation_recent')
      .on(t.personId, t.updatedAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.kind} = 'question'`),
    check('thread_kind', sql`${t.kind} IN ('pushed', 'question')`),
    // A person's unresolved work, which every read of the stream lists in full (DE-L12): the condition is `UNRESOLVED`
    // of `threads.ts` written out, so the planner sees that the list's condition is the index's.
    index('thread_unresolved')
      .on(t.personId, t.createdAt)
      .where(
        sql`${t.kind} = 'pushed' AND (${t.state} = 'open' OR coalesce(${t.execution}->>'state' IN ('pending','running','unknown','partial','failed'), false))`,
      ),
    // One open pushed thread per topic and person: the scan is idempotent even when two requests race.
    uniqueIndex('thread_open_topic')
      .on(t.personId, t.topic)
      .where(sql`${t.state} = 'open' AND ${t.kind} = 'pushed'`),
    // The cards of one approval in the competence module (D108 item 7), one per manager, are found by their shared topic
    // whatever stream they are in; the index holds that module's cards alone.
    index('thread_competence_topic')
      .on(t.topic)
      .where(sql`${t.connector} = 'competence'`),
    check('thread_state', sql`${t.state} IN ('open', 'handled', 'dismissed')`),
  ],
);
/** A turn whose question may already have reached another system. Keep the reservation across restarts. */
export const handoverTurns = pgTable('handover_turn', {
  turn: text('turn').primaryKey(),
  personId: text('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
});
export const threadMessages = pgTable(
  'thread_message',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    role: text('role').$type<'assistant' | 'user'>().notNull(),
    body: text('body').notNull(),
    // Conversation memory (D12): chips, refs, answer shape, view, draft, tool calls. Null for card messages.
    meta: jsonb('meta').$type<MessageMeta | null>(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // A turn writes its question and its answer at the same instant; the sequence keeps them in the order they were written.
    seq: bigserial('seq', { mode: 'number' }).notNull(),
  },
  t => [
    index('thread_message_thread').on(t.threadId, t.createdAt, t.seq),
    check('thread_message_role', sql`${t.role} IN ('assistant', 'user')`),
    // A question's turn key (WD-L3) is written once: the same question sent again finds its turn, never asks twice.
    uniqueIndex('thread_message_turn')
      .on(sql`(${t.meta}->>'turn')`)
      .where(sql`${t.role} = 'user' AND (${t.meta}->>'turn') IS NOT NULL`),
  ],
);
// The index from entity to cards (D97 item 6): one row per thread and entity its rows (or the thread itself) name, with
// the key as Clew compares it (a person's in lower case). Written by the thread store in the transaction that writes the
// thread's items, gone with the thread. `person_id` is the thread's owner, so "my cards about Anna" is one index lookup.
export const threadSubjects = pgTable(
  'thread_subject',
  {
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    personId: text('person_id').notNull(),
    entity: text('entity').$type<Subject['entity']>().notNull(),
    key: text('key').notNull(),
  },
  t => [
    primaryKey({ columns: [t.threadId, t.entity, t.key] }),
    index('thread_subject_owner').on(t.personId, t.entity, t.key),
    index('thread_subject_entity').on(t.entity, t.key),
  ],
);
// A proposal is the assistant's suggestion; it becomes a calendar event only through the human decision endpoint.
export const proposals = pgTable(
  'proposal',
  {
    id: text('id').primaryKey(),
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    status: text('status')
      .$type<
        | 'proposed'
        | 'confirmed'
        | 'final'
        | 'accepted'
        | 'declined-by-invitee'
        | 'counter'
        | 'undone'
        | 'declined'
        | 'superseded'
      >()
      .notNull()
      .default('proposed'),
    // Whom the proposal invites, by Clew's key (N3): found by it in the team, the round and the reminders whatever their
    // address is now, and by it a co-manager learns the person is booked (M1). No foreign key, as `thread_subject`
    // names a person. The address and the name are what the proposal was drawn with: the invitation goes there and the
    // replies are matched on it.
    participantId: text('participant_id').notNull(),
    participantEmail: text('participant_email').notNull(),
    participantName: text('participant_name').notNull(),
    start: timestamp('start', { withTimezone: true }).notNull(),
    end: timestamp('end', { withTimezone: true }).notNull(),
    eventUid: text('event_uid'),
    eventRef: text('event_ref'),
    eventRevision: text('event_revision'),
    // The id every copy of the invitation's meeting carries (iCalendar's UID, Graph's iCalUId), read back from the
    // organiser's copy when it was sent: where Clew's uid is on that copy alone, the invitee's copy is known by it.
    eventIcalUid: text('event_ical_uid'),
    confirmedAt: timestamp('confirmed_at', { withTimezone: true }),
    undoUntil: timestamp('undo_until', { withTimezone: true }),
    // The approved decision that last took this proposal (M1): while that execution may still send the invitation (being
    // sent, waiting to be sent, or sent with its result unknown, inside the approval's 24 hours), another manager's
    // confirmation of the same person in the round is refused. Only that execution's state is read; no foreign key, as
    // `participant_id` has none.
    executionId: text('execution_id'),
    // Follow-ups to the invitee (D30): how many were sent and when the last one went.
    reminders: integer('reminders').notNull().default(0),
    remindedAt: timestamp('reminded_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    index('proposal_thread').on(t.threadId),
    index('proposal_person_status').on(t.personId, t.status),
    index('proposal_participant_status').on(t.participantId, t.status),
    check(
      'proposal_status',
      sql`${t.status} IN ('proposed', 'confirmed', 'final', 'accepted', 'declined-by-invitee', 'counter', 'undone', 'declined', 'superseded')`,
    ),
    check('proposal_interval', sql`${t.end} > ${t.start}`),
  ],
);
// Every mutation writes its audit row in the same transaction. Metadata only: no event titles or participant names.
export const audit = pgTable(
  'audit',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    actor: text('actor').notNull(),
    action: text('action').notNull(),
    subject: text('subject').notNull(),
    details: jsonb('details').$type<Record<string, unknown>>().notNull().default({}),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    index('audit_subject').on(t.subject, t.createdAt),
    // What the assistant did for a person (D176 items 8 and 9), the newest first: the rows of its three actors
    // (`ASSISTANT_ACTORS` in `apps/server/src/threads/domain.ts`) by the person they name as `owner`. The activity's read
    // writes the same three actors out, so the planner sees that its condition is the index's.
    index('audit_assistant_owner')
      .on(sql`(${t.details} ->> 'owner')`, t.createdAt.desc().nullsFirst(), t.id.desc().nullsFirst())
      .where(sql`${t.actor} IN ('assistant:turn', 'assistant:reminder', 'assistant:task')`),
  ],
);
// The scheduler's jobs (D15): a nightly scan and a timer per undo window. The durable engine runs them since D85; the
// status value `temporal` is the engine owner's historical name (see jobs.ts).
export const jobs = pgTable(
  'job',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>().notNull().default({}),
    runAt: timestamp('run_at', { withTimezone: true }).notNull(),
    status: text('status')
      .$type<'due' | 'running' | 'done' | 'failed' | 'temporal' | 'dispatched' | 'executing' | 'legacy-running'>()
      .notNull()
      .default('temporal'),
    dispatchAttempt: integer('dispatch_attempt').notNull().default(0),
    nextAttemptAt: timestamp('next_attempt_at', { withTimezone: true }).notNull().defaultNow(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    attempts: integer('attempts').notNull().default(0),
    lastError: text('last_error'),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    index('job_due').on(t.status, t.runAt),
    check(
      'job_status',
      sql`${t.status} IN ('due', 'running', 'done', 'failed', 'temporal', 'dispatched', 'executing', 'legacy-running')`,
    ),
  ],
);

// Connectors registered by an administrator (D23). One row per connector service; the secret is a sealed envelope
// (auth-crypto, purpose `connector:secret:<id>`), the manifest is the last valid one so the page works while the
// service is down. A bundled connector (Clew's own process: people, the calendar, search; D61) gets a
// row at boot with `bundled` true and no url or secret, so an audience and the switches govern it the same way.
export type { ConnectorAudience, ConnectorHealth };
export const connectors = pgTable(
  'connector',
  {
    id: text('id').primaryKey(),
    registrationId: uuid('registration_id').notNull().defaultRandom(),
    bundled: boolean('bundled').notNull().default(false),
    url: text('url'),
    secret: text('secret'),
    secretChangedAt: timestamp('secret_changed_at', { withTimezone: true }).notNull().defaultNow(),
    state: text('state').$type<'draft' | 'enabled' | 'disabled'>().notNull().default('draft'),
    audience: jsonb('audience').$type<ConnectorAudience>().notNull().default({ mode: 'all' }),
    scanEnabled: boolean('scan_enabled').notNull().default(true),
    toolsEnabled: boolean('tools_enabled').notNull().default(true),
    // The one connector that gives Clew its shared header (D88), chosen by an administrator; at most one row, which the
    // partial unique index below holds as well as the use case.
    headerHolder: boolean('header_holder').notNull().default(false),
    // Per capability: the narrowing switches, `menu: true` when its view is in the menu (D40), `row: true` when that
    // view stands in the row under the header (D152), on the assistants profile's listing read `consult: true` when
    // its assistants may be consulted without the person being asked first (D177 item 9), and on a read that answers
    // rows `compute: true` when its answers may be handed to the workbench to be computed on (D176 item 5).
    capabilities: jsonb('capabilities')
      .$type<
        Record<
          string,
          {
            enabled?: false;
            model?: false;
            menu?: true;
            row?: true;
            consult?: true;
            compute?: true;
            alone?: true;
            mandateKinds?: MandateKind[];
            mandateRevision?: string;
          }
        >
      >()
      .notNull()
      .default({}),
    // Per area: `figure: false` when the administrator switched the area's figure off on Hem (D54).
    areas: jsonb('areas').$type<Record<string, { figure?: false }>>().notNull().default({}),
    // The manifest an administrator approved: the only one the registry registers (D144).
    manifest: jsonb('manifest').$type<unknown>(),
    manifestAt: timestamp('manifest_at', { withTimezone: true }),
    // What the service serves when it differs from the approved one, and since when: never live until approved (D144).
    offered: jsonb('manifest_offered').$type<unknown>(),
    offeredAt: timestamp('manifest_offered_at', { withTimezone: true }),
    health: jsonb('health')
      .$type<ConnectorHealth>()
      .notNull()
      .default({ status: 'untested', at: '1970-01-01T00:00:00.000Z' }),
    // What an administrator gave for the settings the manifest declares (D167), by the setting's key: the value, plain
    // or, with `sealed`, a sealed envelope (auth-crypto, purpose `connector:setting:<id>:<key>`), and when it was given.
    // `settingsRevision` names the set as it stands: Clew sends it on every call, and the connector asks for the
    // values when it holds another. Null until the first save.
    settings: jsonb('settings')
      .$type<Record<string, { value: string; sealed?: true; at: string }>>()
      .notNull()
      .default({}),
    settingsRevision: text('settings_revision'),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
    // The system's place in the registration order (D71): the lowest one free when the row was added, so its mark keeps
    // its hue when another system is removed. Null on a bundled row: Clew's own systems are the house and have no hue.
    ordinal: integer('ordinal'),
  },
  t => [
    check('connector_state', sql`${t.state} IN ('draft', 'enabled', 'disabled')`),
    check('connector_id', sql`${t.id} ~ '^[a-z][a-z0-9-]*$'`),
    // A remote connector has an address and a secret; a bundled one has neither.
    check('connector_remote', sql`${t.bundled} OR (${t.url} IS NOT NULL AND ${t.secret} IS NOT NULL)`),
    // One holder of the shared header (D88): a second row with the flag is refused by the database, not only by the use case.
    uniqueIndex('connector_header_holder_one')
      .on(t.headerHolder)
      .where(sql`${t.headerHolder}`),
  ],
);

// Model providers and models (D24). A provider is one OpenAI-compatible endpoint; its key is a sealed envelope
// (auth-crypto, purpose `provider:key:<id>`) or null for a local endpoint that needs none. A model is one id on that
// endpoint with a Swedish name, an audience of the connector's shape, an on/off state and the installation's default
// flag (at most one row, enforced by the partial unique index). `model_choice` is a person's own pick in the composer.
export type { ProviderHealth };
export const modelProviders = pgTable(
  'model_provider',
  {
    id: text('id').primaryKey(),
    title: text('title').notNull(),
    baseUrl: text('base_url').notNull(),
    apiKey: text('api_key'),
    keyChangedAt: timestamp('key_changed_at', { withTimezone: true }),
    health: jsonb('health')
      .$type<ProviderHealth>()
      .notNull()
      .default({ status: 'untested', at: '1970-01-01T00:00:00.000Z' }),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  },
  t => [check('model_provider_id', sql`${t.id} ~ '^[a-z][a-z0-9-]*$'`)],
);
export const models = pgTable(
  'model',
  {
    id: text('id').primaryKey(),
    providerId: text('provider_id')
      .notNull()
      .references(() => modelProviders.id),
    model: text('model').notNull(),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    state: text('state').$type<'enabled' | 'disabled'>().notNull().default('disabled'),
    audience: jsonb('audience').$type<ConnectorAudience>().notNull().default({ mode: 'all' }),
    isDefault: boolean('is_default').notNull().default(false),
    tools: boolean('tools').notNull().default(true),
    reasoning: text('reasoning').$type<'provider-default' | 'none'>().notNull().default('provider-default'),
    createdBy: text('created_by').notNull(),
    updatedBy: text('updated_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
    version: integer('version').notNull().default(1),
  },
  t => [
    check('model_id', sql`${t.id} ~ '^[a-z][a-z0-9-]*$'`),
    check('model_state', sql`${t.state} IN ('enabled', 'disabled')`),
    check('model_reasoning', sql`${t.reasoning} IN ('provider-default', 'none')`),
    index('model_by_provider').on(t.providerId),
    // One default per installation: a second row with the flag is refused by the database, not only by the use case.
    uniqueIndex('model_one_default')
      .on(t.isDefault)
      .where(sql`${t.isDefault}`),
  ],
);
export const modelChoices = pgTable('model_choice', {
  personId: text('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  // A removed model takes every pick of it along; the person falls back to the default.
  modelId: text('model_id')
    .notNull()
    .references(() => models.id, { onDelete: 'cascade' }),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const connectorSigningKey = pgTable(
  'connector_signing_key',
  {
    id: text('id').primaryKey(),
    kid: text('kid').notNull(),
    sealed: text('sealed').notNull(),
    previous: jsonb('previous').$type<Array<{ key: Record<string, unknown>; until: string }>>().notNull().default([]),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [check('connector_signing_singleton', sql`${t.id} = 'installation'`)],
);

// Approved intent is durable before dispatch. Payload/result contain source data and are sealed by the adapter.
export const executions = pgTable(
  'execution',
  {
    presentation: jsonb('presentation').$type<{
      threadId: string;
      version: string;
      actionId: string;
      newTitle?: string;
      decisionRevision?: number;
      // The server decided it for the assistant under an administrator's rule (D176 item 8); absent for a person's.
      by?: 'assistant';
      // On an undo: the decision it takes back was the assistant's, so the item is not opened again.
      undoes?: 'assistant';
    } | null>(),
    id: text('id').primaryKey(),
    decisionId: text('decision_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    principal: text('principal').notNull(),
    unitId: text('unit_id').notNull(),
    authorizationVersion: text('authorization_version').notNull(),
    connector: text('connector').notNull(),
    operation: text('operation').notNull(),
    digest: text('digest').notNull(),
    payload: text('payload').notNull(),
    safety: jsonb('safety').notNull(),
    result: text('result'),
    compensates: text('compensates'),
    state: text('state').notNull().default('pending'),
    reason: text('reason'),
    attempt: integer('attempt').notNull().default(0),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    dispatchedAt: timestamp('dispatched_at', { withTimezone: true }),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    // The person's own signed-in sessions behind a write on a connector that acts as them (D26), sealed by the adapter:
    // the one that approved it (dispatch, replay, read-back) and the one that last asked to check it (read-back only).
    approvingSession: text('approving_session'),
    checkingSession: text('checking_session'),
    // The person a started action is about (D122): the payload's `param` holds the user name they had when it was
    // decided, and dispatch checks that it still names them. Null for every other execution.
    subject: jsonb('subject').$type<{ param: string; personId: string } | null>(),
  },
  t => [
    uniqueIndex('execution_decision').on(t.personId, t.decisionId),
    index('execution_person').on(t.personId, t.createdAt),
    check('execution_state', sql`${t.state} IN ('pending', 'running', 'succeeded', 'partial', 'failed', 'unknown')`),
  ],
);
/** A job (D55): one approval over several steps, each its own execution row or a watch; `steps` is sealed like a payload. One row per (person, decision). */
export const executionJobs = pgTable(
  'execution_job',
  {
    id: text('id').primaryKey(),
    decisionId: text('decision_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    principal: text('principal').notNull(),
    unitId: text('unit_id').notNull(),
    authorizationVersion: text('authorization_version').notNull(),
    digest: text('digest').notNull(),
    steps: text('steps').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [
    uniqueIndex('execution_job_decision').on(t.personId, t.decisionId),
    index('execution_job_person').on(t.personId, t.createdAt),
  ],
);
/** An administrator's binding of a follower to a fact kind (D55): connector governance in the database (D23), default deny. */
export const followBindings = pgTable(
  'follow_binding',
  {
    id: text('id').primaryKey(),
    kind: text('kind').notNull(),
    capability: text('capability').notNull(),
    audience: jsonb('audience').$type<ConnectorAudience>().notNull(),
    within: text('within'),
    enabled: boolean('enabled').notNull().default(true),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [index('follow_binding_kind').on(t.kind)],
);
export const dispatchOutbox = pgTable(
  'dispatch_outbox',
  {
    id: text('id').primaryKey(),
    executionId: text('execution_id')
      .notNull()
      .references(() => executions.id),
    attempt: integer('attempt').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  t => [index('dispatch_outbox_due').on(t.nextAt)],
);
/** A watch step's timer intent (D55 item 5, D47): the step's absolute check times and window's end, committed with the job and delivered once to the `jobWatch` workflow. The times are not approved content, so the row is plain. */
export const watchIntents = pgTable(
  'watch_intent',
  {
    id: text('id').primaryKey(),
    jobId: text('job_id')
      .notNull()
      .references(() => executionJobs.id),
    stepId: text('step_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id),
    generation: integer('generation').notNull().default(1),
    checks: jsonb('checks').$type<string[]>().notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    attempt: integer('attempt').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    lastError: text('last_error'),
  },
  t => [index('watch_intent_due').on(t.nextAt), index('watch_intent_job').on(t.jobId)],
);

// Transactional invalidation counters. They carry no source payload and are read by every BFF instance.
export const personChanges = pgTable('person_change', {
  personId: text('person_id').primaryKey(),
  content: bigint('content', { mode: 'number' }).notNull().default(0),
  policy: bigint('policy', { mode: 'number' }).notNull().default(0),
});
export const policyChanges = pgTable('policy_change', {
  id: text('id').primaryKey(),
  revision: bigint('revision', { mode: 'number' }).notNull().default(0),
});
/**
 * The change signals (D46): deferred constraint triggers, hand-written in migrations, which a generated migration knows
 * nothing of, so a migration that recreates a table here must make its trigger again. A table the browser draws has one,
 * and every other table is in `unsignalledTables` with the reason; `tests/db/postgres-changes.test.ts` holds the
 * database to both lists, trigger by trigger, so a new table is classified before it lands. What each function moves:
 *
 * - `clew_content_changed`: the content counter of the row's `person_id`.
 * - `clew_people_changed`: the content counter of every person the columns named as its arguments hold, before and
 *   after the change, in id order, so a person taken off a row sees it go.
 * - `clew_boarding_changed`: the same for a boarding plan's people (its person, buddy, starter and holders), besides a
 *   row's own owner and who marked it done.
 * - `clew_person_policy_changed`: the person's policy counter, which makes the browser read everything again.
 * - `clew_connector_policy_changed`: the installation's policy counter, unless only the columns its arguments name changed.
 * - `clew_shared_changed`: the installation-wide content counter its first argument names, at most once a transaction,
 *   unless only the columns its further arguments name changed. A counter is a sequence of its own,
 *   `content_change_<id>` (migration 0090, hand-written as these triggers are), moved by `nextval`, which no transaction
 *   holds a lock on, so a provisioner's parallel requests never queue on it. `SHARED_CONTENT` in
 *   `apps/server/src/shared-content.ts` says whose revision folds each counter in.
 * - `clew_aimed_changed`: a row aimed at one person, by the column its second argument names, moves that person's
 *   content counter, the old row's and the new row's; a row aimed at no one person moves the installation counter its
 *   first argument names, as `clew_shared_changed` does.
 *
 * A column added later counts unless it is named as not drawn, so most columns need no change here; a new column naming
 * a person who should see the row is added to its table's arguments.
 */
export const changeSignals: ReadonlyArray<{ table: string; trigger: string; fn: string; args?: readonly string[] }> = [
  { table: 'thread', trigger: 'thread_content_changed', fn: 'clew_content_changed' },
  { table: 'execution', trigger: 'execution_content_changed', fn: 'clew_content_changed' },
  { table: 'execution_job', trigger: 'execution_job_content_changed', fn: 'clew_content_changed' },
  { table: 'proposal', trigger: 'proposal_content_changed', fn: 'clew_content_changed' },
  { table: 'timer_intent', trigger: 'timer_content_changed', fn: 'clew_content_changed' },
  { table: 'refresh_request', trigger: 'refresh_content_changed', fn: 'clew_content_changed' },
  { table: 'attention_delivery', trigger: 'delivery_content_changed', fn: 'clew_content_changed' },
  { table: 'followup_policy', trigger: 'followup_content_changed', fn: 'clew_content_changed' },
  { table: 'model_choice', trigger: 'model_choice_content_changed', fn: 'clew_content_changed' },
  // A person's stars (D178): what "Mina verktyg" on their Start and the stars on an entrance's cards draw.
  { table: 'entrance_star', trigger: 'entrance_star_content_changed', fn: 'clew_content_changed' },
  // The assistant's reminders and notes for a person (D176 item 9): what the person's own list of them draws.
  { table: 'assistant_task', trigger: 'assistant_task_content_changed', fn: 'clew_content_changed' },
  { table: 'assistant_note', trigger: 'assistant_note_content_changed', fn: 'clew_content_changed' },
  // The person's switch that stops new notes (D176 item 9), which their page of notes draws.
  { table: 'assistant_memory', trigger: 'assistant_memory_content_changed', fn: 'clew_content_changed' },
  { table: 'assistant_mandate', trigger: 'assistant_mandate_content_changed', fn: 'clew_content_changed' },
  {
    table: 'competence_holding',
    trigger: 'competence_holding_content_changed',
    fn: 'clew_people_changed',
    args: ['person_id', 'registered_by', 'decided_by', 'validated_by', 'revoked_by'],
  },
  {
    table: 'talk',
    trigger: 'talk_content_changed',
    fn: 'clew_people_changed',
    args: ['employee_id', 'held_by', 'booked_by'],
  },
  {
    table: 'talk_commitment',
    trigger: 'talk_commitment_content_changed',
    fn: 'clew_people_changed',
    args: ['employee_id', 'owner_id', 'created_by', 'done_by'],
  },
  {
    table: 'dialogue_activity',
    trigger: 'dialogue_activity_content_changed',
    fn: 'clew_people_changed',
    args: ['owner_id', 'created_by', 'done_by'],
  },
  {
    table: 'dialogue_assessment',
    trigger: 'dialogue_assessment_content_changed',
    fn: 'clew_people_changed',
    args: ['author_id'],
  },
  { table: 'dialogue_note', trigger: 'dialogue_note_content_changed', fn: 'clew_people_changed', args: ['author_id'] },
  { table: 'boarding_plan', trigger: 'boarding_plan_content_changed', fn: 'clew_boarding_changed' },
  { table: 'boarding_plan_holder', trigger: 'boarding_plan_holder_content_changed', fn: 'clew_boarding_changed' },
  { table: 'boarding_item', trigger: 'boarding_item_content_changed', fn: 'clew_boarding_changed' },
  { table: 'auth_person', trigger: 'person_policy_changed', fn: 'clew_person_policy_changed' },
  { table: 'auth_access_grant', trigger: 'grant_policy_changed', fn: 'clew_person_policy_changed' },
  {
    table: 'connector',
    trigger: 'connector_policy_changed',
    fn: 'clew_connector_policy_changed',
    // What only Administration › Anslutna system draws (the `connectors` counter), and who changed it when.
    args: [
      'health',
      'manifest_offered',
      'manifest_offered_at',
      'manifest_at',
      'secret_changed_at',
      'created_by',
      'updated_by',
      'created_at',
      'updated_at',
      'version',
      // D167: the values decide what the connector answers with, never who may see it.
      'settings',
      'settings_revision',
    ],
  },
  // Everyone's revision folds these in.
  { table: 'talk_round', trigger: 'talk_round_changed', fn: 'clew_shared_changed', args: ['talk-round'] },
  // The year plan's entries (D168): what a manager's Hem and year are drawn from.
  { table: 'year_plan_entry', trigger: 'year_plan_entry_changed', fn: 'clew_shared_changed', args: ['year-plan'] },
  // What a person's own model menu draws (its name, description, state, audience and the default): not the model the
  // provider runs, its tools or reasoning, or who changed it when. A provider draws nothing there; its models do.
  {
    table: 'model',
    trigger: 'model_menu_changed',
    fn: 'clew_shared_changed',
    args: [
      'model-menu',
      'model',
      'tools',
      'reasoning',
      'created_by',
      'updated_by',
      'created_at',
      'updated_at',
      'version',
    ],
  },
  {
    table: 'competence_type',
    trigger: 'competence_type_changed',
    fn: 'clew_shared_changed',
    args: ['competence-catalogue'],
  },
  // A requirement of a position or a unit is the catalogue's; one of a single person reaches that person alone.
  {
    table: 'competence_requirement',
    trigger: 'competence_requirement_changed',
    fn: 'clew_aimed_changed',
    args: ['competence-catalogue', 'person_id'],
  },
  {
    table: 'competence_share_target',
    trigger: 'competence_share_target_changed',
    fn: 'clew_shared_changed',
    args: ['competence-catalogue'],
  },
  { table: 'dialogue_area', trigger: 'dialogue_area_changed', fn: 'clew_shared_changed', args: ['dialogue-setup'] },
  {
    table: 'dialogue_question',
    trigger: 'dialogue_question_changed',
    fn: 'clew_shared_changed',
    args: ['dialogue-setup'],
  },
  // Those who hold `admin.connectors`: Administration › Modeller, every change to a provider or a model, a key, a test's
  // health and who changed it included.
  { table: 'model_provider', trigger: 'model_provider_changed', fn: 'clew_shared_changed', args: ['models'] },
  { table: 'model', trigger: 'model_changed', fn: 'clew_shared_changed', args: ['models'] },
  // Those who hold `admin.connectors`: a check's health and an offered manifest, besides what the policy counter moves.
  { table: 'connector', trigger: 'connector_changed', fn: 'clew_shared_changed', args: ['connectors'] },
  { table: 'follow_binding', trigger: 'follow_binding_changed', fn: 'clew_shared_changed', args: ['connectors'] },
  // Those who hold `admin.competence`: Administration › Kompetens › Källor. A lease renewed between pages draws nothing.
  {
    table: 'competence_source',
    trigger: 'competence_source_changed',
    fn: 'clew_shared_changed',
    args: ['competence-source', 'lease_until'],
  },
  {
    table: 'competence_source_mapping',
    trigger: 'competence_source_mapping_changed',
    fn: 'clew_shared_changed',
    args: ['competence-source'],
  },
  // Those who hold `admin.boarding`: the layers plans are assembled from.
  { table: 'boarding_layer', trigger: 'boarding_layer_changed', fn: 'clew_shared_changed', args: ['boarding-layers'] },
  {
    table: 'boarding_layer_item',
    trigger: 'boarding_layer_item_changed',
    fn: 'clew_shared_changed',
    args: ['boarding-layers'],
  },
  // Those who hold `admin.appearance`. Every other browser reads the appearance when it loads the page.
  {
    table: 'installation_appearance',
    trigger: 'installation_appearance_changed',
    fn: 'clew_shared_changed',
    args: ['appearance'],
  },
  // Everyone (D178): an entrance made, published, given other editors or removed changes what a reader's page and the
  // places entrances are reached from draw. A change of the draft alone draws nothing for a reader, so it moves nothing;
  // its editors' pages read the draft again when opened, and a stale change is refused by its revision.
  {
    table: 'entrance',
    trigger: 'entrance_changed',
    fn: 'clew_shared_changed',
    args: ['entrances', 'draft', 'draft_revision', 'updated_at'],
  },
  // Those who hold `admin.users`: the organisation as provisioned and mapped, once a transaction however many rows it
  // writes. SCIM has no bulk request, so a push of ten thousand people is ten thousand transactions and as many moves,
  // which take no lock that one of them holds to its commit. A person's own access moves with their grant, and a
  // provisioner's last request draws nothing new.
  {
    table: 'auth_person',
    trigger: 'auth_person_changed',
    fn: 'clew_shared_changed',
    args: ['organisation', 'updated_at'],
  },
  { table: 'auth_unit', trigger: 'auth_unit_changed', fn: 'clew_shared_changed', args: ['organisation'] },
  {
    table: 'auth_group',
    trigger: 'auth_group_changed',
    fn: 'clew_shared_changed',
    args: ['organisation', 'updated_at'],
  },
  {
    table: 'auth_group_member',
    trigger: 'auth_group_member_changed',
    fn: 'clew_shared_changed',
    args: ['organisation'],
  },
  { table: 'auth_assignment', trigger: 'auth_assignment_changed', fn: 'clew_shared_changed', args: ['organisation'] },
  { table: 'auth_unit_lead', trigger: 'auth_unit_lead_changed', fn: 'clew_shared_changed', args: ['organisation'] },
  // An employment is written with its person, whose signal leaves out the time of change that moves with it: a new
  // title or another manager named is a change of the employment's row alone (D147), so the table signals for itself.
  { table: 'auth_employment', trigger: 'auth_employment_changed', fn: 'clew_shared_changed', args: ['organisation'] },
  { table: 'auth_position', trigger: 'auth_position_changed', fn: 'clew_shared_changed', args: ['organisation'] },
  {
    table: 'auth_person_position',
    trigger: 'auth_person_position_changed',
    fn: 'clew_shared_changed',
    args: ['organisation'],
  },
  {
    table: 'auth_group_capability',
    trigger: 'auth_group_capability_changed',
    fn: 'clew_shared_changed',
    args: ['organisation'],
  },
  {
    table: 'auth_group_relation',
    trigger: 'auth_group_relation_changed',
    fn: 'clew_shared_changed',
    args: ['organisation'],
  },
  {
    table: 'auth_provisioner',
    trigger: 'auth_provisioner_changed',
    fn: 'clew_shared_changed',
    args: ['organisation', 'last_seen_at'],
  },
];
/** The tables with no change signal, and why: none is drawn by the browser except through a row that has one. */
export const unsignalledTables: Readonly<Record<string, string>> = {
  thread_message: 'written with its thread, whose updated_at moves',
  handover_turn: 'reserves an external question before delivery; a completed answer is drawn through its thread',
  thread_subject: "an index of a thread's rows, written with the thread",
  audit: 'written in the transaction of the change it records, which has its own signal',
  auth_audit: 'a log of sign-ins and provisioning; no page follows it as it grows',
  competence_read_log: 'a log of reads; signalling it would make every read notify its own reader',
  competence_retention: "drawn by no page; an operator's setting",
  competence_erasure: "the erasure engine's state, drawn by no page",
  auth_session: 'changes with every sign-in and token refresh; the people pages read it again when opened',
  auth_identity_binding: 'changes with a first sign-in; the people pages read it again when opened',
  auth_login_transaction: 'a sign-in under way',
  auth_logout_receipt: 'a sign-out under way',
  attention_day: "the attention budget's counter; the deliveries it admits are signalled",
  work_occurrence: 'the source occurrence behind a thread, drawn through the thread',
  watch_intent: "a watch step's timer, drawn through its job's thread",
  dispatch_outbox: 'the dispatch queue of an execution, drawn through the execution',
  job: 'scheduled work, drawn through what it changes',
  connector_signing_key: 'key material, never drawn',
  assistant_mandate_use: 'the grant bound to an execution, drawn through the execution',
  person_change: 'a change counter',
  policy_change: 'a change counter',
};
type ChangeSignal = (typeof changeSignals)[number];
/** The installation counter a signal moves, by its first argument; undefined for a signal that moves none. */
export const sharedCounterOf = (signal: ChangeSignal) =>
  signal.fn === 'clew_shared_changed' || signal.fn === 'clew_aimed_changed' ? signal.args?.[0] : undefined;
/** The columns a signal's arguments name: every argument after the counter, if it moves one. */
export const signalColumns = (signal: ChangeSignal) =>
  (sharedCounterOf(signal) === undefined ? (signal.args ?? []) : (signal.args ?? []).slice(1)) as readonly string[];
// Desired timer state is also its coalesced outbox: acknowledgement is fenced by
// generation, state and delivery attempt. No source payload enters a workflow.
export const timerIntents = pgTable(
  'timer_intent',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    kind: text('kind').notNull(),
    generation: integer('generation').notNull(),
    unitId: text('unit_id').notNull(),
    authorizationVersion: text('authorization_version').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    state: text('state').notNull(),
    reason: text('reason'),
    deliveredGeneration: integer('delivered_generation'),
    deliveredState: text('delivered_state'),
    attempt: integer('attempt').notNull().default(0),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
  },
  t => [
    index('timer_intent_due').on(t.nextAt),
    check('timer_intent_state', sql`${t.state} IN ('active', 'cancelled', 'fired', 'blocked')`),
    uniqueIndex('timer_intent_slot').on(t.threadId, t.kind),
  ],
);

export const followupPolicies = pgTable(
  'followup_policy',
  {
    threadId: text('thread_id')
      .primaryKey()
      .references(() => threads.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    unitId: text('unit_id').notNull(),
    authorizationVersion: text('authorization_version').notNull(),
    executionId: text('execution_id').notNull(),
    proposalIds: jsonb('proposal_ids').$type<string[]>().notNull(),
    maxReminders: integer('max_reminders').notNull(),
    afterWorkdays: integer('after_workdays').notNull(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    state: text('state').$type<'active' | 'blocked' | 'cancelled' | 'finished'>().notNull(),
    reason: text('reason'),
  },
  t => [check('followup_bounds', sql`${t.maxReminders} BETWEEN 1 AND 2 AND ${t.afterWorkdays} >= 2`)],
);

export const refreshRequests = pgTable(
  'refresh_request',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    connector: text('connector').notNull(),
    assignment: text('assignment').notNull(),
    authorizationVersion: text('authorization_version').notNull(),
    state: text('state').notNull(),
    attempt: integer('attempt').notNull().default(0),
    requestedAt: timestamp('requested_at', { withTimezone: true }).notNull(),
    nextAt: timestamp('next_at', { withTimezone: true }).notNull(),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    lastSuccess: timestamp('last_success', { withTimezone: true }),
    observedAt: timestamp('observed_at', { withTimezone: true }),
    error: text('error'),
    // The signed-in session that last asked for this refresh, sealed by the adapter: what a scan of a connector that acts
    // as the person runs with while it is active (D26). Null when no session asked since the last request without one.
    session: text('session'),
  },
  // By person for the statuses every read of the stream asks for (DE-L12), and by when the next is due for the worker.
  t => [index('refresh_due').on(t.nextAt), index('refresh_person').on(t.personId, t.connector)],
);
export const workOccurrences = pgTable(
  'work_occurrence',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    connector: text('connector').notNull(),
    assignment: text('assignment').notNull(),
    sourceKey: text('source_key').notNull(),
    period: text('period').notNull(),
    revision: text('revision').notNull(),
    observedAt: timestamp('observed_at', { withTimezone: true }).notNull(),
    sourceState: text('source_state').notNull(),
    disposition: text('disposition').notNull(),
    threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
    legacy: boolean('legacy').notNull(),
  },
  t => [index('occurrence_scope').on(t.personId, t.connector, t.assignment), index('occurrence_thread').on(t.threadId)],
);

export const attentionDays = pgTable('attention_day', {
  id: text('id').primaryKey(),
  personId: text('person_id')
    .notNull()
    .references(() => people.id, { onDelete: 'cascade' }),
  used: integer('used').notNull(),
  bucket: text('bucket').notNull(),
  dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
});

export const deliveries = pgTable(
  'attention_delivery',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    threadId: text('thread_id')
      .notNull()
      .references(() => threads.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'automatic' | 'reminder'>().notNull(),
    batch: text('batch').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }).notNull(),
    state: text('state').$type<'waiting' | 'ready' | 'claimed'>().notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
  },
  // A person's deliveries ready to be shown, without reading the claimed ones of every earlier day, and a batch's, which
  // its release and a claim read (DE-L12).
  t => [index('delivery_person_state').on(t.personId, t.state, t.dueAt), index('delivery_batch').on(t.batch, t.state)],
);

// The installation's appearance (D98): one row for the whole installation, `installation`, absent until an
// administrator saves; the store contract's Postgres run writes rows of its own beside it and removes them. The
// theme is the normalised colours of an uploaded theme file, never the file; a logo image is its bytes in base64, at
// most 256 kB each, served from Clew's own origin. `revision` rises with every save and is what a browser's cached copy
// and a logo's address are compared by.
export const installationAppearance = pgTable(
  'installation_appearance',
  {
    id: text('id').primaryKey(),
    revision: integer('revision').notNull(),
    // The installation's name (D98 as amended 2026-11-24); null until an administrator names it.
    name: text('name'),
    theme: jsonb('theme').$type<InstallationTheme>(),
    logoAlt: text('logo_alt'),
    logoLightType: text('logo_light_type').$type<LogoMediaType>(),
    logoLight: text('logo_light'),
    logoDarkType: text('logo_dark_type').$type<LogoMediaType>(),
    logoDark: text('logo_dark'),
    updatedBy: text('updated_by').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [
    check(
      'installation_appearance_logo',
      sql`(${t.logoLight} IS NULL) = (${t.logoAlt} IS NULL) AND (${t.logoLight} IS NULL) = (${t.logoLightType} IS NULL) AND (${t.logoDark} IS NULL) = (${t.logoDarkType} IS NULL) AND (${t.logoDark} IS NULL OR ${t.logoLight} IS NOT NULL)`,
    ),
  ],
);
// Audience entrances (D178): one row per entrance, installation-wide as the appearance is, with its document twice, the
// draft its editors change and the published one its readers get (`EntranceDocument` in `@clew/contracts/entrances`),
// and a revision of each: the published revision is the draft revision that was published, so the draft differs from
// what is published unless the two are equal. Editors are an audience of units, groups and roles; nothing about a person
// is kept here, not even who changed what, which the audit rows say.
export const entrances = pgTable(
  'entrance',
  {
    id: text('id').primaryKey(),
    // The address name: the reader's page is `/entrances/<slug>`.
    slug: text('slug').notNull(),
    draft: jsonb('draft').$type<EntranceDocument>().notNull(),
    draftRevision: integer('draft_revision').notNull(),
    published: jsonb('published').$type<EntranceDocument>(),
    publishedRevision: integer('published_revision'),
    editors: jsonb('editors').$type<ConnectorAudience>().notNull(),
    // Publishing is kept to those who hold `admin.entrances` (D178 item 6).
    publishKept: boolean('publish_kept').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    publishedAt: timestamp('published_at', { withTimezone: true }),
  },
  t => [
    uniqueIndex('entrance_slug').on(t.slug),
    check(
      'entrance_published',
      sql`(${t.published} IS NULL) = (${t.publishedRevision} IS NULL) AND (${t.published} IS NULL) = (${t.publishedAt} IS NULL)`,
    ),
    check(
      'entrance_revisions',
      sql`${t.draftRevision} >= 1 AND (${t.publishedRevision} IS NULL OR ${t.publishedRevision} BETWEEN 1 AND ${t.draftRevision})`,
    ),
  ],
);
// A person's stars on things of entrances, "Mina verktyg" on their Start: the entrance and the thing's reference in it
// (`entranceItemRef`), nothing of the thing, which is resolved for the person whenever their stars are read, so a star
// gives no access. A row goes with its person and with its entrance. `id` rises with every star, so it is also the order
// the person starred in. A thing is starred once per person and entrance, compared by the SHA-256 of its reference in
// hex (`ref_hash`, written by the store's adapter), since a link's reference holds an address of up to two thousand
// characters, more than an index entry may hold.
export const entranceStars = pgTable(
  'entrance_star',
  {
    id: bigserial('id', { mode: 'number' }).primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    entranceId: text('entrance_id')
      .notNull()
      .references(() => entrances.id, { onDelete: 'cascade' }),
    ref: text('ref').notNull(),
    refHash: text('ref_hash').notNull(),
    starredAt: timestamp('starred_at', { withTimezone: true }).notNull(),
  },
  t => [
    uniqueIndex('entrance_star_thing').on(t.personId, t.entranceId, t.refHash),
    index('entrance_star_person').on(t.personId, t.id),
    index('entrance_star_entrance').on(t.entranceId),
  ],
);
// The assistant's own data in Clew, which is the person's (D176 item 9): the tasks it keeps for them and the notes it
// writes because they asked it to remember something. Each row goes with its person; the conversation it was written in
// is a reference that goes when the conversation does. The person reads and removes every one (`GET /api/assistant/own`).
//
// A task is a reminder or a standing task ("uppdrag"). A reminder: at `due_at` its text comes to the person as a work
// item, and with `every` it is set again for the next time. It is no `timer_intent`, which is a slot on a thread: a
// reminder has no thread while it waits. Each generation that has a time has one scheduled job,
// `assistant-task:<id>:<generation>`, written in the transaction that sets the generation (D86), and the job does
// nothing unless the row is `active` with that generation and due. `first_due_at` is the first time it was due, which a
// recurrence keeps its local time and day of month from; `item_id` the work item its latest occurrence became, while
// that item exists, so an occurrence that finds it open brings it forward instead of making a second.
//
// A standing task is set off by a time (`due_at`, again with `every`) or by a connection (`on_connector`: a new work
// item of that connection for the person), never both; `seen_at` is the creation of the newest such item that has set
// it off. Set off, it is pending (`pending_since`) until it is carried out as the person, which waits for them to be
// present (D103 item 4; `waiting_since` says since when). `last_*` is how its last run went and the conversation its
// answer stands in. Nothing of a session is kept here.
export const assistantTasks = pgTable(
  'assistant_task',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    kind: text('kind').$type<'reminder' | 'task'>().notNull(),
    text: text('text').notNull(),
    dueAt: timestamp('due_at', { withTimezone: true }),
    firstDueAt: timestamp('first_due_at', { withTimezone: true }),
    every: text('every').$type<Recurrence>(),
    onConnector: text('on_connector'),
    state: text('state').$type<'active' | 'done' | 'cancelled' | 'blocked'>().notNull(),
    generation: integer('generation').notNull(),
    conversationId: text('conversation_id').references(() => threads.id, { onDelete: 'set null' }),
    itemId: text('item_id').references(() => threads.id, { onDelete: 'set null' }),
    pendingSince: timestamp('pending_since', { withTimezone: true }),
    runUntil: timestamp('run_until', { withTimezone: true }),
    waitingSince: timestamp('waiting_since', { withTimezone: true }),
    seenAt: timestamp('seen_at', { withTimezone: true }),
    lastAt: timestamp('last_at', { withTimezone: true }),
    lastOutcome: text('last_outcome').$type<'answered' | 'failed'>(),
    lastConversationId: text('last_conversation_id').references(() => threads.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [
    // A person's active reminders and standing tasks, the soonest first, and how many they have.
    index('assistant_task_person').on(t.personId, t.state, t.dueAt),
    index('assistant_task_conversation').on(t.conversationId),
    index('assistant_task_item').on(t.itemId),
    index('assistant_task_last_conversation').on(t.lastConversationId),
    check('assistant_task_kind', sql`${t.kind} IN ('reminder', 'task')`),
    check('assistant_task_state', sql`${t.state} IN ('active', 'done', 'cancelled', 'blocked')`),
    check('assistant_task_every', sql`${t.every} IS NULL OR ${t.every} IN ('day', 'weekday', 'week', 'month')`),
    check('assistant_task_generation', sql`${t.generation} >= 1`),
    // A reminder has a time; a standing task has a time or a connection, never both; only a time recurs.
    check(
      'assistant_task_set_off',
      sql`(${t.kind} = 'reminder' AND ${t.dueAt} IS NOT NULL AND ${t.onConnector} IS NULL) OR (${t.kind} = 'task' AND (${t.dueAt} IS NULL) <> (${t.onConnector} IS NULL))`,
    ),
    check('assistant_task_first_due', sql`(${t.dueAt} IS NULL) = (${t.firstDueAt} IS NULL)`),
    check('assistant_task_every_timed', sql`${t.every} IS NULL OR ${t.dueAt} IS NOT NULL`),
    check('assistant_task_last_outcome', sql`${t.lastOutcome} IS NULL OR ${t.lastOutcome} IN ('answered', 'failed')`),
  ],
);
// Whether the assistant may keep new notes about the person (D176 item 9): their switch on Min AI › Minne, on unless
// they turn it off, so a person without a row has it on. The notes already kept stay either way.
export const assistantMemory = pgTable('assistant_memory', {
  personId: text('person_id')
    .primaryKey()
    .references(() => people.id, { onDelete: 'cascade' }),
  keepNotes: boolean('keep_notes').notNull(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
});
// A grant belongs to one registration and revision of one action. A one-off grant names the digest of
// the approved intent, never the form values, and the work item it was given on, so the person's list can name the
// item while they may still read it (a grant saved before 0014 has none). No foreign key: an item that is gone leaves
// the grant, which the list then says it cannot show. An immutable grant id distinguishes a replacement after revocation.
export const assistantMandates = pgTable(
  'assistant_mandate',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    connector: text('connector')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    registrationId: uuid('registration_id').notNull(),
    capability: text('capability').notNull(),
    mandateRevision: text('mandate_revision').notNull(),
    kind: text('kind').$type<MandateKind>().notNull(),
    conversationId: text('conversation_id').references(() => threads.id, { onDelete: 'cascade' }),
    requestId: text('request_id'),
    threadId: text('thread_id'),
    reservedBy: text('reserved_by'),
    from: timestamp('valid_from', { withTimezone: true }),
    until: timestamp('valid_until', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  t => [
    index('assistant_mandate_owner').on(t.personId, t.connector, t.capability),
    index('assistant_mandate_conversation').on(t.conversationId),
    check('assistant_mandate_kind', sql`${t.kind} IN ('once', 'conversation', 'period', 'ongoing')`),
    check(
      'assistant_mandate_once',
      sql`(${t.kind} = 'once') = (${t.requestId} IS NOT NULL) AND (${t.kind} = 'once' OR ${t.reservedBy} IS NULL)`,
    ),
    check('assistant_mandate_thread', sql`${t.kind} = 'once' OR ${t.threadId} IS NULL`),
    check(
      'assistant_mandate_conversation_scope',
      sql`(${t.kind} = 'conversation') = (${t.conversationId} IS NOT NULL)`,
    ),
    check(
      'assistant_mandate_period',
      sql`(${t.kind} = 'period' AND ${t.from} IS NOT NULL AND ${t.until} IS NOT NULL AND ${t.from} < ${t.until}) OR (${t.kind} <> 'period' AND ${t.from} IS NULL AND ${t.until} IS NULL)`,
    ),
  ],
);
// A queued action never inherits a replacement mandate, even if it would otherwise match the same operation.
export const assistantMandateUses = pgTable(
  'assistant_mandate_use',
  {
    executionId: text('execution_id')
      .primaryKey()
      .references(() => executions.id, { onDelete: 'cascade' }),
    mandateId: text('mandate_id')
      .notNull()
      .references(() => assistantMandates.id, { onDelete: 'cascade' }),
    conversationId: text('conversation_id').notNull(),
  },
  t => [index('assistant_mandate_use_grant').on(t.mandateId)],
);
export const assistantNotes = pgTable(
  'assistant_note',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    text: text('text').notNull(),
    conversationId: text('conversation_id').references(() => threads.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
  },
  // A person's notes, the newest first, and how many they have.
  t => [
    index('assistant_note_person').on(t.personId, t.createdAt),
    index('assistant_note_conversation').on(t.conversationId),
  ],
);
// Talks (D96): Clew's first owned domain. A round is the period in which everyone on a unit is due a talk with the
// unit's manager, one open per organisation; who is in it is computed from the assignments when it is read. Booked is
// never stored here (it is the calendar's). Dates are calendar days in Swedish time, read and written as `YYYY-MM-DD`.
export const talkRounds = pgTable(
  'talk_round',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    kind: text('kind').$type<'development'>().notNull(),
    label: text('label').notNull(),
    opensOn: date('opens_on', { mode: 'string' }).notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    // How many working days before a booked talk its manager is reminded to prepare (D134); 0 is no reminder.
    prepareDays: integer('prepare_days').notNull().default(5),
    // An actor string (`operator:cli`, the seed's), not a person: an operator opens a round.
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
  },
  t => [
    check('talk_round_kind', sql`${t.kind} IN ('development')`),
    check('talk_round_period', sql`${t.dueOn} >= ${t.opensOn}`),
    check('talk_round_prepare_days', sql`${t.prepareDays} BETWEEN 0 AND 30`),
    uniqueIndex('talk_round_open')
      .on(t.organisationId, t.kind)
      .where(sql`${t.closedAt} IS NULL`),
  ],
);
/**
 * One employee's talk in a round. Held is Clew's own record, marked by the manager and undone by clearing it. So is the
 * booking (D132): when the talk is to take place, who booked it and when, and the invitation that carries it. Nothing
 * about a talk is read from a calendar: the calendar holds a copy of the invitation Clew sent.
 */
export const talks = pgTable(
  'talk',
  {
    id: text('id').primaryKey(),
    roundId: text('round_id')
      .notNull()
      .references(() => talkRounds.id),
    employeeId: text('employee_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    heldOn: date('held_on', { mode: 'string' }),
    heldBy: text('held_by').references(() => people.id, { onDelete: 'set null' }),
    bookedStart: timestamp('booked_start', { withTimezone: true }),
    bookedEnd: timestamp('booked_end', { withTimezone: true }),
    // The manager whose booking it is; erasing them nulls it, and the booking then counts for nobody.
    bookedBy: text('booked_by').references(() => people.id, { onDelete: 'set null' }),
    bookedAt: timestamp('booked_at', { withTimezone: true }),
    // The invitation Clew sent that carries the booking, by the calendar module's id for it; null when a manager
    // registered an agreed time by hand. No foreign key: the invitation is another module's record, and the booking
    // outlives the card it was sent from.
    invitationId: text('invitation_id'),
    // What the calendar holds for the invitation when it is not what the booking says (D133): the event's other time,
    // or that the event is gone. All empty while they agree. The booking stands until the manager settles it.
    calendarStart: timestamp('calendar_start', { withTimezone: true }),
    calendarEnd: timestamp('calendar_end', { withTimezone: true }),
    calendarGone: boolean('calendar_gone').notNull().default(false),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    uniqueIndex('talk_round_employee').on(t.roundId, t.employeeId),
    check(
      'talk_calendar',
      sql`(${t.calendarStart} IS NULL) = (${t.calendarEnd} IS NULL) AND NOT (${t.calendarGone} AND ${t.calendarStart} IS NOT NULL) AND ((${t.calendarStart} IS NULL AND NOT ${t.calendarGone}) OR ${t.invitationId} IS NOT NULL)`,
    ),
    check(
      'talk_booking',
      sql`(${t.bookedStart} IS NULL AND ${t.bookedEnd} IS NULL AND ${t.bookedAt} IS NULL AND ${t.bookedBy} IS NULL AND ${t.invitationId} IS NULL) OR (${t.bookedStart} IS NOT NULL AND ${t.bookedEnd} IS NOT NULL AND ${t.bookedAt} IS NOT NULL AND ${t.bookedEnd} > ${t.bookedStart})`,
    ),
    index('talk_invitation').on(t.invitationId),
  ],
);
/**
 * An action point (åtgärdspunkt, D96 items 4-6): a line about the employee, an owner who is the employee or the
 * manager, a due date, done or open. The text is a sealed envelope (purpose `talk:commitment:<id>`), never plain. Its
 * owner's card is `thread_id`; erasing the owner removes the card and nulls the pointer. Person columns other than the
 * employee are nulled by erasure, so the row stays with the employee it is about.
 */
export const talkCommitments = pgTable(
  'talk_commitment',
  {
    id: text('id').primaryKey(),
    roundId: text('round_id')
      .notNull()
      .references(() => talkRounds.id),
    employeeId: text('employee_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    ownerRole: text('owner_role').$type<'employee' | 'manager'>().notNull(),
    ownerId: text('owner_id').references(() => people.id, { onDelete: 'set null' }),
    textSealed: text('text_sealed').notNull(),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneBy: text('done_by').references(() => people.id, { onDelete: 'set null' }),
    createdBy: text('created_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
  },
  t => [
    check('talk_commitment_owner_role', sql`${t.ownerRole} IN ('employee', 'manager')`),
    index('talk_commitment_employee').on(t.employeeId),
    // The `due` timer knows only the card; erasing a card nulls its pointer.
    index('talk_commitment_thread').on(t.threadId),
    index('talk_commitment_owner_open')
      .on(t.ownerId)
      .where(sql`${t.doneAt} IS NULL`),
  ],
);
// The follow-up dialogue (D118): a manager's dialogue per unit. Areas, dimensions and questions are an organisation's
// configuration, replaced whole by an operator; assessments and activities are Clew's own records, kept when the
// configuration or the unit tree changes, so a unit is a key here, not a reference (a reorganisation drops no record).
export const dialogueAreas = pgTable(
  'dialogue_area',
  {
    organisationId: text('organisation_id').notNull(),
    key: text('key').notNull(),
    title: text('title').notNull(),
    kind: text('kind').$type<'measured' | 'assessed'>().notNull(),
    measure: text('measure'),
    info: text('info'),
    dimensions: jsonb('dimensions').$type<Array<{ key: string; title: string }>>().notNull().default([]),
    ordinal: integer('ordinal').notNull(),
  },
  t => [
    primaryKey({ columns: [t.organisationId, t.key] }),
    check('dialogue_area_kind', sql`${t.kind} IN ('measured', 'assessed')`),
  ],
);
/** A question of an area; `unit_id` set shows it on that unit only, in place of the area's general questions. */
export const dialogueQuestions = pgTable(
  'dialogue_question',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    areaKey: text('area_key').notNull(),
    unitId: text('unit_id'),
    heading: text('heading'),
    text: text('text').notNull(),
    basedOn: text('based_on'),
    ordinal: integer('ordinal').notNull(),
  },
  t => [index('dialogue_question_area').on(t.organisationId, t.areaKey)],
);
/**
 * An assessment (D118 item 6): append-only, the newest per unit, area and dimension counts. `dimension` is '' for an
 * area assessed as a whole. The comment is a sealed envelope (purpose `dialogue:assessment:<id>`) or null.
 */
export const dialogueAssessments = pgTable(
  'dialogue_assessment',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    unitId: text('unit_id').notNull(),
    areaKey: text('area_key').notNull(),
    dimension: text('dimension').notNull().default(''),
    tone: text('tone').$type<'ok' | 'warn' | 'alert'>().notNull(),
    commentSealed: text('comment_sealed'),
    authorId: text('author_id').references(() => people.id, { onDelete: 'set null' }),
    at: timestamp('at', { withTimezone: true }).notNull(),
  },
  t => [
    check('dialogue_assessment_tone', sql`${t.tone} IN ('ok', 'warn', 'alert')`),
    index('dialogue_assessment_unit').on(t.unitId, t.areaKey, t.dimension, t.at),
  ],
);
/**
 * An activity (D118 items 4, 5, 7, 9): a line of work in a unit's area, owned by a person whose card it is. The text and
 * the done note are sealed envelopes (purposes `dialogue:activity:<id>` and `dialogue:note:<id>`). The due date is
 * optional; only a dated activity has a timer.
 */
export const dialogueActivities = pgTable(
  'dialogue_activity',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    unitId: text('unit_id').notNull(),
    areaKey: text('area_key').notNull(),
    ownerId: text('owner_id').references(() => people.id, { onDelete: 'set null' }),
    textSealed: text('text_sealed').notNull(),
    dueOn: date('due_on', { mode: 'string' }),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneBy: text('done_by').references(() => people.id, { onDelete: 'set null' }),
    doneNoteSealed: text('done_note_sealed'),
    createdBy: text('created_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
    threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
  },
  t => [
    index('dialogue_activity_unit').on(t.unitId),
    index('dialogue_activity_thread').on(t.threadId),
    index('dialogue_activity_owner_open')
      .on(t.ownerId)
      .where(sql`${t.doneAt} IS NULL`),
  ],
);
/**
 * D124: a layer of an introduction or a leaving, a flat list of template items an administrator imports: the event it
 * is for and whom it applies to (everyone; a unit and every unit below it; a position by its code; an employment type
 * as the directory writes it). One name per organisation and event without regard to case, since an import replaces a
 * layer by its name. `created_by` is an actor string, not a person.
 */
export const boardingLayers = pgTable(
  'boarding_layer',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    event: text('event').$type<'introduction' | 'leaving'>().notNull(),
    name: text('name').notNull(),
    conditionKind: text('condition_kind').$type<'all' | 'unit' | 'position' | 'employment_type'>().notNull(),
    conditionValue: text('condition_value'),
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    check('boarding_layer_event', sql`${t.event} IN ('introduction', 'leaving')`),
    check('boarding_layer_condition', sql`${t.conditionKind} IN ('all', 'unit', 'position', 'employment_type')`),
    check('boarding_layer_value', sql`(${t.conditionKind} = 'all') = (${t.conditionValue} IS NULL)`),
    // Folded by ICU's root locale, as a user name is, so Å and å are one letter whatever the database's collation (DE-L8).
    uniqueIndex('boarding_layer_name').on(t.organisationId, t.event, sql`lower(${t.name} collate "und-x-icu")`),
  ],
);
/** D124: one template item of a layer, in its place in the list: template text an administrator wrote, never sealed. */
export const boardingLayerItems = pgTable(
  'boarding_layer_item',
  {
    id: text('id').primaryKey(),
    layerId: text('layer_id')
      .notNull()
      .references(() => boardingLayers.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title').notNull(),
    kind: text('kind').$type<'todo' | 'order' | 'meeting' | 'course' | 'acknowledge'>().notNull(),
    ownerRole: text('owner_role').$type<'manager' | 'person' | 'buddy'>().notNull(),
    offsetDays: integer('offset_days').notNull(),
    tiedTo: text('tied_to'),
  },
  t => [
    check('boarding_layer_item_kind', sql`${t.kind} IN ('todo', 'order', 'meeting', 'course', 'acknowledge')`),
    check('boarding_layer_item_owner_role', sql`${t.ownerRole} IN ('manager', 'person', 'buddy')`),
    check('boarding_layer_item_offset', sql`${t.offsetDays} BETWEEN -365 AND 365`),
    uniqueIndex('boarding_layer_item_position').on(t.layerId, t.position),
  ],
);
/**
 * D124: one person's introduction or leaving, anchored on a day the manager entered (the first day, the last day): the
 * plan's own data, never a directory date. At most one open plan per person and event. The person is the plan's
 * subject and goes with it; the buddy and the manager who started it are nulled when they are erased.
 */
export const boardingPlans = pgTable(
  'boarding_plan',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    event: text('event').$type<'introduction' | 'leaving'>().notNull(),
    anchorOn: date('anchor_on', { mode: 'string' }).notNull(),
    buddyId: text('buddy_id').references(() => people.id, { onDelete: 'set null' }),
    startedBy: text('started_by').references(() => people.id, { onDelete: 'set null' }),
    startedAt: timestamp('started_at', { withTimezone: true }).notNull().defaultNow(),
    closedAt: timestamp('closed_at', { withTimezone: true }),
    // When the directory deactivated the person and the plan's holders were recorded (`boarding_plan_holder`); null
    // while the person is active, and when nothing was recorded.
    heldAt: timestamp('held_at', { withTimezone: true }),
  },
  t => [
    check('boarding_plan_event', sql`${t.event} IN ('introduction', 'leaving')`),
    uniqueIndex('boarding_plan_open')
      .on(t.personId, t.event)
      .where(sql`${t.closedAt} IS NULL`),
    index('boarding_plan_person').on(t.personId),
    index('boarding_plan_started_by').on(t.startedBy),
  ],
);
/**
 * D124: who holds a plan once the directory deactivated its person: the managers the person reported to at that moment,
 * recorded in the transaction that deactivated them (the people module's leavers port) and cleared when they are
 * activated again. Goes with the plan, and with the holder when that person is erased.
 */
export const boardingPlanHolders = pgTable(
  'boarding_plan_holder',
  {
    planId: text('plan_id')
      .notNull()
      .references(() => boardingPlans.id, { onDelete: 'cascade' }),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
  },
  t => [primaryKey({ columns: [t.planId, t.personId] }), index('boarding_plan_holder_person').on(t.personId)],
);
/**
 * D124: one item of a plan, its owner's card `thread_id`. Its title is one of two: template text copied from a layer
 * (`title`), or free text a manager typed for this plan, a sealed envelope (`text_sealed`, purpose
 * `boarding:item:<id>`), never plain. `source_layer_id` is the layer it was copied from, null for one a manager added.
 */
export const boardingItems = pgTable(
  'boarding_item',
  {
    id: text('id').primaryKey(),
    planId: text('plan_id')
      .notNull()
      .references(() => boardingPlans.id, { onDelete: 'cascade' }),
    position: integer('position').notNull(),
    title: text('title'),
    textSealed: text('text_sealed'),
    kind: text('kind').$type<'todo' | 'order' | 'meeting' | 'course' | 'acknowledge'>().notNull(),
    ownerRole: text('owner_role').$type<'manager' | 'person' | 'buddy'>().notNull(),
    ownerId: text('owner_id').references(() => people.id, { onDelete: 'set null' }),
    dueOn: date('due_on', { mode: 'string' }).notNull(),
    doneAt: timestamp('done_at', { withTimezone: true }),
    doneBy: text('done_by').references(() => people.id, { onDelete: 'set null' }),
    threadId: text('thread_id').references(() => threads.id, { onDelete: 'set null' }),
    sourceLayerId: text('source_layer_id').references(() => boardingLayers.id, { onDelete: 'set null' }),
    tiedTo: text('tied_to'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    check('boarding_item_kind', sql`${t.kind} IN ('todo', 'order', 'meeting', 'course', 'acknowledge')`),
    check('boarding_item_owner_role', sql`${t.ownerRole} IN ('manager', 'person', 'buddy')`),
    // Template text or a sealed envelope, never both and never neither.
    check('boarding_item_title', sql`(${t.title} IS NULL) <> (${t.textSealed} IS NULL)`),
    index('boarding_item_plan').on(t.planId, t.position),
    // The timer knows only the card; erasing a card nulls its pointer.
    index('boarding_item_thread').on(t.threadId),
    index('boarding_item_owner_open')
      .on(t.ownerId)
      .where(sql`${t.doneAt} IS NULL`),
  ],
);
/**
 * A manager's own note on an area of a unit (D120): free text sealed at rest, read by its author only. It has no card
 * and no state. The author is never null: a note without its author is nobody's, so it goes with the person.
 */
export const dialogueNotes = pgTable(
  'dialogue_note',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    unitId: text('unit_id').notNull(),
    areaKey: text('area_key').notNull(),
    authorId: text('author_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    textSealed: text('text_sealed').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [index('dialogue_note_author_unit').on(t.authorId, t.unitId)],
);
/**
 * The catalogue of competence types (D108 item 2): rows per installation, never an enumeration in code. Archived, never
 * deleted; one name per organisation among the types that are not archived, without regard to case. A type imported
 * from a file keeps the address it came with (`source_uri`, D120 item 7), one per organisation, so an import is
 * idempotent on it. A type merged into another (`merged_into`) is archived and stays, so the address and the history of
 * what it was are kept; a merge is not undone.
 */
export const competenceTypes = pgTable(
  'competence_type',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    name: text('name').notNull(),
    area: text('area').notNull(),
    kind: text('kind').$type<'certificate' | 'degree' | 'course' | 'authorisation' | 'skill'>().notNull(),
    // The employer's rule (item 3): months from the issue date. Null: no rule, and always on a skill (D120 item 1).
    validityMonths: integer('validity_months'),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    // An actor string (a person's principal id, `operator:cli`), not a person.
    createdBy: text('created_by').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    // The address an imported type came with, such as an ESCO concept's URI (D120 item 7). Null: added by hand.
    sourceUri: text('source_uri'),
    // The type this one was merged into (D108 item 2).
    mergedInto: text('merged_into').references((): AnyPgColumn => competenceTypes.id),
  },
  t => [
    check('competence_type_kind', sql`${t.kind} IN ('certificate', 'degree', 'course', 'authorisation', 'skill')`),
    check('competence_type_validity', sql`${t.validityMonths} IS NULL OR ${t.validityMonths} BETWEEN 1 AND 600`),
    // A skill never ends (D120 item 1): no employer's rule.
    check('competence_type_skill', sql`${t.kind} <> 'skill' OR ${t.validityMonths} IS NULL`),
    // A merged type is archived, and never merged into itself.
    check(
      'competence_type_merged',
      sql`${t.mergedInto} IS NULL OR (${t.archivedAt} IS NOT NULL AND ${t.mergedInto} <> ${t.id})`,
    ),
    // Folded by ICU's root locale, as a user name is, so Å and å are one letter whatever the database's collation (DE-L8).
    uniqueIndex('competence_type_name')
      .on(t.organisationId, sql`lower(${t.name} collate "und-x-icu")`)
      .where(sql`${t.archivedAt} IS NULL`),
    uniqueIndex('competence_type_source_uri')
      .on(t.organisationId, t.sourceUri)
      .where(sql`${t.sourceUri} IS NOT NULL`),
  ],
);
/**
 * What one person holds of one type (D108 item 1): a competence and a certificate are the same record. Where it stands
 * is computed when read and never stored (item 4). `expires_on` is the issuer's own date only (item 3). The person's
 * rows go with the person; the people who registered, revoked or decided a row are nulled by erasure.
 *
 * A row the person registered themselves (item 7) has evidence `self`: `pending` until the manager they report to
 * decides it, then `valid` or `rejected`, with who decided (`decided_by`, the manager's attestation) and when
 * (`decided_at`). Only such a row is pending or rejected, and only it is decided. `thread_id` is its approval's key: each
 * manager's card is the thread `<thread_id>:<manager id>` with the topic `competence:approval:<thread_id>`, found by that
 * topic, so it is no reference. One pending registration per person and type.
 *
 * A row copied from a source (item 9) carries the connector, the source's own row id, type id and label, and when it
 * was last read; it has no `registered_by`, its evidence is `system`, and its `type_id` is empty while no administrator
 * has mapped the source's type. Unique on the connector and the source's row id, so a read can be repeated. It refers to
 * the source's row in `competence_source`, which the copy writes before any row, and goes with it, so with the
 * connector's row when an administrator removes the connector.
 */
export const competenceHoldings = pgTable(
  'competence_holding',
  {
    id: text('id').primaryKey(),
    personId: text('person_id')
      .notNull()
      .references(() => people.id, { onDelete: 'cascade' }),
    typeId: text('type_id').references(() => competenceTypes.id),
    issuedOn: date('issued_on', { mode: 'string' }).notNull(),
    expiresOn: date('expires_on', { mode: 'string' }),
    evidence: text('evidence').$type<'system' | 'manager' | 'self'>().notNull(),
    state: text('state').$type<'pending' | 'valid' | 'rejected' | 'revoked'>().notNull(),
    registeredBy: text('registered_by').references(() => people.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
    revokedBy: text('revoked_by').references(() => people.id, { onDelete: 'set null' }),
    // Through the source's row, not the connector's (`competence_holding_source_fk` below).
    connectorId: text('connector_id'),
    sourceId: text('source_id'),
    sourceType: text('source_type'),
    sourceLabel: text('source_label'),
    readAt: timestamp('read_at', { withTimezone: true }),
    // A person's own registration (item 7): the manager who decided it and when, and its approval's cards.
    decidedBy: text('decided_by').references(() => people.id, { onDelete: 'set null' }),
    decidedAt: timestamp('decided_at', { withTimezone: true }),
    threadId: text('thread_id'),
    // A skill (D120): the level it is held at (1 to 3), whether the person wants to develop it, and the manager who
    // confirmed the level and when. Null `validated_at` on a skill: the person's own rating alone.
    level: integer('level'),
    interest: boolean('interest').notNull().default(false),
    validatedBy: text('validated_by').references(() => people.id, { onDelete: 'set null' }),
    validatedAt: timestamp('validated_at', { withTimezone: true }),
    // When a skill's level was last set by a rating, the person's own or a manager's registration: the moment its
    // current rating began, which tells one spell of a required skill not met from the next (D108 item 12).
    ratedAt: timestamp('rated_at', { withTimezone: true }),
  },
  t => [
    check('competence_holding_evidence', sql`${t.evidence} IN ('system', 'manager', 'self')`),
    check('competence_holding_state', sql`${t.state} IN ('pending', 'valid', 'rejected', 'revoked')`),
    check('competence_holding_period', sql`${t.expiresOn} IS NULL OR ${t.expiresOn} >= ${t.issuedOn}`),
    // Only a person's own registration waits or is rejected.
    check('competence_holding_own', sql`${t.state} NOT IN ('pending', 'rejected') OR ${t.evidence} = 'self'`),
    // A person's own registration of a certificate is decided exactly when it no longer waits; nothing else is decided
    // or has cards, a skill included (D120: it is stored at once and confirmed, not approved). A decision keeps its time
    // when its manager is erased.
    check(
      'competence_holding_decided',
      sql`(${t.decidedBy} IS NULL OR ${t.decidedAt} IS NOT NULL) AND (${t.threadId} IS NULL OR ${t.evidence} = 'self') AND CASE WHEN ${t.level} IS NOT NULL THEN ${t.decidedAt} IS NULL WHEN ${t.evidence} = 'self' THEN (${t.state} = 'pending') = (${t.decidedAt} IS NULL) ELSE ${t.decidedAt} IS NULL END`,
    ),
    // A skill (D120 item 1) is held at one of three levels and has no end date, no source, no approval: it is valid or
    // revoked, registered in Clew by the person or a manager. That a level goes with a type of kind `skill` alone is the
    // use case's to keep, since the kind lives on the type.
    check(
      'competence_holding_skill',
      sql`${t.level} IS NULL OR (${t.level} BETWEEN 1 AND 3 AND ${t.expiresOn} IS NULL AND ${t.connectorId} IS NULL AND ${t.evidence} <> 'system' AND ${t.threadId} IS NULL AND ${t.state} IN ('valid', 'revoked'))`,
    ),
    // Only a skill is confirmed or carries an interest mark. A confirmation keeps its time when its manager is erased,
    // as a decision does, so a confirmed level never turns back into the person's own rating.
    // A skill always has the moment its level was rated; nothing else has one.
    check('competence_holding_rated', sql`(${t.level} IS NULL) = (${t.ratedAt} IS NULL)`),
    check(
      'competence_holding_validated',
      sql`(${t.validatedBy} IS NULL OR ${t.validatedAt} IS NOT NULL) AND (${t.validatedAt} IS NULL OR ${t.level} IS NOT NULL) AND (NOT ${t.interest} OR ${t.level} IS NOT NULL)`,
    ),
    // One registration of a type waiting per person: a second is refused until the first is decided or taken back.
    uniqueIndex('competence_holding_pending')
      .on(t.personId, t.typeId)
      .where(sql`${t.state} = 'pending'`),
    // One skill of a type per person (D120 item 1): rating it again changes that row. A revoked one stays as it was
    // and does not count.
    uniqueIndex('competence_holding_one_skill')
      .on(t.personId, t.typeId)
      .where(sql`${t.level} IS NOT NULL AND ${t.state} = 'valid'`),
    // A copied row has every column of its source and nobody who registered it; a row registered in Clew has none.
    check(
      'competence_holding_copy',
      sql`(${t.connectorId} IS NULL AND ${t.sourceId} IS NULL AND ${t.sourceType} IS NULL AND ${t.sourceLabel} IS NULL AND ${t.readAt} IS NULL) OR (${t.connectorId} IS NOT NULL AND ${t.sourceId} IS NOT NULL AND ${t.sourceType} IS NOT NULL AND ${t.sourceLabel} IS NOT NULL AND ${t.readAt} IS NOT NULL AND ${t.evidence} = 'system' AND ${t.registeredBy} IS NULL)`,
    ),
    // Only a copied row may wait for its type: a holding registered in Clew always names one.
    check('competence_holding_typed', sql`${t.typeId} IS NOT NULL OR ${t.connectorId} IS NOT NULL`),
    // A copied row refers to its source's row, not the connector's: removing the connector deletes the source's row
    // first, which a read's write holds while it writes, and only then the copied rows, so a removal waits for the write
    // and never deadlocks with it. Named, since the name Postgres would make is longer than its 63 characters.
    foreignKey({
      name: 'competence_holding_source_fk',
      columns: [t.connectorId],
      foreignColumns: [competenceSources.connectorId],
    }).onDelete('cascade'),
    index('competence_holding_person').on(t.personId),
    index('competence_holding_type').on(t.typeId),
    uniqueIndex('competence_holding_source')
      .on(t.connectorId, t.sourceId)
      .where(sql`${t.connectorId} IS NOT NULL`),
    index('competence_holding_source_type').on(t.connectorId, t.sourceType),
  ],
);
/**
 * A source's type mapped to the catalogue (D108 item 9), per organisation, since a type belongs to one: kept by
 * `admin.competence`. A copied row takes its type from here when it is read and when the mapping changes. `mapped_by`
 * is an actor string, as `competence_type.created_by` is. Gone with the connector's row.
 */
export const competenceSourceMappings = pgTable(
  'competence_source_mapping',
  {
    connectorId: text('connector_id')
      .notNull()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    organisationId: text('organisation_id').notNull(),
    sourceType: text('source_type').notNull(),
    typeId: text('type_id')
      .notNull()
      .references(() => competenceTypes.id),
    mappedBy: text('mapped_by').notNull(),
    mappedAt: timestamp('mapped_at', { withTimezone: true }).notNull().defaultNow(),
  },
  // Named: the name Postgres would make is longer than its 63 characters and would be cut.
  t => [primaryKey({ name: 'competence_source_mapping_pk', columns: [t.connectorId, t.organisationId, t.sourceType] })],
);
/**
 * Each source the copy reads (D108 item 9): the read under way, if any, as a lease so two runs never read one source
 * at once (`run`, `claimed_at`, `lease_until`), and the last read that finished (`started_at` to `finished_at`, its
 * outcome and its counts, never a name or a key). Gone with the connector's row.
 */
export const competenceSources = pgTable(
  'competence_source',
  {
    connectorId: text('connector_id')
      .primaryKey()
      .references(() => connectors.id, { onDelete: 'cascade' }),
    source: text('source').notNull(),
    run: text('run'),
    claimedAt: timestamp('claimed_at', { withTimezone: true }),
    leaseUntil: timestamp('lease_until', { withTimezone: true }),
    startedAt: timestamp('started_at', { withTimezone: true }),
    finishedAt: timestamp('finished_at', { withTimezone: true }),
    outcome: text('outcome').$type<'complete' | 'partial' | 'failed'>(),
    // `{ unmatched, total, organisations }`: counts only, the whole read's and each organisation's (D108 item 9).
    counts: jsonb('counts').$type<Record<string, unknown>>(),
  },
  t => [
    check('competence_source_outcome', sql`${t.outcome} IS NULL OR ${t.outcome} IN ('complete', 'partial', 'failed')`),
    check(
      'competence_source_claim',
      sql`(${t.run} IS NULL) = (${t.claimedAt} IS NULL) AND (${t.run} IS NULL) = (${t.leaseUntil} IS NULL)`,
    ),
    check(
      'competence_source_last_read',
      sql`(${t.outcome} IS NULL) = (${t.startedAt} IS NULL) AND (${t.outcome} IS NULL) = (${t.finishedAt} IS NULL) AND (${t.outcome} IS NULL) = (${t.counts} IS NULL)`,
    ),
  ],
);
/**
 * What is required of whom (D108 item 6): a catalogue type and exactly one of a position (everyone who holds it, by the
 * position's code in the organisation), a unit (everyone placed on it, by the unit's id from its `unit:` key) or one
 * person. A position and a unit are named by what the provisioner calls them, not by a row: neither refers to
 * `auth_position` or `auth_unit`, so a position group removed and pushed again under the same code, or a unit nobody is
 * placed on, keeps its requirements; one whose position or unit is gone counts towards nothing until it comes back.
 * Kept by `admin.competence` for a position or a unit and by the manager a person reports to for that person (D118).
 * One requirement per type and target. `min_level` is the least level a confirmed skill must be held at (D120 item 4),
 * set on a requirement of a skill and on nothing else, which the use case keeps since the kind lives on the type.
 * `created_by` is an actor string, as `competence_type.created_by` is, emptied when that person is erased. Goes with
 * its type and its person.
 */
export const competenceRequirements = pgTable(
  'competence_requirement',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    typeId: text('type_id')
      .notNull()
      .references(() => competenceTypes.id, { onDelete: 'cascade' }),
    positionCode: text('position_code'),
    unitId: text('unit_id'),
    personId: text('person_id').references(() => people.id, { onDelete: 'cascade' }),
    minLevel: integer('min_level'),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    check('competence_requirement_target', sql`num_nonnulls(${t.positionCode}, ${t.unitId}, ${t.personId}) = 1`),
    check('competence_requirement_level', sql`${t.minLevel} IS NULL OR ${t.minLevel} BETWEEN 1 AND 3`),
    uniqueIndex('competence_requirement_position')
      .on(t.typeId, t.positionCode)
      .where(sql`${t.positionCode} IS NOT NULL`),
    uniqueIndex('competence_requirement_unit')
      .on(t.typeId, t.unitId)
      .where(sql`${t.unitId} IS NOT NULL`),
    uniqueIndex('competence_requirement_person')
      .on(t.typeId, t.personId)
      .where(sql`${t.personId} IS NOT NULL`),
    index('competence_requirement_organisation').on(t.organisationId),
  ],
);
/**
 * A share target (D108 item 6): of the people who hold a position (by its code), at least `min_share` percent hold a
 * type, on a unit's branch (by the unit's id) or, with no unit, across the whole organisation. Kept by
 * `admin.competence`; it names no person. One target per type, position and unit (or the organisation). Like a
 * requirement it names a position and a unit by their keys, not their rows, and goes with its type only.
 */
export const competenceShareTargets = pgTable(
  'competence_share_target',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    typeId: text('type_id')
      .notNull()
      .references(() => competenceTypes.id, { onDelete: 'cascade' }),
    positionCode: text('position_code').notNull(),
    unitId: text('unit_id'),
    minShare: integer('min_share').notNull(),
    createdBy: text('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  t => [
    check('competence_share_target_share', sql`${t.minShare} BETWEEN 1 AND 100`),
    uniqueIndex('competence_share_target_unit')
      .on(t.typeId, t.positionCode, t.unitId)
      .where(sql`${t.unitId} IS NOT NULL`),
    uniqueIndex('competence_share_target_organisation')
      .on(t.organisationId, t.typeId, t.positionCode)
      .where(sql`${t.unitId} IS NULL`),
  ],
);
/**
 * The read log of the competence domain (D108 item 15, D121 item 5): one row per read of competence about people, kept
 * apart from the audit table since a read changes nothing. A search across the organisation and its export (`type_ids`,
 * the first also in `type_id`, with the least level and the unit narrowed to), or one person's holdings opened
 * (`person_id`); who read, as which
 * relation, by whom (the person, or the assistant for them, D122 item 6), when and how many rows the read returned. Ids
 * and counts only: never a name and never content. Written in
 * the transaction that reads what it records, so a read whose row cannot be written answers nothing. No foreign keys:
 * a row stays what it was when the type or the person it names changes, and erasure leaves it (D108 item 14 erases a
 * person's holdings; who read them is not theirs to erase, and how long a row is kept is open, D121).
 */
export const competenceReadLog = pgTable(
  'competence_read_log',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    readerId: text('reader_id').notNull(),
    relation: text('relation').$type<'self' | 'managed' | 'registrar'>().notNull(),
    // Who made the read (D122 item 6): the person, or the assistant reading for them. Rows from before are the person's.
    caller: text('caller').$type<'person' | 'assistant'>().notNull().default('person'),
    kind: text('kind').$type<'search' | 'person' | 'export'>().notNull(),
    typeId: text('type_id'),
    // Every type a search or its file asked for, in the order chosen, `type_id` first (a search may ask for up to five
    // that a person must all hold); empty where `type_id` is null. Rows from before migration 0074 hold their one type.
    typeIds: text('type_ids')
      .array()
      .notNull()
      .default(sql`'{}'::text[]`),
    minLevel: integer('min_level'),
    unitId: text('unit_id'),
    personId: text('person_id'),
    // The filters a search or its file narrowed by (migration 0076): the statuses asked for, in the contract's order
    // (`COMPETENCE_SEARCH_STATUSES`), empty for every status; and the validity window in days, null for none. Rows from
    // before narrowed by neither. The order is not kept: it discloses nothing.
    status: text('status')
      .array()
      .$type<CompetenceSearchStatus[]>()
      .notNull()
      .default(sql`'{}'::text[]`),
    until: integer('until').$type<CompetenceSearchWindow>(),
    rows: integer('rows').notNull(),
    readAt: timestamp('read_at', { withTimezone: true }).notNull(),
  },
  t => [
    check('competence_read_log_relation', sql`${t.relation} IN ('self', 'managed', 'registrar')`),
    // The types asked for begin with `type_id`, and there are none where it is none. `coalesce`: an empty list's first
    // element is NULL, and a check that comes to NULL holds, so without it a row naming a type and no list would pass
    // (migration 0075 corrects 0074).
    check(
      'competence_read_log_types',
      sql`CASE WHEN ${t.typeId} IS NULL THEN cardinality(${t.typeIds}) = 0 ELSE coalesce(${t.typeIds}[1] = ${t.typeId}, false) END`,
    ),
    // The assistant reads one person's holdings as their manager, never as a registrar and never a search or a file
    // (D122 item 5): a row that says otherwise is refused, and the read with it.
    check(
      'competence_read_log_caller',
      sql`${t.caller} = 'person' OR (${t.caller} = 'assistant' AND ${t.kind} = 'person' AND ${t.relation} = 'managed')`,
    ),
    check('competence_read_log_kind', sql`${t.kind} IN ('search', 'person', 'export')`),
    // A person opened names whom and no type. A search and its file are a registrar's and name the type and nobody; a
    // manager's matrix as a file is the one other export, naming neither (it holds several types).
    check(
      'competence_read_log_subject',
      sql`CASE WHEN ${t.kind} = 'person' THEN ${t.personId} IS NOT NULL AND ${t.typeId} IS NULL AND ${t.minLevel} IS NULL AND ${t.unitId} IS NULL WHEN ${t.relation} = 'registrar' THEN ${t.typeId} IS NOT NULL AND ${t.personId} IS NULL ELSE ${t.kind} = 'export' AND ${t.relation} = 'managed' AND ${t.typeId} IS NULL AND ${t.personId} IS NULL AND ${t.minLevel} IS NULL AND ${t.unitId} IS NULL END`,
    ),
    check('competence_read_log_level', sql`${t.minLevel} IS NULL OR ${t.minLevel} BETWEEN 1 AND 3`),
    // The statuses are one of the closed list's subsets, each once and in its order, so a list can neither carry an
    // unknown code, a NULL element nor a repeat; the window is one of the closed list's or none. Compared as whole
    // values with no NULL on the way (the lesson of 0075: a check that comes to NULL holds).
    check(
      'competence_read_log_status',
      sql`${t.status} IN ('{}'::text[], '{valid}'::text[], '{expiring}'::text[], '{expired}'::text[], '{valid,expiring}'::text[], '{valid,expired}'::text[], '{expiring,expired}'::text[], '{valid,expiring,expired}'::text[])`,
    ),
    check('competence_read_log_until', sql`${t.until} IS NULL OR ${t.until} IN (30, 90, 180)`),
    // Only a registrar's search or file narrows by them: one person opened and a manager's matrix as a file never do.
    check(
      'competence_read_log_filters',
      sql`(cardinality(${t.status}) = 0 AND ${t.until} IS NULL) OR (${t.relation} = 'registrar' AND ${t.kind} IN ('search', 'export'))`,
    ),
    check('competence_read_log_rows', sql`${t.rows} >= 0`),
    index('competence_read_log_organisation').on(t.organisationId, t.readAt),
    index('competence_read_log_person').on(t.personId),
    index('competence_read_log_reader').on(t.readerId),
  ],
);
/**
 * How long the competence of a person the directory has deactivated is kept (D108 item 14; D120 "Open": the timer
 * starts only when an operator has set the period): one row per organisation, written by an operator with
 * `scripts/competence-retention.ts` and audited. No row, no period: nothing is scheduled and nothing is erased. At least
 * one day, so a typo cannot erase at once, and at most ten years. `set_by` is an actor string.
 */
export const competenceRetention = pgTable(
  'competence_retention',
  {
    organisationId: text('organisation_id').primaryKey(),
    days: integer('days').notNull(),
    setBy: text('set_by').notNull(),
    setAt: timestamp('set_at', { withTimezone: true }).notNull(),
  },
  t => [check('competence_retention_days', sql`${t.days} BETWEEN 1 AND 3650`)],
);
/**
 * The erasure of one person's competence after they left (D108 item 14): a row per person the directory has
 * deactivated, written in the SCIM transaction that deactivates or activates them (the people module's leavers port,
 * bound in composition), by the hourly sweep that reconciles it with the directory and erases what is due, and by an
 * erasure by hand. `inactive` from the deactivation until the person is active again (`cancelled`) or erased
 * (`erased`). `inactive_since` is when the directory deactivated them or, for a deactivation Clew did not record (one
 * from before this table, or one whose port failed), when the sweep found it: the period counts from it. When the
 * erasure falls due is never stored: it follows from `inactive_since` and the organisation's period as it stands
 * (`competence_retention`), so a change of the period moves no row. The generation grows with every deactivation, so
 * an erasure planned for an earlier spell does nothing. No foreign key, as `competence_read_log` has none: a write here
 * takes no lock on `auth_person`, which the SCIM transaction holds while it tells the port. Kept after the erasure (ids
 * and times, no content), since a later deactivation of the same person takes the next generation.
 */
export const competenceErasures = pgTable(
  'competence_erasure',
  {
    personId: text('person_id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    state: text('state').$type<'inactive' | 'cancelled' | 'erased'>().notNull(),
    inactiveSince: timestamp('inactive_since', { withTimezone: true }),
    generation: integer('generation').notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [
    check('competence_erasure_state', sql`${t.state} IN ('inactive', 'cancelled', 'erased')`),
    check('competence_erasure_since', sql`${t.state} <> 'inactive' OR ${t.inactiveSince} IS NOT NULL`),
    check('competence_erasure_generation', sql`${t.generation} >= 0`),
    index('competence_erasure_organisation').on(t.organisationId, t.state),
    index('competence_erasure_inactive')
      .on(t.inactiveSince)
      .where(sql`${t.state} = 'inactive'`),
  ],
);
/**
 * D168: one entry of an organisation's year plan, what recurs over its year: template text an administrator wrote,
 * when it is on (`time`, a `YearPlanTime`), from how many days before it shows and the unit whose managers it is for
 * (null for every manager). Nothing about a person: whom it reaches is worked out when a page is read.
 */
export const yearPlanEntries = pgTable(
  'year_plan_entry',
  {
    id: text('id').primaryKey(),
    organisationId: text('organisation_id').notNull(),
    revision: integer('revision').notNull(),
    title: text('title').notNull(),
    body: text('body'),
    link: jsonb('link').$type<YearPlanLink>(),
    time: jsonb('time').$type<YearPlanTime>().notNull(),
    showDaysBefore: integer('show_days_before').notNull(),
    unitId: text('unit_id'),
    focus: boolean('focus').notNull(),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull(),
  },
  t => [
    index('year_plan_entry_organisation').on(t.organisationId, t.createdAt, t.id),
    check('year_plan_entry_revision', sql`${t.revision} >= 1`),
    check('year_plan_entry_show_days', sql`${t.showDaysBefore} BETWEEN 0 AND 90`),
  ],
);
