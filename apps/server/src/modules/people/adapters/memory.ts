import { ENTITY_KEY_MAX, ID_MAX_LENGTH, foldSourceKey } from '@clew/contracts';
import { AsyncLocalStorage } from 'node:async_hooks';
import {
  byCode,
  photoPresence,
  bySwedish,
  ERASED,
  managersNamedOnUnit,
  titleOnUnit,
  unitGroupOf,
  type Grant,
  type GroupCapabilityRule,
  type GroupRelationRule,
  type GroupRecord,
  type HeldUnit,
  type Placement,
  type UserRecord,
} from '../domain';
import type {
  ErasureTx,
  LeaverChange,
  LeaversTx,
  Provisioner,
  ProvisionStore,
  ProvisionTx,
  ReportScope,
  ReportCount,
} from '../ports';

/**
 * The provisioning store in memory: the unit tests' adapter (D25), held to Postgres by
 * `tests/provisioning-store-contract.ts` and `tests/scim-store-contract.ts`. State is plain and seedable; a transaction
 * is a snapshot that a throw rolls back, the audit rows included. Nothing locks: a unit test runs one request at a time.
 * A read's `snapshot` reads a copy of the state taken when it begins, so a change that commits meanwhile is not in it.
 */
export interface MemoryProvisionState {
  users: Map<string, UserRecord>;
  /** `auth_person.name_changed_at`: when a person's name last changed after they were written, by person id. */
  namesChanged: Map<string, string>;
  groups: Map<string, GroupRecord>;
  /** `memberKey(groupId, personId)`. */
  members: Set<string>;
  groupCapabilities: Array<GroupCapabilityRule & { organisationId: string }>;
  /** D121: a group gives its members a relation to people by grant. */
  groupRelations: Array<GroupRelationRule & { organisationId: string }>;
  units: Map<string, { organisationId: string; label: string }>;
  /** The units each person belongs to, as `auth_assignment` holds them. */
  assignments: Map<string, string[]>;
  /** The units each person leads, as `auth_unit_lead` holds them. */
  leads: Map<string, string[]>;
  /** `relations` (D121) only when the person holds one, as the projection stores it. */
  grants: Map<string, Omit<Grant, 'capabilities' | 'relations'> & { capabilities: string[]; relations?: string[] }>;
  /** D108 item 5: the organisations' positions, by the store's id; a code is unique within its organisation. */
  positions: Map<string, { organisationId: string; code: string; label: string }>;
  /** The ids of the positions each person holds, by person id. */
  personPositions: Map<string, string[]>;
  /** By token digest; `previous` is a rotated-out digest that still answers until `until`. */
  provisioners: Map<
    string,
    Provisioner & { revoked?: boolean; lastSeenAt?: string | null; previous?: { digest: string; until: string } }
  >;
  /** `auth_identity_binding`: a sign-in subject under its issuer, bound to a person. */
  bindings: Array<{ issuer: string; subject: string; personId: string }>;
  /** `auth_session`, as far as an erasure reads it: whose session it is. */
  sessions: Array<{ digest: string; personId: string }>;
  /** A row's id is its place in the list. */
  audit: Array<{ actor: string; action: string; subject: string; details: Record<string, unknown> }>;
  /** `auth_audit`, the authentication log. */
  authenticationAudit: Array<{ actor: string | null; action: string }>;
  /** What the leavers port was told (D108 item 14), in order; a rollback takes it back with the rest. */
  leavers: Array<LeaverChange & { change: keyof LeaversTx }>;
}
/**
 * What the memory store tells beyond its own state, as `postgresProvisionStore`'s options do: `leavers` is the port a
 * test binds (the competence module's, on its own memory store, which commits on its own, so it is told when the
 * change commits and never of one that rolls back), and `leaverFailed` hears of a call that failed, which, as on
 * Postgres, never fails the change. Every call is also recorded in `state.leavers`.
 */
