import { and, eq, gt, inArray, isNotNull, isNull, like, not, or, sql, type SQL, type SQLWrapper } from 'drizzle-orm';
import { alias } from 'drizzle-orm/pg-core';
import { database, schema, type Database, type Transaction } from '@clew/db';
import { writeAudit } from '@clew/db/threads';
import { UNIT_KEY } from '@clew/contracts/scim-group-key';
import { ENTITY_KEY_MAX, ID_MAX_LENGTH, type Employment } from '@clew/contracts';
import {
  ERASED,
  managersNamedOnUnit,
  titleOnUnit,
  unitGroupOf,
  type GroupRecord,
  type ReportingPerson,
  type UnitJob,
  type UserRecord,
  type UserSearch,
} from '../domain';
import type {
  ErasureTx,
  LeaverChange,
  LeaversTx,
  ProvisionStore,
  ProvisionTx,
  ReportScope,
  ReportCount,
  ReportPageRow,
  UserReads,
} from '../ports';

/**
 * Read the local user and grant tables. The directory is not read here: it is `directoryUsecases` over the provisioning
 * store, one read for either adapter. `db` is the server's pool unless a test names another database.
 */
export const postgresUserReads = (db: () => Database = database): Omit<UserReads, 'directory'> => ({
  async capabilities(personId) {
    const [row] = await db()
      .select({ capabilities: schema.accessGrants.capabilities })
      .from(schema.accessGrants)
      .where(eq(schema.accessGrants.personId, personId));
    return row?.capabilities ?? [];
  },
  async userName(personId) {
    // A NUL is nobody's id, and PostgreSQL refuses to compare one.
    if (personId.includes('\u0000')) return null;
    const [row] = await db()
      .select({ userName: schema.people.userName })
      .from(schema.people)
      .where(eq(schema.people.id, personId));
    return row?.userName ?? null;
  },
  async email(personId) {
    if (personId.includes('\u0000')) return null;
    const [row] = await db()
      .select({ email: schema.people.email })
      .from(schema.people)
      .where(eq(schema.people.id, personId));
    return row?.email || null;
  },
  async holders(readerId, userNames) {
    // A NUL names nobody, and PostgreSQL refuses to compare one.
    const names = [...new Set(userNames)].filter(name => name && !name.includes('\u0000'));
    if (!names.length || readerId.includes('\u0000')) return new Map();
    // Each name as asked beside the people of the reader's organisation it names: the same expression on both sides, in
    // the composed form (NFC) and without regard to case under ICU's root collation, so that a decomposed å is å and Å
    // and å are one letter on a database created with the C locale too (L12, L13). The holder's side is the expression
    // of the index `auth_person_user_name_nfc`; keep the two alike. Each name is looked up on its own, in a lateral
    // subquery that stops at two holders, which are enough to name nobody: as a join, a list of a few hundred names (a
    // manager's refresh, a declared view) was planned as one read of every person in the installation
    // (`tests/db/user-reads.test.ts`).
    const asked = sql.join(
      names.map(name => sql`(${name}::text)`),
      sql`, `,
    );
    const rows = await db().execute<{ asked: string; id: string }>(sql`
      select asked.name as asked, holder.id as id
      from auth_person reader
      cross join (values ${asked}) as asked(name)
      cross join lateral (
        select person.id from auth_person person
        where lower(normalize(person.user_name, NFC) collate "und-x-icu")
            = lower(normalize(asked.name, NFC) collate "und-x-icu")
          and person.organisation_id = reader.organisation_id
        limit 2) as holder
      where reader.id = ${readerId}`);
    const found = new Map<string, Set<string>>();
    for (const r of rows) found.set(r.asked, (found.get(r.asked) ?? new Set<string>()).add(r.id));
    // The unique index folds case under ICU on any database, so two people whose spellings compare alike here can only
    // be a row stored decomposed (NFD) beside a composed one; such a name names nobody rather than either of them.
    return new Map([...found].flatMap(([name, ids]) => (ids.size === 1 ? [[name, [...ids][0]!] as const] : [])));
  },
  async enabled(personId) {
    if (personId.includes('\u0000')) return undefined;
    const [row] = await db()
      .select({ enabled: schema.people.enabled })
      .from(schema.people)
      .where(eq(schema.people.id, personId));
    return row?.enabled;
  },
});
/**
 * A person's employments as the record carries them (D147): the rows of `auth_employment` in the directory's order,
 * each with only what it holds, so the list reads as the one that was written. The tables are named in full because the
 * list is read inside a select of the person, whose own `title` would otherwise be taken for the employment's.
 */
const employmentsOf = sql<Employment[]>`coalesce((
  select jsonb_agg(
    jsonb_strip_nulls(jsonb_build_object(
      'unitId', job.unit_id,
      'externalId', job.external_id,
      'primary', case when job.is_primary then true end,
      'title', job.title,
      'employmentType', job.employment_type,
      'startDate', job.start_date,
      'employmentPercentage', job.employment_percentage,
      'managerId', job.manager_id
    )) order by job.position)
  from auth_employment job
  where job.person_id = auth_person.id
), '[]'::jsonb)`;
/**
 * A unit's list reads where each employment is, what it is called and whom it names, in the directory's order: a person
 * on two units has the title and the manager of the employment on each (`titleOnUnit`, `managersNamedOnUnit`).
 */
const unitJobs = sql`coalesce((
  select jsonb_agg(jsonb_strip_nulls(jsonb_build_object(
      'unitId', job.unit_id,
      'title', job.title,
      'managerId', job.manager_id
    )) order by job.position)
  from auth_employment job
  where job.person_id = person.id
), '[]'::jsonb)`;
/** Replaces the person's employments with the list as sent, in its order. */
const writeEmployments = async (tx: Transaction, personId: string, list: readonly Employment[]) => {
  await tx.delete(schema.employments).where(eq(schema.employments.personId, personId));
  if (!list.length) return;
  await tx.insert(schema.employments).values(
    list.map((job, position) => ({
      personId,
      position,
      unitId: job.unitId,
      externalId: job.externalId ?? null,
      primary: job.primary === true,
      managerId: job.managerId ?? null,
      title: job.title ?? null,
      employmentType: job.employmentType ?? null,
      startDate: job.startDate ?? null,
      employmentPercentage: job.employmentPercentage ?? null,
    })),
  );
};
// Both aggregates and bounded page reads use the same employment and eligibility predicates. Who is listed
// (`listedReport`) is `isAskablePerson` of the contracts in SQL, and a name is matched (`matchesName`) as
// `entityNameHolds` matches one: the store's contract (`tests/scim-store-contract.ts`) holds each pair together.
const reportScope = (scope: ReportScope) => sql`job.manager_id = ${scope.managerId}
  and person.organisation_id = ${scope.organisationId} and person.id <> ${scope.managerId}
  ${scope.above.length ? sql`and person.id not in ${scope.above}` : sql``}`;
const listedReport = sql`person.enabled and char_length(person.id) between 1 and ${ID_MAX_LENGTH}
  and char_length(person.user_name) between 1 and ${ENTITY_KEY_MAX}`;
const matchesName = (terms: readonly string[]) =>
  terms.some(t => t.includes('\u0000'))
    ? sql`false`
    : terms.length
      ? sql.join(
          terms.map(term => sql`strpos(lower(normalize(person.name, NFC) collate "sv-x-icu"), ${term}) > 0`),
          sql` and `,
        )
      : sql`true`;