export interface MemoryProvisionOptions {
  leavers?: () => LeaversTx;
  leaverFailed?: (error: unknown, change: LeaverChange, kind: keyof LeaversTx) => void;
  /**
   * The erasure port a test binds (the calendar's, on its own memory store, which commits on its own); without it an
   * erasure clears nothing in another domain. A failure fails the erasure, as on Postgres.
   */
  erasure?: () => ErasureTx;
}
export const memberKey = (groupId: string, personId: string) => groupId + '\u0000' + personId;
const splitKey = (key: string) => key.split('\u0000') as [string, string];
export function memoryProvisionStore(
  options: MemoryProvisionOptions = {},
): ProvisionStore & { state: MemoryProvisionState } {
  const state: MemoryProvisionState = {
    users: new Map(),
    namesChanged: new Map(),
    groups: new Map(),
    members: new Set(),
    groupCapabilities: [],
    groupRelations: [],
    units: new Map(),
    assignments: new Map(),
    leads: new Map(),
    grants: new Map(),
    positions: new Map(),
    personPositions: new Map(),
    provisioners: new Map(),
    bindings: [],
    sessions: [],
    audit: [],
    leavers: [],
    authenticationAudit: [],
  };
  const snapshot = () => structuredClone(state),
    restore = (s: MemoryProvisionState) => Object.assign(state, s);
  const live = transactionOver(state, options);
  // One writing transaction at a time, as a row lock makes two writes of one person run one after the other: this
  // store has no locks, so two that ran into each other would each read what the other had not committed, and one that
  // failed would take the other's writes back with its own. A transaction begun inside another runs in it, as a second
  // statement on its connection would.
  const inside = new AsyncLocalStorage<true>();
  let tail: Promise<unknown> = Promise.resolve(),
    // What had committed when the transaction in flight began: what a snapshot reads meanwhile.
    committed: MemoryProvisionState | undefined;
  const exclusive = <T>(run: () => Promise<T>): Promise<T> => {
    if (inside.getStore()) return run();
    const next = tail.then(() => inside.run(true, run));
    tail = next.catch(() => undefined);
    return next;
  };
  return {
    state,
    async transaction(fn, mode) {
      // A snapshot reads a copy taken when it begins, as Postgres's REPEATABLE READ reads what had committed when its
      // first statement began, so a change that commits while it is open is not in it, and neither is one a
      // transaction in flight has not committed. It only reads: nothing it does is kept
      // (`tests/provisioning-store-contract.ts`).
      if (mode?.snapshot) {
        const frozen = transactionOver(
          committed && !inside.getStore() ? structuredClone(committed) : snapshot(),
          options,
        );
        return fn({ ...frozen.tx, leavers: frozen.leaversOf([]) });
      }
      return exclusive(async () => {
        const nested = committed !== undefined,
          before = snapshot(),
          pending: Array<() => Promise<void>> = [];
        if (!nested) committed = before;
        try {
          const result = await fn({ ...live.tx, leavers: live.leaversOf(pending) }).catch(error => {
            restore(before);
            throw error;
          });
          for (const told of pending) await told();
          return result;
        } finally {
          if (!nested) committed = undefined;
        }
      });
    },
  };
}
/** The port of a transaction over one state: the store's own, or the copy a snapshot reads. */
function transactionOver(state: MemoryProvisionState, options: MemoryProvisionOptions) {
  const byId = <T extends { id: string }>(rows: T[]) => rows.sort((a, b) => a.id.localeCompare(b.id));
  /** A person's units, each once and by unit id: where they belong and what they lead, read together (`HeldUnit`). */
  const heldBy = (personId: string): HeldUnit[] => {
    const belongs = new Set(state.assignments.get(personId)),
      leads = new Set(state.leads.get(personId));
    return [...new Set([...belongs, ...leads])]
      .sort((a, b) => a.localeCompare(b))
      .map(unitId => ({ unitId, role: leads.has(unitId) ? 'manager' : 'employee', belongs: belongs.has(unitId) }));
  };
  const page = <T extends { id: string }>(rows: T[], p: { startIndex: number; count: number }) => ({
    total: rows.length,
    rows: byId(rows).slice(p.startIndex - 1, p.startIndex - 1 + p.count),
  });
  /** `userName` is matched without regard to case (RFC 7643's default), `externalId` exactly: what the Postgres indexes do. */
  const userMatches = (u: UserRecord, by: 'userName' | 'externalId', value: string) =>
    by === 'userName'
      ? u.userName !== null && u.userName.toLowerCase() === value.toLowerCase()
      : u.externalId === value;
  const duplicateKey = (constraint: string) =>
    Object.assign(new Error('duplicate key value violates unique constraint'), {
      code: '23505',
      constraint_name: constraint,
    });
  /**
   * The rules `auth_employment` holds for a person's list (D159), so a list the domain did not settle fails here as it
   * does on Postgres: one row at most carries a given id, and the mark stands on the first row only.
   */
  const assertEmployments = (jobs: UserRecord['employments'] | undefined) => {
    if (!jobs) return;
    const ids = jobs.flatMap(job => (job.externalId === undefined ? [] : [job.externalId]));
    if (new Set(ids).size < ids.length) throw duplicateKey('auth_employment_external_id');
    if (jobs.some((job, position) => job.primary && position > 0))
      throw Object.assign(new Error('new row violates check constraint'), {
        code: '23514',
        constraint_name: 'auth_employment_primary_first',
      });
  };
  /** The unique indexes of `auth_person`, so a race the use case did not catch fails here as it does on Postgres. */
  const assertUnique = (record: Pick<UserRecord, 'userName' | 'externalId'>, selfId: string) => {
    for (const u of state.users.values()) {
      if (u.id === selfId) continue;
      const byName = record.userName !== null && userMatches(u, 'userName', record.userName),
        byExternal = record.externalId !== null && u.externalId === record.externalId;
      if (byName || byExternal) throw duplicateKey(byName ? 'auth_person_user_name' : 'auth_person_external_id');
    }
  };
  /**
   * The unique index of `auth_group` (B2): a key is one group's across the installation, any number of groups hold
   * none. A change to group handling that lets a second group take a key fails here as it does on Postgres.
   */
  const assertUniqueGroup = (record: Pick<GroupRecord, 'externalId'>, selfId: string) => {
    if (record.externalId === null) return;
    for (const g of state.groups.values())
      if (g.id !== selfId && g.externalId === record.externalId) throw duplicateKey('auth_group_external_id');
  };
  const groupsOf = (personId: string) =>
    [...state.members]
      .map(splitKey)
      .filter(([, p]) => p === personId)
      .map(([g]) => state.groups.get(g))
      .filter((g): g is GroupRecord => !!g);
  /** The organisation's position rows of these codes, with their ids. */
  const positionRows = (organisationId: string, codes: readonly string[]) =>
    [...state.positions].filter(([, row]) => row.organisationId === organisationId && codes.includes(row.code));
  const provisionerRow = (p: Provisioner & { lastSeenAt?: string | null }) => ({
    id: p.id,
    organisationId: p.organisationId,
    label: p.label,
    lastSeenAt: p.lastSeenAt ?? null,
  });
  /**
   * The leavers port of one transaction. A memory store cannot share a transaction with the domain bound to it, so each
   * call is recorded at once and told to the binding when the change commits, in order: what the domain writes is gone
   * with a change that rolls back, as on Postgres, where it writes in the change's own transaction. A call that fails is
   * reported and never fails the change, as a savepoint rolled back there (`tests/scim-store-contract.ts`).
   */
  const leaversOf = (pending: Array<() => Promise<void>>): LeaversTx => {
    const tell = (change: keyof LeaversTx) => async (told: LeaverChange) => {
      state.leavers.push({ ...told, change });
      pending.push(async () => {
        try {
          await options.leavers?.()[change](told);
        } catch (error) {
          options.leaverFailed?.(error, told, change);
        }
      });
    };
    return { deactivated: tell('deactivated'), reactivated: tell('reactivated') };
  };
  // PostgreSQL's C collation compares UTF-8 bytes when names tie.
  const byPageId = (a: string, b: string) => Buffer.compare(Buffer.from(a), Buffer.from(b));
  const reportMembers = (scope: ReportScope) =>
    [...state.users.values()].flatMap(person => {
      if (
        person.organisationId !== scope.organisationId ||
        person.id === scope.managerId ||
        scope.above.includes(person.id)
      )
        return [];
      const units = new Set(person.employments.filter(job => job.managerId === scope.managerId).map(job => job.unitId));
      return [...units].map(unit => ({ unit, person }));
    });
  const eligible = (p: UserRecord): p is UserRecord & { userName: string } =>
    p.enabled &&
    !!p.id &&
    !p.id.includes('\u0000') &&
    [...p.id].length <= ID_MAX_LENGTH &&
    !!p.userName &&
    [...p.userName].length <= ENTITY_KEY_MAX;
  const matches = (name: string, terms: readonly string[]) =>
    terms.every(t => name.normalize('NFC').toLocaleLowerCase('sv').includes(t));
  const tx: Omit<ProvisionTx, 'leavers'> = {
    erasure: {
      invitee: input =>
        options.erasure?.().invitee(input) ?? Promise.resolve({ invitations: 0, planningRows: 0, drafts: 0 }),
    },
    async lockPerson(id) {
      const p = state.users.get(id);
      return p && { id: p.id, organisationId: p.organisationId };
    },
    async lockPeople() {},
    async lockUnits() {},
    async lockTree() {},
    async lockGroupCapabilities() {},
    async memberships(personId) {
      return groupsOf(personId)
        .filter(g => g.externalId !== null)
        .map(g => ({ externalId: g.externalId!, label: g.label }))
        .sort((a, b) => a.externalId.localeCompare(b.externalId));
    },
    async members(groupExternalId) {
      const group = [...state.groups.values()].find(g => g.externalId === groupExternalId);
      return group ? (await tx.groupMembers(group.id)).map(m => m.id) : [];
    },
    async groupCapabilities(organisationId) {
      return state.groupCapabilities
        .filter(m => m.organisationId === organisationId)
        .map(m => ({ groupExternalId: m.groupExternalId, capability: m.capability }));
    },
    async groupRelations(organisationId) {
      return state.groupRelations
        .filter(m => m.organisationId === organisationId)
        .map(m => ({ groupExternalId: m.groupExternalId, relation: m.relation }));
    },
    async unitLabels(ids, organisationId) {
      return Object.fromEntries(
        ids.flatMap(id => {
          const unit = state.units.get(id);
          return unit?.organisationId === organisationId ? [[id, unit.label]] : [];
        }),
      );
    },
    async writeUnits(organisationId, units) {
      for (const u of units) state.units.set(u.id, { organisationId, label: u.label });
    },
    async replaceUnits(personId, held) {
      state.assignments.set(personId, [...new Set(held.belongs)]);
      state.leads.set(personId, [...new Set(held.leads)]);
    },
    async organisationOf(personId) {
      return state.users.get(personId)?.organisationId;
    },
    async employedOn(organisationId, unitId) {
      return [...state.users.values()]
        .filter(u => u.organisationId === organisationId && u.employments.some(job => job.unitId === unitId))
        .map(u => u.id)
        .sort((a, b) => a.localeCompare(b));
    },
    async hasReports(organisationId, personId) {
      const named = new Set(state.users.get(personId)?.employments.map(job => job.managerId));
      return [...state.users.values()].some(
        u =>
          u.organisationId === organisationId &&
          u.enabled &&
          u.id !== personId &&
          !named.has(u.id) &&
          u.employments.some(job => job.managerId === personId),
      );
    },
    async grant(personId) {
      const g = state.grants.get(personId);
      return g && structuredClone(g);
    },
    async writeGrant(personId, grant) {
      if (!grant) {
        state.grants.delete(personId);
        return;
      }
      const { relations, assignments, ...rest } = grant;
      state.grants.set(personId, {
        ...rest,
        capabilities: [...grant.capabilities],
        ...(relations?.length ? { relations: [...relations] } : {}),
        ...(assignments?.length ? { assignments: assignments.map(a => ({ ...a })) } : {}),
      });
    },
    async positionsOf(personId) {
      return (state.personPositions.get(personId) ?? [])
        .flatMap(id => {
          const row = state.positions.get(id);
          return row ? [{ code: row.code, label: row.label }] : [];
        })
        .sort(byCode);
    },
    async positionLabels(organisationId, codes) {
      return Object.fromEntries(positionRows(organisationId, codes).map(([, row]) => [row.code, row.label]));
    },
    async writePositions(organisationId, positions) {
      for (const p of positions) {
        const [held] = positionRows(organisationId, [p.code]);
        state.positions.set(held?.[0] ?? crypto.randomUUID(), { organisationId, code: p.code, label: p.label });
      }
    },
    async removePositions(organisationId, codes) {
      const gone = new Set(positionRows(organisationId, codes).map(([id]) => id));
      for (const id of gone) state.positions.delete(id);
      for (const [personId, ids] of state.personPositions)
        state.personPositions.set(
          personId,
          ids.filter(id => !gone.has(id)),
        );
    },
    async replacePositions(personId, organisationId, codes) {
      state.personPositions.set(
        personId,
        positionRows(organisationId, codes).map(([id]) => id),
      );
    },
    async audit(entry) {
      state.audit.push(structuredClone(entry));
    },
    async provisioner(tokenDigest, at) {
      const p =
        state.provisioners.get(tokenDigest) ??
        [...state.provisioners.values()].find(o => o.previous?.digest === tokenDigest && o.previous.until > at);
      return p && !p.revoked ? provisionerRow(p) : undefined;
    },
    async touchProvisioner(id, at, seenBefore) {
      let moved = false;
      for (const [digest, p] of state.provisioners)
        if (p.id === id && (p.lastSeenAt ?? null) === seenBefore) {
          state.provisioners.set(digest, { ...p, lastSeenAt: at });
          moved = true;
        }
      return moved;
    },
    async provisioners(organisationId) {
      return [...state.provisioners.values()]
        .filter(p => p.organisationId === organisationId && !p.revoked)
        .map(p => ({ ...provisionerRow(p), previousValidUntil: p.previous?.until ?? null }))
        .sort((a, b) => a.id.localeCompare(b.id));
    },
    async provisionerById(id) {
      const p = [...state.provisioners.values()].find(o => o.id === id);
      return (
        p && {
          id: p.id,
          organisationId: p.organisationId,
          label: p.label,
          revoked: !!p.revoked,
          previousValidUntil: p.previous?.until ?? null,
        }
      );
    },
    async issueProvisioner({ id, organisationId, label, tokenDigest }) {
      const held = [...state.provisioners.values()].find(p => p.id === id);
      if (held && (!held.revoked || held.organisationId !== organisationId)) return false;
      for (const [digest, p] of state.provisioners) if (p.id === id) state.provisioners.delete(digest);
      state.provisioners.set(tokenDigest, { id, organisationId, label, lastSeenAt: null });
      return true;
    },
    async rotateProvisioner(id, tokenDigest, previousValidUntil) {
      for (const [digest, p] of state.provisioners)
        if (p.id === id) {
          state.provisioners.delete(digest);
          state.provisioners.set(tokenDigest, {
            ...p,
            previous: previousValidUntil === null ? undefined : { digest, until: previousValidUntil },
          });
          return;
        }
    },
    async revokeProvisioner(id) {
      for (const [digest, p] of state.provisioners)
        if (p.id === id) state.provisioners.set(digest, { ...p, revoked: true, previous: undefined });
    },
    async usersAmong(organisationId, ids) {
      return ids.filter(id => state.users.get(id)?.organisationId === organisationId);
    },
    async readUser(organisationId, id) {
      const u = state.users.get(id);
      return u && u.organisationId === organisationId ? { ...u } : undefined;
    },
    async findUser(by, value) {
      const u = [...state.users.values()].find(u => userMatches(u, by, value));
      return u && { ...u };
    },
    async listUsers(organisationId, p, filter) {
      return page(
        [...state.users.values()]
          .filter(
            u => u.organisationId === organisationId && (!filter || userMatches(u, filter.attribute, filter.value)),
          )
          .map(u => ({ ...u })),
        p,
      );
    },
    async insertUser(record) {
      if (state.users.has(record.id)) throw new Error('duplicate user id');
      assertUnique(record, record.id);
      assertEmployments(record.employments);
      state.users.set(record.id, { ...record });
    },
    async updateUser(id, fields) {
      const u = state.users.get(id);
      if (!u) return;
      const next = { ...u, ...fields };
      assertUnique(next, id);
      assertEmployments(fields.employments);
      state.users.set(id, next);
      if (fields.name !== undefined && fields.name !== u.name) state.namesChanged.set(id, fields.updatedAt);
    },
    async touchUsers(ids, updatedAt) {
      for (const id of ids) {
        const u = state.users.get(id);
        if (u) state.users.set(id, { ...u, updatedAt });
      }
    },
    async userGroups(personId) {
      return byId(groupsOf(personId).map(g => ({ id: g.id, externalId: g.externalId, label: g.label })));
    },
    async readGroup(organisationId, id) {
      const g = state.groups.get(id);
      return g && g.organisationId === organisationId ? { ...g } : undefined;
    },
    async findGroup(by, value) {
      const g = [...state.groups.values()].find(g => g[by] === value);
      return g && { ...g };
    },
    async listGroups(organisationId, p, filter) {
      return page(
        [...state.groups.values()]
          .filter(
            g =>
              g.organisationId === organisationId &&
              (!filter ||
                (filter.attribute === 'label'
                  ? g.label.toLowerCase() === filter.value.toLowerCase()
                  : g[filter.attribute] === filter.value)),
          )
          .map(g => ({ ...g })),
        p,
      );
    },
    async insertGroup(record) {
      if (state.groups.has(record.id)) throw new Error('duplicate group id');
      assertUniqueGroup(record, record.id);
      state.groups.set(record.id, { ...record });
    },
    async updateGroup(id, fields) {
      const g = state.groups.get(id);
      if (!g) return;
      const next = { ...g, ...fields };
      assertUniqueGroup(next, id);
      state.groups.set(id, next);
    },
    async deleteGroup(id) {
      state.groups.delete(id);
      for (const key of [...state.members]) if (splitKey(key)[0] === id) state.members.delete(key);
    },
    async groupMembers(groupId) {
      return byId(
        [...state.members]
          .map(splitKey)
          .filter(([g]) => g === groupId)
          .map(([, p]) => state.users.get(p))
          .filter((u): u is UserRecord => !!u)
          .map(u => ({ id: u.id, name: u.name, nameChangedAt: state.namesChanged.get(u.id) ?? null })),
      );
    },
    async memberNamesChanged(groupIds) {
      const wanted = new Set(groupIds),
        changed = new Map<string, string>();
      for (const [groupId, personId] of [...state.members].map(splitKey)) {
        const at = state.namesChanged.get(personId),
          held = changed.get(groupId);
        if (wanted.has(groupId) && at !== undefined && (held === undefined || at > held)) changed.set(groupId, at);
      }
      return changed;
    },
    async setGroupMembers(groupId, personIds) {
      for (const key of [...state.members]) if (splitKey(key)[0] === groupId) state.members.delete(key);
      for (const p of personIds) state.members.add(memberKey(groupId, p));
    },
    async searchUsers(organisationId, search, p) {
      // In the composed form and Unicode's own lower case, as PostgreSQL folds the search under ICU's root locale
      // (`folded`), so a word or a value written decomposed is the same letters (L12).
      const folded = (value: string | null | undefined) => (value ?? '').normalize('NFC').toLowerCase();
      const matching = [...state.users.values()]
        .filter(u => {
          if (u.organisationId !== organisationId) return false;
          if (search.personId !== undefined && u.id !== search.personId) return false;
          const granted = state.grants.has(u.id),
            bound = state.bindings.some(b => b.personId === u.id),
            status = !u.enabled ? 'disabled' : !granted ? 'no-access' : bound ? 'signed-in' : 'not-signed-in';
          return (
            (search.words ?? []).every(word =>
              [u.name, u.userName, u.email, u.title, ...u.employments.map(job => job.title)].some(value =>
                folded(value).includes(folded(word)),
              ),
            ) &&
            (!(search.unitIds || search.role) ||
              heldBy(u.id).some(
                a => (!search.unitIds || search.unitIds.includes(a.unitId)) && (!search.role || a.role === search.role),
              )) &&
            (!search.status || search.status === status) &&
            (search.capability === undefined || !!state.grants.get(u.id)?.capabilities.includes(search.capability))
          );
        })
        .sort((a, b) => bySwedish(a.name, b.name) || a.id.localeCompare(b.id));
      return {
        total: matching.length,
        rows: matching.slice(p.startIndex - 1, p.startIndex - 1 + p.count).map(u => ({ ...u })),
      };
    },
    async assignmentsOf(personId) {
      return heldBy(personId).map(a => ({ ...a, unitLabel: state.units.get(a.unitId)?.label ?? a.unitId }));
    },
    async reportingPeople(organisationId) {
      return [...state.users.values()]
        .filter(person => person.enabled && person.organisationId === organisationId)
        .map(person => ({
          id: person.id,
          homeUnitId: state.grants.get(person.id)?.unitId ?? null,
          unitIds: state.assignments.get(person.id) ?? [],
          jobs: person.employments.flatMap(job =>
            job.managerId ? [{ unitId: job.unitId, managerId: job.managerId }] : [],
          ),
        }));
    },
    async managersNamed(organisationId, personIds) {
      const asked = personIds && new Set(personIds),
        byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      return [...state.users.values()]
        .filter(u => u.organisationId === organisationId && (!asked || asked.has(u.id)))
        .flatMap(u =>
          [...new Set(u.employments.flatMap(job => (job.managerId ? [job.managerId] : [])))].map(managerId => ({
            personId: u.id,
            managerId,
          })),
        )
        .sort((a, b) => byCodeUnit(a.personId, b.personId) || byCodeUnit(a.managerId, b.managerId));
    },
    async reportCounts(scope, terms, fingerprint) {
      const members = reportMembers(scope);
      const count = (unitId: string | null): ReportCount => {
        const rows = members.filter(m => unitId === null || m.unit === unitId).filter(m => eligible(m.person));
        return {
          unitId,
          count: new Set(rows.map(m => m.person.id)).size,
          total: new Set(rows.filter(m => matches(m.person.name, terms)).map(m => m.person.id)).size,
          membership: fingerprint ? JSON.stringify(rows.map(m => [m.unit, m.person.id, m.person.userName]).sort()) : '',
        };
      };
      return [count(null), ...[...new Set(members.map(m => m.unit))].map(count)];
    },
    async reportLensMembers(scope, units) {
      const positions = new Map(units.map((unit, i) => [unit, i]));
      const members = new Map<string, { key: string; sourceKey: string }>();
      const sorted = reportMembers(scope)
        .filter(m => positions.has(m.unit))
        .sort(
          (a, b) =>
            positions.get(a.unit)! - positions.get(b.unit)! ||
            bySwedish(a.person.name, b.person.name) ||
            byPageId(a.person.id, b.person.id),
        );
      for (const { person } of sorted)
        if (eligible(person) && !members.has(person.id))
          members.set(person.id, { key: person.id, sourceKey: person.userName });
      return [...members.values()];
    },
    async reportPageRows(scope, terms, windows, size, ranks) {
      const members = reportMembers(scope).flatMap(({ person, unit }) =>
        eligible(person) && matches(person.name, terms)
          ? [
              {
                unit,
                id: person.id,
                name: person.name,
                userName: person.userName,
                hasPhoto: !!photoPresence(person).hasPhoto,
              },
            ]
          : [],
      );
      return windows.flatMap(w =>
        members
          .filter(m => m.unit === w.unit)
          .sort(
            (a, b) =>
              (ranks.get(a.id) ?? 4) - (ranks.get(b.id) ?? 4) || bySwedish(a.name, b.name) || byPageId(a.id, b.id),
          )
          .slice(w.offset, w.offset + size),
      );
    },
    async reportsTo(organisationId, managerId, filter) {
      const byCodeUnit = (a: string, b: string) => (a < b ? -1 : a > b ? 1 : 0);
      return [...state.users.values()]
        .filter(
          u =>
            u.organisationId === organisationId &&
            u.employments.some(job => job.managerId === managerId && (!filter?.unit || job.unitId === filter.unit)) &&
            (!filter?.leadersOnly || !!state.leads.get(u.id)?.length) &&
            (!(filter?.ids || filter?.names) ||
              filter.ids?.includes(u.id) ||
              (!!u.userName && filter.names?.includes(foldSourceKey('person', u.userName)))),
        )
        .sort((a, b) => byCodeUnit(a.id, b.id))
        .map(u => ({
          id: u.id,
          name: u.name,
          userName: u.userName,
          email: u.email,
          enabled: u.enabled,
          ...photoPresence(u),
          unitIds: [
            ...new Set(
              u.employments
                .filter(job => job.managerId === managerId && (!filter?.unit || job.unitId === filter.unit))
                .map(job => job.unitId),
            ),
          ],
          leads: [...(state.leads.get(u.id) ?? [])].sort(byCodeUnit),
        }));
    },
    async unitPeople(unitIds, organisationId) {
      const byUnit: Awaited<ReturnType<ProvisionTx['unitPeople']>> = {};
      const people = [...new Set([...state.assignments.keys(), ...state.leads.keys()])].sort((a, b) =>
        a.localeCompare(b),
      );
      for (const personId of people) {
        const u = state.users.get(personId);
        if (!u || (organisationId !== undefined && u.organisationId !== organisationId)) continue;
        const person = {
          id: u.id,
          name: u.name,
          userName: u.userName,
          email: u.email,
          enabled: u.enabled,
          ...photoPresence(u),
        };
        for (const a of heldBy(personId)) {
          if (!unitIds.includes(a.unitId)) continue;
          const title = titleOnUnit(u, a.unitId),
            managerIds = managersNamedOnUnit(u.employments, a.unitId);
          (byUnit[a.unitId] ??= []).push({
            ...person,
            ...(title && { title }),
            ...(managerIds.length > 0 && { managerIds }),
            role: a.role,
            belongs: a.belongs,
          });
        }
      }
      return byUnit;
    },
    async childUnits(unitId) {
      return [...state.groups.values()]
        .filter(g => g.parentUnitId === unitId && unitGroupOf(g.externalId) !== undefined)
        .map(g => ({ id: unitGroupOf(g.externalId)!, label: g.label }))
        .sort((a, b) => a.id.localeCompare(b.id));
    },
    async unitTree(organisationId, ids) {
      const wanted = ids && new Set(ids);
      return [...state.groups.values()]
        .filter(g => g.organisationId === organisationId && unitGroupOf(g.externalId) !== undefined)
        .map(g => ({ id: unitGroupOf(g.externalId)!, label: g.label, parentId: g.parentUnitId }))
        .filter(unit => !wanted || wanted.has(unit.id))
        .sort((a, b) => a.id.localeCompare(b.id));
    },
    async unitIdentifiers(organisationId, unitIds) {
      const wanted = new Set(unitIds);
      return new Map(
        [...state.groups.values()].flatMap(g => {
          const id = g.organisationId === organisationId ? unitGroupOf(g.externalId) : undefined;
          return id !== undefined && wanted.has(id) && g.unitIdentifiers.length
            ? [[id, g.unitIdentifiers.map(row => ({ ...row }))] as const]
            : [];
        }),
      );
    },
    async placements(organisationId) {
      return [...state.users.values()]
        .filter(u => u.organisationId === organisationId)
        .sort((a, b) => a.id.localeCompare(b.id))
        .flatMap((u): Placement[] => {
          const person = {
              personId: u.id,
              name: u.name,
              enabled: u.enabled,
              homeUnitId: state.grants.get(u.id)?.unitId ?? null,
              ...photoPresence(u),
            },
            held = heldBy(u.id),
            // A leader's title on the unit's card is that of their employment there, where they have one.
            titleOn = (a: (typeof held)[number]) =>
              u.enabled && a.role === 'manager' ? titleOnUnit(u, a.unitId) : null;
          return held.length
            ? held.map(a => {
                const title = titleOn(a);
                return { ...person, ...a, ...(title ? { title } : {}) };
              })
            : [{ ...person, unitId: null, role: null, belongs: false }];
        });
    },
    async bound(personId) {
      return state.bindings.some(b => b.personId === personId);
    },
    async lockGroupsOf() {},
    async removeMemberships(personId, at) {
      const gone = [...state.members].filter(key => splitKey(key)[1] === personId);
      for (const key of gone) {
        state.members.delete(key);
        const group = state.groups.get(splitKey(key)[0]);
        if (group) state.groups.set(group.id, { ...group, updatedAt: at });
      }
      return gone.length;
    },
    async removeBindings(personId) {
      const before = state.bindings.length;
      state.bindings = state.bindings.filter(b => b.personId !== personId);
      return before - state.bindings.length;
    },
    async removeSessions(personId) {
      const before = state.sessions.length;
      state.sessions = state.sessions.filter(s => s.personId !== personId);
      return before - state.sessions.length;
    },
    async auditRows(actions, where) {
      return state.audit.flatMap((row, id) =>
        actions.includes(row.action) &&
        ('subject' in where ? row.subject === where.subject : row.details[where.key] === where.value)
          ? [{ id, action: row.action, subject: row.subject, details: structuredClone(row.details) }]
          : [],
      );
    },
    async redactAudit(keysByRow) {
      let changed = 0;
      for (const [id, keys] of keysByRow) {
        const row = state.audit[id];
        if (!row || !keys.some(key => row.details[key] !== ERASED)) continue;
        for (const key of keys) row.details[key] = ERASED;
        changed++;
      }
      return changed;
    },
    async eraseClaims(names, marker) {
      // Unicode's own lower case of the composed form, as PostgreSQL folds both sides under ICU's root locale.
      const fold = (value: string) => value.normalize('NFC').toLowerCase(),
        held = new Set(names.filter(name => name).map(fold)),
        erased = 'claim:' + marker;
      let changed = 0;
      for (const row of state.authenticationAudit)
        if (row.actor?.startsWith('claim:') && row.actor !== erased && held.has(fold(row.actor.slice(6)))) {
          row.actor = erased;
          changed++;
        }
      return changed;
    },
    async setGroupCapability(organisationId, groupExternalId, capability, present) {
      const index = state.groupCapabilities.findIndex(
        m =>
          m.organisationId === organisationId && m.groupExternalId === groupExternalId && m.capability === capability,
      );
      if (present && index === -1) {
        state.groupCapabilities.push({ organisationId, groupExternalId, capability });
        return true;
      }
      if (!present && index !== -1) {
        state.groupCapabilities.splice(index, 1);
        return true;
      }
      return false;
    },
    async setGroupRelation(organisationId, groupExternalId, relation, present) {
      const rows = state.groupRelations;
      const index = rows.findIndex(
        m => m.organisationId === organisationId && m.groupExternalId === groupExternalId && m.relation === relation,
      );
      if (present && index === -1) {
        rows.push({ organisationId, groupExternalId, relation });
        return true;
      }
      if (!present && index !== -1) {
        rows.splice(index, 1);
        return true;
      }
      return false;
    },
    async groupLabels(organisationId, externalIds) {
      const wanted = new Set(externalIds);
      return new Map(
        [...state.groups.values()]
          .filter(g => g.organisationId === organisationId && g.externalId !== null && wanted.has(g.externalId))
          .map(g => [g.externalId!, g.label]),
      );
    },
    async searchGroups(organisationId, words, limit) {
      // As the people's search folds a word and a value: composed, and in lower case.
      const folded = (value: string) => value.normalize('NFC').toLocaleLowerCase('sv');
      return [...state.groups.values()]
        .filter(
          (g): g is GroupRecord & { externalId: string } =>
            g.organisationId === organisationId &&
            g.externalId !== null &&
            words.every(word => [g.label, g.externalId].some(value => folded(value!).includes(folded(word)))),
        )
        .sort(
          (a, b) =>
            bySwedish(a.label, b.label) || (a.externalId < b.externalId ? -1 : a.externalId > b.externalId ? 1 : 0),
        )
        .slice(0, limit)
        .map(g => ({ externalId: g.externalId, label: g.label }));
    },
  };
  return { tx, leaversOf };
}