const personRowHasPhoto = schema.personHasPhoto(alias(schema.people, 'person'));
const userColumns = {
  id: schema.people.id,
  organisationId: schema.people.organisationId,
  externalId: schema.people.externalId,
  userName: schema.people.userName,
  name: schema.people.name,
  email: schema.people.email,
  photos: schema.people.photos,
  phoneNumbers: schema.people.phoneNumbers,
  employments: employmentsOf,
  title: schema.people.title,
  enabled: schema.people.enabled,
  createdAt: schema.people.createdAt,
  updatedAt: schema.people.updatedAt,
};
const groupColumns = {
  id: schema.groups.id,
  organisationId: schema.groups.organisationId,
  externalId: schema.groups.externalId,
  label: schema.groups.label,
  parentUnitId: schema.groups.parentUnitId,
  unitIdentifiers: schema.groups.unitIdentifiers,
  createdAt: schema.groups.createdAt,
  updatedAt: schema.groups.updatedAt,
};
/**
 * D99: a node of the tree is a `unit:` group; the unit id is what follows the key (`unitGroupOf`). The rows this
 * selects are read with `nodesOf`: a unit key written wrong, which a group stored before D96 may carry, names no unit.
 * The prefix is in the text, never a parameter, so the planner reads it as a range of `auth_group_organisation_key`
 * (DE-L12).
 */
const isUnitGroup = sql`${schema.groups.externalId} like ${sql.raw(`'${UNIT_KEY}%'`)}`;
const nodesOf = <R extends { externalId: string | null }>(rows: readonly R[]) =>
  rows.flatMap(row => {
    const id = unitGroupOf(row.externalId);
    return id === undefined ? [] : [{ ...row, id }];
  });
type UserRow = Omit<UserRecord, 'createdAt' | 'updatedAt'> & { createdAt: Date; updatedAt: Date };
type GroupRow = Omit<GroupRecord, 'createdAt' | 'updatedAt'> & { createdAt: Date; updatedAt: Date };
const userRecord = (r: UserRow): UserRecord => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});
const groupRecord = (r: GroupRow): GroupRecord => ({
  ...r,
  createdAt: r.createdAt.toISOString(),
  updatedAt: r.updatedAt.toISOString(),
});
/**
 * A user name or a group's name as it is compared without regard to case (RFC 7643: `caseExact: false`): folded by
 * ICU's root locale, whatever collation the database was created with, which is the expression of the unique index on
 * user names. A plain `lower` folds only A to Z under the locale C, where `Åsa` and `åsa` were two people (L13). Every
 * comparison in this store that folds case uses it on both sides, the people list's search included, so the two sides
 * fold alike and the index serves a lookup by user name.
 */
const caseless = (value: SQLWrapper | string) => sql`lower(${value} collate "und-x-icu")`;
/** `userName` is compared without regard to case, `externalId` exactly; as the unique indexes do. */
const userMatch = (by: 'userName' | 'externalId', value: string) =>
  by === 'userName'
    ? sql`${caseless(schema.people.userName)} = ${caseless(value)}`
    : eq(schema.people.externalId, value);
/**
 * The lock a derivation takes on a person and a write takes on a group. `NO KEY UPDATE`, not `UPDATE`: a membership or
 * assignment row inserted by another transaction holds a key-share lock on the person through its foreign key, and
 * `FOR UPDATE` would wait for it while that transaction waits for this one. Two holders of this lock still exclude
 * each other, which is all the serialisation needs (`tests/db/postgres-scim-concurrency.test.ts`).
 */
const ROW_LOCK = 'no key update' as const;
const groupColumn = { externalId: schema.groups.externalId, label: schema.groups.label } as const;
/** How many membership rows one statement writes or removes. */
const MEMBER_BATCH = 5000;
/**
 * A person's units from the two tables that hold them (D149): a row for each unit they belong to and one for each
 * they lead. A reader groups them into one a unit, `manager` where they lead it and `belongs` where they are of it.
 */
const heldUnits = sql`select person_id, unit_id, false as leads from auth_assignment union all select person_id, unit_id, true as leads from auth_unit_lead`;
/**
 * D100: the people list's search as conditions on `auth_person`, and the group picker's (D85) on `auth_group`. A word is
 * matched as written, so `%` and `_` in it are escaped; in the composed form (NFC) on both sides, so a word or a value
 * stored decomposed is the same letters as a composed one (L12); and without regard to case as a user name is compared
 * (`caseless`): a database created with the locale C folds only a to z by itself, so å, ä and ö fold the same in every
 * installation, however its database was created.
 */
const folded = (column: SQL, pattern: string) =>
  sql`${caseless(sql`normalize(${column}, NFC)`)} like ${caseless(sql`normalize(${pattern}::text, NFC)`)}`;
const personHas = (table: SQL, ...conditions: Array<SQL | undefined>) =>
  sql`exists (select 1 from ${table} where ${and(...conditions)})`;
function userSearchConditions(search: UserSearch): Array<SQL | undefined> {
  const granted = personHas(sql`${schema.accessGrants}`, eq(schema.accessGrants.personId, schema.people.id)),
    bound = personHas(sql`${schema.identityBindings}`, eq(schema.identityBindings.personId, schema.people.id));
  return [
    search.personId === undefined ? undefined : eq(schema.people.id, search.personId),
    ...(search.words ?? []).map(word => {
      const pattern = '%' + word.replace(/[\\%_]/g, '\\$&') + '%';
      return or(
        folded(sql`${schema.people.name}`, pattern),
        folded(sql`${schema.people.userName}`, pattern),
        folded(sql`${schema.people.email}`, pattern),
        folded(sql`${schema.people.title}`, pattern),
        // D114: the titles of the person's employments, which the list shows before the core title.
        sql`exists (select 1 from auth_employment job where job.person_id = ${schema.people.id} and ${folded(sql`job.title`, pattern)})`,
      );
    }),
    // D149: a unit somebody leads is theirs as its manager, and one they belong to without leading it as an
    // employee; a unit alone is either.
    search.unitIds || search.role
      ? or(
          search.role === 'employee'
            ? undefined
            : personHas(
                sql`${schema.unitLeads}`,
                eq(schema.unitLeads.personId, schema.people.id),
                search.unitIds ? inArray(schema.unitLeads.unitId, [...search.unitIds]) : undefined,
              ),
          search.role === 'manager'
            ? undefined
            : personHas(
                sql`${schema.assignments}`,
                eq(schema.assignments.personId, schema.people.id),
                search.unitIds ? inArray(schema.assignments.unitId, [...search.unitIds]) : undefined,
                search.role === 'employee'
                  ? sql`not exists (select 1 from ${schema.unitLeads} where ${schema.unitLeads.personId} = ${schema.assignments.personId} and ${schema.unitLeads.unitId} = ${schema.assignments.unitId})`
                  : undefined,
              ),
        )
      : undefined,
    search.status === 'disabled'
      ? eq(schema.people.enabled, false)
      : search.status === 'no-access'
        ? and(eq(schema.people.enabled, true), not(granted))
        : search.status === 'signed-in'
          ? and(eq(schema.people.enabled, true), granted, bound)
          : search.status === 'not-signed-in'
            ? and(eq(schema.people.enabled, true), granted, not(bound))
            : undefined,
    search.capability === undefined
      ? undefined
      : personHas(
          sql`${schema.accessGrants}`,
          eq(schema.accessGrants.personId, schema.people.id),
          sql`${schema.accessGrants.capabilities} @> ${JSON.stringify([search.capability])}::jsonb`,
        ),
  ];
}
const provisionerColumns = {
  id: schema.provisioners.id,
  organisationId: schema.provisioners.organisationId,
  label: schema.provisioners.label,
  lastSeenAt: schema.provisioners.lastSeenAt,
};
const previousColumns = {
  previousTokenDigest: schema.provisioners.previousTokenDigest,
  previousValidUntil: schema.provisioners.previousValidUntil,
};
/** Until when a rotated-out token answers, as stored: null when there is none. Whether that is still ahead is the use case's to say. */
const previousUntil = (digest: string | null, until: Date | null) =>
  digest !== null && until !== null ? until.toISOString() : null;
const provisionerRecord = (r: { id: string; organisationId: string; label: string; lastSeenAt: Date | null }) => ({
  ...r,
  lastSeenAt: r.lastSeenAt?.toISOString() ?? null,
});
/**
 * What a store's transactions run on: the pool, or a transaction the caller holds. A transaction's own `transaction`
 * takes no options, since a savepoint keeps the isolation of the transaction it is in.
 */
type Runner = {
  transaction<T>(fn: (tx: Transaction) => Promise<T>, config?: Parameters<Database['transaction']>[1]): Promise<T>;
};
/**
 * What the provisioning store tells beyond its own tables (D108 item 14), bound in composition: `leavers` builds the
 * leavers port on the transaction it is given, and `leaverFailed` hears of a call that failed.
 */
export interface ProvisionStoreOptions {
  leavers?: (tx: Transaction) => LeaversTx;
  leaverFailed?: (error: unknown, change: LeaverChange, kind: keyof LeaversTx) => void;
  /**
   * The erasure port (D123) on the transaction it is given: what other domains clear of a person an erasure erases, in
   * that same transaction and with no savepoint, so a failure fails the erasure. Without it nothing is cleared.
   */
  erasure?: (tx: Transaction) => ErasureTx;
  /**
   * What the store's transactions run on: the server's pool unless a test names another database, as the store contract
   * does with one created with the locale C (L13), or a transaction the caller holds and that may not wait for a second
   * connection (L1): each transaction of the store is then a savepoint in it, asked one at a time, and reads at that
   * transaction's isolation, so such a store is not asked for a snapshot.
   */
  db?: () => Runner;
}
/** The erasure port of a store built without a binding: nothing in another domain is cleared. */
const clearsNothing: ErasureTx = { invitee: async () => ({ invitations: 0, planningRows: 0, drafts: 0 }) };
/** The longest a leavers call may wait for a lock before it is given up and left to the domain's own reconciliation. */
const LEAVERS_LOCK_TIMEOUT = '2s';
/** The provisioning tables and the grant projection (D68, D85) inside one Postgres transaction (`options.db`). */
export function postgresProvisionStore(options: ProvisionStoreOptions = {}): ProvisionStore {
  const db = options.db ?? database;
  /**
   * The leavers port of one transaction (D108 item 14, D113: nothing beside a deactivation may keep a leaver's access).
   * Each call runs in a savepoint of the change's transaction with a lock timeout, so what the domain writes commits or
   * rolls back with the change, it waits for a lock at most `LEAVERS_LOCK_TIMEOUT`, and a call that fails, by an error
   * or by the timeout, is rolled back to the savepoint and reported, and the change itself goes on and commits. The
   * domain finds what it missed from the directory later (the competence module's sweep). Without a binding a change
   * of `active` is told to nobody: a store for what never deactivates anyone.
   */
  const leaversOf = (tx: Transaction): LeaversTx => {
    const tell = (kind: keyof LeaversTx) => async (change: LeaverChange) => {
      if (!options.leavers) return;
      try {
        await tx.transaction(async savepoint => {
          await savepoint.execute(sql`set local lock_timeout = ${sql.raw(`'${LEAVERS_LOCK_TIMEOUT}'`)}`);
          await options.leavers!(savepoint)[kind](change);
        });
        // A setting made in a savepoint that was released lasts the transaction: the change's own work waits as before.
        await tx.execute(sql`set local lock_timeout to default`);
      } catch (error) {
        options.leaverFailed?.(error, change, kind);
      }
    };
    return { deactivated: tell('deactivated'), reactivated: tell('reactivated') };
  };
  const txOf = (tx: Transaction): ProvisionTx => ({
    leavers: leaversOf(tx),
    erasure: options.erasure?.(tx) ?? clearsNothing,
    async lockPerson(id) {
      const [row] = await tx
        .select({ id: schema.people.id, organisationId: schema.people.organisationId })
        .from(schema.people)
        .where(eq(schema.people.id, id))
        .for(ROW_LOCK);
      return row;
    },
    async lockPeople(ids) {
      // In id order byte by byte, as `touchUsers` takes them and a derivation takes one at a time: the rows are locked
      // in the order the statement sorts them, before any of them is written.
      const sorted = [...new Set(ids)].sort();
      for (let at = 0; at < sorted.length; at += MEMBER_BATCH)
        await tx
          .select({ id: schema.people.id })
          .from(schema.people)
          .where(inArray(schema.people.id, sorted.slice(at, at + MEMBER_BATCH)))
          .orderBy(sql`${schema.people.id} collate "C"`)
          .for(ROW_LOCK);
    },
    async lockUnits(unitIds) {
      // An advisory lock, since a new unit has no row to lock yet; in id order, as people are locked.
      for (const id of [...new Set(unitIds)].sort())
        await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'clew.unit:' + id}, 0))`);
    },
    async lockTree(organisationId) {
      await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${'clew.unit-tree:' + organisationId}, 0))`);
    },
    async lockGroupCapabilities(organisationId, mode) {
      // An advisory lock, as the tree's: shared by the writes that read the rows, exclusive for one that changes them.
      const key = sql`hashtextextended(${'clew.group-capabilities:' + organisationId}, 0)`;
      await tx.execute(
        mode === 'change'
          ? sql`select pg_advisory_xact_lock(${key})`
          : sql`select pg_advisory_xact_lock_shared(${key})`,
      );
    },
    async memberships(personId) {
      const rows = await tx
        .select({ externalId: schema.groups.externalId, label: schema.groups.label })
        .from(schema.groupMembers)
        .innerJoin(schema.groups, eq(schema.groups.id, schema.groupMembers.groupId))
        .where(and(eq(schema.groupMembers.personId, personId), isNotNull(schema.groups.externalId)))
        .orderBy(schema.groups.externalId);
      return rows.map(r => ({ externalId: r.externalId!, label: r.label }));
    },
    async members(groupExternalId) {
      const rows = await tx
        .select({ personId: schema.groupMembers.personId })
        .from(schema.groupMembers)
        .innerJoin(schema.groups, eq(schema.groups.id, schema.groupMembers.groupId))
        .where(eq(schema.groups.externalId, groupExternalId))
        .orderBy(schema.groupMembers.personId);
      return rows.map(r => r.personId);
    },
    async groupCapabilities(organisationId) {
      return tx
        .select({
          groupExternalId: schema.groupCapabilities.groupExternalId,
          capability: schema.groupCapabilities.capability,
        })
        .from(schema.groupCapabilities)
        .where(eq(schema.groupCapabilities.organisationId, organisationId));
    },
    async groupRelations(organisationId) {
      return tx
        .select({
          groupExternalId: schema.groupRelations.groupExternalId,
          relation: schema.groupRelations.relation,
        })
        .from(schema.groupRelations)
        .where(eq(schema.groupRelations.organisationId, organisationId));
    },
    async unitLabels(ids, organisationId) {
      if (!ids.length) return {};
      const rows = await tx
        .select({ id: schema.units.id, label: schema.units.label })
        .from(schema.units)
        .where(and(inArray(schema.units.id, [...ids]), eq(schema.units.organisationId, organisationId)));
      return Object.fromEntries(rows.map(r => [r.id, r.label]));
    },
    async writeUnits(organisationId, units) {
      for (const u of units)
        await tx
          .insert(schema.units)
          .values({ id: u.id, organisationId, label: u.label })
          // The organisation too: a row left by another organisation's unit that is gone is taken over whole (D101).
          .onConflictDoUpdate({ target: schema.units.id, set: { label: u.label, organisationId } });
    },
    async replaceUnits(personId, held) {
      await tx.delete(schema.assignments).where(eq(schema.assignments.personId, personId));
      await tx.delete(schema.unitLeads).where(eq(schema.unitLeads.personId, personId));
      const belongs = [...new Set(held.belongs)],
        leads = [...new Set(held.leads)];
      if (belongs.length) await tx.insert(schema.assignments).values(belongs.map(unitId => ({ personId, unitId })));
      if (leads.length) await tx.insert(schema.unitLeads).values(leads.map(unitId => ({ personId, unitId })));
    },
    async organisationOf(personId) {
      // A NUL is nobody's id, and PostgreSQL refuses to compare one.
      if (personId.includes('\u0000')) return undefined;
      const [row] = await tx
        .select({ organisationId: schema.people.organisationId })
        .from(schema.people)
        .where(eq(schema.people.id, personId));
      return row?.organisationId;
    },
    async employedOn(organisationId, unitId) {
      // A NUL names no unit, and PostgreSQL refuses to compare one.
      if (unitId.includes('\u0000')) return [];
      const rows = await tx
        .selectDistinct({ id: schema.employments.personId })
        .from(schema.employments)
        .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
        .where(and(eq(schema.employments.unitId, unitId), eq(schema.people.organisationId, organisationId)))
        .orderBy(schema.employments.personId);
      return rows.map(row => row.id);
    },
    async hasReports(organisationId, personId) {
      // A NUL is nobody's id, and PostgreSQL refuses to compare one.
      if (personId.includes('\u0000')) return false;
      const [row] = await tx.execute<{ found: boolean }>(sql`
        select exists (
          select 1 from auth_employment job
          join auth_person report on report.id = job.person_id
          where job.manager_id = ${personId}
            and report.organisation_id = ${organisationId}
            and report.enabled
            and report.id <> ${personId}
            and not exists (
              select 1 from auth_employment own where own.person_id = ${personId} and own.manager_id = report.id
            )
        ) as found`);
      return row?.found === true;
    },
    async grant(personId) {
      const [row] = await tx
        .select({
          unitId: schema.accessGrants.unitId,
          unitLabel: schema.accessGrants.unitLabel,
          role: schema.accessGrants.role,
          capabilities: schema.accessGrants.capabilities,
          relations: schema.accessGrants.relations,
          assignments: schema.accessGrants.assignments,
        })
        .from(schema.accessGrants)
        .where(eq(schema.accessGrants.personId, personId));
      if (!row) return undefined;
      // As the memory store holds it: `relations` only when the person holds one (D121), `assignments` unless the
      // person's one unit and role say it all (D135, D149).
      const { relations, assignments, ...rest } = row;
      return {
        ...rest,
        ...(relations.length ? { relations } : {}),
        ...(assignments.length ? { assignments } : {}),
      };
    },
    async writeGrant(personId, grant) {
      if (!grant) {
        await tx.delete(schema.accessGrants).where(eq(schema.accessGrants.personId, personId));
        return;
      }
      const values = {
        unitId: grant.unitId,
        unitLabel: grant.unitLabel,
        role: grant.role,
        capabilities: [...grant.capabilities],
        relations: [...(grant.relations ?? [])],
        assignments: (grant.assignments ?? []).map(a => ({ unitId: a.unitId, unitLabel: a.unitLabel, role: a.role })),
      };
      await tx
        .insert(schema.accessGrants)
        .values({ personId, ...values })
        .onConflictDoUpdate({ target: schema.accessGrants.personId, set: values });
    },
    async positionsOf(personId) {
      return (
        tx
          .select({ code: schema.positions.code, label: schema.positions.label })
          .from(schema.personPositions)
          .innerJoin(schema.positions, eq(schema.positions.id, schema.personPositions.positionId))
          .where(eq(schema.personPositions.personId, personId))
          // By the code as text, without a locale: the order the memory adapter and the derivation use.
          .orderBy(sql`${schema.positions.code} collate "C"`)
      );
    },
    async positionLabels(organisationId, codes) {
      if (!codes.length) return {};
      const rows = await tx
        .select({ code: schema.positions.code, label: schema.positions.label })
        .from(schema.positions)
        .where(and(eq(schema.positions.organisationId, organisationId), inArray(schema.positions.code, [...codes])));
      return Object.fromEntries(rows.map(r => [r.code, r.label]));
    },
    async writePositions(organisationId, positions) {
      for (const p of positions)
        await tx
          .insert(schema.positions)
          .values({ id: crypto.randomUUID(), organisationId, code: p.code, label: p.label })
          .onConflictDoUpdate({
            target: [schema.positions.organisationId, schema.positions.code],
            set: { label: p.label },
          });
    },
    async removePositions(organisationId, codes) {
      if (!codes.length) return;
      // The holds go with the row (`on delete cascade`).
      await tx
        .delete(schema.positions)
        .where(and(eq(schema.positions.organisationId, organisationId), inArray(schema.positions.code, [...codes])));
    },
    async replacePositions(personId, organisationId, codes) {
      await tx.delete(schema.personPositions).where(eq(schema.personPositions.personId, personId));
      if (!codes.length) return;
      const rows = await tx
        .select({ id: schema.positions.id })
        .from(schema.positions)
        .where(and(eq(schema.positions.organisationId, organisationId), inArray(schema.positions.code, [...codes])));
      if (rows.length)
        await tx.insert(schema.personPositions).values(rows.map(row => ({ personId, positionId: row.id })));
    },
    audit: entry => writeAudit(tx, entry),
    async provisioner(tokenDigest, at) {
      const [row] = await tx
        .select(provisionerColumns)
        .from(schema.provisioners)
        .where(
          and(
            isNull(schema.provisioners.revokedAt),
            or(
              eq(schema.provisioners.tokenDigest, tokenDigest),
              and(
                eq(schema.provisioners.previousTokenDigest, tokenDigest),
                gt(schema.provisioners.previousValidUntil, new Date(at)),
              ),
            ),
          ),
        );
      return row && provisionerRecord(row);
    },
    async touchProvisioner(id, at, seenBefore) {
      // A second request waits for the first one's row and then finds the time already moved.
      const moved = await tx
        .update(schema.provisioners)
        .set({ lastSeenAt: new Date(at) })
        .where(
          and(
            eq(schema.provisioners.id, id),
            seenBefore === null
              ? isNull(schema.provisioners.lastSeenAt)
              : eq(schema.provisioners.lastSeenAt, new Date(seenBefore)),
          ),
        )
        .returning({ id: schema.provisioners.id });
      return moved.length > 0;
    },
    async provisioners(organisationId) {
      const rows = await tx
        .select({ ...provisionerColumns, ...previousColumns })
        .from(schema.provisioners)
        .where(and(eq(schema.provisioners.organisationId, organisationId), isNull(schema.provisioners.revokedAt)))
        .orderBy(schema.provisioners.id);
      return rows.map(({ previousTokenDigest, previousValidUntil, ...row }) => ({
        ...provisionerRecord(row),
        previousValidUntil: previousUntil(previousTokenDigest, previousValidUntil),
      }));
    },
    async provisionerById(id) {
      const [row] = await tx
        .select({
          id: schema.provisioners.id,
          organisationId: schema.provisioners.organisationId,
          label: schema.provisioners.label,
          revokedAt: schema.provisioners.revokedAt,
          ...previousColumns,
        })
        .from(schema.provisioners)
        .where(eq(schema.provisioners.id, id))
        .for('update');
      return (
        row && {
          id: row.id,
          organisationId: row.organisationId,
          label: row.label,
          revoked: row.revokedAt !== null,
          previousValidUntil: previousUntil(row.previousTokenDigest, row.previousValidUntil),
        }
      );
    },
    async issueProvisioner({ id, createdAt, ...record }) {
      const fresh = {
        ...record,
        createdAt: new Date(createdAt),
        revokedAt: null,
        lastSeenAt: null,
        previousTokenDigest: null,
        previousValidUntil: null,
      };
      // A new row, or else the organisation's own revoked row. The insert waits for another transaction that is
      // writing the same id and then does nothing, so of two issues at once one is taken and the other is not.
      const inserted = await tx
        .insert(schema.provisioners)
        .values({ id, ...fresh })
        .onConflictDoNothing({ target: schema.provisioners.id })
        .returning({ id: schema.provisioners.id });
      if (inserted.length) return true;
      const reissued = await tx
        .update(schema.provisioners)
        .set(fresh)
        .where(
          and(
            eq(schema.provisioners.id, id),
            isNotNull(schema.provisioners.revokedAt),
            eq(schema.provisioners.organisationId, record.organisationId),
          ),
        )
        .returning({ id: schema.provisioners.id });
      return reissued.length > 0;
    },
    async rotateProvisioner(id, tokenDigest, previousValidUntil) {
      await tx
        .update(schema.provisioners)
        .set({
          tokenDigest,
          // The column on the right is the row as it was: the digest this write replaces.
          previousTokenDigest: previousValidUntil === null ? null : sql`${schema.provisioners.tokenDigest}`,
          previousValidUntil: previousValidUntil === null ? null : new Date(previousValidUntil),
        })
        .where(eq(schema.provisioners.id, id));
    },
    async revokeProvisioner(id, at) {
      await tx
        .update(schema.provisioners)
        .set({ revokedAt: new Date(at), previousTokenDigest: null, previousValidUntil: null })
        .where(eq(schema.provisioners.id, id));
    },
    async usersAmong(organisationId, ids) {
      const found: string[] = [];
      // In pieces a statement takes: a group of ten thousand members is ten reads, not ten thousand.
      for (let at = 0; at < ids.length; at += 1000) {
        const rows = await tx
          .select({ id: schema.people.id })
          .from(schema.people)
          .where(
            and(eq(schema.people.organisationId, organisationId), inArray(schema.people.id, ids.slice(at, at + 1000))),
          );
        found.push(...rows.map(row => row.id));
      }
      return found;
    },
    async readUser(organisationId, id, lock) {
      const where = and(eq(schema.people.organisationId, organisationId), eq(schema.people.id, id));
      if (lock) {
        // After waiting for a writer, the next statement sees the employments it committed with the person.
        const [held] = await tx.select({ id: schema.people.id }).from(schema.people).where(where).for(ROW_LOCK);
        if (!held) return undefined;
      }
      const [row] = await tx.select(userColumns).from(schema.people).where(where);
      return row && userRecord(row);
    },
    async findUser(by, value) {
      const [row] = await tx.select(userColumns).from(schema.people).where(userMatch(by, value));
      return row && userRecord(row);
    },
    async listUsers(organisationId, page, filter) {
      const where = filter
        ? and(eq(schema.people.organisationId, organisationId), userMatch(filter.attribute, filter.value))
        : eq(schema.people.organisationId, organisationId);
      const [counted] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.people)
        .where(where);
      const rows = page.count
        ? await tx
            .select(userColumns)
            .from(schema.people)
            .where(where)
            .orderBy(schema.people.id)
            .limit(page.count)
            .offset(page.startIndex - 1)
        : [];
      return { total: counted?.total ?? 0, rows: rows.map(userRecord) };
    },
    async insertUser({ employments, ...record }) {
      await tx.insert(schema.people).values({
        ...record,
        createdAt: new Date(record.createdAt),
        updatedAt: new Date(record.updatedAt),
      });
      await writeEmployments(tx, record.id, employments);
    },
    async updateUser(id, { updatedAt, employments, ...fields }) {
      if (employments !== undefined) await writeEmployments(tx, id, employments);
      await tx
        .update(schema.people)
        .set({
          ...fields,
          updatedAt: new Date(updatedAt),
          // Compared with the name as it was (the columns on the right are the row before the write): only a new name
          // is a change of the groups that list the person.
          ...(fields.name === undefined
            ? {}
            : {
                nameChangedAt: sql`case when ${schema.people.name} is distinct from ${fields.name}::text
                  then ${updatedAt}::timestamptz else ${schema.people.nameChangedAt} end`,
              }),
        })
        .where(eq(schema.people.id, id));
    },
    async touchUsers(ids, updatedAt) {
      // Held in id order before they are written, the order in which a derivation locks people one at a time: two
      // writes that share people queue behind each other instead of waiting on each other. Byte by byte (`collate
      // "C"`), the order JavaScript's sort gives the ids Clew makes, whatever the database collates.
      const sorted = [...new Set(ids)].sort();
      for (let at = 0; at < sorted.length; at += MEMBER_BATCH) {
        const held = tx
          .select({ id: schema.people.id })
          .from(schema.people)
          .where(inArray(schema.people.id, sorted.slice(at, at + MEMBER_BATCH)))
          .orderBy(sql`${schema.people.id} collate "C"`)
          .for(ROW_LOCK);
        await tx
          .update(schema.people)
          .set({ updatedAt: new Date(updatedAt) })
          .where(inArray(schema.people.id, held));
      }
    },
    async userGroups(personId) {
      return tx
        .select({ id: schema.groups.id, externalId: schema.groups.externalId, label: schema.groups.label })
        .from(schema.groupMembers)
        .innerJoin(schema.groups, eq(schema.groups.id, schema.groupMembers.groupId))
        .where(eq(schema.groupMembers.personId, personId))
        .orderBy(schema.groups.id);
    },
    async readGroup(organisationId, id, lock) {
      const query = tx
        .select(groupColumns)
        .from(schema.groups)
        .where(and(eq(schema.groups.id, id), eq(schema.groups.organisationId, organisationId)));
      const [row] = await (lock ? query.for(ROW_LOCK) : query);
      return row && groupRecord(row);
    },
    async findGroup(by, value) {
      const [row] = await tx.select(groupColumns).from(schema.groups).where(eq(groupColumn[by], value));
      return row && groupRecord(row);
    },
    async listGroups(organisationId, page, filter) {
      // `displayName` without regard to case, as the served schema says (`caseExact: false`); `externalId` exactly.
      const where = filter
        ? and(
            eq(schema.groups.organisationId, organisationId),
            filter.attribute === 'label'
              ? sql`${caseless(schema.groups.label)} = ${caseless(filter.value)}`
              : eq(groupColumn[filter.attribute], filter.value),
          )
        : eq(schema.groups.organisationId, organisationId);
      const [counted] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.groups)
        .where(where);
      const rows = page.count
        ? await tx
            .select(groupColumns)
            .from(schema.groups)
            .where(where)
            .orderBy(schema.groups.id)
            .limit(page.count)
            .offset(page.startIndex - 1)
        : [];
      return { total: counted?.total ?? 0, rows: rows.map(groupRecord) };
    },
    async insertGroup(record) {
      await tx.insert(schema.groups).values({
        ...record,
        createdAt: new Date(record.createdAt),
        updatedAt: new Date(record.updatedAt),
      });
    },
    async updateGroup(id, { updatedAt, ...fields }) {
      await tx
        .update(schema.groups)
        .set({ ...fields, updatedAt: new Date(updatedAt) })
        .where(eq(schema.groups.id, id));
    },
    async deleteGroup(id) {
      await tx.delete(schema.groups).where(eq(schema.groups.id, id));
    },
    async groupMembers(groupId) {
      const rows = await tx
        .select({ id: schema.people.id, name: schema.people.name, nameChangedAt: schema.people.nameChangedAt })
        .from(schema.groupMembers)
        .innerJoin(schema.people, eq(schema.people.id, schema.groupMembers.personId))
        .where(eq(schema.groupMembers.groupId, groupId))
        .orderBy(schema.people.id);
      return rows.map(row => ({ ...row, nameChangedAt: row.nameChangedAt?.toISOString() ?? null }));
    },
    async memberNamesChanged(groupIds) {
      const changed = new Map<string, string>();
      // In pieces a statement takes, as `groupLabels` reads them; only the members whose name has changed are counted.
      for (let at = 0; at < groupIds.length; at += 1000) {
        const rows = await tx
          .select({
            groupId: schema.groupMembers.groupId,
            at: sql`max(${schema.people.nameChangedAt})`.mapWith(schema.people.nameChangedAt),
          })
          .from(schema.groupMembers)
          .innerJoin(schema.people, eq(schema.people.id, schema.groupMembers.personId))
          .where(
            and(
              inArray(schema.groupMembers.groupId, groupIds.slice(at, at + 1000)),
              isNotNull(schema.people.nameChangedAt),
            ),
          )
          .groupBy(schema.groupMembers.groupId);
        for (const row of rows) changed.set(row.groupId, row.at.toISOString());
      }
      return changed;
    },
    async setGroupMembers(groupId, personIds) {
      // Only who came and who went is written, a few thousand rows a statement: a group of ten thousand that gains one
      // member is one row, and a group of any size stays under the driver's limit on parameters.
      const wanted = new Set(personIds),
        held = new Set(
          (
            await tx
              .select({ personId: schema.groupMembers.personId })
              .from(schema.groupMembers)
              .where(eq(schema.groupMembers.groupId, groupId))
          ).map(r => r.personId),
        ),
        gone = [...held].filter(id => !wanted.has(id)),
        come = [...wanted].filter(id => !held.has(id));
      for (let i = 0; i < gone.length; i += MEMBER_BATCH)
        await tx
          .delete(schema.groupMembers)
          .where(
            and(
              eq(schema.groupMembers.groupId, groupId),
              inArray(schema.groupMembers.personId, gone.slice(i, i + MEMBER_BATCH)),
            ),
          );
      for (let i = 0; i < come.length; i += MEMBER_BATCH)
        await tx
          .insert(schema.groupMembers)
          .values(come.slice(i, i + MEMBER_BATCH).map(personId => ({ groupId, personId })));
    },
    async searchUsers(organisationId, search, page) {
      const where = and(eq(schema.people.organisationId, organisationId), ...userSearchConditions(search));
      const [counted] = await tx
        .select({ total: sql<number>`count(*)::int` })
        .from(schema.people)
        .where(where);
      // Swedish order (å, ä and ö after z) from the ICU collation, which every build of PostgreSQL with ICU carries.
      const rows = page.count
        ? await tx
            .select(userColumns)
            .from(schema.people)
            .where(where)
            .orderBy(sql`${schema.people.name} collate "sv-x-icu"`, schema.people.id)
            .limit(page.count)
            .offset(page.startIndex - 1)
        : [];
      return { total: counted?.total ?? 0, rows: rows.map(userRecord) };
    },
    async assignmentsOf(personId) {
      if (personId.includes('\u0000')) return [];
      return [
        ...(await tx.execute<{ unitId: string; unitLabel: string; role: 'manager' | 'employee'; belongs: boolean }>(sql`
          select held.unit_id as "unitId", unit.label as "unitLabel",
            case when bool_or(held.leads) then 'manager' else 'employee' end as role,
            bool_or(not held.leads) as belongs
          from (${heldUnits}) held
          join auth_unit unit on unit.id = held.unit_id
          where held.person_id = ${personId}
          group by held.unit_id, unit.label
          order by held.unit_id`)),
      ];
    },
    async reportingPeople(organisationId) {
      return tx.execute<ReportingPerson>(sql`
        select person.id, g.unit_id as "homeUnitId",
          coalesce((select jsonb_agg(a.unit_id) from auth_assignment a where a.person_id = person.id), '[]'::jsonb) as "unitIds",
          coalesce((select jsonb_agg(jsonb_build_object('unitId', e.unit_id, 'managerId', e.manager_id))
                    from auth_employment e where e.person_id = person.id and e.manager_id is not null), '[]'::jsonb) as jobs
        from auth_person person left join auth_access_grant g on g.person_id = person.id
        where person.organisation_id = ${organisationId} and person.enabled`);
    },
    async managersNamed(organisationId, personIds) {
      if (personIds && !personIds.length) return [];
      const pairs: Array<{ personId: string; managerId: string }> = [];
      const ids = personIds ? [...new Set(personIds)].filter(id => !id.includes('\u0000')) : [undefined];
      for (let at = 0; at < ids.length; at += MEMBER_BATCH) {
        const slice = personIds ? (ids.slice(at, at + MEMBER_BATCH) as string[]) : undefined;
        const rows = await tx
          .selectDistinct({ personId: schema.employments.personId, managerId: schema.employments.managerId })
          .from(schema.employments)
          .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
          .where(
            and(
              eq(schema.people.organisationId, organisationId),
              isNotNull(schema.employments.managerId),
              slice ? inArray(schema.employments.personId, slice) : undefined,
            ),
          );
        for (const row of rows) if (row.managerId) pairs.push({ personId: row.personId, managerId: row.managerId });
      }
      const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      return pairs.sort((a, b) => byCodeUnit(a.personId, b.personId) || byCodeUnit(a.managerId, b.managerId));
    },
    async reportCounts(scope, terms, fingerprint) {
      // The grouping set with no unit counts a person employed on two units once.
      return tx.execute<ReportCount & Record<string, unknown>>(sql`
        with members as (
          select distinct job.unit_id, person.id, person.user_name, (${listedReport}) as listed,
            (${matchesName(terms)}) as matches
          from auth_employment job join auth_person person on person.id = job.person_id
          where ${reportScope(scope)}
        )
        select unit_id as "unitId", count(distinct id) filter (where listed)::int as count,
          count(distinct id) filter (where listed and matches)::int as total,
          ${fingerprint ? sql`md5(coalesce(string_agg(jsonb_build_array(unit_id,id,user_name)::text, ',' order by unit_id collate "C", id collate "C") filter (where listed), ''))` : sql`''`} as membership
        from members group by grouping sets ((unit_id), ())`);
    },
    async reportLensMembers(scope, units) {
      if (!units.length) return [];
      return tx.execute<{ key: string; sourceKey: string }>(sql`
        select person.id as key, person.user_name as "sourceKey"
        from jsonb_array_elements_text(${JSON.stringify(units)}::jsonb) with ordinality as selected(unit, position)
        join auth_employment job on job.unit_id = selected.unit join auth_person person on person.id = job.person_id
        where ${reportScope(scope)} and ${listedReport}
        group by person.id
        order by min(selected.position), person.name collate "sv-x-icu", person.id collate "C"`);
    },
    async reportPageRows(scope, terms, windows, size, ranks) {
      if (!windows.length) return [];
      // One bounded result per requested unit. A repeated employment on a unit still gives one row.
      return tx.execute<ReportPageRow & Record<string, unknown>>(sql`
        with windows as (select * from jsonb_to_recordset(${JSON.stringify(windows)}::jsonb) as w(unit text, "offset" int)),
        priorities as (select key as id, value::int as rank from jsonb_each_text(${JSON.stringify(Object.fromEntries(ranks))}::jsonb)),
        ranked as (
          select members.unit, members.id, members."offset", row_number() over (
            partition by members.unit order by coalesce(priority.rank,4), members.name collate "sv-x-icu", members.id collate "C"
          ) as position
          from (select distinct w.unit, w."offset", person.id, person.name from windows w
                join auth_employment job on job.unit_id = w.unit join auth_person person on person.id = job.person_id
                where ${reportScope(scope)} and ${listedReport} and ${matchesName(terms)}) members
          left join priorities priority on priority.id = members.id
        )
        select r.unit, person.id, person.name, person.user_name as "userName", ${personRowHasPhoto} as "hasPhoto"
        from ranked r join auth_person person on person.id = r.id
        where r.position > r."offset" and r.position <= r."offset" + ${size}
        order by r.unit collate "C", r.position`);
    },
    async reportsTo(organisationId, managerId, filter) {
      const rows = await tx
        .select({
          id: schema.people.id,
          name: schema.people.name,
          userName: schema.people.userName,
          email: schema.people.email,
          enabled: schema.people.enabled,
          hasPhoto: schema.personHasPhoto(),
          unitId: schema.employments.unitId,
        })
        .from(schema.employments)
        .innerJoin(schema.people, eq(schema.people.id, schema.employments.personId))
        .where(
          and(
            eq(schema.employments.managerId, managerId),
            eq(schema.people.organisationId, organisationId),
            filter?.ids || filter?.names
              ? or(
                  filter.ids?.length ? inArray(schema.people.id, [...filter.ids]) : sql`false`,
                  filter.names?.length
                    ? sql`lower(normalize(${schema.people.userName}, NFC) collate "und-x-icu") in ${filter.names}`
                    : sql`false`,
                )
              : undefined,
            filter?.leadersOnly
              ? sql`exists(select 1 from auth_unit_lead l where l.person_id = ${schema.people.id})`
              : undefined,
          ),
        )
        .orderBy(sql`${schema.people.id} collate "C"`, schema.employments.position);
      const found = new Map<string, Awaited<ReturnType<ProvisionTx['reportsTo']>>[number]>();
      for (const { unitId, hasPhoto, ...person } of rows) {
        const held = found.get(person.id) ?? { ...person, ...(hasPhoto && { hasPhoto }), unitIds: [], leads: [] };
        if (!held.unitIds.includes(unitId)) held.unitIds.push(unitId);
        found.set(person.id, held);
      }
      const ids = [...found.keys()];
      for (let at = 0; at < ids.length; at += MEMBER_BATCH)
        for (const row of await tx
          .select({ personId: schema.unitLeads.personId, unitId: schema.unitLeads.unitId })
          .from(schema.unitLeads)
          .where(inArray(schema.unitLeads.personId, ids.slice(at, at + MEMBER_BATCH)))
          .orderBy(sql`${schema.unitLeads.unitId} collate "C"`))
          found.get(row.personId)!.leads.push(row.unitId);
      return [...found.values()];
    },
    async unitPeople(unitIds, organisationId) {
      if (!unitIds.length) return {};
      // A NUL names no unit, and PostgreSQL refuses to compare one.
      const asked = [...new Set(unitIds)].filter(id => !id.includes('\u0000'));
      if (!asked.length) return {};
      const rows = await tx.execute<{
        unitId: string;
        id: string;
        name: string;
        userName: string | null;
        email: string | null;
        role: 'manager' | 'employee';
        belongs: boolean;
        enabled: boolean;
        hasPhoto: boolean;
        title: string | null;
        employments: UnitJob[];
      }>(sql`
        select held.unit_id as "unitId", person.id, person.name, person.user_name as "userName", person.email,
          ${personRowHasPhoto} as "hasPhoto", person.title, ${unitJobs} as employments,
          case when bool_or(held.leads) then 'manager' else 'employee' end as role,
          bool_or(not held.leads) as belongs, person.enabled
        from (${heldUnits}) held
        join auth_person person on person.id = held.person_id
        where held.unit_id in ${asked}
          ${organisationId === undefined ? sql`` : sql`and person.organisation_id = ${organisationId}`}
        group by held.unit_id, person.id
        order by person.id`);
      const byUnit: Awaited<ReturnType<ProvisionTx['unitPeople']>> = {};
      for (const { unitId, hasPhoto, title: coreTitle, employments, ...person } of rows) {
        const title = titleOnUnit({ title: coreTitle, employments }, unitId),
          managerIds = managersNamedOnUnit(employments, unitId);
        (byUnit[unitId] ??= []).push({
          ...person,
          ...(hasPhoto && { hasPhoto }),
          ...(title && { title }),
          ...(managerIds.length > 0 && { managerIds }),
        });
      }
      return byUnit;
    },
    async childUnits(unitId) {
      const rows = await tx
        .select({ externalId: schema.groups.externalId, label: schema.groups.label })
        .from(schema.groups)
        .where(and(eq(schema.groups.parentUnitId, unitId), isUnitGroup))
        .orderBy(schema.groups.externalId);
      return nodesOf(rows).map(r => ({ id: r.id, label: r.label }));
    },
    async unitTree(organisationId, ids) {
      const rows = await tx
        .select({
          externalId: schema.groups.externalId,
          label: schema.groups.label,
          parentUnitId: schema.groups.parentUnitId,
        })
        .from(schema.groups)
        .where(
          and(
            eq(schema.groups.organisationId, organisationId),
            ids
              ? inArray(
                  schema.groups.externalId,
                  ids.map(id => UNIT_KEY + id),
                )
              : isUnitGroup,
          ),
        )
        .orderBy(schema.groups.externalId);
      return nodesOf(rows).map(r => ({ id: r.id, label: r.label, parentId: r.parentUnitId }));
    },
    async unitIdentifiers(organisationId, unitIds) {
      // A NUL names no unit, and PostgreSQL refuses to compare one.
      const ids = [...new Set(unitIds)].filter(id => id && !id.includes('\u0000'));
      if (!ids.length) return new Map();
      const rows = await tx
        .select({ externalId: schema.groups.externalId, unitIdentifiers: schema.groups.unitIdentifiers })
        .from(schema.groups)
        .where(
          and(
            eq(schema.groups.organisationId, organisationId),
            inArray(
              schema.groups.externalId,
              ids.map(id => UNIT_KEY + id),
            ),
          ),
        );
      return new Map(
        nodesOf(rows).flatMap(r => (r.unitIdentifiers.length ? [[r.id, r.unitIdentifiers] as const] : [])),
      );
    },
    async placements(organisationId) {
      const rows = await tx.execute<{
        personId: string;
        name: string;
        enabled: boolean;
        hasPhoto: boolean;
        unitId: string | null;
        role: 'manager' | 'employee' | null;
        belongs: boolean;
        homeUnitId: string | null;
        title: string | null;
        employments: UnitJob[] | null;
      }>(sql`
          select person.id as "personId", person.name, person.enabled, held.unit_id as "unitId",
            (select g.unit_id from auth_access_grant g where g.person_id = person.id) as "homeUnitId",
            ${personRowHasPhoto} as "hasPhoto",
            person.title, case when person.enabled and bool_or(held.leads) then ${unitJobs} end as employments,
            case when held.unit_id is null then null when bool_or(held.leads) then 'manager' else 'employee' end as role,
            coalesce(bool_or(not held.leads), false) as belongs
          from auth_person person
          left join (${heldUnits}) held on held.person_id = person.id
          where person.organisation_id = ${organisationId}
          group by person.id, held.unit_id
          order by person.id, held.unit_id`);
      return rows.map(({ hasPhoto, title: coreTitle, employments, ...row }) => {
        // A leader's title on the unit's card is that of their employment there, where they have one.
        const title =
          employments && row.unitId !== null ? titleOnUnit({ title: coreTitle, employments }, row.unitId) : null;
        return { ...row, ...(hasPhoto && { hasPhoto }), ...(title && { title }) };
      });
    },
    async bound(personId) {
      const [row] = await tx
        .select({ personId: schema.identityBindings.personId })
        .from(schema.identityBindings)
        .where(eq(schema.identityBindings.personId, personId))
        .limit(1);
      return !!row;
    },
    async lockGroupsOf(personId) {
      // In id order byte by byte, as `touchUsers` takes people: an erasure is the one caller that holds several groups.
      await tx
        .select({ id: schema.groups.id })
        .from(schema.groups)
        .where(
          inArray(
            schema.groups.id,
            tx
              .select({ id: schema.groupMembers.groupId })
              .from(schema.groupMembers)
              .where(eq(schema.groupMembers.personId, personId)),
          ),
        )
        .orderBy(sql`${schema.groups.id} collate "C"`)
        .for(ROW_LOCK);
    },
    async removeMemberships(personId, at) {
      const gone = await tx
        .delete(schema.groupMembers)
        .where(eq(schema.groupMembers.personId, personId))
        .returning({ groupId: schema.groupMembers.groupId });
      const groupIds = [...new Set(gone.map(row => row.groupId))];
      for (let i = 0; i < groupIds.length; i += MEMBER_BATCH)
        await tx
          .update(schema.groups)
          .set({ updatedAt: new Date(at) })
          .where(inArray(schema.groups.id, groupIds.slice(i, i + MEMBER_BATCH)));
      return gone.length;
    },
    async removeBindings(personId) {
      const gone = await tx
        .delete(schema.identityBindings)
        .where(eq(schema.identityBindings.personId, personId))
        .returning({ issuer: schema.identityBindings.issuer });
      return gone.length;
    },
    async removeSessions(personId) {
      const gone = await tx
        .delete(schema.sessions)
        .where(eq(schema.sessions.personId, personId))
        .returning({ digest: schema.sessions.digest });
      return gone.length;
    },
    async auditRows(actions, where) {
      if (!actions.length) return [];
      return tx
        .select({
          id: schema.audit.id,
          action: schema.audit.action,
          subject: schema.audit.subject,
          details: schema.audit.details,
        })
        .from(schema.audit)
        .where(
          and(
            inArray(schema.audit.action, [...actions]),
            'subject' in where
              ? eq(schema.audit.subject, where.subject)
              : sql`${schema.audit.details} ->> ${where.key}::text = ${where.value}::text`,
          ),
        )
        .orderBy(schema.audit.id);
    },
    async redactAudit(keysByRow) {
      let changed = 0;
      // Two erasures can share several conflict rows in opposite roles. Acquire the rows in the same order and
      // merge only this person's redactions into the version held when the UPDATE takes its lock.
      for (const [id, keys] of [...keysByRow].sort(([a], [b]) => a - b)) {
        const patch = JSON.stringify(Object.fromEntries(keys.map(key => [key, ERASED])));
        const rows = await tx
          .update(schema.audit)
          .set({ details: sql`${schema.audit.details} || ${patch}::jsonb` })
          .where(and(eq(schema.audit.id, id), sql`not (${schema.audit.details} @> ${patch}::jsonb)`))
          .returning({ id: schema.audit.id });
        changed += rows.length;
      }
      return changed;
    },
    async eraseClaims(names, marker) {
      // A NUL is no name a sign-in could carry, and PostgreSQL refuses to compare one.
      const held = [...new Set(names)].filter(name => name && !name.includes('\u0000'));
      if (!held.length) return 0;
      const erased = 'claim:' + marker,
        asked = sql.join(
          held.map(name => sql`(${name}::text)`),
          sql`, `,
        );
      // The value after `claim:` and each name in one expression, as the sign-in compares a claim with a user name.
      const changed = await tx
        .update(schema.authenticationAudit)
        .set({ actor: erased })
        .where(
          and(
            like(schema.authenticationAudit.actor, 'claim:%'),
            sql`${schema.authenticationAudit.actor} <> ${erased}`,
            sql`lower(normalize(substr(${schema.authenticationAudit.actor}, 7), NFC) collate "und-x-icu") in (
              select lower(normalize(asked.name, NFC) collate "und-x-icu") from (values ${asked}) as asked(name))`,
          ),
        )
        .returning({ id: schema.authenticationAudit.id });
      return changed.length;
    },
    async setGroupCapability(organisationId, groupExternalId, capability, present) {
      if (present) {
        const inserted = await tx
          .insert(schema.groupCapabilities)
          .values({ organisationId, groupExternalId, capability })
          .onConflictDoNothing()
          .returning({ capability: schema.groupCapabilities.capability });
        return inserted.length > 0;
      }
      const removed = await tx
        .delete(schema.groupCapabilities)
        .where(
          and(
            eq(schema.groupCapabilities.organisationId, organisationId),
            eq(schema.groupCapabilities.groupExternalId, groupExternalId),
            eq(schema.groupCapabilities.capability, capability),
          ),
        )
        .returning({ capability: schema.groupCapabilities.capability });
      return removed.length > 0;
    },
    async setGroupRelation(organisationId, groupExternalId, relation, present) {
      if (present) {
        const inserted = await tx
          .insert(schema.groupRelations)
          .values({ organisationId, groupExternalId, relation })
          .onConflictDoNothing()
          .returning({ relation: schema.groupRelations.relation });
        return inserted.length > 0;
      }
      const removed = await tx
        .delete(schema.groupRelations)
        .where(
          and(
            eq(schema.groupRelations.organisationId, organisationId),
            eq(schema.groupRelations.groupExternalId, groupExternalId),
            eq(schema.groupRelations.relation, relation),
          ),
        )
        .returning({ relation: schema.groupRelations.relation });
      return removed.length > 0;
    },
    async groupLabels(organisationId, externalIds) {
      const labels = new Map<string, string>();
      // In pieces a statement takes, as `usersAmong` reads them.
      for (let at = 0; at < externalIds.length; at += 1000) {
        const rows = await tx
          .select({ externalId: schema.groups.externalId, label: schema.groups.label })
          .from(schema.groups)
          .where(
            and(
              eq(schema.groups.organisationId, organisationId),
              inArray(schema.groups.externalId, externalIds.slice(at, at + 1000)),
            ),
          );
        for (const row of rows) if (row.externalId !== null) labels.set(row.externalId, row.label);
      }
      return labels;
    },
    async searchGroups(organisationId, words, limit) {
      const rows = await tx
        .select({ externalId: schema.groups.externalId, label: schema.groups.label })
        .from(schema.groups)
        .where(
          and(
            eq(schema.groups.organisationId, organisationId),
            isNotNull(schema.groups.externalId),
            // As the people list matches a word (D100): as written, in the composed form, without regard to case under
            // the ICU collation (`folded`).
            ...words.map(word => {
              const pattern = '%' + word.replace(/[\\%_]/g, '\\$&') + '%';
              return or(
                folded(sql`${schema.groups.label}`, pattern),
                folded(sql`${schema.groups.externalId}`, pattern),
              );
            }),
          ),
        )
        .orderBy(sql`${schema.groups.label} collate "sv-x-icu"`, sql`${schema.groups.externalId} collate "C"`)
        .limit(limit);
      return rows.map(row => ({ externalId: row.externalId!, label: row.label }));
    },
  });
  return {
    // A snapshot is PostgreSQL's REPEATABLE READ: every statement reads what had committed when the first one began.
    // Read only, it never waits for a writer and is never refused for one, and a write in it fails.
    transaction: (fn, options) =>
      db().transaction(
        tx => fn(txOf(tx)),
        options?.snapshot ? { isolationLevel: 'repeatable read', accessMode: 'read only' } : undefined,
      ),
  };
}
